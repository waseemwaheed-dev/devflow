import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { ROLES, canChangeRole, permissionsFor, roleLabel } from '../lib/permissions.js';
import { randomToken } from '../lib/tokens.js';
import { loadMembership, orgId, param, requireAuth, requirePermission, userId } from '../middleware/auth.js';
import { logActivity } from '../services/activity.js';
import { notify } from '../services/notifications.js';
import { emitToOrg, emitToProjectAudience, evictFromOrg, syncAccess } from '../realtime/socket.js';
import { accessibleProjectIds, projectScope, projectWhere, type AccessFields } from '../lib/access.js';
import { objectId } from '../lib/ids.js';
import { config } from '../config.js';
import { removeStoredFiles } from '../lib/storage.js';
import { projectsRouter } from './projects.js';
import { tasksRouter } from './tasks.js';
import { analyticsRouter } from './analytics.js';
import { activityRouter } from './activity.js';

export const orgsRouter = Router();

const memberUserSelect = { id: true, name: true, email: true, avatarUrl: true } as const;

/** Keep identical to orgSlug() in client/src/lib/slug.ts, which previews the address during onboarding. */
function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '') // drop the accent marks NFKD split off: "é" → "e", not "e-"
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org'
  );
}

async function uniqueSlug(name: string) {
  const base = slugify(name);
  let slug = base;
  for (let i = 0; await prisma.organization.findUnique({ where: { slug } }); i++) {
    slug = `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    if (i > 10) throw new Error('Could not allocate slug');
  }
  return slug;
}

/** Project access as the client sees it. Admins always have every project. */
function accessOf(m: AccessFields) {
  const ids = accessibleProjectIds(m);
  return { allProjects: !ids, projectIds: ids ?? [] };
}

const accessSchema = z.object({
  allProjects: z.boolean().default(true),
  projectIds: z.array(objectId('project')).max(1000).default([]),
});

/** Checks a requested project list against the org. Admins, and "All projects", store an empty list. */
async function resolveAccess(org: string, role: string, input: z.infer<typeof accessSchema>) {
  if (role === 'OWNER' || input.allProjects) return { allProjects: true, projectIds: [] as string[] };
  const ids = [...new Set(input.projectIds)];
  if (!ids.length) throw badRequest('Choose at least one project, or give access to all projects');
  const found = await prisma.project.count({ where: { orgId: org, id: { in: ids } } });
  if (found !== ids.length) throw badRequest('One of the chosen projects no longer exists');
  return { allProjects: false, projectIds: ids };
}

// ── Organizations the user belongs to ────────────────────────────────────────

orgsRouter.get('/', async (req, res) => {
  const memberships = await prisma.membership.findMany({
    where: { userId: userId(req) },
    include: { org: { include: { _count: { select: { memberships: true, projects: true } } } } },
    orderBy: { createdAt: 'asc' },
  });
  // A Member limited to some projects counts only those.
  const organizations = await Promise.all(
    memberships.map(async (m) => {
      const ids = accessibleProjectIds(m);
      const projects = ids ? await prisma.project.count({ where: { orgId: m.orgId, id: { in: ids } } }) : m.org._count.projects;
      return { ...m.org, _count: { ...m.org._count, projects }, role: m.role };
    }),
  );
  res.json({ organizations });
});

const createOrgSchema = z.object({ name: z.string().trim().min(2).max(60) });

orgsRouter.post('/', async (req, res) => {
  const { name } = createOrgSchema.parse(req.body);
  const uid = userId(req);
  const org = await prisma.organization.create({
    data: {
      name,
      slug: await uniqueSlug(name),
      memberships: { create: { userId: uid, role: 'OWNER' } },
      workspaces: { create: { name: 'General', description: 'Default workspace' } },
    },
  });
  await logActivity({ orgId: org.id, actorId: uid, action: 'organization.created', entityType: 'organization', entityId: org.id, metadata: { name } });
  res.status(201).json({ organization: { ...org, role: 'OWNER' } });
});

orgsRouter.get('/by-slug/:slug', async (req, res) => {
  const m = await prisma.membership.findFirst({
    where: { userId: userId(req), org: { slug: param(req, 'slug') } },
    include: { org: true },
  });
  if (!m) throw notFound('Organization');
  res.json({ organization: { ...m.org, role: m.role, access: accessOf(m) }, permissions: permissionsFor(m.role) });
});

// ── Org-scoped routes ────────────────────────────────────────────────────────

const org = Router({ mergeParams: true });
orgsRouter.use('/:orgId', loadMembership, org);

org.get('/', (req, res) => {
  const m = req.membership!;
  res.json({ organization: { ...m.org, role: m.role, access: accessOf(m) }, permissions: permissionsFor(m.role) });
});

org.patch('/', requirePermission('org:update'), async (req, res) => {
  const { name } = createOrgSchema.parse(req.body);
  const updated = await prisma.organization.update({ where: { id: orgId(req) }, data: { name } });
  await logActivity({ orgId: updated.id, actorId: userId(req), action: 'organization.renamed', entityType: 'organization', entityId: updated.id, metadata: { name } });
  res.json({ organization: { ...updated, role: req.membership!.role } });
});

org.delete('/', requirePermission('org:delete'), async (req, res) => {
  // Rows cascade in the database, but the attachment files on disk have to be removed by hand.
  const files = await prisma.attachment.findMany({ where: { task: { project: { orgId: orgId(req) } } }, select: { storageKey: true } });
  await prisma.organization.delete({ where: { id: orgId(req) } });
  await removeStoredFiles(files.map((f) => f.storageKey));
  emitToOrg(orgId(req), 'org:deleted', { id: orgId(req), actorId: userId(req) });
  res.status(204).end();
});

// Members

org.get('/members', async (req, res) => {
  const members = await prisma.membership.findMany({
    where: { orgId: orgId(req) },
    include: { user: { select: memberUserSelect } },
    orderBy: { createdAt: 'asc' },
  });
  // Open (not completed) tasks assigned to each member, in the projects the caller can open.
  const open = await prisma.task.groupBy({
    by: ['assigneeId'],
    where: { project: projectWhere(req), completedAt: null, assigneeId: { in: members.map((m) => m.userId) } },
    _count: true,
  });
  const openMap = new Map(open.map((o) => [o.assigneeId, o._count]));
  // A Member limited to some projects only learns about access to those projects.
  const mine = projectScope(req);
  res.json({
    members: members.map((m) => {
      const access = accessOf(m);
      const projectIds = mine ? access.projectIds.filter((id) => mine.includes(id)) : access.projectIds;
      return { ...m, ...access, projectIds, openTaskCount: openMap.get(m.userId) ?? 0 };
    }),
  });
});

async function ownerCount(id: string) {
  return prisma.membership.count({ where: { orgId: id, role: 'OWNER' } });
}

const roleSchema = z.object({ role: z.enum(ROLES) });

org.patch('/members/:memberId', requirePermission('member:manage'), async (req, res) => {
  const { role } = roleSchema.parse(req.body);
  const target = await prisma.membership.findFirst({
    where: { id: param(req, 'memberId'), orgId: orgId(req) },
    include: { user: { select: memberUserSelect } },
  });
  if (!target) throw notFound('Member');
  if (!canChangeRole(req.membership!.role)) throw forbidden('Only admins can change roles');
  if (target.role === 'OWNER' && role !== 'OWNER' && (await ownerCount(orgId(req))) <= 1) {
    throw badRequest('An organization must keep at least one admin');
  }
  const updated = await prisma.membership.update({
    where: { id: target.id },
    // A new Admin opens every project; if they become a Member again later they keep all projects
    // until an Admin chooses otherwise (an old project list never comes back silently).
    data: role === 'OWNER' ? { role, allProjects: true, projectIds: [] } : { role },
    include: { user: { select: memberUserSelect } },
  });
  await logActivity({
    orgId: orgId(req),
    actorId: userId(req),
    action: 'member.role_changed',
    entityType: 'member',
    entityId: target.userId,
    metadata: { name: target.user.name, from: target.role, to: role },
  });
  await notify({
    userId: target.userId,
    type: 'member.role_changed',
    title: `Your role in ${req.membership!.org.name} is now ${roleLabel(role)}`,
    link: `/o/${req.membership!.org.slug}`,
  });
  await syncAccess(target.userId, orgId(req));
  emitToOrg(orgId(req), 'member:updated', { id: updated.id, userId: updated.userId });
  res.json({ member: { ...updated, ...accessOf(updated) } });
});

/**
 * Changes which projects a Member can open. Open tasks in projects they lose become unassigned
 * (like removing a member). With `?preview=1` nothing is saved: it returns how many tasks that would be.
 */
org.put('/members/:memberId/access', requirePermission('member:manage'), async (req, res) => {
  const body = accessSchema.parse(req.body);
  const target = await prisma.membership.findFirst({
    where: { id: param(req, 'memberId'), orgId: orgId(req) },
    include: { user: { select: memberUserSelect } },
  });
  if (!target) throw notFound('Member');
  if (target.role === 'OWNER') throw badRequest('Admins can always open every project');
  const next = await resolveAccess(orgId(req), target.role, body);

  // Projects the member could open before but not after.
  const before = accessibleProjectIds(target);
  const after = next.allProjects ? null : next.projectIds;
  const lost = after
    ? (await prisma.project.findMany({ where: { orgId: orgId(req), ...(before ? { id: { in: before } } : {}) }, select: { id: true } }))
        .map((p) => p.id)
        .filter((id) => !after.includes(id))
    : [];
  const openTasks = { assigneeId: target.userId, projectId: { in: lost }, completedAt: null };
  if (req.query.preview === '1') {
    return void res.json({ unassign: lost.length ? await prisma.task.count({ where: openTasks }) : 0, lostProjects: lost.length });
  }

  const [updated, unassigned] = await prisma.$transaction([
    prisma.membership.update({ where: { id: target.id }, data: next, include: { user: { select: memberUserSelect } } }),
    prisma.task.updateMany({ where: openTasks, data: { assigneeId: null } }),
  ]);
  const names = next.allProjects
    ? []
    : (await prisma.project.findMany({ where: { id: { in: next.projectIds } }, select: { name: true }, orderBy: { name: 'asc' } })).map((p) => p.name);
  await logActivity({
    orgId: orgId(req),
    actorId: userId(req),
    action: 'member.access_changed',
    entityType: 'member',
    entityId: target.userId,
    metadata: { name: target.user.name, allProjects: next.allProjects, projects: names, unassigned: unassigned.count },
  });
  await notify({
    userId: target.userId,
    type: 'member.access_changed',
    title: `Your project access in ${req.membership!.org.name} changed`,
    body: next.allProjects ? 'You can now open all projects.' : `You can open: ${names.join(', ')}`,
    link: `/o/${req.membership!.org.slug}/projects`,
  });
  await syncAccess(target.userId, orgId(req));
  // Boards where tasks were unassigned refresh for everyone looking at them.
  if (unassigned.count) for (const id of lost) emitToProjectAudience(orgId(req), id, 'project:changed', { id });
  emitToOrg(orgId(req), 'member:updated', { id: updated.id, userId: updated.userId });
  res.json({ member: { ...updated, ...accessOf(updated) }, unassigned: unassigned.count });
});

const removeSchema = z.object({ note: z.string().trim().max(500, 'Keep the note under 500 characters').optional() }).default({});

org.delete('/members/:memberId', async (req, res) => {
  const { note } = removeSchema.parse(req.body ?? {});
  const target = await prisma.membership.findFirst({
    where: { id: param(req, 'memberId'), orgId: orgId(req) },
    include: { user: { select: memberUserSelect } },
  });
  if (!target) throw notFound('Member');
  const isSelf = target.userId === userId(req);
  if (!isSelf && !canChangeRole(req.membership!.role)) throw forbidden();
  if (target.role === 'OWNER' && (await ownerCount(orgId(req))) <= 1) {
    throw badRequest(isSelf ? 'Make someone else an admin before you leave' : 'An organization must keep at least one admin');
  }
  const actor = req.membership!.userId === target.userId ? target.user : await prisma.user.findUnique({ where: { id: userId(req) }, select: { name: true } });
  const access = accessOf(target);
  await prisma.$transaction([
    prisma.task.updateMany({ where: { assigneeId: target.userId, project: { orgId: orgId(req) } }, data: { assigneeId: null } }),
    prisma.membership.delete({ where: { id: target.id } }),
    // History for the "Removed" tab. Leaving on your own has no note.
    prisma.removedMember.create({
      data: {
        orgId: orgId(req),
        userId: target.userId,
        name: target.user.name,
        email: target.user.email.toLowerCase(),
        role: target.role,
        allProjects: access.allProjects,
        projectIds: access.projectIds,
        joinedAt: target.createdAt,
        removedById: userId(req),
        removedByName: actor?.name ?? null,
        note: isSelf ? null : note || null,
        kind: isSelf ? 'LEFT' : 'REMOVED',
        rejoinedAt: null,
      },
    }),
  ]);
  await evictFromOrg(target.userId, orgId(req));
  await logActivity({
    orgId: orgId(req),
    actorId: userId(req),
    action: isSelf ? 'member.left' : 'member.removed',
    entityType: 'member',
    entityId: target.userId,
    metadata: { name: target.user.name },
  });
  emitToOrg(orgId(req), 'member:removed', { id: target.id, userId: target.userId });
  res.status(204).end();
});

/** Past members (removed or left), newest first, for the Members page "Removed" tab. Admins only. */
org.get('/removed-members', requirePermission('member:manage'), async (req, res) => {
  const rows = await prisma.removedMember.findMany({ where: { orgId: orgId(req) }, orderBy: { removedAt: 'desc' }, take: 500 });
  const emails = [...new Set(rows.map((r) => r.email))];
  const [users, members, invites] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, avatarUrl: true } }),
    prisma.membership.findMany({ where: { orgId: orgId(req), user: { email: { in: emails } } }, select: { user: { select: { email: true } } } }),
    prisma.invitation.findMany({ where: { orgId: orgId(req), email: { in: emails }, acceptedAt: null, expiresAt: { gt: new Date() } }, select: { email: true } }),
  ]);
  const avatar = new Map(users.map((u) => [u.id, u.avatarUrl]));
  const memberNow = new Set(members.map((m) => m.user.email.toLowerCase()));
  const invited = new Set(invites.map((i) => i.email));
  res.json({
    removed: rows.map((r) => ({
      ...r,
      avatarUrl: avatar.get(r.userId) ?? null,
      accountDeleted: !avatar.has(r.userId),
      memberAgain: memberNow.has(r.email),
      pendingInvite: invited.has(r.email),
    })),
  });
});

// Invitations

org.get('/invitations', requirePermission('member:invite'), async (req, res) => {
  const invitations = await prisma.invitation.findMany({
    where: { orgId: orgId(req), acceptedAt: null, expiresAt: { gt: new Date() } },
    include: { invitedBy: { select: memberUserSelect } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ invitations: invitations.map((i) => ({ ...i, link: `${config.APP_URL}/invite/${i.token}` })) });
});

const inviteSchema = accessSchema.extend({ email: z.string().trim().toLowerCase().email(), role: z.enum(ROLES).default('MEMBER') });

org.post('/invitations', requirePermission('member:invite'), async (req, res) => {
  const { email, role, ...requested } = inviteSchema.parse(req.body);
  if (!canChangeRole(req.membership!.role)) throw forbidden('Only admins can invite people');
  const already = await prisma.membership.findFirst({ where: { orgId: orgId(req), user: { email } } });
  if (already) throw badRequest('This person is already a member');
  const access = await resolveAccess(orgId(req), role, requested);

  // Replace any pending invite for the same email.
  await prisma.invitation.deleteMany({ where: { orgId: orgId(req), email, acceptedAt: null } });
  const invitation = await prisma.invitation.create({
    data: { orgId: orgId(req), email, role, ...access, token: randomToken(32), invitedById: userId(req), expiresAt: new Date(Date.now() + 7 * 86_400_000), acceptedAt: null },
    include: { invitedBy: { select: memberUserSelect } },
  });
  const link = `${config.APP_URL}/invite/${invitation.token}`;

  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    await notify({
      userId: existingUser.id,
      type: 'org.invited',
      title: `You've been invited to ${req.membership!.org.name}`,
      body: `Role: ${roleLabel(role)} · ${access.allProjects ? 'All projects' : `${access.projectIds.length} ${access.projectIds.length === 1 ? 'project' : 'projects'}`}`,
      link: `/invite/${invitation.token}`,
    });
  }
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'invitation.created', entityType: 'invitation', entityId: invitation.id, metadata: { email, role, allProjects: access.allProjects, projectCount: access.projectIds.length } });
  res.status(201).json({ invitation: { ...invitation, link } });
});

