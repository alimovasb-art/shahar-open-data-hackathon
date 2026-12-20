// Deep analytics over the open datasets in public/data/stats:
//  - indicators.json  official statistics (SIAT), by region and, where published, by district
//  - environment.json heat (ERA5-Land reanalysis) and air quality (CAMS) per area
//  - access.json      how far people live from facilities (gridded population + OSM)
//  - benchmarks.json  Uzbekistan next to its neighbours (World Bank)
// Everything here is derived from those files; nothing is estimated beyond the documented formulas.
import type { Lang, Names, Years } from "./types";

/* ------------------------------------------------------------------ files */

export type IndMeta = { siatId?: number; url: string; title: Names; unit: Names; note?: string; period?: string; levels?: string[] };
export type IndicatorsFile = {
  generatedAt: string;
  licence: string;
  meta: Record<string, IndMeta>;
  values: Record<string, Record<string, Years>>;
};

export type EnvArea = {
  center?: [number, number];
  /** where the area was sampled: the regional capital, from OpenStreetMap */
  samplePoint?: { name: Names }; elevation?: number;
  hotDays35?: Years; hotDays40?: Years; tmaxJul?: Years;
  hot35_2000s?: number; hot35_2016_25?: number;
  pm25?: Years; pm10?: Years; pm25DaysOver15?: Years;
};
export type EnvFile = {
  generatedAt: string;
  meta: Record<string, { source: string; url: string; licence: string; note?: string }>;
  areas: Record<string, EnvArea>;
};

export type AccessKind = "school" | "kindergarten" | "clinic" | "hospital";
export type AccessStat = { meanKm: number; share: number; p90Km?: number };
export type AccessFile = {
  generatedAt: string;
  meta: { population: { source: string; url: string; licence: string }; facilities: { source: string; licence: string }; method?: string; note?: string; thresholdsKm: Record<AccessKind, number> };
  areas: Record<string, Partial<Record<AccessKind, AccessStat>> & { popGrid?: number }>;
};

export type BenchFile = {
  generatedAt: string;
  meta: { source: string; url: string; licence: string };
  indicators: Record<string, { title: Names; unit: Names; higherIsBetter: boolean | null }>;
  countries: Record<string, { name: Names; values: Record<string, { latest?: { year: number; value: number }; series?: Years }> }>;
};

/** OSM facility counts per region (from data/index.json), to judge how complete the map is. */
export type OsmCounts = Record<string, Partial<Record<AccessKind, number>>>;
/** District school and preschool figures from other official sources where SIAT has none (Tashkent city). */
export type Extra = Record<string, { pupilsPerSchool?: Val; preschoolCoverage?: Val }>;
export type Datasets = { ind: IndicatorsFile | null; env: EnvFile | null; acc: AccessFile | null; bench: BenchFile | null; osm?: OsmCounts | null; extra?: Extra | null };

/**
 * Share of a region's official schools that are on the OpenStreetMap layer. Distances measured
 * where the map is incomplete come out too long, so the views flag regions below MAP_COMPLETE.
 * Clinics and kindergartens are mapped far less completely (2–38% by region), so their
 * distances are not shown at all.
 */
export const MAP_COMPLETE = 0.9;
export function schoolMapShare(d: Datasets, regionId: string): number | null {
  const osm = d.osm?.[regionId]?.school;
  const off = latest(d.ind?.values.schools?.[regionId])?.value;
  return osm != null && off ? osm / off : null;
}

/* ---------------------------------------------------------------- helpers */

export type Val = { value: number; year: string };

/** The latest year with a finite value, optionally no later than `upTo`. */
export function latest(s: Years | undefined | null, upTo?: string): Val | null {
  if (!s) return null;
  const ys = Object.keys(s).filter(y => isFinite(s[y]) && (!upTo || y <= upTo)).sort();
  const y = ys[ys.length - 1];
  return y ? { value: s[y], year: y } : null;
}

export const series = (d: Datasets, key: string, id: string): Years | undefined => d.ind?.values[key]?.[id];
const at = (d: Datasets, key: string, id: string, year: string) => {
  const v = series(d, key, id)?.[year];
  return v != null && isFinite(v) ? v : null;
};
const ind = (d: Datasets, key: string, id: string) => latest(series(d, key, id));

/**
 * Average population of a year: the mean of 1 January of that year and of the next, the base
 * SIAT uses for rates of flows such as births or moves. The start of the year when the next is not out.
 */
const popMid = (d: Datasets, id: string, year: string) => {
  const a = at(d, "pop", id, year), b = at(d, "pop", id, String(Number(year) + 1));
  return a != null && b != null ? (a + b) / 2 : a;
};

