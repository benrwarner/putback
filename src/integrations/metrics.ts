import type { PartView, Summary } from '../core/types.js';

/** Only parts that need attention get their own series, so 5,000 parts do not become 5,000 series. */
const MAX_PARTS = 100;

type Labels = Record<string, string>;
const label = (v: string) => v.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('"', '\\"');

/** Prometheus text format 0.0.4. Serve it as `text/plain; version=0.0.4; charset=utf-8`. */
export function renderMetrics(s: Summary, parts: PartView[]): string {
  const out: string[] = [];
  const gauge = (name: string, help: string, rows: [Labels, number][]) => {
    if (!rows.length) return;
    out.push(`# HELP putback_${name} ${help}`, `# TYPE putback_${name} gauge`);
    for (const [labels, value] of rows) {
      const l = Object.entries(labels).map(([k, v]) => `${k}="${label(v)}"`).join(',');
      out.push(`putback_${name}${l ? `{${l}}` : ''} ${value}`);
    }
  };
  gauge('part_types', 'Different parts in the inventory', [[{}, s.partTypes]]);
  gauge('parts_owned', 'Units owned, wherever they are', [[{}, s.units]]);
  gauge('parts_available', 'Units in their drawer and not reserved', [[{}, s.available]]);
  gauge('parts_reserved', 'Units in their drawer, held for a project', [[{}, s.reserved]]);
  gauge('parts_in_projects', 'Units used in projects', [[{}, s.inProjects]]);
  gauge('parts_on_bench', 'Units taken without a project', [[{}, s.onBench]]);
  gauge('parts_low', 'Different parts running low', [[{}, s.low]]);
  gauge('parts_out', 'Different parts with none available', [[{}, s.out]]);
  gauge('projects', 'Projects', [[{}, s.projects]]);
  gauge('projects_active', 'Projects being worked on', [[{}, s.activeProjects]]);
  gauge('category_parts_owned', 'Units owned per category', s.byCategory.map((c) => [{ category: c.category }, c.units]));
  gauge('category_parts_available', 'Units in their drawer per category', s.byCategory.map((c) => [{ category: c.category }, c.available]));
  const short = parts.filter((p) => p.status !== 'ok').sort((a, b) => a.available - b.available || (a.id < b.id ? -1 : 1)).slice(0, MAX_PARTS);
  gauge('part_available', `Units in the drawer, only for parts that are low or out (at most ${MAX_PARTS})`, short.map((p) => [{ id: p.id, name: p.name, shelf: p.shelf, bucket: p.bucket }, p.available]));
  return `${out.join('\n')}\n`;
}
