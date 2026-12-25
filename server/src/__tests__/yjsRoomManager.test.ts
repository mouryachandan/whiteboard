import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import WebSocket, { WebSocketServer } from 'ws';
import {
  WS_MSG,
  readAllObjects,
  upsertObject,
  type BoardObject,
  type BoardVersionDTO,
  type Role,
} from '@mirro/shared';
import type { PersistenceStore, StoredSnapshot, StoredUpdate } from '../services/persistence.js';
import { YjsRoomManager } from '../services/yjsRoomManager.js';

class MemoryPersistenceStore implements PersistenceStore {
  snapshots = new Map<string, StoredSnapshot[]>();
  updates = new Map<string, StoredUpdate[]>();
  versions = new Map<string, Array<{ version: BoardVersionDTO; stateBlob: Uint8Array }>>();
  nextUpdateId = 1;
  compactions = 0;

  async loadLatestSnapshot(boardId: string): Promise<StoredSnapshot | null> {
    const list = this.snapshots.get(boardId) ?? [];
    return list.length > 0 ? list[list.length - 1] : null;
  }

  async loadUpdatesAfter(boardId: string, afterUpdateId: number): Promise<StoredUpdate[]> {
    return (this.updates.get(boardId) ?? []).filter((u) => u.id > afterUpdateId);
  }

  async saveIncrementalUpdate(boardId: string, update: Uint8Array): Promise<number> {
    const id = this.nextUpdateId++;
    const list = this.updates.get(boardId) ?? [];
    list.push({ id, updateBlob: new Uint8Array(update) });
    this.updates.set(boardId, list);
    return id;
  }

  async compactAndSnapshot(
    boardId: string,
    stateBlob: Uint8Array,
    lastUpdateId: number,
    objectCount: number,
  ): Promise<void> {
    this.compactions++;
    const list = this.snapshots.get(boardId) ?? [];
    list.push({
      id: `snap_${this.compactions}`,
      boardId,
      stateBlob: new Uint8Array(stateBlob),
      lastUpdateId,
      objectCount,
      byteSize: stateBlob.byteLength,
      createdAt: new Date(),
    });
    this.snapshots.set(boardId, list);
    const remaining = (this.updates.get(boardId) ?? []).filter((u) => u.id > lastUpdateId);
    this.updates.set(boardId, remaining);
  }

  async createVersion(
    boardId: string,
    stateBlob: Uint8Array,
    objectCount: number,
    label: string,
    trigger: 'manual' | 'auto' | 'restore' | 'ai',
    createdBy: string | null,
  ): Promise<BoardVersionDTO> {
    const list = this.versions.get(boardId) ?? [];
    const version: BoardVersionDTO = {
      id: `ver_${list.length + 1}`,
      boardId,
      versionNumber: list.length + 1,
      label,
      trigger,
      objectCount,
      byteSize: stateBlob.byteLength,
      createdBy,
      createdAt: new Date().toISOString(),
    };
    list.push({ version, stateBlob: new Uint8Array(stateBlob) });
    this.versions.set(boardId, list);
    return version;
  }

  async listVersions(boardId: string): Promise<BoardVersionDTO[]> {
    return (this.versions.get(boardId) ?? []).map((v) => v.version).reverse();
  }

  async getVersionState(boardId: string, versionId: string) {
    return (this.versions.get(boardId) ?? []).find((v) => v.version.id === versionId) ?? null;
  }

  async touchBoard(): Promise<void> {}
}

function makeSticky(id: string, text: string, actor = 'u1'): BoardObject {
  const now = Date.now();
  return {
    id,
    type: 'sticky',
    x: 100,
    y: 100,
    width: 200,
    height: 150,
    fill: '#FEF3C7',
    stroke: '#ccc',
    text,
    createdBy: actor,
    updatedBy: actor,
    createdAt: now,
    updatedAt: now,
  };
}

interface TestClient {
  doc: Y.Doc;
  ws: WebSocket;
  errors: Array<{ code: string; message: string }>;
  close: () => Promise<void>;
}

