// Compress once at build time so a small server never has to.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const dir = 'dist/web/assets/';
for (const f of readdirSync(dir)) if (/\.(js|css|wasm)$/.test(f)) writeFileSync(`${dir}${f}.gz`, gzipSync(readFileSync(dir + f), { level: 9 }));
