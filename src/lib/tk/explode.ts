// The exploded diagram: a square of Tashkent cut out of the map and pulled apart into stacked plates
// (satellite on the ground, greenery and water, minutes on foot, residents, streets and facilities, buildings).
import { LngLat, Marker } from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import { CANOPY_RAMP, MIN15, POP_RAMP, walkColor } from "./data";
import type { TkData } from "./data";

export const CUT_R = 520; // half the side of the square, metres

type PlateId = "sat" | "green" | "walk" | "pop" | "roads" | "bld";
export type ExplodeTexts = Partial<Record<PlateId, [string, string]>>;
export type CutStats = {
  pop: number; far: number | null; canopy: number | null; bld: number; roadKm: number;
  n: { school: number; kindergarten: number; clinic: number };
};
export type ExplodeOptions = {
  center: { lng: number; lat: number };
  metric: "ds" | "dk" | "dc" | "dp";
  data: TkData;
  /** ids of layers hidden while the plates are apart; their visibility is put back on collapse */
  hide: string[];
  texts: (s: CutStats) => ExplodeTexts;
  popScale?: (districtIndex: number) => number;
  signal?: AbortSignal;
  /** width in px taken by the panels beside the map, kept free when the stack is fitted (default 560) */
  sidePad?: number;
};

// Plates from the ground up. `h` is the height of a layer above its plate (null: every feature has its own `h`).
// `late` layers are placed once and faded in; `part` layers share a plate and have no label of their own.
type Layer = { id: string; level: number; h: number | null; late?: boolean; part?: boolean; opacity?: number };
const LAYERS: Layer[] = [
  { id: "green", level: 1, h: 2 },
  { id: "park", level: 1, h: 3, part: true },
  { id: "water", level: 1, h: 4, part: true },
  { id: "walk", level: 2, h: 2 },
  { id: "pop", level: 3, h: null, late: true },
  { id: "roads", level: 4, h: 1.5 },
  { id: "poi", level: 4, h: 60, part: true },
  { id: "shade", level: 5, h: 0.6, part: true, late: true, opacity: 0.18 },
  { id: "bld", level: 5, h: null, late: true },
];
const LABELS: { id: PlateId; level: number }[] = [
  { id: "sat", level: 0 }, { id: "green", level: 1 }, { id: "walk", level: 2 },
  { id: "pop", level: 3 }, { id: "roads", level: 4 }, { id: "bld", level: 5 },
];
const TOP = 5, GAP = 290, PITCH = 71, BEARING = -34, DURATION = 2200;
const PAPER = "#F4F7F6", SHEET = "#FFFFFF", SHEET_TOP = "#E1E8E6";
const INK = "#13243F";
const ROAD = { main: "#4A5A70", tertiary: "#7C8B88", other: "#A9B4B2" };
const WATER = "#7DA7D4", PARK = "#79A455";
const POI: Record<string, string> = { school: "#008C7E", kindergarten: "#C8862A", clinic: "#2F5D9E" };
const SUN = [0.5, 0.866]; // the shadows fall to the north-north-east
const SAT_URL = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg";
const SAT_ATTR = "Sentinel-2 cloudless 2025 © EOX (CC BY-NC-SA 4.0)";
const NOW = { duration: 0, delay: 0 };
const MASK = "xp-mask", SHEETS = "xp-sheets", SAT = "xp-sat";
const srcId = (L: Layer) => `xp-cut-${L.id}`;
const layId = (L: Layer) => `xp-cut-${L.id}-x`;

type Box = [number, number, number, number];
type Props = { c: string; h?: number };
type Poly = Feature<Polygon | MultiPolygon, Props>;
type Nested = number[] | Nested[];
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const fc = (features: Poly[]): FeatureCollection => ({ type: "FeatureCollection", features });

