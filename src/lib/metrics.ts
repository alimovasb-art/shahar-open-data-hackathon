import type { AreaProps, Lang, TashkentStats } from "./types";
import { fmt, trendForecast } from "./format";
import { GROWTH_COLORS, GROWTH_STEPS } from "./mapStyle";

/** What the district colours mean. School and kindergarten views exist where official district figures exist (Tashkent). */
export type Metric = "growth" | "schools" | "kinder" | "urgency";
export const METRICS: Metric[] = ["growth", "schools", "kinder", "urgency"];

// One warm ramp for every metric: light = calm, dark = more pressure.
export const RAMP = GROWTH_COLORS;

type Spec = {
  steps: number[];
  /** true when a higher value means less pressure (kindergarten coverage) */
  invert?: boolean;
  value: (a: AreaProps, s: TashkentStats | null) => number | null;
  label: (lang: Lang, v: number) => string;
};

const pctLabel = (lang: Lang, v: number, d = 0) => `${fmt(lang, v * 100, d)}%`;

export const METRIC_SPEC: Record<Metric, Spec> = {
  growth: {
    steps: GROWTH_STEPS,
    value: a => trendForecast(a.population)?.cagr ?? null,
    label: (lang, v) => pctLabel(lang, v, 1),
  },
  schools: {
    // pupils per school; the city average is about 1 127 (2024/25)
    steps: [950, 1100, 1200, 1300],
    value: (a, s) => {
      const d = s?.districts.find(x => x.id === a.id);
      return d && d.schools ? d.pupils / d.schools : null;
    },
    label: (lang, v) => fmt(lang, v),
  },
  urgency: {
    // the 0–100 pressure index (lib/analytics.ts); the value comes from the scores, not the area
    steps: [20, 40, 60, 80],
    value: () => null,
    label: (lang, v) => fmt(lang, v),
  },
  kinder: {
    // share of children aged 3–6 who attend; class breaks for the map colours only
    steps: [0.6, 0.75, 0.8, 0.9],
    invert: true,
    value: (a, s) => s?.districts.find(x => x.id === a.id)?.coverage3to6 ?? null,
    label: (lang, v) => pctLabel(lang, v),
  },
};

/** 0…4 position on the ramp, or null when there is no value. */
export function classOf(metric: Metric, v: number | null): number | null {
  if (v == null || !isFinite(v)) return null;
  const { steps, invert } = METRIC_SPEC[metric];
  let i = 0;
  while (i < steps.length && v >= steps[i]) i++;
  return invert ? steps.length - i : i;
}

export const colorOf = (metric: Metric, v: number | null) => {
  const c = classOf(metric, v);
  return c == null ? "#E6ECEB" : RAMP[c];
};

/** Legend rows in ramp order (light → dark). */
export function legendRows(metric: Metric, lang: Lang) {
  const { steps, invert, label } = METRIC_SPEC[metric];
  const asc = [`< ${label(lang, steps[0])}`, ...steps.slice(1).map((v, i) => `${label(lang, steps[i])}–${label(lang, v)}`), `≥ ${label(lang, steps[steps.length - 1])}`];
  const rows = asc.map((text, i) => ({ text, color: RAMP[invert ? steps.length - i : i] }));
  return invert ? rows.reverse() : rows;
}
