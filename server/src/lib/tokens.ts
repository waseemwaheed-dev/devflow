import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { Response } from 'express';
import { config, isProd } from '../config.js';
import { prisma } from './prisma.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export const REFRESH_COOKIE = 'devflow_rt';

export function signAccessToken(user: { id: string; email: string }): string {
  const payload: AccessTokenPayload = { sub: user.id, email: user.email };
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    expiresIn: config.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, config.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Creates an opaque refresh token; only its hash is stored so a DB leak doesn't leak sessions. */
export async function issueRefreshToken(userId: string): Promise<string> {
  const raw = jwt.sign({ sub: userId, jti: randomToken(16) }, config.JWT_REFRESH_SECRET, {
    expiresIn: `${config.REFRESH_TOKEN_TTL_DAYS}d`,
  });
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: sha256(raw),
      revokedAt: null,
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    },
  });
  return raw;
}

/**
 * How long a just-rotated token is still accepted. Two tabs, or a reload in the middle of a
 * refresh, can send the same token at once; without this the second request looked like theft
 * and signed the user out everywhere.
 */
export const ROTATION_GRACE_MS = 10_000;

const inGrace = (t: { rotatedAt: Date | null }) => !!t.rotatedAt && Date.now() - t.rotatedAt.getTime() < ROTATION_GRACE_MS;

/**
 * Validates and rotates a refresh token. Reuse of an already-revoked token signals theft,
 * so every session of that user is revoked, except a token rotated in the last few seconds
 * (a concurrent refresh), which gets a fresh token of its own. A signed-out token never does.
 */
export async function rotateRefreshToken(raw: string): Promise<{ userId: string; token: string } | null> {
  let sub: string;
  try {
    sub = (jwt.verify(raw, config.JWT_REFRESH_SECRET) as { sub: string }).sub;
  } catch {
    return null;
  }
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!stored || stored.userId !== sub) return null;
  if (stored.expiresAt < new Date()) return null;
  if (stored.revokedAt) {
    if (inGrace(stored)) return { userId: sub, token: await issueRefreshToken(sub) };
    await prisma.refreshToken.updateMany({ where: { userId: sub, revokedAt: null }, data: { revokedAt: new Date() } });
    return null;
  }

  // Claim the token atomically: if a concurrent request rotated it first, this is the same race.
  const now = new Date();
  const { count } = await prisma.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: now, rotatedAt: now } });
  if (!count) {
    const latest = await prisma.refreshToken.findUnique({ where: { id: stored.id } });
    if (!latest || !inGrace(latest)) return null;
  }
  return { userId: sub, token: await issueRefreshToken(sub) };
}

/**
 * Ends every session of a user except the one holding `keepRaw` (e.g. after a password change,
 * so a stolen session can't outlive the reset while the device that changed it stays signed in).
 * The tokens are deleted, not marked revoked: rotateRefreshToken treats reuse of a revoked token as
 * theft and signs out every session, which would also sign out the device that changed the password.
 */
export async function revokeOtherRefreshTokens(userId: string, keepRaw?: string) {
  const keepHash = keepRaw ? sha256(keepRaw) : undefined;
  const { count } = await prisma.refreshToken.deleteMany({
    where: { userId, revokedAt: null, ...(keepHash ? { tokenHash: { not: keepHash } } : {}) },
  });
  return count;
}

export async function revokeRefreshToken(raw: string) {
  await prisma.refreshToken.updateMany({ where: { tokenHash: sha256(raw), revokedAt: null }, data: { revokedAt: new Date() } });
}

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
}
