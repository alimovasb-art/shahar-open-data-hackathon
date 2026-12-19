// Builds geo/country.json, geo/regions/<id>.json, stats/population.json from OSM admin boundaries + SIAT population CSV.
import fs from 'node:fs';
import path from 'node:path';
import osmtogeojson from 'osmtogeojson';
import * as turf from '@turf/turf';
import polylabel from 'polylabel';
import mapshaper from 'mapshaper';
import { overpass, CACHE, OUT, RAW, roundCoords, round5, writeJson, readCsv } from './lib.mjs';

const YEARS = ['2021', '2022', '2023', '2024', '2025', '2026'];
const REGIONS = [
  // id, kind, osm relation, soato, ru, uz, en
  ['karakalpakstan', 'republic', 196241, '1735', 'Республика Каракалпакстан', 'Qoraqalpogʻiston Respublikasi', 'Republic of Karakalpakstan'],
  ['andijan', 'region', 178016, '1703', 'Андижанская область', 'Andijon viloyati', 'Andijan Region'],
  ['bukhara', 'region', 1670973, '1706', 'Бухарская область', 'Buxoro viloyati', 'Bukhara Region'],
  ['jizzakh', 'region', 196254, '1708', 'Джизакская область', 'Jizzax viloyati', 'Jizzakh Region'],
  ['kashkadarya', 'region', 1670974, '1710', 'Кашкадарьинская область', 'Qashqadaryo viloyati', 'Kashkadarya Region'],
  ['navoi', 'region', 196246, '1712', 'Навоийская область', 'Navoiy viloyati', 'Navoi Region'],
  ['namangan', 'region', 178017, '1714', 'Наманганская область', 'Namangan viloyati', 'Namangan Region'],
  ['samarkand', 'region', 196249, '1718', 'Самаркандская область', 'Samarqand viloyati', 'Samarkand Region'],
  ['surkhandarya', 'region', 196248, '1722', 'Сурхандарьинская область', 'Surxondaryo viloyati', 'Surkhandarya Region'],
  ['syrdarya', 'region', 196253, '1724', 'Сырдарьинская область', 'Sirdaryo viloyati', 'Syrdarya Region'],
  ['tashkent-region', 'region', 196251, '1727', 'Ташкентская область', 'Toshkent viloyati', 'Tashkent Region'],
  ['fergana', 'region', 178018, '1730', 'Ферганская область', 'Fargʻona viloyati', 'Fergana Region'],
  ['khorezm', 'region', 196242, '1733', 'Хорезмская область', 'Xorazm viloyati', 'Khorezm Region'],
  ['tashkent-city', 'city', 2216724, '1726', 'город Ташкент', 'Toshkent shahri', 'Tashkent city'],
];
// Fixed ids / display names for the 12 Tashkent districts (by SOATO).
const TASHKENT = {
  1726262: 'uchtepa', 1726264: 'bektemir', 1726266: 'yunusobod', 1726269: 'mirzo-ulugbek', 1726273: 'mirobod', 1726277: 'shayxontohur',
  1726280: 'olmazor', 1726283: 'sergeli', 1726287: 'yakkasaroy', 1726290: 'yashnobod', 1726292: 'yangihayot', 1726294: 'chilonzor',
};
// OSM relations that are admin_level 5/6 but are NOT units of the official classifier (SOATO/SIAT).
const SKIP_OSM = new Set([
  2666276, // "Matbuotchilar ko'chasi" – a street mis-tagged as admin boundary
  17389398, // Yangi Toshkent – new-city project, not in SIAT classifier
  14348867, 14354025, // Davlatobod / Yangi Namangan – inner districts of Namangan city (SIAT lists Namangan city as one unit)
]);
const EXTRA_LEVELS = new Set([15550186]); // Namangan shahri is tagged admin_level=5

