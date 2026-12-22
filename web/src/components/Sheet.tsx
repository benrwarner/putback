import { IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Toasts } from './Toasts';

const stack: symbol[] = [];
const FOCUS = 'a[href],button:not(:disabled),input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

/** A panel over the wall. Focus stays inside, Escape closes the top one, and focus returns to what opened it. */
export function Sheet({ title, onClose, children, footer, side = false, className = '' }: { title: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; side?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const label = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const me = Symbol();
    const from = document.activeElement as HTMLElement | null;
    const root = document.getElementById('root')!;
    stack.push(me);
    root.inert = true;
    if (!box.current!.contains(document.activeElement)) box.current!.focus();
    const key = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me) return;
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key !== 'Tab') return;
      const all = [...box.current!.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x.offsetParent !== null);
      const first = all[0], end = all.at(-1), at = document.activeElement;
      if (!first || !end) return;
      if (e.shiftKey && (at === first || at === box.current)) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && (at === end || !box.current!.contains(at))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) root.inert = false;
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className={`scrim ${side ? 'scrim-side' : ''}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className={`sheet ${side ? 'sheet-side' : 'sheet-mid'} ${className}`} role="dialog" aria-modal="true" aria-labelledby={label} tabIndex={-1}>
        <header className="sheet-head">
          <h2 id={label}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><IconX /></button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
        <Toasts />
      </div>
    </div>, document.body);
}
