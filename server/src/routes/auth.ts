import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma.js';
import { HttpError, badRequest, conflict, unauthorized } from '../lib/errors.js';
import { escapeHtml, mailEnabled, sendMail } from '../lib/mailer.js';
import { sendWelcomeEmail } from '../services/welcomeEmail.js';
import { RESET_TTL_MINUTES, createResetToken, verifyResetToken } from '../lib/passwordReset.js';
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  issueRefreshToken,
  revokeOtherRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  setRefreshCookie,
  signAccessToken,
} from '../lib/tokens.js';
import { requireAuth, userId } from '../middleware/auth.js';
import { isObjectId } from '../lib/ids.js';
import { config } from '../config.js';

export const authRouter = Router();

const credentialLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });

export const publicUserSelect = { id: true, email: true, name: true, avatarUrl: true, createdAt: true } as const;

async function startSession(res: import('express').Response, user: { id: string; email: string }) {
  setRefreshCookie(res, await issueRefreshToken(user.id));
  return signAccessToken(user);
}

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

authRouter.post('/register', credentialLimiter, async (req, res) => {
  const body = registerSchema.parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('An account with this email already exists');
  const user = await prisma.user.create({
    data: { name: body.name, email: body.email, passwordHash: await bcrypt.hash(body.password, 12) },
    select: publicUserSelect,
  });
  sendWelcomeEmail(user);
  res.status(201).json({ user, accessToken: await startSession(res, user) });
});

const DUMMY_HASH = bcrypt.hashSync('devflow-timing-guard', 12);

const loginSchema =z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

authRouter.post('/login', credentialLimiter, async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  // Compare against a dummy hash when the user is missing to keep timing uniform.
  const hash = user?.passwordHash ?? DUMMY_HASH;
  const ok = await bcrypt.compare(body.password, hash);
  if (!user || !user.passwordHash || !ok) throw unauthorized('Invalid email or password');
  const { passwordHash: _omit, ...publicUser } = user;
  res.json({ user: publicUser, accessToken: await startSession(res, user) });
});

// ── Forgotten password ───────────────────────────────────────────────────────

// Each forgot-password request can send an email, so it is limited more tightly than sign-in.
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });
const checkLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const resetLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const INVALID_RESET = 'This reset link is invalid or has expired. Ask for a new one.';


authRouter.post('/forgot-password', forgotLimiter, async (req, res) => {
  const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, passwordHash: true } });
  if (user) {
    const link = `${config.APP_URL}/reset-password?token=${encodeURIComponent(createResetToken(user))}`;
    // Not awaited: the reply must look and take the same whether or not the account exists.
    sendMail({
      to: user.email,
      subject: 'Reset your DevFlow password',
      text: `Hi ${user.name},\n\nUse this link to choose a new password. It works once and expires in ${RESET_TTL_MINUTES} minutes:\n\n${link}\n\nIf you didn't ask for this, you can ignore this email; your password stays the same.`,
      html: `<p>Hi ${escapeHtml(user.name)},</p><p>Use this link to choose a new password. It works once and expires in ${RESET_TTL_MINUTES} minutes:</p><p><a href="${escapeHtml(link)}">Reset my password</a></p><p>If you didn't ask for this, you can ignore this email; your password stays the same.</p>`,
    }).catch((err) => console.error('[mail] password reset email failed:', err));
  }
  // Same answer either way, so this can't be used to find out who has an account.
  res.json({ ok: true });
});

const resetTokenSchema = z.string().min(1).max(2000);

/** Lets the reset page tell a dead link apart before the user types a new password. */
authRouter.post('/reset-password/check', checkLimiter, async (req, res) => {
  const { token } = z.object({ token: resetTokenSchema }).parse(req.body);
  const user = await verifyResetToken(token);
  if (!user) throw badRequest(INVALID_RESET);
  res.json({ email: user.email });
});

authRouter.post('/reset-password', resetLimiter, async (req, res) => {
  const { token, password } = z.object({ token: resetTokenSchema, password: z.string().min(8).max(128) }).parse(req.body);
  const user = await verifyResetToken(token);
  if (!user) throw badRequest(INVALID_RESET);
  const passwordHash = await bcrypt.hash(password, 12);
  // Only replace the password the token was made for: of two submits with the same link, one wins.
  const { count } = user.passwordHash
    ? await prisma.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash } })
    : await prisma.user.updateMany({ where: { id: user.id }, data: { passwordHash } });
  if (count === 0) throw badRequest(INVALID_RESET);
  // Whoever had the old password may still be signed in somewhere: end every session.
  const { count: signedOutSessions } = await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  res.json({ ok: true, email: user.email, signedOutSessions });
});

authRouter.post('/refresh', async (req, res) => {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (!raw) throw unauthorized('No session');
  const rotated = await rotateRefreshToken(raw);
  if (!rotated) {
    clearRefreshCookie(res);
    throw unauthorized('Session expired');
  }
  const user = await prisma.user.findUnique({ where: { id: rotated.userId }, select: publicUserSelect });
  if (!user) throw unauthorized('Session expired');
  setRefreshCookie(res, rotated.token);
  res.json({ user, accessToken: signAccessToken(user) });
});