async function connectTestClient(
  port: number,
  boardId: string,
  userId: string,
  role: Role,
  existingDoc?: Y.Doc,
): Promise<TestClient> {
  const doc = existingDoc ?? new Y.Doc();
  const errors: Array<{ code: string; message: string }> = [];
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws?boardId=${boardId}&userId=${userId}&role=${role}`,
  );

  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, WS_MSG.SYNC);
      syncProtocol.writeUpdate(enc, update);
      ws.send(encoding.toUint8Array(enc));
    }
  });

  await new Promise<void>((resolve, reject) => {
    let resolved = false;
    ws.on('message', (data: Buffer) => {
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const dec = decoding.createDecoder(bytes);
      const type = decoding.readVarUint(dec);
      if (type === WS_MSG.SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, WS_MSG.SYNC);
        syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
        if (encoding.length(enc) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(enc));
        }
        if (!resolved) {
          resolved = true;
          resolve();
        }
      } else if (type === WS_MSG.ERROR) {
        errors.push(JSON.parse(decoding.readVarString(dec)) as { code: string; message: string });
      }
    });
    ws.on('open', () => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, WS_MSG.SYNC);
      syncProtocol.writeSyncStep1(enc, doc);
      ws.send(encoding.toUint8Array(enc));
    });
    ws.on('error', reject);
  });

  return {
    doc,
    ws,
    errors,
    close: () =>
      new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

async function createTestServer(store: PersistenceStore, compactThreshold = 25) {
  const manager = new YjsRoomManager({
    store,
    snapshotIntervalMs: 0,
    compactThreshold,
    idleRoomTtlMs: 0,
  });
  const server = http.createServer();
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const boardId = url.searchParams.get('boardId')!;
    const userId = url.searchParams.get('userId')!;
    const role = url.searchParams.get('role') as Role;
    void manager.attachClient(boardId, ws, {
      userId,
      userName: userId,
      avatarColor: '#4F46E5',
      role,
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return {
    port: address.port,
    manager,
    close: async () => {
      wss.close();
      await manager.destroyAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('10 concurrent editors sync without lost updates & compaction runs', async () => {
  const store = new MemoryPersistenceStore();
  const srv = await createTestServer(store, 20);
  try {
    const clients = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        connectTestClient(srv.port, 'board-1', `editor-${i}`, 'editor'),
      ),
    );
    clients.forEach((client, i) => {
      for (let j = 0; j < 5; j++) {
        upsertObject(client.doc, makeSticky(`e${i}_${j}`, `Editor ${i} #${j}`, `editor-${i}`));
      }
    });
    await waitFor(() => clients.every((c) => readAllObjects(c.doc).length === 50));
    await srv.manager.compactRoom('board-1');
    assert.ok(store.compactions >= 1, 'Expected automatic or manual compaction');
    assert.equal((await store.loadLatestSnapshot('board-1'))?.objectCount, 50);

    await Promise.all(clients.map((c) => c.close()));
  } finally {
    await srv.close();
  }
});

test('Backend enforces read-only RBAC for viewer & commenter sockets', async () => {
  const store = new MemoryPersistenceStore();
  const srv = await createTestServer(store);
  try {
    const editor = await connectTestClient(srv.port, 'board-rbac', 'owner1', 'editor');
    const commenter = await connectTestClient(srv.port, 'board-rbac', 'comm1', 'commenter');
    const viewer = await connectTestClient(srv.port, 'board-rbac', 'view1', 'viewer');

    upsertObject(editor.doc, makeSticky('allowed_1', 'Created by editor'));
    await waitFor(() => readAllObjects(viewer.doc).length === 1);

    // Attempt forbidden mutations from viewer and commenter
    upsertObject(viewer.doc, makeSticky('hack_v', 'Unauthorized viewer write'));
    upsertObject(commenter.doc, makeSticky('hack_c', 'Unauthorized commenter write'));

    await waitFor(() => viewer.errors.some((e) => e.code === 'READ_ONLY'));
    await waitFor(() => commenter.errors.some((e) => e.code === 'READ_ONLY'));

    const serverObjects = await srv.manager.getObjects('board-rbac');
    assert.equal(serverObjects.length, 1);
    assert.equal(serverObjects[0].id, 'allowed_1');

    await Promise.all([editor.close(), commenter.close(), viewer.close()]);
  } finally {
    await srv.close();
  }
});

test('Offline edits merge cleanly after reconnection + REST shares live Yjs doc', async () => {
  const store = new MemoryPersistenceStore();
  const srv = await createTestServer(store);
  try {
    const c1 = await connectTestClient(srv.port, 'board-off', 'u1', 'editor');
    upsertObject(c1.doc, makeSticky('init', 'Initial'));
    await waitFor(() => srv.manager.getRoomStats('board-off')?.objectCount === 1);

    // Disconnect c1 and edit offline while REST API edits server simultaneously
    const offlineDoc = c1.doc;
    await c1.close();
    upsertObject(offlineDoc, makeSticky('offline_note', 'Created offline'));
    await srv.manager.upsertObjectViaYjs('board-off', makeSticky('rest_note', 'From REST'), 'api');

    // Reconnect with same Y.Doc -> both edits merge cleanly!
    const reconnected = await connectTestClient(srv.port, 'board-off', 'u1', 'editor', offlineDoc);
    await waitFor(() => readAllObjects(reconnected.doc).length === 3);
    await waitFor(() => srv.manager.getRoomStats('board-off')?.objectCount === 3);

    // Verify version restore broadcasts to live client
    const v1 = await srv.manager.createVersion('board-off', 'Checkpoint', 'manual', 'u1');
    await srv.manager.upsertObjectViaYjs('board-off', makeSticky('after_v1', 'Later note'), 'u1');
    await waitFor(() => readAllObjects(reconnected.doc).length === 4);

    await srv.manager.restoreVersion('board-off', v1.id, 'u1');
    await waitFor(() => readAllObjects(reconnected.doc).length === 3);

    await reconnected.close();
  } finally {
    await srv.close();
  }
});

test('Board with 2,000 objects persists and recovers after restart in under 2s', async () => {
  const store = new MemoryPersistenceStore();
  const srv1 = await createTestServer(store, 5000);
  await srv1.manager.createSeededBoardSnapshot('board-2k', (doc) => {
    for (let i = 0; i < 2000; i++) {
      upsertObject(doc, makeSticky(`n_${i}`, `Note number ${i} discussing product roadmap`));
    }
  });
  await srv1.close();

  // Simulate brand new server instance loading from snapshot
  const srv2 = await createTestServer(store, 5000);
  try {
    const start = performance.now();
    const objects = await srv2.manager.getObjects('board-2k');
    const elapsedMs = performance.now() - start;
    assert.equal(objects.length, 2000);
    assert.ok(elapsedMs < 2000, `Expected <2000ms load time, got ${elapsedMs.toFixed(1)}ms`);
  } finally {
    await srv2.close();
  }
});
