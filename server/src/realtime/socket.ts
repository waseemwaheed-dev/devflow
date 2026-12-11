import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { verifyAccessToken } from '../lib/tokens.js';
import { prisma } from '../lib/prisma.js';
import { config } from '../config.js';
import { accessibleProjectIds, hasProjectAccess } from '../lib/access.js';

let io: Server | null = null;

const isObjectId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);

/**
 * Rooms:
 *   user:{id}          – personal notifications (joined automatically)
 *   org:{id}           – org-wide changes everyone may know about (members, workspaces, org deleted)
 *   org:{id}:all       – people who see every project (Admins, "All projects" Members)
 *   org:{id}:admins    – Admins only: people/org events (who joined, was invited or removed, role changes)
 *   org:{id}:p:{pid}   – Members limited to a list of projects, one room per project they can open
 *   project:{id}       – board updates, comments and attachments while the board is open
 * Project-related events go to `org:{id}:all` + `org:{id}:p:{pid}`, so a limited Member never receives
 * live data from a project they can't open.
 */
function accessRooms(orgId: string, m: { role: string; allProjects?: boolean | null; projectIds?: string[] | null }) {
  const ids = accessibleProjectIds(m);
  const rooms = ids ? ids.map((id) => `org:${orgId}:p:${id}`) : [`org:${orgId}:all`];
  if (m.role === 'OWNER') rooms.push(`org:${orgId}:admins`);
  return rooms;
}

export function initRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: config.APP_URL, credentials: true } });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('unauthorized'));
    try {
      const payload = verifyAccessToken(token);
      socket.data.userId = payload.sub;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const uid = socket.data.userId as string;
    socket.join(`user:${uid}`);

    const leaveOrgRooms = (orgId: string) => {
      for (const room of [...socket.rooms]) if (room === `org:${orgId}` || room.startsWith(`org:${orgId}:`)) socket.leave(room);
    };

    socket.on('org:join', async (orgId: string, ack?: (ok: boolean) => void) => {
      const m = isObjectId(orgId) ? await prisma.membership.findUnique({ where: { userId_orgId: { userId: uid, orgId } } }).catch(() => null) : null;
      if (m) {
        leaveOrgRooms(orgId); // re-joining after an access change must not keep old project rooms
        socket.join([`org:${orgId}`, ...accessRooms(orgId, m)]);
      }
      ack?.(!!m);
    });
    socket.on('org:leave', (orgId: string) => leaveOrgRooms(orgId));

    socket.on('project:join', async (projectId: string, ack?: (ok: boolean) => void) => {
      let ok = false;
      if (isObjectId(projectId)) {
        const project = await prisma.project.findUnique({ where: { id: projectId }, select: { orgId: true } }).catch(() => null);
        const m = project ? await prisma.membership.findUnique({ where: { userId_orgId: { userId: uid, orgId: project.orgId } } }).catch(() => null) : null;
        ok = !!m && hasProjectAccess(m, projectId);
      }
      if (ok) socket.join(`project:${projectId}`);
      ack?.(ok);
    });
    socket.on('project:leave', (projectId: string) => socket.leave(`project:${projectId}`));
  });

  return io;
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}
/** Org-wide events that don't reveal project data. */
export function emitToOrg(orgId: string, event: string, payload: unknown) {
  io?.to(`org:${orgId}`).emit(event, payload);
}
/** Everyone in the org who can open the project (each socket gets the event once). */
export function emitToProjectAudience(orgId: string, projectId: string, event: string, payload: unknown) {
  io?.to([`org:${orgId}:all`, `org:${orgId}:p:${projectId}`]).emit(event, payload);
}
export function emitToAdmins(orgId: string, event: string, payload: unknown) {
  io?.to(`org:${orgId}:admins`).emit(event, payload);
}
export function emitToProject(projectId: string, event: string, payload: unknown) {
  io?.to(`project:${projectId}`).emit(event, payload);
}

/**
 * After a member's role or project access changes: moves their open sockets into the right rooms
 * and out of boards they can no longer open, then tells their pages to reload.
 */
export async function syncAccess(userId: string, orgId: string) {
  if (!io) return;
  const m = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } });
  if (!m) return evictFromOrg(userId, orgId);
  const ids = accessibleProjectIds(m);
  const projects = await prisma.project.findMany({ where: { orgId }, select: { id: true } });
  const sockets = await io.in(`user:${userId}`).fetchSockets();
  for (const s of sockets) {
    const rooms = [...s.rooms];
    for (const room of rooms) if (room.startsWith(`org:${orgId}:`)) s.leave(room);
    if (rooms.includes(`org:${orgId}`)) s.join(accessRooms(orgId, m));
    if (ids) for (const p of projects) if (!ids.includes(p.id)) s.leave(`project:${p.id}`);
  }
  emitToUser(userId, 'access:changed', { orgId });
}

export async function evictFromOrg(userId: string, orgId: string) {
  if (!io) return;
  const projects = await prisma.project.findMany({ where: { orgId }, select: { id: true } });
  const sockets = await io.in(`user:${userId}`).fetchSockets();
  for (const s of sockets) {
    for (const room of [...s.rooms]) if (room === `org:${orgId}` || room.startsWith(`org:${orgId}:`)) s.leave(room);
  }
  io.in(`user:${userId}`).socketsLeave(projects.map((p) => `project:${p.id}`));
}
