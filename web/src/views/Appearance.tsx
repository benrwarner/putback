import { IconCheck } from '@tabler/icons-react';
import { useState } from 'react';
import { Choice } from '../components/Bits';
import { useData } from '../lib/data';
import { ACCENTS, DEFAULT_LOOK, getLook, setLook, textOn, type Accent, type Colours, type Corners, type Drawers, type Look, type TextSize, type Theme } from '../lib/theme';

const SIZES: { value: TextSize; label: string }[] = [{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Larger' }, { value: 'xlarge', label: 'Largest' }];
const SWATCHES: { value: Accent; label: string; colour: string }[] = [
  { value: 'yellow', label: 'Yellow', colour: '#f4b811' },
  ...(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]).map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1), colour: ACCENTS[value] })),
];

function useLook() {
  const [look, set] = useState(getLook);
  return [look, (change: Partial<Look>) => { setLook(change); set(getLook()); }] as const;
}

export function TextSizePicker() {
  const [look, change] = useLook();
  return <Choice<TextSize> label="Text size" value={look.text} options={SIZES} onChange={(text) => change({ text })} />;
}

/** Everything about how this screen looks. Each change shows at once, so there is nothing to save. */
export function Appearance() {
  const { app } = useData();
  const [look, change] = useLook();
  const own = look.accent.startsWith('#') ? look.accent : null;
  const changed = JSON.stringify(look) !== JSON.stringify(DEFAULT_LOOK);
  return <>
    <p className="quiet">These are for this screen only, so the wall and your phone can differ.</p>
    <section className="set">
      <h2>Light or dark</h2>
      <Choice<Theme> label="Theme" value={look.theme} options={[{ value: 'system', label: 'Same as device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(theme) => change({ theme })} />
    </section>
    <section className="set">
      <h2>Colours</h2>
      <Choice<Colours> label="Colours" value={look.colours} options={[{ value: 'putback', label: 'Blue grey' }, { value: 'warm', label: 'Warm' }, { value: 'forest', label: 'Green' }, { value: 'contrast', label: 'High contrast' }]} onChange={(colours) => change({ colours })} />
    </section>
    <section className="set">
      <h2>Button colour</h2>
      <div className="swatches" role="group" aria-label="Button colour">
        {SWATCHES.map((s) => (
          <button key={s.value} type="button" className="swatch" aria-label={s.label} title={s.label} aria-pressed={look.accent === s.value} style={{ background: s.colour, color: textOn(s.colour) }} onClick={() => change({ accent: s.value })}>{look.accent === s.value && <IconCheck aria-hidden />}</button>
        ))}
        <label className="swatch-own">
          <input type="color" value={own ?? '#c2410c'} onChange={(e) => change({ accent: e.target.value as Accent })} />
          <span>{own ? 'Your own colour' : 'Pick your own'}</span>
        </label>
      </div>
      <p>Running low stays yellow and out stays red, whatever you pick.</p>
      <div className="row look-sample" aria-label="Sample" role="group"><span className="btn btn-main">Add part</span><span className="state is-low">Low</span><span className="state is-out">Out</span></div>
    </section>
    <section className="set">
      <h2>Text size</h2>
      <p>Letters and buttons grow together.</p>
      <TextSizePicker />
    </section>
    <section className="set">
      <h2>Drawers on the wall</h2>
      <p>With a lot of parts, fit more on each page or make each one bigger.</p>
      <Choice<Drawers> label="Drawers on the wall" value={look.drawers} options={[{ value: 'small', label: 'More per page' }, { value: 'normal', label: 'Normal' }, { value: 'big', label: 'Bigger' }]} onChange={(drawers) => change({ drawers })} />
    </section>
    <section className="set">
      <h2>Corners</h2>
      <Choice<Corners> label="Corners" value={look.corners} options={[{ value: 'square', label: 'Square' }, { value: 'round', label: 'Rounded' }]} onChange={(corners) => change({ corners })} />
    </section>
    {app.features.motion && <section className="set">
      <h2>Movement</h2>
      <p>Drawers slide out when stock changes.</p>
      <Choice label="Movement" value={look.still ? 'off' : 'on'} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} onChange={(v) => change({ still: v === 'off' })} />
    </section>}
    <div className="row"><button type="button" className="btn" disabled={!changed} onClick={() => change(DEFAULT_LOOK)}>Back to the usual look</button></div>
  </>;
}
