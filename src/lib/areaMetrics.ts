import type { Feature, Geometry } from "geojson";
import type { AreaProps, Lang, Names, TashkentStats } from "./types";
import { CAPITAL } from "./types";
import { mapLabel, nameOf, translate, type Key } from "./i18n";
import { compact, fmt, pct, signedPct, trendForecast } from "./format";
import { KIND_COLOR } from "./mapStyle";
import { METRIC_SPEC, type Metric } from "./metrics";
import type { BarRow } from "@/components/charts";

type Area = Feature<Geometry, AreaProps>;

/* What the ranked lists and the dashboards compare areas by. */
export type ListMetric = Metric | "population";

export const METRIC_COLOR: Record<ListMetric, string> = {
  growth: "#C9713A", population: "#1E3A6B", schools: KIND_COLOR.school, kinder: KIND_COLOR.kindergarten, urgency: "#A6532A",
};

/** A short label for charts: no "район", "область", "город". The capital keeps its "city" mark,
 *  otherwise "Ташкент" and "Ташкентская" (the region around it) read as the same place. */
export function chartLabel(a: Area, lang: Lang, shorts?: Record<string, Names | undefined>) {
  if (a.properties.id === CAPITAL) return translate(lang, "capitalShort");
  const s = mapLabel(a.properties.name, lang, shorts?.[a.properties.id]);
  return lang === "ru" ? s.replace(/\s+область$/, "") : s;
}

/** The value one area has for a metric, and how to print it. */
/** Index scores by area id, for the "urgency" metric (computed in lib/analytics.ts). */
export type ScoreOf = (id: string) => number | null;

export function metricValue(a: Area, metric: ListMetric, stats: TashkentStats | null, scoreOf?: ScoreOf): number | null {
  if (metric === "population") return trendForecast(a.properties.population)?.latest ?? null;
  if (metric === "urgency") return scoreOf?.(a.properties.id) ?? null;
  return METRIC_SPEC[metric].value(a.properties, stats);
}
export function metricText(lang: Lang, metric: ListMetric, v: number) {
  if (metric === "population") return compact(lang, v);
  if (metric === "growth") return signedPct(lang, v);
  return METRIC_SPEC[metric].label(lang, v);
}

/** Bars sorted so the most pressure comes first; rows the reader can open. */
export function areaBars(items: Area[], metric: ListMetric, lang: Lang, stats: TashkentStats | null, shorts?: Record<string, Names | undefined>, scoreOf?: ScoreOf): BarRow[] {
  const invert = metric === "kinder";
  return items
    .map(a => ({ a, v: metricValue(a, metric, stats, scoreOf) }))
    .filter((x): x is { a: Area; v: number } => x.v != null)
    .sort((x, y) => (invert ? x.v - y.v : y.v - x.v))
    .map(({ a, v }) => {
      const f = trendForecast(a.properties.population);
      return {
        id: a.properties.id, label: chartLabel(a, lang, shorts), value: v, display: metricText(lang, metric, v),
        detail: f ? `${nameOf(a.properties.name, lang)}: ${fmt(lang, f.latest)} · ${signedPct(lang, f.cagr)}` : undefined,
      };
    });
}

/** "по стране", "по городу", "по области", "по республике": what the parent area is. */
function scopeKey(parent: Area | null): Key {
  const id = parent?.properties.id;
  if (!id || id === "uz") return "refCountry";
  if (id === CAPITAL) return "refCity";
  if (parent?.properties.kind === "republic") return "refRepublic";
  return "refRegion";
}

/** The dashed reference for a metric: the parent area's own value, from the same source as the bars. */
export function metricRef(lang: Lang, metric: ListMetric, parent: Area | null, stats: TashkentStats | null) {
  if (metric === "growth") {
    const g = trendForecast(parent?.properties.population)?.cagr;
    return g == null ? null : { value: g, label: translate(lang, scopeKey(parent), { v: signedPct(lang, g) }) };
  }
  if (metric === "schools" && stats) return { value: stats.city.pupilsPerSchool, label: translate(lang, "refCity", { v: fmt(lang, stats.city.pupilsPerSchool) }) };
  if (metric === "kinder" && stats) return { value: stats.city.coverage3to6, label: translate(lang, "refCity", { v: pct(lang, stats.city.coverage3to6) }) };
  return null;
}

/** 1 + how many are strictly higher: equal values share a place. */
export function rankOf(values: number[], v: number) {
  return 1 + values.filter(x => x > v).length;
}

