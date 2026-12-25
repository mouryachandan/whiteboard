import * as Y from 'yjs';
import type { BoardVersionDTO } from '@mirro/shared';
import { readAllObjects } from '@mirro/shared';
import { query, withTransaction } from '../db/pool.js';

export interface StoredSnapshot {
  id: string;
  boardId: string;
  stateBlob: Uint8Array;
  lastUpdateId: number;
  objectCount: number;
  byteSize: number;
  createdAt: Date;
}

export interface StoredUpdate {
  id: number;
  updateBlob: Uint8Array;
}

export interface PersistenceStore {
  loadLatestSnapshot(boardId: string): Promise<StoredSnapshot | null>;
  loadUpdatesAfter(boardId: string, afterUpdateId: number): Promise<StoredUpdate[]>;
  saveIncrementalUpdate(
    boardId: string,
    update: Uint8Array,
    actorId: string | null,
  ): Promise<number>;
  compactAndSnapshot(
    boardId: string,
    stateBlob: Uint8Array,
    lastUpdateId: number,
    objectCount: number,
  ): Promise<void>;
  createVersion(
    boardId: string,
    stateBlob: Uint8Array,
    objectCount: number,
    label: string,
    trigger: 'manual' | 'auto' | 'restore' | 'ai',
    createdBy: string | null,
  ): Promise<BoardVersionDTO>;
  listVersions(boardId: string): Promise<BoardVersionDTO[]>;
  getVersionState(boardId: string, versionId: string): Promise<{ version: BoardVersionDTO; stateBlob: Uint8Array } | null>;
  touchBoard(boardId: string): Promise<void>;
}

export class PostgresPersistenceStore implements PersistenceStore {
  async loadLatestSnapshot(boardId: string): Promise<StoredSnapshot | null> {
    const { rows } = await query<{
      id: string;
      board_id: string;
      state_blob: Buffer;
      last_update_id: string;
      object_count: number;
      byte_size: number;
      created_at: Date;
    }>(
      `SELECT id, board_id, state_blob, last_update_id, object_count, byte_size, created_at
       FROM yjs_snapshots
       WHERE board_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [boardId],
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      boardId: r.board_id,
      stateBlob: new Uint8Array(r.state_blob),
      lastUpdateId: Number(r.last_update_id),
      objectCount: r.object_count,
      byteSize: r.byte_size,
      createdAt: r.created_at,
    };
  }

  async loadUpdatesAfter(boardId: string, afterUpdateId: number): Promise<StoredUpdate[]> {
    const { rows } = await query<{ id: string; update_blob: Buffer }>(
      `SELECT id, update_blob
       FROM yjs_updates
       WHERE board_id = $1 AND id > $2
       ORDER BY id ASC`,
      [boardId, afterUpdateId],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      updateBlob: new Uint8Array(r.update_blob),
    }));
  }

  async saveIncrementalUpdate(
    boardId: string,
    update: Uint8Array,
    actorId: string | null,
  ): Promise<number> {
    const { rows } = await query<{ id: string }>(
      `INSERT INTO yjs_updates (board_id, update_blob, actor_id)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [boardId, Buffer.from(update), actorId],
    );
    return Number(rows[0].id);
  }

