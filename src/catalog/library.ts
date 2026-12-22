import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type BetterSqlite3 from 'better-sqlite3';
import type { AdapterContext, CatalogPart, CatalogProvider } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { csvRows, jsonlRows, jsonRows, rowToPart, type Row } from './library-files.js';

/*
 * The offline library. Everything in $DATA_DIR/library/ that ends in .csv, .json or .jsonl is read into
 * $DATA_DIR/library/library.db, which can be deleted at any time: it is rebuilt from the files.
 * Columns are listed in LIBRARY_COLUMNS (library-files.ts); the JLCPCB parts CSV works as it is.
 */

export interface LibrarySource { id: string; label: string; description: string; sizeNote: string; url: string; file: string }
export const LIBRARY_SOURCES: LibrarySource[] = [{
  id: 'jlcpcb-basic', label: 'JLCPCB basic and preferred parts',
  description: 'The most used resistors, capacitors, diodes and chips, by LCSC number. Rebuilt daily by the jlcpcb-parts-database project.',
  sizeNote: 'A download of 1 to 3 MB', url: 'https://cdfer.github.io/jlcpcb-parts-database/jlcpcb-components-basic-preferred.csv', file: 'jlcpcb-components-basic-preferred.csv',
}];

export interface LibraryStatus {
  installed: boolean; parts: number; updatedAt: string | null;
  sources: { id: string; label: string; description: string; sizeNote: string; installed: boolean }[];
  files: { name: string; parts: number; problem?: string }[];
}

const VERSION = 1; // raise when the stored parts change shape, so everything is read again
const READERS: Record<string, (c: AsyncIterable<string>) => AsyncIterable<Row | null>> = { '.csv': csvRows, '.json': jsonRows, '.jsonl': jsonlRows };
const folder = (dataDir: string) => join(dataDir, 'library');
const dbFile = (dataDir: string) => join(folder(dataDir), 'library.db');
const exists = (p: string) => access(p).then(() => true, () => false);
const dropDb = async (dataDir: string) => { for (const s of ['', '-wal', '-shm']) await rm(dbFile(dataDir) + s, { force: true }); };

/** Opened per use and closed again, so a switched-off library holds no file open. */
async function open(dataDir: string): Promise<BetterSqlite3.Database> {
  const { default: Database } = await import('better-sqlite3');
  const make = () => {
    const db = new Database(dbFile(dataDir), { timeout: 5000 });
    try {
      db.pragma('journal_mode = WAL'); // lookups keep working while a file is being read in
      db.pragma('synchronous = NORMAL');
      if (db.pragma('user_version', { simple: true }) !== VERSION) db.exec(`
        BEGIN IMMEDIATE;
        DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS parts; DROP TABLE IF EXISTS words;
        CREATE TABLE files (name TEXT PRIMARY KEY, size INTEGER, mtime REAL, parts INTEGER, problem TEXT, at TEXT);
        CREATE TABLE parts (n INTEGER PRIMARY KEY, file TEXT, id TEXT, pn TEXT, lcsc TEXT, data TEXT);
        CREATE INDEX parts_id ON parts(id); CREATE INDEX parts_pn ON parts(pn); CREATE INDEX parts_lcsc ON parts(lcsc) WHERE lcsc IS NOT NULL; CREATE INDEX parts_file ON parts(file);
        CREATE VIRTUAL TABLE words USING fts5(t, content='', contentless_delete=1);
        PRAGMA user_version = ${VERSION};
        COMMIT;`);
      return db;
    } catch (e) { db.close(); throw e; }
  };
  try { return make(); }
  catch (e) {
    if (!/^SQLITE_(CORRUPT|NOTADB)/.test(String((e as { code?: string }).code))) throw e;
    await dropDb(dataDir); // only an index of the files next to it
    return make();
  }
}

