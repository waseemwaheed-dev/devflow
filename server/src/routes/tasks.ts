import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Priority, type Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { can } from '../lib/permissions.js';
import { taskInclude, userSummary } from '../lib/selects.js';
import { randomToken } from '../lib/tokens.js';
import { orgId, param, requirePermission, userId } from '../middleware/auth.js';
import { actorSelect, logActivity } from '../services/activity.js';
import { notify, notifyMany, taskLink } from '../services/notifications.js';
import { emitToProject } from '../realtime/socket.js';
import { config } from '../config.js';
import { readStoredFile, removeStoredFiles, saveStoredFile } from '../lib/storage.js';
import { isObjectId, objectId } from '../lib/ids.js';
import { hasProjectAccess, projectWhere } from '../lib/access.js';

export { taskInclude };
export const tasksRouter = Router({ mergeParams: true });


const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 10 },
});

/**
 * Loads a task in a project the caller can open (anything else is a 404).
 * Pass `writable` for any write: archived projects are read-only.
 */
async function findTask(req: Request, { writable = false } = {}) {
  const task = await prisma.task.findFirst({
    where: { id: param(req, 'taskId'), project: projectWhere(req) },
    include: { project: { select: { id: true, key: true, name: true, archivedAt: true } }, column: true },
  });
  if (!task) throw notFound('Task');
  if (writable && task.project.archivedAt) throw badRequest('Project is archived');
  return task;
}

/** Only people who can open the project can be assigned its tasks. */
async function assertAssignable(req: Request, assigneeId: string | null | undefined, projectId: string) {
  if (!assigneeId) return;
  const m = await prisma.membership.findUnique({ where: { userId_orgId: { userId: assigneeId, orgId: orgId(req) } } });
  if (!m) throw badRequest('Assignee must be a member of this organization');
  if (!hasProjectAccess(m, projectId)) throw badRequest('This person doesn’t have access to this project');
}

/** Of the given users, those who can still open the project (for notifications). */
async function withAccess(req: Request, userIds: (string | null | undefined)[], projectId: string) {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (!ids.length) return [];
  const memberships = await prisma.membership.findMany({ where: { orgId: orgId(req), userId: { in: ids } } });
  return memberships.filter((m) => hasProjectAccess(m, projectId)).map((m) => m.userId);
}

const label = (t: { number: number; project: { key: string } }) => `${t.project.key}-${t.number}`;

/**
 * Picks a float position that places a task at `index` among the column's other tasks.
 * When neighbouring positions get too close, the column is renumbered first.
 */
