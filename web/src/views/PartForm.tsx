import { IconCamera, IconPlus, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Category, PartInput, PartView, Spec } from '../../../src/core/types';
import { Busy, Field, Stepper, Text } from '../components/Bits';
import { Sheet } from '../components/Sheet';
import { guessIcon, ICON_CHOICES, PartIcon } from '../icons/index';
import { api, fileUrl, message } from '../lib/api';
import { useData } from '../lib/data';
import { CATEGORIES, CATEGORY_LABEL } from '../lib/labels';
import { firstImage, shrink } from '../lib/image';
import { distinct } from '../lib/search';

/** Shelf and bucket boxes suggest the ones already in use. */
export function PlaceFields({ shelf, bucket, onShelf, onBucket }: { shelf: string; bucket: string; onShelf(v: string): void; onBucket(v: string): void }) {
  const { parts } = useData();
  const shelves = useMemo(() => distinct(parts, 'shelf'), [parts]);
  return <>
    <Text label="Shelf" value={shelf} onChange={onShelf} maxLength={80} list="shelves" />
    <Text label="Bucket" value={bucket} onChange={onBucket} maxLength={80} />
    <datalist id="shelves">{shelves.map((s) => <option key={s.value} value={s.value} />)}</datalist>
  </>;
}

/** "NEMA 17 stepper" is a motor. Only a starting point: picking a kind by hand always wins. */
export function guessKind(name: string): Category {
  const n = name.toLowerCase();
  const word = CATEGORIES.find((c) => c !== 'other' && new RegExp(`\\b${CATEGORY_LABEL[c].toLowerCase()}s?\\b`).test(n));
  return word ?? ICON_CHOICES.find((c) => c.id === guessIcon('other', name))?.category ?? 'other';
}

