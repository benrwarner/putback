import { Drawer } from './Drawer';
import { ESP, WALL } from './parts';
import { Rise } from './Rise';

const SHELF = [ESP, ...['OLED display', 'BME280 sensor', 'Jumper wire', 'SG90 servo', '18650 cell'].map((n) => WALL.find((p) => p.name === n)!)];
const HELD = [['ESP32 dev board', 2], ['BME280 sensor', 2], ['18650 cell', 2], ['OLED display', 1]] as const;

export function Features() {
  return (
    <section className="features" id="features">
      <Rise><h2>What it does.</h2></Rise>
      <div className="three">
        <Rise className="card">
          <div className="shot shelf" aria-hidden="true">{SHELF.map((p) => <Drawer key={p.name} part={p} />)}</div>
          <h3>A wall you can read</h3>
          <p>Every drawer shows its count and how full it is, big enough to read from across the room.</p>
        </Rise>
        <Rise className="card" delay={0.08}>
          <div className="shot talk" aria-hidden="true">
            <p className="you voice"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>Where are my M3 screws?</p>
            <p>Shelf 3, bucket 4. You have 150.</p>
            <p className="you">I put the big servos back.</p>
            <p>Done. The count is updated.</p>
          </div>
          <h3>An agent you can talk to</h3>
          <p>19 MCP tools that take plain names. With a voice agent that supports MCP, say what you are grabbing and keep soldering.</p>
        </Rise>
        <Rise className="card" delay={0.16}>
          <div className="shot held" aria-hidden="true">
            <strong>Weather station<span>Active</span></strong>
            <ul>{HELD.map(([name, n]) => <li key={name}>{name}<b>{n}</b></li>)}</ul>
          </div>
          <h3>Projects that give back</h3>
          <p>See what each build is holding. When it is done, every part goes back to its own drawer.</p>
        </Rise>
      </div>
      <Rise><p className="also">Also: part lookup by LCSC, DigiKey or Mouser number, 3D models, Home Assistant, n8n, and a switch for every feature with its memory cost.</p></Rise>
    </section>
  );
}
