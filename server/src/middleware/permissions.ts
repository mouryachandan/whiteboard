import type { Request, Response, NextFunction } from 'express';
import { hasMinimumRole, highestRole, type Role } from '@mirro/shared';
import { query } from '../db/pool.js';

declare global {
  namespace Express {
    interface Request {
      workspaceRole?: Role;
      boardRole?: Role;
      boardWorkspaceId?: string;
    }
  }
}

export async function getEffectiveWorkspaceRole(
  workspaceId: string,
  userId: string,
): Promise<Role | null> {
  const { rows } = await query<{ owner_id: string; member_role: Role | null }>(
    `SELECT w.owner_id, wm.role AS member_role
     FROM workspaces w
     LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $2
     WHERE w.id = $1`,
    [workspaceId, userId],
  );
  if (rows.length === 0) return null;
  if (rows[0].owner_id === userId) return 'owner';
  return rows[0].member_role ?? null;
}

export async function getEffectiveBoardRole(
  boardId: string,
  userId: string,
): Promise<{ role: Role | null; workspaceId: string | null }> {
  const { rows } = await query<{
    workspace_id: string;
    ws_owner_id: string;
    ws_role: Role | null;
    board_role: Role | null;
    board_creator: string;
  }>(
    `SELECT b.workspace_id,
            w.owner_id AS ws_owner_id,
            wm.role AS ws_role,
            bm.role AS board_role,
            b.created_by AS board_creator
     FROM boards b
     JOIN workspaces w ON w.id = b.workspace_id
     LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $2
     LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = $2
     WHERE b.id = $1`,
    [boardId, userId],
  );
  if (rows.length === 0) return { role: null, workspaceId: null };
  const row = rows[0];
  let role: Role | null = null;
  if (row.ws_owner_id === userId || row.board_creator === userId) {
    role = 'owner';
  } else {
    role = highestRole(row.ws_role, row.board_role);
  }
  return { role, workspaceId: row.workspace_id };
}

export function requireWorkspaceRole(minRole: Role, paramName = 'workspaceId') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const workspaceId = String(req.params[paramName] ?? req.body?.workspaceId ?? '');
      if (!workspaceId || !req.user) {
        res.status(400).json({ error: 'Missing workspaceId' });
        return;
      }
      const role = await getEffectiveWorkspaceRole(workspaceId, req.user.id);
      if (!role) {
        res.status(404).json({ error: 'Workspace not found or access denied' });
        return;
      }
      if (!hasMinimumRole(role, minRole)) {
        res.status(403).json({ error: `Requires ${minRole} role in workspace` });
        return;
      }
      req.workspaceRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireBoardRole(minRole: Role, paramName = 'boardId') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const boardId = String(req.params[paramName] ?? req.body?.boardId ?? '');
      if (!boardId || !req.user) {
        res.status(400).json({ error: 'Missing boardId' });
        return;
      }
      const { role, workspaceId } = await getEffectiveBoardRole(boardId, req.user.id);
      if (!workspaceId) {
        res.status(404).json({ error: 'Board not found' });
        return;
      }
      if (!role) {
        res.status(403).json({ error: 'You do not have access to this board' });
        return;
      }
      if (!hasMinimumRole(role, minRole)) {
        res.status(403).json({
          error: `Permission denied: requires "${minRole}" role (your role is "${role}")`,
        });
        return;
      }
      req.boardRole = role;
      req.boardWorkspaceId = workspaceId;
      next();
    } catch (err) {
      next(err);
    }
  };
}
