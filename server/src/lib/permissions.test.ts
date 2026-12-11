import { describe, expect, it } from 'vitest';
import { PERMISSIONS, can, canChangeRole, permissionsFor, roleLabel } from './permissions.js';

describe('can', () => {
  it('gives Admins every permission', () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) expect(can('OWNER', p)).toBe(true);
  });

  it('lets Members work on tasks', () => {
    expect(can('MEMBER', 'org:read')).toBe(true);
    expect(can('MEMBER', 'task:write')).toBe(true);
    expect(can('MEMBER', 'task:delete')).toBe(true);
    expect(can('MEMBER', 'comment:write')).toBe(true);
    expect(can('MEMBER', 'attachment:write')).toBe(true);
  });

  it('keeps organization, project and member management for Admins', () => {
    for (const p of ['org:update', 'org:delete', 'member:invite', 'member:manage', 'workspace:manage', 'project:create', 'project:update', 'project:delete', 'board:manage'] as const) {
      expect(can('MEMBER', p)).toBe(false);
    }
  });

  it('gives Admins more permissions than Members', () => {
    expect(permissionsFor('OWNER').length).toBeGreaterThan(permissionsFor('MEMBER').length);
  });

  it('only knows the two roles', () => {
    for (const roles of Object.values(PERMISSIONS)) for (const r of roles) expect(['OWNER', 'MEMBER']).toContain(r);
  });
});

describe('canChangeRole', () => {
  it('allows only Admins to change roles or remove people', () => {
    expect(canChangeRole('OWNER')).toBe(true);
    expect(canChangeRole('MEMBER')).toBe(false);
  });
});

describe('roleLabel', () => {
  it('calls OWNER "Admin"', () => {
    expect(roleLabel('OWNER')).toBe('Admin');
    expect(roleLabel('MEMBER')).toBe('Member');
  });
});
