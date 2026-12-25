import 'dotenv/config';
import crypto from 'node:crypto';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-mirro-secret-change-in-production-32chars',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://mirro:mirro@localhost:5432/mirro',
  databaseSsl: process.env.DATABASE_SSL,
  aiProvider: (process.env.AI_PROVIDER ?? 'auto') as 'auto' | 'openai' | 'gemini' | 'heuristic',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
  yjsSnapshotIntervalMs: Number(process.env.YJS_SNAPSHOT_INTERVAL_MS ?? 30_000),
  yjsCompactThreshold: Number(process.env.YJS_COMPACT_UPDATE_THRESHOLD ?? 50),
  yjsIdleRoomTtlMs: Number(process.env.YJS_IDLE_ROOM_TTL_MS ?? 300_000),
  instanceId: process.env.INSTANCE_ID ?? `srv_${crypto.randomBytes(6).toString('hex')}`,
} as const;
