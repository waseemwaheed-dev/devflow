import type { Request } from 'express';
import type { Prisma } from '@prisma/client';

/**
 * Project access. Admins (OWNER) and Members with "All projects" see every project in the org;
 * other Members see only the projects listed on their membership.
 * Hiding things in the UI is not enough: every route that reads or writes project data filters with these.
 */
export interface AccessFields {
  role: string;
  allProjects?: boolean | null;
  projectIds?: string[] | null;
}

/** `null` means every project in the org; otherwise the IDs the member may open. */
export function accessibleProjectIds(m: AccessFields): string[] | null {
  // A missing field (a record from before project access existed) means all projects.
  if (m.role === 'OWNER' || m.allProjects !== false) return null;
  return m.projectIds ?? [];
}

export const hasProjectAccess = (m: AccessFields, projectId: string) => {
  const ids = accessibleProjectIds(m);
  return !ids || ids.includes(projectId);
};

/** The caller's accessible project IDs in the current org (`null` = all). */
export const projectScope = (req: Request) => accessibleProjectIds(req.membership!);

/** Where-clause for projects the caller can open in the current org. */
export function projectWhere(req: Request): Prisma.ProjectWhereInput {
  const ids = projectScope(req);
  return { orgId: req.membership!.orgId, ...(ids ? { id: { in: ids } } : {}) };
}

/** Narrows an optional `projectId` filter to the caller's projects. */
export function projectIdFilter(req: Request, projectId?: string): string | Prisma.StringNullableFilter | undefined {
  const ids = projectScope(req);
  if (!ids) return projectId;
  if (projectId) return ids.includes(projectId) ? projectId : { in: [] };
  return { in: ids };
}
