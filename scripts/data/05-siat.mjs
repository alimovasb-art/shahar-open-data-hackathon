// Official regional statistics from the open API of the National Statistics Committee
// of Uzbekistan (SIAT, https://siat.stat.uz, licence CC BY 4.0).
//
// Downloads a fixed list of datasets and writes public/data/stats/indicators.json:
//   meta[key]   — SIAT id, citation URL, title, unit, levels covered
//   values[key] — { soato: { year: number } }
//
// Every number is copied from the published table. The only arithmetic is a unit
// conversion where stated ("thousand persons" -> persons). Nothing is interpolated,
// and a dataset without rows for all 14 regions is left out and listed in the report.
//
// Raw downloads are cached in .cache/siat/. Run with --refresh to download again.
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, OUT, writeJson } from './lib.mjs';

const API = 'https://api.siat.stat.uz';
const DIR = path.join(CACHE, 'siat');
const REFRESH = process.argv.includes('--refresh');
const FIRST_YEAR = 2015; // earlier years are dropped to keep the file small
const UA = { 'User-Agent': 'shahar-data/0.1' };
fs.mkdirSync(DIR, { recursive: true });

const PERSONS = { ru: 'человек', uz: 'kishi', en: 'persons' };
const FROM_THOUSAND_PERSONS = 'converted from thousand persons (published value × 1000)';

// key -> dataset. Options:
//   scale    multiply the published value (used for "thousand ..." units)
//   unit     unit after conversion; without it the unit is read from the dataset metadata
//   note     shown next to the source in the UI
//   period   'q4' = quarterly cumulative table, the Q4 column is taken as the year
//   additive true when the regions are expected to add up to the country (used in the report)
const DATASETS = [
  { key: 'pop', id: 246, scale: 1000, unit: PERSONS, note: FROM_THOUSAND_PERSONS + '; at the beginning of the year', additive: true },
  { key: 'popUrban', id: 248, scale: 1000, unit: PERSONS, note: FROM_THOUSAND_PERSONS + '; at the beginning of the year', additive: true },
  { key: 'naturalIncrease', id: 237, additive: true },
  { key: 'arrivals', id: 238, note: 'region and district rows include moves inside the country, so they do not add up to the country row' },
  { key: 'departures', id: 239, note: 'region and district rows include moves inside the country, so they do not add up to the country row' },
  { key: 'birthRate', id: 241 },
  { key: 'deathRate', id: 229 },
  { key: 'age0_2', id: 561, additive: true },
  { key: 'age3_5', id: 2838, additive: true },
  { key: 'age6_7', id: 589, additive: true },
  { key: 'age8_15', id: 600, additive: true },
  { key: 'age16_17', id: 607, additive: true },
  { key: 'age65p', id: 1191, additive: true },
  { key: 'householdSize', id: 1325, note: 'average number of people per household' },
  { key: 'medianAge', id: 4697, note: 'SIAT publishes the average (mean) age of the population, not the median' },
  { key: 'schools', id: 829, additive: true },
  { key: 'pupils', id: 1440, additive: true },
  { key: 'preschools', id: 1409, additive: true },
  { key: 'preschoolKids', id: 1413, additive: true },
  { key: 'preschoolSeats', id: 1420, additive: true },
  { key: 'preschoolCoverage', id: 767, note: 'children aged 3–6, at the end of the year' },
  { key: 'doctors', id: 2846, additive: true },
  { key: 'doctorsPer10k', id: 3193 },
  { key: 'beds', id: 1432, scale: 1000, unit: { ru: 'единиц', uz: 'birlik', en: 'units' }, note: 'converted from thousand units (published value × 1000)', additive: true },
  { key: 'bedsPer10k', id: 3194 },
  { key: 'clinics', id: 1364, additive: true },
  { key: 'clinicCapacityPer10k', id: 3186 },
  { key: 'housingCommissioned', id: 1995, period: 'q4', note: 'quarterly table is cumulative from the start of the year; the Q4 column is the annual total', additive: true },
  { key: 'housingStock', id: 1244, additive: true },
  { key: 'housingPerCapita', id: 3198 },
  { key: 'waterSupplyPct', id: 2631, note: 'share of apartments (houses) supplied with drinking water' },
  { key: 'gasSupplyPct', id: 1243, note: 'share of apartments (houses) supplied with natural gas' },
  { key: 'sewerPct', id: 1242, note: 'share of apartments (houses) connected to sewerage' },
  { key: 'unemploymentRate', id: 1875 },
  { key: 'unemployed', id: 1313, scale: 1000, unit: PERSONS, note: FROM_THOUSAND_PERSONS, additive: true },
  { key: 'avgWage', id: 500, note: 'average monthly nominal accrued wage, annual' },
  { key: 'povertyRate', id: 3495 },
  { key: 'grpPerCapita', id: 660 },
  { key: 'investPerCapita', id: 1328 },
  { key: 'emissions', id: 1569, note: 'reported by organisations with stationary sources of air pollution', additive: true },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Download a file once and keep it in the cache. Returns the text, or null on failure. */
async function cached(name, url) {
  const file = path.join(DIR, name);
  if (!REFRESH && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      fs.writeFileSync(file, text);
      await sleep(400); // be polite to the server
      return text;
    } catch (e) {
      console.error(`[siat] ${url} -> ${e.message}`);
      await sleep(2000 * (attempt + 1));
    }
  }
  return null;
}

