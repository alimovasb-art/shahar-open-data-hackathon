// Facility-level data layer for Tashkent city (SOATO 1726).
// Run: node scripts/data/facilities/build.mjs   (add --refresh to re-download)
//
// Real data only. Sources are official open datasets on data.egov.uz plus the
// hand-transcribed aggregates in aggregates.json. Fields nobody publishes stay null.
// Output: public/data/facilities/1726.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache');
const DATA = path.resolve(HERE, '../../../public/data');
const REGION = '1726';
const UA = 'open-data-hackathon/0.1';
const REFRESH = process.argv.includes('--refresh');
fs.mkdirSync(CACHE, { recursive: true });

// --- data.egov.uz datasets -------------------------------------------------
const EGOV = {
  statePreschools: { id: '6107f0572a2e256d868e8766', code: '1-017-0006' },
  nonStatePreschools: { id: '6107f0922a2e256d868e8768', code: '1-017-0007' },
  agencySchools: { id: '6110c574db32b99538e08180', code: '3-006-0006' },
  agencySchoolCapacity: { id: '6110d576db32b99538e081a9', code: '3-006-0026' },
};

async function cached(name, url) {
  const file = path.join(CACHE, name + '.json');
  if (!REFRESH && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  const text = await res.text();
  JSON.parse(text);
  fs.writeFileSync(file, text);
  await new Promise((r) => setTimeout(r, 1000)); // be polite to the portal
  return JSON.parse(text);
}
const egovMeta = async (d) => (await cached(`meta_${d.code}`, `https://data.egov.uz/apiClient/Main/GetById?id=${d.id}`)).result;
const egovRows = (d) => cached(`data_${d.code}`, `https://data.egov.uz/apiData/MainData/GetByFile?id=${d.id}&fileType=1&tableType=2`);

// --- geometry helpers ------------------------------------------------------
const geo = JSON.parse(fs.readFileSync(path.join(DATA, `geo/regions/${REGION}.json`), 'utf8'));
const districts = geo.features.map((f) => ({
  soato: String(f.properties.id), slug: f.properties.slug, name: f.properties.name,
  polys: f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates,
}));
const slugToSoato = Object.fromEntries(districts.map((d) => [d.slug, d.soato]));
function inPoly(pt, poly) {
  let inside = false;
  for (const ring of poly) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const districtOf = (pt) => districts.find((d) => d.polys.some((p) => inPoly(pt, p)))?.soato ?? null;
/** The registries mix up the latitude/longitude columns. Returns [lon, lat] inside the city, or null. */
function cityPoint(a, b) {
  const x = Number(a), y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  for (const pt of [[x, y], [y, x]]) { const d = districtOf(pt); if (d) return { pt, districtId: d }; }
  return null;
}
function metres(a, b) {
  const k = Math.PI / 180, dLat = (b[1] - a[1]) * k, dLon = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k);
  return Math.sqrt(dLat * dLat + dLon * dLon) * 6371000;
}
const round5 = (n) => Math.round(n * 1e5) / 1e5;

// --- map POIs --------------------------------------------------------------
const poi = JSON.parse(fs.readFileSync(path.join(DATA, `poi/${REGION}.json`), 'utf8')).features.map((f) => {
  const p = f.properties, names = Object.values(p.name || {}).join(' | ');
  const m = String(p.ref || '').match(/\d+/) || names.match(/(?:№|#|N\s?)\s*(\d{1,3})\b/) || names.match(/\b(\d{1,3})\s*-?\s*(?:chi|son|сон|DMTT|MTT|ДМТТ|МТТ|bolalar|bog)/i);
  return { id: p.id, kind: p.kind, districtId: String(p.districtId), names, number: m ? String(Number(m[1] ?? m[0])) : null, nums: (names.match(/\d{1,3}(?!\d)/g) || []).map((n) => String(Number(n))), pt: f.geometry.coordinates };
});
const used = new Set();
function match(kind, item, { numberRadius, coordRadius }) {
  const cands = poi.filter((p) => p.kind === kind && !used.has(p.id)).map((p) => ({ p, d: metres(p.pt, item.coords) })).sort((a, b) => a.d - b.d);
  if (item.number) {
    // same number, same district, and close enough that it cannot be another facility with that number
    const same = cands.filter((c) => c.p.number === item.number && c.p.districtId === item.districtId && c.d <= numberRadius);
    if (same.length === 1) { used.add(same[0].p.id); return { poiId: same[0].p.id, match: 'ref+district' }; }
    // fallback: the number appears anywhere in the POI name and the point is within 150 m
    const close = cands.filter((c) => c.p.nums.includes(item.number) && c.d <= 150);
    if (close.length === 1) { used.add(close[0].p.id); return { poiId: close[0].p.id, match: close[0].p.districtId === item.districtId ? 'ref+district' : 'coords' }; }
    return null; // a numbered facility is never matched by coordinates alone
  }
  const near = cands.filter((c) => c.d <= coordRadius);
  // coordinates only when exactly one un-numbered candidate is within range
  if (near.length === 1 && !near[0].p.number) { used.add(near[0].p.id); return { poiId: near[0].p.id, match: 'coords' }; }
  return null;
}

// --- build -----------------------------------------------------------------
const metas = {};
for (const [k, d] of Object.entries(EGOV)) metas[k] = await egovMeta(d);
const src = (id, key, title) => ({
  id, title, publisher: metas[key].orgName.rusText, url: `https://data.egov.uz/data/${EGOV[key].id}`,
  asOf: (metas[key].updateDate || metas[key].lastUpdate || '').slice(0, 10) || null, datasetCode: EGOV[key].code, licence: null,
});
const listMeta = JSON.parse(fs.existsSync(path.join(CACHE, 'updates.json')) && !REFRESH ? fs.readFileSync(path.join(CACHE, 'updates.json'), 'utf8') : '{}');
for (const [k, d] of Object.entries(EGOV)) {
  if (listMeta[d.code]) continue;
  const r = await fetch(`https://data.egov.uz/apiClient/main/gettable?offset=0&limit=50&text=${encodeURIComponent(metas[k].text.uzbText.slice(0, 40))}`, { headers: { 'User-Agent': UA } }).then((x) => x.json());
  listMeta[d.code] = (r.result.data.find((x) => x.structId === d.id)?.lastUpdate || '').slice(0, 10) || null;
}
fs.writeFileSync(path.join(CACHE, 'updates.json'), JSON.stringify(listMeta));
const asOf = (key) => listMeta[EGOV[key].code];

const sources = [
  { ...src('s1', 'statePreschools', 'Государственные дошкольные образовательные организации (название, тип, адрес, геопозиция)'), asOf: asOf('statePreschools') },
  { ...src('s2', 'nonStatePreschools', 'Негосударственные дошкольные образовательные организации (название, тип, адрес, геопозиция)'), asOf: asOf('nonStatePreschools') },
  { ...src('s3', 'agencySchools', 'Школы Агентства специализированных образовательных учреждений: общие сведения и геопозиция'), asOf: asOf('agencySchools') },
  { ...src('s4', 'agencySchoolCapacity', 'Мощность зданий школ Агентства специализированных образовательных учреждений'), asOf: asOf('agencySchoolCapacity') },
];
const agg = JSON.parse(fs.readFileSync(path.join(HERE, 'aggregates.json'), 'utf8'));
sources.push(...agg.sources);

const items = [];

// Kindergartens: official registry of state preschools. It carries identity and location only;
// capacity, enrolment, groups and queue are not published per facility.
const TYPE = { 'при МДО': 'state', 'Ведомственный': 'state' };
const seen = new Set(), skippedForeign = [];
for (const r of await egovRows(EGOV.statePreschools)) {
  const loc = cityPoint(r.latitude, r.longitude);
  if (!loc) continue;
  const raw = String(r.Nomi).trim(), num = raw.match(/^\d{1,3}(?!\d)/)?.[0] ?? null;
  const key = `${loc.districtId}|${raw}|${r.ID}`;
  if (seen.has(key)) continue; seen.add(key);
  if (/qarshi|qashqadaryo|samarqand|buxoro|andijon|farg.ona|namangan|xorazm|navoiy|jizzax|sirdaryo|surxondaryo|nukus/i.test(raw)) { skippedForeign.push(raw); continue; } // registry row of another region with wrong coordinates
  const closed = /faoliyatida-emas|tamirda|ta'mirda/i.test(raw);
  const it = {
    id: `kg-${String(r.ID).replace(/\s+/g, '')}`, kind: 'kindergarten', poiId: null, match: null,
    districtId: loc.districtId,
    name: num ? { ru: `Детский сад №${Number(num)}`, uz: `${Number(num)}-son DMTT` } : { ru: raw, uz: raw },
    number: num ? String(Number(num)) : null,
    addr: String(r.Manzili || '').trim() ? `${String(r.Manzili).trim()} MFY` : null,
    coords: [round5(loc.pt[0]), round5(loc.pt[1])],
    ownership: TYPE[String(r.Turi).trim()] ?? null,
    kindergarten: { capacity: null, children: null, groups: null, queue: null, ages: null },
    registryName: raw, registryType: String(r.Turi).trim(), ...(closed ? { status: 'temporarily-closed' } : {}),
    asOf: asOf('statePreschools'), source: 's1',
  };
  Object.assign(it, match('kindergarten', it, { numberRadius: 400, coordRadius: 60 }) ?? {});
  items.push(it);
}
// make ids unique (the registry repeats a few organisation ids for branches)
const idCount = {};
for (const it of items) { idCount[it.id] = (idCount[it.id] || 0) + 1; if (idCount[it.id] > 1) it.id += `-${idCount[it.id]}`; }

// Non-state preschools: counted only. Most rows are family kindergartens registered under the
// name of an individual entrepreneur, so they are not exported as items.
const nonState = { ppp: 0, private: 0 }, nonStateByDistrict = {};
for (const r of await egovRows(EGOV.nonStatePreschools)) {
  const loc = cityPoint(r.Kenglik, r.Uzunlik);
  if (!loc) continue;
  const t = String(r.Turi).trim() === 'ГЧП' ? 'ppp' : 'private';
  nonState[t]++; nonStateByDistrict[loc.districtId] = (nonStateByDistrict[loc.districtId] || 0) + 1;
}

// Schools: the only per-school figure in open data is building capacity for the schools of the
// Agency for Specialised Educational Institutions (presidential, creative, specialised schools).
const capByName = new Map((await egovRows(EGOV.agencySchoolCapacity)).map((r) => [norm(r.Maktab), Number(r.Soni)]));
function norm(s) { return String(s).toLowerCase().replace(/[‘’ʻ`']/g, '').replace(/\s+/g, ' ').trim(); }
for (const r of await egovRows(EGOV.agencySchools)) {
  if (!/Toshkent sh/i.test(r.Hududlar)) continue;
  const name = String(r['Taʼlim muassasasi nomi']).trim();
  if (!/maktab/i.test(name)) continue; // the list also contains a university
  const loc = cityPoint(r.longitude, r.latitude);
  if (!loc) continue; // one row has broken coordinates
  const cap = capByName.get(norm(name)) ?? null;
  const it = {
    id: `school-agency-${r.ID}`, kind: 'school', poiId: null, match: null, districtId: loc.districtId,
    name: { ru: name, uz: name }, number: null, addr: String(r['Tumanlar/shaharlar']).trim(),
    coords: [round5(loc.pt[0]), round5(loc.pt[1])], ownership: 'state',
    school: { pupils: null, classes: null, capacity: cap, shifts: null, teachers: null, languages: null, grades: null },
    asOf: cap != null ? asOf('agencySchoolCapacity') : asOf('agencySchools'), source: cap != null ? 's4' : 's3',
  };
  Object.assign(it, match('school', it, { numberRadius: 0, coordRadius: 120 }) ?? {});
  items.push(it);
}

// --- aggregates ------------------------------------------------------------
const stats = JSON.parse(fs.readFileSync(path.join(DATA, `stats/${REGION}.json`), 'utf8'));
const official = { school: 0, kindergarten: 0 };
const districtsOut = {};
for (const d of districts) {
  const s = stats.districts.find((x) => String(x.id) === d.soato) || {};
  official.school += s.schools || 0; official.kindergarten += s.preschools || 0;
  const cov = agg.districtCoverage[d.slug] || {};
  const mine = items.filter((i) => i.districtId === d.soato && i.kind === 'kindergarten');
  districtsOut[d.soato] = {
    districtId: d.slug,
    kindergartenQueue: null,
    kindergartenCoveragePct2023: cov['2023'] != null ? { value: cov['2023'], asOf: '2023', source: 's5' } : null,
    kindergartenCoveragePctPlan2026: cov['2026'] != null ? { value: cov['2026'], asOf: '2026 (план)', source: 's5' } : null,
    stateKindergartensInRegistry: { value: mine.length, asOf: asOf('statePreschools'), source: 's1' },
    nonStateKindergartensInRegistry: { value: nonStateByDistrict[d.soato] || 0, asOf: asOf('nonStatePreschools'), source: 's2' },
  };
}
const count = (k, f) => items.filter((i) => i.kind === k && f(i)).length;
const hasData = (i) => Object.values(i[i.kind]).some((v) => v != null);
const out = {
  generatedAt: new Date().toISOString(),
  regionId: REGION, regionSoato: REGION,
  sources,
  coverage: {
    school: { official: official.school, listed: count('school', () => true), withData: count('school', hasData), matchedToMap: count('school', (i) => i.poiId) },
    kindergarten: { official: official.kindergarten, listed: count('kindergarten', () => true), withData: count('kindergarten', hasData), matchedToMap: count('kindergarten', (i) => i.poiId) },
  },
  notes: {
    ru: 'По отдельным школам и детским садам Ташкента число учеников, классов, воспитанников, групп и очередь в открытом доступе не публикуются. Реестр садов содержит только название, тип и координаты. Очередь в детсады не публикуется ни по садам, ни по районам.',
    officialCounts: 'coverage.*.official: сумма по районам из stats/1726.json (школы 2024/25, дошкольные организации всех форм на 01.01.2024).',
  },
  city: {
    ...Object.fromEntries(Object.entries(agg.city)),
    stateKindergartensInRegistry: { value: count('kindergarten', () => true), asOf: asOf('statePreschools'), source: 's1' },
    nonStateKindergartensInRegistry: { value: nonState.ppp + nonState.private, ppp: nonState.ppp, private: nonState.private, asOf: asOf('nonStatePreschools'), source: 's2' },
  },
  districts: districtsOut,
  items,
};
const file = path.join(DATA, `facilities/${REGION}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));
console.log(`wrote ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
console.log(JSON.stringify(out.coverage));
console.log('skipped (other region, bad coordinates):', skippedForeign);
console.log('match kinds:', JSON.stringify(items.reduce((a, i) => ((a[i.match] = (a[i.match] || 0) + 1), a), {})));
