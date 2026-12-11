import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark';
const KEY = 'devflow:theme';

/** Saved theme for this browser; light unless the user picked dark. */
export function getTheme(): ThemeChoice {
  return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
}

function apply(choice: ThemeChoice) {
  document.documentElement.classList.toggle('dark', choice === 'dark');
}

const listeners = new Set<(t: ThemeChoice) => void>();

export function setTheme(choice: ThemeChoice) {
  localStorage.setItem(KEY, choice);
  apply(choice);
  listeners.forEach((l) => l(choice));
}

/** Applies the saved theme and follows changes made in other tabs. Call once at startup. */
export function initTheme() {
  apply(getTheme());
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      apply(getTheme());
      listeners.forEach((l) => l(getTheme()));
    }
  });
}

export function useTheme(): [ThemeChoice, (t: ThemeChoice) => void] {
  const [theme, set] = useState<ThemeChoice>(getTheme);
  useEffect(() => {
    listeners.add(set);
    return () => {
      listeners.delete(set);
    };
  }, []);
  return [theme, setTheme];
}
