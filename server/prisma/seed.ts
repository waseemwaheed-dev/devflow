import { PrismaClient, type Priority, type Role } from '@prisma/client';
import bcrypt from 'bcryptjs';

/** Demo data: one org, three workspaces, two boards with ~60 tasks spread over the last 45 days. */
const prisma = new PrismaClient();
const DAY = 86_400_000;
const rand = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

async function main() {
  const existing = await prisma.organization.findUnique({ where: { slug: 'acme' } });
  if (existing) {
    console.log('Seed data already present (org "acme"). Skipping.');
    return;
  }

  const passwordHash = await bcrypt.hash('password123', 12);
  const people: { name: string; email: string; role: Role }[] = [
    { name: 'Alex Morgan', email: 'alex@devflow.dev', role: 'OWNER' },
    { name: 'Sam Rivera', email: 'sam@devflow.dev', role: 'MEMBER' },
    { name: 'Jordan Lee', email: 'jordan@devflow.dev', role: 'MEMBER' },
    { name: 'Priya Shah', email: 'priya@devflow.dev', role: 'MEMBER' },
    { name: 'Casey Kim', email: 'casey@devflow.dev', role: 'MEMBER' },
  ];
  const users = await Promise.all(people.map((p) => prisma.user.create({ data: { name: p.name, email: p.email, passwordHash } })));

  const org = await prisma.organization.create({
    data: {
      name: 'Acme Inc',
      slug: 'acme',
      memberships: { create: users.map((u, i) => ({ userId: u.id, role: people[i].role })) },
    },
  });
  const [product, platform] = await Promise.all([
    prisma.workspace.create({ data: { orgId: org.id, name: 'Product', description: 'Customer-facing work' } }),
    prisma.workspace.create({ data: { orgId: org.id, name: 'Platform', description: 'Infrastructure and tooling' } }),
    prisma.workspace.create({ data: { orgId: org.id, name: 'General', description: 'Default workspace' } }),
  ]);

  const assignable = users.slice(0, 4);
  const priorities: Priority[] = ['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'URGENT'];
  const boards = [
    {
      ws: product,
      name: 'Web App Redesign',
      key: 'WEB',
      color: '#6366f1',
      titles: ['Design new onboarding flow', 'Implement dark mode', 'Audit accessibility on forms', 'Migrate to new icon set', 'Responsive navigation drawer', 'Settings page redesign', 'Empty states for lists', 'Add keyboard shortcuts', 'Improve table performance', 'Profile avatar upload', 'Toast notification system', 'Fix date picker timezone bug', 'Billing page polish', 'Search results highlighting', 'Landing page hero animation', 'Error boundary and fallback UI', 'Form validation messages', 'Skeleton loaders', 'Pricing page A/B test', 'Usability test round 2'],
    },
    {
      ws: platform,
      name: 'API Platform',
      key: 'API',
      color: '#0ea5e9',
      titles: ['Rate limiting middleware', 'OpenAPI spec generation', 'Structured logging', 'Background job queue', 'Webhook retries with backoff', 'Reduce cold start time', 'Add tracing spans', 'Database connection pooling', 'Rotate signing keys', 'Cache invalidation strategy', 'Health check endpoints', 'Paginate list endpoints', 'Idempotency keys for payments', 'Deprecate v1 endpoints', 'Load test checkout flow', 'Secrets manager migration', 'Audit log export', 'Backup restore drill', 'CI pipeline caching', 'Feature flag service', 'Multi-region failover plan'],
    },
  ];

  for (const b of boards) {
    const project = await prisma.project.create({
      data: {
        orgId: org.id,
        workspaceId: b.ws.id,
        name: b.name,
        key: b.key,
        color: b.color,
        description: `Demo board for ${b.name}.`,
        createdById: users[0].id,
        archivedAt: null,
        columns: {
          create: ['Backlog', 'To Do', 'In Progress', 'In Review', 'Done'].map((name, i) => ({ name, position: (i + 1) * 1024, isDone: name === 'Done' })),
        },
      },
      include: { columns: { orderBy: { position: 'asc' } } },
    });

    const now = Date.now();
    let n = 0;
    for (const title of b.titles) {
      n++;
      const createdAt = new Date(now - Math.floor(Math.random() * 45) * DAY - Math.random() * DAY);
      const column = rand(project.columns);
      const completedAt = column.isDone ? new Date(Math.min(now, createdAt.getTime() + (1 + Math.random() * 10) * DAY)) : null;
      const dueDate = Math.random() < 0.75 ? new Date(now + (Math.random() * 24 - 6) * DAY) : null;
      const assignee = Math.random() < 0.85 ? rand(assignable) : null;
      const task = await prisma.task.create({
        data: {
          projectId: project.id,
          columnId: column.id,
          number: n,
          title,
          description: `Context and acceptance criteria for **${title.toLowerCase()}**.`,
          priority: rand(priorities),
          dueDate,
          position: n * 1024,
          assigneeId: assignee?.id ?? null,
          reporterId: rand(assignable).id,
          createdAt,
          completedAt,
        },
      });
      await prisma.activityLog.create({
        data: { orgId: org.id, projectId: project.id, taskId: task.id, actorId: task.reporterId, action: 'task.created', entityType: 'task', entityId: task.id, metadata: { title, key: `${b.key}-${n}` }, createdAt },
      });
      if (completedAt) {
        await prisma.activityLog.create({
          data: { orgId: org.id, projectId: project.id, taskId: task.id, actorId: assignee?.id ?? users[0].id, action: 'task.completed', entityType: 'task', entityId: task.id, metadata: { title, key: `${b.key}-${n}`, from: 'In Review', to: 'Done' }, createdAt: completedAt },
        });
      }
      if (Math.random() < 0.4) {
        await prisma.comment.create({
          data: { taskId: task.id, authorId: rand(users).id, body: rand(['Looks good, shipping after review.', 'Blocked on design sign-off.', 'Can we split this into two tasks?', 'Added notes in the attached doc.', 'I can pick this up tomorrow.']), createdAt: new Date(createdAt.getTime() + DAY) },
        });
      }
    }
    await prisma.project.update({ where: { id: project.id }, data: { taskCounter: n } });
  }

  console.log('Seeded demo org "Acme Inc". Sign in as alex@devflow.dev / password123 (also sam, jordan, priya, casey).');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
