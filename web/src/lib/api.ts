import type {
  UserSummary,
  WorkspaceDTO,
  BoardDTO,
  Role,
  ShareLinkDTO,
  CollaboratorDTO,
  BoardVersionDTO,
  CommentThreadDTO,
  CommentReplyDTO,
  NotificationDTO,
  AIJobDTO,
  BoardObject,
} from '@mirro/shared';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
const TOKEN_KEY = 'mirro_jwt_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON response
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, String(json.error ?? `Request failed (${res.status})`));
  }
  return json as T;
}

export const api = {
  auth: {
    register: (data: { name: string; email: string; password: string }) =>
      request<{ token: string; user: UserSummary; defaultBoardId?: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    login: (data: { email: string; password: string }) =>
      request<{ token: string; user: UserSummary }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    me: () => request<{ user: UserSummary }>('/auth/me'),
  },

  workspaces: {
    list: () => request<{ workspaces: WorkspaceDTO[] }>('/workspaces'),
    create: (data: { name: string; description?: string }) =>
      request<{ workspace: WorkspaceDTO }>('/workspaces', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (workspaceId: string, data: { name?: string; description?: string }) =>
      request<{ workspace: WorkspaceDTO }>(`/workspaces/${workspaceId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (workspaceId: string) =>
      request<{ deleted: boolean }>(`/workspaces/${workspaceId}`, { method: 'DELETE' }),
  },

  boards: {
    list: (workspaceId?: string) =>
      request<{ boards: BoardDTO[] }>(
        workspaceId ? `/boards?workspaceId=${encodeURIComponent(workspaceId)}` : '/boards',
      ),
    get: (boardId: string) =>
      request<{ board: BoardDTO; roomStats: Record<string, unknown> | null }>(`/boards/${boardId}`),
    create: (data: {
      workspaceId: string;
      name: string;
      description?: string;
      thumbnailColor?: string;
      template?: 'blank' | 'brainstorm' | 'architecture' | 'retro';
    }) =>
      request<{ board: BoardDTO }>('/boards', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (boardId: string, data: { name?: string; description?: string }) =>
      request<{ board: BoardDTO }>(`/boards/${boardId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (boardId: string) =>
      request<{ deleted: boolean }>(`/boards/${boardId}`, { method: 'DELETE' }),
    collaborators: (boardId: string) =>
      request<{ collaborators: CollaboratorDTO[] }>(`/boards/${boardId}/collaborators`),
    inviteMember: (boardId: string, email: string, role: Role) =>
      request<{ collaborator: CollaboratorDTO }>(`/boards/${boardId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      }),
    updateMemberRole: (boardId: string, userId: string, role: Role) =>
      request<{ updated: boolean; role: Role }>(`/boards/${boardId}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    removeMember: (boardId: string, userId: string) =>
      request<{ removed: boolean }>(`/boards/${boardId}/members/${userId}`, {
        method: 'DELETE',
      }),
    listShareLinks: (boardId: string) =>
      request<{ links: ShareLinkDTO[] }>(`/boards/${boardId}/share-links`),
    createShareLink: (boardId: string, role: 'editor' | 'commenter' | 'viewer') =>
      request<{ link: ShareLinkDTO }>(`/boards/${boardId}/share-links`, {
        method: 'POST',
        body: JSON.stringify({ role, expiresInHours: 168 }),
      }),
    revokeShareLink: (boardId: string, linkId: string) =>
      request<{ revoked: boolean }>(`/boards/${boardId}/share-links/${linkId}`, {
        method: 'DELETE',
      }),
    joinByToken: (token: string) =>
      request<{ boardId: string; role: Role }>(`/boards/join/${encodeURIComponent(token)}`, {
        method: 'POST',
      }),
    getObjects: (boardId: string) =>
      request<{ objects: BoardObject[]; count: number }>(`/boards/${boardId}/objects`),
  },

  versions: {
    list: (boardId: string) => request<{ versions: BoardVersionDTO[] }>(`/boards/${boardId}/versions`),
    create: (boardId: string, label: string) =>
      request<{ version: BoardVersionDTO }>(`/boards/${boardId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ label }),
      }),
    restore: (boardId: string, versionId: string) =>
      request<{ version: BoardVersionDTO; restoredObjectCount: number }>(
        `/boards/${boardId}/versions/${versionId}/restore`,
        { method: 'POST' },
      ),
  },

  comments: {
    list: (boardId: string) => request<{ comments: CommentThreadDTO[] }>(`/boards/${boardId}/comments`),
    create: (
      boardId: string,
      data: { objectId?: string | null; x?: number | null; y?: number | null; body: string },
    ) =>
      request<{ comment: CommentThreadDTO }>(`/boards/${boardId}/comments`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    reply: (boardId: string, commentId: string, body: string) =>
      request<{ reply: CommentReplyDTO }>(`/boards/${boardId}/comments/${commentId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    setResolved: (boardId: string, commentId: string, resolved: boolean) =>
      request<{ id: string; resolved: boolean }>(`/boards/${boardId}/comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      }),
    remove: (boardId: string, commentId: string) =>
      request<{ deleted: boolean }>(`/boards/${boardId}/comments/${commentId}`, {
        method: 'DELETE',
      }),
  },

  notifications: {
    list: () => request<{ notifications: NotificationDTO[]; unreadCount: number }>('/notifications'),
    markRead: (id: string) =>
      request<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'POST' }),
    markAllRead: () => request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),
  },

  ai: {
    listJobs: (boardId: string) => request<{ jobs: AIJobDTO[] }>(`/boards/${boardId}/ai/jobs`),
    getJob: (boardId: string, jobId: string) =>
      request<{ job: AIJobDTO }>(`/boards/${boardId}/ai/jobs/${jobId}`),
    cluster: (boardId: string, noteIds: string[], anchorX?: number, anchorY?: number) =>
      request<{ job: AIJobDTO }>(`/boards/${boardId}/ai/cluster`, {
        method: 'POST',
        body: JSON.stringify({ noteIds, anchorX, anchorY }),
      }),
    diagram: (boardId: string, prompt: string, originX?: number, originY?: number) =>
      request<{ job: AIJobDTO }>(`/boards/${boardId}/ai/diagram`, {
        method: 'POST',
        body: JSON.stringify({ prompt, originX, originY }),
      }),
    summary: (boardId: string, focus?: string) =>
      request<{ job: AIJobDTO }>(`/boards/${boardId}/ai/summary`, {
        method: 'POST',
        body: JSON.stringify({ focus }),
      }),
  },
};

export function buildWebSocketUrl(boardId: string, token: string): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  if (configured) {
    if (configured.startsWith('ws://') || configured.startsWith('wss://')) {
      return `${configured}?boardId=${encodeURIComponent(boardId)}&token=${encodeURIComponent(token)}`;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${configured}?boardId=${encodeURIComponent(boardId)}&token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?boardId=${encodeURIComponent(boardId)}&token=${encodeURIComponent(token)}`;
}
