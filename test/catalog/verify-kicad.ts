/**
 * Run by hand after changing the KiCad mapping: npx tsx test/catalog/verify-kicad.ts
 * Asks the GitHub mirror for every file the mapping can name and writes the ones that exist (STEP and WRL)
 * to test/fixtures/kicad-verified.txt, which the offline test compares with. Behind a proxy, set NODE_USE_ENV_PROXY=1.
 */
import { writeFileSync } from 'node:fs';
import { allKicadFiles } from '../../src/models/kicad-map.js';

const base = 'https://raw.githubusercontent.com/KiCad/kicad-packages3D/master/';
const names = allKicadFiles().sort(), good: string[] = [], bad: string[] = [];
const status = async (url: string) => {
  for (let i = 0; ; i++) try { return (await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) })).status; } catch (e) { if (i === 3) throw e; }
};
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let i = next++; i < names.length; i = next++) {
    const codes = [await status(`${base}${encodeURI(names[i]!)}.step`), await status(`${base}${encodeURI(names[i]!)}.wrl`)];
    if (codes.every((c) => c === 200)) good.push(names[i]!); else bad.push(`${names[i]} ${codes.join(' ')}`);
  }
}));
writeFileSync(new URL('../fixtures/kicad-verified.txt', import.meta.url), `# Files that answered 200 (both .step and .wrl) at ${base}\n# Written by test/catalog/verify-kicad.ts on ${new Date().toISOString().slice(0, 10)}\n${good.sort().join('\n')}\n`);
console.log(`${good.length} of ${names.length} exist`);
if (bad.length) { console.log(bad.join('\n')); process.exitCode = 1; }
