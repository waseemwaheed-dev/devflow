// One-time "your account was just created" flag for the welcome screen.
// Kept in sessionStorage (this tab only) and cleared as soon as the welcome screen reads it, so a
// refresh, Back, a later sign-in or a pasted /welcome link never shows the screen again.
const KEY = 'devflow:welcome';

export interface WelcomeFlag {
  /** Where the person was heading when they signed up (e.g. an invite link), same-origin path. */
  next: string;
}

export function markJustRegistered(next = '/') {
  sessionStorage.setItem(KEY, JSON.stringify({ next } satisfies WelcomeFlag));
}

export const hasWelcomeFlag = () => sessionStorage.getItem(KEY) !== null;

export function clearWelcomeFlag() {
  sessionStorage.removeItem(KEY);
}

/** Reads the flag without clearing it (the screen clears it after it has shown). */
export function readWelcomeFlag(): WelcomeFlag | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const next = (JSON.parse(raw) as Partial<WelcomeFlag>).next;
    return { next: typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/' };
  } catch {
    return null;
  }
}
