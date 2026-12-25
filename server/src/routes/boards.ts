import crypto from 'node:crypto';
import { Router } from 'express';
import {
  CreateBoardSchema,
  UpdateBoardSchema,
  CreateShareLinkSchema,
  AddMemberSchema,
  UpdateMemberRoleSchema,
  BoardObjectSchema,
  PatchObjectSchema,
  seedTemplateIntoDoc,
  highestRole,
  type BoardDTO,
  type Role,
  type ShareLinkDTO,
  type CollaboratorDTO,
} from '@mirro/shared';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import {
  getEffectiveWorkspaceRole,
  requireBoardRole,
} from '../middleware/permissions.js';
import { HttpError } from '../middleware/error.js';
import type { YjsRoomManager } from '../services/yjsRoomManager.js';
import { createNotification } from '../services/notifications.js';

export function createBoardsRouter(roomManager: YjsRoomManager): Router {
  const router = Router();
  router.use(requireAuth);

  // List boards accessible to user (optionally filtered by workspaceId)
  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : null;
      const params: unknown[] = [userId];
      let wsFilter = '';
      if (workspaceId) {
        params.push(workspaceId);
        wsFilter = `AND b.workspace_id = $2`;
      }

      const { rows } = await query<{
        id: string;
        workspace_id: string;
        name: string;
        description: string;
        thumbnail_color: string;
        created_by: string;
        ws_owner_id: string;
        ws_role: Role | null;
        board_role: Role | null;
        object_count: number | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT b.id, b.workspace_id, b.name, b.description, b.thumbnail_color, b.created_by,
                w.owner_id AS ws_owner_id,
                wm.role AS ws_role,
                bm.role AS board_role,
                (SELECT s.object_count FROM yjs_snapshots s WHERE s.board_id = b.id ORDER BY s.created_at DESC LIMIT 1) AS object_count,
                b.created_at, b.updated_at
         FROM boards b
         JOIN workspaces w ON w.id = b.workspace_id
         LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $1
         LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = $1
         WHERE (w.owner_id = $1 OR b.created_by = $1 OR wm.user_id IS NOT NULL OR bm.user_id IS NOT NULL)
           ${wsFilter}
         ORDER BY b.updated_at DESC`,
        params,
      );

      const boards: BoardDTO[] = rows.map((r) => {
        const role: Role =
          r.ws_owner_id === userId || r.created_by === userId
            ? 'owner'
            : highestRole(r.ws_role, r.board_role) ?? 'viewer';
        return {
          id: r.id,
          workspaceId: r.workspace_id,
          name: r.name,
          description: r.description,
          thumbnailColor: r.thumbnail_color,
          createdBy: r.created_by,
          role,
          objectCount: r.object_count ?? 0,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        };
      });
      res.json({ boards });
    } catch (err) {
      next(err);
    }
  });

  // Create a board inside a workspace
  router.post('/', async (req, res, next) => {
    try {
      const input = CreateBoardSchema.parse(req.body);
      const userId = req.user!.id;
      const wsRole = await getEffectiveWorkspaceRole(input.workspaceId, userId);
      if (!wsRole || (wsRole !== 'owner' && wsRole !== 'editor')) {
        throw new HttpError(403, 'You need Owner or Editor access to create boards in this workspace');
      }

      const row = await withTransaction(async (client) => {
        const bRes = await client.query<{
          id: string;
          workspace_id: string;
          name: string;
          description: string;
          thumbnail_color: string;
          created_by: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `INSERT INTO boards (workspace_id, name, description, thumbnail_color, created_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [input.workspaceId, input.name, input.description, input.thumbnailColor, userId],
        );
        await client.query(
          `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'owner')`,
          [bRes.rows[0].id, userId],
        );
        return bRes.rows[0];
      });

      await roomManager.createSeededBoardSnapshot(row.id, (doc) => {
        seedTemplateIntoDoc(doc, input.template, userId, req.user!.name);
      });

      const dto: BoardDTO = {
        id: row.id,
        workspaceId: row.workspace_id,
        name: row.name,
        description: row.description,
        thumbnailColor: row.thumbnail_color,
        createdBy: row.created_by,
        role: 'owner',
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      };
      res.status(201).json({ board: dto });
    } catch (err) {
      next(err);
    }
  });

  // Get board metadata + caller's effective role
  router.get('/:boardId', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const { rows } = await query<{
        id: string;
        workspace_id: string;
        name: string;
        description: string;
        thumbnail_color: string;
        created_by: string;
        created_at: Date;
        updated_at: Date;
      }>('SELECT * FROM boards WHERE id = $1', [req.params.boardId]);
      const r = rows[0];
      res.json({
        board: {
          id: r.id,
          workspaceId: r.workspace_id,
          name: r.name,
          description: r.description,
          thumbnailColor: r.thumbnail_color,
          createdBy: r.created_by,
          role: req.boardRole!,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        } satisfies BoardDTO,
        roomStats: roomManager.getRoomStats(r.id),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:boardId', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const input = UpdateBoardSchema.parse(req.body);
      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;
      if (input.name !== undefined) {
        fields.push(`name = $${idx++}`);
        values.push(input.name);
      }
      if (input.description !== undefined) {
        fields.push(`description = $${idx++}`);
        values.push(input.description);
      }
      if (input.thumbnailColor !== undefined) {
        fields.push(`thumbnail_color = $${idx++}`);
        values.push(input.thumbnailColor);
      }
      if (fields.length === 0) throw new HttpError(400, 'No fields to update');
      fields.push('updated_at = NOW()');
      values.push(req.params.boardId);
      const { rows } = await query<{
        id: string;
        workspace_id: string;
        name: string;
        description: string;
        thumbnail_color: string;
        created_by: string;
        created_at: Date;
        updated_at: Date;
      }>(`UPDATE boards SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`, values);
      const r = rows[0];
      res.json({
        board: {
          id: r.id,
          workspaceId: r.workspace_id,
          name: r.name,
          description: r.description,
          thumbnailColor: r.thumbnail_color,
          createdBy: r.created_by,
          role: req.boardRole!,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:boardId', requireBoardRole('owner'), async (req, res, next) => {
    try {
      await query('DELETE FROM boards WHERE id = $1', [req.params.boardId]);
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // -------- Collaborators & Share Links --------

  router.get('/:boardId/collaborators', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const boardId = String(req.params.boardId);
      const { rows } = await query<{
        user_id: string;
        name: string;
        email: string;
        avatar_color: string;
        ws_owner_id: string;
        board_creator: string;
        ws_role: Role | null;
        board_role: Role | null;
      }>(
        `SELECT DISTINCT u.id AS user_id, u.name, u.email, u.avatar_color,
                w.owner_id AS ws_owner_id, b.created_by AS board_creator,
                wm.role AS ws_role, bm.role AS board_role
         FROM boards b
         JOIN workspaces w ON w.id = b.workspace_id
         JOIN users u ON (
           u.id = w.owner_id OR u.id = b.created_by
           OR EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = u.id)
           OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = u.id)
         )
         LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = u.id
         LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = u.id
         WHERE b.id = $1`,
        [boardId],
      );
      const collaborators: CollaboratorDTO[] = rows.map((r) => {
        const isOwner = r.user_id === r.ws_owner_id || r.user_id === r.board_creator;
        const role: Role = isOwner ? 'owner' : highestRole(r.ws_role, r.board_role) ?? 'viewer';
        const source = isOwner ? 'owner' : r.board_role ? 'board' : 'workspace';
        return {
          userId: r.user_id,
          name: r.name,
          email: r.email,
          avatarColor: r.avatar_color,
          role,
          source,
        };
      });
      res.json({ collaborators });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:boardId/members', requireBoardRole('owner'), async (req, res, next) => {
    try {
      const input = AddMemberSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const userRes = await query<{ id: string; name: string; email: string; avatar_color: string }>(
        'SELECT id, name, email, avatar_color FROM users WHERE email = $1',
        [input.email],
      );
      if (userRes.rows.length === 0) {
        throw new HttpError(404, 'No user registered with that email');
      }
      const target = userRes.rows[0];
      await query(
        `INSERT INTO board_members (board_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [boardId, target.id, input.role],
      );
      roomManager.updateUserRoleInRoom(boardId, target.id, input.role);
      await createNotification({
        userId: target.id,
        type: 'share',
        title: `${req.user!.name} shared a board with you`,
        body: `You now have ${input.role} access.`,
        boardId,
      });
      res.status(201).json({
        collaborator: {
          userId: target.id,
          name: target.name,
          email: target.email,
          avatarColor: target.avatar_color,
          role: input.role,
          source: 'board',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:boardId/members/:userId', requireBoardRole('owner'), async (req, res, next) => {
    try {
      const input = UpdateMemberRoleSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const userId = String(req.params.userId);
      await query(
        `INSERT INTO board_members (board_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [boardId, userId, input.role],
      );
      roomManager.updateUserRoleInRoom(boardId, userId, input.role);
      await createNotification({
        userId,
        type: 'role_change',
        title: 'Board permissions updated',
        body: `${req.user!.name} changed your role to ${input.role}.`,
        boardId,
      });
      res.json({ updated: true, role: input.role });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:boardId/members/:userId', requireBoardRole('owner'), async (req, res, next) => {
    try {
      await query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [
        req.params.boardId,
        req.params.userId,
      ]);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:boardId/share-links', requireBoardRole('owner'), async (req, res, next) => {
    try {
      const { rows } = await query<{
        id: string;
        board_id: string;
        token: string;
        role: Role;
        expires_at: Date | null;
        created_by: string;
        revoked_at: Date | null;
        created_at: Date;
      }>(
        `SELECT * FROM share_links WHERE board_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
        [req.params.boardId],
      );
      const links: ShareLinkDTO[] = rows.map((r) => ({
        id: r.id,
        boardId: r.board_id,
        token: r.token,
        role: r.role,
        expiresAt: r.expires_at ? r.expires_at.toISOString() : null,
        createdBy: r.created_by,
        revokedAt: r.revoked_at ? r.revoked_at.toISOString() : null,
        createdAt: r.created_at.toISOString(),
      }));
      res.json({ links });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:boardId/share-links', requireBoardRole('owner'), async (req, res, next) => {
    try {
      const input = CreateShareLinkSchema.parse(req.body);
      const token = crypto.randomBytes(24).toString('base64url');
      const expiresAt = input.expiresInHours
        ? new Date(Date.now() + input.expiresInHours * 3600_000)
        : null;
      const { rows } = await query<{
        id: string;
        board_id: string;
        token: string;
        role: Role;
        expires_at: Date | null;
        created_by: string;
        revoked_at: Date | null;
        created_at: Date;
      }>(
        `INSERT INTO share_links (board_id, token, role, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [req.params.boardId, token, input.role, expiresAt, req.user!.id],
      );
      const r = rows[0];
      res.status(201).json({
        link: {
          id: r.id,
          boardId: r.board_id,
          token: r.token,
          role: r.role,
          expiresAt: r.expires_at ? r.expires_at.toISOString() : null,
          createdBy: r.created_by,
          revokedAt: null,
          createdAt: r.created_at.toISOString(),
        } satisfies ShareLinkDTO,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:boardId/share-links/:linkId', requireBoardRole('owner'), async (req, res, next) => {
    try {
      await query(
        `UPDATE share_links SET revoked_at = NOW() WHERE id = $1 AND board_id = $2`,
        [req.params.linkId, req.params.boardId],
      );
      res.json({ revoked: true });
    } catch (err) {
      next(err);
    }
  });

  // Accept a share link token
  router.post('/join/:token', async (req, res, next) => {
    try {
      const { rows } = await query<{
        board_id: string;
        role: Role;
        expires_at: Date | null;
        revoked_at: Date | null;
      }>('SELECT board_id, role, expires_at, revoked_at FROM share_links WHERE token = $1', [
        req.params.token,
      ]);
      if (rows.length === 0 || rows[0].revoked_at) {
        throw new HttpError(404, 'Share link is invalid or has been revoked');
      }
      if (rows[0].expires_at && rows[0].expires_at.getTime() < Date.now()) {
        throw new HttpError(410, 'Share link has expired');
      }
      const { board_id: boardId, role } = rows[0];
      await query(
        `INSERT INTO board_members (board_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (board_id, user_id)
         DO UPDATE SET role = CASE
           WHEN board_members.role = 'owner' THEN 'owner'
           ELSE EXCLUDED.role
         END`,
        [boardId, req.user!.id, role],
      );
      roomManager.updateUserRoleInRoom(boardId, req.user!.id, role);
      res.json({ boardId, role });
    } catch (err) {
      next(err);
    }
  });

  // -------- REST Canvas Objects API (ALWAYS goes through YjsRoomManager!) --------

  router.get('/:boardId/objects', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const objects = await roomManager.getObjects(String(req.params.boardId));
      res.json({ objects, count: objects.length });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:boardId/objects', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const now = Date.now();
      const candidate = {
        ...req.body,
        id: req.body?.id ?? `obj_${crypto.randomBytes(6).toString('hex')}`,
        createdBy: req.user!.id,
        updatedBy: req.user!.id,
        createdAt: now,
        updatedAt: now,
      };
      const obj = BoardObjectSchema.parse(candidate);
      const saved = await roomManager.upsertObjectViaYjs(
        String(req.params.boardId),
        obj,
        req.user!.id,
      );
      res.status(201).json({ object: saved });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:boardId/objects/:objectId', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const patch = PatchObjectSchema.parse(req.body);
      const updated = await roomManager.patchObjectViaYjs(
        String(req.params.boardId),
        String(req.params.objectId),
        patch,
        req.user!.id,
      );
      if (!updated) throw new HttpError(404, 'Object not found');
      res.json({ object: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:boardId/objects/:objectId', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const removed = await roomManager.deleteObjectsViaYjs(
        String(req.params.boardId),
        [String(req.params.objectId)],
        req.user!.id,
      );
      if (removed === 0) throw new HttpError(404, 'Object not found');
      res.json({ removed });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
