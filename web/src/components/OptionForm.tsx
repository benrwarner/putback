import { useRef } from 'react';
import type { OptionField, Options } from '../lib/api';
import { Field, Text, Toggle } from './Bits';

const KEPT = '__set__';
/** Any adapter's settings, drawn from its own field list. Saved secrets never reach the browser; leaving one alone keeps it. */
export function OptionForm({ fields, value, onChange, locked }: { fields: OptionField[]; value: Options; onChange(o: Options): void; locked?: (key: string) => boolean }) {
  const stored = useRef(value).current;
  return (
    <div className="form">
      {fields.map((f) => {
        const v = value[f.key] ?? f.default ?? '';
        const off = locked?.(f.key) ?? false;
        const set = (x: string | number | boolean) => onChange({ ...value, [f.key]: x });
        const label = f.required || f.type === 'boolean' ? f.label : `${f.label} (optional)`;
        const help = off ? 'Set by the server’s environment, so it can’t be changed here.' : f.help;
        if (f.type === 'boolean') return <div key={f.key} className="field line"><Toggle on={v === true || v === 'true'} onChange={set} label={f.label} disabled={off} /><span>{f.label}{help && <small className="help">{help}</small>}</span></div>;
        if (f.type === 'select') return <Field key={f.key} label={label} help={help}>{(id) => <select id={id} value={String(v)} disabled={off} onChange={(e) => set(e.target.value)}>{!f.required && v === '' && <option value="">Choose</option>}{f.choices?.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>}</Field>;
        const secret = f.type === 'secret', kept = secret && v === KEPT;
        return <Text key={f.key} label={label} help={help} disabled={off} required={f.required} type={secret ? 'password' : f.type === 'url' ? 'url' : f.type === 'number' ? 'number' : 'text'}
          {...(secret && { autoComplete: 'new-password' })} placeholder={kept ? 'Saved. Type to replace it.' : f.placeholder} value={kept ? '' : String(v)}
          onChange={(x) => set(f.type === 'number' ? (x === '' ? '' : Number(x)) : secret && x === '' && stored[f.key] === KEPT ? KEPT : x)} />;
      })}
    </div>
  );
}
export const missing = (fields: OptionField[], v: Options) => fields.filter((f) => f.required && f.type !== 'boolean' && (v[f.key] ?? f.default ?? '') === '').map((f) => f.label);