type Phase = "idle" | "building" | "opening" | "open" | "closing";
type Hidden = { id: string; was: unknown };
const S = {
  phase: "idle" as Phase,
  run: 0,                       // changes whenever a pending build has to be dropped
  t: 0,                         // 0 = flat city, 1 = plates apart
  anim: 0,
  done: null as ((finished: boolean) => void) | null,
  closing: null as Promise<void> | null,
  box: null as Box | null,
  texts: {} as ExplodeTexts,
  labels: [] as { marker: Marker; level: number }[],
  placer: null as (() => void) | null,
  hidden: [] as Hidden[],
  back: null as { pitch: number; bearing: number } | null,   // the view to return to on collapse
  maxPitch: null as number | null,
  clamped: null as boolean | null,
  swayOff: null as (() => void) | null,
};

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const degPerMetre = (lat: number) => ({ mLat: 1 / 111320, mLon: 1 / (111320 * Math.cos(lat * Math.PI / 180)) });

function cutBox(c: { lng: number; lat: number }, R = CUT_R): Box {
  const { mLat, mLon } = degPerMetre(c.lat);
  return [c.lng - R * mLon, c.lat - R * mLat, c.lng + R * mLon, c.lat + R * mLat];
}
const inBox = (p: number[], b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
const coordsOf = (g: Geometry): Nested | null => ("coordinates" in g ? (g.coordinates as Nested) : null);
const firstPoint = (a: Nested): number[] => { let p = a; while (typeof p[0] !== "number") p = p[0] as Nested; return p as number[]; };
const anyIn = (a: Nested, b: Box): boolean => (typeof a[0] === "number" ? inBox(a as number[], b) : (a as Nested[]).some(x => anyIn(x, b)));
const square = (lon: number, lat: number, half: number): Position[][] => {
  const dx = half / (111320 * Math.cos(lat * Math.PI / 180)), dy = half / 111320;
  return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]];
};
const poly = (coordinates: Position[][], properties: Props): Poly => ({ type: "Feature", properties, geometry: { type: "Polygon", coordinates } });

/* ---------- cutting the square ---------- */

// Sutherland–Hodgman clip of a ring to an axis-aligned box
function clipRing(ring: Position[], b: Box): Position[] | null {
  let pts = ring;
  const edges: [0 | 1, number, 1 | -1][] = [[0, b[0], 1], [0, b[2], -1], [1, b[1], 1], [1, b[3], -1]]; // axis, value, side to keep
  for (const [ax, v, sgn] of edges) {
    const out: Position[] = [], inside = (p: Position) => sgn * (p[ax] - v) >= 0;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci !== pi) {
        const k = (v - prev[ax]) / (cur[ax] - prev[ax]);
        out.push(ax === 0 ? [v, prev[1] + k * (cur[1] - prev[1])] : [prev[0] + k * (cur[0] - prev[0]), v]);
      }
      if (ci) out.push(cur);
    }
    pts = out;
    if (!pts.length) return null;
  }
  if (pts.length < 3) return null;
  pts.push(pts[0]);
  return pts;
}
function clipFeature(f: Poly, b: Box): Poly | null {
  const clipPoly = (rings: Position[][]): Position[][] | null => {
    const outer = clipRing(rings[0], b);
    if (!outer) return null;
    return [outer, ...rings.slice(1).map(r => clipRing(r, b)).filter((r): r is Position[] => !!r)];
  };
  const g = f.geometry;
  if (g.type === "Polygon") {
    const coordinates = clipPoly(g.coordinates);
    return coordinates ? { ...f, geometry: { type: "Polygon", coordinates } } : null;
  }
  const coordinates = g.coordinates.map(clipPoly).filter((p): p is Position[][] => !!p);
  return coordinates.length ? { ...f, geometry: { type: "MultiPolygon", coordinates } } : null;
}
const clipAll = (features: Poly[], b: Box) => fc(features.map(f => clipFeature(f, b)).filter((f): f is Poly => !!f));

/** building outlines the loaded tiles hold inside the square: tells when the tiles have arrived */
function countBuildings(map: MapLibreMap, box: Box) {
  if (!map.getSource("tk")) return 0;
  let n = 0;
  for (const f of map.querySourceFeatures("tk", { sourceLayer: "buildings" })) {
    const co = coordsOf(f.geometry);
    if (co && inBox(firstPoint(co), box)) n++;
  }
  return n;
}