org.delete('/invitations/:invitationId', requirePermission('member:invite'), async (req, res) => {
  const { count } = await prisma.invitation.deleteMany({ where: { id: param(req, 'invitationId'), orgId: orgId(req) } });
  if (!count) throw notFound('Invitation');
  res.status(204).end();
});

// Workspaces

org.get('/workspaces', async (req, res) => {
  const workspaces = await prisma.workspace.findMany({
    where: { orgId: orgId(req) },
    include: { _count: { select: { projects: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ workspaces });
});

const workspaceSchema = z.object({ name: z.string().trim().min(1).max(60), description: z.string().trim().max(300).nullish() });

org.post('/workspaces', requirePermission('workspace:manage'), async (req, res) => {
  const body = workspaceSchema.parse(req.body);
  const workspace = await prisma.workspace.create({ data: { ...body, orgId: orgId(req) } });
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'workspace.created', entityType: 'workspace', entityId: workspace.id, metadata: { name: workspace.name } });
  emitToOrg(orgId(req), 'workspace:changed', workspace);
  res.status(201).json({ workspace });
});

org.patch('/workspaces/:workspaceId', requirePermission('workspace:manage'), async (req, res) => {
  const body = workspaceSchema.partial().parse(req.body);
  const existing = await prisma.workspace.findFirst({ where: { id: param(req, 'workspaceId'), orgId: orgId(req) } });
  if (!existing) throw notFound('Workspace');
  const workspace = await prisma.workspace.update({ where: { id: existing.id }, data: body });
  emitToOrg(orgId(req), 'workspace:changed', workspace);
  res.json({ workspace });
});

org.delete('/workspaces/:workspaceId', requirePermission('workspace:manage'), async (req, res) => {
  const existing = await prisma.workspace.findFirst({ where: { id: param(req, 'workspaceId'), orgId: orgId(req) } });
  if (!existing) throw notFound('Workspace');
  if ((await prisma.workspace.count({ where: { orgId: orgId(req) } })) <= 1) throw badRequest('An organization needs at least one workspace');
  await prisma.workspace.delete({ where: { id: existing.id } });
  await logActivity({ orgId: orgId(req), actorId: userId(req), action: 'workspace.deleted', entityType: 'workspace', entityId: existing.id, metadata: { name: existing.name } });
  emitToOrg(orgId(req), 'workspace:changed', { id: existing.id, deleted: true });
  res.status(204).end();
});

org.use('/projects', projectsRouter);
org.use('/tasks', tasksRouter);
org.use('/analytics', requirePermission('analytics:read'), analyticsRouter);
org.use('/activity', requirePermission('activity:read'), activityRouter);

// ── Invitation acceptance (not org-scoped: the user isn't a member yet) ──────

export const invitationsRouter = Router();

async function findValidInvitation(token: string) {
  const inv = await prisma.invitation.findUnique({ where: { token }, include: { org: true, invitedBy: { select: memberUserSelect } } });
  if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) throw notFound('Invitation');
  return inv;
}