authRouter.post('/logout', async (req, res) => {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (raw) await revokeRefreshToken(raw);
  clearRefreshCookie(res);
  res.status(204).end();
});

authRouter.get('/providers', (_req, res) => {
  res.json({
    google: !!(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
    github: !!(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET),
    email: mailEnabled(),
  });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: userId(req) }, select: publicUserSelect });
  if (!user) throw unauthorized();
  res.json({ user });
});

// Profile photos are stored in the database (Avatar) and served publicly at /api/avatars/<id>.
// The user record stores only the path, never a host, so the same value works on localhost and on
// the live domain: the browser resolves it against whatever site it is served from.
const AVATAR_PATH = /^\/api\/avatars\/[a-f\d]{24}$/i;
const AVATAR_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (AVATAR_TYPES[file.mimetype]) cb(null, true);
    else cb(new HttpError(400, 'Profile photo must be a PNG, JPG, WEBP or GIF image'));
  },
});

/** The /api/avatars/<file> path if `url` points at one of our uploaded photos, else null. */
function ownAvatarPath(url: string | null | undefined) {
  if (!url) return null;
  if (AVATAR_PATH.test(url)) return url;
  try {
    const u = new URL(url);
    // Full links to our own photo route (any host, e.g. an old localhost link) still count as ours.
    return AVATAR_PATH.test(u.pathname) ? u.pathname : null;
  } catch {
    return null;
  }
}

/** Deletes a previously uploaded photo (external avatar URLs are left alone). */
async function removeStoredAvatar(url: string | null | undefined) {
  const own = ownAvatarPath(url);
  if (!own) return;
  await prisma.avatar.deleteMany({ where: { id: path.posix.basename(own) } });
}

/** Serves a stored profile photo. Ids are never reused, so browsers may cache it for good. */
export async function serveAvatar(req: Request, res: Response) {
  const id = String(req.params.avatarId);
  const avatar = isObjectId(id) ? await prisma.avatar.findUnique({ where: { id } }) : null;
  if (!avatar) return void res.status(404).end();
  res.set({
    'Content-Type': avatar.mimeType,
    'Content-Length': String(avatar.size),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(Buffer.from(avatar.data));
}

const updateMeSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  // Only https: links or our own uploaded file. Other schemes (javascript:, data:, http:) are refused,
  // and an empty string clears the photo just like null does.
  avatarUrl: z
    .union([
      z.literal('').transform(() => null),
      z.string().max(500).url().refine((v) => /^https:\/\//i.test(v), 'Photo link must start with https://'),
      z.string().regex(AVATAR_PATH),
    ], { errorMap: () => ({ message: 'Photo link must be an https:// URL' }) })
    .nullable()
    .optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const body = updateMeSchema.parse(req.body);
  const data: { name?: string; avatarUrl?: string | null; passwordHash?: string } = { name: body.name, avatarUrl: body.avatarUrl };
  if (body.newPassword) {
    const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId(req) } });
    if (existing.passwordHash && !(await bcrypt.compare(body.currentPassword ?? '', existing.passwordHash))) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    data.passwordHash = await bcrypt.hash(body.newPassword, 12);
  }
  const before = body.avatarUrl !== undefined ? await prisma.user.findUnique({ where: { id: userId(req) }, select: { avatarUrl: true } }) : null;
  const user = await prisma.user.update({ where: { id: userId(req) }, data, select: publicUserSelect });
  if (before && before.avatarUrl !== user.avatarUrl) await removeStoredAvatar(before.avatarUrl);
  // A new password signs out every other device; this one keeps its session.
  const signedOutSessions = data.passwordHash ? await revokeOtherRefreshTokens(user.id, req.cookies?.[REFRESH_COOKIE]) : undefined;
  res.json({ user, ...(signedOutSessions !== undefined ? { signedOutSessions } : {}) });
});

authRouter.post('/me/avatar', requireAuth, (req, res, next) => {
  avatarUpload.single('avatar')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'Profile photo must be 2 MB or smaller' : err.message));
    if (err) return next(err);
    (async () => {
      if (!req.file) throw new HttpError(400, 'Choose an image to upload');
      const before = await prisma.user.findUnique({ where: { id: userId(req) }, select: { avatarUrl: true } });
      const avatar = await prisma.avatar.create({
        data: { userId: userId(req), mimeType: req.file.mimetype, size: req.file.size, data: new Uint8Array(req.file.buffer) },
        select: { id: true },
      });
      const avatarPath = `/api/avatars/${avatar.id}`;
      await prisma.avatar.update({ where: { id: avatar.id }, data: { url: `${config.APP_URL}${avatarPath}` } });
      const user = await prisma.user.update({ where: { id: userId(req) }, data: { avatarUrl: avatarPath }, select: publicUserSelect });
      await removeStoredAvatar(before?.avatarUrl);
      res.json({ user });
    })().catch(next);
  });
});

authRouter.delete('/me/avatar', requireAuth, async (req, res) => {
  const before = await prisma.user.findUnique({ where: { id: userId(req) }, select: { avatarUrl: true } });
  const user = await prisma.user.update({ where: { id: userId(req) }, data: { avatarUrl: null }, select: publicUserSelect });
  await removeStoredAvatar(before?.avatarUrl);
  res.json({ user });
});