/** Per-1000 rate of a yearly flow against the average population of the same year. */
function per1000(d: Datasets, countKey: string, id: string): Val | null {
  const c = ind(d, countKey, id);
  if (!c) return null;
  const p = popMid(d, id, c.year);
  return p ? { value: (c.value / p) * 1000, year: c.year } : null;
}

/* ------------------------------------------------- school-age projection */

// SIAT publishes ages in bands; the projection spreads each band evenly over its single years
// and moves every cohort forward. Mortality and migration of children are left out, so this
// is the change that today's children alone bring to schools.
const BANDS: Array<[key: string, from: number, to: number]> = [
  ["age0_2", 0, 2], ["age3_5", 3, 5], ["age6_7", 6, 7], ["age8_15", 8, 15], ["age16_17", 16, 17],
];

function singleYears(d: Datasets, id: string, year: string): number[] | null {
  const out: number[] = [];
  for (const [k, a, b] of BANDS) {
    const v = at(d, k, id, year);
    if (v == null) return null;
    for (let x = a; x <= b; x++) out[x] = v / (b - a + 1);
  }
  return out;
}

export type SchoolAge = { baseYear: string; now: number; target: number; targetYear: number; change: number };

/** Children aged 6–17 now, and how many of today's children will be 6–17 in `targetYear` (≤ 6 years ahead). */
export function schoolAgeProjection(d: Datasets, id: string, targetYear = 2030): SchoolAge | null {
  const base = latest(series(d, "age6_7", id));
  if (!base) return null;
  const ages = singleYears(d, id, base.year);
  if (!ages) return null;
  // the band values are as of 1 January of their year
  const h = targetYear - Number(base.year);
  if (h < 0 || h > 6) return null;
  const sum = (a: number, b: number) => { let s = 0; for (let x = Math.max(0, a); x <= b; x++) s += ages[x] ?? 0; return s; };
  const now = sum(6, 17);
  const target = sum(6 - h, 17 - h);
  return now > 0 ? { baseYear: base.year, now, target, targetYear, change: target / now - 1 } : null;
}

/**
 * Shares of school-age (6–17) and preschool-age (3–5) children in an area's population, same year;
 * also 0–2 and 65+ when SIAT has them for that year (the rest of the population is 18–64).
 */
export function ageShares(d: Datasets, id: string): { year: string; s6_17: number; s3_5: number; s0_2: number | null; s65: number | null } | null {
  const y = latest(series(d, "age6_7", id))?.year;
  if (!y) return null;
  const p = at(d, "pop", id, y), a = at(d, "age6_7", id, y), b = at(d, "age8_15", id, y), c = at(d, "age16_17", id, y), k = at(d, "age3_5", id, y);
  const z = at(d, "age0_2", id, y), o = at(d, "age65p", id, y);
  return p && a != null && b != null && c != null && k != null
    ? { year: y, s6_17: (a + b + c) / p, s3_5: k / p, s0_2: z != null ? z / p : null, s65: o != null ? o / p : null }
    : null;
}

/* ------------------------------------------------------------- profiles */

export type Profile = {
  id: string;
  pop: Val | null;
  urbanShare: Val | null;
  naturalPer1000: Val | null;
  migrationPer1000: Val | null;
  birthRate: Val | null;
  medianAge: Val | null;
  kidsShare: Val | null;        // 0–17 share of the population
  oldShare: Val | null;         // 65+ share
  schoolAge: SchoolAge | null;
  pupilsPerSchool: Val | null;
  schoolAgePerSchool: Val | null;
  preschoolCoverage: Val | null; // 0…1
  doctorsPer10k: Val | null;
  bedsPer10k: Val | null;
  housingPer1000: Val | null;    // m² commissioned per 1 000 residents in a year
  housingPerCapita: Val | null;
  unemployment: Val | null;       // percent, as published
  poverty: Val | null;            // percent
  wage: Val | null;
  grpPerCapita: Val | null;
  investPerCapita: Val | null;
  waterPct: Val | null;           // share of dwellings, percent
  gasPct: Val | null;
  sewerPct: Val | null;
  emissionsPerCapita: Val | null; // kg per resident a year, stationary sources
  hot35Change: { from: number; to: number } | null;
  hotDays35: Val | null;
  pm25: Val | null;
  far: Partial<Record<AccessKind, AccessStat>>;
};

function ratio(a: Val | null, b: Val | null, scale = 1): Val | null {
  return a && b && b.value ? { value: (a.value / b.value) * scale, year: a.year } : null;
}

