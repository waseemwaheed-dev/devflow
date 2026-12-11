import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { badRequest, notFound } from '../lib/errors.js';
import { orgId, param, requirePermission, userId } from '../middleware/auth.js';
import { logActivity } from '../services/activity.js';
import { emitToProject, emitToProjectAudience } from '../realtime/socket.js';
import { taskInclude } from '../lib/selects.js';
import { removeStoredFiles } from '../lib/storage.js';
import { isObjectId, objectId } from '../lib/ids.js';
import { projectWhere } from '../lib/access.js';

export const projectsRouter = Router({ mergeParams: true });

const DEFAULT_COLUMNS = [
  { name: 'Backlog', isDone: false },
  { name: 'To Do', isDone: false },
  { name: 'In Progress', isDone: false },
  { name: 'In Review', isDone: false },
  { name: 'Done', isDone: true },
];

/** Loads a project the caller can open. Projects outside their access are a 404, so their existence isn't revealed. */
export async function findProject(req: Request, id = param(req, 'projectId')) {
  const project = await prisma.project.findFirst({ where: { AND: [projectWhere(req), { id }] } });
  if (!project) throw notFound('Project');
  return project;
}

/** Like findProject, but rejects archived projects: their boards are read-only. */
async function findWritableProject(req: Request) {
  const project = await findProject(req);
  if (project.archivedAt) throw badRequest('Project is archived');
  return project;
}

function deriveKey(name: string) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? 'PRJ');
  return key.slice(0, 5).padEnd(2, 'X');
}

const MAX_KEY_LENGTH = 10;

async function uniqueKey(org: string, wanted: string) {
  let key = wanted;
  // Shorten the base to make room for the suffix: keys are at most 10 characters (ABCDEFGHIJ → ABCDEFGHI2).
  for (let n = 2; await prisma.project.findUnique({ where: { orgId_key: { orgId: org, key } } }); n++) {
    key = wanted.slice(0, MAX_KEY_LENGTH - String(n).length) + n;
  }
  return key;
}

projectsRouter.get('/', async (req, res) => {
  const { workspaceId, archived } = req.query as { workspaceId?: string; archived?: string };
  // A filter that can't match anything gives an empty list, not an error.
  if (workspaceId && !isObjectId(workspaceId)) return void res.json({ projects: [] });
  const projects = await prisma.project.findMany({
    where: { AND: [projectWhere(req), { workspaceId: workspaceId || undefined, archivedAt: archived === 'true' ? { not: null } : null }] },
    include: { workspace: { select: { id: true, name: true } }, _count: { select: { tasks: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const open = await prisma.task.groupBy({
    by: ['projectId'],
    where: { projectId: { in: projects.map((p) => p.id) }, completedAt: null },
    _count: true,
  });
  const openMap = new Map(open.map((o) => [o.projectId, o._count]));
  // People working on each project (its task assignees), for the avatar stack on project cards.
  const pairs = await prisma.task.groupBy({
    by: ['projectId', 'assigneeId'],
    where: { projectId: { in: projects.map((p) => p.id) }, assigneeId: { not: null } },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(pairs.map((x) => x.assigneeId!))] } },
    select: { id: true, name: true, avatarUrl: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));
  const peopleMap = new Map<string, typeof users>();
  for (const { projectId, assigneeId } of pairs) {
    const u = userMap.get(assigneeId!);
    if (u) peopleMap.set(projectId, [...(peopleMap.get(projectId) ?? []), u]);
  }
  res.json({ projects: projects.map((p) => ({ ...p, openTaskCount: openMap.get(p.id) ?? 0, people: peopleMap.get(p.id) ?? [] })) });
});

const projectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Key must be 2–10 letters/digits starting with a letter').optional(),
  description: z.string().trim().max(2000).nullish(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  workspaceId: objectId('workspace'),
});

projectsRouter.post('/', requirePermission('project:create'), async (req, res) => {
  const body = projectSchema.parse(req.body);
  const workspace = await prisma.workspace.findFirst({ where: { id: body.workspaceId, orgId: orgId(req) } });
  if (!workspace) throw badRequest('Unknown workspace');
  const project = await prisma.project.create({
    data: {
      ...body,
      key: await uniqueKey(orgId(req), body.key ?? deriveKey(body.name)),
      orgId: orgId(req),
      createdById: userId(req),
      archivedAt: null,
      columns: { create: DEFAULT_COLUMNS.map((c, i) => ({ ...c, position: (i + 1) * 1024 })) },
    },
  });
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'project.created', entityType: 'project', entityId: project.id, projectId: project.id, metadata: { name: project.name } });
  emitToProjectAudience(orgId(req), project.id, 'project:changed', { id: project.id });
  res.status(201).json({ project });
});