/** Marks every open invitation for this email in this org as accepted. */
async function closeInvitations(orgId: string, email: string) {
  await prisma.invitation.updateMany({ where: { orgId, email: email.toLowerCase(), acceptedAt: null }, data: { acceptedAt: new Date() } });
}

/** Pending invitations addressed to the signed-in user's email (Home screen). */
invitationsRouter.get('/', requireAuth, async (req, res) => {
  const email = req.user!.email.toLowerCase();
  const open = await prisma.invitation.findMany({
    where: { email, acceptedAt: null, expiresAt: { gt: new Date() } },
    include: { org: { select: { id: true, name: true, slug: true } }, invitedBy: { select: memberUserSelect } },
    orderBy: { createdAt: 'desc' },
  });
  // An invite to an org the user already belongs to has nothing left to do: close it instead of listing it.
  const memberOf = new Set(
    (await prisma.membership.findMany({ where: { userId: userId(req), orgId: { in: open.map((i) => i.orgId) } }, select: { orgId: true } })).map((m) => m.orgId),
  );
  const stale = [...new Set(open.filter((i) => memberOf.has(i.orgId)).map((i) => i.orgId))];
  await Promise.all(stale.map((orgId) => closeInvitations(orgId, email)));
  const invitations = open.filter((i) => !memberOf.has(i.orgId));
  res.json({
    invitations: invitations.map((i) => ({ token: i.token, role: i.role, createdAt: i.createdAt, expiresAt: i.expiresAt, invitedBy: i.invitedBy, org: i.org })),
  });
});

