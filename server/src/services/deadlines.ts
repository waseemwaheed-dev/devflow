import { prisma } from '../lib/prisma.js';
import { notify, taskLink } from './notifications.js';

const HOUR = 3_600_000;

/**
 * Scans open, assigned tasks and notifies assignees once when a task is due within 24h
 * and once when it becomes overdue. Dedupe keys make the job idempotent.
 */
export async function runDeadlineScan(now = new Date()) {
  const tasks = await prisma.task.findMany({
    where: {
      assigneeId: { not: null },
      completedAt: null,
      dueDate: { not: null, lte: new Date(now.getTime() + 24 * HOUR) },
      project: { archivedAt: null },
    },
    select: {
      id: true,
      title: true,
      number: true,
      dueDate: true,
      assigneeId: true,
      projectId: true,
      project: { select: { key: true, org: { select: { slug: true } } } },
    },
  });

  for (const t of tasks) {
    const overdue = t.dueDate! < now;
    const kind = overdue ? 'task.overdue' : 'task.due_soon';
    await notify({
      userId: t.assigneeId!,
      type: kind,
      title: overdue ? `Overdue: ${t.project.key}-${t.number}` : `Due soon: ${t.project.key}-${t.number}`,
      body: t.title,
      link: taskLink(t.project.org.slug, t.projectId, t.id),
      // Keyed on the due date so moving the deadline re-arms the reminder.
      dedupeKey: `${kind}:${t.id}:${t.assigneeId}:${t.dueDate!.toISOString()}`,
    });
  }
}

export function startDeadlineScheduler(intervalMs = 15 * 60_000) {
  const run = () => runDeadlineScan().catch((err) => console.error('[deadlines]', err));
  run();
  return setInterval(run, intervalMs);
}