async function readIn(db: BetterSqlite3.Database, dir: string, name: string, info: { size: number; mtimeMs: number }) {
  const insert = db.prepare('INSERT INTO parts (file, id, pn, lcsc, data) VALUES (?, ?, ?, ?, ?)');
  const words = db.prepare('INSERT INTO words (rowid, t) VALUES (?, ?)');
  const note = db.prepare('INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?, ?, ?)');
  const at = () => new Date().toISOString();
  db.exec('BEGIN');
  try {
    forget(db, name);
    let parts = 0, skipped = 0;
    const stream = createReadStream(join(dir, name), { encoding: 'utf8' });
    for await (const row of READERS[extname(name).toLowerCase()]!(stream)) {
      const p = row && rowToPart(row);
      if (!p) { skipped++; continue; }
      const id = p.id.toLowerCase(), lcsc = p.lcscId?.toLowerCase();
      const { lastInsertRowid } = insert.run(name, id, p.partNumber.toLowerCase(), lcsc && lcsc !== id ? lcsc : null, JSON.stringify(p));
      words.run(lastInsertRowid, [p.id, p.partNumber, p.name, p.manufacturer, p.description, p.package, p.category, ...p.specs.map((s) => s.value)].join(' '));
      parts++;
    }
    const problem = !parts ? 'No parts found. The file needs a column called id or part_number.' : skipped ? `${skipped} ${skipped === 1 ? 'row was' : 'rows were'} skipped: no id or part_number, or not readable.` : null;
    note.run(name, info.size, info.mtimeMs, parts, problem, at());
    db.exec('COMMIT');
  } catch (e) {
    if (db.inTransaction) db.exec('ROLLBACK');
    forget(db, name);
    note.run(name, info.size, info.mtimeMs, 0, e instanceof Error ? e.message : String(e), at());
  }
}
function forget(db: BetterSqlite3.Database, name: string) {
  db.prepare('DELETE FROM words WHERE rowid IN (SELECT n FROM parts WHERE file = ?)').run(name);
  db.prepare('DELETE FROM parts WHERE file = ?').run(name);
  db.prepare('DELETE FROM files WHERE name = ?').run(name);
}

/** One change at a time per data folder */
const queue = new Map<string, Promise<unknown>>();
function inTurn<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const next = (queue.get(dataDir) ?? Promise.resolve()).then(fn, fn);
  queue.set(dataDir, next.catch(() => {}));
  return next;
}

/** Reads in files that are new or changed and forgets files that are gone. Returns how many files that was. */
export const syncLibrary = (dataDir: string): Promise<number> => inTurn(dataDir, async () => {
  const dir = folder(dataDir);
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => !n.startsWith('.') && READERS[extname(n).toLowerCase()]);
  if (!names.length && !(await exists(dbFile(dataDir)))) return 0;
  const db = await open(dataDir);
  try {
    const old = new Map((db.prepare('SELECT name, size, mtime FROM files').all() as { name: string; size: number; mtime: number }[]).map((f) => [f.name, f]));
    let changed = 0;
    for (const name of names) {
      const info = await stat(join(dir, name)).catch(() => null), was = old.get(name);
      if (!info?.isFile()) continue;
      old.delete(name);
      if (was && was.size === info.size && was.mtime === info.mtimeMs) continue;
      await readIn(db, dir, name, info);
      changed++;
    }
    for (const name of old.keys()) { db.transaction(() => forget(db, name))(); changed++; }
    return changed;
  } finally { db.close(); }
});

export async function libraryStatus(dataDir: string): Promise<LibraryStatus> {
  let files: { name: string; parts: number; problem: string | null; at: string }[] = [];
  if (await exists(dbFile(dataDir))) {
    const db = await open(dataDir);
    try { files = db.prepare('SELECT name, parts, problem, at FROM files ORDER BY name').all() as typeof files; } finally { db.close(); }
  }
  const parts = files.reduce((n, f) => n + f.parts, 0);
  return {
    installed: parts > 0, parts, updatedAt: files.map((f) => f.at).sort().at(-1) ?? null,
    sources: LIBRARY_SOURCES.map(({ id, label, description, sizeNote, file }) => ({ id, label, description, sizeNote, installed: files.some((f) => f.name === file && f.parts > 0) })),
    files: files.map(({ name, parts, problem }) => ({ name, parts, ...(problem && { problem }) })),
  };
}

