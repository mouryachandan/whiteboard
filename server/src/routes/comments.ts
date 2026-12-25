import { Router } from 'express';
import {
  CreateCommentSchema,
  CreateReplySchema,
  extractMentions,
  type CommentThreadDTO,
  type CommentReplyDTO,
} from '@mirro/shared';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireBoardRole } from '../middleware/permissions.js';
import { HttpError } from '../middleware/error.js';
import { resolveAndNotifyMentions } from '../services/notifications.js';

export function createCommentsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // List all comment threads and replies for a board
  router.get('/:boardId/comments', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const boardId = String(req.params.boardId);
      const { rows: threads } = await query<{
        id: string;
        board_id: string;
        object_id: string | null;
        x: number | null;
        y: number | null;
        author_id: string;
        author_name: string;
        author_color: string;
        body: string;
        mentions: string[];
        resolved: boolean;
        resolved_by: string | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT c.*, u.name AS author_name, u.avatar_color AS author_color
         FROM comments c
         JOIN users u ON u.id = c.author_id
         WHERE c.board_id = $1
         ORDER BY c.created_at DESC`,
        [boardId],
      );

      const commentIds = threads.map((t) => t.id);
      const repliesByComment = new Map<string, CommentReplyDTO[]>();
      if (commentIds.length > 0) {
        const { rows: replyRows } = await query<{
          id: string;
          comment_id: string;
          author_id: string;
          author_name: string;
          author_color: string;
          body: string;
          mentions: string[];
          created_at: Date;
          updated_at: Date;
        }>(
          `SELECT r.*, u.name AS author_name, u.avatar_color AS author_color
           FROM comment_replies r
           JOIN users u ON u.id = r.author_id
           WHERE r.comment_id = ANY($1::uuid[])
           ORDER BY r.created_at ASC`,
          [commentIds],
        );
        for (const r of replyRows) {
          const list = repliesByComment.get(r.comment_id) ?? [];
          list.push({
            id: r.id,
            commentId: r.comment_id,
            authorId: r.author_id,
            authorName: r.author_name,
            authorColor: r.author_color,
            body: r.body,
            mentions: Array.isArray(r.mentions) ? r.mentions : [],
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          });
          repliesByComment.set(r.comment_id, list);
        }
      }

      const comments: CommentThreadDTO[] = threads.map((t) => ({
        id: t.id,
        boardId: t.board_id,
        objectId: t.object_id,
        x: t.x,
        y: t.y,
        authorId: t.author_id,
        authorName: t.author_name,
        authorColor: t.author_color,
        body: t.body,
        mentions: Array.isArray(t.mentions) ? t.mentions : [],
        resolved: t.resolved,
        resolvedBy: t.resolved_by,
        createdAt: t.created_at.toISOString(),
        updatedAt: t.updated_at.toISOString(),
        replies: repliesByComment.get(t.id) ?? [],
      }));

      res.json({ comments });
    } catch (err) {
      next(err);
    }
  });

  // Commenter, Editor, and Owner can create comments (Viewer blocked!)
  router.post('/:boardId/comments', requireBoardRole('commenter'), async (req, res, next) => {
    try {
      const input = CreateCommentSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const mentions = extractMentions(input.body);

      const boardRes = await query<{ name: string }>('SELECT name FROM boards WHERE id = $1', [
        boardId,
      ]);
      const boardName = boardRes.rows[0]?.name ?? 'Board';

      const { rows } = await query<{
        id: string;
        board_id: string;
        object_id: string | null;
        x: number | null;
        y: number | null;
        author_id: string;
        body: string;
        mentions: string[];
        resolved: boolean;
        resolved_by: string | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO comments (board_id, object_id, x, y, author_id, body, mentions)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         RETURNING *`,
        [
          boardId,
          input.objectId,
          input.x,
          input.y,
          req.user!.id,
          input.body,
          JSON.stringify(mentions),
        ],
      );
      const c = rows[0];

      await resolveAndNotifyMentions({
        boardId,
        boardName,
        commentId: c.id,
        objectId: c.object_id,
        authorId: req.user!.id,
        authorName: req.user!.name,
        body: c.body,
      });

      const dto: CommentThreadDTO = {
        id: c.id,
        boardId: c.board_id,
        objectId: c.object_id,
        x: c.x,
        y: c.y,
        authorId: c.author_id,
        authorName: req.user!.name,
        authorColor: req.user!.avatarColor,
        body: c.body,
        mentions,
        resolved: c.resolved,
        resolvedBy: c.resolved_by,
        createdAt: c.created_at.toISOString(),
        updatedAt: c.updated_at.toISOString(),
        replies: [],
      };
      res.status(201).json({ comment: dto });
    } catch (err) {
      next(err);
    }
  });

  // Reply to a comment thread
  router.post(
    '/:boardId/comments/:commentId/replies',
    requireBoardRole('commenter'),
    async (req, res, next) => {
      try {
        const input = CreateReplySchema.parse(req.body);
        const boardId = String(req.params.boardId);
        const commentId = String(req.params.commentId);

        const parentRes = await query<{ object_id: string | null; name: string }>(
          `SELECT c.object_id, b.name FROM comments c JOIN boards b ON b.id = c.board_id WHERE c.id = $1 AND c.board_id = $2`,
          [commentId, boardId],
        );
        if (parentRes.rows.length === 0) {
          throw new HttpError(404, 'Comment thread not found');
        }
        const mentions = extractMentions(input.body);
        const { rows } = await query<{
          id: string;
          comment_id: string;
          author_id: string;
          body: string;
          mentions: string[];
          created_at: Date;
          updated_at: Date;
        }>(
          `INSERT INTO comment_replies (comment_id, author_id, body, mentions)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING *`,
          [commentId, req.user!.id, input.body, JSON.stringify(mentions)],
        );
        const r = rows[0];

        await resolveAndNotifyMentions({
          boardId,
          boardName: parentRes.rows[0].name,
          commentId,
          objectId: parentRes.rows[0].object_id,
          authorId: req.user!.id,
          authorName: req.user!.name,
          body: r.body,
        });

        const dto: CommentReplyDTO = {
          id: r.id,
          commentId: r.comment_id,
          authorId: r.author_id,
          authorName: req.user!.name,
          authorColor: req.user!.avatarColor,
          body: r.body,
          mentions,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        };
        res.status(201).json({ reply: dto });
      } catch (err) {
        next(err);
      }
    },
  );

  // Resolve / reopen a comment thread
  router.patch(
    '/:boardId/comments/:commentId',
    requireBoardRole('commenter'),
    async (req, res, next) => {
      try {
        const resolved = Boolean(req.body?.resolved);
        const { rows } = await query(
          `UPDATE comments
           SET resolved = $3, resolved_by = $4, updated_at = NOW()
           WHERE id = $1 AND board_id = $2
           RETURNING id, resolved`,
          [req.params.commentId, req.params.boardId, resolved, resolved ? req.user!.id : null],
        );
        if (rows.length === 0) throw new HttpError(404, 'Comment thread not found');
        res.json({ id: rows[0].id, resolved: rows[0].resolved });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:boardId/comments/:commentId',
    requireBoardRole('commenter'),
    async (req, res, next) => {
      try {
        const { rows } = await query<{ author_id: string }>(
          'SELECT author_id FROM comments WHERE id = $1 AND board_id = $2',
          [req.params.commentId, req.params.boardId],
        );
        if (rows.length === 0) throw new HttpError(404, 'Comment thread not found');
        if (rows[0].author_id !== req.user!.id && req.boardRole !== 'owner') {
          throw new HttpError(403, 'Only the author or board owner can delete this comment');
        }
        await query('DELETE FROM comments WHERE id = $1', [req.params.commentId]);
        res.json({ deleted: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
