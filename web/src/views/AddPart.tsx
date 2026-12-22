import { useState } from 'react';
import type { CatalogPart } from '../lib/api';
import { api, message } from '../lib/api';
import { Busy, Stepper, Text, Toggle } from '../components/Bits';
import { Sheet } from '../components/Sheet';
import { PartIcon } from '../icons/index';
import { useData } from '../lib/data';
import { num, plural } from '../lib/labels';
import { closeSheet, openReceive, setParams } from '../lib/route';
import { PartForm, PlaceFields } from './PartForm';

/** One box first. With lookup on, a catalog number, part number or bag label becomes the exact part. */
export function AddPart({ start }: { start: string }) {
  const { app } = useData();
  const canLookup = app.features.lookup;
  const [text, setText] = useState(start);
  const [hand, setHand] = useState(!canLookup);
  const [found, setFound] = useState<CatalogPart[] | null>(null);
  const [trouble, setTrouble] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [pick, setPick] = useState<CatalogPart | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => closeSheet('add', 'text');
  const done = (id: string) => setParams({ add: null, text: null, part: id }, { replace: true });

  const several = <button type="button" className="btn wide" onClick={openReceive}>Receive a whole shipment</button>;
  if (hand) return <PartForm start={text.length <= 120 ? text : ''} lead={several} onClose={close} onAdded={close} />;
  if (pick) return <Confirm part={pick} quantity={quantity} onBack={() => setPick(null)} onClose={close} onOpen={done} />;

  const look = async () => {
    setBusy(true); setTrouble([]); setFound(null);
    try {
      const r = await api.lookup(text.trim());
      let results = r.results;
      const failures = r.failures.map((f) => f.message);
      if (!results.length) results = await api.lookupSearch(text.trim()).catch((e) => { failures.push(message(e)); return []; });
      setQuantity(r.scanned?.quantity ?? 1);
      setTrouble([...new Set(failures)]);
      setFound(results);
      if (results.length === 1) setPick(results[0]!);
    } catch (e) { setTrouble([message(e)]); }
    setBusy(false);
  };
  return (
    <Sheet title="Add a part" onClose={close} footer={<><button type="button" className="btn btn-quiet push" onClick={() => setHand(true)}>Fill in by hand</button><Busy on={busy} className="btn btn-main" disabled={!text.trim()} onClick={look}>{busy ? 'Looking it up' : 'Look up'}</Busy></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void look(); }}>
        <Text label="Part number, catalog number or name" value={text} onChange={(x) => { setText(x); setFound(null); }} autoFocus className="big-input" spellCheck={false} help="You can also scan the label on an LCSC, DigiKey or Mouser bag." />
      </form>
      {!found && several}
      {found && found.length > 0 && <ul className="pick-list">{found.map((c) => (
        <li key={`${c.provider}/${c.id}`}><button type="button" onClick={() => setPick(c)}><CatalogPic part={c} /><span><strong data-clamp>{c.name}</strong><small data-clamp>{[c.partNumber, c.manufacturer, c.package].filter(Boolean).join(', ')}</small></span></button></li>
      ))}</ul>}
      {found && !found.length && !trouble.length && <p>No catalog knows “{text.trim().slice(0, 60)}”. Check the number, or fill the part in by hand.</p>}
      {trouble.map((t) => <p key={t} className="error" role="alert">{t}</p>)}
    </Sheet>
  );
}

function CatalogPic({ part }: { part: CatalogPart }) {
  const [broken, setBroken] = useState(false);
  return <span className="pic" aria-hidden="true">{part.imageUrl && !broken ? <img src={part.imageUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <PartIcon category={part.category} name={part.name} package={part.package} size="100%" />}</span>;
}

function Confirm({ part, quantity, onBack, onClose, onOpen }: { part: CatalogPart; quantity: number; onBack(): void; onClose(): void; onOpen(id: string): void }) {
  const { app, parts, upsert, toast } = useData();
  const have = parts.find((p) => (p.catalog?.provider === part.provider && p.catalog.id === part.id) || (part.partNumber && p.partNumber.toLowerCase() === part.partNumber.toLowerCase()));
  const [n, setN] = useState(quantity);
  const [shelf, setShelf] = useState('');
  const [bucket, setBucket] = useState('');
  const [lowAt, setLowAt] = useState('');
  const [model, setModel] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setBusy(true); setError('');
    try {
      const p = await api.lookupAdd({ part, quantity: n, shelf, bucket, lowAt: Number(lowAt) || 0, ...(app.features.models3d && { withModel: model }) });
      upsert(p); toast(`Added ${p.name}`); onClose();
    } catch (e) { setError(message(e)); setBusy(false); }
  };
  return (
    <Sheet title="Is this the part?" onClose={onClose} footer={<><button type="button" className="btn btn-quiet push" onClick={onBack}>Back</button><Busy on={busy} className="btn btn-main" onClick={add}>{busy && model && app.features.models3d ? 'Getting 3D model' : `Add ${num(n)}`}</Busy></>}>
      <div className="found">
        <CatalogPic part={part} />
        <div><h3>{part.name}</h3><p className="quiet">{[part.partNumber, part.manufacturer, part.package].filter(Boolean).join(', ')}</p>{part.description && part.description !== part.name && <p>{part.description}</p>}</div>
      </div>
      {have && <p className="note">You already have this one, {num(have.available)} available. <button type="button" className="link" onClick={() => onOpen(have.id)}>Open it to restock</button></p>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="field"><span className="as-label">How many</span><Stepper label="How many" value={n} min={0} onChange={setN} /></div>
        <Text label="Warn at (optional)" inputMode="numeric" value={lowAt} onChange={(x) => setLowAt(x.replace(/\D/g, ''))} />
        <PlaceFields shelf={shelf} bucket={bucket} onShelf={setShelf} onBucket={setBucket} />
        {app.features.models3d && <div className="field line wide"><Toggle on={model} onChange={setModel} label="Get 3D model" /><span>Get 3D model</span></div>}
        <button type="submit" hidden />
      </form>
      {part.specs.length > 0 && <dl className="found-specs" aria-label={plural(part.specs.length, 'detail')}>{part.specs.slice(0, 8).map((s, i) => <div key={i}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>}
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  );
}