/** every plate of the square, from the loaded zoom-14 tiles and the 90 m cells, with the figures of the same square */
function buildCut(map: MapLibreMap, o: ExplodeOptions, box: Box): { files: Record<string, FeatureCollection>; stats: CutStats } {
  const { mLat, mLon } = degPerMetre(o.center.lat);
  const hasTiles = !!map.getSource("tk");

  const seen = new Set<string | number>(), bld: Poly[] = [], shade: Poly[] = [];
  for (const f of hasTiles ? map.querySourceFeatures("tk", { sourceLayer: "buildings" }) : []) {
    const g = f.geometry;
    if (g.type !== "Polygon" && g.type !== "MultiPolygon") continue;
    const key = f.id ?? JSON.stringify(firstPoint(g.coordinates));
    if (seen.has(key) || !anyIn(g.coordinates, box)) continue;
    seen.add(key);
    const h = Number(f.properties?.height_m) || 6;
    bld.push({ type: "Feature", properties: { h, c: "#FFFFFF" }, geometry: g });
    // a shadow is the footprint swept away from the sun: three copies along the way stand in for the sweep
    const len = Math.min(h, 70) * 0.85;
    for (const k of [1 / 3, 2 / 3, 1]) {
      const dx = SUN[0] * len * k * mLon, dy = SUN[1] * len * k * mLat;
      const ring = (r: Position[]) => r.map(p => [p[0] + dx, p[1] + dy]);
      shade.push({
        type: "Feature", properties: { c: INK },
        geometry: g.type === "Polygon" ? { type: "Polygon", coordinates: g.coordinates.map(ring) } : { type: "MultiPolygon", coordinates: g.coordinates.map(p => p.map(ring)) },
      });
    }
  }

  // a line becomes a strip of rectangles, one per segment that touches the square
  const quads = (line: Position[], half: number, props: Props) => {
    const out: Poly[] = [];
    let len = 0;
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i];
      if (!inBox(p, box) && !inBox(q, box)) continue;
      const dx = (q[0] - p[0]) / mLon, dy = (q[1] - p[1]) / mLat, L = Math.hypot(dx, dy) || 1;
      const ox = -dy / L * half * mLon, oy = dx / L * half * mLat;
      out.push(poly([[[p[0] + ox, p[1] + oy], [q[0] + ox, q[1] + oy], [q[0] - ox, q[1] - oy], [p[0] - ox, p[1] - oy], [p[0] + ox, p[1] + oy]]], props));
      len += L;
    }
    return { out, len };
  };
  const lines = (g: Geometry): Position[][] => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []);

  const roads: Poly[] = [], seenSt = new Set<string>();
  let roadM = 0;
  for (const f of hasTiles ? map.querySourceFeatures("tk", { sourceLayer: "streets" }) : []) {
    const ls = lines(f.geometry);
    if (!ls.length) continue;
    // the same street comes once per tile it crosses
    const key = JSON.stringify(ls[0]) + ls.length;
    if (seenSt.has(key)) continue;
    seenSt.add(key);
    const hw = f.properties?.highway, main = hw === "primary" || hw === "secondary" || hw === "trunk";
    const half = main ? 9 : hw === "tertiary" ? 6 : 3.4, c = main ? ROAD.main : hw === "tertiary" ? ROAD.tertiary : ROAD.other;
    for (const l of ls) { const q = quads(l, half, { c }); roads.push(...q.out); roadM += q.len; }
  }

  const water = (o.data.water?.features ?? []).flatMap(f => {
    const kind = f.properties?.kind, half = kind === "river" || kind === "canal" ? 7 : 3.5;
    return lines(f.geometry).flatMap(l => quads(l, half, { c: WATER }).out);
  });
  const park: Poly[] = [];
  for (const f of o.data.parks?.features ?? []) {
    const g = f.geometry;
    if ((g.type === "Polygon" || g.type === "MultiPolygon") && anyIn(g.coordinates, box)) park.push({ type: "Feature", properties: { c: PARK }, geometry: g });
  }

  const disc = (lon: number, lat: number, r: number): Position[][] => {
    const ring: Position[] = [];
    for (let i = 0; i <= 20; i++) { const a = i / 20 * 2 * Math.PI; ring.push([lon + r * Math.cos(a) * mLon, lat + r * Math.sin(a) * mLat]); }
    return [ring];
  };
  const n = { school: 0, kindergarten: 0, clinic: 0 };
  const poi: Poly[] = [];
  for (const s of o.data.sites) {
    if (!inBox([s.lon, s.lat], box)) continue;
    if (s.k in n) n[s.k]++;
    poi.push(poly(disc(s.lon, s.lat, 30), { c: POI[s.k] ?? POI.clinic }));
  }

  // the cells: canopy, minutes on foot and residents of the same squares
  const green: Poly[] = [], walk: Poly[] = [], pop: Poly[] = [];
  const C = o.data.cells, ex = 44 * mLon, ey = 44 * mLat;
  let people = 0, reached = 0, far = 0, crowns = 0, lived = 0;
  if (C) {
    const dist = C[o.metric];
    for (let i = 0; i < C.lon.length; i++) {
      const lon = C.lon[i], lat = C.lat[i];
      // cells that reach into the square are drawn too and cut at its edge
      if (lon < box[0] - ex || lon > box[2] + ex || lat < box[1] - ey || lat > box[3] + ey) continue;
      const ca = C.ca ? C.ca[i] : 0, d = dist ? dist[i] : -1, p = C.pop[i];
      green.push(poly(square(lon, lat, 45), { c: CANOPY_RAMP[ca < 5 ? 0 : ca < 12 ? 1 : ca < 20 ? 2 : ca < 30 ? 3 : 4] }));
      walk.push(poly(square(lon, lat, 45), { c: walkColor(d) }));
      if (p >= 1) pop.push(poly(square(lon, lat, 39), { c: POP_RAMP[p < 41 ? 0 : p < 81 ? 1 : p < 162 ? 2 : p < 324 ? 3 : 4], h: 5 + Math.min(p, 420) * 0.5 }));
      // the figures count the cells whose centre is in the square and where somebody lives
      if (!p || !inBox([lon, lat], box)) continue;
      const res = p * (o.popScale ? o.popScale(C.di[i]) : 1);
      people += res; lived++; crowns += ca;
      if (d >= 0) { reached += res; if (d > MIN15) far += res; }
    }
  }

  return {
    files: { green: fc(green), park: fc(park), water: fc(water), walk: fc(walk), pop: fc(pop), roads: fc(roads), poi: fc(poi), shade: fc(shade), bld: fc(bld) },
    stats: {
      pop: people, far: reached ? far / reached : null, canopy: C?.ca && lived ? crowns / lived / 100 : null,
      bld: bld.length, roadKm: roadM / 1000, n,
    },
  };
}