async function positionAt(tx: Prisma.TransactionClient, columnId: string, index: number, excludeId?: string): Promise<number> {
  const siblings = await tx.task.findMany({
    where: { columnId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: { position: 'asc' },
    select: { id: true, position: true },
  });
  const i = Math.max(0, Math.min(index, siblings.length));
  const before = siblings[i - 1]?.position;
  const after = siblings[i]?.position;
  if (before === undefined && after === undefined) return 1024;
  if (before === undefined) return after! - 1024;
  if (after === undefined) return before + 1024;
  if (after - before > 1e-6) return (before + after) / 2;

  for (let k = 0; k < siblings.length; k++) {
    await tx.task.update({ where: { id: siblings[k].id }, data: { position: (k < i ? k + 1 : k + 2) * 1024 } });
  }
  return (i + 1) * 1024;
}

function broadcast(projectId: string, kind: string, taskId: string, actorId: string) {
  emitToProject(projectId, 'task:changed', { projectId, taskId, kind, actorId });
}

// ── Tasks ────────────────────────────────────────────────────────────────────

const createSchema = z.object({
  projectId: objectId('project'),
  columnId: objectId('column').optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(20_000).optional(),
  priority: z.nativeEnum(Priority).optional(),
  dueDate: z.coerce.date().nullish(),
  assigneeId: objectId('assignee').nullish(),
});

tasksRouter.post('/', requirePermission('task:write'), async (req, res) => {
  const body = createSchema.parse(req.body);
  const project = await prisma.project.findFirst({ where: { AND: [projectWhere(req), { id: body.projectId }] } });
  if (!project) throw notFound('Project');
  if (project.archivedAt) throw badRequest('Project is archived');
  await assertAssignable(req, body.assigneeId, project.id);

  const task = await prisma.$transaction(async (tx) => {
    const column = body.columnId
      ? await tx.boardColumn.findFirst({ where: { id: body.columnId, projectId: project.id } })
      : await tx.boardColumn.findFirst({ where: { projectId: project.id }, orderBy: { position: 'asc' } });
    if (!column) throw badRequest('Invalid column');
    const { taskCounter } = await tx.project.update({ where: { id: project.id }, data: { taskCounter: { increment: 1 } } });
    return tx.task.create({
      data: {
        projectId: project.id,
        columnId: column.id,
        number: taskCounter,
        title: body.title,
        description: body.description ?? '',
        priority: body.priority,
        dueDate: body.dueDate ?? null,
        assigneeId: body.assigneeId ?? null,
        reporterId: userId(req),
        position: await positionAt(tx, column.id, Number.MAX_SAFE_INTEGER),
        completedAt: column.isDone ? new Date() : null,
      },
      include: { ...taskInclude, project: { select: { key: true } } },
    });
  });

  const uid = userId(req);
  await logActivity({ orgId: orgId(req), actorId: uid, action: 'task.created', entityType: 'task', entityId: task.id, projectId: project.id, taskId: task.id, metadata: { title: task.title, key: label(task) } });
  if (task.assigneeId && task.assigneeId !== uid) {
    await notify({ userId: task.assigneeId, type: 'task.assigned', title: `You were assigned ${label(task)}`, body: task.title, link: taskLink(req.membership!.org.slug, project.id, task.id) });
  }
  broadcast(project.id, 'created', task.id, uid);
  res.status(201).json({ task });
});

/** Open tasks in the caller's projects; `?assignee=me` for their own. */
tasksRouter.get('/', async (req, res) => {
  const { assignee } = req.query as { assignee?: string };
  // A filter that can't match anything gives an empty list, not an error.
  if (assignee && assignee !== 'me' && !isObjectId(assignee)) return void res.json({ tasks: [] });
  const tasks = await prisma.task.findMany({
    where: {
      project: { AND: [projectWhere(req), { archivedAt: null }] },
      assigneeId: assignee === 'me' ? userId(req) : assignee || undefined,
      completedAt: null,
    },
    include: { ...taskInclude, project: { select: { id: true, key: true, name: true, color: true } }, column: { select: { id: true, name: true } } },
    take: 200,
  });
  // MongoDB can't order nulls last, so sort here: soonest deadline first, then priority.
  const rank = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
  tasks.sort((a, b) => {
    const da = a.dueDate?.getTime() ?? Infinity;
    const db = b.dueDate?.getTime() ?? Infinity;
    return da - db || rank[a.priority] - rank[b.priority];
  });
  res.json({ tasks });
});

tasksRouter.get('/:taskId', async (req, res) => {
  const task = await prisma.task.findFirst({
    where: { id: param(req, 'taskId'), project: projectWhere(req) },
    include: {
      ...taskInclude,
      project: { select: { id: true, key: true, name: true, color: true, archivedAt: true } },
      column: true,
      comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: userSummary } } },
      attachments: { orderBy: { createdAt: 'desc' }, include: { uploader: { select: userSummary } } },
      activities: { orderBy: { createdAt: 'desc' }, take: 50, include: { actor: { select: actorSelect } } },
    },
  });
  if (!task) throw notFound('Task');
  res.json({ task });
});

const updateSchema = createSchema.omit({ projectId: true, columnId: true }).partial();

tasksRouter.patch('/:taskId', requirePermission('task:write'), async (req, res) => {
  const existing = await findTask(req, { writable: true });
  const body = updateSchema.parse(req.body);
  if (body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId) await assertAssignable(req, body.assigneeId, existing.projectId);

  const task = await prisma.task.update({ where: { id: existing.id }, data: body, include: taskInclude });
  const uid = userId(req);

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(body) as (keyof typeof body)[]) {
    if (key === 'description') continue;
    const from = existing[key] instanceof Date ? (existing[key] as Date).toISOString() : existing[key];
    const to = task[key] instanceof Date ? (task[key] as Date).toISOString() : task[key];
    if (from !== to) changes[key] = { from: from ?? null, to: to ?? null };
  }
  if (body.description !== undefined && body.description !== existing.description) changes.description = { from: null, to: null };

  if (Object.keys(changes).length) {
    const assigneeChange = changes.assigneeId;
    const meta: Prisma.InputJsonObject = {
      title: task.title,
      key: label(existing),
      fields: Object.keys(changes),
      ...(changes.priority ? { priority: changes.priority as Prisma.InputJsonObject } : {}),
      ...(changes.dueDate ? { dueDate: changes.dueDate as Prisma.InputJsonObject } : {}),
      ...(assigneeChange ? { assignee: task.assignee?.name ?? null } : {}),
    };
    await logActivity({ orgId: orgId(req), actorId: uid, action: assigneeChange ? 'task.assigned' : 'task.updated', entityType: 'task', entityId: task.id, projectId: task.projectId, taskId: task.id, metadata: meta });
    if (assigneeChange && task.assigneeId && task.assigneeId !== uid) {
      await notify({ userId: task.assigneeId, type: 'task.assigned', title: `You were assigned ${label(existing)}`, body: task.title, link: taskLink(req.membership!.org.slug, task.projectId, task.id) });
    }
  }
  broadcast(task.projectId, 'updated', task.id, uid);
  res.json({ task });
});

