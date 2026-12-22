import { IconCamera, IconFileSpreadsheet, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { looksLikeLabel, parseScan } from '../../../src/catalog/scan';
import { matches, type Receipt, type ShipmentLine } from '../../../src/core/shipments';
import type { PartView } from '../../../src/core/types';
import { parseCsv } from '../../../src/integrations/csv';
import { Busy, Stepper, Text } from '../components/Bits';
import { Sheet } from '../components/Sheet';
import { api, message, type CatalogPart } from '../lib/api';
import { useData } from '../lib/data';
import { num, plural } from '../lib/labels';
import { closeSheet } from '../lib/route';

type Row = { key: number; line: ShipmentLine };

const where = (shelf = '', bucket = '') => [shelf && `shelf ${shelf}`, bucket && `bucket ${bucket}`].filter(Boolean).join(', ');
const fromCatalog = (c: CatalogPart, quantity: number): ShipmentLine => ({
  name: c.name, category: c.category, partNumber: c.partNumber, manufacturer: c.manufacturer, description: c.description, package: c.package,
  specs: c.specs.slice(0, 8), datasheetUrl: /^https?:\/\//i.test(c.datasheetUrl) ? c.datasheetUrl : '',
  catalog: { provider: c.provider, id: c.id, ...(c.url && { url: c.url }), ...(c.lcscId && { lcscId: c.lcscId }) }, quantity,
});

/** Put a whole delivery away: collect the lines, look them over, add them all at once. */
export function Receive() {
  const { app, parts, reload } = useData();
  const [rows, setRows] = useState<Row[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState<Receipt | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const next = useRef(0);
  const photos = useRef<HTMLInputElement>(null), order = useRef<HTMLInputElement>(null);
  const close = () => closeSheet('receive');

  /** Two bags of one part are one line with both quantities */
  const collect = (lines: ShipmentLine[]) => setRows((old) => {
    const out = [...old];
    for (const line of lines) {
      const hit = matches(parts, line)[0];
      const i = out.findIndex((r) => (hit ? matches(parts, r.line)[0]?.id === hit.id : matches([asPart(r.line)], line).length > 0));
      if (i >= 0) out[i] = { ...out[i]!, line: { ...out[i]!.line, quantity: out[i]!.line.quantity + line.quantity } };
      else out.push({ key: next.current++, line });
    }
    return out;
  });

  /** A scanned label, or a number typed by hand */
  const identify = async (input: string): Promise<ShipmentLine> => {
    const scan = parseScan(input);
    if (!scan && looksLikeLabel(input)) throw new Error('That label could not be read. Type the part number instead.');
    const typed = scan?.partNumber ?? scan?.ids[0] ?? input.trim();
    const quantity = scan?.quantity ?? 1;
    const here = (scan?.ids ?? [typed]).flatMap((n) => matches(parts, { name: typed, partNumber: n, quantity }))[0];
    if (here) return { name: here.name, partId: here.id, quantity };
    if (app.features.lookup) {
      const r = await api.lookup(input.trim()).catch(() => null);
      if (r && r.results.length && new Set(r.results.map((c) => c.partNumber || c.id)).size === 1) return fromCatalog(r.results[0]!, quantity);
    }
    return { name: typed.slice(0, 120), partNumber: scan || /\d/.test(typed) ? typed.slice(0, 80) : '', quantity };
  };

  const work = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setProblems([]);
    try { await fn(); } catch (e) { setProblems([message(e)]); }
    setBusy('');
  };
  const typed = () => work('Looking it up', async () => { collect([await identify(text)]); setText(''); });
  const photographed = (files: File[]) => work('Reading the photo', async () => {
    const { readLabels } = await import('../lib/barcode');
    const lines: ShipmentLine[] = [], missed: string[] = [];
    for (const file of files) {
      const codes = (await readLabels(file)).filter((c) => parseScan(c));
      if (!codes.length) missed.push(`No bag label was found in ${file.name}. Fill the frame with the square code and try again.`);
      for (const c of codes) lines.push(await identify(c));
    }
    collect(lines);
    setProblems(missed);
  });
  const opened = (file: File) => work('Reading the file', async () => {
    const found = parseCsv(await file.text()).filter((r) => r.quantity > 0);
    if (!found.length) throw new Error('That file has no rows with a quantity.');
    if (found.length + rows.length > 500) throw new Error('That is more than 500 lines. Use Import parts in Setup instead.');
    collect(found.map(({ imageUrl: _i, externalId: _e, ...line }) => line));
  });

  const edit = (key: number, patch: Partial<ShipmentLine>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, line: { ...r.line, ...patch } } : r)));
  const add = () => work('Adding', async () => {
    // A part that was matched on screen is sent by id, so what happens is what was shown
    const r = await api.receive(rows.map(({ line }) => { const hit = matches(parts, line)[0]; return hit ? { ...line, partId: hit.id } : line; }));
    await reload();
    setDone(r); setRows([]);
  });
  const undo = () => work('Undoing', async () => {
    const r = await api.undoReceive(done!.received);
    await reload();
    setUndone(r.kept.length ? `Undid ${plural(r.undone, 'part')}. Left as they are: ${r.kept.map((k) => k.name).join(', ')}.` : 'Undone. Your stock is as it was.');
  });

  if (done) return (
    <Sheet title="Shipment put away" className="wide-sheet" onClose={close} footer={<>
      {undone === null && done.received.length > 0 && <Busy on={!!busy} className="btn btn-quiet push" onClick={undo}>Undo</Busy>}
      <button type="button" className="btn btn-main" onClick={close}>Done</button>
    </>}>
      {undone !== null ? <p role="status">{undone}</p> : <ul className="shipment">{done.received.map((r) => {
        const p = parts.find((x) => x.id === r.partId);
        return <li key={r.partId}><div><strong>{r.name}</strong><span>{num(r.quantity)} {r.created ? 'new' : 'added'}{p && where(p.shelf, p.bucket) ? `, ${where(p.shelf, p.bucket)}` : ''}</span></div></li>;
      })}</ul>}
      {done.skipped.map((s) => <p key={s.name} className="error">{s.name}: {s.reason}</p>)}
      {problems.map((t) => <p key={t} className="error" role="alert">{t}</p>)}
    </Sheet>
  );

  return (
    <Sheet title="Receive a shipment" className="wide-sheet" onClose={close} footer={
      <Busy on={busy === 'Adding'} className="btn btn-main btn-big" disabled={!rows.length || !!busy} onClick={add}>{rows.length ? `Add ${plural(rows.length, 'part')}` : 'Nothing to add yet'}</Busy>
    }>
      <div className="ways">
        <button type="button" className="btn btn-big" disabled={!!busy} onClick={() => photos.current!.click()}><IconCamera aria-hidden />Photograph a bag label</button>
        <button type="button" className="btn btn-big" disabled={!!busy} onClick={() => order.current!.click()}><IconFileSpreadsheet aria-hidden />Open an order file</button>
        <input ref={photos} type="file" accept="image/*" capture="environment" hidden aria-label="Photo of a label" onChange={(e) => { const f = [...e.target.files ?? []]; e.target.value = ''; if (f.length) void photographed(f); }} />
        <input ref={order} type="file" accept=".csv,text/csv" hidden aria-label="Order file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void opened(f); }} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void typed(); }}>
        <Text label="Or type a part number, then press Enter" value={text} onChange={setText} autoFocus spellCheck={false} help="A USB barcode scanner works here too." />
      </form>
      {busy && <p role="status">{busy}…</p>}
      {problems.map((t) => <p key={t} className="error" role="alert">{t}</p>)}
      <ul className="shipment">{rows.map((r) => <Line key={r.key} line={r.line} hit={matches(parts, r.line)[0]} onChange={(p) => edit(r.key, p)} onRemove={() => setRows((all) => all.filter((x) => x.key !== r.key))} />)}</ul>
    </Sheet>
  );
}