/** Full board: project, ordered columns, and each column's ordered tasks. */
projectsRouter.get('/:projectId', async (req, res) => {
  const project = await prisma.project.findFirst({
    where: { AND: [projectWhere(req), { id: param(req, 'projectId') }] },
    include: {
      workspace: { select: { id: true, name: true } },
      columns: { orderBy: { position: 'asc' } },
      tasks: { orderBy: { position: 'asc' }, include: taskInclude },
    },
  });
  if (!project) throw notFound('Project');
  res.json({ project });
});

projectsRouter.patch('/:projectId', requirePermission('project:update'), async (req, res) => {
  const existing = await findProject(req);
  const body = projectSchema.partial().extend({ archived: z.boolean().optional() }).parse(req.body);
  const { archived, ...rest } = body;
  if (rest.workspaceId && !(await prisma.workspace.findFirst({ where: { id: rest.workspaceId, orgId: orgId(req) } }))) {
    throw badRequest('Unknown workspace');
  }
  if (rest.key && rest.key !== existing.key) rest.key = await uniqueKey(orgId(req), rest.key);
  const project = await prisma.project.update({
    where: { id: existing.id },
    data: { ...rest, archivedAt: archived === undefined ? undefined : archived ? new Date() : null },
  });
  const action = archived === true ? 'project.archived' : archived === false ? 'project.restored' : 'project.updated';
  await logActivity({ orgId: orgId(req), actorId: userId(req), action, entityType: 'project', entityId: project.id, projectId: project.id, metadata: { name: project.name } });
  emitToProjectAudience(orgId(req), project.id, 'project:changed', { id: project.id });
  emitToProject(project.id, 'board:changed', { projectId: project.id });
  res.json({ project });
});

projectsRouter.delete('/:projectId', requirePermission('project:delete'), async (req, res) => {
  const existing = await findProject(req);
  // Rows cascade in the database, but the attachment files on disk have to be removed by hand.
  const files = await prisma.attachment.findMany({ where: { task: { projectId: existing.id } }, select: { storageKey: true } });
  await prisma.project.delete({ where: { id: existing.id } });
  await removeStoredFiles(files.map((f) => f.storageKey));
  // Take the deleted project out of every member's and invitation's project list.
  for (const collection of ['Membership', 'Invitation']) {
    await prisma.$runCommandRaw({
      update: collection,
      updates: [{ q: { orgId: { $oid: orgId(req) }, projectIds: { $oid: existing.id } }, u: { $pull: { projectIds: { $oid: existing.id } } }, multi: true }],
    });
  }
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'project.deleted', entityType: 'project', entityId: existing.id, metadata: { name: existing.name } });
  emitToProjectAudience(orgId(req), existing.id, 'project:changed', { id: existing.id, deleted: true });
  emitToProject(existing.id, 'project:deleted', { projectId: existing.id, actorId: userId(req) });
  res.status(204).end();
});

// ── Columns ──────────────────────────────────────────────────────────────────

const columnSchema = z.object({
  name: z.string().trim().min(1).max(40),
  isDone: z.boolean().optional(),
  wipLimit: z.number().int().positive().max(999).nullish(),
});

