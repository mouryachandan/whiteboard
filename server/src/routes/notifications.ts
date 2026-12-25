import { Router } from 'express';
import type { NotificationDTO } from '@mirro/shared';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

export function createNotificationsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const { rows } = await query<{
        id: string;
        user_id: string;
        type: NotificationDTO['type'];
        title: string;
        body: string;
        board_id: string | null;
        comment_id: string | null;
        object_id: string | null;
        read_at: Date | null;
        created_at: Date;
      }>(
        `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [req.user!.id],
      );
      const notifications: NotificationDTO[] = rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        type: r.type,
        title: r.title,
        body: r.body,
        boardId: r.board_id,
        commentId: r.comment_id,
        objectId: r.object_id,
        readAt: r.read_at ? r.read_at.toISOString() : null,
        createdAt: r.created_at.toISOString(),
      }));
      const unreadCount = notifications.filter((n) => !n.readAt).length;
      res.json({ notifications, unreadCount });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:notificationId/read', async (req, res, next) => {
    try {
      await query(
        `UPDATE notifications SET read_at = NOW() WHERE id = $1 AND user_id = $2`,
        [req.params.notificationId, req.user!.id],
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/read-all', async (req, res, next) => {
    try {
      await query(
        `UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`,
        [req.user!.id],
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
