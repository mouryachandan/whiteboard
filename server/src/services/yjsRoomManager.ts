import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import type { WebSocket } from 'ws';
import {
  WS_MSG,
  hasMinimumRole,
  readAllObjects,
  readObjectById,
  upsertObject,
  patchObject,
  deleteObjects,
  reorderObjects,
  applyClusterResultToDoc,
  applyDiagramResultToDoc,
  type BoardObject,
  type BoardVersionDTO,
  type Role,
  type AIClusterResult,
  type AIDiagramResult,
} from '@mirro/shared';
import {
  applyRestoredStateIntoLiveDoc,
  type PersistenceStore,
} from './persistence.js';

export interface PubSubBridge {
  publishUpdate(boardId: string, update: Uint8Array): Promise<void>;
  subscribeUpdates(
    handler: (boardId: string, update: Uint8Array) => void,
  ): Promise<void>;
}

export interface RoomClient {
  ws: WebSocket;
  userId: string;
  userName: string;
  avatarColor: string;
  role: Role;
  controlledIds: Set<number>;
}

interface Room {
  boardId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  clients: Set<RoomClient>;
  updatesSinceSnapshot: number;
  lastUpdateId: number;
  dirty: boolean;
  snapshotTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
  writeChain: Promise<void>;
  lastLoadedMs: number;
}

export interface YjsRoomManagerOptions {
  store: PersistenceStore;
  pubsub?: PubSubBridge;
  snapshotIntervalMs?: number;
  compactThreshold?: number;
  idleRoomTtlMs?: number;
}

const ORIGIN_REMOTE_REDIS = 'remote-redis';
const ORIGIN_PERSISTENCE_LOAD = 'persistence-load';

