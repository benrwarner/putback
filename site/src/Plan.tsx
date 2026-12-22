import { Rise } from './Rise';

const PLAN = [['ESP32 dev board', 1, 'Held for this build'], ['BME280 sensor', 1, 'Held for this build'], ['OLED display', 1, 'Held for this build'], ['Solar panel', 1, 'Not in stock']] as const;

export function Plan() {
  return (
    <section className="plan" id="plan">
      <Rise className="plan-text">
        <p className="soon">Coming soon</p>
        <h2>Your agent plans the build and holds the parts.</h2>
        <p>While it works out a plan with you, it reserves what you already own, so another build can’t count on the same boards. You see what is left to buy.</p>
        <p className="today">Today it can check what you have and start a planned project.</p>
      </Rise>
      <Rise className="plan-sheet" delay={0.08}>
        <p className="ask">“Plan me a balcony weather station.”</p>
        <ul aria-label="An example of a plan with reserved parts">{PLAN.map(([name, n, state]) => <li key={name} className={state === 'Not in stock' ? 'is-missing' : ''}><b>{n}</b><span>{name}</span><em>{state}</em></li>)}</ul>
      </Rise>
    </section>
  );
}
