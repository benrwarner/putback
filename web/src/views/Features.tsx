import { IconBolt, IconDeviceDesktop } from '@tabler/icons-react';
import type { CostReport, FeatureId, Features, PresetId, SetupInfo } from '../lib/api';
import { Toggle } from '../components/Bits';

const mb = (n: number) => (n < 1 && n > 0 ? 'under 1' : String(Math.round(n)));
const order: PresetId[] = ['light', 'balanced', 'full'];

export const total = (f: Features, c: CostReport) => c.baseMemoryMb + (Object.keys(f) as FeatureId[]).reduce((n, id) => n + (f[id] ? c.features[id]?.serverMemoryMb ?? 0 : 0), 0);
export const Total = ({ f, costs }: { f: Features; costs: CostReport | null }) =>
  <p className="total" aria-live="polite">{costs ? <><b>About {mb(total(f, costs))} MB</b> of memory on the server</> : <>Memory use: <b>Not measured</b></>}</p>;

export function PresetPicker({ info, f, onChange, locked }: { info: SetupInfo; f: Features; onChange(f: Features): void; locked(path: string): boolean }) {
  const same = (a: Features) => (Object.keys(a) as FeatureId[]).every((k) => locked(`features.${k}`) || a[k] === f[k]);
  return (
    <div className="presets" role="group" aria-label="How much should it do">
      {order.map((id) => {
        const p = info.presets[id];
        const next = { ...p.features };
        for (const k of Object.keys(next) as FeatureId[]) if (locked(`features.${k}`)) next[k] = f[k];
        return (
          <button key={id} type="button" className="preset" aria-pressed={same(p.features)} onClick={() => onChange(next)}>
            <strong>{p.label}</strong><span>{p.description}</span>
            <small>{info.costs ? `About ${mb(total(next, info.costs))} MB` : 'Not measured'}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Every switch sits next to what it costs, so nobody has to guess what a feature does to their machine. */
export function FeatureList({ info, f, onChange, locked }: { info: SetupInfo; f: Features; onChange(f: Features): void; locked(path: string): boolean }) {
  const flip = (id: FeatureId, on: boolean) => {
    const next = { ...f, [id]: on };
    for (const x of info.features) {
      if (on && x.id === id) for (const n of x.needs ?? []) next[n] = true;
      if (!on && x.needs?.includes(id)) next[x.id] = false;
    }
    onChange(next);
  };
  return (
    <ul className="features">
      {info.features.map((x) => {
        const c = info.costs?.features[x.id], fixed = locked(`features.${x.id}`);
        return (
          <li key={x.id} className={f[x.id] ? 'is-on' : ''}>
            <Toggle on={f[x.id]} onChange={(v) => flip(x.id, v)} label={x.label} disabled={fixed} />
            <div className="feat-what"><strong>{x.label}</strong><p>{x.description}{fixed && ' Set by the server’s environment.'}</p></div>
            <div className="feat-cost">
              {c ? <>
                <strong>{c.serverMemoryMb > 0 ? `+${mb(c.serverMemoryMb)} MB memory` : 'No extra memory'}</strong>
                <p>{[c.summary, c.diskNote, c.networkNote].filter(Boolean).join(' ')}</p>
                {c.browserNote && <p className="feat-view"><IconDeviceDesktop aria-hidden /><span><span className="sr">On the device viewing it: </span>{c.browserNote}</span></p>}
              </> : <strong className="quiet"><IconBolt aria-hidden />Not measured</strong>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
