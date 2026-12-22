import type { Store, StoreTx } from '../core/adapters.js';
import { AppError, type Allocation, type MapUnit, type Movement, type Part, type Project, type Reservation } from '../core/types.js';
import { isConnectionError } from './util.js';

export type Row = Record<string, unknown>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;
export type Dialect = 'sqlite' | 'postgres' | 'mysql';

/** The only thing each database has to provide. SQL is written with `?` placeholders. */
export interface SqlDriver {
  dialect: Dialect;
  /** The most `?` one statement may carry, where the database sets a low limit. */
  maxParams?: number;
  /** Runs fn on one connection between BEGIN and COMMIT; rolls back if it throws. Reads must see one consistent snapshot. */
  tx<T>(mode: 'read' | 'write', fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** The transaction was rolled back through no fault of its own (deadlock, serialization, busy) and can simply run again. */
  retryable(e: unknown): boolean;
  /** Turns a driver error into plain words, or returns it unchanged. */
  explain(e: unknown): unknown;
}

const TYPES: Record<Dialect, { id: string; text: string; at: string; int: string; seq: string; end: string }> = {
  sqlite: { id: 'TEXT', text: 'TEXT', at: 'TEXT', int: 'INTEGER', seq: 'INTEGER PRIMARY KEY AUTOINCREMENT', end: '' },
  postgres: { id: 'TEXT', text: 'TEXT', at: 'TEXT COLLATE "C"', int: 'BIGINT', seq: 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY', end: '' },
  mysql: { id: 'VARCHAR(191)', text: 'MEDIUMTEXT', at: 'VARCHAR(40)', int: 'BIGINT', seq: 'BIGINT AUTO_INCREMENT PRIMARY KEY', end: ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' },
};

/** Append only: never edit a migration that has shipped. MySQL cannot roll back DDL, so each must be safe to run twice. */
const MIGRATIONS: ((t: (typeof TYPES)[Dialect]) => string[])[] = [
  (t) => [
    `CREATE TABLE IF NOT EXISTS pb_parts (id ${t.id} NOT NULL PRIMARY KEY, name ${t.text} NOT NULL, category ${t.id} NOT NULL, part_number ${t.text} NOT NULL, shelf ${t.id} NOT NULL, bucket ${t.id} NOT NULL, quantity ${t.int} NOT NULL, low_at ${t.int} NOT NULL, created_at ${t.at} NOT NULL, updated_at ${t.at} NOT NULL, data ${t.text} NOT NULL)${t.end}`,
    `CREATE TABLE IF NOT EXISTS pb_projects (id ${t.id} NOT NULL PRIMARY KEY, name ${t.text} NOT NULL, status ${t.id} NOT NULL, created_at ${t.at} NOT NULL, updated_at ${t.at} NOT NULL, data ${t.text} NOT NULL)${t.end}`,
    `CREATE TABLE IF NOT EXISTS pb_allocations (id ${t.id} NOT NULL PRIMARY KEY, part_id ${t.id} NOT NULL, project_id ${t.id}, quantity ${t.int} NOT NULL, updated_at ${t.at} NOT NULL)${t.end}`,
    // seq is the order things were written in: the tiebreak for movements in the same millisecond
    `CREATE TABLE IF NOT EXISTS pb_movements (seq ${t.seq}, id ${t.id} NOT NULL, at ${t.at} NOT NULL, kind ${t.id} NOT NULL, part_id ${t.id} NOT NULL, part_name ${t.text} NOT NULL, project_id ${t.id}, project_name ${t.text}, quantity ${t.int} NOT NULL, actor ${t.text} NOT NULL, note ${t.text} NOT NULL)${t.end}`,
    'CREATE INDEX pb_allocations_part ON pb_allocations (part_id)',
    'CREATE INDEX pb_allocations_project ON pb_allocations (project_id)',
    'CREATE INDEX pb_movements_at ON pb_movements (at, seq)',
    'CREATE INDEX pb_movements_part ON pb_movements (part_id, at)',
    'CREATE INDEX pb_movements_project ON pb_movements (project_id, at)',
  ],
  (t) => [
    `CREATE TABLE IF NOT EXISTS pb_reservations (id ${t.id} NOT NULL PRIMARY KEY, part_id ${t.id} NOT NULL, project_id ${t.id} NOT NULL, quantity ${t.int} NOT NULL, actor ${t.text} NOT NULL, updated_at ${t.at} NOT NULL)${t.end}`,
    'CREATE INDEX pb_reservations_part ON pb_reservations (part_id)',
    'CREATE INDEX pb_reservations_project ON pb_reservations (project_id)',
  ],
  (t) => [`CREATE TABLE IF NOT EXISTS pb_map_units (id ${t.id} NOT NULL PRIMARY KEY, created_at ${t.at} NOT NULL, data ${t.text} NOT NULL)${t.end}`],
];

const COLUMNS = {
  pb_parts: ['id', 'name', 'category', 'part_number', 'shelf', 'bucket', 'quantity', 'low_at', 'created_at', 'updated_at', 'data'],
  pb_projects: ['id', 'name', 'status', 'created_at', 'updated_at', 'data'],
  pb_allocations: ['id', 'part_id', 'project_id', 'quantity', 'updated_at'],
  pb_reservations: ['id', 'part_id', 'project_id', 'quantity', 'actor', 'updated_at'],
  pb_map_units: ['id', 'created_at', 'data'],
  pb_movements: ['id', 'at', 'kind', 'part_id', 'part_name', 'project_id', 'project_name', 'quantity', 'actor', 'note'],
} as const;
type Table = keyof typeof COLUMNS;
const BATCH = 200;

/* Columns hold what queries and people poking around in the database need; everything else is JSON in `data`. */
const partRow = ({ id, name, category, partNumber, shelf, bucket, quantity, lowAt, createdAt, updatedAt, ...rest }: Part) => [id, name, category, partNumber, shelf, bucket, quantity, lowAt, createdAt, updatedAt, JSON.stringify(rest)];
const toPart = (r: Row): Part => ({ ...JSON.parse(r.data as string), id: r.id, name: r.name, category: r.category, partNumber: r.part_number, shelf: r.shelf, bucket: r.bucket, quantity: Number(r.quantity), lowAt: Number(r.low_at), createdAt: r.created_at, updatedAt: r.updated_at });
const projectRow = ({ id, name, status, createdAt, updatedAt, ...rest }: Project) => [id, name, status, createdAt, updatedAt, JSON.stringify(rest)];
const toProject = (r: Row): Project => ({ ...JSON.parse(r.data as string), id: r.id, name: r.name, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at });
const mapRow = ({ id, createdAt, ...rest }: MapUnit) => [id, createdAt, JSON.stringify(rest)];
const toMapUnit = (r: Row): MapUnit => ({ ...JSON.parse(r.data as string), id: r.id, createdAt: r.created_at });
const toAllocation = (r: Row) => ({ id: r.id, partId: r.part_id, projectId: r.project_id, quantity: Number(r.quantity), updatedAt: r.updated_at }) as Allocation;
const toReservation = (r: Row) => ({ id: r.id, partId: r.part_id, projectId: r.project_id, quantity: Number(r.quantity), actor: r.actor, updatedAt: r.updated_at }) as Reservation;
const toMovement = (r: Row) => ({ id: r.id, at: r.at, kind: r.kind, partId: r.part_id, partName: r.part_name, projectId: r.project_id, projectName: r.project_name, quantity: Number(r.quantity), actor: r.actor, note: r.note }) as Movement;

class SqlTx implements StoreTx {
  /** Writes to one table are held back and sent together, so a restore over the internet is not one round trip per row. */
  private pending: { table: Table; rows: unknown[][] } | null = null;
  constructor(private q: Query, private dialect: Dialect, private maxParams = Infinity) {}

  private async write(table: Table, row: unknown[]) {
    const p = this.pending;
    // One statement may not touch the same id twice
    if (p && (p.table !== table || p.rows.length >= Math.min(BATCH, Math.floor(this.maxParams / COLUMNS[table].length)) || (table !== 'pb_movements' && p.rows.some((r) => r[0] === row[0])))) await this.flush();
    (this.pending ??= { table, rows: [] }).rows.push(row);
  }
  async flush() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    const cols = COLUMNS[p.table];
    const values = p.rows.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
    const set = cols.slice(1);
    const upsert = p.table === 'pb_movements' ? ''
      : this.dialect === 'mysql' ? ` ON DUPLICATE KEY UPDATE ${set.map((c) => `${c} = VALUES(${c})`).join(', ')}`
        : ` ON CONFLICT (id) DO UPDATE SET ${set.map((c) => `${c} = excluded.${c}`).join(', ')}`;
    await this.q(`INSERT INTO ${p.table} (${cols.join(', ')}) VALUES ${values}${upsert}`, p.rows.flat());
  }
  private async run(sql: string, params: unknown[] = []) { await this.flush(); return this.q(sql, params); }

  async listParts() { return (await this.run('SELECT * FROM pb_parts ORDER BY created_at, id')).map(toPart); }
  async getPart(id: string, opts: { lock?: boolean } = {}) {
    const [r] = await this.run(`SELECT * FROM pb_parts WHERE id = ?${opts.lock && this.dialect !== 'sqlite' ? ' FOR UPDATE' : ''}`, [id]);
    return r ? toPart(r) : null;
  }
  putPart(p: Part) { return this.write('pb_parts', partRow(p)); }
  async deletePart(id: string) { await this.run('DELETE FROM pb_parts WHERE id = ?', [id]); }

  async listProjects() { return (await this.run('SELECT * FROM pb_projects ORDER BY created_at, id')).map(toProject); }
  async getProject(id: string) { const [r] = await this.run('SELECT * FROM pb_projects WHERE id = ?', [id]); return r ? toProject(r) : null; }
  putProject(p: Project) { return this.write('pb_projects', projectRow(p)); }
  async deleteProject(id: string) { await this.run('DELETE FROM pb_projects WHERE id = ?', [id]); }

  private where(f: { partId?: string; projectId?: string | null }) {
    const sql: string[] = [], params: unknown[] = [];
    if (f.partId !== undefined) { sql.push('part_id = ?'); params.push(f.partId); }
    if (f.projectId === null) sql.push('project_id IS NULL');
    else if (f.projectId !== undefined) { sql.push('project_id = ?'); params.push(f.projectId); }
    return { sql: sql.length ? ` WHERE ${sql.join(' AND ')}` : '', params };
  }
  async listAllocations(f: { partId?: string; projectId?: string | null } = {}) {
    const w = this.where(f);
    return (await this.run(`SELECT * FROM pb_allocations${w.sql} ORDER BY updated_at, id`, w.params)).map(toAllocation);
  }
  putAllocation(a: Allocation) { return this.write('pb_allocations', [a.id, a.partId, a.projectId, a.quantity, a.updatedAt]); }
  async deleteAllocation(id: string) { await this.run('DELETE FROM pb_allocations WHERE id = ?', [id]); }

  async listReservations(f: { partId?: string; projectId?: string } = {}) {
    const w = this.where(f);
    return (await this.run(`SELECT * FROM pb_reservations${w.sql} ORDER BY updated_at, id`, w.params)).map(toReservation);
  }
  putReservation(r: Reservation) { return this.write('pb_reservations', [r.id, r.partId, r.projectId, r.quantity, r.actor, r.updatedAt]); }
  async deleteReservation(id: string) { await this.run('DELETE FROM pb_reservations WHERE id = ?', [id]); }

  async listMapUnits() { return (await this.run('SELECT * FROM pb_map_units ORDER BY created_at, id')).map(toMapUnit); }
  putMapUnit(u: MapUnit) { return this.write('pb_map_units', mapRow(u)); }
  async deleteMapUnit(id: string) { await this.run('DELETE FROM pb_map_units WHERE id = ?', [id]); }

  addMovement(m: Movement) { return this.write('pb_movements', [m.id, m.at, m.kind, m.partId, m.partName, m.projectId, m.projectName, m.quantity, m.actor, m.note]); }
  async listMovements(f: { partId?: string; projectId?: string; limit?: number } = {}) {
    const w = this.where({ partId: f.partId || undefined, projectId: f.projectId || undefined });
    // Not a placeholder: drivers bind numbers as doubles, which LIMIT rejects on some servers
    const limit = Math.max(0, Math.trunc(Number(f.limit ?? 50)) || 0);
    return (await this.run(`SELECT * FROM pb_movements${w.sql} ORDER BY at DESC, seq DESC LIMIT ${limit}`, w.params)).map(toMovement);
  }

  async clear() { for (const t of Object.keys(COLUMNS)) await this.run(`DELETE FROM ${t}`); }
}

export class SqlStore implements Store {
  constructor(private driver: SqlDriver) {}

  async init() {
    const { dialect } = this.driver;
    // An up-to-date database needs no schema rights and no write lock
    const seen = await this.driver.tx('read', async (q) => Number((await q('SELECT version FROM pb_meta WHERE id = 1'))[0]?.version)).catch((e) => { if (isConnectionError(e)) throw this.driver.explain(e); return NaN; });
    if (seen === MIGRATIONS.length) return;
    await this.setup(() => this.driver.tx('write', async (q) => {
      // Two copies starting at once must not both migrate. MySQL commits on every DDL statement, so it needs a lock outside the transaction.
      if (dialect === 'postgres') await q('SELECT pg_advisory_xact_lock(84808480)');
      if (dialect === 'mysql') await q("SELECT GET_LOCK('putback_schema', 30)");
      try {
        const t = TYPES[dialect];
        await q(`CREATE TABLE IF NOT EXISTS pb_meta (id ${t.int} NOT NULL PRIMARY KEY, version ${t.int} NOT NULL)${t.end}`);
        await q(dialect === 'mysql' ? 'INSERT IGNORE INTO pb_meta (id, version) VALUES (1, 0)' : 'INSERT INTO pb_meta (id, version) VALUES (1, 0) ON CONFLICT (id) DO NOTHING');
        const version = Number((await q('SELECT version FROM pb_meta WHERE id = 1'))[0]?.version);
        if (version > MIGRATIONS.length) throw new AppError('unavailable', `This database was upgraded by a newer putback (format ${version}, this version knows ${MIGRATIONS.length}). Update putback, or point it at another database.`);
        for (let v = version; v < MIGRATIONS.length; v++) {
          for (const sql of MIGRATIONS[v]!(t)) {
            try { await q(sql); } catch (e) { if ((e as { code?: string }).code !== 'ER_DUP_KEYNAME') throw e; }
          }
          await q('UPDATE pb_meta SET version = ? WHERE id = 1', [v + 1]);
        }
      } finally {
        if (dialect === 'mysql') await q("SELECT RELEASE_LOCK('putback_schema')").catch(() => {});
      }
    }));
  }

  close() { return this.driver.close(); }
  ping() { return this.setup(() => this.driver.tx('read', async (q) => { await q('SELECT 1 AS ok'); })); }

  tx<T>(fn: (t: StoreTx) => Promise<T>, opts: { readonly?: boolean } = {}): Promise<T> {
    const { driver } = this;
    return this.attempt(() => driver.tx(opts.readonly ? 'read' : 'write', async (q) => {
      // One writer at a time across every putback process. Rules such as "project names are unique" and "no parts left
      // in a deleted project" span rows, so locking single rows would not be enough. SQLite's BEGIN IMMEDIATE does the same.
      if (!opts.readonly && driver.dialect !== 'sqlite') await q('SELECT version FROM pb_meta WHERE id = 1 FOR UPDATE');
      const t = new SqlTx(q, driver.dialect, driver.maxParams);
      const out = await fn(t);
      await t.flush();
      return out;
    }));
  }

  /** While connecting, whatever goes wrong is about the settings: always answer in a form the setup screen can show. */
  private setup(run: () => Promise<void>) {
    return this.attempt(run).catch((e) => { throw e instanceof AppError ? e : new AppError('unavailable', `The database refused: ${(e as Error)?.message ?? e}`); });
  }
  private async attempt<T>(run: () => Promise<T>): Promise<T> {
    for (let n = 1; ; n++) {
      try { return await run(); } catch (e) {
        if (e instanceof AppError || n >= 12 || !this.driver.retryable(e)) throw this.driver.explain(e);
        await new Promise((r) => setTimeout(r, Math.random() * Math.min(1000, 20 * 2 ** n)));
      }
    }
  }
}
