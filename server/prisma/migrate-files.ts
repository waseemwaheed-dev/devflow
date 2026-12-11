/**
 * One-time move of uploaded files from disk (<UPLOAD_DIR>, default server/uploads) into the database.
 *
 *   npx tsx prisma/migrate-files.ts           # show what would change
 *   npx tsx prisma/migrate-files.ts --apply   # change it
 *
 * - Profile photos (uploads/avatars) become Avatar rows; users get a /api/avatars/<id> link.
 * - Task attachments (uploads/<key>) become FileChunk rows under their existing storageKey.
 * - Avatar rows without a `url` get one.
 * Files are left on disk; delete the uploads folder once everything shows correctly.
 * Running it twice is safe (the second run finds nothing to move).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const uploads = path.resolve(process.env.UPLOAD_DIR ?? 'uploads');
const appUrl = (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const CHUNK_SIZE = 4 * 1024 * 1024;
const PHOTO_PATH = /\/api\/avatars\/([\w-]+\.(png|jpe?g|webp|gif))$/i;
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

async function photos() {
  const users = await prisma.user.findMany({ where: { avatarUrl: { contains: '/api/avatars/' } }, select: { id: true, email: true, avatarUrl: true } });
  let n = 0;
  for (const u of users) {
    const m = PHOTO_PATH.exec(u.avatarUrl ?? '');
    if (!m) continue; // already in the database
    const file = path.join(uploads, 'avatars', m[1]);
    if (!fs.existsSync(file)) {
      console.log(`photo  ${u.email}: ${m[1]} is missing, photo cleared`);
      if (apply) await prisma.user.update({ where: { id: u.id }, data: { avatarUrl: null } });
      continue;
    }
    const data = fs.readFileSync(file);
    console.log(`photo  ${u.email}: ${m[1]} (${Math.round(data.length / 1024)} KB)`);
    if (apply) {
      const a = await prisma.avatar.create({ data: { userId: u.id, mimeType: MIME[m[2].toLowerCase()], size: data.length, data: new Uint8Array(data) }, select: { id: true } });
      await prisma.avatar.update({ where: { id: a.id }, data: { url: `${appUrl}/api/avatars/${a.id}` } });
      await prisma.user.update({ where: { id: u.id }, data: { avatarUrl: `/api/avatars/${a.id}` } });
    }
    n++;
  }
  const noUrl = await prisma.avatar.findMany({ where: { OR: [{ url: null }, { url: { isSet: false } }] }, select: { id: true } });
  for (const a of noUrl) {
    console.log(`photo  add link ${appUrl}/api/avatars/${a.id}`);
    if (apply) await prisma.avatar.update({ where: { id: a.id }, data: { url: `${appUrl}/api/avatars/${a.id}` } });
  }
  return n + noUrl.length;
}

async function attachments() {
  const rows = await prisma.attachment.findMany({ select: { fileName: true, storageKey: true } });
  let n = 0;
  for (const a of rows) {
    if (await prisma.fileChunk.count({ where: { key: a.storageKey } })) continue; // already moved
    const file = path.join(uploads, path.basename(a.storageKey));
    if (!fs.existsSync(file)) {
      console.log(`file   ${a.fileName}: missing on disk, skipped (download will say "File not found")`);
      continue;
    }
    const data = fs.readFileSync(file);
    console.log(`file   ${a.fileName} (${Math.round(data.length / 1024)} KB)`);
    if (apply) {
      const chunks = [];
      for (let i = 0, index = 0; i < data.length || index === 0; i += CHUNK_SIZE, index++) {
        chunks.push({ key: a.storageKey, index, data: new Uint8Array(data.subarray(i, i + CHUNK_SIZE)) });
      }
      await prisma.fileChunk.createMany({ data: chunks });
    }
    n++;
  }
  return n;
}

async function main() {
  const n = (await photos()) + (await attachments());
  console.log(`${apply ? 'Done' : 'Would change'}: ${n} item(s).${apply || !n ? '' : ' Run again with --apply.'}`);
}

main().finally(() => prisma.$disconnect());
