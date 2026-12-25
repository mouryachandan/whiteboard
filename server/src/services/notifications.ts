import { extractMentions, type NotificationDTO } from '@mirro/shared';
import { query } from '../db/pool.js';

export async function createNotification(input: {
  userId: string;
  type: NotificationDTO['type'];
  title: string;
  body: string;
  boardId?: string | null;
  commentId?: string | null;
  objectId?: string | null;
}): Promise<NotificationDTO> {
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
    `INSERT INTO notifications (user_id, type, title, body, board_id, comment_id, object_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      input.userId,
      input.type,
      input.title.slice(0, 160),
      input.body.slice(0, 1000),
      input.boardId ?? null,
      input.commentId ?? null,
      input.objectId ?? null,
    ],
  );
  const r = rows[0];
  const dto: NotificationDTO = {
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
  };

  return dto;
}

/**
 * Resolves @mentions in comment text against users who have access to the board/workspace.
 * Matches by email prefix, normalized full name (dots/underscores removed), or first name.
 */
export async function resolveAndNotifyMentions(input: {
  boardId: string;
  boardName: string;
  commentId: string;
  objectId: string | null;
  authorId: string;
  authorName: string;
  body: string;
}): Promise<string[]> {
  const handles = extractMentions(input.body);
  if (handles.length === 0) return [];

  const { rows: collaborators } = await query<{
    id: string;
    name: string;
    email: string;
  }>(
    `SELECT DISTINCT u.id, u.name, u.email
     FROM users u
     LEFT JOIN board_members bm ON bm.user_id = u.id AND bm.board_id = $1
     LEFT JOIN boards b ON b.id = $1
     LEFT JOIN workspace_members wm ON wm.user_id = u.id AND wm.workspace_id = b.workspace_id
     LEFT JOIN workspaces w ON w.id = b.workspace_id
     WHERE bm.user_id IS NOT NULL
        OR wm.user_id IS NOT NULL
        OR w.owner_id = u.id
        OR b.created_by = u.id`,
    [input.boardId],
  );

  const matchedIds = new Set<string>();
  const matchedLabels: string[] = [];

  for (const handle of handles) {
    const normalized = handle.replace(/[._-]/g, '').toLowerCase();
    const user = collaborators.find((c) => {
      const emailLocal = c.email.split('@')[0].toLowerCase();
      const emailNorm = emailLocal.replace(/[._-]/g, '');
      const nameNorm = c.name.replace(/\s+/g, '').toLowerCase();
      const firstName = c.name.split(/\s+/)[0].toLowerCase();
      return (
        emailLocal === handle ||
        emailNorm === normalized ||
        nameNorm === normalized ||
        firstName === handle
      );
    });
    if (user && user.id !== input.authorId && !matchedIds.has(user.id)) {
      matchedIds.add(user.id);
      matchedLabels.push(user.name);
      await createNotification({
        userId: user.id,
        type: 'mention',
        title: `${input.authorName} mentioned you on "${input.boardName}"`,
        body: input.body.slice(0, 220),
        boardId: input.boardId,
        commentId: input.commentId,
        objectId: input.objectId,
      });
    }
  }

  return Array.from(matchedIds);
}
