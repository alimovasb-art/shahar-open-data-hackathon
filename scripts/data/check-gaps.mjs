// QA: area of each region not covered by its districts (and overlaps), using the written files.
import fs from 'node:fs'; import path from 'node:path'; import * as turf from '@turf/turf'; import { OUT } from './lib.mjs';
const country = JSON.parse(fs.readFileSync(path.join(OUT, 'geo/country.json')));
for (const r of country.features) {
  const d = JSON.parse(fs.readFileSync(path.join(OUT, `geo/regions/${r.properties.id}.json`)));
  const sumA = d.features.reduce((s, f) => s + turf.area(f), 0), regA = turf.area(r);
  let gap = null; try { gap = turf.difference(turf.featureCollection([r, ...d.features])); } catch (e) { console.log(r.properties.id, 'difference failed', e.message); }
  const pieces = gap ? (gap.geometry.type === 'Polygon' ? [gap.geometry.coordinates] : gap.geometry.coordinates).map((p) => ({ km2: turf.area(turf.polygon(p)) / 1e6, c: turf.centroid(turf.polygon(p)).geometry.coordinates.map((x) => +x.toFixed(3)) })).filter((p) => p.km2 > 1).sort((a, b) => b.km2 - a.km2) : [];
  console.log(r.properties.id.padEnd(16), 'region km2', (regA / 1e6).toFixed(0).padStart(7), 'districts km2', (sumA / 1e6).toFixed(0).padStart(7), 'gaps>1km2:', JSON.stringify(pieces.slice(0, 5)));
}