/* ---------- layers of the diagram ---------- */

const heightExpr = (L: Layer, t: number) => {
  const base = L.level * GAP * t;
  return L.h == null ? ["+", base, ["coalesce", ["get", "h"], 6]] : base + L.h;
};
const geo = (map: MapLibreMap, id: string) => map.getSource(id) as GeoJSONSource | undefined;

// the paper mask around the square, the cards and one extrusion layer per plate; made once, on top of everything
function ensureDiagram(map: MapLibreMap) {
  if (map.getSource(MASK)) return;
  map.addSource(MASK, { type: "geojson", data: EMPTY });
  map.addLayer({ id: MASK, type: "fill", source: MASK, layout: { visibility: "none" }, paint: { "fill-color": PAPER, "fill-opacity": 0, "fill-opacity-transition": NOW, "fill-antialias": false } });
  map.addSource(SHEETS, { type: "geojson", data: EMPTY });
  map.addLayer({
    id: SHEETS, type: "fill-extrusion", source: SHEETS, layout: { visibility: "none" },
    paint: { "fill-extrusion-color": ["to-color", ["get", "c"], SHEET], "fill-extrusion-opacity": 0.97, "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"] },
  });
  for (const L of LAYERS) {
    map.addSource(srcId(L), { type: "geojson", data: EMPTY });
    map.addLayer({
      id: layId(L), type: "fill-extrusion", source: srcId(L), layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": ["to-color", ["get", "c"], "#CBD6D3"], "fill-extrusion-opacity": L.opacity ?? 1,
        "fill-extrusion-base": 0, "fill-extrusion-height": 0, "fill-extrusion-vertical-gradient": true,
        "fill-extrusion-base-transition": NOW, "fill-extrusion-height-transition": NOW,
      },
    });
    map.setPaintProperty(layId(L), "fill-extrusion-height", heightExpr(L, 0));
  }
}
// layers added to the map after the diagram was made must not cover it
function raise(map: MapLibreMap) {
  for (const id of [MASK, SHEETS, ...LAYERS.map(layId)]) map.moveLayer(id);
}
// the satellite image lies on the ground inside the square; the source is bounded, so only the tiles of the square are fetched
function setGround(map: MapLibreMap, box: Box | null) {
  if (map.getLayer(SAT)) map.removeLayer(SAT);
  if (map.getSource(SAT)) map.removeSource(SAT);
  if (!box) return;
  map.addSource(SAT, { type: "raster", tiles: [SAT_URL], tileSize: 256, maxzoom: 15, bounds: box, attribution: SAT_ATTR });
  map.addLayer({ id: SAT, type: "raster", source: SAT, paint: { "raster-opacity": 0, "raster-opacity-transition": NOW, "raster-fade-duration": 0 } }, MASK);
}
function setMask(map: MapLibreMap, box: Box | null) {
  const src = geo(map, MASK);
  if (!src) return;
  if (!box) { src.setData(EMPTY); return; }
  const o = [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2];
  src.setData({
    type: "Feature", properties: {}, geometry: {
      type: "Polygon", coordinates: [
        [[o[0], o[1]], [o[2], o[1]], [o[2], o[3]], [o[0], o[3]], [o[0], o[1]]],
        [[box[0], box[1]], [box[0], box[3]], [box[2], box[3]], [box[2], box[1]], [box[0], box[1]]]],
    },
  });
}
function place(map: MapLibreMap, late: boolean, t: number) {
  for (const L of LAYERS) {
    if (!!L.late !== late || !map.getLayer(layId(L))) continue;
    map.setPaintProperty(layId(L), "fill-extrusion-base", L.level * GAP * t);
    map.setPaintProperty(layId(L), "fill-extrusion-height", heightExpr(L, t));
  }
}
// the plates that move every frame; the surroundings fade to paper and the satellite image comes up in the square
function setExplode(map: MapLibreMap, t: number) {
  t = Math.max(0, t);
  place(map, false, t);
  const k = Math.min(1, t * 1.6);
  if (map.getLayer(MASK)) map.setPaintProperty(MASK, "fill-opacity", k);
  if (map.getLayer(SAT)) map.setPaintProperty(SAT, "raster-opacity", k);
  S.t = t;
}
// Buildings, shadows and resident columns have a height of their own for every feature. Moving those every frame would
// rebuild the layer every frame, so they are set on their plates once and fade in when the plates arrive.
function showLate(map: MapLibreMap, on: boolean, ms: number) {
  for (const L of LAYERS) {
    if (!L.late || !map.getLayer(layId(L))) continue;
    map.setPaintProperty(layId(L), "fill-extrusion-opacity-transition", { duration: ms, delay: 0 });
    map.setPaintProperty(layId(L), "fill-extrusion-opacity", on ? (L.opacity ?? 1) : 0);
  }
}
// the cards under the plates: a thin slab per level above the ground
function setSheets(map: MapLibreMap, t: number) {
  const b = S.box, src = geo(map, SHEETS);
  if (!b || !src) return;
  const sq = [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]];
  const features: Feature[] = [];
  for (let lv = 1; lv <= TOP; lv++) {
    features.push({ type: "Feature", properties: { c: lv === TOP ? SHEET_TOP : SHEET, base: Math.max(0, lv * GAP * t - 5), top: lv * GAP * t }, geometry: { type: "Polygon", coordinates: sq } });
  }
  src.setData({ type: "FeatureCollection", features });
  map.setLayoutProperty(SHEETS, "visibility", t > 0.02 ? "visible" : "none");
}
function setHidden(map: MapLibreMap, ids: string[]) {
  for (const id of ids) {
    if (!map.getLayer(id) || S.hidden.some(h => h.id === id)) continue;
    S.hidden.push({ id, was: map.getLayoutProperty(id, "visibility") });
    map.setLayoutProperty(id, "visibility", "none");
  }
}
function restoreHidden(map: MapLibreMap) {
  for (const h of S.hidden) if (map.getLayer(h.id)) map.setLayoutProperty(h.id, "visibility", h.was === "none" ? "none" : "visible");
  S.hidden = [];
}
// everything back as it was before the plates were pulled apart
function endDiagram(map: MapLibreMap) {
  S.box = null;
  for (const L of LAYERS) {
    geo(map, srcId(L))?.setData(EMPTY);
    if (map.getLayer(layId(L))) map.setLayoutProperty(layId(L), "visibility", "none");
  }
  place(map, true, 0);
  setGround(map, null);
  setMask(map, null);
  for (const id of [MASK, SHEETS]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  restoreHidden(map);
  map.getContainer().classList.remove("map-exploded");
  if (S.maxPitch != null) map.setMaxPitch(S.maxPitch);
  if (S.clamped != null) map.setCenterClampedToGround(S.clamped);
  S.maxPitch = null; S.clamped = null; S.back = null;
}

/* ---------- labels beside the plates ---------- */

// Screen position of a point `altitude` metres above the ground. The map can only project a point lifted by its terrain,
// so the height is handed over as the answer of a stand-in terrain.
function screenAt(map: MapLibreMap, at: LngLat, altitude: number) {
  const lift = { getElevationForLngLat: () => altitude, getElevationForLngLatZoom: () => altitude };
  type Terrain = Parameters<typeof map.transform.locationToScreenPoint>[1];
  return map.transform.locationToScreenPoint(at, lift as unknown as Terrain);
}
function fillLabel(el: HTMLElement, id: PlateId) {
  const [title, sub] = S.texts[id] ?? ["", ""];
  el.replaceChildren();
  const body = document.createElement("div"), b = document.createElement("b");
  b.textContent = title;
  body.append(b);
  if (sub) { const s = document.createElement("small"); s.textContent = sub; body.append(s); }
  el.append(document.createElement("i"), body);
}
// a name and a figure beside every plate, on a leader line; they keep to the corner that is right-most on screen
function addPlateLabels(map: MapLibreMap) {
  const b = S.box;
  if (!b) return;
  const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(c => new LngLat(c[0], c[1]));
  for (const L of LABELS) {
    if (!S.texts[L.id]) continue;
    const el = document.createElement("div");
    el.className = "plate-lbl";
    fillLabel(el, L.id);
    S.labels.push({ marker: new Marker({ element: el, anchor: "left" }).setLngLat(corners[0]).addTo(map), level: L.level });
  }
  const placer = () => {
    const corner = corners.reduce((a, c) => (map.project(c).x > map.project(a).x ? c : a));
    // a marker is drawn where the map projects its place; the offset moves it up to its plate
    const ground = map.project(corner);
    for (const { marker, level } of S.labels) {
      const at = marker.getLngLat();
      if (at.lng !== corner.lng || at.lat !== corner.lat) marker.setLngLat(corner);
      const p = screenAt(map, corner, level * GAP * S.t);
      marker.setOffset([p.x - ground.x + 10, p.y - ground.y]);
    }
  };
  placer();
  S.placer = placer;
  map.on("render", placer);
}
function clearPlateLabels(map: MapLibreMap) {
  for (const l of S.labels) l.marker.remove();
  S.labels = [];
  if (S.placer) { map.off("render", S.placer); S.placer = null; }
}

/* ---------- the animation ---------- */

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number) => a + (((b - a + 540) % 360) - 180) * k;
// the zoom at which the whole stack, with its labels, fits the map
function fitZoom(map: MapLibreMap, lat: number, sidePad: number) {
  const el = map.getContainer(), p = PITCH * Math.PI / 180, wide = 1.42 * 2 * CUT_R;
  const tall = TOP * GAP * Math.sin(p) + wide * Math.cos(p) + 90;
  const mpp = Math.max(tall / (0.8 * el.clientHeight), wide / Math.max(260, el.clientWidth - sidePad));
  return Math.log2(78271.517 * Math.cos(lat * Math.PI / 180) / mpp);
}
function stopAnim() {
  cancelAnimationFrame(S.anim);
  S.anim = 0;
  const done = S.done;
  S.done = null;
  done?.(false);
}
type Camera = { lng: number; lat: number; z: number; p: number; b: number; e: number };
// Plates and camera are driven frame by frame together: the camera pivots around the middle of the stack.
// Resolves true when the animation ran to its end, false when something else took over.
function animate(map: MapLibreMap, to: 0 | 1, target: Omit<Camera, "e">, onEnd: () => void): Promise<boolean> {
  stopAnim();
  clearPlateLabels(map);
  const c = map.getCenter();
  const cam0: Camera = { lng: c.lng, lat: c.lat, z: map.getZoom(), p: map.getPitch(), b: map.getBearing(), e: map.getCenterElevation() };
  const cam1: Camera = { ...target, e: to ? TOP / 2 * GAP : 0 };
  const from = S.t, t0 = performance.now(), dur = reducedMotion() ? 0 : DURATION;
  return new Promise(resolve => {
    S.done = resolve;
    const step = (now: number) => {
      const k = dur > 0 ? Math.min(1, Math.max(0, (now - t0) / dur)) : 1;
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const t = from + (to - from) * e;
      setExplode(map, t);
      setSheets(map, t);
      map.getContainer().classList.toggle("map-exploded", t > 0.15);
      map.jumpTo({ center: [lerp(cam0.lng, cam1.lng, e), lerp(cam0.lat, cam1.lat, e)], zoom: lerp(cam0.z, cam1.z, e), pitch: lerp(cam0.p, cam1.p, e), bearing: lerpAngle(cam0.b, cam1.b, e) });
      map.setCenterElevation(lerp(cam0.e, cam1.e, e));
      if (k < 1) { S.anim = requestAnimationFrame(step); return; }
      S.anim = 0; S.done = null;
      onEnd();
      resolve(true);
    };
    S.anim = requestAnimationFrame(step);
  });
}

