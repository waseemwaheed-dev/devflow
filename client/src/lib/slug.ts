/**
 * Organization address from its name. Keep this identical to slugify() in server/src/routes/orgs.ts:
 * the onboarding preview must show the address the server will actually create.
 * NFKD splits accented letters ("é" → "e" + accent mark); the marks are then removed, so the letter stays.
 */
export function orgSlug(name: string) {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '') // drop the accent marks NFKD split off: "é" → "e", not "e-"
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org'
  );
}
