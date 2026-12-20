// District analytics of Tashkent behind the "Census 2026" tab: one small file (public/data/tk/census.json,
// built by scripts/data/08-tk-census.mjs), the indicators the 3D model and the bars can show, and the
// population forecast to 2035.
import type { Lang } from "../types";
import { fmt } from "../format";
import { GROWTH_COLORS } from "../mapStyle";
import type { CKey } from "../i18nCensus";

type Series = (number | null)[];
export type WalkKind = "school" | "kindergarten" | "clinic" | "park";

export type Osm = {
  power_km: Record<string, number>; cable_km: number; pipe_km: number; subs: number; plants: number;
  parking: number; parking_ha: number; fuel: number; pharmacy: number; market: number; hospital: number;
  charging: number; bus_stop: number; metro: number; rail: number;
};

/** The whole city or one district: the same fields, so every panel reads either. */
export type CensusArea = {
  /** SOATO code of a district; "" for the city */
  id: string;
  name_ru?: string; name_uz?: string; name_en?: string;
  area: number; pop: number; density: number; pop_model?: number;
  kids717: number; kids717_2030: number; share717: number;
  pop_hist: Series; series_start: number;
  fc: { mid: number[]; lo: number[]; hi: number[]; rate: number; rate_lo: number; rate_hi: number; window: [number, number] };
  births: Series; deaths: Series; mig: Series;
  ages: { male: number[]; female: number[] } | null;
  far: Record<WalkKind, number>; far_any: number;
  fac: Record<"school" | "kindergarten" | "clinic", number>;
  schools: number; shift: number[]; shift2: number | null;
  load: number | null; load2030: number | null; seat_gap2030: number | null;
  gas: Series; heating: Series; no_gas: number | null;
  doctors: Series; beds: Series; doctors10k: number | null; beds10k: number | null;
  apts: Series; seats: Series;
  new_ha: number; new_share: number; new_by_year: Series;
  heat: number | null;
  outages: { n: number; hours: number; elektr: number; gaz: number; issiqlik: number; suv: number } | null;
  osm: Osm | null;
};
export type CensusDistrict = CensusArea & { key: string; name_ru: string; name_uz: string; name_en: string; poly: [number, number][]; at: [number, number] };

export type Census = {
  generated: string;
  /** coordinates of poly, at and overlay are whole units of 10 m east and north of (w, s) */
  proj: { w: number; s: number; kx: number; ky: number; width: number; height: number };
  years: { pop: number[]; fc: number[]; vital: number[]; gas: number[]; heating: number[]; health: number[]; built: number[]; aef: number[] };
  ages: string[];
  v_classes: string[];
  outage_period: string;
  city: CensusArea & { gas_weighted?: boolean };
  districts: CensusDistrict[];
  /** flat [x, y, district, …] for points; power lines as [class, 0, x, y, x, y, …] */
  overlay: Partial<Record<"school" | "kindergarten" | "clinic" | "subs" | "parking" | "metro", number[]>> & { power?: number[][] };
};

let census: Promise<Census> | null = null;
export function loadCensus() {
  census ??= fetch("/data/tk/census.json").then(r => {
    if (!r.ok) throw new Error(`${r.status} census.json`);
    return r.json() as Promise<Census>;
  });
  census.catch(() => { census = null; });
  return census;
}

export const nameOf = (a: CensusArea, lang: Lang) => a[`name_${lang}`] || a.name_ru || "";
/** "Yunusobod", not "Yunusobod tumani" */
export const shortOf = (a: CensusArea, lang: Lang) =>
  nameOf(a, lang).replace(/ский район$/, "").replace(/ район$/, "").replace(/ tumani$/, "").replace(/ district$/, "");

export const lastOf = (a: Series) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
export const lastIdx = (a: Series) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return i; return -1; };

/** Residents in a year, fractional years in between (the play-through moves smoothly): history, then the forecast. */
export function popAt(c: Census, a: CensusArea, y: number) {
  const Y = c.years.pop, y0 = Y[0], yN = Y[Y.length - 1];
  const val = (k: number) => (k <= yN ? a.pop_hist[k - y0] : a.fc.mid[k - yN - 1]) ?? null;
  const k = Math.floor(y), f = y - k, va = val(k);
  if (va == null) return null;
  const vb = f ? val(k + 1) : null;
  return vb == null ? va : va + (vb - va) * f;
}
/** In the census year itself the census count, so the model and the bars agree with the tiles. */
const popNow = (c: Census, a: CensusArea, y: number) => (Math.abs(y - 2026) < 0.01 ? a.pop : popAt(c, a, y));

