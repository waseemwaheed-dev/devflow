import { Router } from 'express';
import { z } from 'zod';
import { isObjectId } from '../lib/ids.js';
import type { Priority } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { projectWhere } from '../lib/access.js';

export const analyticsRouter = Router({ mergeParams: true });

const DAY = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

const querySchema = z.object({
  projectId: z.string().optional(),
  days: z.coerce.number().int().min(7).max(180).default(30),
});

/**
 * Org-wide or per-project metrics. Computed in memory from a lean task projection,
 * which is plenty for boards with tens of thousands of tasks.
 */
analyticsRouter.get('/', async (req, res) => {
  const { projectId, days } = querySchema.parse(req.query);
  // Only projects the caller can open; any other project is a 404.
  if (projectId && (!isObjectId(projectId) || !(await prisma.project.findFirst({ where: { AND: [projectWhere(req), { id: projectId }] }, select: { id: true } })))) {
    throw notFound('Project');
  }

  const tasks = await prisma.task.findMany({
    where: { project: { AND: [projectWhere(req), { archivedAt: projectId ? undefined : null }] }, projectId },
    select: {
      id: true,
      priority: true,
      dueDate: true,
      createdAt: true,
      completedAt: true,
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      column: { select: { id: true, name: true, position: true, isDone: true } },
      project: { select: { id: true, name: true, color: true } },
    },
  });

  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * DAY);
  const open = tasks.filter((t) => !t.completedAt);
  const completed = tasks.filter((t) => t.completedAt);

  // Status distribution (by board column when scoped to a project, else open/done).
  const byStatusMap = new Map<string, { name: string; count: number; order: number }>();
  for (const t of tasks) {
    const key = projectId ? t.column.id : t.completedAt ? 'done' : 'open';
    const name = projectId ? t.column.name : t.completedAt ? 'Done' : 'Open';
    const order = projectId ? t.column.position : t.completedAt ? 1 : 0;
    const entry = byStatusMap.get(key) ?? { name, count: 0, order };
    entry.count++;
    byStatusMap.set(key, entry);
  }
  if (projectId) {
    const columns = await prisma.boardColumn.findMany({ where: { projectId }, orderBy: { position: 'asc' } });
    for (const c of columns) if (!byStatusMap.has(c.id)) byStatusMap.set(c.id, { name: c.name, count: 0, order: c.position });
  }
  const byStatus = [...byStatusMap.values()].sort((a, b) => a.order - b.order).map(({ name, count }) => ({ name, count }));

  const priorities: Priority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];
  const byPriority = priorities.map((p) => ({ priority: p, open: open.filter((t) => t.priority === p).length, completed: completed.filter((t) => t.priority === p).length }));

  const assigneeMap = new Map<string, { id: string | null; name: string; avatarUrl: string | null; open: number; completed: number; overdue: number }>();
  for (const t of tasks) {
    const key = t.assignee?.id ?? 'unassigned';
    const entry = assigneeMap.get(key) ?? { id: t.assignee?.id ?? null, name: t.assignee?.name ?? 'Unassigned', avatarUrl: t.assignee?.avatarUrl ?? null, open: 0, completed: 0, overdue: 0 };
    if (t.completedAt) entry.completed++;
    else {
      entry.open++;
      if (t.dueDate && t.dueDate < now) entry.overdue++;
    }
    assigneeMap.set(key, entry);
  }
  const byAssignee = [...assigneeMap.values()].sort((a, b) => b.open + b.completed - (a.open + a.completed));

  // Daily created vs completed, plus a running count of open tasks (burn-up style).
  const start = new Date(now.getTime() - (days - 1) * DAY);
  start.setUTCHours(0, 0, 0, 0);
  const trend: { date: string; created: number; completed: number; open: number }[] = [];
  const createdBy = new Map<string, number>();
  const completedBy = new Map<string, number>();
  for (const t of tasks) {
    if (t.createdAt >= start) createdBy.set(dayKey(t.createdAt), (createdBy.get(dayKey(t.createdAt)) ?? 0) + 1);
    if (t.completedAt && t.completedAt >= start) completedBy.set(dayKey(t.completedAt), (completedBy.get(dayKey(t.completedAt)) ?? 0) + 1);
  }
  let openRunning = tasks.filter((t) => t.createdAt < start && (!t.completedAt || t.completedAt >= start)).length;
  for (let d = new Date(start); d <= now; d = new Date(d.getTime() + DAY)) {
    const k = dayKey(d);
    const c = createdBy.get(k) ?? 0;
    const done = completedBy.get(k) ?? 0;
    openRunning += c - done;
    trend.push({ date: k, created: c, completed: done, open: openRunning });
  }

  const cycleTimes = completed.map((t) => t.completedAt!.getTime() - t.createdAt.getTime()).filter((ms) => ms >= 0);
  const avgCycleTimeHours = cycleTimes.length ? Math.round((cycleTimes.reduce((a, b) => a + b, 0) / cycleTimes.length / 3_600_000) * 10) / 10 : null;
  const completedInPeriod = completed.filter((t) => t.completedAt! >= start).length;

  const byProject = projectId
    ? []
    : [...tasks.reduce((m, t) => {
        const e = m.get(t.project.id) ?? { id: t.project.id, name: t.project.name, color: t.project.color, open: 0, completed: 0 };
        if (t.completedAt) e.completed++;
        else e.open++;
        return m.set(t.project.id, e);
      }, new Map<string, { id: string; name: string; color: string; open: number; completed: number }>()).values()].sort((a, b) => b.open - a.open);

  // The caller's own work, for the Member dashboard ("My work").
  const uid = req.user!.id;
  const myOpen = open.filter((t) => t.assignee?.id === uid);
  const me = {
    open: myOpen.length,
    overdue: myOpen.filter((t) => t.dueDate && t.dueDate < now).length,
    dueThisWeek: myOpen.filter((t) => t.dueDate && t.dueDate >= now && t.dueDate <= weekAhead).length,
    completedInPeriod: completed.filter((t) => t.assignee?.id === uid && t.completedAt! >= start).length,
  };

  res.json({
    me,
    totals: {
      total: tasks.length,
      open: open.length,
      completed: completed.length,
      overdue: open.filter((t) => t.dueDate && t.dueDate < now).length,
      dueThisWeek: open.filter((t) => t.dueDate && t.dueDate >= now && t.dueDate <= weekAhead).length,
      unassigned: open.filter((t) => !t.assignee).length,
      completionRate: tasks.length ? Math.round((completed.length / tasks.length) * 100) : 0,
      completedInPeriod,
      avgCycleTimeHours,
    },
    byStatus,
    byPriority,
    byAssignee,
    byProject,
    trend,
    days,
  });
});