// a slow swing of the bearing, ±14° over 20 s, until the map is touched
function sway(map: MapLibreMap) {
  if (reducedMotion()) return;
  const start = map.getBearing(), t0 = performance.now(), el = map.getCanvasContainer();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const ev of ["mousedown", "wheel", "touchstart"]) el.removeEventListener(ev, stop, true);
    if (S.swayOff === stop) S.swayOff = null;
  };
  const step = (now: number) => {
    map.setBearing(start + 14 * Math.sin((now - t0) / 1000 * 2 * Math.PI / 20));
    raf = requestAnimationFrame(step);
  };
  for (const ev of ["mousedown", "wheel", "touchstart"]) el.addEventListener(ev, stop, { capture: true, passive: true });
  S.swayOff = stop;
  raf = requestAnimationFrame(step);
}

/* ---------- waiting for the tiles ---------- */

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
// The buildings and streets of the square are read from the vector tiles the map holds, so the tiles have to be there
// first: wait until the number of buildings found in the square has stopped growing.
async function tilesFor(map: MapLibreMap, box: Box, still: () => boolean, max = 8000) {
  if (!map.getSource("tk")) return;
  const t0 = performance.now();
  let last = -1, same = 0;
  while (performance.now() - t0 < max) {
    await sleep(300);
    if (!still()) return;
    if (map.isMoving()) { same = 0; continue; }
    const n = countBuildings(map, box);
    same = n === last ? same + 1 : 0;
    last = n;
    if (same >= 1 && map.isSourceLoaded("tk")) return;
  }
}