/** Public preview: anyone holding the link can see who invited them, so signed-out people can decide to register. */
invitationsRouter.get('/:token', async (req, res) => {
  const inv = await findValidInvitation(param(req, 'token'));
  const ids = accessibleProjectIds(inv);
  const [projects, people, projectNames] = await Promise.all([
    prisma.project.count({ where: { orgId: inv.orgId, archivedAt: null, ...(ids ? { id: { in: ids } } : {}) } }),
    prisma.membership.count({ where: { orgId: inv.orgId } }),
    // Names only for a chosen list: the invitee is about to get exactly these.
    ids ? prisma.project.findMany({ where: { orgId: inv.orgId, id: { in: ids } }, select: { name: true }, orderBy: { name: 'asc' } }) : null,
  ]);
  res.json({
    invitation: {
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expiresAt,
      // Public endpoint: share the inviter's name and picture, not their email.
      invitedBy: { name: inv.invitedBy.name, avatarUrl: inv.invitedBy.avatarUrl },
      org: { id: inv.org.id, name: inv.org.name, slug: inv.org.slug },
      stats: { projects, people },
      access: { allProjects: !ids, projects: projectNames?.map((p) => p.name) ?? [] },
    },
  });
});

invitationsRouter.post('/:token/decline', requireAuth, async (req, res) => {
  const inv = await findValidInvitation(param(req, 'token'));
  if (inv.email !== req.user!.email.toLowerCase()) throw forbidden(`This invitation was sent to ${inv.email}`);
  await prisma.invitation.delete({ where: { id: inv.id } });
  res.status(204).end();
});

