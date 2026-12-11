# DevFlow

Real-time project management app for teams: Kanban boards, tasks, comments, files, notifications, activity and analytics, with Admin/Member roles and per-project access.

![Dashboard](docs/screenshots/dashboard.jpg)

**Stack:** React + Vite + TanStack Query + Tailwind · Express 5 + Socket.IO · Prisma + MongoDB · JWT auth

## Features

- **Boards and tasks**: drag-and-drop Kanban with custom columns and WIP limits; tasks with assignee, priority, due date, comments and file attachments.
- **Real-time**: board changes, comments, activity and notifications update live for everyone who can see them.
- **Roles and project access**: Admins manage everything. Members only see the projects they're given (all projects, or a chosen list), enforced on the server.
- **Dashboards**: an organization overview for Admins and a personal "My work" view for Members, plus analytics over 7, 30 or 90 days.
- **Activity log**: a searchable, filterable history. Members only see their own projects' events since they joined.
- **Team management**: invite by link with chosen projects; remove someone with a private note; a **Removed** tab with one-click re-invite.
- **Files in the database**: profile photos and task attachments are stored in MongoDB (no uploads folder), so a backup of the database is a backup of everything.
- **Accounts**: email/password or Google/GitHub sign-in, password reset by email, a welcome screen and welcome email for new accounts, profile photos, and light and dark themes.

| Kanban board | Members |
| --- | --- |
| ![Board](docs/screenshots/board.jpg) | ![Members](docs/screenshots/members.jpg) |
| **Activity (dark theme)** | **Welcome screen after sign-up** |
| ![Activity](docs/screenshots/activity-dark.jpg) | ![Welcome](docs/screenshots/welcome.jpg) |

## Roles

| | Admin | Member |
| --- | :-: | :-: |
| Work on tasks, comment, upload files in their projects | ✓ | ✓ |
| See analytics and activity | ✓ (everything) | ✓ (their projects) |
| Create, edit and delete projects, columns and workspaces | ✓ | |
| Invite, remove and manage members and their project access | ✓ | |
| Organization settings | ✓ | |

Every organization keeps at least one Admin.

## Getting started

**Needs:** Node.js 20+ and MongoDB running as a replica set (Docker below sets one up, and MongoDB Atlas works too).

```bash
npm install
# create server/.env (see below)
npm run db:up       # MongoDB in Docker
npm run db:push     # collections and indexes
npm run db:seed     # optional demo data
npm run dev         # API on :4000, app on http://localhost:5173
```

**Demo login:** `alex@devflow.dev` / `password123` (Admin). `sam@`, `jordan@` and `priya@devflow.dev` are Members with the same password.

### `server/.env`

| Setting | What it's for |
| --- | --- |
| `DATABASE_URL` | MongoDB connection string with a database name, for Docker: `mongodb://localhost:27018/devflow?replicaSet=rs0&directConnection=true` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Long random strings: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `APP_URL` | Public address of the app (default `http://localhost:5173`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | *Optional.* Sends password-reset and welcome emails. For Gmail: `smtp.gmail.com`, port `465`, and a Google **App Password**. Without them, emails are printed in the server console and saved to `server/dev-mail/`. |
| `GOOGLE_CLIENT_ID`/`_SECRET`, `GITHUB_CLIENT_ID`/`_SECRET` | *Optional.* Social sign-in. Callback: `{APP_URL}/api/auth/oauth/{google\|github}/callback` |

### Upgrading an older database

Run once from `server/` (each prints what it would change; add `--apply` to change it):

```bash
npx tsx prisma/migrate-roles.ts      # old Owner/Admin/Viewer roles to Admin/Member
npx tsx prisma/migrate-access.ts     # gives existing members access to all projects
npx tsx prisma/backfill-removed.ts   # fills the Removed tab from past activity
npx tsx prisma/migrate-files.ts      # moves photos and attachments from server/uploads into MongoDB
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API and web app with live reload |
| `npm run build` then `npm start` | Production build, served from one origin |
| `npm run typecheck` | Type-check server and client |
| `npm test` | Server unit tests (Vitest) |

For production, set `NODE_ENV=production`, use strong secrets, set `APP_URL` to your domain and serve over HTTPS.
