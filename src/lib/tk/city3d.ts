// Tashkent in 3D: 257 thousand buildings and the streets as vector tiles; every building carries the walking distance
// along the streets to the nearest school, kindergarten, clinic and park. From zoom 13 the tiles hold every building,
// the zoom-12 tiles only the large and the tall ones; residents per 90 m cell stand in for the rest from afar.
import type { Map as MapLibreMap, GeoJSONSource, ExpressionSpecification, FilterSpecification } from "maplibre-gl";
import type { FeatureCollection, Feature, Polygon } from "geojson";
import { ACCESS_PROP, NO_DATA, TK, WALK_RAMP, WALK_STEPS_M, type TkMeta, type WalkMode } from "./data";
import { KIND_COLOR } from "@/lib/mapStyle";

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const SUN: [number, number] = [0.5, 0.866];   // shadows fall to the north-north-east, as the light of the map does
const HEIGHT: ExpressionSpecification = ["coalesce", ["get", "height_m"], 6];

const stepColor = (prop: string): ExpressionSpecification => ["step", ["coalesce", ["get", prop], -1], NO_DATA,
  0, WALK_RAMP[0], WALK_STEPS_M[0], WALK_RAMP[1], WALK_STEPS_M[1], WALK_RAMP[2], WALK_STEPS_M[2], WALK_RAMP[3], WALK_STEPS_M[3], WALK_RAMP[4]];
// "everything at once": how many of school, kindergarten, clinic and park are within 15 minutes, 0 (dark) to 4 (light)
const within = (p: string): ExpressionSpecification => ["case", ["all", [">=", ["coalesce", ["get", p], -1], 0], ["<=", ["coalesce", ["get", p], 99999], 1200]], 1, 0];
const m15Color = (props: string[]): ExpressionSpecification => ["case", ["<", ["coalesce", ["get", props[0]], -1], 0], NO_DATA,
  ["match", ["+", ...props.map(within)], 0, WALK_RAMP[4], 1, WALK_RAMP[3], 2, WALK_RAMP[2], 3, WALK_RAMP[1], WALK_RAMP[0]]];
const colorFor = (mode: WalkMode, which: "bld" | "cell") =>
  mode === "m15" ? m15Color(which === "bld" ? ["ws", "wk", "wc", "wp"] : ["ds", "dk", "dc", "dp"]) : stepColor(ACCESS_PROP[mode][which]);
const bldColor = (mode: WalkMode): ExpressionSpecification => ["case",
  ["boolean", ["feature-state", "sel"], false], "#13243F",
  ["boolean", ["feature-state", "hover"], false], "#4A5A70", colorFor(mode, "bld")];

// cells: tall columns from afar that sink into low blocks at district zoom and give way to the buildings at zoom 13
const CELL_H: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 11.6, ["*", ["get", "p"], 2.2], 12.35, 3];
const CELL_OP: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 12.8, 0.94, 13.05, 0];
const D_FILL_OP: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 10, 0.55, 11.8, 0.35, 12.45, 0];

export const TK_IDS = ["tk-d-fill", "tk-green", "tk-water", "tk-st", "tk-cells", "tk-sh0", "tk-sh1", "tk-sh2", "tk-bld", "tk-catch-x", "tk-route-x", "tk-mark-x"];
const SOURCES = ["tk", "tk-d", "tk-green", "tk-water", "tk-cells", "tk-catch", "tk-route", "tk-mark"];

function addHatch(map: MapLibreMap) {
  if (map.hasImage("tk-hatch")) return;
  const n = 16, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d"); if (!g) return;
  g.fillStyle = "#E6EDDA"; g.fillRect(0, 0, n, n);
  g.strokeStyle = "#79A455"; g.lineWidth = 1.6;
  for (const o of [-n, 0, n]) { g.beginPath(); g.moveTo(o, n); g.lineTo(o + n, 0); g.stroke(); }
  map.addImage("tk-hatch", g.getImageData(0, 0, n, n), { pixelRatio: 2 });
}

