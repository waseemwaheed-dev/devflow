import { z } from 'zod';

/** MongoDB ObjectId: 24 hex characters. */
const OBJECT_ID = /^[a-f\d]{24}$/i;

export const isObjectId = (value: unknown): value is string => typeof value === 'string' && OBJECT_ID.test(value);

/**
 * Zod check for an id sent in a request body or as an action's parameter. A malformed id is a bad
 * request (400), not "not found": without this, Prisma's P2023 error would surface as a 404.
 * Ids in the URL path are left to the error handler, where 404 is the right answer.
 */
export const objectId = (what = 'id') => z.string().regex(OBJECT_ID, `Invalid ${what}`);
