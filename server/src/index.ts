import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { verifyToken } from './middleware/auth.js';
import { getEffectiveBoardRole } from './middleware/permissions.js';
import { errorHandler } from './middleware/error.js';
import { PostgresPersistenceStore } from './services/persistence.js';
import { YjsRoomManager } from './services/yjsRoomManager.js';
import { AIQueueService } from './services/aiQueue.js';
import { resolveProvider } from './ai/llm.js';
import { createAuthRouter } from './routes/auth.js';
import { createWorkspacesRouter } from './routes/workspaces.js';
import { createBoardsRouter } from './routes/boards.js';
import { createVersionsRouter } from './routes/versions.js';
import { createCommentsRouter } from './routes/comments.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createAIRouter } from './routes/ai.js';

async function main() {
  await runMigrations();

  const store = new PostgresPersistenceStore();

  // Single-instance deployment: Yjs rooms broadcast directly in memory (no Redis required)
  const roomManager = new YjsRoomManager({
    store,
    snapshotIntervalMs: config.yjsSnapshotIntervalMs,
    compactThreshold: config.yjsCompactThreshold,
    idleRoomTtlMs: config.yjsIdleRoomTtlMs,
  });
  await roomManager.init();

  const aiQueue = new AIQueueService(roomManager);

  const app = express();
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'mirro-server',
        instanceId: config.instanceId,
        postgres: 'connected',
        aiProvider: resolveProvider(),
        activeRooms: roomManager.getActiveRoomCount(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'degraded',
        error: err instanceof Error ? err.message : 'Health check failed',
      });
    }
  });

  app.use('/api/auth', createAuthRouter(roomManager));
  app.use('/api/workspaces', createWorkspacesRouter());
  app.use('/api/boards', createBoardsRouter(roomManager));
  app.use('/api/boards', createVersionsRouter(roomManager, store));
  app.use('/api/boards', createCommentsRouter());
  app.use('/api/boards', createAIRouter(roomManager, aiQueue));
  app.use('/api/notifications', createNotificationsRouter());

  app.use(errorHandler);

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const boardId = url.searchParams.get('boardId');
      const token = url.searchParams.get('token');

      if (!boardId || !token) {
        ws.close(4400, 'Missing boardId or token');
        return;
      }
      const payload = verifyToken(token);
      if (!payload) {
        ws.close(4401, 'Invalid or expired token');
        return;
      }
      const { role, workspaceId } = await getEffectiveBoardRole(boardId, payload.sub);
      if (!workspaceId || !role) {
        ws.close(4403, 'Access denied to board');
        return;
      }

      await roomManager.attachClient(boardId, ws, {
        userId: payload.sub,
        userName: payload.name,
        avatarColor: payload.avatarColor,
        role,
      });
    } catch (err) {
      console.error('[ws] Connection setup error:', err);
      ws.close(1011, 'Server error');
    }
  });

  server.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[mirro-server] Listening on http://0.0.0.0:${config.port} (WS: /ws, AI: ${resolveProvider()})`,
    );
  });

  const shutdown = async () => {
    console.log('[mirro-server] Shutting down gracefully...');
    wss.close();
    server.close();
    await roomManager.destroyAll();
    await aiQueue.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[mirro-server] Fatal startup error:', err);
  process.exit(1);
});