/** CSV parser that understands quoted fields (area names may contain commas). */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Flatten the catalog tree into id -> node, to read the official titles. */
function indexCatalog(tree) {
  const byId = new Map();
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    if (n.id != null && !(n.children && n.children.length)) byId.set(Number(n.id), n);
    walk(n.children || []);
  };
  walk(tree);
  return byId;
}

const levelOf = (code) => (code === '1700' ? 'country' : /^17\d\d$/.test(code) ? 'region' : /^17\d{5}$/.test(code) ? 'district' : null);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Pick one metadata field (matched on its Russian label) in three languages. */
function metaField(metadata, pattern) {
  const m = metadata.find((x) => pattern.test(x.name_ru || ''));
  return m ? { ru: clean(m.value_ru), uz: clean(m.value_uz), en: clean(m.value_en) } : null;
}

// --- main ---------------------------------------------------------------------------------

const country = JSON.parse(fs.readFileSync(path.join(OUT, 'geo/country.json'), 'utf8'));
const REGIONS = country.features.map((f) => String(f.properties.id));
const mapDistricts = new Set();
for (const r of REGIONS) {
  const g = JSON.parse(fs.readFileSync(path.join(OUT, `geo/regions/${r}.json`), 'utf8'));
  for (const f of g.features) mapDistricts.add(String(f.properties.id));
}

const catalogText = await cached('catalog.json', `${API}/sdmx/json/`);
const catalog = catalogText ? indexCatalog(JSON.parse(catalogText)) : new Map();

const meta = {}, values = {}, report = [], skipped = [];

