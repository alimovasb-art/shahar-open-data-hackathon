// Re-key everything by SOATO (the official administrative classifier) instead of slugs.
// Runs after 01–03. Idempotent: files already keyed by SOATO are left alone.
//   geo/country.json              feature id = region SOATO ("1726"), slug kept in `slug`
//   geo/regions/<soato>.json      feature id = district SOATO ("1726262"), regionId = region SOATO
//   poi/<soato>.json              regionId / districtId = SOATO
//   footprints/<soato>.json       renamed only
//   stats/<soato>.json            Tashkent district figures, district id = SOATO
//   index.json                    region id = SOATO, file paths updated
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data');
const p = (f) => path.join(OUT, f);
const rd = (f) => JSON.parse(fs.readFileSync(p(f), 'utf8'));
const wr = (f, o) => fs.writeFileSync(p(f), JSON.stringify(o));
const exists = (f) => fs.existsSync(p(f));
const isSoato = (id) => /^\d{4,10}$/.test(String(id));

const country = rd('geo/country.json');
const regionSoato = {}; // slug -> soato
const districtSoato = {}; // slug -> soato (district slugs are unique only inside a region)

for (const f of country.features) {
  const pr = f.properties;
  if (!pr.soato) throw new Error(`region without SOATO: ${pr.id}`);
  if (!isSoato(pr.id)) { pr.slug = pr.id; pr.id = String(pr.soato); }
  regionSoato[pr.slug] = pr.id;
}
wr('geo/country.json', country);

const seen = new Set();
for (const r of country.features) {
  const { slug, id: rid } = r.properties;
  const from = `geo/regions/${slug}.json`, to = `geo/regions/${rid}.json`;
  const src = exists(from) ? from : to;
  const fc = rd(src);
  const map = (districtSoato[rid] = {});
  for (const f of fc.features) {
    const pr = f.properties;
    if (!isSoato(pr.id)) {
      if (!pr.soato) throw new Error(`district without SOATO: ${slug}/${pr.id}`);
      pr.slug = pr.id; pr.id = String(pr.soato);
    }
    if (!String(pr.id).startsWith(rid)) throw new Error(`${pr.id} is not inside region ${rid}`);
    if (seen.has(pr.id)) throw new Error(`duplicate SOATO ${pr.id}`);
    seen.add(pr.id);
    pr.regionId = rid;
    map[pr.slug] = pr.id;
  }
  wr(to, fc);
  if (src !== to) fs.rmSync(p(from));

  for (const dir of ['poi', 'footprints']) {
    const a = `${dir}/${slug}.json`, b = `${dir}/${rid}.json`;
    if (!exists(a) && !exists(b)) continue;
    const data = rd(exists(a) ? a : b);
    if (dir === 'poi') for (const f of data.features) {
      const pr = f.properties;
      pr.regionId = rid;
      if (pr.districtId && !isSoato(pr.districtId)) {
        const s = map[pr.districtId];
        if (!s) throw new Error(`poi ${pr.id}: unknown district ${pr.districtId}`);
        pr.districtId = s;
      }
    }
    wr(b, data);
    if (exists(a)) fs.rmSync(p(a));
  }
}

// Tashkent: the not-in-classifier New Tashkent outline and the district statistics
const tk = regionSoato['tashkent-city'] ?? '1726';
if (exists('geo/regions/tashkent-city.extra.json')) {
  const x = rd('geo/regions/tashkent-city.extra.json');
  for (const f of x.features) f.properties.regionId = tk;
  wr(`geo/regions/${tk}.extra.json`, x);
  fs.rmSync(p('geo/regions/tashkent-city.extra.json'));
}
if (exists('stats/tashkent-city.json')) {
  const s = rd('stats/tashkent-city.json');
  s.regionId = tk;
  for (const d of s.districts) if (!isSoato(d.id)) {
    const id = districtSoato[tk][d.id];
    if (!id) throw new Error(`stats: unknown district ${d.id}`);
    d.slug = d.id; d.id = id;
  }
  wr(`stats/${tk}.json`, s);
  fs.rmSync(p('stats/tashkent-city.json'));
}

// index.json
if (exists('index.json')) {
  const ix = rd('index.json');
  ix.keyedBy = 'SOATO';
  ix.files.tashkentStats = { path: `stats/${tk}.json`, bytes: fs.statSync(p(`stats/${tk}.json`)).size };
  if (exists(`geo/regions/${tk}.extra.json`)) ix.files.tashkentExtra = { path: `geo/regions/${tk}.extra.json`, bytes: fs.statSync(p(`geo/regions/${tk}.extra.json`)).size };
  for (const r of ix.regions) {
    if (!isSoato(r.id)) { r.slug = r.id; r.id = regionSoato[r.slug]; }
    const fix = (o) => { if (o?.path) o.path = o.path.replace(`/${r.slug}.json`, `/${r.id}.json`); };
    fix(r.files?.districts); fix(r.files?.poi); fix(r.files?.footprints);
  }
  wr('index.json', ix);
}

console.log(`SOATO ids: ${country.features.length} regions, ${seen.size} districts`);
