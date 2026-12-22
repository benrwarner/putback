export type Theme = 'system' | 'light' | 'dark';
const dark = matchMedia('(prefers-color-scheme: dark)');
export const getTheme = (): Theme => { try { return (localStorage.getItem('putback-theme') as Theme | null) ?? 'system'; } catch { return 'system'; } };
export type TextSize = 'normal' | 'large';
export const getTextSize = (): TextSize => { try { return localStorage.getItem('putback-text') === 'large' ? 'large' : 'normal'; } catch { return 'normal'; } };
export function setTextSize(s: TextSize) { try { localStorage.setItem('putback-text', s); } catch { /* private window: lasts until reload */ } document.documentElement.dataset.text = s; }
export function applyTheme(t: Theme = getTheme()) {
  const shown = t === 'system' ? (dark.matches ? 'dark' : 'light') : t;
  document.documentElement.dataset.theme = shown;
  if (!document.documentElement.dataset.text) document.documentElement.dataset.text = getTextSize();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', shown === 'dark' ? '#12222A' : '#DCE4E8');
}
export function setTheme(t: Theme) { try { localStorage.setItem('putback-theme', t); } catch { /* private window: lasts until reload */ } applyTheme(t); }
dark.addEventListener('change', () => applyTheme());