function sameYear(d: Datasets, key: string, id: string, year: string): Val | null {
  const v = at(d, key, id, year);
  return v == null ? null : { value: v, year };
}

export function profile(d: Datasets, id: string): Profile {
  const pop = ind(d, "pop", id);
  const kidsYear = latest(series(d, "age6_7", id))?.year;
  const kids = kidsYear ? BANDS.reduce<number | null>((s, [k]) => (s == null ? null : (() => { const v = at(d, k, id, kidsYear); return v == null ? null : s + v; })()), 0) : null;
  const popKY = kidsYear ? at(d, "pop", id, kidsYear) : null;
  const old = ind(d, "age65p", id);
  const popOld = old ? at(d, "pop", id, old.year) : null;
  const urban = ind(d, "popUrban", id);
  const popUrbanY = urban ? at(d, "pop", id, urban.year) : null;

  // migration: arrivals minus departures in the same year
  const arr = ind(d, "arrivals", id);
  const dep = arr ? sameYear(d, "departures", id, arr.year) : null;
  const popMig = arr ? popMid(d, id, arr.year) : null;

  const schools = ind(d, "schools", id);
  const pupils = schools ? sameYear(d, "pupils", id, schools.year) ?? ind(d, "pupils", id) : null;
  const sa = schoolAgeProjection(d, id);

  // coverage as published, else children in preschool against the 3–5 band of the same year
  const covPub = ind(d, "preschoolCoverage", id);
  const kg = ind(d, "preschoolKids", id);
  const covCalc = kg ? ratio(kg, sameYear(d, "age3_5", id, kg.year)) : null;
  // SIAT publishes coverage in percent
  const preschoolCoverage = covPub ? { value: covPub.value / 100, year: covPub.year } : covCalc;

  const doc = ind(d, "doctorsPer10k", id) ?? (() => { const c = ind(d, "doctors", id); const p = c ? at(d, "pop", id, c.year) : null; return c && p ? { value: (c.value / p) * 1e4, year: c.year } : null; })();
  const beds = ind(d, "bedsPer10k", id) ?? (() => { const c = ind(d, "beds", id); const p = c ? at(d, "pop", id, c.year) : null; return c && p ? { value: (c.value / p) * 1e4, year: c.year } : null; })();

  const hc = ind(d, "housingCommissioned", id); // thousand m² a year
  const popH = hc ? popMid(d, id, hc.year) : null;

  // climate is sampled at one point per region; district points inside a city share a few grid cells
  const env = id.length <= 4 ? d.env?.areas[id] : undefined;
  const hot = latest(env?.hotDays35);
  const far = d.acc?.areas[id] ?? {};

  return {
    id,
    pop,
    urbanShare: urban && popUrbanY ? { value: urban.value / popUrbanY, year: urban.year } : null,
    naturalPer1000: per1000(d, "naturalIncrease", id),
    migrationPer1000: arr && dep && popMig ? { value: ((arr.value - dep.value) / popMig) * 1000, year: arr.year } : null,
    birthRate: ind(d, "birthRate", id),
    medianAge: ind(d, "medianAge", id),
    kidsShare: kids != null && popKY ? { value: kids / popKY, year: kidsYear! } : null,
    oldShare: old && popOld ? { value: old.value / popOld, year: old.year } : null,
    schoolAge: sa,
    pupilsPerSchool: ratio(pupils, schools) ?? d.extra?.[id]?.pupilsPerSchool ?? null,
    schoolAgePerSchool: sa && schools ? { value: sa.now / schools.value, year: sa.baseYear } : null,
    preschoolCoverage: preschoolCoverage ?? d.extra?.[id]?.preschoolCoverage ?? null,
    doctorsPer10k: doc,
    bedsPer10k: beds,
    housingPer1000: hc && popH ? { value: (hc.value * 1000 / popH) * 1000, year: hc.year } : null,
    housingPerCapita: ind(d, "housingPerCapita", id),
    unemployment: ind(d, "unemploymentRate", id),
    poverty: ind(d, "povertyRate", id),
    wage: ind(d, "avgWage", id),
    grpPerCapita: ind(d, "grpPerCapita", id),
    investPerCapita: ind(d, "investPerCapita", id),
    waterPct: ind(d, "waterSupplyPct", id),
    gasPct: ind(d, "gasSupplyPct", id),
    sewerPct: ind(d, "sewerPct", id),
    emissionsPerCapita: (() => { const e = ind(d, "emissions", id); const p = e ? popMid(d, id, e.year) : null; return e && p ? { value: (e.value * 1e6) / p, year: e.year } : null; })(),
    hot35Change: env?.hot35_2000s != null && env?.hot35_2016_25 != null ? { from: env.hot35_2000s, to: env.hot35_2016_25 } : null,
    hotDays35: hot,
    pm25: latest(env?.pm25),
    far: Object.fromEntries((["school", "kindergarten", "clinic", "hospital"] as AccessKind[]).filter(k => far[k]).map(k => [k, far[k]!])),
  };
}