// light → dark; "worse is darker" in the warm ramp the map uses, residents and services in lapis
export const WARM = GROWTH_COLORS;
export const LAPIS = ["#E6ECF4", "#C3D0E3", "#8FA6C8", "#56729F", "#1E3A6B"];

export type IndKey = "pop" | "density" | "kids" | "growth" | "far_school" | "far_kindergarten" | "far_clinic" | "far_park"
  | "shift2" | "load" | "load2030" | "new_ha" | "heat" | "gas" | "doctors";
export type Indicator = {
  group: "people" | "walk" | "school" | "env";
  ramp: string[];
  /** changes with the year slider */
  timed?: boolean;
  /** the city value is the sum of the districts (no reference line) */
  sum?: boolean;
  get: (c: Census, a: CensusArea, y: number) => number | null;
  fmt: (lang: Lang, v: number) => string;
};
const p1 = (lang: Lang, v: number) => `${fmt(lang, v, 1)}%`;
const p0 = (lang: Lang, v: number) => `${fmt(lang, v)}%`;
const int = (lang: Lang, v: number) => fmt(lang, v);
const far = (k: WalkKind): Indicator => ({ group: "walk", ramp: WARM, get: (_, a) => 100 * a.far[k], fmt: p1 });

export const IND: Record<IndKey, Indicator> = {
  pop: { group: "people", ramp: LAPIS, timed: true, sum: true, get: (c, a, y) => popNow(c, a, y), fmt: int },
  density: { group: "people", ramp: LAPIS, timed: true, get: (c, a, y) => { const v = popNow(c, a, y); return v == null ? null : v / a.area; }, fmt: int },
  kids: { group: "people", ramp: LAPIS, sum: true, get: (_, a) => a.kids717, fmt: int },
  growth: { group: "people", ramp: LAPIS, get: (_, a) => a.fc.rate, fmt: p1 },
  far_school: far("school"),
  far_kindergarten: far("kindergarten"),
  far_clinic: far("clinic"),
  far_park: far("park"),
  shift2: { group: "school", ramp: WARM, get: (_, a) => (a.shift2 == null ? null : 100 * a.shift2), fmt: p1 },
  load: { group: "school", ramp: WARM, get: (_, a) => a.load, fmt: p0 },
  load2030: { group: "school", ramp: WARM, get: (_, a) => a.load2030, fmt: p0 },
  new_ha: { group: "env", ramp: WARM, sum: true, get: (_, a) => a.new_ha, fmt: int },
  heat: { group: "env", ramp: WARM, get: (_, a) => a.heat, fmt: (lang, v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(lang, Math.abs(v), 1)} °C` },
  gas: { group: "env", ramp: LAPIS, get: (_, a) => lastOf(a.gas), fmt: p1 },
  doctors: { group: "env", ramp: LAPIS, get: (_, a) => a.doctors10k, fmt: (lang, v) => fmt(lang, v, 1) },
};
export const IND_KEYS = Object.keys(IND) as IndKey[];
export const GROUPS = ["people", "walk", "school", "env"] as const;
export const indLabel = (k: IndKey) => `i.${k}` as CKey;

/** The range of an indicator over all districts and, for the timed ones, all years: the colours stay put while the years play. */
export function domainOf(c: Census, k: IndKey) {
  const ind = IND[k];
  const ys = ind.timed ? [...c.years.pop, ...c.years.fc] : [0];
  let lo = Infinity, hi = -Infinity;
  for (const a of c.districts) for (const y of ys) {
    const v = ind.get(c, a, y);
    if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  if (!isFinite(lo)) return { lo: 0, hi: 1 };
  return { lo, hi: hi === lo ? lo + 1 : hi };
}
export const classOf = (d: { lo: number; hi: number }, v: number) => Math.max(0, Math.min(4, Math.floor(((v - d.lo) / (d.hi - d.lo)) * 5)));