/* ---------- public ---------- */

export function isExploded() {
  return S.phase === "opening" || S.phase === "open";
}

/** Wait for the zoom-14 tiles of the square (looking straight down first), cut the square and pull it apart.
 *  Resolves with the figures of the square when the plates are apart; null when ignored or dropped. */
export async function explode(map: MapLibreMap, o: ExplodeOptions): Promise<CutStats | null> {
  if (S.phase !== "idle" || o.signal?.aborted) return null;
  const run = ++S.run;
  S.phase = "building";
  const still = () => S.run === run && !o.signal?.aborted;
  const drop = () => { if (S.run === run) S.phase = "idle"; return null; };
  const back = { pitch: map.getPitch(), bearing: map.getBearing() };
  const c = { lng: o.center.lng, lat: o.center.lat }, box = cutBox(c);

  // straight down only a few tiles are needed, and they hold every building of the square
  map.easeTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 14.4), pitch: 0, duration: reducedMotion() ? 0 : 800 });
  await tilesFor(map, box, still);
  if (!still()) return drop();

  const { files, stats } = buildCut(map, o, box);
  ensureDiagram(map);
  raise(map);
  S.box = box;
  S.back = back;
  S.texts = o.texts(stats);
  for (const L of LAYERS) {
    geo(map, srcId(L))?.setData(clipAll((files[L.id]?.features ?? []) as Poly[], box));
    map.setLayoutProperty(layId(L), "visibility", "visible");
  }
  setMask(map, box);
  setGround(map, box);
  for (const id of [MASK, SHEETS]) map.setLayoutProperty(id, "visibility", "visible");
  setHidden(map, o.hide);
  showLate(map, false, 0);
  place(map, true, 1);
  // the stack is looked at from a steeper angle than most maps allow
  if (map.getMaxPitch() < PITCH) { S.maxPitch = map.getMaxPitch(); map.setMaxPitch(PITCH); }
  S.clamped = map.getCenterClampedToGround();
  map.setCenterClampedToGround(false);

  S.phase = "opening";
  await animate(map, 1, { lng: c.lng, lat: c.lat, z: fitZoom(map, c.lat, o.sidePad ?? 560), p: PITCH, b: BEARING }, () => {
    S.phase = "open";
    showLate(map, true, 420);
    addPlateLabels(map);
    sway(map);
  });
  return stats;
}