const MAX_DOWNLOAD = 60_000_000;
export async function installLibrary(sourceId: string, dataDir: string): Promise<LibraryStatus> {
  const source = LIBRARY_SOURCES.find((s) => s.id === sourceId);
  if (!source) throw new AppError('not_found', `There is no part library called "${sourceId}". Choose one of: ${LIBRARY_SOURCES.map((s) => s.id).join(', ')}.`);
  const dir = folder(dataDir), target = join(dir, source.file), part = `${target}.part`;
  await mkdir(dir, { recursive: true });
  await inTurn(dataDir, async () => {
    try {
      const res = await fetch(source.url, { headers: { 'user-agent': 'putback' }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok || !res.body) throw new AppError('unavailable', `The part library could not be downloaded (error ${res.status}). Try again later.`);
      let size = 0, head = '';
      const check = new Transform({ transform(c: Buffer, _e, done) {
        size += c.length;
        if (size > MAX_DOWNLOAD) return done(new AppError('unavailable', 'The part library is much larger than expected, so the download was stopped.'));
        if (head.length < 200) head += c.toString('utf8');
        done(null, c);
      } });
      await pipeline(Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]), check, createWriteStream(part));
      if (!/^\uFEFF?"?lcsc"?,/.test(head)) throw new AppError('unavailable', 'The download was not the part list that was expected. The library was not changed.');
      await rename(part, target);
    } catch (e) {
      await rm(part, { force: true });
      if (e instanceof AppError) throw e;
      const code = (e as { code?: string }).code;
      if (code === 'ENOSPC' || code === 'EACCES' || code === 'EROFS') throw new AppError('unavailable', 'The part library could not be saved. Check the free space and permissions of the data folder.');
      throw new AppError('unavailable', 'The part library could not be downloaded. Check the internet connection and try again.');
    }
  });
  await syncLibrary(dataDir);
  const status = await libraryStatus(dataDir), file = status.files.find((f) => f.name === source.file);
  if (!file?.parts) throw new AppError('unavailable', `The part library was downloaded but could not be read. ${file?.problem ?? ''}`.trim());
  return status;
}

/** Deletes what installLibrary downloaded. Files the person put in the folder stay, and stay searchable. */
export async function removeLibrary(dataDir: string): Promise<LibraryStatus> {
  await inTurn(dataDir, async () => {
    for (const s of LIBRARY_SOURCES) await rm(join(folder(dataDir), s.file), { force: true });
    await dropDb(dataDir);
  });
  await syncLibrary(dataDir);
  return libraryStatus(dataDir);
}

const CHECK_EVERY = 10_000;
export async function createLibrary(ctx: AdapterContext): Promise<CatalogProvider> {
  const { dataDir, log } = ctx;
  await mkdir(folder(dataDir), { recursive: true });
  let checked = 0;
  const check = () => { checked = Date.now(); return syncLibrary(dataDir).catch((e: unknown) => { log.warn(`The offline library could not be read: ${e instanceof Error ? e.message : String(e)}`); }); };
  void check();

  /** Notices files dropped in while running. A big one is not waited for: the old contents answer meanwhile. */
  const ready = async () => {
    const work: Promise<unknown> = Date.now() - checked > CHECK_EVERY ? check() : queue.get(dataDir) ?? Promise.resolve();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work, new Promise((r) => { timer = setTimeout(r, 3000); })]);
    clearTimeout(timer);
    return exists(dbFile(dataDir));
  };
  const read = async (sql: string, ...args: (string | number)[]): Promise<CatalogPart[]> => {
    if (!(await ready())) return [];
    const db = await open(dataDir);
    try { return (db.prepare(sql).all(...args) as { data: string }[]).map((r) => JSON.parse(r.data) as CatalogPart); } finally { db.close(); }
  };
  return {
    async lookup(raw) {
      const id = raw.trim().toLowerCase();
      if (!id) return [];
      return read('SELECT data FROM parts WHERE id = ? OR pn = ? OR lcsc = ? ORDER BY id != ? LIMIT 20', id, id, id, id);
    },
    async search(q, limit) {
      const words = q.split(/\s+/).map((w) => w.replace(/"/g, '')).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 10);
      if (!words.length) return [];
      return read('SELECT p.data FROM words JOIN parts p ON p.n = words.rowid WHERE words MATCH ? ORDER BY rank LIMIT ?', words.map((w) => `"${w}"*`).join(' '), limit);
    },
  };
}