export class YjsRoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly loadingPromises = new Map<string, Promise<Room>>();
  private readonly store: PersistenceStore;
  private readonly pubsub?: PubSubBridge;
  private readonly snapshotIntervalMs: number;
  private readonly compactThreshold: number;
  private readonly idleRoomTtlMs: number;

  constructor(options: YjsRoomManagerOptions) {
    this.store = options.store;
    this.pubsub = options.pubsub;
    this.snapshotIntervalMs = options.snapshotIntervalMs ?? 30_000;
    this.compactThreshold = options.compactThreshold ?? 50;
    this.idleRoomTtlMs = options.idleRoomTtlMs ?? 300_000;
  }

  async init(): Promise<void> {
    if (this.pubsub) {
      await this.pubsub.subscribeUpdates((boardId, update) => {
        const room = this.rooms.get(boardId);
        if (!room) return;
        Y.applyUpdate(room.doc, update, ORIGIN_REMOTE_REDIS);
      });
    }
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }

  getRoomStats(boardId: string): {
    loaded: boolean;
    clientCount: number;
    objectCount: number;
    lastLoadedMs: number;
    updatesSinceSnapshot: number;
  } | null {
    const room = this.rooms.get(boardId);
    if (!room) return null;
    return {
      loaded: true,
      clientCount: room.clients.size,
      objectCount: room.doc.getMap('objects').size,
      lastLoadedMs: room.lastLoadedMs,
      updatesSinceSnapshot: room.updatesSinceSnapshot,
    };
  }

  async getOrLoadRoom(boardId: string): Promise<Room> {
    const existing = this.rooms.get(boardId);
    if (existing) {
      if (existing.idleTimer) {
        clearTimeout(existing.idleTimer);
        existing.idleTimer = null;
      }
      return existing;
    }

    const inFlight = this.loadingPromises.get(boardId);
    if (inFlight) return inFlight;

    const loadPromise = this.loadRoom(boardId).finally(() => {
      this.loadingPromises.delete(boardId);
    });
    this.loadingPromises.set(boardId, loadPromise);
    return loadPromise;
  }

  private async loadRoom(boardId: string): Promise<Room> {
    const started = performance.now();
    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);

    const snapshot = await this.store.loadLatestSnapshot(boardId);
    let lastUpdateId = 0;

    if (snapshot) {
      Y.applyUpdate(doc, snapshot.stateBlob, ORIGIN_PERSISTENCE_LOAD);
      lastUpdateId = snapshot.lastUpdateId;
    }

    const incremental = await this.store.loadUpdatesAfter(boardId, lastUpdateId);
    if (incremental.length > 0) {
      const merged = Y.mergeUpdates(incremental.map((u) => u.updateBlob));
      Y.applyUpdate(doc, merged, ORIGIN_PERSISTENCE_LOAD);
      lastUpdateId = incremental[incremental.length - 1].id;
    }

    const room: Room = {
      boardId,
      doc,
      awareness,
      clients: new Set(),
      updatesSinceSnapshot: incremental.length,
      lastUpdateId,
      dirty: false,
      snapshotTimer: null,
      idleTimer: null,
      writeChain: Promise.resolve(),
      lastLoadedMs: Math.round((performance.now() - started) * 100) / 100,
    };

    // Listen to all CRDT updates on this room's Y.Doc
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === ORIGIN_PERSISTENCE_LOAD) return;

      // Broadcast update immediately to all connected WebSocket clients
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, WS_MSG.SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);
      this.broadcast(room, message, origin instanceof Object && 'ws' in origin ? (origin as RoomClient).ws : undefined);

      // Ignore redis-replicated updates for persistence & re-publishing
      if (origin === ORIGIN_REMOTE_REDIS) return;

      // Publish to Redis for cross-instance collaboration
      if (this.pubsub) {
        this.pubsub.publishUpdate(boardId, update).catch((err) => {
          console.error(`[yjs] Failed to publish Redis update for ${boardId}:`, err);
        });
      }

      // Extract actorId if available
      let actorId: string | null = null;
      if (origin && typeof origin === 'object' && 'userId' in origin) {
        const uid = (origin as { userId?: unknown }).userId;
        if (typeof uid === 'string' && /^[0-9a-f-]{36}$/i.test(uid)) {
          actorId = uid;
        }
      }

      room.dirty = true;
      room.updatesSinceSnapshot++;

      // Serialize DB writes to preserve update order & compaction watermark
      room.writeChain = room.writeChain
        .then(async () => {
          const id = await this.store.saveIncrementalUpdate(boardId, update, actorId);
          room.lastUpdateId = Math.max(room.lastUpdateId, id);
          if (room.updatesSinceSnapshot >= this.compactThreshold) {
            await this.compactRoomInternal(room);
          }
        })
        .catch((err) => {
          console.error(`[yjs] Failed to persist update for ${boardId}:`, err);
        });
    });

    // Relay awareness updates (live cursors, names, colors, selections)
    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = added.concat(updated, removed);
        if (origin && typeof origin === 'object' && 'controlledIds' in origin) {
          const client = origin as RoomClient;
          for (const id of added) client.controlledIds.add(id);
          for (const id of removed) client.controlledIds.delete(id);
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MSG.AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed),
        );
        this.broadcast(room, encoding.toUint8Array(encoder));
      },
    );

    // Periodic snapshot timer
    if (this.snapshotIntervalMs > 0) {
      room.snapshotTimer = setInterval(() => {
        if (room.dirty) {
          this.compactRoom(boardId).catch((err) => {
            console.error(`[yjs] Periodic snapshot failed for ${boardId}:`, err);
          });
        }
      }, this.snapshotIntervalMs);
      room.snapshotTimer.unref?.();
    }

    this.rooms.set(boardId, room);
    return room;
  }

  async attachClient(
    boardId: string,
    ws: WebSocket,
    user: { userId: string; userName: string; avatarColor: string; role: Role },
  ): Promise<RoomClient> {
    const room = await this.getOrLoadRoom(boardId);
    const client: RoomClient = {
      ws,
      userId: user.userId,
      userName: user.userName,
      avatarColor: user.avatarColor,
      role: user.role,
      controlledIds: new Set(),
    };
    room.clients.add(client);

    // Send role metadata frame so client knows its server-enforced permission
    this.sendJsonFrame(ws, WS_MSG.META, {
      boardId,
      role: client.role,
      canEdit: hasMinimumRole(client.role, 'editor'),
      objectCount: room.doc.getMap('objects').size,
      loadTimeMs: room.lastLoadedMs,
    });

    // Step 1: initiate Yjs sync
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, WS_MSG.SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    this.safeSend(ws, encoding.toUint8Array(syncEncoder));

    // Send existing awareness states (other collaborators' cursors)
    const awarenessStates = awarenessProtocol.encodeAwarenessUpdate(
      room.awareness,
      Array.from(room.awareness.getStates().keys()),
    );
    if (awarenessStates.byteLength > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, WS_MSG.AWARENESS);
      encoding.writeVarUint8Array(awEncoder, awarenessStates);
      this.safeSend(ws, encoding.toUint8Array(awEncoder));
    }

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const bytes =
          data instanceof Buffer
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : Array.isArray(data)
              ? new Uint8Array(Buffer.concat(data))
              : new Uint8Array(data);
        this.handleClientMessage(room, client, bytes);
      } catch (err) {
        console.error(`[yjs] Bad WS frame from ${client.userId}:`, err);
        this.sendJsonFrame(ws, WS_MSG.ERROR, { code: 'BAD_FRAME', message: 'Invalid sync frame' });
      }
    });

    ws.on('close', () => {
      this.detachClient(room, client);
    });

    ws.on('error', () => {
      this.detachClient(room, client);
    });

    return client;
  }

  private handleClientMessage(room: Room, client: RoomClient, message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    const msgType = decoding.readVarUint(decoder);

    switch (msgType) {
      case WS_MSG.SYNC: {
        const canEdit = hasMinimumRole(client.role, 'editor');
        const syncMsgType = decoding.readVarUint(decoder);
        if (syncMsgType === syncProtocol.messageYjsSyncStep1) {
          const sv = decoding.readVarUint8Array(decoder);
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, WS_MSG.SYNC);
          syncProtocol.writeSyncStep2(encoder, room.doc, sv);
          this.safeSend(client.ws, encoding.toUint8Array(encoder));
        } else if (
          syncMsgType === syncProtocol.messageYjsSyncStep2 ||
          syncMsgType === syncProtocol.messageYjsUpdate
        ) {
          // Enforce RBAC on the backend! Viewers & Commenters cannot mutate Yjs doc
          if (!canEdit) {
            this.sendJsonFrame(client.ws, WS_MSG.ERROR, {
              code: 'READ_ONLY',
              message: `Your role (${client.role}) cannot modify canvas objects.`,
            });
            return;
          }
          const update = decoding.readVarUint8Array(decoder);
          Y.applyUpdate(room.doc, update, client);
        }
        break;
      }
      case WS_MSG.AWARENESS: {
        const update = decoding.readVarUint8Array(decoder);
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, client);
        break;
      }
      case WS_MSG.PING: {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MSG.PONG);
        this.safeSend(client.ws, encoding.toUint8Array(encoder));
        break;
      }
      default:
        break;
    }
  }

  private detachClient(room: Room, client: RoomClient): void {
    if (!room.clients.delete(client)) return;
    if (client.controlledIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        room.awareness,
        Array.from(client.controlledIds),
        client,
      );
      client.controlledIds.clear();
    }
    if (room.clients.size === 0) {
      if (room.dirty) {
        this.compactRoom(room.boardId).catch((err) => {
          console.error(`[yjs] Disconnect snapshot failed for ${room.boardId}:`, err);
        });
      }
      if (this.idleRoomTtlMs > 0) {
        room.idleTimer = setTimeout(() => {
          if (room.clients.size === 0) {
            this.unloadRoom(room.boardId).catch(() => {});
          }
        }, this.idleRoomTtlMs);
        room.idleTimer.unref?.();
      }
    }
  }

  /**
   * Updates the server-enforced role for any connected sockets belonging to a user
   * when an owner changes their role mid-session.
   */
  updateUserRoleInRoom(boardId: string, userId: string, nextRole: Role): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    for (const client of room.clients) {
      if (client.userId === userId) {
        client.role = nextRole;
        this.sendJsonFrame(client.ws, WS_MSG.META, {
          boardId,
          role: nextRole,
          canEdit: hasMinimumRole(nextRole, 'editor'),
        });
      }
    }
  }

  // -------- Single Source of Truth REST / AI Operations (always mutate live Yjs doc) --------

  async getObjects(boardId: string): Promise<BoardObject[]> {
    const room = await this.getOrLoadRoom(boardId);
    return readAllObjects(room.doc);
  }

  async getObject(boardId: string, objectId: string): Promise<BoardObject | null> {
    const room = await this.getOrLoadRoom(boardId);
    return readObjectById(room.doc, objectId);
  }

  async upsertObjectViaYjs(
    boardId: string,
    obj: BoardObject,
    actorId: string,
  ): Promise<BoardObject> {
    const room = await this.getOrLoadRoom(boardId);
    upsertObject(room.doc, obj, { userId: actorId, source: 'rest' });
    return obj;
  }

  async patchObjectViaYjs(
    boardId: string,
    objectId: string,
    patch: Partial<BoardObject> & Record<string, unknown>,
    actorId: string,
  ): Promise<BoardObject | null> {
    const room = await this.getOrLoadRoom(boardId);
    return patchObject(room.doc, objectId, { ...patch, updatedBy: actorId, updatedAt: Date.now() }, {
      userId: actorId,
      source: 'rest',
    });
  }

  async deleteObjectsViaYjs(
    boardId: string,
    objectIds: string[],
    actorId: string,
  ): Promise<number> {
    const room = await this.getOrLoadRoom(boardId);
    return deleteObjects(room.doc, objectIds, { userId: actorId, source: 'rest' });
  }

  async reorderObjectsViaYjs(
    boardId: string,
    objectIds: string[],
    position: 'front' | 'back',
    actorId: string,
  ): Promise<void> {
    const room = await this.getOrLoadRoom(boardId);
    reorderObjects(room.doc, objectIds, position, { userId: actorId, source: 'rest' });
  }

  async applyClusterViaYjs(
    boardId: string,
    result: AIClusterResult,
    actorId: string,
    options?: { anchorX?: number; anchorY?: number },
  ): Promise<{ createdFrameIds: string[]; updatedNoteIds: string[] }> {
    const room = await this.getOrLoadRoom(boardId);
    const out = applyClusterResultToDoc(room.doc, result, actorId, options);
    await this.createVersion(boardId, 'AI sticky note clustering', 'ai', actorId);
    return out;
  }

  async applyDiagramViaYjs(
    boardId: string,
    result: AIDiagramResult,
    actorId: string,
    options?: { originX?: number; originY?: number },
  ): Promise<{ createdIds: string[] }> {
    const room = await this.getOrLoadRoom(boardId);
    const out = applyDiagramResultToDoc(room.doc, result, actorId, options);
    await this.createVersion(boardId, `AI diagram: ${result.title}`, 'ai', actorId);
    return out;
  }

  async createSeededBoardSnapshot(boardId: string, seedFn: (doc: Y.Doc) => void): Promise<void> {
    const doc = new Y.Doc();
    seedFn(doc);
    const stateBlob = Y.encodeStateAsUpdate(doc);
    const objectCount = doc.getMap('objects').size;
    await this.store.compactAndSnapshot(boardId, stateBlob, 0, objectCount);
    await this.store.createVersion(boardId, stateBlob, objectCount, 'Initial board', 'auto', null);
    doc.destroy();
  }

  // -------- Persistence, Compaction & Version History --------

  async compactRoom(boardId: string): Promise<void> {
    const room = this.rooms.get(boardId);
    if (!room) return;
    room.writeChain = room.writeChain.then(() => this.compactRoomInternal(room));
    await room.writeChain;
  }

  private async compactRoomInternal(room: Room): Promise<void> {
    const stateBlob = Y.encodeStateAsUpdate(room.doc);
    const objectCount = room.doc.getMap('objects').size;
    await this.store.compactAndSnapshot(
      room.boardId,
      stateBlob,
      room.lastUpdateId,
      objectCount,
    );
    room.updatesSinceSnapshot = 0;
    room.dirty = false;
  }

  async createVersion(
    boardId: string,
    label: string,
    trigger: 'manual' | 'auto' | 'restore' | 'ai',
    createdBy: string | null,
  ): Promise<BoardVersionDTO> {
    const room = await this.getOrLoadRoom(boardId);
    await room.writeChain;
    const stateBlob = Y.encodeStateAsUpdate(room.doc);
    const objectCount = room.doc.getMap('objects').size;
    return this.store.createVersion(boardId, stateBlob, objectCount, label, trigger, createdBy);
  }

  async restoreVersion(
    boardId: string,
    versionId: string,
    actorId: string,
  ): Promise<{ version: BoardVersionDTO; restoredObjectCount: number }> {
    const target = await this.store.getVersionState(boardId, versionId);
    if (!target) {
      throw new Error('VERSION_NOT_FOUND');
    }
    const room = await this.getOrLoadRoom(boardId);
    // Snapshot current state before restoring so user never loses recent work
    await this.createVersion(
      boardId,
      `Before restoring v${target.version.versionNumber}`,
      'auto',
      actorId,
    );

    const restoredObjectCount = applyRestoredStateIntoLiveDoc(room.doc, target.stateBlob, {
      userId: actorId,
      source: 'restore',
    });

    await this.compactRoom(boardId);
    const restoredVersion = await this.createVersion(
      boardId,
      `Restored v${target.version.versionNumber} (${target.version.label})`,
      'restore',
      actorId,
    );
    return { version: restoredVersion, restoredObjectCount };
  }

  async flushAll(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const room of this.rooms.values()) {
      tasks.push(
        room.writeChain.then(async () => {
          if (room.dirty) {
            await this.compactRoomInternal(room);
          }
        }),
      );
    }
    await Promise.allSettled(tasks);
  }

  async destroyAll(): Promise<void> {
    await this.flushAll();
    const ids = Array.from(this.rooms.keys());
    for (const id of ids) {
      await this.unloadRoom(id);
    }
  }

  private async unloadRoom(boardId: string): Promise<void> {
    const room = this.rooms.get(boardId);
    if (!room) return;
    if (room.snapshotTimer) clearInterval(room.snapshotTimer);
    if (room.idleTimer) clearTimeout(room.idleTimer);
    await room.writeChain;
    if (room.dirty) {
      await this.compactRoomInternal(room);
    }
    room.awareness.destroy();
    room.doc.destroy();
    this.rooms.delete(boardId);
  }

  private broadcast(room: Room, data: Uint8Array, exclude?: WebSocket): void {
    for (const client of room.clients) {
      if (exclude && client.ws === exclude) continue;
      this.safeSend(client.ws, data);
    }
  }

  private safeSend(ws: WebSocket, data: Uint8Array): void {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(data, (err) => {
        if (err) {
          // Ignore transient closed-socket errors
        }
      });
    }
  }

  private sendJsonFrame(ws: WebSocket, type: number, payload: unknown): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, type);
    encoding.writeVarString(encoder, JSON.stringify(payload));
    this.safeSend(ws, encoding.toUint8Array(encoder));
  }
}