/** animate back; resolves when the city is back and the hidden layers are restored */
export function collapse(map: MapLibreMap): Promise<void> {
  if (S.phase === "building") { S.run++; S.phase = "idle"; return Promise.resolve(); }
  if (S.phase === "closing") return S.closing ?? Promise.resolve();
  if (S.phase === "idle") return Promise.resolve();
  S.phase = "closing";
  S.swayOff?.();
  showLate(map, false, 160);
  const c = map.getCenter();
  const target = { lng: c.lng, lat: c.lat, z: Math.max(map.getZoom(), 14.3), p: S.back?.pitch ?? 58, b: S.back?.bearing ?? map.getBearing() };
  const closing: Promise<void> = animate(map, 0, target, () => { endDiagram(map); S.phase = "idle"; })
    .then(() => { if (S.closing === closing) S.closing = null; });
  S.closing = closing;
  return closing;
}

/** instant reset, without the camera move (leaving the city view, unmount) */
export function resetExplode(map: MapLibreMap): void {
  const active = S.phase !== "idle" && S.phase !== "building";
  S.run++;
  S.swayOff?.();
  stopAnim();
  S.phase = "idle";
  S.t = 0;
  try {
    clearPlateLabels(map);
    if (!map.getSource(MASK)) return;
    setExplode(map, 0);
    setSheets(map, 0);
    endDiagram(map);
    if (active) map.setCenterElevation(0);
  } catch {
    // the map may already have been removed
    S.labels = []; S.placer = null; S.hidden = []; S.box = null; S.maxPitch = null; S.clamped = null; S.back = null;
  }
}
