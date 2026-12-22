import { useInView } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

const SAY = [
  ['take', 'I’m grabbing two ESP32s for the weather station.'],
  ['back', 'I put the big servos back.'],
  ['where', 'Where are my M3 screws?'],
  ['finish', 'The weather station is finished. Put everything back.'],
] as const;

/** The real app in a frame. It loads only when someone is about to reach it. */
export function Demo() {
  const ref = useRef<HTMLElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const near = useInView(ref, { once: true, margin: '900px 0px' });
  const [ready, setReady] = useState(false), [said, setSaid] = useState(''), [answer, setAnswer] = useState('');
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.ready) setReady(true);
      if (typeof e.data?.text === 'string') setAnswer(e.data.text);
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, []);
  const say = (id: string) => { setSaid(id); setAnswer(''); frame.current?.contentWindow?.postMessage({ say: id }, location.origin); };
  const reset = () => { setReady(false); setSaid(''); setAnswer(''); frame.current!.contentWindow!.location.replace('/demo/'); };
  return (
    <section ref={ref} className="demo" id="demo">
      <div className="demo-head">
        <h2>This is the actual app.</h2>
        <p>Running in your browser with sample parts. Big enough to read from across the room, on a wall tablet or a TV. Break something, nothing is saved.</p>
      </div>
      <div className="says js-only" role="group" aria-label="Tell the agent">
        <p>Tell the agent:</p>
        {SAY.map(([id, text]) => <button key={id} type="button" disabled={!ready} aria-pressed={said === id} onClick={() => say(id)}>{text}</button>)}
      </div>
      <p className="said" aria-live="polite">{answer || (said ? 'Working on it.' : 'These four are scripted, but they move parts by the same rules a real agent does.')}</p>
      <div className="frame">{near && <iframe ref={frame} src="/demo/" title="putback demo with sample parts" />}</div>
      <div className="demo-foot"><a href="/demo/" target="_blank" rel="noreferrer">Open the demo full screen</a><button type="button" className="js-only" onClick={reset} disabled={!ready}>Start again</button></div>
    </section>
  );
}
