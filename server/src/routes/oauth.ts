import { Router, type Response } from 'express';
import type { AuthProvider } from '@prisma/client';
import { config, isProd } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { issueRefreshToken, randomToken, setRefreshCookie } from '../lib/tokens.js';
import { sendWelcomeEmail } from '../services/welcomeEmail.js';

/**
 * Authorization-code OAuth for Google and GitHub. On success the server sets the refresh
 * cookie and redirects to the SPA, which exchanges it for an access token via /auth/refresh.
 */
export const oauthRouter = Router();

const STATE_COOKIE = 'devflow_oauth_state';

interface Profile {
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl?: string;
}

interface ProviderDef {
  enum: AuthProvider;
  clientId?: string;
  clientSecret?: string;
  authorizeUrl: string;
  scope: string;
  exchange(code: string, redirectUri: string): Promise<string>;
  profile(accessToken: string): Promise<Profile>;
}

const callbackUrl = (provider: string) => `${config.APP_URL}/api/auth/oauth/${provider}/callback`;

async function postForm(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body),
  });
  const json = (await res.json()) as { access_token?: string; error?: string };
  if (!res.ok || !json.access_token) throw new Error(`Token exchange failed: ${json.error ?? res.status}`);
  return json.access_token;
}

const providers: Record<string, ProviderDef> = {
  google: {
    enum: 'GOOGLE',
    clientId: config.GOOGLE_CLIENT_ID,
    clientSecret: config.GOOGLE_CLIENT_SECRET,
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid email profile',
    exchange: (code, redirect_uri) =>
      postForm('https://oauth2.googleapis.com/token', {
        code,
        redirect_uri,
        grant_type: 'authorization_code',
        client_id: config.GOOGLE_CLIENT_ID!,
        client_secret: config.GOOGLE_CLIENT_SECRET!,
      }),
    async profile(token) {
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token}` } });
      const p = (await res.json()) as { sub: string; email: string; email_verified: boolean; name?: string; picture?: string };
      return { providerAccountId: p.sub, email: p.email, emailVerified: !!p.email_verified, name: p.name ?? p.email, avatarUrl: p.picture };
    },
  },
  github: {
    enum: 'GITHUB',
    clientId: config.GITHUB_CLIENT_ID,
    clientSecret: config.GITHUB_CLIENT_SECRET,
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    scope: 'read:user user:email',
    exchange: (code, redirect_uri) =>
      postForm('https://github.com/login/oauth/access_token', {
        code,
        redirect_uri,
        client_id: config.GITHUB_CLIENT_ID!,
        client_secret: config.GITHUB_CLIENT_SECRET!,
      }),
    async profile(token) {
      const headers = { Authorization: `Bearer ${token}`, 'User-Agent': 'DevFlow', Accept: 'application/vnd.github+json' };
      const [userRes, emailsRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers }),
        fetch('https://api.github.com/user/emails', { headers }),
      ]);
      const u = (await userRes.json()) as { id: number; login: string; name?: string; avatar_url?: string };
      const emails = (await emailsRes.json()) as { email: string; primary: boolean; verified: boolean }[];
      const primary = Array.isArray(emails) ? (emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified)) : undefined;
      if (!primary) throw new Error('No verified email on GitHub account');
      return { providerAccountId: String(u.id), email: primary.email, emailVerified: true, name: u.name || u.login, avatarUrl: u.avatar_url };
    },
  },
};

function fail(res: Response, message: string) {
  res.redirect(`${config.APP_URL}/login?error=${encodeURIComponent(message)}`);
}

oauthRouter.get('/:provider', (req, res) => {
  const p = providers[req.params.provider];
  if (!p?.clientId || !p.clientSecret) return fail(res, 'This sign-in provider is not configured');
  const state = randomToken(24);
  res.cookie(STATE_COOKIE, state, { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: 10 * 60_000, path: '/api/auth/oauth' });
  const url = new URL(p.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: callbackUrl(req.params.provider),
    response_type: 'code',
    scope: p.scope,
    state,
  }).toString();
  res.redirect(url.toString());
});

oauthRouter.get('/:provider/callback', async (req, res) => {
  const p = providers[req.params.provider];
  const { code, state } = req.query as { code?: string; state?: string };
  const expected = req.cookies?.[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: '/api/auth/oauth' });
  if (!p || !code || !state || state !== expected) return fail(res, 'Sign-in was cancelled or expired. Please try again.');

  try {
    const token = await p.exchange(code, callbackUrl(req.params.provider));
    const profile = await p.profile(token);
    const email = profile.email.toLowerCase();

    const account = await prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: p.enum, providerAccountId: profile.providerAccountId } },
      include: { user: true },
    });

    let user = account?.user;
    let created = false;
    if (!user) {
      const existing = await prisma.user.findUnique({ where: { email } });
      // Only auto-link to an existing account when the provider vouches for the email.
      if (existing && !profile.emailVerified) return fail(res, 'Please verify your email with the provider first');
      if (existing) user = existing;
      else {
        user = await prisma.user.create({ data: { email, name: profile.name, avatarUrl: profile.avatarUrl } });
        created = true;
        sendWelcomeEmail(user);
      }
      await prisma.oAuthAccount.create({
        data: { provider: p.enum, providerAccountId: profile.providerAccountId, userId: user.id },
      });
      if (!user.avatarUrl && profile.avatarUrl) {
        user = await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: profile.avatarUrl } });
      }
    }

    setRefreshCookie(res, await issueRefreshToken(user.id));
    // A brand-new account gets the one-time welcome screen.
    res.redirect(`${config.APP_URL}/auth/callback${created ? '?new=1' : ''}`);
  } catch (err) {
    console.error('[oauth]', err);
    fail(res, 'Could not sign in with this provider');
  }
});
