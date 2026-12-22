import { IconChevronLeft, IconChevronRight, IconMinus, IconPlus } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { at, go } from '../lib/route';

export function Link({ to, onClick, ...p }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return <a {...p} href={at(to)} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }} />;
}

export function Stepper({ value, onChange, min = 1, max = 1_000_000, label }: { value: number; onChange(n: number): void; min?: number; max?: number; label: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const set = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n) || min)));
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label="One less" disabled={value <= min} onClick={() => set(value - 1)}><IconMinus aria-hidden /></button>
      <input inputMode="numeric" aria-label={label} value={text} style={{ width: `${Math.max(2, text.length) + 1.5}ch` }}
        onFocus={(e) => e.target.select()}
        onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 9); setText(t); if (t) set(Number(t)); }}
        onBlur={() => setText(String(value))} />
      <button type="button" aria-label="One more" disabled={value >= max} onClick={() => set(value + 1)}><IconPlus aria-hidden /></button>
    </span>
  );
}

export function Field({ label, help, children, wide }: { label: string; help?: ReactNode; children(id: string): ReactNode; wide?: boolean }) {
  const id = useId();
  return <div className={`field ${wide ? 'wide' : ''}`}><label htmlFor={id}>{label}</label>{children(id)}{help && <p className="help">{help}</p>}</div>;
}
export function Text({ label, value, onChange, help, wide, ...p }: { label: string; value: string; onChange(v: string): void; help?: ReactNode; wide?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return <Field label={label} help={help} wide={wide}>{(id) => <input id={id} autoComplete="off" {...p} value={value} onChange={(e) => onChange(e.target.value)} />}</Field>;
}
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange(v: boolean): void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="toggle" disabled={disabled} onClick={() => onChange(!on)}><span /></button>;
}
/** One of a few choices, all visible. */
export function Choice<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void; disabled?: boolean }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Pager({ page, pages, onPage, what = 'page' }: { page: number; pages: number; onPage(n: number): void; what?: string }) {
  if (pages < 2) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" className="icon-btn" aria-label={`Previous ${what}`} disabled={page === 0} onClick={() => onPage(page - 1)}><IconChevronLeft aria-hidden /></button>
      <span aria-live="polite">Page {page + 1} of {pages}</span>
      <button type="button" className="icon-btn" aria-label={`Next ${what}`} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}><IconChevronRight aria-hidden /></button>
    </nav>
  );
}
/** Swipe left and right to change page. */
export function useSwipe(page: number, pages: number, onPage: (n: number) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]!; from.current = { x: t.clientX, y: t.clientY }; },
    onTouchEnd: (e: React.TouchEvent) => {
      const a = from.current, b = e.changedTouches[0]!;
      from.current = null;
      if (!a) return;
      const dx = b.clientX - a.x;
      if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(b.clientY - a.y)) return;
      const next = page + (dx < 0 ? 1 : -1);
      if (next >= 0 && next < pages) onPage(next);
    },
  };
}
export function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{actions && <div className="row">{actions}</div>}</div>;
}
export function Busy({ on, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean }) {
  return <button type="button" {...p} disabled={on || p.disabled} aria-busy={on}>{children}</button>;
}
/** True once per width: phone layout below 700 px. */
export function useNarrow(q = '(max-width: 699px)') {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const x = matchMedia(q); const f = () => set(x.matches); f(); x.addEventListener('change', f); return () => x.removeEventListener('change', f); }, [q]);
  return m;
}
