import { IconArrowsMaximize, IconArrowsMinimize } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useData, useLoad } from '../lib/data';
import { api } from '../lib/api';
import { textScale, useBox } from '../lib/fit';
import { ago, movementText, place } from '../lib/labels';
import { openPart } from '../lib/route';
import { canFill, fillScreen, leaveStation, useFullscreen } from '../lib/station';
import '../styles/station.css';

/** The clock and the way out, where a website has its account button. */
export function StationCorner() {
  const full = useFullscreen();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 5000); return () => clearInterval(t); }, []);
  return (
    <div className="station-corner">
      {!full && canFill() && <button type="button" className="btn station-fill" aria-label="Fill the screen" onClick={fillScreen}><IconArrowsMaximize aria-hidden /><span>Fill the screen</span></button>}
      <button type="button" className="icon-btn station-exit" aria-label="Leave station mode" title="Leave station mode" onClick={leaveStation}><IconArrowsMinimize aria-hidden /></button>
      <time className="station-clock" dateTime={now.toISOString()}>
        <b>{now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</b>
        <span>{now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
      </time>
    </div>
  );
}

/** What someone else just did, large enough to read from across the room. */
export function StationNews() {
  const { tag, parts } = useData();
  const part = tag && !tag.text.startsWith('You ') ? parts.find((p) => p.id === tag.partId) : null;
  return (
    <div className="station-news" role="status">
      {part && <button type="button" onClick={() => openPart(part.id)}>
        <span data-clamp>{tag!.text}</span><strong data-clamp>{part.name}</strong><span data-clamp>{place(part)}</span>
      </button>}
    </div>
  );
}

/** The latest changes, as many as fit. */
export function StationLately() {
  const moves = useLoad(() => api.movements(30), 'station-movements');
  const [ref, box] = useBox<HTMLUListElement>();
  const n = box ? Math.max(0, Math.floor((box.h + 8) / (68 * textScale() + 8))) : 0;
  return (
    <aside className="low-list station-lately" aria-label="Lately">
      <h2>Lately</h2>
      <ul ref={ref}>
        {moves.data?.slice(0, n).map((m) => (
          <li key={m.id}><button type="button" onClick={() => openPart(m.partId)}>
            <span className="low-name"><strong data-clamp title={movementText(m, true)}>{movementText(m, true)}</strong><small data-clamp>{m.actor}, {ago(m.at)}</small></span>
          </button></li>
        ))}
        {moves.data && !moves.data.length && <li className="more">Changes show up here.</li>}
      </ul>
    </aside>
  );
}
