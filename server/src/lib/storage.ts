import { prisma } from './prisma.js';

/**
 * Task attachment contents live in the database (FileChunk), keyed by Attachment.storageKey.
 * A MongoDB document is capped at 16 MB, so each file is split into chunks of this size.
 */
const CHUNK_SIZE = 4 * 1024 * 1024;

/** Stores a file's bytes under `storageKey`. */
export async function saveStoredFile(storageKey: string, data: Buffer) {
  const chunks = [];
  for (let i = 0, index = 0; i < data.length || index === 0; i += CHUNK_SIZE, index++) {
    chunks.push({ key: storageKey, index, data: new Uint8Array(data.subarray(i, i + CHUNK_SIZE)) });
  }
  await prisma.fileChunk.createMany({ data: chunks });
}

/** A stored file's bytes, or null if nothing is stored under `storageKey`. */
export async function readStoredFile(storageKey: string): Promise<Buffer | null> {
  const chunks = await prisma.fileChunk.findMany({ where: { key: storageKey }, orderBy: { index: 'asc' }, select: { data: true } });
  return chunks.length ? Buffer.concat(chunks.map((c) => Buffer.from(c.data))) : null;
}

/**
 * Deletes stored files. Call it after the attachment rows are gone. A failure is logged, not
 * thrown: the request that deleted the data has already succeeded.
 */
export async function removeStoredFiles(storageKeys: string[]) {
  if (!storageKeys.length) return;
  try {
    await prisma.fileChunk.deleteMany({ where: { key: { in: storageKeys } } });
  } catch (err) {
    console.error('Could not delete stored files:', err);
  }
}