/** A line not yet saved, shaped enough to be matched against another */
const asPart = (l: ShipmentLine) => ({ id: '', name: l.name, partNumber: l.partNumber ?? '', package: l.package ?? '', shelf: l.shelf ?? '', bucket: l.bucket ?? '', catalog: l.catalog ?? null }) as PartView;

function Line({ line, hit, onChange, onRemove }: { line: ShipmentLine; hit: PartView | undefined; onChange(p: Partial<ShipmentLine>): void; onRemove(): void }) {
  // Chosen once: typing a shelf must not make the line stop being the new part it was
  const [isNew] = useState(!hit);
  return (
    <li>
      <div>
        <strong>{hit?.name ?? line.name}</strong>
        <span>{hit ? `Add to ${where(hit.shelf, hit.bucket) || 'the ones you have'} (${num(hit.quantity)} now)` : 'New part. Which drawer?'}</span>
      </div>
      <Stepper label={`How many ${hit?.name ?? line.name}`} value={line.quantity} min={1} onChange={(quantity) => onChange({ quantity })} />
      <button type="button" className="icon-btn" aria-label={`Remove ${hit?.name ?? line.name}`} onClick={onRemove}><IconX aria-hidden /></button>
      {isNew && <p className="drawer-fields">
        <input aria-label={`Shelf for ${line.name}`} placeholder="Shelf" maxLength={80} value={line.shelf ?? ''} onChange={(e) => onChange({ shelf: e.target.value })} />
        <input aria-label={`Bucket for ${line.name}`} placeholder="Bucket" maxLength={80} value={line.bucket ?? ''} onChange={(e) => onChange({ bucket: e.target.value })} />
      </p>}
    </li>
  );
}
