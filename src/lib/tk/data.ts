// Tashkent at building level: walking distances over the street network, residents per 90 m cell, facilities and parks.
// Built from OpenStreetMap (ODbL) in the Shahar Pulse pipeline; the files live in public/data/tk.
import type { FeatureCollection } from "geojson";

export const TK = "/data/tk/";
export const WALK_SPEED = 80; // metres per minute (≈ 4.8 km/h)
export const MIN15 = 1200;    // 15 minutes on foot, metres

export type Access = "school" | "kindergarten" | "clinic" | "park";
export type WalkMode = Access | "m15";
export const ACCESS_KINDS: Access[] = ["school", "kindergarten", "clinic", "park"];
/** the walking distance of a building (vector tiles) and of a cell (cells.json), by kind */
export const ACCESS_PROP: Record<Access, { bld: "ws" | "wk" | "wc" | "wp"; cell: "ds" | "dk" | "dc" | "dp" }> = {
  school: { bld: "ws", cell: "ds" },
  kindergarten: { bld: "wk", cell: "dk" },
  clinic: { bld: "wc", cell: "dc" },
  park: { bld: "wp", cell: "dp" },
};

/** minutes on foot: up to 5, 10, 15, 20, more. One warm hue, light to dark: darker is farther. */
export const WALK_RAMP = ["#F3EEE2", "#EBCBA8", "#D99A6C", "#B5562F", "#7A3418"];
export const WALK_STEPS_M = [410, 810, 1210, 1610];
export const NO_DATA = "#D9DFDD";
/** residents per 90 m cell (0.81 ha): one cool hue, light to dark; density is neither good nor bad */
export const POP_RAMP = ["#E3EEF0", "#BBD5DA", "#86B3BC", "#4E8794", "#245A66"];
/** share of a cell under tree crowns: to 5, 12, 20, 30 per cent and above */
export const CANOPY_RAMP = ["#EEF0E2", "#D3E0B8", "#A9C686", "#79A455", "#4A7A33"];
export const walkColor = (d: number) => (d < 0 ? NO_DATA : WALK_RAMP[d < WALK_STEPS_M[0] ? 0 : d < WALK_STEPS_M[1] ? 1 : d < WALK_STEPS_M[2] ? 2 : d < WALK_STEPS_M[3] ? 3 : 4]);

/** cells.json: parallel arrays, one entry per 90 m cell */
export type TkCells = {
  cell_m: number;
  districts: string[];
  lon: number[]; lat: number[];
  pop: number[];          // residents (model: district population spread over building volume)
  di: number[];           // index into districts
  ds: number[]; dk: number[]; dc: number[]; dp: number[];   // metres on foot to school, kindergarten, clinic, park; -1 = no street within 300 m
  ca?: number[];          // tree canopy, per cent of the cell
};
/** sites.json: schools, kindergartens and clinics of OpenStreetMap */
export type TkSite = { id: string; k: "school" | "kindergarten" | "clinic"; sub: string; n: string; d: string; lon: number; lat: number };
export type TkShares = [number, number, number];   // share of residents within 5, 10, 15 minutes
export type TkDistrictMeta = Record<Access, TkShares> & {
  pop_model: number; pop_no_street: number;
  school_median_min: number; kindergarten_median_min: number; clinic_median_min: number; park_median_min: number;
  m15: number[]; buildings: number;
};
export type TkMeta = {
  generated: string;
  facilities: Record<"school" | "kindergarten" | "clinic", number>;
  parks: number;
  city: TkDistrictMeta;
  districts: Record<string, TkDistrictMeta>;
  bounds: [number, number, number, number];
  tile_bounds: [number, number, number, number];
};

/** the pipeline names districts by their Uzbek names; the app by SOATO */
export const TK_SOATO: Record<string, string> = {
  "toshkent_shahri/bektemir_tuman": "1726264",
  "toshkent_shahri/chilonzor_tuman": "1726294",
  "toshkent_shahri/mirobod_tuman": "1726273",
  "toshkent_shahri/mirzo_ulugbek_tuman": "1726269",
  "toshkent_shahri/olmazor_tuman": "1726280",
  "toshkent_shahri/sirgali_tuman": "1726283",
  "toshkent_shahri/shayxontohur_tuman": "1726277",
  "toshkent_shahri/uchtepa_tuman": "1726262",
  "toshkent_shahri/yakkasaroy_tuman": "1726287",
  "toshkent_shahri/yangihayot_tuman": "1726292",
  "toshkent_shahri/yashnobod_tuman": "1726290",
  "toshkent_shahri/yunusobod_tuman": "1726266",
};
export const TK_GEO: Record<string, string> = Object.fromEntries(Object.entries(TK_SOATO).map(([g, s]) => [s, g]));

export type TkData = { meta: TkMeta; sites: TkSite[]; parks: FeatureCollection | null; water: FeatureCollection | null; cells: TkCells | null };

const getJSON = <T,>(f: string): Promise<T | null> => fetch(TK + f).then(r => (r.ok ? r.json() : null)).catch(() => null);
let dataPromise: Promise<TkData | null> | null = null;
/** everything but the vector tiles and the street graph, loaded once */
export function loadTk(): Promise<TkData | null> {
  dataPromise ||= Promise.all([
    getJSON<TkMeta>("city.json"), getJSON<TkSite[]>("sites.json"), getJSON<FeatureCollection>("parks.geojson"),
    getJSON<FeatureCollection>("water.geojson"), getJSON<TkCells>("cells.json"),
  ]).then(([meta, sites, parks, water, cells]) => (meta ? { meta, sites: sites ?? [], parks, water, cells } : null));
  return dataPromise;
}

export function metres(a: [number, number], b: [number, number]) {
  const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * k), y = (b[1] - a[1]) * k;
  return 6371008.8 * Math.hypot(x, y);
}