type Photo = { kind: 'keep' } | { kind: 'new'; blob: Blob; url: string } | { kind: 'none' };
function PhotoField({ photo, current, onChange }: { photo: Photo; current: string | null; onChange(p: Photo): void }) {
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const take = async (f: Blob | null) => {
    if (!f) return;
    setError('');
    try { const blob = await shrink(f); onChange({ kind: 'new', blob, url: URL.createObjectURL(blob) }); } catch (e) { setError(message(e)); }
  };
  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const f = firstImage(e.clipboardData); if (f) { e.preventDefault(); void latest.current(f); } };
    addEventListener('paste', paste);
    return () => removeEventListener('paste', paste);
  }, []);
  const src = photo.kind === 'new' ? photo.url : photo.kind === 'keep' && current ? fileUrl(current) : null;
  return (
    <div className="field wide">
      <span className="as-label">Photo (optional)</span>
      <div className={`drop ${over ? 'is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(firstImage(e.dataTransfer)); }}>
        {src && <img src={src} alt="The photo for this part" />}
        <button type="button" className="btn" onClick={() => file.current!.click()}><IconCamera aria-hidden />{src ? 'Change photo' : 'Add a photo'}</button>
        {src ? <button type="button" className="btn btn-quiet" onClick={() => onChange({ kind: 'none' })}>Remove</button> : <span className="quiet drop-hint">or drop or paste one here</span>}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function IconField({ category, icon, name, pkg, onChange }: { category: Category; icon: string | null; name: string; pkg: string; onChange(i: string | null): void }) {
  const [all, setAll] = useState(false);
  const auto = guessIcon(category, name, pkg);
  const picks = ICON_CHOICES.filter((c) => all || c.category === category || c.id === icon);
  return (
    <div className="field wide">
      <span className="as-label">Icon</span>
      <div className="icons">
        {picks.map((c) => <button key={c.id} type="button" aria-pressed={(icon ?? auto) === c.id} title={c.label} aria-label={c.label} onClick={() => onChange(c.id === auto ? null : c.id)}><PartIcon category={c.category} icon={c.id} size="100%" /></button>)}
        <button type="button" className="icons-all" onClick={() => setAll(!all)}>{all ? 'Fewer' : 'All icons'}</button>
      </div>
    </div>
  );
}

/** Edits a part, or adds one by hand when `part` is missing. */
export function PartForm({ part, start = '', lead, onClose, onDeleted, onAdded }: { part?: PartView; start?: string; lead?: ReactNode; onClose(): void; onDeleted?(): void; onAdded?(p: PartView): void }) {
  const { app, upsert, toast, reload } = useData();
  const [v, setV] = useState(() => ({
    name: part?.name ?? start, category: part?.category ?? guessKind(start), partNumber: part?.partNumber ?? '', manufacturer: part?.manufacturer ?? '', description: part?.description ?? '',
    package: part?.package ?? '', notes: part?.notes ?? '', datasheetUrl: part?.datasheetUrl ?? '', lowAt: part?.lowAt ?? 0, shelf: part?.shelf ?? '', bucket: part?.bucket ?? '', icon: part?.icon ?? null,
  }));
  const [kindPicked, setKindPicked] = useState(!!part);
  const [specs, setSpecs] = useState<Spec[]>(part?.specs ?? []);
  const [quantity, setQuantity] = useState(1);
  const [photo, setPhoto] = useState<Photo>({ kind: 'keep' });
  const [more, setMore] = useState(!!part);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((o) => ({ ...o, [k]: x }));

  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(message(e)); } setBusy(false); };
  const save = () => run(async () => {
    const body: PartInput = { ...v, specs: specs.filter((s) => s.label.trim() || s.value.trim()) };
    let p = part ? await api.updatePart(part.id, body) : await api.createPart({ ...body, quantity });
    try {
      if (photo.kind === 'new') p = await api.putImage(p.id, photo.blob);
      else if (photo.kind === 'none' && part?.imageKey) { await api.deleteImage(p.id); p = { ...p, imageKey: null }; }
    } catch (e) { toast(`${p.name} is saved, but the photo is not. ${message(e)}`, { tone: 'error' }); }
    upsert(p);
    toast(part ? `Saved ${p.name}` : `Added ${p.name}`);
    if (part) onClose(); else onAdded?.(p);
  });
  const remove = () => run(async () => { await api.deletePart(part!.id); await reload(); toast(`Deleted ${part!.name}`); onDeleted?.(); });

  const body = (
    <form className="form" id="part-form" onSubmit={(e) => { e.preventDefault(); if (v.name.trim()) void save(); }}>
      {lead}
      <Text label="Name" value={v.name} onChange={(name) => setV((o) => ({ ...o, name, ...(!kindPicked && { category: guessKind(name) }) }))} maxLength={120} required wide autoFocus={!lead} />
      <Field label="Kind">{(id) => <select id={id} value={v.category} onChange={(e) => { setKindPicked(true); setV((o) => ({ ...o, category: e.target.value as Category, icon: null })); }}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select>}</Field>
      {!part && <div className="field"><span className="as-label">How many</span><Stepper label="How many" value={quantity} min={0} onChange={setQuantity} /></div>}
      {part && <Field label="Warn when this few are left" help="0 means never warn">{(id) => <input id={id} inputMode="numeric" value={v.lowAt} onChange={(e) => set('lowAt')(Number(e.target.value.replace(/\D/g, '')))} />}</Field>}
      <PlaceFields shelf={v.shelf} bucket={v.bucket} onShelf={set('shelf')} onBucket={set('bucket')} />
      <IconField category={v.category} icon={v.icon} name={v.name} pkg={v.package} onChange={set('icon')} />
      {app.features.photos && <PhotoField photo={photo} current={part?.imageKey ?? null} onChange={setPhoto} />}
      {!more && <button type="button" className="btn btn-quiet wide" onClick={() => setMore(true)}>More details</button>}
      {more && <>
        {!part && <Field label="Warn when this few are left" help="0 means never warn">{(id) => <input id={id} inputMode="numeric" value={v.lowAt} onChange={(e) => set('lowAt')(Number(e.target.value.replace(/\D/g, '')))} />}</Field>}
        <Text label="Part number" value={v.partNumber} onChange={set('partNumber')} maxLength={80} />
        <Text label="Made by" value={v.manufacturer} onChange={set('manufacturer')} maxLength={80} />
        <Text label="Package or size" placeholder="0603, SOIC-8, M3x10" value={v.package} onChange={set('package')} maxLength={80} />
        <Text label="Datasheet link" type="url" value={v.datasheetUrl} onChange={set('datasheetUrl')} maxLength={1000} />
        <Text label="Description" value={v.description} onChange={set('description')} maxLength={500} wide />
        <div className="field wide">
          <span className="as-label">Your own fields</span>
          {specs.map((s, i) => <div className="spec" key={i}>
            <input aria-label={`Field ${i + 1} name`} placeholder="Voltage" maxLength={40} value={s.label} onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <input aria-label={`Field ${i + 1} value`} placeholder="3.3 V" maxLength={120} value={s.value} onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
            <button type="button" className="icon-btn" aria-label={`Remove field ${i + 1}`} onClick={() => setSpecs(specs.filter((_, j) => j !== i))}><IconX aria-hidden /></button>
          </div>)}
          {specs.length < 8 && <button type="button" className="btn btn-quiet" onClick={() => setSpecs([...specs, { label: '', value: '' }])}><IconPlus aria-hidden />Add a field</button>}
        </div>
        <Field label="Notes" wide>{(id) => <textarea id={id} rows={3} maxLength={4000} value={v.notes} onChange={(e) => set('notes')(e.target.value)} />}</Field>
      </>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <button type="submit" hidden />
    </form>
  );
  return (
    <Sheet title={part ? 'Edit part' : 'Add a part'} className="wide-sheet" onClose={onClose} footer={<>
      {part && !sure && <button type="button" className="btn btn-quiet push" onClick={() => setSure(true)}>Delete</button>}
      {sure && <Busy on={busy} className="btn btn-danger push" onClick={remove}>Delete this part and its history</Busy>}
      <Busy on={busy} className="btn btn-main" disabled={!v.name.trim()} onClick={save}>{part ? 'Save' : 'Add part'}</Busy>
    </>}>{body}</Sheet>
  );
}
