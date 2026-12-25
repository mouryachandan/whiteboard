import { Router } from 'express';
import {
  CreateWorkspaceSchema,
  UpdateWorkspaceSchema,
  AddMemberSchema,
  UpdateMemberRoleSchema,
  type WorkspaceDTO,
  type Role,
} from '@mirro/shared';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireWorkspaceRole } from '../middleware/permissions.js';
import { HttpError } from '../middleware/error.js';
import { createNotification } from '../services/notifications.js';

export function createWorkspacesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // List workspaces user owns or belongs to (including workspaces containing shared boards)
  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { rows } = await query<{
        id: string;
        name: string;
        description: string;
        owner_id: string;
        role: Role;
        board_count: string;
        member_count: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT w.id, w.name, w.description, w.owner_id,
                CASE WHEN w.owner_id = $1 THEN 'owner' ELSE COALESCE(wm.role, 'viewer') END AS role,
                (SELECT COUNT(*) FROM boards b WHERE b.workspace_id = w.id) AS board_count,
                (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id) AS member_count,
                w.created_at, w.updated_at
         FROM workspaces w
         LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $1
         WHERE w.owner_id = $1
            OR wm.user_id IS NOT NULL
            OR EXISTS (
              SELECT 1 FROM boards b
              JOIN board_members bm ON bm.board_id = b.id
              WHERE b.workspace_id = w.id AND bm.user_id = $1
            )
         ORDER BY w.updated_at DESC`,
        [userId],
      );

      const workspaces: WorkspaceDTO[] = rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        ownerId: r.owner_id,
        role: r.role,
        boardCount: Number(r.board_count),
        memberCount: Number(r.member_count),
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
      }));
      res.json({ workspaces });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const input = CreateWorkspaceSchema.parse(req.body);
      const userId = req.user!.id;
      const ws = await withTransaction(async (client) => {
        const r = await client.query<{
          id: string;
          name: string;
          description: string;
          owner_id: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `INSERT INTO workspaces (name, description, owner_id)
           VALUES ($1, $2, $3)
           RETURNING *`,
          [input.name, input.description, userId],
        );
        await client.query(
          `INSERT INTO workspace_members (workspace_id, user_id, role)
           VALUES ($1, $2, 'owner')`,
          [r.rows[0].id, userId],
        );
        return r.rows[0];
      });

      const dto: WorkspaceDTO = {
        id: ws.id,
        name: ws.name,
        description: ws.description,
        ownerId: ws.owner_id,
        role: 'owner',
        boardCount: 0,
        memberCount: 1,
        createdAt: ws.created_at.toISOString(),
        updatedAt: ws.updated_at.toISOString(),
      };
      res.status(201).json({ workspace: dto });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:workspaceId', requireWorkspaceRole('owner'), async (req, res, next) => {
    try {
      const input = UpdateWorkspaceSchema.parse(req.body);
      const { workspaceId } = req.params;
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
      if (fields.length === 0) {
        throw new HttpError(400, 'No fields to update');
      }
      fields.push('updated_at = NOW()');
      values.push(workspaceId);
      const { rows } = await query<{
        id: string;
        name: string;
        description: string;
        owner_id: string;
        created_at: Date;
        updated_at: Date;
      }>(`UPDATE workspaces SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`, values);

      const ws = rows[0];
      res.json({
        workspace: {
          id: ws.id,
          name: ws.name,
          description: ws.description,
          ownerId: ws.owner_id,
          role: 'owner' as Role,
          createdAt: ws.created_at.toISOString(),
          updatedAt: ws.updated_at.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:workspaceId', requireWorkspaceRole('owner'), async (req, res, next) => {
    try {
      await query('DELETE FROM workspaces WHERE id = $1', [req.params.workspaceId]);
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:workspaceId/members', requireWorkspaceRole('viewer'), async (req, res, next) => {
    try {
      const { rows } = await query<{
        user_id: string;
        name: string;
        email: string;
        avatar_color: string;
        role: Role;
      }>(
        `SELECT u.id AS user_id, u.name, u.email, u.avatar_color, wm.role
         FROM workspace_members wm
         JOIN users u ON u.id = wm.user_id
         WHERE wm.workspace_id = $1
         ORDER BY wm.created_at ASC`,
        [req.params.workspaceId],
      );
      res.json({
        members: rows.map((r) => ({
          userId: r.user_id,
          name: r.name,
          email: r.email,
          avatarColor: r.avatar_color,
          role: r.role,
          source: 'workspace',
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:workspaceId/members', requireWorkspaceRole('owner'), async (req, res, next) => {
    try {
      const input = AddMemberSchema.parse(req.body);
      const { workspaceId } = req.params;
      const userRes = await query<{ id: string; name: string; email: string; avatar_color: string }>(
        'SELECT id, name, email, avatar_color FROM users WHERE email = $1',
        [input.email],
      );
      if (userRes.rows.length === 0) {
        throw new HttpError(404, 'No user found with that email address');
      }
      const target = userRes.rows[0];
      await query(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [workspaceId, target.id, input.role],
      );
      await createNotification({
        userId: target.id,
        type: 'share',
        title: `Added to a workspace as ${input.role}`,
        body: `${req.user!.name} granted you ${input.role} access.`,
      });
      res.status(201).json({
        member: {
          userId: target.id,
          name: target.name,
          email: target.email,
          avatarColor: target.avatar_color,
          role: input.role,
          source: 'workspace',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:workspaceId/members/:userId',
    requireWorkspaceRole('owner'),
    async (req, res, next) => {
      try {
        const input = UpdateMemberRoleSchema.parse(req.body);
        await query(
          `UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2`,
          [req.params.workspaceId, req.params.userId, input.role],
        );
        res.json({ updated: true, role: input.role });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:workspaceId/members/:userId',
    requireWorkspaceRole('owner'),
    async (req, res, next) => {
      try {
        await query(`DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, [
          req.params.workspaceId,
          req.params.userId,
        ]);
        res.json({ removed: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