/** adds the city layers once, under `before`; they start hidden */
export function addTkLayers(map: MapLibreMap, meta: TkMeta, before?: string) {
  if (map.getSource("tk")) return;
  addHatch(map);
  const add = (layer: Parameters<MapLibreMap["addLayer"]>[0]) => map.addLayer({ ...layer, layout: { ...(layer as { layout?: object }).layout, visibility: "none" } } as Parameters<MapLibreMap["addLayer"]>[0], before);
  // plain concatenation: new URL() would percent-encode the {z}/{x}/{y} placeholders
  const url = (f: string) => location.origin + TK + f;
  map.addSource("tk", { type: "vector", tiles: [url("tiles/{z}/{x}/{y}.pbf")], minzoom: 12, maxzoom: 14, bounds: meta.tile_bounds,
    attribution: "Здания и улицы: © OpenStreetMap (ODbL)" });
  map.addSource("tk-d", { type: "geojson", data: url("districts.geojson"), promoteId: "geo_id" });
  add({ id: "tk-d-fill", type: "fill", source: "tk-d", paint: {
    "fill-color": ["step", ["coalesce", ["feature-state", "far"], -1], NO_DATA, 0, WALK_RAMP[0], 0.08, WALK_RAMP[1], 0.12, WALK_RAMP[2], 0.2, WALK_RAMP[3], 0.3, WALK_RAMP[4]],
    "fill-opacity": D_FILL_OP } });
  map.addSource("tk-green", { type: "geojson", data: url("parks.geojson") });
  add({ id: "tk-green", type: "fill", source: "tk-green", minzoom: 11, paint: { "fill-pattern": "tk-hatch", "fill-opacity": 0.9 } });
  map.addSource("tk-water", { type: "geojson", data: url("water.geojson") });
  add({ id: "tk-water", type: "line", source: "tk-water", minzoom: 11, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#93B1CD",
    "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["match", ["get", "kind"], ["river", "canal"], 1.2, 0.3], 16, ["match", ["get", "kind"], ["river", "canal"], 9, 3]] } });
  const main = ["primary", "secondary", "trunk"];
  add({ id: "tk-st", type: "line", source: "tk", "source-layer": "streets", minzoom: 12, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#A3B0B8",
    "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["match", ["get", "highway"], main, 1.3, 0.4], 16, ["match", ["get", "highway"], main, 9, "tertiary", 6, 3.2]] } });
  map.addSource("tk-cells", { type: "geojson", data: url("cells.geojson"), promoteId: "i" });
  add({ id: "tk-cells", type: "fill-extrusion", source: "tk-cells", maxzoom: 13.05, paint: { "fill-extrusion-color": stepColor("ds"),
    "fill-extrusion-height": CELL_H, "fill-extrusion-base": 0, "fill-extrusion-opacity": CELL_OP } });
  // cast shadows: footprints moved away from the sun, longer for taller buildings (metres, so the offset doubles every zoom level)
  const mpp12 = 78271.517 * Math.cos(41.3 * Math.PI / 180) / 4096;
  ([[9, 20, 12], [20, 40, 24], [40, 1e4, 42]] as const).forEach(([lo, hi, len], i) => add({ id: "tk-sh" + i, type: "fill", source: "tk", "source-layer": "buildings", minzoom: 14,
    filter: ["all", [">=", HEIGHT, lo], ["<", HEIGHT, hi]] as FilterSpecification,
    paint: { "fill-color": "#13243F", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 0.15], "fill-antialias": false, "fill-translate-anchor": "map",
      "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 12, ["literal", [SUN[0] * len / mpp12, -SUN[1] * len / mpp12]], 18, ["literal", [SUN[0] * len / mpp12 * 64, -SUN[1] * len / mpp12 * 64]]] } }));
  add({ id: "tk-bld", type: "fill-extrusion", source: "tk", "source-layer": "buildings", minzoom: 12, paint: { "fill-extrusion-color": bldColor("school"),
    "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 12, 0, 12.45, HEIGHT], "fill-extrusion-base": 0, "fill-extrusion-opacity": 1, "fill-extrusion-vertical-gradient": true } });
  for (const id of ["tk-catch", "tk-route", "tk-mark"]) map.addSource(id, { type: "geojson", data: EMPTY });
  add({ id: "tk-catch-x", type: "fill-extrusion", source: "tk-catch", paint: { "fill-extrusion-color": ["match", ["get", "band"], 0, "#0A5555", 1, "#3FA7A3", "#9ED3CF"], "fill-extrusion-height": 2.4, "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.95 } });
  add({ id: "tk-route-x", type: "fill-extrusion", source: "tk-route", paint: { "fill-extrusion-color": ["match", ["get", "k"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, KIND_COLOR.clinic], // where routes share a street, the school one lies on top, then the kindergarten one
    "fill-extrusion-height": ["match", ["get", "k"], "school", 7, "kindergarten", 6, 5], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.96 } });
  add({ id: "tk-mark-x", type: "fill-extrusion", source: "tk-mark", paint: { "fill-extrusion-color": ["coalesce", ["get", "c"], "#13243F"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": 0, "fill-extrusion-opacity": 1 } });
}

export function showTk(map: MapLibreMap, on: boolean) {
  for (const id of TK_IDS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  if (on) map.setLight({ anchor: "map", position: [1.4, 210, 42], color: "#ffffff", intensity: 0.42 });
}

/** recolours buildings and cells for the topic; `far` is the share beyond 15 minutes of each district (by pipeline id) */
export function setTkMode(map: MapLibreMap, mode: WalkMode, far: Record<string, number | null>) {
  if (!map.getLayer("tk-bld")) return;
  map.setPaintProperty("tk-bld", "fill-extrusion-color", bldColor(mode));
  map.setPaintProperty("tk-cells", "fill-extrusion-color", colorFor(mode, "cell"));
  for (const [id, v] of Object.entries(far)) map.setFeatureState({ source: "tk-d", id }, { far: v ?? -1 });
  // five classes of the twelve district values of this topic
  const v = Object.values(far).filter((x): x is number => x != null).sort((a, b) => a - b);
  if (v.length >= 10) {
    const q = (k: number) => v[Math.min(v.length - 1, Math.round(k * (v.length - 1)))];
    const b = [q(0.2), q(0.4), q(0.6), q(0.8)].map((x, i) => x + i * 1e-6);
    map.setPaintProperty("tk-d-fill", "fill-color", ["step", ["coalesce", ["feature-state", "far"], -1], NO_DATA, 0, WALK_RAMP[0], b[0], WALK_RAMP[1], b[1], WALK_RAMP[2], b[2], WALK_RAMP[3], b[3], WALK_RAMP[4]]);
  }
}

const state: { hover: string | number | null; sel: string | number | null } = { hover: null, sel: null };
const bstate = (map: MapLibreMap, id: string | number, s: Record<string, boolean>) => { try { map.setFeatureState({ source: "tk", sourceLayer: "buildings", id }, s); } catch { /* the tile left the view */ } };
export function tkHover(map: MapLibreMap, id: string | number | null) {
  if (state.hover === id) return;
  if (state.hover != null) bstate(map, state.hover, { hover: false });
  state.hover = id;
  if (id != null) bstate(map, id, { hover: true });
}
export function tkSelect(map: MapLibreMap, id: string | number | null) {
  if (state.sel != null) bstate(map, state.sel, { sel: false });
  state.sel = id;
  if (id != null) bstate(map, id, { sel: true });
}

export function tkSet(map: MapLibreMap, source: string, data: FeatureCollection | null) {
  (map.getSource(source) as GeoJSONSource | undefined)?.setData(data ?? EMPTY);
}
const sq = (lon: number, lat: number, half: number): Polygon["coordinates"] => {
  const dx = half / (111320 * Math.cos(lat * Math.PI / 180)), dy = half / 111320;
  return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]];
};
/** tall thin posts where the routes end */
export function tkPosts(map: MapLibreMap, posts: Array<{ lon: number; lat: number; h?: number; c?: string }>) {
  tkSet(map, "tk-mark", { type: "FeatureCollection", features: posts.map((p): Feature<Polygon> => ({ type: "Feature", properties: { h: p.h ?? 110, c: p.c ?? "#13243F" }, geometry: { type: "Polygon", coordinates: sq(p.lon, p.lat, 3.5) } })) });
}
export function tkClear(map: MapLibreMap) {
  if (!map.getSource("tk")) return;
  tkSelect(map, null); tkHover(map, null);
  for (const s of ["tk-route", "tk-mark", "tk-catch"]) tkSet(map, s, null);
}
export const tkSourcesPresent = (map: MapLibreMap) => SOURCES.every(s => !!map.getSource(s));