const moveSchema = z.object({ columnId: objectId('column'), index: z.number().int().min(0) });

tasksRouter.post('/:taskId/move', requirePermission('task:write'), async (req, res) => {
  const existing = await findTask(req, { writable: true });
  const { columnId, index } = moveSchema.parse(req.body);
  const target = await prisma.boardColumn.findFirst({ where: { id: columnId, projectId: existing.projectId } });
  if (!target) throw badRequest('Invalid column');

  const task = await prisma.$transaction(async (tx) => {
    const position = await positionAt(tx, target.id, index, existing.id);
    return tx.task.update({
      where: { id: existing.id },
      data: {
        columnId: target.id,
        position,
        completedAt: target.isDone ? (existing.completedAt ?? new Date()) : null,
      },
      include: taskInclude,
    });
  });

  const uid = userId(req);
  if (existing.columnId !== target.id) {
    const completed = target.isDone && !existing.column.isDone;
    await logActivity({
      orgId: orgId(req),
      actorId: uid,
      action: completed ? 'task.completed' : 'task.moved',
      entityType: 'task',
      entityId: task.id,
      projectId: task.projectId,
      taskId: task.id,
      metadata: { title: task.title, key: label(existing), from: existing.column.name, to: target.name },
    });
  }
  broadcast(task.projectId, 'moved', task.id, uid);
  res.json({ task });
});

tasksRouter.delete('/:taskId', requirePermission('task:delete'), async (req, res) => {
  const existing = await findTask(req, { writable: true });
  const attachments = await prisma.attachment.findMany({ where: { taskId: existing.id }, select: { storageKey: true } });
  await prisma.task.delete({ where: { id: existing.id } });
  await removeStoredFiles(attachments.map((a) => a.storageKey));
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'task.deleted', entityType: 'task', entityId: existing.id, projectId: existing.projectId, metadata: { title: existing.title, key: label(existing) } });
  broadcast(existing.projectId, 'deleted', existing.id, userId(req));
  res.status(204).end();
});

// ── Comments ─────────────────────────────────────────────────────────────────

tasksRouter.post('/:taskId/comments', requirePermission('comment:write'), async (req, res) => {
  const task = await findTask(req, { writable: true });
  const { body } = z.object({ body: z.string().trim().min(1).max(10_000) }).parse(req.body);
  const uid = userId(req);
  const comment = await prisma.comment.create({ data: { taskId: task.id, authorId: uid, body }, include: { author: { select: userSummary } } });

  emitToProject(task.projectId, 'comment:created', { taskId: task.id, comment });
  broadcast(task.projectId, 'commented', task.id, uid);
  await logActivity({ orgId: orgId(req), actorId: uid, action: 'comment.created', entityType: 'comment', entityId: comment.id, projectId: task.projectId, taskId: task.id, metadata: { title: task.title, key: label(task), excerpt: body.slice(0, 140) } });

  // Notify assignee, reporter and everyone who commented before.
  const previous = await prisma.comment.findMany({ where: { taskId: task.id }, distinct: ['authorId'], select: { authorId: true } });
  // Only people who can still open the project: someone whose access was removed gets nothing.
  await notifyMany(await withAccess(req, [task.assigneeId, task.reporterId, ...previous.map((p) => p.authorId)], task.projectId), uid, {
    type: 'task.commented',
    title: `${comment.author.name} commented on ${label(task)}`,
    body: body.slice(0, 200),
    link: taskLink(req.membership!.org.slug, task.projectId, task.id),
  });
  res.status(201).json({ comment });
});