// ---------- names ----------
const LAT2CYR = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', A: 'А', C: 'С', E: 'Е', O: 'О', P: 'Р', X: 'Х', K: 'К', M: 'М', T: 'Т', H: 'Н', B: 'В' };
const CYR2LAT = { а: 'a', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', А: 'A' };
const squash = (s) => s.replace(/\s+/g, ' ').trim();
function cleanUz(s) {
  s = squash(s).replace(/[А-яЁё]/g, (c) => CYR2LAT[c] ?? c);
  s = s.replace(/([oOgG])[‘’'`ʼʻ]/g, '$1ʻ').replace(/[‘’'`]/g, 'ʼ');
  s = s.replace(/(\S)(shahri|tumani)$/, '$1 $2').replace(/ shahar$/, ' shahri');
  return s;
}
function cleanRu(s) { return squash(s).replace(/[A-Za-z]/g, (c) => LAT2CYR[c] ?? c).replace(/^Город /, 'город ').replace(/\s*-\s*/g, '-'); }
function cleanEn(s) {
  s = squash(s).replace(/[А-яЁё]/g, (c) => CYR2LAT[c] ?? c).replace(/(\S)city$/, '$1 city');
  return s;
}
const EN_FIX = { 1710207: 'Guzar district', 1718406: 'Kattakurgan city' }; // SIAT typos ("Gissar district", "Kattaqo'rg'on city")
const UZ_FIX = { 1726277: 'Shayxontohur tumani', 1726283: 'Sergeli tumani' }; // spelling used across the app (SIAT: Shayxontoxur / Sirgʻali)
function slugUz(uz) {
  return uz.toLowerCase().replace(/ (tumani|shahri)$/, '').replace(/[ʻʼ'’‘`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
// matching keys
const keyUz = (s) => (s || '').toLowerCase().replace(/[ńŋ]/g, 'n').replace(/[óö]/g, 'o').replace(/[úü]/g, 'u').replace(/[áä]/g, 'a').replace(/ı/g, 'i')
  .replace(/\b(tumani|shahri|shahar|rayon[iı]|qalas[iı]|hokimiyati|hakimiyat[iı])\b/g, '').replace(/[^a-z]/g, '').replace(/x/g, 'h').replace(/w/g, 'v').replace(/(.)\1/g, '$1');
const keyRu = (s) => (s || '').toLowerCase().replace(/ё/g, 'е').replace(/(район|город|горхокимият)/g, '').replace(/(ский|ской|инский|ийский)\b/g, '').replace(/[^а-я]/g, '');
function lev(a, b) {
  if (!a || !b) return 99;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// ---------- load ----------
const osm = await overpass('admin_geom', '[out:json][timeout:300];area(3600196240)->.uz;(relation["boundary"="administrative"]["admin_level"~"^(4|5|6|7|8)$"](area.uz);relation["ISO3166-2"="UZ-QR"];relation(196240););out geom;');
const wanted = osm.elements.filter((e) => e.type === 'relation' && (e.id === 196241 || e.tags.admin_level === '4' || e.tags.admin_level === '6' || EXTRA_LEVELS.has(e.id)) && !SKIP_OSM.has(e.id));
const gj = osmtogeojson({ elements: wanted });
const polys = new Map();
for (const f of gj.features) {
  if (!/Polygon/.test(f.geometry.type)) continue;
  const id = +String(f.id).split('/')[1];
  if (String(f.id).startsWith('relation/')) polys.set(id, { type: 'Feature', properties: { osm: id, tags: f.properties }, geometry: f.geometry });
}
const siat = readCsv(path.join(RAW, 'raw/siat_246_population_annual.csv'));
const pop = (row) => Object.fromEntries(YEARS.map((y) => [y, Math.round(parseFloat(row[y]) * 1000)]));
const siatBy = Object.fromEntries(siat.map((r) => [r.Code, r]));

// ---------- regions ----------
const report = { unmatchedSiat: [], unmatchedOsm: [], fuzzy: [], sums: [] };
const regionFeats = REGIONS.map(([id, kind, osmId, soato, ru, uz, en]) => {
  const p = polys.get(osmId); if (!p) throw new Error('region polygon missing ' + id);
  return { type: 'Feature', properties: { id, kind, osm: osmId, soato, name: { ru, uz, en }, population: pop(siatBy[soato]) }, geometry: p.geometry };
});

// ---------- districts: assign region, match to SIAT ----------
const regionOf = (pt) => regionFeats.find((r) => turf.booleanPointInPolygon(pt, r));
const biggestRing = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => [turf.area(turf.polygon(p)), p]).sort((a, b) => b[0] - a[0])[0][1];
const cands = [];
for (const [osmId, p] of polys) {
  if (REGIONS.some((r) => r[2] === osmId)) continue;
  const t = p.properties.tags;
  const reg = regionOf(turf.point(polylabel(biggestRing(p.geometry), 0.001)));
  if (!reg) { report.unmatchedOsm.push(`${osmId} ${t.name} (outside all regions)`); continue; }
  const isCity = /\b(shahri|shahar|qalası)\b/i.test((t.name || '') + ' ' + (t['name:uz'] || '')) && !/район/.test(t['name:ru'] || '');
  cands.push({ osmId, regionId: reg.properties.id, kind: isCity ? 'city' : 'district', t, geometry: p.geometry, used: false });
}
const districtsByRegion = {};
for (const reg of regionFeats) {
  const rid = reg.properties.id, soato = reg.properties.soato;
  const rows = siat.filter((r) => r.Code.length === 7 && r.Code.startsWith(soato));
  const pool = cands.filter((c) => c.regionId === rid);
  const pairs = [];
  for (const row of rows) {
    const kind = row.Code[4] === '4' ? 'city' : 'district';
    for (const c of pool) {
      if (c.kind !== kind) continue;
      const d = Math.min(lev(keyUz(row.Klassifikator), keyUz(c.t.name)), lev(keyUz(row.Klassifikator), keyUz(c.t['name:uz'])), lev(keyRu(cleanRu(row.Klassifikator_ru)), keyRu(c.t['name:ru'])));
      if (d <= 2) pairs.push({ d, row, c });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const out = [], done = new Set();
  for (const { d, row, c } of pairs) {
    if (done.has(row.Code) || c.used) continue;
    done.add(row.Code); c.used = true;
    if (d > 0) report.fuzzy.push(`${rid}: SIAT "${row.Klassifikator}" ~ OSM "${c.t.name}" (d=${d})`);
    const uz = UZ_FIX[row.Code] ?? cleanUz(row.Klassifikator);
    const kind = row.Code[4] === '4' ? 'city' : 'district';
    const id = TASHKENT[row.Code] ?? slugUz(uz) + (kind === 'city' ? '-city' : '');
    out.push({ type: 'Feature', properties: { id, regionId: rid, kind, osm: c.osmId, soato: row.Code, name: { ru: cleanRu(row.Klassifikator_ru), uz, en: EN_FIX[row.Code] ?? cleanEn(row.Klassifikator_en) }, population: pop(row) }, geometry: c.geometry });
  }
  for (const row of rows) if (!done.has(row.Code)) report.unmatchedSiat.push(`${rid}: ${row.Code} ${row.Klassifikator} / ${row.Klassifikator_ru}`);
  for (const c of pool) if (!c.used) report.unmatchedOsm.push(`${rid}: ${c.osmId} ${c.t.name} / ${c.t['name:ru']} [${c.kind}]`);
  const ids = out.map((f) => f.properties.id); if (new Set(ids).size !== ids.length) throw new Error('duplicate ids in ' + rid + ': ' + ids);
  const sum = out.reduce((s, f) => s + f.properties.population['2026'], 0);
  report.sums.push(`${rid}: districts matched ${out.length}/${rows.length}; pop2026 matched-sum ${sum} vs region ${reg.properties.population['2026']} (diff ${reg.properties.population['2026'] - sum})`);
  districtsByRegion[rid] = out;
}

// ---------- SIAT cities that have no admin boundary in OSM: attach to the district polygon that contains the OSM place node ----------
const missing = report.unmatchedSiat.map((l) => { const [rid, rest] = l.split(': '); return { rid, row: siatBy[rest.split(' ')[0]] }; });
if (missing.length) {
  const places = await overpass('place_nodes', '[out:json][timeout:120];area(3600196240)->.uz;node["place"~"^(city|town)$"](area.uz);out;');
  for (const m of missing) {
    const uz = cleanUz(m.row.Klassifikator), base = keyUz(uz);
    const node = places.elements.filter((n) => keyUz(n.tags.name) === base || keyUz(n.tags['name:uz']) === base || keyRu(n.tags['name:ru']) === keyRu(cleanRu(m.row.Klassifikator_ru)))
      .find((n) => regionOf(turf.point([n.lon, n.lat]))?.properties.id === m.rid);
    const host = node && districtsByRegion[m.rid].find((f) => turf.booleanPointInPolygon(turf.point([node.lon, node.lat]), f));
    m.host = host?.properties.id ?? null;
    m.entry = { id: slugUz(uz) + (m.row.Code[4] === '4' ? '-city' : ''), kind: m.row.Code[4] === '4' ? 'city' : 'district', soato: m.row.Code, name: { ru: cleanRu(m.row.Klassifikator_ru), uz, en: EN_FIX[m.row.Code] ?? cleanEn(m.row.Klassifikator_en) }, center: node ? [round5(node.lon), round5(node.lat)] : null, population: pop(m.row) };
    if (host) { (host.properties.includes ??= []).push(m.entry); report.fuzzy.push(`NO OSM POLYGON: ${m.rid}/${m.entry.id} (${m.row.Code}) -> listed in "includes" of ${m.host}`); continue; }
    // Not inside any district: the districts leave a hole in the region there -> that hole (bounded by OSM district borders) is the city.
    const reg = regionFeats.find((r) => r.properties.id === m.rid);
    const gap = node && turf.difference(turf.featureCollection([reg, ...districtsByRegion[m.rid]]));
    const piece = gap && (gap.geometry.type === 'Polygon' ? [gap.geometry.coordinates] : gap.geometry.coordinates).map((p) => turf.polygon(p)).find((p) => turf.booleanPointInPolygon(turf.point([node.lon, node.lat]), p));
    if (piece) {
      const { center, population, ...rest } = m.entry;
      districtsByRegion[m.rid].push({ type: 'Feature', properties: { ...rest, regionId: m.rid, osm: null, derived: 'gap between OSM district boundaries', population }, geometry: piece.geometry });
      m.derived = true;
      report.fuzzy.push(`NO OSM RELATION: ${m.rid}/${m.entry.id} (${m.row.Code}) -> polygon derived from the hole left by neighbouring districts (${(turf.area(piece) / 1e6).toFixed(1)} km2)`);
    } else report.fuzzy.push(`NO GEOMETRY AT ALL: ${m.rid}/${m.entry.id}`);
  }
}

// ---------- simplify + write ----------
report.final = Object.entries(districtsByRegion).map(([rid, fs_]) => `${rid}: ${fs_.length} polygons`);
// Tashkent: OSM city boundary already contains the "Yangi Toshkent" (New Tashkent) territory, which is not one of the 12 SIAT districts.
{
  const p = polys.get(17389398) ?? (() => { const g = osmtogeojson({ elements: osm.elements.filter((e) => e.id === 17389398) }).features.find((f) => /Polygon/.test(f.geometry.type)); return g; })();
  if (p) var yangiToshkent = { type: 'Feature', properties: { id: 'yangi-toshkent', regionId: 'tashkent-city', kind: 'territory', osm: 17389398, soato: null, name: { ru: 'Новый Ташкент', uz: 'Yangi Toshkent', en: 'New Tashkent' }, note: 'Not a unit of the official classifier (SIAT/SOATO); no population series', population: null }, geometry: p.geometry };
}
async function simplify(features, interval) {
  const input = JSON.stringify({ type: 'FeatureCollection', features });
  const cmd = `-i in.json ${interval ? `-simplify interval=${interval} keep-shapes` : ''} -clean -o out.json format=geojson precision=0.00001`;
  const res = await mapshaper.applyCommands(cmd, { 'in.json': input });
  return JSON.parse(res['out.json'].toString());
}
function finish(fc) {
  for (const f of fc.features) {
    f.geometry.coordinates = roundCoords(f.geometry.coordinates);
    const biggest = biggestRing(f.geometry);
        const c = polylabel(biggest, 0.0005);
    f.properties.center = [round5(c[0]), round5(c[1])];
    f.properties.bbox = turf.bbox(f).map(round5);
    // key order per contract
    const p = f.properties, { population, ...rest } = p; f.properties = { ...rest, population };
  }
  return fc;
}
async function build(rel, features, intervals, limit) {
  let fc, size;
  for (const iv of intervals) {
    fc = finish(await simplify(features, iv));
    size = writeJson(rel, fc);
    if (size < limit) { console.log(`${rel}: ${fc.features.length} features, ${(size / 1024).toFixed(0)} KB (interval ${iv} m)`); return; }
  }
  console.log(`${rel}: ${(size / 1024).toFixed(0)} KB — above limit even at coarsest interval`);
}
await build('geo/country.json', regionFeats, [150, 250, 400, 600, 900], 390 * 1024);
for (const [rid, feats] of Object.entries(districtsByRegion)) {
  await build(`geo/regions/${rid}.json`, feats, rid === 'tashkent-city' ? [0, 3, 6, 10, 20] : [30, 60, 100, 150, 250, 400], 390 * 1024);
}

if (yangiToshkent) await build('geo/regions/tashkent-city.extra.json', [yangiToshkent], [0], Infinity);

// ---------- population.json ----------
const population = { asOf: '2026-01-01', unit: 'persons', source: 'Национальный комитет по статистике Республики Узбекистан (SIAT), https://siat.stat.uz/data/246/ — CC BY 4.0', country: { soato: '1700', years: pop(siatBy['1700']) }, regions: {}, districts: {} };
for (const r of regionFeats) population.regions[r.properties.id] = { soato: r.properties.soato, years: r.properties.population };
for (const [rid, feats] of Object.entries(districtsByRegion)) for (const f of feats) population.districts[`${rid}/${f.properties.id}`] = { soato: f.properties.soato, years: f.properties.population };
// SIAT units with no OSM polygon are still listed (noGeometry + the district polygon that contains them)
for (const m of missing) if (!m.derived) population.districts[`${m.rid}/${m.entry.id}`] = { soato: m.entry.soato, years: m.entry.population, noGeometry: true, insideDistrictId: m.host, name: m.entry.name };
writeJson('stats/population.json', population);
fs.writeFileSync(path.join(CACHE, 'boundaries-report.json'), JSON.stringify(report, null, 1));
for (const k of Object.keys(report)) { console.log(`\n== ${k} (${report[k].length})`); console.log(report[k].join('\n')); }
