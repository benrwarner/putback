/* How this screen looks. Kept in the browser, so the wall on the workshop tablet and your phone can differ. */
export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge';
export type Colours = 'putback' | 'warm' | 'forest' | 'contrast';
export type Accent = 'yellow' | 'blue' | 'green' | 'purple' | 'pink' | `#${string}`;
export type Drawers = 'small' | 'normal' | 'big';
export type Corners = 'square' | 'round';
export interface Look { theme: Theme; text: TextSize; colours: Colours; accent: Accent; drawers: Drawers; corners: Corners; still: boolean }

export const DEFAULT_LOOK: Look = { theme: 'system', text: 'normal', colours: 'putback', accent: 'yellow', drawers: 'normal', corners: 'square', still: false };
/** Yellow is the label tape of the default look, so it has no colour of its own here. */
export const ACCENTS: Record<Exclude<Accent, 'yellow' | `#${string}`>, string> = { blue: '#1d6fa5', green: '#1b7a4b', purple: '#6b4bb5', pink: '#b4306e' };

const CHOICES = { theme: ['system', 'light', 'dark'], text: ['small', 'normal', 'large', 'xlarge'], colours: ['putback', 'warm', 'forest', 'contrast'], drawers: ['small', 'normal', 'big'], corners: ['square', 'round'] } as const;
const one = <K extends keyof typeof CHOICES>(k: K, v: unknown) => ((CHOICES[k] as readonly unknown[]).includes(v) ? v : DEFAULT_LOOK[k]) as Look[K];
const isAccent = (v: unknown): v is Accent => v === 'yellow' || (typeof v === 'string' && (Object.hasOwn(ACCENTS, v) || /^#[0-9a-f]{6}$/i.test(v)));

/** Theme and text size keep the keys they always had. */
function stored(): Look {
  try {
    const rest = JSON.parse(localStorage.getItem('putback-look') ?? '{}') as Partial<Look>;
    return {
      theme: one('theme', localStorage.getItem('putback-theme')), text: one('text', localStorage.getItem('putback-text')),
      colours: one('colours', rest.colours), accent: isAccent(rest.accent) ? rest.accent : DEFAULT_LOOK.accent,
      drawers: one('drawers', rest.drawers), corners: one('corners', rest.corners), still: rest.still === true,
    };
  } catch { return DEFAULT_LOOK; }
}
let look = stored(); // in a private window the choices last until reload
export const getLook = (): Look => look;

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Black or white, whichever reads better on a colour someone picked. One of them always reaches AA. */
export const textOn = (hex: string) => (luminance(hex) > 0.179 ? '#000000' : '#ffffff');

const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)'); // absent under the unit tests
export function applyLook() {
  const root = document.documentElement, { theme, text, colours, accent, drawers, corners, still } = look;
  root.dataset.theme = theme === 'system' ? (dark?.matches ? 'dark' : 'light') : theme;
  Object.assign(root.dataset, { text, colours, drawers, corners, still: still ? 'on' : 'off' });
  const own = accent === 'yellow' ? null : accent.startsWith('#') ? accent : ACCENTS[accent as keyof typeof ACCENTS];
  if (own) { root.style.setProperty('--accent', own); root.style.setProperty('--on-accent', textOn(own)); }
  else { root.style.removeProperty('--accent'); root.style.removeProperty('--on-accent'); }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--cabinet').trim() || '#DCE4E8');
}

export function setLook(change: Partial<Look>) {
  look = { ...look, ...change };
  try {
    const { theme, text, ...rest } = look;
    localStorage.setItem('putback-theme', theme);
    localStorage.setItem('putback-text', text);
    localStorage.setItem('putback-look', JSON.stringify(rest));
  } catch { /* private window: lasts until reload */ }
  applyLook();
}
dark?.addEventListener('change', applyLook);
