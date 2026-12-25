import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  RegisterSchema,
  LoginSchema,
  pickCollaboratorColor,
  seedTemplateIntoDoc,
  type UserSummary,
} from '@mirro/shared';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import type { YjsRoomManager } from '../services/yjsRoomManager.js';

export function createAuthRouter(roomManager: YjsRoomManager): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const input = RegisterSchema.parse(req.body);
      const existing = await query('SELECT id FROM users WHERE email = $1', [input.email]);
      if (existing.rows.length > 0) {
        throw new HttpError(409, 'An account with that email already exists');
      }
      const passwordHash = await bcrypt.hash(input.password, 10);
      const avatarColor = pickCollaboratorColor(input.email);

      const { user, defaultBoardId } = await withTransaction(async (client) => {
        const uRes = await client.query<{
          id: string;
          name: string;
          email: string;
          avatar_color: string;
        }>(
          `INSERT INTO users (name, email, password_hash, avatar_color)
           VALUES ($1, $2, $3, $4)
           RETURNING id, name, email, avatar_color`,
          [input.name, input.email, passwordHash, avatarColor],
        );
        const u: UserSummary = {
          id: uRes.rows[0].id,
          name: uRes.rows[0].name,
          email: uRes.rows[0].email,
          avatarColor: uRes.rows[0].avatar_color,
        };

        // Provision a starter workspace & welcome board for instant productivity
        const wsRes = await client.query<{ id: string }>(
          `INSERT INTO workspaces (name, description, owner_id)
           VALUES ($1, $2, $3) RETURNING id`,
          [`${u.name.split(' ')[0]}'s Workspace`, 'Personal collaborative workspace', u.id],
        );
        await client.query(
          `INSERT INTO workspace_members (workspace_id, user_id, role)
           VALUES ($1, $2, 'owner')`,
          [wsRes.rows[0].id, u.id],
        );
        const boardRes = await client.query<{ id: string }>(
          `INSERT INTO boards (workspace_id, name, description, thumbnail_color, created_by)
           VALUES ($1, $2, $3, '#4F46E5', $4) RETURNING id`,
          [
            wsRes.rows[0].id,
            'Product Brainstorm',
            'Try selecting sticky notes and clicking AI Cluster!',
            u.id,
          ],
        );
        await client.query(
          `INSERT INTO board_members (board_id, user_id, role)
           VALUES ($1, $2, 'owner')`,
          [boardRes.rows[0].id, u.id],
        );

        return { user: u, defaultBoardId: boardRes.rows[0].id };
      });

      await roomManager.createSeededBoardSnapshot(defaultBoardId, (doc) => {
        seedTemplateIntoDoc(doc, 'brainstorm', user.id, user.name);
      });

      const token = signToken(user);
      res.status(201).json({ token, user, defaultBoardId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const input = LoginSchema.parse(req.body);
      const { rows } = await query<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
        avatar_color: string;
      }>('SELECT id, name, email, password_hash, avatar_color FROM users WHERE email = $1', [
        input.email,
      ]);
      if (rows.length === 0) {
        throw new HttpError(401, 'Invalid email or password');
      }
      const match = await bcrypt.compare(input.password, rows[0].password_hash);
      if (!match) {
        throw new HttpError(401, 'Invalid email or password');
      }
      const user: UserSummary = {
        id: rows[0].id,
        name: rows[0].name,
        email: rows[0].email,
        avatarColor: rows[0].avatar_color,
      };
      const token = signToken(user);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
