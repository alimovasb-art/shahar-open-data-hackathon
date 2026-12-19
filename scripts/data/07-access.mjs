// Distance from where people live to the nearest school, kindergarten, clinic and hospital.
//
// Population comes from a WorldPop 100 m gridded raster (GeoTIFF, WGS84). Every populated
// pixel is assigned to a district by a point-in-polygon test on the pixel centre, and the
// straight-line distance to the nearest OpenStreetMap facility of each kind is measured.
// The results are aggregated, weighted by population, per district. Regions and the country
// are built from their districts, each district weighted by its official population, so
// that errors in how the grid splits people between districts do not leak into the totals.
//
// Output: public/data/stats/access.json
import fs from 'node:fs';
import path from 'node:path';
import { fromFile } from 'geotiff';
import { CACHE, OUT, writeJson } from './lib.mjs';

const t0 = Date.now();
const DIR = path.join(CACHE, 'access');
fs.mkdirSync(DIR, { recursive: true });

// ---------------------------------------------------------------- settings
const COUNTRY = '1700';
const KINDS = ['school', 'kindergarten', 'clinic', 'hospital'];
const THRESHOLD_KM = { school: 2, kindergarten: 2, clinic: 5, hospital: 10 };
// WorldPop product: constrained 100 m estimates for 2020, country total adjusted to the UN
// estimate. The newer R2025A (2015-2030) release was tried and rejected: for Uzbekistan it
// places people implausibly (about 70 thousand in Nukus city, 250 thousand on the dry Aral
// seabed), while the 2020 product matches official district populations far better.
const WP_ALIAS = 'cic2020_UNadj_100m';
const WP_YEAR = '2020';
const WP_NAME = 'WorldPop constrained population 2020, UN-adjusted, 100 m';
const WP_API = `https://hub.worldpop.org/rest/data/pop/${WP_ALIAS}?iso3=UZB`;
// Used only if the catalogue API is unreachable.
const WP_FALLBACK = {
  id: '50092',
  data_file: 'GIS/Population/Global_2000_2020_Constrained/2020/BSGM/UZB/uzb_ppp_2020_UNadj_constrained.tif',
  doi: '10.5258/SOTON/WP00685',
};
const WP_HOSTS = ['https://data.worldpop.org/', 'https://hub.worldpop.org/'];
// Distance histogram used for percentiles: 50 m bins up to 400 km (last bin is open-ended).
const BIN_KM = 0.05;
const NBINS = 8000;
const ROWS_PER_STRIP = 256;

// ---------------------------------------------------------------- download
async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'shahar-data/0.1' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

/** Looks the raster up in the WorldPop catalogue; falls back to the known path. */
async function findDataset() {
  const metaFile = path.join(DIR, `${WP_ALIAS}_${WP_YEAR}.meta.json`);
  if (fs.existsSync(metaFile)) return JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  let meta = WP_FALLBACK;
  try {
    const list = await fetchJson(WP_API);
    const hit = list.data.find((d) => String(d.popyear) === WP_YEAR);
    if (!hit) throw new Error('year not listed');
    const full = (await fetchJson(`https://hub.worldpop.org/rest/data/pop/${WP_ALIAS}?id=${hit.id}`)).data;
    meta = { id: full.id, data_file: full.data_file, doi: full.doi, citation: full.citation };
    fs.writeFileSync(metaFile, JSON.stringify(meta));
  } catch (e) {
    console.error(`[access] WorldPop catalogue unavailable (${e.message}); using the known file path`);
  }
  return meta;
}

/** Downloads the raster once and keeps it in the cache directory. */
async function download(dataFile) {
  const file = path.join(DIR, path.basename(dataFile));
  if (fs.existsSync(file) && fs.statSync(file).size > 1e6) return file;
  for (const host of WP_HOSTS) {
    const url = host + dataFile;
    try {
      console.log(`[access] downloading ${url}`);
      const res = await fetch(url, { headers: { 'User-Agent': 'shahar-data/0.1' }, signal: AbortSignal.timeout(900000) });
      if (!res.ok) throw new Error(String(res.status));
      const buf = Buffer.from(await res.arrayBuffer());
      // A GeoTIFF starts with the byte-order mark "II" or "MM".
      const magic = buf.subarray(0, 2).toString('latin1');
      if (magic !== 'II' && magic !== 'MM') throw new Error('not a TIFF');
      fs.writeFileSync(file + '.part', buf);
      fs.renameSync(file + '.part', file);
      return file;
    } catch (e) { console.error(`[access] ${url} -> ${e.message}`); }
  }
  throw new Error('WorldPop raster could not be downloaded from any host');
}

// ---------------------------------------------------------------- districts
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(OUT, rel), 'utf8'));

