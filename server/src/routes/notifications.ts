import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { notFound } from '../lib/errors.js';
import { userId } from '../middleware/auth.js';

export const notificationsRouter = Router();

notificationsRouter.get('/', async (req, res) => {
  const { unread, limit } = z
    .object({ unread: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) })
    .parse(req.query);
  const where = { userId: userId(req), ...(unread === 'true' ? { readAt: null } : {}) };
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit }),
    prisma.notification.count({ where: { userId: userId(req), readAt: null } }),
  ]);
  res.json({ notifications, unreadCount });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const { count } = await prisma.notification.updateMany({ where: { id: req.params.id, userId: userId(req), readAt: null }, data: { readAt: new Date() } });
  if (!count && !(await prisma.notification.findFirst({ where: { id: req.params.id, userId: userId(req) } }))) throw notFound('Notification');
  res.status(204).end();
});

notificationsRouter.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: userId(req), readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});

notificationsRouter.delete('/:id', async (req, res) => {
  await prisma.notification.deleteMany({ where: { id: req.params.id, userId: userId(req) } });
  res.status(204).end();
});
