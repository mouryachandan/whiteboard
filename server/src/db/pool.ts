import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

function buildPoolConfig(): pg.PoolConfig {
  let connectionString = config.databaseUrl;
  const lower = connectionString.toLowerCase();
  const isCloudHost =
    lower.includes('.neon.tech') ||
    lower.includes('.render.com') ||
    lower.includes('sslmode=require') ||
    lower.includes('sslmode=verify-full') ||
    lower.includes('sslmode=verify-ca');

  const shouldUseSsl =
    config.databaseSsl === 'true' ||
    (config.databaseSsl !== 'false' && isCloudHost);

  if (shouldUseSsl) {
    try {
      const parsed = new URL(connectionString);
      // Avoid pg-connection-string overriding the explicit ssl option below
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('channel_binding');
      connectionString = parsed.toString();
    } catch {
      // Keep original connectionString if URL parsing fails
    }
  }

  return {
    connectionString,
    ssl: shouldUseSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    idleTimeoutMillis: 30_000,
    // Higher timeout helps Neon serverless cold-starts wake up smoothly
    connectionTimeoutMillis: 15_000,
  };
}

export const pool = new Pool(buildPoolConfig());

pool.on('error', (err) => {
  console.error('[pg] Unexpected idle client error:', err.message);
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
