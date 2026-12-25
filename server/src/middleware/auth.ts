import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { UserSummary } from '@mirro/shared';
import { query } from '../db/pool.js';

export interface AuthPayload {
  sub: string;
  email: string;
  name: string;
  avatarColor: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: UserSummary;
    }
  }
}

export function signToken(user: UserSummary): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      avatarColor: user.avatarColor,
    } satisfies AuthPayload,
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] },
  );
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as AuthPayload;
    if (!decoded?.sub) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  try {
    const { rows } = await query<{
      id: string;
      name: string;
      email: string;
      avatar_color: string;
    }>('SELECT id, name, email, avatar_color FROM users WHERE id = $1', [payload.sub]);
    if (rows.length === 0) {
      res.status(401).json({ error: 'User account not found' });
      return;
    }
    req.user = {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      avatarColor: rows[0].avatar_color,
    };
    next();
  } catch (err) {
    next(err);
  }
}
