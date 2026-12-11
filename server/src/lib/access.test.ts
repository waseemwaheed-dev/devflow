import { describe, expect, it } from 'vitest';
import { accessibleProjectIds, hasProjectAccess } from './access.js';

const A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('project access', () => {
  it('gives Admins every project, whatever is stored', () => {
    expect(accessibleProjectIds({ role: 'OWNER', allProjects: false, projectIds: [A] })).toBeNull();
    expect(hasProjectAccess({ role: 'OWNER', allProjects: false, projectIds: [] }, B)).toBe(true);
  });

  it('gives "All projects" Members every project', () => {
    expect(accessibleProjectIds({ role: 'MEMBER', allProjects: true, projectIds: [] })).toBeNull();
  });

  it('treats records from before project access as all projects', () => {
    expect(accessibleProjectIds({ role: 'MEMBER' })).toBeNull();
    expect(accessibleProjectIds({ role: 'MEMBER', allProjects: null })).toBeNull();
  });

  it('limits other Members to their list', () => {
    const m = { role: 'MEMBER', allProjects: false, projectIds: [A] };
    expect(accessibleProjectIds(m)).toEqual([A]);
    expect(hasProjectAccess(m, A)).toBe(true);
    expect(hasProjectAccess(m, B)).toBe(false);
  });

  it('gives a Member with an empty list nothing', () => {
    expect(accessibleProjectIds({ role: 'MEMBER', allProjects: false, projectIds: [] })).toEqual([]);
    expect(accessibleProjectIds({ role: 'MEMBER', allProjects: false, projectIds: null })).toEqual([]);
  });
});