  async compactAndSnapshot(
    boardId: string,
    stateBlob: Uint8Array,
    lastUpdateId: number,
    objectCount: number,
  ): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO yjs_snapshots (board_id, state_blob, last_update_id, object_count, byte_size)
         VALUES ($1, $2, $3, $4, $5)`,
        [boardId, Buffer.from(stateBlob), lastUpdateId, objectCount, stateBlob.byteLength],
      );
      // Compact old incremental updates already captured in the snapshot
      if (lastUpdateId > 0) {
        await client.query(
          `DELETE FROM yjs_updates WHERE board_id = $1 AND id <= $2`,
          [boardId, lastUpdateId],
        );
      }
      // Retain only the 3 most recent raw snapshots (full history lives in board_versions)
      await client.query(
        `DELETE FROM yjs_snapshots
         WHERE board_id = $1
           AND id NOT IN (
             SELECT id FROM yjs_snapshots WHERE board_id = $1 ORDER BY created_at DESC LIMIT 3
           )`,
        [boardId],
      );
      await client.query('UPDATE boards SET updated_at = NOW() WHERE id = $1', [boardId]);
    });
  }

  async createVersion(
    boardId: string,
    stateBlob: Uint8Array,
    objectCount: number,
    label: string,
    trigger: 'manual' | 'auto' | 'restore' | 'ai',
    createdBy: string | null,
  ): Promise<BoardVersionDTO> {
    const { rows } = await withTransaction(async (client) => {
      const nextNumRes = await client.query<{ next_num: number }>(
        `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_num
         FROM board_versions WHERE board_id = $1`,
        [boardId],
      );
      const versionNumber = Number(nextNumRes.rows[0].next_num);
      const inserted = await client.query<{
        id: string;
        board_id: string;
        version_number: number;
        label: string;
        trigger: 'manual' | 'auto' | 'restore' | 'ai';
        object_count: number;
        byte_size: number;
        created_by: string | null;
        created_at: Date;
      }>(
        `INSERT INTO board_versions (board_id, version_number, label, trigger, state_blob, object_count, byte_size, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, board_id, version_number, label, trigger, object_count, byte_size, created_by, created_at`,
        [
          boardId,
          versionNumber,
          label,
          trigger,
          Buffer.from(stateBlob),
          objectCount,
          stateBlob.byteLength,
          createdBy,
        ],
      );
      return inserted;
    });
    const r = rows[0];
    return {
      id: r.id,
      boardId: r.board_id,
      versionNumber: r.version_number,
      label: r.label,
      trigger: r.trigger,
      objectCount: r.object_count,
      byteSize: r.byte_size,
      createdBy: r.created_by,
      createdAt: r.created_at.toISOString(),
    };
  }

  async listVersions(boardId: string): Promise<BoardVersionDTO[]> {
    const { rows } = await query<{
      id: string;
      board_id: string;
      version_number: number;
      label: string;
      trigger: 'manual' | 'auto' | 'restore' | 'ai';
      object_count: number;
      byte_size: number;
      created_by: string | null;
      created_by_name: string | null;
      created_at: Date;
    }>(
      `SELECT v.id, v.board_id, v.version_number, v.label, v.trigger,
              v.object_count, v.byte_size, v.created_by, u.name AS created_by_name, v.created_at
       FROM board_versions v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.board_id = $1
       ORDER BY v.version_number DESC
       LIMIT 100`,
      [boardId],
    );
    return rows.map((r) => ({
      id: r.id,
      boardId: r.board_id,
      versionNumber: r.version_number,
      label: r.label,
      trigger: r.trigger,
      objectCount: r.object_count,
      byteSize: r.byte_size,
      createdBy: r.created_by,
      createdByName: r.created_by_name,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async getVersionState(
    boardId: string,
    versionId: string,
  ): Promise<{ version: BoardVersionDTO; stateBlob: Uint8Array } | null> {
    const { rows } = await query<{
      id: string;
      board_id: string;
      version_number: number;
      label: string;
      trigger: 'manual' | 'auto' | 'restore' | 'ai';
      state_blob: Buffer;
      object_count: number;
      byte_size: number;
      created_by: string | null;
      created_at: Date;
    }>(
      `SELECT id, board_id, version_number, label, trigger, state_blob, object_count, byte_size, created_by, created_at
       FROM board_versions
       WHERE board_id = $1 AND id = $2`,
      [boardId, versionId],
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      version: {
        id: r.id,
        boardId: r.board_id,
        versionNumber: r.version_number,
        label: r.label,
        trigger: r.trigger,
        objectCount: r.object_count,
        byteSize: r.byte_size,
        createdBy: r.created_by,
        createdAt: r.created_at.toISOString(),
      },
      stateBlob: new Uint8Array(r.state_blob),
    };
  }

  async touchBoard(boardId: string): Promise<void> {
    await query('UPDATE boards SET updated_at = NOW() WHERE id = $1', [boardId]);
  }
}

/**
 * Helper to cleanly merge an arbitrary Yjs update snapshot back into a live Y.Doc
 * by replacing objects & zOrder inside a single CRDT transaction.
 * Because this mutates the live Y.Doc rather than replacing the object instance,
 * all connected WebSocket clients immediately converge on the restored version!
 */
export function applyRestoredStateIntoLiveDoc(
  liveDoc: Y.Doc,
  snapshotBlob: Uint8Array,
  origin: unknown = 'restore',
): number {
  const tempDoc = new Y.Doc();
  Y.applyUpdate(tempDoc, snapshotBlob);
  const restoredObjects = readAllObjects(tempDoc);
  const restoredZOrder = tempDoc.getArray<string>('zOrder').toArray();
  const restoredMeta = tempDoc.getMap<unknown>('meta').toJSON() as Record<string, unknown>;
  tempDoc.destroy();

  liveDoc.transact(() => {
    const objectsMap = liveDoc.getMap<Y.Map<unknown>>('objects');
    const zOrder = liveDoc.getArray<string>('zOrder');
    const meta = liveDoc.getMap<unknown>('meta');

    for (const key of Array.from(objectsMap.keys())) {
      objectsMap.delete(key);
    }
    if (zOrder.length > 0) {
      zOrder.delete(0, zOrder.length);
    }
    for (const obj of restoredObjects) {
      const yObj = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) yObj.set(k, v);
      }
      objectsMap.set(obj.id, yObj);
    }
    const orderedIds =
      restoredZOrder.length > 0 ? restoredZOrder : restoredObjects.map((o) => o.id);
    if (orderedIds.length > 0) {
      zOrder.push(orderedIds);
    }
    for (const [k, v] of Object.entries(restoredMeta)) {
      meta.set(k, v);
    }
  }, origin);

  return restoredObjects.length;
}
