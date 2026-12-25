import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  WS_MSG,
  getObjectsMap,
  getZOrderArray,
  readAllObjects,
  upsertObject,
  patchObject,
  deleteObjects,
  reorderObjects,
  type AwarenessState,
  type BoardObject,
  type Role,
  type UserSummary,
} from '@mirro/shared';
import { buildWebSocketUrl } from './api';

export type SyncStatus = 'connecting' | 'synced' | 'offline' | 'readonly';

export interface PeerState {
  clientId: number;
  state: AwarenessState;
}

export const LOCAL_ORIGIN = 'local-user';

export interface YjsBoardSessionCallbacks {
  onObjectsChange: (objects: BoardObject[]) => void;
  onStatusChange: (status: SyncStatus) => void;
  onPeersChange: (peers: PeerState[]) => void;
  onRoleChange?: (role: Role, canEdit: boolean) => void;
  onUndoStateChange?: (canUndo: boolean, canRedo: boolean) => void;
  onError?: (message: string) => void;
}

/**
 * Manages a single board's Yjs CRDT lifecycle:
 * - IndexedDB offline persistence (y-indexeddb)
 * - Auto-reconnecting WebSocket sync & awareness protocol
 * - Per-user Y.UndoManager (tracks ONLY LOCAL_ORIGIN!)
 * - Automatic offline edit merging on reconnect
 */
export class YjsBoardSession {
  readonly boardId: string;
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  readonly undoManager: Y.UndoManager;
  private readonly persistence: IndexeddbPersistence;
  private readonly callbacks: YjsBoardSessionCallbacks;
  private readonly token: string;
  private readonly user: UserSummary;
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private destroyed = false;
  private role: Role;
  private status: SyncStatus = 'connecting';
  private pendingCursor: { x: number; y: number; visible: boolean } | null = null;
  private cursorRaf: number | null = null;

  constructor(
    boardId: string,
    token: string,
    user: UserSummary,
    initialRole: Role,
    callbacks: YjsBoardSessionCallbacks,
  ) {
    this.boardId = boardId;
    this.token = token;
    this.user = user;
    this.role = initialRole;
    this.callbacks = callbacks;

    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);

