export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';

const ROLE_RANK: Record<Role, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export interface RoleCapabilities {
  canEditObjects: boolean;
  canComment: boolean;
  canRestoreVersion: boolean;
  canManageMembers: boolean;
  canDeleteBoard: boolean;
}

export function hasMinimumRole(role: Role | null | undefined, minRole: Role): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export function highestRole(
  a: Role | null | undefined,
  b: Role | null | undefined,
): Role | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return ROLE_RANK[a] >= ROLE_RANK[b] ? a : b;
}

export function getRoleCapabilities(role: Role | null | undefined): RoleCapabilities {
  return {
    canEditObjects: hasMinimumRole(role, 'editor'),
    canComment: hasMinimumRole(role, 'commenter'),
    canRestoreVersion: hasMinimumRole(role, 'editor'),
    canManageMembers: hasMinimumRole(role, 'owner'),
    canDeleteBoard: hasMinimumRole(role, 'owner'),
  };
}