projectsRouter.post('/:projectId/columns', requirePermission('board:manage'), async (req, res) => {
  const project = await findWritableProject(req);
  const body = columnSchema.parse(req.body);
  const last = await prisma.boardColumn.findFirst({ where: { projectId: project.id }, orderBy: { position: 'desc' } });
  const column = await prisma.boardColumn.create({ data: { ...body, projectId: project.id, position: (last?.position ?? 0) + 1024 } });
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'column.created', entityType: 'column', entityId: column.id, projectId: project.id, metadata: { name: column.name, project: project.name } });
  emitToProject(project.id, 'board:changed', { projectId: project.id });
  res.status(201).json({ column });
});

projectsRouter.patch('/:projectId/columns/:columnId', requirePermission('board:manage'), async (req, res) => {
  const project = await findWritableProject(req);
  const body = columnSchema.partial().parse(req.body);
  const existing = await prisma.boardColumn.findFirst({ where: { id: param(req, 'columnId'), projectId: project.id } });
  if (!existing) throw notFound('Column');
  const column = await prisma.$transaction(async (tx) => {
    const updated = await tx.boardColumn.update({ where: { id: existing.id }, data: body });
    // Toggling "done" on a column updates completion of the tasks inside it.
    if (body.isDone !== undefined && body.isDone !== existing.isDone) {
      await tx.task.updateMany({ where: { columnId: existing.id }, data: { completedAt: body.isDone ? new Date() : null } });
    }
    return updated;
  });
  emitToProject(project.id, 'board:changed', { projectId: project.id });
  res.json({ column });
});

projectsRouter.put('/:projectId/columns/order', requirePermission('board:manage'), async (req, res) => {
  const project = await findWritableProject(req);
  const { columnIds } = z.object({ columnIds: z.array(objectId('column')).min(1) }).parse(req.body);
  const columns = await prisma.boardColumn.findMany({ where: { projectId: project.id }, select: { id: true } });
  const known = new Set(columns.map((c) => c.id));
  // Every column exactly once: right count, no strangers, no repeats (a repeat would hide a missing column).
  if (columnIds.length !== known.size || new Set(columnIds).size !== columnIds.length || !columnIds.every((id) => known.has(id))) {
    throw badRequest('Column order must list every column exactly once');
  }
  await prisma.$transaction(columnIds.map((id, i) => prisma.boardColumn.update({ where: { id }, data: { position: (i + 1) * 1024 } })));
  emitToProject(project.id, 'board:changed', { projectId: project.id });
  res.status(204).end();
});

projectsRouter.delete('/:projectId/columns/:columnId', requirePermission('board:manage'), async (req, res) => {
  const project = await findWritableProject(req);
  const { moveTo } = z.object({ moveTo: objectId('target column').optional() }).parse(req.query);
  const column = await prisma.boardColumn.findFirst({ where: { id: param(req, 'columnId'), projectId: project.id }, include: { _count: { select: { tasks: true } } } });
  if (!column) throw notFound('Column');
  if ((await prisma.boardColumn.count({ where: { projectId: project.id } })) <= 1) throw badRequest('A board needs at least one column');

  await prisma.$transaction(async (tx) => {
    if (column._count.tasks > 0) {
      if (!moveTo) throw badRequest('This column has tasks; choose a column to move them to');
      const target = await tx.boardColumn.findFirst({ where: { id: moveTo, projectId: project.id } });
      if (!target || target.id === column.id) throw badRequest('Invalid target column');
      const last = await tx.task.findFirst({ where: { columnId: target.id }, orderBy: { position: 'desc' } });
      const tasks = await tx.task.findMany({ where: { columnId: column.id }, orderBy: { position: 'asc' } });
      let pos = (last?.position ?? 0) + 1024;
      for (const t of tasks) {
        await tx.task.update({
          where: { id: t.id },
          data: { columnId: target.id, position: pos, completedAt: target.isDone ? (t.completedAt ?? new Date()) : null },
        });
        pos += 1024;
      }
    }
    await tx.boardColumn.delete({ where: { id: column.id } });
  });
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'column.deleted', entityType: 'column', entityId: column.id, projectId: project.id, metadata: { name: column.name, project: project.name } });
  emitToProject(project.id, 'board:changed', { projectId: project.id });
  res.status(204).end();
});
