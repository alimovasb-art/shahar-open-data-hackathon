// Builds poi/<regionId>.json and footprints/<regionId>.json from OSM (Overpass), one region at a time (Tashkent city first).
// usage: node 02-poi.mjs [regionId ...]
import fs from 'node:fs';
import path from 'node:path';
import osmtogeojson from 'osmtogeojson';
import * as turf from '@turf/turf';
import polylabel from 'polylabel';
import { overpass, OUT, roundCoords, round5, writeJson } from './lib.mjs';

const FOOTPRINT_LIMIT = 2 * 1024 * 1024;
const country = JSON.parse(fs.readFileSync(path.join(OUT, 'geo/country.json')));
let regions = country.features.map((f) => f.properties);
regions.sort((a, b) => (b.id === 'tashkent-city') - (a.id === 'tashkent-city'));
const only = process.argv.slice(2); if (only.length) regions = regions.filter((r) => only.includes(r.id));

function kindOf(t) {
  if (t.amenity === 'school') return 'school';
  if (t.amenity === 'kindergarten') return 'kindergarten';
  if (t.amenity === 'hospital' || t.healthcare === 'hospital') return 'hospital';
  if (t.amenity === 'clinic' || t.amenity === 'doctors' || t.healthcare === 'clinic' || t.healthcare === 'centre') return 'clinic';
  return null;
}
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] == null || o[k] === '' || (typeof o[k] === 'object' && !Object.keys(o[k]).length && k !== 'name')) delete o[k]; return o; };
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && String(v).trim().match(/^\d+$/) ? n : undefined; };
const lvl = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 && n < 100 ? n : undefined; };
const biggestRing = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => [turf.area(turf.polygon(p)), p]).sort((a, b) => b[0] - a[0])[0][1];
// drop consecutive duplicate vertices after rounding; return null if a ring collapses
function tidy(geom) {
  const ring = (r) => { const o = []; for (const p of r) { const q = [round5(p[0]), round5(p[1])]; if (!o.length || o[o.length - 1][0] !== q[0] || o[o.length - 1][1] !== q[1]) o.push(q); } return o.length >= 4 ? o : null; };
  const poly = (p) => { const outer = ring(p[0]); if (!outer) return null; return [outer, ...p.slice(1).map(ring).filter(Boolean)]; };
  if (geom.type === 'Polygon') { const p = poly(geom.coordinates); return p && { type: 'Polygon', coordinates: p }; }
  const ps = geom.coordinates.map(poly).filter(Boolean); return ps.length ? { type: 'MultiPolygon', coordinates: ps } : null;
}

const seen = new Set();
const summary = {};
for (const r of regions) {
  const q = `[out:json][timeout:300];area(${3600000000 + r.osm})->.a;(nwr["amenity"~"^(school|kindergarten|hospital|clinic|doctors)$"](area.a);nwr["healthcare"~"^(clinic|centre|hospital)$"](area.a););out geom;`;
  const osm = await overpass('poi_' + r.id, q);
  const gj = osmtogeojson(osm);
  const districts = JSON.parse(fs.readFileSync(path.join(OUT, `geo/regions/${r.id}.json`))).features;
  const dBoxes = districts.map((d) => d.properties.bbox);
  const districtOf = (pt) => { for (let i = 0; i < districts.length; i++) { const b = dBoxes[i]; if (pt[0] < b[0] || pt[0] > b[2] || pt[1] < b[1] || pt[1] > b[3]) continue; if (turf.booleanPointInPolygon(pt, districts[i])) return districts[i].properties.id; } return null; };
  const pois = [], foots = [], counts = { school: 0, kindergarten: 0, clinic: 0, hospital: 0 };
  let withDistrict = 0;
  for (const f of gj.features) {
    const t = f.properties, kind = kindOf(t); if (!kind) continue;
    const [type, num_] = String(f.id).split('/'); const id = type[0] + num_;
    if (seen.has(id)) continue;
    let pt, foot = null;
    if (f.geometry.type === 'Point') pt = f.geometry.coordinates;
    else if (/Polygon/.test(f.geometry.type)) { const g = tidy(f.geometry); if (!g) continue; pt = polylabel(biggestRing(g), 0.00001).slice(0, 2); foot = g; }
    else continue; // open ways / lines carrying the tag by mistake
    pt = [round5(pt[0]), round5(pt[1])];
    seen.add(id);
    const districtId = districtOf(pt); if (districtId) withDistrict++;
    counts[kind]++;
    const addr = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ') || undefined;
    const props = clean({
      id, kind, regionId: r.id, districtId,
      name: clean({ ru: t['name:ru'], uz: t['name:uz'], en: t['name:en'], local: t.name }),
      ref: t.ref, addr, capacity: num(t.capacity), beds: num(t.beds), operator: t.operator, operatorType: t['operator:type'],
      phone: t.phone ?? t['contact:phone'], website: t.website ?? t['contact:website'], levels: lvl(t['building:levels']),
      opening_hours: t.opening_hours, isced: t['isced:level'], grades: t.grades,
    });
    if (districtId === null) props.districtId = null; // keep explicit null (outside every district polygon)
    pois.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: pt } });
    if (foot) foots.push({ type: 'Feature', properties: clean({ id, kind, levels: props.levels, building: t.building && t.building !== 'no' ? true : undefined }), geometry: foot });
  }
  const order = { school: 0, kindergarten: 1, clinic: 2, hospital: 3 };
  pois.sort((a, b) => order[a.properties.kind] - order[b.properties.kind] || a.properties.id.localeCompare(b.properties.id));
  const poiSize = writeJson(`poi/${r.id}.json`, { type: 'FeatureCollection', features: pois });
  let footSize = writeJson(`footprints/${r.id}.json`, { type: 'FeatureCollection', features: foots });
  if (footSize > FOOTPRINT_LIMIT) {
    // light simplification (~2 m), then give up for this region
    const simp = foots.map((f) => ({ ...f, geometry: tidy(turf.simplify(f, { tolerance: 0.00002, highQuality: true }).geometry) })).filter((f) => f.geometry);
    footSize = writeJson(`footprints/${r.id}.json`, { type: 'FeatureCollection', features: simp });
    if (footSize > FOOTPRINT_LIMIT) { fs.unlinkSync(path.join(OUT, `footprints/${r.id}.json`)); footSize = 0; }
  }
  summary[r.id] = { counts, total: pois.length, withDistrict, footprints: footSize ? foots.length : 0, named: pois.filter((p) => Object.keys(p.properties.name).length).length };
  console.log(r.id.padEnd(16), JSON.stringify(counts), `total ${pois.length}, with districtId ${withDistrict}, named ${summary[r.id].named}, areas ${foots.length}, poi ${(poiSize / 1024).toFixed(0)} KB, footprints ${(footSize / 1024).toFixed(0)} KB`);
}