invitationsRouter.post('/:token/accept', requireAuth, async (req, res) => {
  const inv = await findValidInvitation(param(req, 'token'));
  if (inv.email !== req.user!.email.toLowerCase()) throw forbidden(`This invitation was sent to ${inv.email}`);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId(req) }, select: memberUserSelect });
  const existing = await prisma.membership.findUnique({ where: { userId_orgId: { userId: user.id, orgId: inv.orgId } } });
  let joined = false;
  if (!existing) {
    try {
      // The project access chosen in the invitation (missing on old invitations = all projects).
      const access = accessOf(inv);
      await prisma.membership.create({ data: { userId: user.id, orgId: inv.orgId, role: inv.role, allProjects: access.allProjects, projectIds: access.projectIds } });
      joined = true;
    } catch (err) {
      // Accepted twice at the same moment (two tabs, double click): the other request made the
      // membership, so this one just closes the invitation like the "already a member" case.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }
  // Always close the invitation (and any other open one for this person and org), even when they
  // were already a member: otherwise it stays "pending" on Home and Notifications until it expires.
  await closeInvitations(inv.orgId, inv.email);
  if (joined) {
    // Their earlier removal stays in the history, marked "Rejoined".
    await prisma.removedMember.updateMany({
      where: { orgId: inv.orgId, OR: [{ userId: user.id }, { email: user.email.toLowerCase() }], rejoinedAt: null },
      data: { rejoinedAt: new Date() },
    });
    await logActivity({ orgId: inv.orgId, actorId: user.id, action: 'member.joined', entityType: 'member', entityId: user.id, metadata: { name: user.name, role: inv.role } });
    emitToOrg(inv.orgId, 'member:added', { userId: user.id });
  }
  res.json({ organization: { id: inv.org.id, name: inv.org.name, slug: inv.org.slug } });
});