/* ------------------------------------------------------- urgency index */

/** One part of the index. `dir` +1: a higher value means more pressure on infrastructure. */
export type Component = { key: string; group: "people" | "schools" | "kids" | "health" | "climate"; dir: 1 | -1; get: (p: Profile) => number | null; weight: number };

export const COMPONENTS: Component[] = [
  { key: "schoolAgeChange", group: "schools", dir: 1, weight: 2, get: p => p.schoolAge?.change ?? null },
  { key: "pupilsPerSchool", group: "schools", dir: 1, weight: 2, get: p => p.pupilsPerSchool?.value ?? null },
  { key: "preschoolCoverage", group: "kids", dir: -1, weight: 1, get: p => p.preschoolCoverage?.value ?? null },
  { key: "migration", group: "people", dir: 1, weight: 1, get: p => p.migrationPer1000?.value ?? null },
  { key: "natural", group: "people", dir: 1, weight: 1, get: p => p.naturalPer1000?.value ?? null },
  { key: "doctors", group: "health", dir: -1, weight: 1, get: p => p.doctorsPer10k?.value ?? null },
  { key: "heat", group: "climate", dir: 1, weight: 0, get: p => (p.hot35Change ? p.hot35Change.to - p.hot35Change.from : null) },
];

export type Weights = Record<string, number>;
export const DEFAULT_WEIGHTS: Weights = Object.fromEntries(COMPONENTS.map(c => [c.key, c.weight]));
export const PRESETS: Record<"balanced" | "schools" | "health" | "growth", Weights> = {
  balanced: DEFAULT_WEIGHTS,
  schools: { ...Object.fromEntries(COMPONENTS.map(c => [c.key, 0])), schoolAgeChange: 3, pupilsPerSchool: 3, preschoolCoverage: 2, natural: 1 },
  health: { ...Object.fromEntries(COMPONENTS.map(c => [c.key, 0])), doctors: 3, natural: 1, heat: 1 },
  growth: { ...Object.fromEntries(COMPONENTS.map(c => [c.key, 0])), migration: 3, natural: 2, schoolAgeChange: 2 },
};

export type Part = { key: string; value: number | null; score: number | null; weight: number };
export type Score = { id: string; index: number | null; parts: Part[]; rank: number; used: number };

/**
 * A 0–100 index that compares areas with one another: each part is scaled between the
 * lowest and the highest value among the areas given (100 = the most pressure of all of them),
 * then the parts are averaged with the user's weights. Parts an area has no data for are left
 * out of its average, and `used` says how many were counted.
 */
export function urgency(profiles: Profile[], weights: Weights): Score[] {
  const range = COMPONENTS.map(c => {
    const vs = profiles.map(c.get).filter((v): v is number => v != null && isFinite(v));
    return { c, min: Math.min(...vs), max: Math.max(...vs), n: vs.length };
  });
  const scores = profiles.map(p => {
    let sw = 0, s = 0, used = 0;
    const parts: Part[] = range.map(({ c, min, max, n }) => {
      const v = c.get(p);
      const w = weights[c.key] ?? 0;
      if (v == null || !isFinite(v) || n < 3 || max === min) return { key: c.key, value: v, score: null, weight: w };
      const sc = c.dir > 0 ? (v - min) / (max - min) : (max - v) / (max - min);
      if (w > 0) { sw += w; s += w * sc; used++; }
      return { key: c.key, value: v, score: sc, weight: w };
    });
    // one factor alone is a ranking of that factor, not an index
    return { id: p.id, index: sw > 0 && used >= 2 ? (s / sw) * 100 : null, parts, rank: 0, used };
  });
  const vals = scores.map(x => x.index).filter((v): v is number => v != null);
  for (const x of scores) x.rank = x.index == null ? 0 : 1 + vals.filter(v => v > x.index!).length;
  return scores;
}

/** Plain-language strength of a 0–100 score, for screen readers and summaries. */
export const band = (v: number) => (v >= 75 ? 4 : v >= 55 ? 3 : v >= 35 ? 2 : v >= 15 ? 1 : 0);

export const isLang = (l: string): l is Lang => l === "ru" || l === "uz" || l === "en";
