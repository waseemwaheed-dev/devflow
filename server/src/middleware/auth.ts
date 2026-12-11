import type { NextFunction, Request, Response } from 'express';
import type { Membership, Organization } from '@prisma/client';
import { verifyAccessToken } from '../lib/tokens.js';
import { forbidden, notFound, unauthorized } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { can, type Permission } from '../lib/permissions.js';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string };
      membership?: Membership & { org: Organization };
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(unauthorized());
  try {
    const payload = verifyAccessToken(header.slice(7));
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch {
    next(unauthorized('Invalid or expired access token'));
  }
}

/** Loads the caller's membership in `:orgId`. Non-members get 404 so org IDs can't be probed. */
export async function loadMembership(req: Request, _res: Response, next: NextFunction) {
  const orgId = param(req, 'orgId');
  const membership = await prisma.membership.findUnique({
    where: { userId_orgId: { userId: req.user!.id, orgId } },
    include: { org: true },
  });
  if (!membership) return next(notFound('Organization'));
  req.membership = membership;
  next();
}

export const requirePermission =
  (permission: Permission) => (req: Request, _res: Response, next: NextFunction) => {
    if (!req.membership || !can(req.membership.role, permission)) return next(forbidden());
    next();
  };

export const userId = (req: Request) => req.user!.id;
export const orgId = (req: Request) => req.membership!.orgId;

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * Reads a route param as a string (params are typed `string | string[]` under mergeParams routers).
 * `*Id` params must be MongoDB ObjectIds; anything else is a 404 rather than a database error.
 */
export const param = (req: Request, name: string): string => {
  const raw = req.params[name] as string | string[] | undefined;
  const v = Array.isArray(raw) ? raw[0] : (raw ?? '');
  if (name.endsWith('Id') && !OBJECT_ID.test(v)) throw notFound();
  return v;
};
