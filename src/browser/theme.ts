/**
 * Light, Dark or System. The choice is kept in `localStorage` when it works; the page sets
 * `data-theme` on <html> and, for AI Assist View, the `e-dark-mode` class, which the component watches on its ancestors.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'sb-theme';
const query = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

let choice: ThemeChoice = (() => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    /* storage blocked: the default applies */
  }
  return 'system';
})();

export const themeChoice = (): ThemeChoice => choice;
export const resolvedTheme = (): 'light' | 'dark' =>
  choice === 'system' ? (query.matches ? 'dark' : 'light') : choice;

function apply(): void {
  const dark = resolvedTheme() === 'dark';
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.classList.toggle('e-dark-mode', dark);
  listeners.forEach((l) => l());
}

export function setTheme(next: ThemeChoice): void {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked: applies for this visit only */
  }
  apply();
}
export const onThemeChange = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Call once at startup, before the first paint. System follows the operating system while it is chosen. */
export function initTheme(): void {
  apply();
  query.addEventListener('change', () => {
    if (choice === 'system') apply();
  });
}
