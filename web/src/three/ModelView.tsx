import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PartIcon } from '../icons/index.js';
import type { ModelViewProps } from './index.js';
import type { Viewer } from './viewer.js';

type State = 'loading' | 'exact' | 'typical' | 'unreadable' | 'no-3d';

const NOTES: Record<State, string> = {
  loading: 'Loading 3D model',
  exact: '',
  typical: 'Typical shape, not the exact part',
  unreadable: 'The 3D file could not be opened. This is a typical shape.',
  'no-3d': 'This browser cannot show 3D.',
};

const outer: CSSProperties = { position: 'relative', width: '100%', height: '100%', minHeight: 0, overflow: 'hidden' };
const stage: CSSProperties = { width: '100%', height: '100%', touchAction: 'none', cursor: 'grab', userSelect: 'none' };
const note: CSSProperties = { position: 'absolute', insetInline: 8, bottom: 4, textAlign: 'center', fontSize: '0.8125rem', pointerEvents: 'none' };
const button: CSSProperties = { position: 'absolute', top: 0, right: 0, minHeight: 44, padding: '0 12px', border: 0, background: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' };

export default function ModelView({ src, format, package: pkg = '', category, name = '', autoRotate = false }: ModelViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const viewer = useRef<Promise<Viewer | null>>(null);
  const [state, setState] = useState<State>('loading');
  const [moved, setMoved] = useState(false);
  const rotate = useRef(autoRotate);
  rotate.current = autoRotate;

  useEffect(() => {
    const host = boxRef.current!;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true });
    let gone = false;
    let made: Viewer | null = null;
    host.prepend(canvas);
    viewer.current = context
      ? import('./viewer.js').then(({ Viewer }) => (gone ? null : (made = new Viewer(host, canvas, context, setMoved))))
      : Promise.resolve(null);
    viewer.current.then((v) => { if (!v && !gone) setState('no-3d'); }, () => { if (!gone) setState('no-3d'); });
    return () => {
      gone = true;
      if (made) made.dispose();
      else context?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    const stop = new AbortController();
    setState('loading');
    void (async () => {
      const v = await viewer.current?.catch(() => null);
      if (!v || stop.signal.aborted) return;
      let next: State = 'typical';
      if (src && format) {
        try {
          const { loadModel } = await import('./load.js');
          const object = await loadModel(src, format, stop.signal);
          if (stop.signal.aborted) return;
          v.show(object, rotate.current);
          return setState('exact');
        } catch {
          next = 'unreadable';
        }
      }
      const { typicalShape } = await import('./typical.js');
      if (stop.signal.aborted) return;
      v.show(typicalShape(category, pkg, name), rotate.current);
      setState(next);
    })().catch(() => { if (!stop.signal.aborted) setState('no-3d'); });
    return () => stop.abort();
  }, [src, format, pkg, category, name]);

  useEffect(() => {
    if (state !== 'loading' && state !== 'no-3d') void viewer.current?.then((v) => v?.setAutoRotate(autoRotate));
    // Only a change of the switch itself matters here; show() starts the first turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRotate]);

  const flat = state === 'no-3d';
  return (
    <div className="model-view" data-state={state} style={outer}>
      <div ref={boxRef} style={flat ? { ...stage, cursor: 'default', touchAction: 'auto' } : stage} role="img" tabIndex={flat ? -1 : 0}
        aria-label={flat ? NOTES[state] : `3D view${name ? ` of ${name}` : ''}. Arrow keys turn it, plus and minus zoom, 0 resets.`}>
        {flat && <div style={{ position: 'absolute', inset: '8% 8% 32px', display: 'grid', placeItems: 'center' }}><PartIcon category={category} name={name} package={pkg} size="100%" /></div>}
      </div>
      {moved && !flat && <button type="button" style={button} onClick={() => void viewer.current?.then((v) => v?.reset())}>Reset view</button>}
      {NOTES[state] && <div role="status" style={note}>{NOTES[state]}</div>}
    </div>
  );
}