/** Flattens a Polygon / MultiPolygon into a list of polygons, each with its own bbox. */
function toPolys(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.map((rings) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of rings[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { rings: rings.map((r) => Float64Array.from(r.flat())), bbox: [x0, y0, x1, y1] };
  });
}

/** Ray-casting test against one ring stored as a flat [x0,y0,x1,y1,…] array. */
function inRing(ring, x, y) {
  let inside = false;
  const n = ring.length;
  let xj = ring[n - 2], yj = ring[n - 1];
  for (let i = 0; i < n; i += 2) {
    const xi = ring[i], yi = ring[i + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    xj = xi; yj = yi;
  }
  return inside;
}

function inDistrict(d, x, y) {
  const b = d.bbox;
  if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
  for (const p of d.polys) {
    const pb = p.bbox;
    if (x < pb[0] || x > pb[2] || y < pb[1] || y > pb[3]) continue;
    if (!inRing(p.rings[0], x, y)) continue;
    let hole = false;
    for (let h = 1; h < p.rings.length; h++) if (inRing(p.rings[h], x, y)) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}

const regionIds = readJson('geo/country.json').features.map((f) => String(f.properties.id));
const districts = [];
for (const rid of regionIds) {
  for (const f of readJson(`geo/regions/${rid}.json`).features) {
    const polys = toPolys(f.geometry);
    const bbox = polys.reduce((b, p) => [Math.min(b[0], p.bbox[0]), Math.min(b[1], p.bbox[1]), Math.max(b[2], p.bbox[2]), Math.max(b[3], p.bbox[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    // Latest official resident population of the district, used to weight region and country totals.
    const series = f.properties.population ?? {};
    const year = Object.keys(series).sort().pop();
    districts.push({ id: String(f.properties.id), regionId: String(f.properties.regionId ?? rid), polys, bbox, official: year ? series[year] : null, officialYear: year ?? null });
  }
}

// Coarse lookup grid: each 0.1° cell lists the districts whose bbox touches it, so a pixel
// is only tested against a handful of candidates.
const LOOK = 0.1;
const allBox = districts.reduce((b, d) => [Math.min(b[0], d.bbox[0]), Math.min(b[1], d.bbox[1]), Math.max(b[2], d.bbox[2]), Math.max(b[3], d.bbox[3])], [Infinity, Infinity, -Infinity, -Infinity]);
const lookW = Math.ceil((allBox[2] - allBox[0]) / LOOK) + 1;
const lookH = Math.ceil((allBox[3] - allBox[1]) / LOOK) + 1;
const look = Array.from({ length: lookW * lookH }, () => []);
districts.forEach((d, i) => {
  const cx0 = Math.floor((d.bbox[0] - allBox[0]) / LOOK), cx1 = Math.floor((d.bbox[2] - allBox[0]) / LOOK);
  const cy0 = Math.floor((d.bbox[1] - allBox[1]) / LOOK), cy1 = Math.floor((d.bbox[3] - allBox[1]) / LOOK);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) look[cy * lookW + cx].push(i);
});

let lastDistrict = -1;
/** Index of the district containing the point, or -1. Neighbouring pixels usually share
 *  a district, so the previous answer is tried first. */
function findDistrict(x, y) {
  if (lastDistrict >= 0 && inDistrict(districts[lastDistrict], x, y)) return lastDistrict;
  const cx = Math.floor((x - allBox[0]) / LOOK), cy = Math.floor((y - allBox[1]) / LOOK);
  if (cx < 0 || cy < 0 || cx >= lookW || cy >= lookH) return -1;
  for (const i of look[cy * lookW + cx]) {
    if (i !== lastDistrict && inDistrict(districts[i], x, y)) { lastDistrict = i; return i; }
  }
  return -1;
}

// ---------------------------------------------------------------- facilities
// Facilities of each kind are dropped into 0.05° buckets; a nearest-neighbour query walks
// outwards ring by ring until no closer facility can exist.
const BUCKET = 0.05;
const KM_PER_DEG = 111.195; // length of one degree of latitude on a sphere of radius 6371 km
const RAD = Math.PI / 180;
const poiCounts = Object.fromEntries(KINDS.map((k) => [k, 0]));
const poiByKind = Object.fromEntries(KINDS.map((k) => [k, []]));
for (const rid of regionIds) {
  for (const f of readJson(`poi/${rid}.json`).features) {
    const k = f.properties.kind;
    if (!poiByKind[k] || f.geometry?.type !== 'Point') continue;
    poiByKind[k].push(f.geometry.coordinates);
    poiCounts[k]++;
  }
}
const gx0 = allBox[0] - 1, gy0 = allBox[1] - 1;
const gW = Math.ceil((allBox[2] + 1 - gx0) / BUCKET), gH = Math.ceil((allBox[3] + 1 - gy0) / BUCKET);
// The narrowest a bucket gets in kilometres (east-west, at the northern edge of the grid).
const minBucketKm = BUCKET * KM_PER_DEG * Math.cos((allBox[3] + 1) * RAD);
const maxRing = Math.max(gW, gH);
const index = KINDS.map((k) => {
  const cells = new Map();
  for (const [x, y] of poiByKind[k]) {
    const key = Math.floor((y - gy0) / BUCKET) * gW + Math.floor((x - gx0) / BUCKET);
    let arr = cells.get(key);
    if (!arr) cells.set(key, (arr = []));
    arr.push(x, y);
  }
  return cells;
});

/** Straight-line (great-circle) distance in km from a point to the nearest facility. */
function nearestKm(cells, x, y, cosLat) {
  const cx = Math.floor((x - gx0) / BUCKET), cy = Math.floor((y - gy0) / BUCKET);
  let best = Infinity; // squared distance in km², local flat-earth approximation
  let bx = 0, by = 0;
  for (let r = 0; r <= maxRing; r++) {
    for (let j = cy - r; j <= cy + r; j++) {
      if (j < 0 || j >= gH) continue;
      const edge = j === cy - r || j === cy + r;
      // Only the outline of the square is new at each ring.
      for (let i = cx - r; i <= cx + r; i += edge ? 1 : 2 * r || 1) {
        if (i < 0 || i >= gW) continue;
        const arr = cells.get(j * gW + i);
        if (!arr) continue;
        for (let p = 0; p < arr.length; p += 2) {
          const dx = (arr[p] - x) * cosLat * KM_PER_DEG, dy = (arr[p + 1] - y) * KM_PER_DEG;
          const d2 = dx * dx + dy * dy;
          if (d2 < best) { best = d2; bx = arr[p]; by = arr[p + 1]; }
        }
      }
    }
    // Everything outside ring r is at least r buckets away.
    if (best <= (r * minBucketKm) ** 2) break;
  }
  if (best === Infinity) return NaN;
  // Exact haversine distance to the winner.
  const a = Math.sin(((by - y) * RAD) / 2) ** 2 + cosLat * Math.cos(by * RAD) * Math.sin(((bx - x) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------- accumulators
function newAcc() {
  return {
    pop: 0,
    sum: new Float64Array(KINDS.length), // Σ population × distance
    over: new Float64Array(KINDS.length), // population beyond the threshold
    hist: KINDS.map(() => new Float64Array(NBINS)), // population per distance bin
  };
}
const acc = new Map();
const accOf = (id) => { let a = acc.get(id); if (!a) acc.set(id, (a = newAcc())); return a; };
const thresholds = KINDS.map((k) => THRESHOLD_KM[k]);

// ---------------------------------------------------------------- raster pass
const dataset = await findDataset();
const tifPath = await download(dataset.data_file);
const tiff = await fromFile(tifPath);
const image = await tiff.getImage();
const W = image.getWidth(), H = image.getHeight();
const [originX, originY] = image.getOrigin();
const [resX, resY] = image.getResolution(); // resY is negative: rows run north to south
const noData = image.getGDALNoData();
console.log(`[access] raster ${W}×${H}, pixel ${(resX * 3600).toFixed(2)}″, nodata ${noData}`);

let cells = 0, rasterPop = 0, unassignedPop = 0, unassignedCells = 0;
const dist = new Float64Array(KINDS.length);
for (let row0 = 0; row0 < H; row0 += ROWS_PER_STRIP) {
  const row1 = Math.min(H, row0 + ROWS_PER_STRIP);
  const [band] = await image.readRasters({ window: [0, row0, W, row1], samples: [0] });
  for (let r = row0; r < row1; r++) {
    const y = originY + (r + 0.5) * resY;
    const cosLat = Math.cos(y * RAD);
    const off = (r - row0) * W;
    for (let c = 0; c < W; c++) {
      const v = band[off + c];
      if (!(v > 0) || v === noData) continue;
      const x = originX + (c + 0.5) * resX;
      rasterPop += v;
      const di = findDistrict(x, y);
      if (di < 0) { unassignedPop += v; unassignedCells++; continue; }
      cells++;
      for (let k = 0; k < KINDS.length; k++) dist[k] = nearestKm(index[k], x, y, cosLat);
      const a = accOf(districts[di].id);
      a.pop += v;
      for (let k = 0; k < KINDS.length; k++) {
        a.sum[k] += v * dist[k];
        if (dist[k] > thresholds[k]) a.over[k] += v;
        a.hist[k][Math.min(NBINS - 1, Math.floor(dist[k] / BIN_KM))] += v;
      }
    }
  }
}

// ---------------------------------------------------------------- output
/** Population-weighted percentile from a histogram, interpolated inside the bin. */
function percentile(hist, total, q) {
  const target = total * q;
  let run = 0;
  for (let i = 0; i < NBINS; i++) {
    if (hist[i] > 0 && run + hist[i] >= target) return (i + (target - run) / hist[i]) * BIN_KM;
    run += hist[i];
  }
  return NBINS * BIN_KM;
}
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;

// Roll districts up into regions and the country. Each district's grid is rescaled so that
// its total equals the official district population; popGrid keeps the raw grid total.
const empty = [];
const gridPop = new Map(); // raw grid totals of the rolled-up areas
for (const d of districts) {
  const a = acc.get(d.id);
  if (!a || !(a.pop > 0)) { empty.push(d.id); continue; }
  const w = d.official > 0 ? d.official / a.pop : 1;
  for (const id of [d.regionId, COUNTRY]) {
    const t = accOf(id);
    t.pop += a.pop * w;
    gridPop.set(id, (gridPop.get(id) ?? 0) + a.pop);
    for (let k = 0; k < KINDS.length; k++) {
      t.sum[k] += a.sum[k] * w;
      t.over[k] += a.over[k] * w;
      const src = a.hist[k], dst = t.hist[k];
      for (let b = 0; b < NBINS; b++) if (src[b] > 0) dst[b] += src[b] * w;
    }
  }
}

const areas = {};
for (const id of [COUNTRY, ...regionIds, ...districts.map((d) => d.id)]) {
  const a = acc.get(id);
  if (!a || !(a.pop > 0)) continue;
  const row = { popGrid: Math.round(gridPop.get(id) ?? a.pop) };
  KINDS.forEach((k, i) => {
    row[k] = { meanKm: r2(a.sum[i] / a.pop), share: r3(a.over[i] / a.pop), p90Km: r2(percentile(a.hist[i], a.pop, 0.9)) };
  });
  areas[id] = row;
}
const officialYears = [...new Set(districts.map((d) => d.officialYear).filter(Boolean))].sort();

const out = {
  generatedAt: new Date().toISOString(),
  meta: {
    population: {
      source: WP_NAME,
      url: `https://hub.worldpop.org/geodata/summary?id=${dataset.id}`,
      doi: dataset.doi,
      year: Number(WP_YEAR),
      licence: 'CC BY 4.0',
    },
    facilities: { source: 'OpenStreetMap contributors', licence: 'ODbL', counts: poiCounts },
    method:
      'Each populated 100 m WorldPop pixel is assigned to a district by a point-in-polygon test on its centre. ' +
      'For every pixel the great-circle distance to the nearest OpenStreetMap school, kindergarten, clinic and hospital ' +
      '(anywhere in the country, not only in the same district) is measured. meanKm is the population-weighted mean distance, ' +
      'p90Km the population-weighted 90th percentile (9 out of 10 residents live closer than this), and share is the share of ' +
      'the gridded population living farther than thresholdsKm for that kind. District figures use the grid as is. ' +
      'Region and country figures combine the districts, each weighted by its official resident population ' +
      '(boundary file, ' + officialYears.join('/') + '), because the grid allocates people between some districts poorly ' +
      '(for example inside Tashkent city). popGrid is the unadjusted 2020 grid total inside the boundary.',
    note:
      'Distances are straight-line and understate real travel distance along roads. Results reflect only the facilities ' +
      'mapped in OpenStreetMap: where clinics or kindergartens are missing from the map (coverage differs by region, ' +
      'see poiCounts and officialSchools in index.json), distances are overstated. Facilities across the national border ' +
      'are not counted. Population is a modelled estimate for 2020, not a census count, while the facilities are the current ' +
      'OpenStreetMap state; popGrid is the 2020 grid total for the area and differs from current official statistics.',
    thresholdsKm: THRESHOLD_KM,
    gridPopulationTotal: Math.round(rasterPop),
    gridPopulationOutsideBoundaries: Math.round(unassignedPop),
    populatedCells: cells,
    districtWeights: { source: 'official resident population of districts, from the boundary files', year: officialYears.at(-1) ?? null },
    areasWithoutGridPopulation: empty,
  },
  areas,
};
const bytes = writeJson('stats/access.json', out);

console.log(`[access] populated pixels ${cells}, raster total ${Math.round(rasterPop)}, outside boundaries ${Math.round(unassignedPop)} (${unassignedCells} px)`);
console.log(`[access] facilities ${JSON.stringify(poiCounts)}`);
console.log(`[access] country ${JSON.stringify(areas[COUNTRY])}`);
if (empty.length) console.log(`[access] areas without gridded population: ${empty.join(', ')}`);
console.log(`[access] wrote stats/access.json — ${Object.keys(areas).length} areas, ${bytes} bytes, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
