import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { orgId } from '../middleware/auth.js';
import { projectIdFilter } from '../lib/access.js';
import type { Request } from 'express';
import type { Prisma } from '@prisma/client';

/** Event types only Admins see: who joined, was invited, removed or changed role, and org/workspace changes. */
export const ADMIN_ONLY_ENTITY_TYPES = ['member', 'invitation', 'workspace', 'organization'];

/**
 * What the caller may see in the feed. Admins: everything in the org. Members: only their projects
 * (see projectIdFilter), only events from the moment they joined, and no people/org events.
 */
function feedWhere(req: Request, q: { projectId?: string; actorId?: string; entityType?: string }): Prisma.ActivityLogWhereInput {
  const m = req.membership!;
  const base: Prisma.ActivityLogWhereInput = { orgId: orgId(req), projectId: projectIdFilter(req, q.projectId), actorId: q.actorId, entityType: q.entityType };
  if (m.role === 'OWNER') return base;
  return {
    AND: [
      base,
      { createdAt: { gte: m.createdAt } },
      { entityType: { notIn: ADMIN_ONLY_ENTITY_TYPES } },
      // Events of deleted projects lose their project; they are no longer anyone's project work.
      { projectId: { not: null } },
    ],
  };
}
import { actorSelect } from '../services/activity.js';
import { isObjectId, objectId } from '../lib/ids.js';

export const activityRouter = Router({ mergeParams: true });

const querySchema = z.object({
  projectId: z.string().optional(),
  actorId: z.string().optional(),
  entityType: z.string().optional(),
  cursor: objectId('cursor').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

/** True when a project or person filter is malformed: it can't match anything, so the result is empty. */
const badIdFilter = (q: { projectId?: string; actorId?: string }) =>
  (q.projectId !== undefined && !isObjectId(q.projectId)) || (q.actorId !== undefined && !isObjectId(q.actorId));

/** Cursor-paginated team activity feed, newest first. */
activityRouter.get('/', async (req, res) => {
  const q = querySchema.parse(req.query);
  if (badIdFilter(q)) return void res.json({ items: [], nextCursor: null });
  const items = await prisma.activityLog.findMany({
    where: feedWhere(req, q),
    include: { actor: { select: actorSelect }, project: { select: { id: true, name: true, color: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  });
  const hasMore = items.length > q.limit;
  const page = hasMore ? items.slice(0, q.limit) : items;
  res.json({ items: page, nextCursor: hasMore ? page[page.length - 1].id : null });
});

const summarySchema = querySchema.pick({ projectId: true, actorId: true, entityType: true }).extend({
  /** Start of the first of the 7 days, in the viewer's local time (the client knows its own midnight). */
  from: z.coerce.date(),
});
const DAY = 86_400_000;

/**
 * Real totals for the Activity page header and side panel over 7 days, with the same filters as the feed.
 * Counted in the database, so they don't depend on how many feed pages the client has loaded.
 * Days are 24h steps from `from`; on a daylight-saving change one bucket edge can be an hour off.
 */
activityRouter.get('/summary', async (req, res) => {
  const q = summarySchema.parse(req.query);
  if (badIdFilter(q)) {
    return void res.json({ days: [0, 0, 0, 0, 0, 0, 0], total: 0, today: 0, completed: 0, peopleActive: 0, topPeople: [], topProjects: [] });
  }
  const base = feedWhere(req, q);
  const start = q.from.getTime();
  const range = (from: number, to: number): Prisma.ActivityLogWhereInput => ({ AND: [base, { createdAt: { gte: new Date(from), lt: new Date(to) } }] });
  const window = range(start, start + 7 * DAY);

  const [days, completed, byActor, byProject] = await Promise.all([
    Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        prisma.activityLog.count({ where: range(start + i * DAY, start + (i + 1) * DAY) }),
      ),
    ),
    prisma.activityLog.count({ where: { AND: [window, { action: 'task.completed' }] } }),
    prisma.activityLog.groupBy({ by: ['actorId'], where: window, _count: { _all: true } }),
    prisma.activityLog.groupBy({ by: ['projectId'], where: { AND: [window, { projectId: { not: null } }] }, _count: { _all: true } }),
  ]);

  const top = <T extends { _count: { _all: number } }>(rows: T[]) => [...rows].sort((a, b) => b._count._all - a._count._all);
  const actorRows = top(byActor.filter((r) => r.actorId));
  const projectRows = top(byProject.filter((r) => r.projectId)).slice(0, 5);
  const [actors, projects] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: actorRows.slice(0, 5).map((r) => r.actorId!) } }, select: actorSelect }),
    prisma.project.findMany({ where: { id: { in: projectRows.map((r) => r.projectId!) }, orgId: orgId(req) }, select: { id: true, name: true, color: true } }),
  ]);
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  res.json({
    days,
    total: days.reduce((n, d) => n + d, 0),
    today: days[6],
    completed,
    peopleActive: actorRows.length,
    topPeople: actorRows.slice(0, 5).flatMap((r) => (actorMap.has(r.actorId!) ? [{ actor: actorMap.get(r.actorId!)!, n: r._count._all }] : [])),
    topProjects: projectRows.flatMap((r) => (projectMap.has(r.projectId!) ? [{ ...projectMap.get(r.projectId!)!, n: r._count._all }] : [])),
  });
});
