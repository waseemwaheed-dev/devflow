/**
 * One-time backfill for the Members page "Removed" tab (Phase 4).
 *
 *   npx tsx prisma/backfill-removed.ts           # show what would be created
 *   npx tsx prisma/backfill-removed.ts --apply   # create it
 *
 * Turns past `member.removed` / `member.left` activity entries into RemovedMember history rows.
 * Notes are empty (they were never recorded). The email is filled in only if the account still
 * exists; the role is unknown and recorded as Member. Rows that already exist (same org, person and
 * time) are skipped, so running it twice is safe.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

async function main() {
  const entries = await prisma.activityLog.findMany({
    where: { action: { in: ['member.removed', 'member.left'] } },
    orderBy: { createdAt: 'asc' },
    include: { org: { select: { name: true } }, actor: { select: { name: true } } },
  });
  let created = 0;
  for (const e of entries) {
    const userId = e.entityId;
    const exists = await prisma.removedMember.findFirst({ where: { orgId: e.orgId, userId, removedAt: e.createdAt } });
    if (exists) continue;
    const meta = (e.metadata ?? {}) as { name?: string };
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    const joined = await prisma.activityLog.findFirst({
      where: { orgId: e.orgId, action: 'member.joined', actorId: userId, createdAt: { lt: e.createdAt } },
      orderBy: { createdAt: 'desc' },
    });
    // Back in the org since then? Then this removal is followed by a rejoin.
    const now = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId: e.orgId } } });
    const rejoinedAt = now && now.createdAt > e.createdAt ? now.createdAt : null;
    const left = e.action === 'member.left';
    const name = meta.name ?? user?.name ?? 'Former member';
    console.log(`[${e.org.name}] ${name} <${user?.email ?? 'account deleted'}> ${left ? 'left' : `removed by ${e.actor?.name ?? 'someone'}`} on ${e.createdAt.toISOString().slice(0, 10)}${rejoinedAt ? ' (rejoined)' : ''}`);
    created++;
    if (!apply) continue;
    await prisma.removedMember.create({
      data: {
        orgId: e.orgId,
        userId,
        name,
        email: user?.email.toLowerCase() ?? '',
        role: 'MEMBER',
        allProjects: true,
        projectIds: [],
        joinedAt: joined?.createdAt ?? null,
        removedAt: e.createdAt,
        removedById: e.actorId,
        removedByName: left ? name : (e.actor?.name ?? null),
        note: null,
        kind: left ? 'LEFT' : 'REMOVED',
        rejoinedAt,
      },
    });
  }
  console.log(created ? `${apply ? 'Created' : 'Would create'} ${created} history row(s).${apply ? '' : ' Run again with --apply to create them.'}` : 'Nothing to create.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