    // Track ONLY this user's own local edits so Undo never reverts a collaborator's changes!
    this.undoManager = new Y.UndoManager([getObjectsMap(this.doc), getZOrderArray(this.doc)], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 350,
    });

    const emitUndoState = () => {
      this.callbacks.onUndoStateChange?.(this.undoManager.canUndo(), this.undoManager.canRedo());
    };
    this.undoManager.on('stack-item-added', emitUndoState);
    this.undoManager.on('stack-item-popped', emitUndoState);
    this.undoManager.on('stack-cleared', emitUndoState);

    // Offline-first local cache in IndexedDB
    this.persistence = new IndexeddbPersistence(`mirro-board-${boardId}`, this.doc);
    this.persistence.on('synced', () => {
      this.callbacks.onObjectsChange(readAllObjects(this.doc));
    });

    // React to all CRDT changes (local, offline, remote, REST, AI)
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      this.callbacks.onObjectsChange(readAllObjects(this.doc));
      if (origin === 'remote-ws' || origin === this.persistence) return;
      if (this.ws?.readyState === WebSocket.OPEN) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MSG.SYNC);
        syncProtocol.writeUpdate(encoder, update);
        this.ws.send(encoding.toUint8Array(encoder));
      }
    };
    this.doc.on('update', onDocUpdate);

    // Set initial awareness identity
    this.awareness.setLocalState({
      user: {
        id: user.id,
        name: user.name,
        color: user.avatarColor,
        role: initialRole,
      },
      selectedIds: [],
      lastActiveAt: Date.now(),
    } satisfies AwarenessState);

    this.awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        this.emitPeers();
        if (origin === 'remote-ws') return;
        if (this.ws?.readyState === WebSocket.OPEN) {
          const changed = added.concat(updated, removed);
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, WS_MSG.AWARENESS);
          encoding.writeVarUint8Array(
            encoder,
            awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
          );
          this.ws.send(encoding.toUint8Array(encoder));
        }
      },
    );

    window.addEventListener('online', this.handleWindowOnline);
    window.addEventListener('offline', this.handleWindowOffline);

    this.connect();
  }

  private handleWindowOnline = () => {
    if (!this.destroyed) {
      this.reconnectAttempts = 0;
      this.connect();
    }
  };

  private handleWindowOffline = () => {
    this.setStatus('offline');
  };

  private setStatus(next: SyncStatus): void {
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  private emitPeers(): void {
    const peers: PeerState[] = [];
    this.awareness.getStates().forEach((raw, clientId) => {
      if (clientId === this.doc.clientID) return;
      const state = raw as AwarenessState;
      if (state?.user?.id) {
        peers.push({ clientId, state });
      }
    });
    this.callbacks.onPeersChange(peers);
  }

  private connect(): void {
    if (this.destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.setStatus('connecting');
    const url = buildWebSocketUrl(this.boardId, this.token);
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (this.destroyed) {
        ws.close();
        return;
      }
      this.reconnectAttempts = 0;

      // Initiate Yjs sync step 1 (merges any offline edits automatically!)
      const syncEnc = encoding.createEncoder();
      encoding.writeVarUint(syncEnc, WS_MSG.SYNC);
      syncProtocol.writeSyncStep1(syncEnc, this.doc);
      ws.send(encoding.toUint8Array(syncEnc));

      // Also push any locally queued offline updates if editor
      if (this.role === 'owner' || this.role === 'editor') {
        const updateEnc = encoding.createEncoder();
        encoding.writeVarUint(updateEnc, WS_MSG.SYNC);
        syncProtocol.writeUpdate(updateEnc, Y.encodeStateAsUpdate(this.doc));
        ws.send(encoding.toUint8Array(updateEnc));
      }

      // Broadcast our presence
      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, WS_MSG.AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
      );
      ws.send(encoding.toUint8Array(awEnc));

      this.setStatus(this.role === 'owner' || this.role === 'editor' ? 'synced' : 'readonly');

      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          const ping = encoding.createEncoder();
          encoding.writeVarUint(ping, WS_MSG.PING);
          ws.send(encoding.toUint8Array(ping));
        }
      }, 25_000);
    };

    ws.onmessage = (event) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(event.data);
      const decoder = decoding.createDecoder(bytes);
      const msgType = decoding.readVarUint(decoder);

      if (msgType === WS_MSG.SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MSG.SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, this.doc, 'remote-ws');
        if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(encoder));
        }
      } else if (msgType === WS_MSG.AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness,
          decoding.readVarUint8Array(decoder),
          'remote-ws',
        );
      } else if (msgType === WS_MSG.META) {
        const payload = JSON.parse(decoding.readVarString(decoder)) as {
          role?: Role;
          canEdit?: boolean;
        };
        if (payload.role) {
          this.role = payload.role;
          const canEdit = payload.canEdit ?? (payload.role === 'owner' || payload.role === 'editor');
          this.setStatus(canEdit ? 'synced' : 'readonly');
          this.callbacks.onRoleChange?.(payload.role, canEdit);
          const local = this.awareness.getLocalState() as AwarenessState | null;
          if (local) {
            this.awareness.setLocalState({
              ...local,
              user: { ...local.user, role: payload.role },
            });
          }
        }
      } else if (msgType === WS_MSG.ERROR) {
        const err = JSON.parse(decoding.readVarString(decoder)) as { message?: string };
        if (err.message) this.callbacks.onError?.(err.message);
      }
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.destroyed) return;
      this.setStatus('offline');
      const delay = Math.min(10_000, 750 * Math.pow(1.6, this.reconnectAttempts++));
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  // -------- Local User CRDT Mutations (tracked by per-user Y.UndoManager) --------

  canEdit(): boolean {
    return this.role === 'owner' || this.role === 'editor';
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  upsert(obj: BoardObject): void {
    if (!this.canEdit()) return;
    upsertObject(this.doc, obj, LOCAL_ORIGIN);
  }

  batchUpsert(objects: BoardObject[]): void {
    if (!this.canEdit() || objects.length === 0) return;
    this.doc.transact(() => {
      for (const obj of objects) {
        upsertObject(this.doc, obj, LOCAL_ORIGIN);
      }
    }, LOCAL_ORIGIN);
  }

  patch(id: string, changes: Partial<BoardObject> & Record<string, unknown>): void {
    if (!this.canEdit()) return;
    patchObject(
      this.doc,
      id,
      { ...changes, updatedBy: this.user.id, updatedAt: Date.now() },
      LOCAL_ORIGIN,
    );
  }

  batchPatch(updates: Array<{ id: string; changes: Partial<BoardObject> & Record<string, unknown> }>): void {
    if (!this.canEdit() || updates.length === 0) return;
    const now = Date.now();
    this.doc.transact(() => {
      for (const u of updates) {
        patchObject(
          this.doc,
          u.id,
          { ...u.changes, updatedBy: this.user.id, updatedAt: now },
          LOCAL_ORIGIN,
        );
      }
    }, LOCAL_ORIGIN);
  }

  remove(ids: string[]): void {
    if (!this.canEdit() || ids.length === 0) return;
    deleteObjects(this.doc, ids, LOCAL_ORIGIN);
  }

  reorder(ids: string[], position: 'front' | 'back'): void {
    if (!this.canEdit() || ids.length === 0) return;
    reorderObjects(this.doc, ids, position, LOCAL_ORIGIN);
  }

  undo(): void {
    if (!this.canEdit()) return;
    this.undoManager.undo();
  }

  redo(): void {
    if (!this.canEdit()) return;
    this.undoManager.redo();
  }

  updateCursor(x: number, y: number, visible = true): void {
    this.pendingCursor = { x, y, visible };
    if (this.cursorRaf !== null) return;
    this.cursorRaf = window.requestAnimationFrame(() => {
      this.cursorRaf = null;
      if (!this.pendingCursor) return;
      const cur = (this.awareness.getLocalState() as AwarenessState | null) ?? {
        user: {
          id: this.user.id,
          name: this.user.name,
          color: this.user.avatarColor,
          role: this.role,
        },
        lastActiveAt: Date.now(),
      };
      this.awareness.setLocalState({
        ...cur,
        cursor: this.pendingCursor,
        lastActiveAt: Date.now(),
      });
    });
  }

  updateSelection(selectedIds: string[], editingObjectId?: string | null): void {
    const cur = this.awareness.getLocalState() as AwarenessState | null;
    if (!cur) return;
    this.awareness.setLocalState({
      ...cur,
      selectedIds,
      ...(editingObjectId !== undefined ? { editingObjectId } : {}),
      lastActiveAt: Date.now(),
    });
  }

  destroy(): void {
    this.destroyed = true;
    window.removeEventListener('online', this.handleWindowOnline);
    window.removeEventListener('offline', this.handleWindowOffline);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.cursorRaf) cancelAnimationFrame(this.cursorRaf);
    this.awareness.setLocalState(null);
    this.ws?.close();
    this.undoManager.destroy();
    this.awareness.destroy();
    void this.persistence.destroy();
    this.doc.destroy();
  }
}
