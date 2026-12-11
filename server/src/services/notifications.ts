import { prisma } from '../lib/prisma.js';
import { emitToUser } from '../realtime/socket.js';

interface NotifyInput {
  userId: string;
  type: 'task.assigned' | 'task.commented' | 'task.due_soon' | 'task.overdue' | 'org.invited' | 'member.role_changed' | 'member.access_changed';
  title: string;
  body?: string;
  link?: string;
  /** If set, a notification with the same key is never sent twice (used by the deadline job). */
  dedupeKey?: string;
}

export async function notify(input: NotifyInput) {
  if (input.dedupeKey) {
    const exists = await prisma.notification.findFirst({ where: { dedupeKey: input.dedupeKey }, select: { id: true } });
    if (exists) return null;
  }
  const notification = await prisma.notification.create({ data: { ...input, readAt: null } });
  emitToUser(input.userId, 'notification:new', notification);
  return notification;
}

/** Notify several users, skipping the actor who triggered the event. */
export async function notifyMany(userIds: (string | null | undefined)[], actorId: string, input: Omit<NotifyInput, 'userId'>) {
  const unique = [...new Set(userIds.filter((id): id is string => !!id && id !== actorId))];
  await Promise.all(unique.map((userId) => notify({ ...input, userId })));
}

export const taskLink = (orgSlug: string, projectId: string, taskId: string) =>
  `/o/${orgSlug}/projects/${projectId}?task=${taskId}`;
