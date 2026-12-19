// Builds index.json (summary of all data files) and prints validation + OSM-vs-official school coverage.
import fs from 'node:fs'; import path from 'node:path'; import { OUT, RAW, writeJson, readCsv } from './lib.mjs';
const rd = (p) => JSON.parse(fs.readFileSync(path.join(OUT, p)));
const size = (p) => (fs.existsSync(path.join(OUT, p)) ? fs.statSync(path.join(OUT, p)).size : null);
const country = rd('geo/country.json');
const schools = Object.fromEntries(readCsv(path.join(RAW, 'raw/siat_829_schools_regions.csv')).map((r) => [r.Code, r]));
const SCHOOL_YEAR = '2025';
const index = {
  generatedAt: new Date().toISOString(),
  attribution: ['© OpenStreetMap contributors (ODbL)', 'Национальный комитет по статистике (SIAT), CC BY 4.0'],
  sources: { boundaries: 'OpenStreetMap admin boundaries (Overpass API)', poi: 'OpenStreetMap amenity=school|kindergarten|hospital|clinic|doctors, healthcare=clinic|centre|hospital', population: 'https://siat.stat.uz/data/246/ (thousand persons → persons)', officialSchools: `SIAT 829, general education schools, ${SCHOOL_YEAR}` },
  files: { country: { path: 'geo/country.json', bytes: size('geo/country.json') }, population: { path: 'stats/population.json', bytes: size('stats/population.json') }, tashkentStats: { path: 'stats/tashkent-city.json', bytes: size('stats/tashkent-city.json') }, tashkentExtra: { path: 'geo/regions/tashkent-city.extra.json', bytes: size('geo/regions/tashkent-city.extra.json') } },
  totals: { regions: country.features.length, districts: 0, poi: { school: 0, kindergarten: 0, clinic: 0, hospital: 0 } },
  regions: [],
};
const problems = [];
for (const r of country.features) {
  const id = r.properties.id;
  const d = rd(`geo/regions/${id}.json`);
  const poiPath = `poi/${id}.json`, fpPath = `footprints/${id}.json`;
  const poi = size(poiPath) ? rd(poiPath) : null;
  const poiCounts = { school: 0, kindergarten: 0, clinic: 0, hospital: 0 }; let withDistrict = 0;
  const dIds = new Set(d.features.map((f) => f.properties.id));
  for (const f of poi?.features ?? []) {
    poiCounts[f.properties.kind]++;
    if (f.properties.regionId !== id) problems.push(`${f.properties.id}: wrong regionId`);
    if (f.properties.districtId) { withDistrict++; if (!dIds.has(f.properties.districtId)) problems.push(`${f.properties.id}: unknown districtId`); }
    const [x, y] = f.geometry.coordinates; if (x < 55 || x > 74 || y < 37 || y > 46) problems.push(`${f.properties.id}: coords out of range`);
  }
  const official = schools[r.properties.soato] ? Math.round(parseFloat(schools[r.properties.soato][SCHOOL_YEAR])) : null;
  index.regions.push({
    id, kind: r.properties.kind, soato: r.properties.soato, name: r.properties.name, center: r.properties.center, bbox: r.properties.bbox,
    population: r.properties.population['2026'], districtsCount: d.features.length, poiCounts, poiTotal: poi?.features.length ?? 0, poiWithDistrict: withDistrict,
    officialSchools: official, officialSchoolsYear: SCHOOL_YEAR, osmSchoolCoverage: official ? +(poiCounts.school / official).toFixed(3) : null,
    files: { districts: { path: `geo/regions/${id}.json`, bytes: size(`geo/regions/${id}.json`) }, poi: poi ? { path: poiPath, bytes: size(poiPath) } : null, footprints: size(fpPath) ? { path: fpPath, bytes: size(fpPath), count: rd(fpPath).features.length } : null },
  });
  index.totals.districts += d.features.length;
  for (const k in poiCounts) index.totals.poi[k] += poiCounts[k];
}
const TK = ['bektemir', 'chilonzor', 'mirobod', 'mirzo-ulugbek', 'olmazor', 'sergeli', 'shayxontohur', 'uchtepa', 'yakkasaroy', 'yashnobod', 'yunusobod', 'yangihayot'];
const tkIds = rd('geo/regions/tashkent-city.json').features.map((f) => f.properties.id).sort();
if (JSON.stringify(tkIds) !== JSON.stringify([...TK].sort())) problems.push('Tashkent district ids mismatch: ' + tkIds);
const statIds = rd('stats/tashkent-city.json').districts.map((x) => x.id).sort();
if (JSON.stringify(statIds) !== JSON.stringify([...TK].sort())) problems.push('stats/tashkent-city.json ids mismatch: ' + statIds);
writeJson('index.json', index);
console.log('region            dist  school  kinder  clinic  hosp   total  w/district  officialSchools  coverage  poiKB  fpKB');
for (const r of index.regions) console.log(r.id.padEnd(17), String(r.districtsCount).padStart(4), ...['school', 'kindergarten', 'clinic', 'hospital'].map((k) => String(r.poiCounts[k]).padStart(7)), String(r.poiTotal).padStart(7), String(r.poiWithDistrict).padStart(8), String(r.officialSchools).padStart(12), (r.osmSchoolCoverage == null ? '-' : (r.osmSchoolCoverage * 100).toFixed(0) + '%').padStart(12), String(Math.round((r.files.poi?.bytes ?? 0) / 1024)).padStart(7), String(Math.round((r.files.footprints?.bytes ?? 0) / 1024)).padStart(6));
console.log('totals', JSON.stringify(index.totals));
console.log(problems.length ? 'PROBLEMS:\n' + problems.slice(0, 30).join('\n') : 'validation OK (regionId, districtId refs, coord ranges, Tashkent ids)');