for (const ds of DATASETS) {
  const csvText = await cached(`${ds.id}.csv`, `${API}/media/uploads/sdmx/sdmx_data_${ds.id}.csv`);
  const jsonText = await cached(`${ds.id}.json`, `${API}/media/uploads/sdmx/sdmx_data_${ds.id}.json`);
  if (!csvText || !jsonText) { skipped.push(`${ds.key} (${ds.id}): download failed`); continue; }

  const rows = parseCsv(csvText);
  const head = rows.shift();
  const codeCol = head.indexOf('Code');
  // Year columns are found by name, because some tables list them out of order or
  // carry a stray trailing column. Quarterly tables use "2025-Q4".
  const yearCols = [];
  head.forEach((h, i) => {
    const m = ds.period === 'q4' ? /^(\d{4})-Q4$/.exec(h.trim()) : /^(\d{4})$/.exec(h.trim());
    if (m && Number(m[1]) >= FIRST_YEAR) yearCols.push([m[1], i]);
  });
  if (codeCol < 0 || !yearCols.length) { skipped.push(`${ds.key} (${ds.id}): unexpected table layout`); continue; }

  const scale = ds.scale || 1;
  const out = {};
  let zeros = 0;
  for (const r of rows) {
    const code = clean(r[codeCol]);
    if (!levelOf(code)) continue; // settlements below district level are not mapped
    const series = {};
    for (const [year, i] of yearCols) {
      const raw = clean(r[i]);
      if (raw === '') continue;
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      // SIAT fills cells it has no figure for with 0 (years before a district existed,
      // years not yet published), so an exact zero is treated as "no data".
      if (n === 0) { zeros++; continue; }
      // Converted counts are whole numbers; everything else keeps two decimals, which is
      // enough for every table and removes floating-point tails such as 29684.769546278345.
      series[year] = scale !== 1 ? Math.round(n * scale) : Math.round(n * 100) / 100;
    }
    if (Object.keys(series).length) out[code] = series;
  }

  const regionsWithData = REGIONS.filter((r) => out[r]);
  if (!out['1700'] || regionsWithData.length < REGIONS.length) {
    skipped.push(`${ds.key} (${ds.id}): no regional rows (country ${out['1700'] ? 'yes' : 'no'}, regions ${regionsWithData.length}/${REGIONS.length})`);
    continue;
  }

  const md = JSON.parse(jsonText)[0].metadata || [];
  const cat = catalog.get(ds.id);
  const name = metaField(md, /^Имя индикатора/);
  const title = {
    ru: clean(cat?.name_ru) || name?.ru || '',
    uz: clean(cat?.name_uz) || name?.uz || '',
    en: clean(cat?.name_en) || name?.en || '',
  };
  const publishedUnit = metaField(md, /^Единица измерения/);
  const updated = md.filter((x) => /^Дата последнего изменения/.test(x.name_ru || '')).map((x) => x.value_ru).sort().pop();
  const districts = Object.keys(out).filter((c) => levelOf(c) === 'district');
  const levels = ['country', 'region', ...(districts.length ? ['district'] : [])];
  const years = [...new Set(Object.values(out).flatMap((s) => Object.keys(s)))].sort();
  const latest = years[years.length - 1];

  meta[ds.key] = {
    siatId: ds.id,
    url: `https://siat.stat.uz/data/${ds.id}/`,
    code: cat?.code || metaField(md, /^Идентификационный номер/)?.ru,
    title,
    unit: ds.unit || publishedUnit || { ru: '', uz: '', en: '' },
    ...(ds.unit && publishedUnit ? { publishedUnit } : {}),
    ...(ds.note ? { note: ds.note } : {}),
    period: ds.period === 'q4' ? 'Q4 cumulative' : 'annual',
    levels,
    years: [years[0], latest],
    ...(updated ? { updated } : {}),
  };
  values[ds.key] = out;

  // Coverage line. For additive indicators also compare the regions' sum with the country row.
  const regLatest = REGIONS.filter((r) => out[r][latest] != null);
  let sumNote = '';
  if (ds.additive && out['1700'][latest] != null && regLatest.length === REGIONS.length) {
    const sum = REGIONS.reduce((a, r) => a + out[r][latest], 0);
    sumNote = `  Σregions/country=${(sum / out['1700'][latest]).toFixed(4)}`;
  }
  report.push(
    `${ds.key.padEnd(21)} id ${String(ds.id).padEnd(5)} ${years[0]}–${latest}  regions ${String(regLatest.length).padStart(2)}/${REGIONS.length}` +
    `  districts ${String(districts.length).padStart(3)} (on map ${String(districts.filter((d) => mapDistricts.has(d)).length).padStart(3)}/${mapDistricts.size},` +
    ` Tashkent city ${String(districts.filter((d) => d.startsWith('1726')).length).padStart(2)})  zero cells dropped ${String(zeros).padStart(4)}${sumNote}`
  );
}

const size = writeJson('stats/indicators.json', {
  generatedAt: new Date().toISOString(),
  licence: 'CC BY 4.0, Национальный комитет по статистике Республики Узбекистан (SIAT)',
  source: 'https://siat.stat.uz',
  meta,
  values,
});

const text = [
  `SIAT indicators — ${Object.keys(values).length} datasets, years ${FIRST_YEAR}+, ${(size / 1024).toFixed(0)} KB`,
  'latest year = last year with any figure; regions = regions with a figure in that year',
  '',
  ...report,
  '',
  skipped.length ? 'Left out:' : 'Nothing left out.',
  ...skipped.map((s) => '  ' + s),
].join('\n');
fs.writeFileSync(path.join(DIR, 'report.txt'), text + '\n');
console.log(text);
