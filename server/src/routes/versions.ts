import { Router } from 'express';
import { CreateVersionSchema } from '@mirro/shared';
import { requireAuth } from '../middleware/auth.js';
import { requireBoardRole } from '../middleware/permissions.js';
import { HttpError } from '../middleware/error.js';
import type { PersistenceStore } from '../services/persistence.js';
import type { YjsRoomManager } from '../services/yjsRoomManager.js';

export function createVersionsRouter(
  roomManager: YjsRoomManager,
  store: PersistenceStore,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/:boardId/versions', requireBoardRole('viewer'), async (req, res, next) => {
    try {
      const versions = await store.listVersions(String(req.params.boardId));
      res.json({ versions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:boardId/versions', requireBoardRole('editor'), async (req, res, next) => {
    try {
      const input = CreateVersionSchema.parse(req.body);
      const boardId = String(req.params.boardId);
      const version = await roomManager.createVersion(boardId, input.label, 'manual', req.user!.id);
      await roomManager.compactRoom(boardId);
      res.status(201).json({ version });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:boardId/versions/:versionId/restore',
    requireBoardRole('editor'),
    async (req, res, next) => {
      try {
        const result = await roomManager.restoreVersion(
          String(req.params.boardId),
          String(req.params.versionId),
          req.user!.id,
        );
        res.json(result);
      } catch (err) {
        if (err instanceof Error && err.message === 'VERSION_NOT_FOUND') {
          next(new HttpError(404, 'Board version not found'));
          return;
        }
        next(err);
      }
    },
  );

  return router;
}
