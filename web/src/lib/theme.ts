export type Theme = 'system' | 'light' | 'dark';
const dark = matchMedia('(prefers-color-scheme: dark)');
export const getTheme = (): Theme => { try { return (localStorage.getItem('partwall-theme') as Theme | null) ?? 'system'; } catch { return 'system'; } };
export function applyTheme(t: Theme = getTheme()) {
  const shown = t === 'system' ? (dark.matches ? 'dark' : 'light') : t;
  document.documentElement.dataset.theme = shown;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', shown === 'dark' ? '#12222A' : '#DCE4E8');
}
export function setTheme(t: Theme) { try { localStorage.setItem('partwall-theme', t); } catch { /* private window: lasts until reload */ } applyTheme(t); }
dark.addEventListener('change', () => applyTheme());
