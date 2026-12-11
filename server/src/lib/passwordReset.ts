import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from './prisma.js';
import { sha256 } from './tokens.js';

export const RESET_TTL_MINUTES = 30;

// A separate key, so a reset token can never be passed off as a session token or the other way round.
const resetSecret = () => crypto.createHmac('sha256', config.JWT_REFRESH_SECRET).update('devflow:password-reset').digest('hex');

// Ties the token to the password at the time it was made: once the password changes (by this
// reset or any other way) the token stops working, so every link is single use.
const passwordFingerprint = (passwordHash: string | null) => sha256(passwordHash ?? 'no-password').slice(0, 16);

interface ResetPayload {
  sub: string;
  pwv: string;
  purpose: 'password-reset';
}

export function createResetToken(user: { id: string; passwordHash: string | null }) {
  const payload: ResetPayload = { sub: user.id, pwv: passwordFingerprint(user.passwordHash), purpose: 'password-reset' };
  return jwt.sign(payload, resetSecret(), { expiresIn: `${RESET_TTL_MINUTES}m` });
}

/** The user a reset token belongs to, or null when it is malformed, expired or already used. */
export async function verifyResetToken(token: string) {
  let payload: ResetPayload;
  try {
    payload = jwt.verify(token, resetSecret()) as ResetPayload;
  } catch {
    return null;
  }
  if (payload.purpose !== 'password-reset' || !/^[a-f\d]{24}$/i.test(payload.sub)) return null;
  const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, name: true, passwordHash: true } });
  if (!user || passwordFingerprint(user.passwordHash) !== payload.pwv) return null;
  return user;
}
