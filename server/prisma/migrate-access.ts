/**
 * One-time backfill for project access (Phase 2).
 *
 *   npx tsx prisma/migrate-access.ts           # show what would change
 *   npx tsx prisma/migrate-access.ts --apply   # change it
 *
 * Every existing membership and invitation without the new fields gets `allProjects: true` and
 * `projectIds: []`, so nobody loses access on upgrade. Records that already have the fields are
 * left alone, so running it twice is safe.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

async function backfill(collection: string) {
  const missing = [{ allProjects: { $exists: false } }, { projectIds: { $exists: false } }];
  const res = (await prisma.$runCommandRaw({ count: collection, query: { $or: missing } })) as { n: number };
  if (res.n && apply) {
    await prisma.$runCommandRaw({
      update: collection,
      updates: [
        { q: { allProjects: { $exists: false } }, u: { $set: { allProjects: true } }, multi: true },
        { q: { projectIds: { $exists: false } }, u: { $set: { projectIds: [] } }, multi: true },
      ],
    });
  }
  console.log(`${collection}: ${res.n} record(s) ${apply ? 'given' : 'need'} access to all projects`);
  return res.n;
}

async function main() {
  const total = (await backfill('Membership')) + (await backfill('Invitation'));
  console.log(total ? (apply ? 'Done.' : 'Run again with --apply to change them.') : 'Nothing to change.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
