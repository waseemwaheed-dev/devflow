import type { Role } from '@prisma/client';

/**
 * Role-based access control with two roles:
 *  - OWNER, shown as "Admin": full control of the organization.
 *  - MEMBER: works on tasks (create, edit, move, delete, comment, upload files).
 * Every org-scoped route declares the permission it needs; this table is the single source of truth.
 */
export const ROLES = ['OWNER', 'MEMBER'] as const;
export type OrgRole = (typeof ROLES)[number];

const ADMIN = ['OWNER'] as const;
const EVERYONE = ['OWNER', 'MEMBER'] as const;

export const PERMISSIONS = {
  'org:read': EVERYONE,
  'org:update': ADMIN,
  'org:delete': ADMIN,
  'member:invite': ADMIN,
  'member:manage': ADMIN,
  'workspace:manage': ADMIN,
  'project:create': ADMIN,
  'project:update': ADMIN,
  'project:delete': ADMIN,
  'board:manage': ADMIN,
  'task:write': EVERYONE,
  'task:delete': EVERYONE,
  'comment:write': EVERYONE,
  'attachment:write': EVERYONE,
  'analytics:read': EVERYONE,
  'activity:read': EVERYONE,
} as const satisfies Record<string, readonly OrgRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly string[]).includes(role);
}

export function permissionsFor(role: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
}

/** Whether `actor` may change a member's role or remove them: only Admins can. (Leaving yourself is handled separately.) */
export function canChangeRole(actor: Role): boolean {
  return actor === 'OWNER';
}

/** The name people see: OWNER is called "Admin" in the app. */
export const roleLabel = (role: string) => (role === 'OWNER' ? 'Admin' : role === 'MEMBER' ? 'Member' : role.charAt(0) + role.slice(1).toLowerCase());
