import { IconAlertTriangle, IconCheck, IconX } from '@tabler/icons-react';
import { useData } from '../lib/data';

/** Drawn inside the open sheet when there is one, because everything behind a sheet is inert. */
export function Toasts() {
  const { toasts, dismiss } = useData();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone === 'error' ? 'toast-error' : ''}`}>
          {t.tone === 'error' ? <IconAlertTriangle aria-hidden /> : <IconCheck aria-hidden />}
          <span>{t.text}</span>
          {t.undo && <button type="button" onClick={() => { t.undo!(); dismiss(t.id); }}>Undo</button>}
          <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><IconX aria-hidden /></button>
        </div>
      ))}
    </div>
  );
}