tasksRouter.patch('/:taskId/comments/:commentId', requirePermission('comment:write'), async (req, res) => {
  const task = await findTask(req, { writable: true });
  const { body } = z.object({ body: z.string().trim().min(1).max(10_000) }).parse(req.body);
  const existing = await prisma.comment.findFirst({ where: { id: param(req, 'commentId'), taskId: task.id } });
  if (!existing) throw notFound('Comment');
  if (existing.authorId !== userId(req)) throw forbidden('You can only edit your own comments');
  const comment = await prisma.comment.update({ where: { id: existing.id }, data: { body }, include: { author: { select: userSummary } } });
  emitToProject(task.projectId, 'comment:updated', { taskId: task.id, comment });
  res.json({ comment });
});

tasksRouter.delete('/:taskId/comments/:commentId', async (req, res) => {
  const task = await findTask(req, { writable: true });
  const existing = await prisma.comment.findFirst({ where: { id: param(req, 'commentId'), taskId: task.id } });
  if (!existing) throw notFound('Comment');
  if (existing.authorId !== userId(req) && !can(req.membership!.role, 'member:manage')) throw forbidden();
  await prisma.comment.delete({ where: { id: existing.id } });
  emitToProject(task.projectId, 'comment:deleted', { taskId: task.id, commentId: existing.id });
  broadcast(task.projectId, 'commented', task.id, userId(req));
  res.status(204).end();
});

// ── Attachments ──────────────────────────────────────────────────────────────

tasksRouter.post('/:taskId/attachments', requirePermission('attachment:write'), upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const task = await findTask(req, { writable: true });
  if (!files.length) throw badRequest('No files uploaded');
  const uid = userId(req);
  // Contents first, under random keys (the client filename is kept only as metadata).
  const keys = files.map(() => `${Date.now()}-${randomToken(12)}`);
  let attachments;
  try {
    await Promise.all(files.map((f, i) => saveStoredFile(keys[i], f.buffer)));
    attachments = await prisma.$transaction(
      files.map((f, i) =>
        prisma.attachment.create({
          data: {
            taskId: task.id,
            uploaderId: uid,
            // Multer decodes multipart filenames as latin1; restore UTF-8 names.
            fileName: Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 255),
            mimeType: f.mimetype || 'application/octet-stream',
            size: f.size,
            storageKey: keys[i],
          },
          include: { uploader: { select: userSummary } },
        }),
      ),
    );
  } catch (err) {
    await removeStoredFiles(keys);
    throw err;
  }
  await logActivity({ orgId: orgId(req), actorId: uid, action: 'attachment.added', entityType: 'attachment', entityId: attachments[0].id, projectId: task.projectId, taskId: task.id, metadata: { title: task.title, key: label(task), files: attachments.map((a) => a.fileName) } });
  emitToProject(task.projectId, 'attachment:changed', { taskId: task.id });
  broadcast(task.projectId, 'attachment', task.id, uid);
  res.status(201).json({ attachments });
});

tasksRouter.get('/:taskId/attachments/:attachmentId/download', async (req, res) => {
  const task = await findTask(req);
  const a = await prisma.attachment.findFirst({ where: { id: param(req, 'attachmentId'), taskId: task.id } });
  if (!a) throw notFound('Attachment');
  const data = await readStoredFile(a.storageKey);
  if (!data) throw notFound('File');
  const inline = req.query.inline === '1' && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(a.mimeType);
  res.setHeader('Content-Type', a.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`);
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
});

tasksRouter.delete('/:taskId/attachments/:attachmentId', requirePermission('attachment:write'), async (req, res) => {
  const task = await findTask(req, { writable: true });
  const a = await prisma.attachment.findFirst({ where: { id: param(req, 'attachmentId'), taskId: task.id } });
  if (!a) throw notFound('Attachment');
  if (a.uploaderId !== userId(req) && !can(req.membership!.role, 'member:manage')) throw forbidden();
  await prisma.attachment.delete({ where: { id: a.id } });
  await removeStoredFiles([a.storageKey]);
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'attachment.removed', entityType: 'attachment', entityId: a.id, projectId: task.projectId, taskId: task.id, metadata: { title: task.title, key: label(task), files: [a.fileName] } });
  emitToProject(task.projectId, 'attachment:changed', { taskId: task.id });
  broadcast(task.projectId, 'attachment', task.id, userId(req));
  res.status(204).end();
});
