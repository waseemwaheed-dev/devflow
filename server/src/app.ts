import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { errorHandler } from './lib/errors.js';
import { requireAuth } from './middleware/auth.js';
import { authRouter, serveAvatar } from './routes/auth.js';
import { oauthRouter } from './routes/oauth.js';
import { invitationsRouter, orgsRouter } from './routes/orgs.js';
import { notificationsRouter } from './routes/notifications.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: config.APP_URL, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth/oauth', oauthRouter);
  app.use('/api/auth', authRouter);
  app.get('/api/avatars/:avatarId', serveAvatar);
  app.use('/api/orgs', requireAuth, orgsRouter);
  app.use('/api/invitations', invitationsRouter); // per-route auth: the preview is public
  app.use('/api/notifications', requireAuth, notificationsRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // In production the API also serves the built SPA.
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
