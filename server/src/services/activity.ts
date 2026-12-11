import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { emitToAdmins, emitToProjectAudience } from '../realtime/socket.js';

export const actorSelect = { id: true, name: true, avatarUrl: true } as const;

interface LogInput {
  orgId: string;
  actorId: string;
  action: string; // e.g. "task.created", "task.moved", "member.role_changed"
  entityType: 'organization' | 'workspace' | 'project' | 'column' | 'task' | 'comment' | 'attachment' | 'member' | 'invitation';
  entityId: string;
  projectId?: string | null;
  taskId?: string | null;
  /** Names are copied into metadata so the log stays readable after the entity is deleted. */
  metadata?: Prisma.InputJsonObject;
}

export async function logActivity(input: LogInput) {
  const entry = await prisma.activityLog.create({
    data: {
      orgId: input.orgId,
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      metadata: input.metadata,
    },
    include: { actor: { select: actorSelect } },
  });
  // Live feed, matching what each person can load: project events reach only people who can open
  // that project; everything else (members, invitations, workspaces, the org, deleted projects) only Admins.
  if (entry.projectId) emitToProjectAudience(input.orgId, entry.projectId, 'activity:new', entry);
  else emitToAdmins(input.orgId, 'activity:new', entry);
  return entry;
}
