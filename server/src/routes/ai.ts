import { Router } from 'express';
import {
  AIClusterRequestSchema,
  AIDiagramRequestSchema,
  AISummaryRequestSchema,
  type AIJobDTO,
  type AIJobType,
  type AIJobStatus,
} from '@mirro/shared';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireBoardRole } from '../middleware/permissions.js';
import { HttpError } from '../middleware/error.js';
import type { YjsRoomManager } from '../services/yjsRoomManager.js';
import type { AIQueueService } from '../services/aiQueue.js';

function mapJobRow(r: {
  id: string;
  board_id: string;
  type: AIJobType;
  status: AIJobStatus;
  requested_by: string;
  input: Record<string, unknown>;
  result: AIJobDTO['result'];
  applied_to_board: boolean;
  error: string | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
}): AIJobDTO {
  return {
    id: r.id,
    boardId: r.board_id,
    type: r.type,
    status: r.status,
    requestedBy: r.requested_by,
    input: r.input,
    result: r.result,
    appliedToBoard: r.applied_to_board,
    error: r.error,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    completedAt: r.completed_at ? r.completed_at.toISOString() : null,
  };
}

export function createAIRouter(
  roomManager: YjsRoomManager,
  aiQueue: AIQueueService,
): Router {
  const router = Router();
  router.use(requireAuth);

  // List recent AI jobs for a board
  router.get('/:boardId/ai/jobs', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const { rows } = await query(
        `SELECT * FROM ai_jobs WHERE board_id = $1 ORDER BY created_at DESC LIMIT 30`,
        [req.params.boardId],
      );
      res.json({ jobs: rows.map((r) => mapJobRow(r as Parameters<typeof mapJobRow>[0])) });
    } catch (err) {
      next(err);
    }
  });

  // Poll a single AI job
  router.get('/:boardId/ai/jobs/:jobId', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const { rows } = await query(
        `SELECT * FROM ai_jobs WHERE id = $1 AND board_id = $2`,
        [req.params.jobId, req.params.boardId],
      );
      if (rows.length === 0) throw new HttpError(404, 'AI job not found');
      res.json({ job: mapJobRow(rows[0] as Parameters<typeof mapJobRow>[0]) });
    } catch (err) {
      next(err);
    }
  });

  // A. Sticky Note Clustering (Editor or Owner)
  router.post('/:boardId/ai/cluster', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const input = AIClusterRequestSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const objects = await roomManager.getObjects(boardId);
      const notes = objects
        .filter((o) => o.type === 'sticky' && input.noteIds.includes(o.id))
        .map((o) => ({ id: o.id, text: o.text.trim(), x: o.x, y: o.y }))
        .filter((n) => n.text.length > 0);

      if (notes.length < 2) {
        throw new HttpError(400, 'Select at least 2 sticky notes with text to cluster.');
      }

      const jobInput = {
        notes,
        anchorX: input.anchorX,
        anchorY: input.anchorY,
      };
      const { rows } = await query(
        `INSERT INTO ai_jobs (board_id, type, status, requested_by, input)
         VALUES ($1, 'cluster', 'queued', $2, $3::jsonb)
         RETURNING *`,
        [boardId, req.user!.id, JSON.stringify(jobInput)],
      );
      const job = mapJobRow(rows[0] as Parameters<typeof mapJobRow>[0]);

      await aiQueue.enqueueJob({
        jobId: job.id,
        boardId,
        type: 'cluster',
        requestedBy: req.user!.id,
        input: jobInput,
      });

      res.status(202).json({ job });
    } catch (err) {
      next(err);
    }
  });

  // B. Text-to-Diagram Generation (Editor or Owner)
  router.post('/:boardId/ai/diagram', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const input = AIDiagramRequestSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const jobInput = {
        prompt: input.prompt,
        originX: input.originX,
        originY: input.originY,
      };
      const { rows } = await query(
        `INSERT INTO ai_jobs (board_id, type, status, requested_by, input)
         VALUES ($1, 'diagram', 'queued', $2, $3::jsonb)
         RETURNING *`,
        [boardId, req.user!.id, JSON.stringify(jobInput)],
      );
      const job = mapJobRow(rows[0] as Parameters<typeof mapJobRow>[0]);

      await aiQueue.enqueueJob({
        jobId: job.id,
        boardId,
        type: 'diagram',
        requestedBy: req.user!.id,
        input: jobInput,
      });

      res.status(202).json({ job });
    } catch (err) {
      next(err);
    }
  });

  // C. Board Summary and Action Items (Commenter/Editor/Owner/Viewer with access can read summary)
  router.post('/:boardId/ai/summary', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const input = AISummaryRequestSchema.parse(req.body ?? {});
      const boardId = String(req.params.boardId);
      const objects = await roomManager.getObjects(boardId);
      const { rows: commentRows } = await query<{ body: string; author_name: string }>(
        `SELECT c.body, u.name AS author_name
         FROM comments c
         JOIN users u ON u.id = c.author_id
         WHERE c.board_id = $1
         ORDER BY c.created_at DESC LIMIT 100`,
        [boardId],
      );

      const compactObjects = objects.slice(0, 500).map((o) => ({
        id: o.id,
        type: o.type,
        text: o.text,
        title: o.type === 'frame' ? o.title : undefined,
        theme: o.type === 'sticky' ? o.theme : undefined,
      }));

      const jobInput = {
        focus: input.focus,
        objects: compactObjects,
        comments: commentRows.map((c) => `${c.author_name}: ${c.body}`),
        totalObjects: objects.length,
      };

      const { rows } = await query(
        `INSERT INTO ai_jobs (board_id, type, status, requested_by, input)
         VALUES ($1, 'summary', 'queued', $2, $3::jsonb)
         RETURNING *`,
        [boardId, req.user!.id, JSON.stringify({ focus: input.focus, objectCount: objects.length })],
      );
      const job = mapJobRow(rows[0] as Parameters<typeof mapJobRow>[0]);

      await aiQueue.enqueueJob({
        jobId: job.id,
        boardId,
        type: 'summary',
        requestedBy: req.user!.id,
        input: jobInput,
      });

      res.status(202).json({ job });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
