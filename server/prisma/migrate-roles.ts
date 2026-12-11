/**
 * One-time migration to the two-role model (Admin + Member).
 *
 *   npx tsx prisma/migrate-roles.ts           # show what would change
 *   npx tsx prisma/migrate-roles.ts --apply   # change it
 *
 * - Every org keeps at least one Admin (stored as OWNER): an org without an OWNER gets its
 *   earliest ADMIN promoted.
 * - All other ADMIN and VIEWER memberships become MEMBER. Nobody is removed.
 * - Invitations with ADMIN or VIEWER become MEMBER.
 *
 * Uses raw database commands, so it works with the old or the new Prisma client, and running it
 * twice is safe (the second run finds nothing to change).
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const LEGACY = ['ADMIN', 'VIEWER'];

type Row = Record<string, unknown>;
const oid = (v: unknown) => (v as { $oid: string }).$oid;

async function find(collection: string, filter: object, projection?: object): Promise<Row[]> {
  const res = (await prisma.$runCommandRaw({ find: collection, filter, projection, batchSize: 10_000 })) as { cursor: { firstBatch: Row[] } };
  return res.cursor.firstBatch;
}

async function setRole(collection: string, ids: string[], role: string) {
  if (!ids.length || !apply) return;
  await prisma.$runCommandRaw({
    update: collection,
    updates: [{ q: { _id: { $in: ids.map((id) => ({ $oid: id })) } }, u: { $set: { role } }, multi: true }],
  });
}

async function main() {
  const [orgs, users] = await Promise.all([find('Organization', {}, { name: 1 }), find('User', {}, { name: 1, email: 1 })]);
  const orgName = new Map(orgs.map((o) => [oid(o._id), String(o.name)]));
  const userName = new Map(users.map((u) => [oid(u._id), `${u.name} <${u.email}>`]));

  const memberships = await find('Membership', {});
  const promote: string[] = [];
  const demote: string[] = [];
  for (const [orgId, name] of orgName) {
    const inOrg = memberships.filter((m) => oid(m.orgId) === orgId);
    const hasOwner = inOrg.some((m) => m.role === 'OWNER');
    const admins = inOrg.filter((m) => m.role === 'ADMIN').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    if (!hasOwner && admins.length) {
      promote.push(oid(admins[0]._id));
      console.log(`[${name}] no Admin left: ${userName.get(oid(admins[0].userId))} becomes Admin`);
    }
    for (const m of inOrg) {
      if (LEGACY.includes(String(m.role)) && !promote.includes(oid(m._id))) {
        demote.push(oid(m._id));
        console.log(`[${name}] ${userName.get(oid(m.userId)) ?? oid(m.userId)}: ${m.role} -> MEMBER`);
      }
    }
  }

  const invites = await find('Invitation', { role: { $in: LEGACY } }, { email: 1, role: 1, orgId: 1 });
  for (const i of invites) console.log(`[${orgName.get(oid(i.orgId))}] invitation ${i.email}: ${i.role} -> MEMBER`);

  await setRole('Membership', promote, 'OWNER');
  await setRole('Membership', demote, 'MEMBER');
  await setRole('Invitation', invites.map((i) => oid(i._id)), 'MEMBER');

  const total = promote.length + demote.length + invites.length;
  console.log(total ? `${apply ? 'Changed' : 'Would change'} ${total} record(s).${apply ? '' : ' Run again with --apply to change them.'}` : 'Nothing to change.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
