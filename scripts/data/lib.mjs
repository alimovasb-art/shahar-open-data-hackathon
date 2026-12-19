import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CACHE = path.join(HERE, '.cache');
export const OUT = path.resolve(HERE, '../../public/data');
export const RAW = path.resolve(HERE, '../../../prototype/data');
fs.mkdirSync(CACHE, { recursive: true });
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Cached Overpass query. Returns parsed JSON. */
export async function overpass(name, query) {
  const file = path.join(CACHE, name + '.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 24; attempt++) {
    const url = MIRRORS[attempt % MIRRORS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'shahar-data/0.1', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(420000) });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) {
        const j = JSON.parse(text);
        if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
        fs.writeFileSync(file, text);
        return j;
      }
      console.error(`[overpass ${name}] ${url} -> ${res.status} ${text.slice(0, 80).replace(/\s+/g, ' ')}`);
    } catch (e) { console.error(`[overpass ${name}] ${url} -> ${e.message}`); }
    await sleep(5000 + Math.min(attempt, 6) * 5000);
  }
  throw new Error('overpass failed: ' + name);
}
export const round5 = (n) => Math.round(n * 1e5) / 1e5;
export function roundCoords(c) { return typeof c[0] === 'number' ? [round5(c[0]), round5(c[1])] : c.map(roundCoords); }
export function writeJson(rel, obj) {
  const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj)); return fs.statSync(f).size;
}
export function readCsv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const rows = text.split(/\r?\n/).filter(Boolean).map((l) => l.split(','));
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
