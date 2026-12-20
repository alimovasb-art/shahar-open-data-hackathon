"use client";

import { useMemo, useState } from "react";
import type { Feature, Geometry } from "geojson";
import type { AreaProps, DataIndex, FacilityData, FacilityItem, FacilitySource, Lang, Names, Poi, PoiKind, TashkentStats } from "@/lib/types";
import { CAPITAL, POI_KINDS } from "@/lib/types";
import { kindLabel, kindOne, nameOf, poiName, translate, type Key } from "@/lib/i18n";
import { compact, fmt, pct, signedPct, trendForecast } from "@/lib/format";
import { KIND_COLOR, markerSvg } from "@/lib/mapStyle";
import { legendRows, type Metric } from "@/lib/metrics";
import TrendChart from "./TrendChart";
import { DotStrip, RankBars, TargetMeter } from "./charts";
import { areaBars, chartLabel, METRIC_COLOR, metricRef, metricText, metricValue, rankOf, type ListMetric, type ScoreOf } from "@/lib/areaMetrics";
import { NewHousing, Passport, type SimProps } from "./Analytics";
import { ta } from "@/lib/i18nAnalytics";
import type { Datasets, Score } from "@/lib/analytics";

type Area = Feature<Geometry, AreaProps>;

export function Kpis({ area, lang }: { area: Area; lang: Lang }) {
  const f = trendForecast(area.properties.population);
  if (!f) return <p className="muted">{translate(lang, "population")}: {translate(lang, "noData")}</p>;
  return (
    <>
      <div className="kpis">
        <div><div className="kpi-v">{fmt(lang, f.latest)}</div><div className="kpi-l">{translate(lang, "population")}, {translate(lang, "popAsOf", { y: f.last })}</div></div>
        <div><div className="kpi-v">{signedPct(lang, f.cagr)}</div><div className="kpi-l">{translate(lang, "growth")}</div></div>
      </div>
      <div className="kpi-line">
        <span>{translate(lang, "forecast2030")}</span>
        <b>{fmt(lang, Math.round(f.value / 100) * 100)}</b>
      </div>
      <TrendChart pop={area.properties.population!} lang={lang} />
    </>
  );
}

function Legend({ lang, metric }: { lang: Lang; metric: Metric }) {
  const title = translate(lang, `legend_${metric}` as Key);
  return (
    <div className="legend" role="group" aria-label={title}>
      <span className="legend-t">{title}</span>
      <div className="legend-row">
        {legendRows(metric, lang).map(r => (
          <span key={r.color} className="legend-item"><i style={{ background: r.color }} />{r.text}</span>
        ))}
      </div>
    </div>
  );
}

/** Radio-group keys: one tab stop, arrows move the choice (WAI-ARIA radio group pattern). */
function radioKeys<T extends string>(options: readonly T[], value: T, set: (v: T) => void) {
  return (e: React.KeyboardEvent<HTMLElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(options.indexOf(value) + step + options.length) % options.length];
    set(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
}

/** Segmented control: what the district colours on the map mean. */
function MetricSwitch({ lang, metric, onMetric, options }: { lang: Lang; metric: Metric; onMetric: (m: Metric) => void; options: readonly Metric[] }) {
  return (
    <div className="seg" role="radiogroup" aria-label={translate(lang, "metricAria")} onKeyDown={radioKeys(options, metric, onMetric)} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(m => (
        <button key={m} role="radio" aria-checked={metric === m} tabIndex={metric === m ? 0 : -1} onClick={() => onMetric(m)}>{translate(lang, `metric_${m}` as Key)}</button>
      ))}
    </div>
  );
}

const LIST_TOGGLE = ["growth", "population"] as const;

/* ---------- ranked lists ---------- */

function AreaBars({ items, lang, onPick, title, metric: controlled, stats = null, parent, shorts, toggle = false, scoreOf }: {
  items: Area[]; lang: Lang; onPick: (id: string) => void; title: string; metric?: Metric; stats?: TashkentStats | null;
  parent: Area | null; shorts?: Record<string, Names | undefined>; toggle?: boolean; scoreOf?: ScoreOf;
}) {
  const [own, setOwn] = useState<ListMetric>("growth");
  // the index overrides the growth / population toggle while it colours the map
  const metric: ListMetric = controlled === "urgency" ? "urgency" : toggle ? own : controlled ?? "growth";
  const rows = useMemo(() => areaBars(items, metric, lang, stats, shorts, scoreOf), [items, metric, lang, stats, shorts, scoreOf]);
  const showToggle = toggle && metric !== "urgency";
  // districts have fewer factors than regions; Tashkent's have school and preschool figures too
  const lvl = metric === "urgency" && parent && parent.properties.id.length === 4 && parent.properties.id !== "1700" ? (parent.properties.id === CAPITAL ? "C" : "D") : "";
  const lead = `barLead_${metric}${lvl}` as Key;
  return (
    <section className="block">
      <div className="list-head">
        <h3>{title}</h3>
        {showToggle && (
          <div className="seg-sm" role="radiogroup" aria-label={translate(lang, "listBy")}
            onKeyDown={radioKeys<ListMetric>(LIST_TOGGLE, metric, setOwn)}>
            {LIST_TOGGLE.map(m => (
              <button key={m} role="radio" aria-checked={metric === m} tabIndex={metric === m ? 0 : -1} onClick={() => setOwn(m)}>{translate(lang, `tg_${m}` as Key)}</button>
            ))}
          </div>
        )}
      </div>
      <p className="muted small">{translate(lang, lead)} {translate(lang, "pickHint")}</p>
      <RankBars rows={rows} color={METRIC_COLOR[metric]} refLine={metricRef(lang, metric, parent, stats)} onPick={onPick}
        caption={`${title}: ${translate(lang, lead)}`} />
    </section>
  );
}

function DashOpen({ lang, kind, onClick }: { lang: Lang; kind: "city" | "country"; onClick: () => void }) {
  return (
    <button className="dash-open" onClick={onClick} aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="9" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.5" /></svg>
      <b>{translate(lang, kind === "city" ? "dashOpenCity" : "dashOpenCountry")}</b>
      <span>{translate(lang, kind === "city" ? "dashOpenCitySub" : "dashOpenCountrySub")}</span>
    </button>
  );
}

/** What the area colours show; the index needs the official statistics to be loaded. */
function MapChoice({ lang, metric, onMetric, options }: { lang: Lang; metric: Metric; onMetric: (m: Metric) => void; options: readonly Metric[] }) {
  return (
    <section className="block">
      <h3>{translate(lang, "mapShows")}</h3>
      {options.length > 1 && <MetricSwitch lang={lang} metric={metric} onMetric={onMetric} options={options} />}
      <Legend lang={lang} metric={metric} />
    </section>
  );
}

export type AnalyticsProps = { data: Datasets; scores: Map<string, Score>; metric: Metric; onMetric: (m: Metric) => void; onIndex?: (focus?: string) => void };
const scoreFn = (scores: Map<string, Score>): ScoreOf => id => scores.get(id)?.index ?? null;

export function CountryPanel({ lang, regions, total, onPick, onDashboard, an }: { lang: Lang; regions: Area[]; total: Area | null; onPick: (id: string) => void; onDashboard: () => void; an: AnalyticsProps }) {
  const hasIdx = an.scores.size > 0;
  const scoreOf = useMemo(() => scoreFn(an.scores), [an.scores]);
  const city = regions.find(r => r.properties.id === CAPITAL);
  const cf = city ? trendForecast(city.properties.population) : null;
  return (
    <>
      <header className="p-head ornament">
        <h2>{translate(lang, "country")}</h2>
      </header>
      <div className="p-body">
        {city && (
          <button className="feature" onClick={() => onPick(CAPITAL)}>
            <span className="feature-t">{nameOf(city.properties.name, lang)}</span>
            <span className="feature-s">{translate(lang, "featureSub", { p: cf ? compact(lang, cf.latest) : "—" })}</span>
            <span className="feature-go">{translate(lang, "featureGo")}</span>
          </button>
        )}
        <DashOpen lang={lang} kind="country" onClick={onDashboard} />
        {total && <Kpis area={total} lang={lang} />}
        <MapChoice lang={lang} metric={an.metric} onMetric={an.onMetric} options={hasIdx ? ["growth", "urgency"] : ["growth"]} />
        <AreaBars items={regions} lang={lang} onPick={onPick} title={translate(lang, "regions")} parent={total} toggle metric={an.metric} scoreOf={scoreOf} />
        {an.metric === "urgency" && an.onIndex && <button className="btn btn-ghost btn-sm" onClick={() => an.onIndex!()}>{translate(lang, "dashOpenIndex")}</button>}
      </div>
    </>
  );
}

export function RegionPanel({ lang, region, districts, onPick, onBack, an, regionScore, regionIds }: {
  lang: Lang; region: Area; districts: Area[]; onPick: (id: string) => void; onBack: () => void; an: AnalyticsProps; regionScore: Score | null; regionIds: string[];
}) {
  const hasIdx = an.scores.size > 0;
  const scoreOf = useMemo(() => scoreFn(an.scores), [an.scores]);
  const metric: Metric = an.metric === "urgency" && hasIdx ? "urgency" : "growth";
  return (
    <>
      <header className="p-head ornament">
        <button className="p-back" onClick={onBack}>{translate(lang, "backTo", { name: translate(lang, "country") })}</button>
        <h2>{nameOf(region.properties.name, lang)}</h2>
      </header>
      <div className="p-body">
        <Kpis area={region} lang={lang} />
        <Passport lang={lang} id={region.properties.id} level="region" data={an.data} peers={regionIds} parentId="1700" score={regionScore}
          onMore={an.onIndex ? () => an.onIndex!(region.properties.id) : undefined} />
        <MapChoice lang={lang} metric={metric} onMetric={an.onMetric} options={hasIdx ? ["growth", "urgency"] : ["growth"]} />
        <AreaBars items={districts} lang={lang} onPick={onPick} title={translate(lang, "districts")} parent={region} toggle metric={metric} scoreOf={scoreOf} />
      </div>
    </>
  );
}

/** Shortage of places in the city: two bars per kind on one scale, and coverage against its target. */
export function Shortage({ lang, data, heading = true }: { lang: Lang; data: FacilityData | null; heading?: boolean }) {
  const c = data?.city;
  if (!c?.schoolPlaceShortage && !c?.kindergartenPlaceShortage) return null;
  const src = srcOf(data, (c.schoolPlaceShortage ?? c.kindergartenPlaceShortage)?.source);
  const max = Math.max(c.schoolPlaceShortageForecast2030?.value ?? 0, c.schoolPlaceShortage?.value ?? 0, c.kindergartenPlaceShortage?.value ?? 0);
  return (
    <section className={heading ? "block" : undefined}>
      {heading && <h3>{translate(lang, "shortTitle")}</h3>}
      {c.schoolPlaceShortage && (
        <div className="metric">
          <div className="metric-head"><span className="fact-k" style={{ ["--kind" as string]: KIND_COLOR.school }}>{translate(lang, "shortSchools")}</span></div>
          <RankBars color={KIND_COLOR.school} max={max * 1.04} caption={translate(lang, "shortSchools")}
            rows={[
              { id: "now", label: translate(lang, "shNow"), value: c.schoolPlaceShortage.value, display: fmt(lang, c.schoolPlaceShortage.value) },
              ...(c.schoolPlaceShortageForecast2030 ? [{ id: "2030", label: translate(lang, "sh2030"), value: c.schoolPlaceShortageForecast2030.value, display: fmt(lang, c.schoolPlaceShortageForecast2030.value), light: true }] : []),
            ]} />
        </div>
      )}
      {c.kindergartenPlaceShortage && (
        <div className="metric">
          <div className="metric-head"><span className="fact-k" style={{ ["--kind" as string]: KIND_COLOR.kindergarten }}>{translate(lang, "shortKinder")}</span></div>
          <RankBars color={KIND_COLOR.kindergarten} max={max * 1.04} caption={translate(lang, "shortKinder")}
            rows={[
              { id: "now", label: translate(lang, "shKgNow"), value: c.kindergartenPlaceShortage.value, display: fmt(lang, c.kindergartenPlaceShortage.value) },
              ...(c.kindergartenPlacesPlannedBy2030 ? [{ id: "plan", label: translate(lang, "shKgPlan"), value: c.kindergartenPlacesPlannedBy2030.value, display: fmt(lang, c.kindergartenPlacesPlannedBy2030.value), light: true }] : []),
            ]} />
          {c.kindergartenPlacesPlannedBy2030 && c.kindergartenPlaceShortage.value > 0 && (
            <p className="meta0">{translate(lang, "shKgShare", { p: pct(lang, c.kindergartenPlacesPlannedBy2030.value / c.kindergartenPlaceShortage.value) })}</p>
          )}
          {c.preschoolCoveragePct && c.preschoolCoverageTarget2030Pct && (
            <>
              <p className="meta0" style={{ marginTop: 12 }}>{translate(lang, "covTitle")}</p>
              <TargetMeter value={c.preschoolCoveragePct.value} target={c.preschoolCoverageTarget2030Pct.value} color={KIND_COLOR.kindergarten}
                valueLabel={translate(lang, "covNow", { v: `${fmt(lang, c.preschoolCoveragePct.value, 1)}%` })}
                targetLabel={translate(lang, "covTarget", { v: `${fmt(lang, c.preschoolCoverageTarget2030Pct.value)}%` })}
                caption={`${translate(lang, "covTitle")}: ${fmt(lang, c.preschoolCoveragePct.value, 1)}%, ${translate(lang, "covTarget", { v: `${c.preschoolCoverageTarget2030Pct.value}%` })}`} />
            </>
          )}
        </div>
      )}
      <p className="src">{translate(lang, "shortSrc")} <SrcLink src={src} /></p>
    </section>
  );
}

/** Tashkent city: official school and kindergarten figures, and a switch for what the district colours show. */
export function CityPanel({ lang, region, districts, stats, facData = null, metric, onMetric, poiCounts, shorts, onPick, onBack, onDashboard, an, regionScore, regionIds, walk }: {
  lang: Lang; region: Area; districts: Area[]; stats: TashkentStats | null; facData?: FacilityData | null; metric: Metric; onMetric: (m: Metric) => void;
  poiCounts: Record<PoiKind, number>; shorts?: Record<string, Names | undefined>; onPick: (id: string) => void; onBack: () => void; onDashboard: () => void;
  an: AnalyticsProps; regionScore: Score | null; regionIds: string[]; walk?: React.ReactNode;
}) {
  const scoreOf = useMemo(() => scoreFn(an.scores), [an.scores]);
  const options: Metric[] = an.scores.size > 0 ? ["growth", "schools", "kinder", "urgency"] : ["growth", "schools", "kinder"];
  const sum = (k: "schools" | "pupils" | "preschools" | "preschoolKids") => (stats?.districts ?? []).reduce((s, d) => s + (d[k] ?? 0), 0);
  const need = stats?.city.lackingSchools;
  return (
    <>
      <header className="p-head ornament">
        <button className="p-back" onClick={onBack}>{translate(lang, "backTo", { name: translate(lang, "country") })}</button>
        <h2>{nameOf(region.properties.name, lang)}</h2>
        <p className="p-sub">{translate(lang, "citySub", { n: districts.length })}</p>
      </header>
      <div className="p-body">
        <DashOpen lang={lang} kind="city" onClick={onDashboard} />
        <Kpis area={region} lang={lang} />
        {walk}
        {stats && (
          <section className="block">
            <h3>{translate(lang, "cityFacts")}</h3>
            <div className="facts-grid">
              <div className="fact-card">
                <span className="fact-k" style={{ ["--kind" as string]: KIND_COLOR.school }}>{kindLabel(lang, "school")}</span>
                <b>{fmt(lang, sum("schools"))}</b>
                <span>{translate(lang, "pupilsTotal", { n: fmt(lang, sum("pupils")) })}</span>
                <span>{translate(lang, "perSchoolAvg", { n: fmt(lang, stats.city.pupilsPerSchool) })}</span>
              </div>
              <div className="fact-card">
                <span className="fact-k" style={{ ["--kind" as string]: KIND_COLOR.kindergarten }}>{kindLabel(lang, "kindergarten")}</span>
                <b>{fmt(lang, sum("preschools"))}</b>
                <span>{translate(lang, "kidsTotal", { n: fmt(lang, sum("preschoolKids")) })}</span>
                <span>{translate(lang, "coverageCity", { p: pct(lang, stats.city.coverage3to6) })}</span>
              </div>
            </div>
            {need ? (
              <p className="note">
                {translate(lang, "cityNeed", { n: need })}{" "}
                {stats.districts[0]?.sources.hokimiyat && <a href={stats.districts[0].sources.hokimiyat} target="_blank" rel="noopener noreferrer">gazeta.uz</a>}
              </p>
            ) : null}
            <p className="src">{stats.asOf[lang]}</p>
          </section>
        )}
        <Shortage lang={lang} data={facData} />
        <Passport lang={lang} id={region.properties.id} level="region" data={an.data} peers={regionIds} parentId="1700" score={regionScore}
          onMore={an.onIndex ? () => an.onIndex!(region.properties.id) : undefined} />
        <section className="block">
          <h3>{translate(lang, "mapShows")}</h3>
          <MetricSwitch lang={lang} metric={metric} onMetric={onMetric} options={options} />
          <Legend lang={lang} metric={metric} />
          <p className="muted small">{translate(lang, "onMap", { s: fmt(lang, poiCounts.school), k: fmt(lang, poiCounts.kindergarten), c: fmt(lang, poiCounts.clinic), h: fmt(lang, poiCounts.hospital) })}</p>
        </section>
        <AreaBars items={districts} lang={lang} onPick={onPick} metric={metric} stats={stats} parent={region} shorts={shorts} scoreOf={scoreOf}
          title={translate(lang, "cityDistricts")} />
      </div>
    </>
  );
}

/** Where one district stands among the others: a dot strip and its rank per measure. */
function DistrictPosition({ lang, district, siblings, parent, stats, facData, shorts }: {
  lang: Lang; district: Area; siblings: Area[]; parent: Area | null; stats: TashkentStats | null; facData: FacilityData | null; shorts?: Record<string, Names | undefined>;
}) {
  const metrics: Metric[] = stats ? ["growth", "schools", "kinder"] : ["growth"];
  const d = stats?.districts.find(x => x.id === district.properties.id) ?? null;
  const plan = facData?.districts?.[district.properties.id]?.kindergartenCoveragePctPlan2026 ?? null;
  const blocks = metrics.map(m => {
    const items = siblings
      .map(a => ({ id: a.properties.id, label: chartLabel(a, lang, shorts), value: metricValue(a, m, stats) }))
      .filter((x): x is { id: string; label: string; value: number } => x.value != null);
    const me = items.find(i => i.id === district.properties.id);
    if (!me || items.length < 3) return null;
    const rank = rankOf(items.map(i => i.value), me.value);
    return { m, items, me, rank };
  }).filter(Boolean) as Array<{ m: Metric; items: Array<{ id: string; label: string; value: number }>; me: { value: number }; rank: number }>;
  if (!blocks.length) return null;
  const color = (m: Metric) => METRIC_COLOR[m];
  return (
    <section className="block">
      <h3>{translate(lang, "posTitle", { n: blocks[0].items.length })}</h3>
      {blocks.map(({ m, items, me, rank }) => (
        <div key={m}>
          <div className="rank"><span>{translate(lang, `pos_${m}` as Key)}</span><b>{metricText(lang, m, me.value)}</b></div>
          <DotStrip items={items} focusId={district.properties.id} color={color(m)} refLine={metricRef(lang, m, parent, stats)}
            format={v => metricText(lang, m, v)} caption={`${translate(lang, `pos_${m}` as Key)}: ${metricText(lang, m, me.value)}`} />
          <p className="rank-note">{translate(lang, `rank_${m}` as Key, { r: rank, n: items.length })}</p>
          {m === "schools" && d && <p className="meta0">{translate(lang, "schoolsCount", { n: fmt(lang, d.schools), y: d.schoolsYear })}</p>}
          {m === "kinder" && me.value > 1 && <p className="meta0">{translate(lang, "kgOver100")}</p>}
          {m === "kinder" && d && <p className="meta0">{translate(lang, "kidsCount", { n: fmt(lang, d.preschoolKids) })}</p>}
          {m === "kinder" && plan && <p className="meta0">{capitalize(translate(lang, "ctxPlan", { p: `${fmt(lang, plan.value, 1)}%` }))} (<SrcLink src={srcOf(facData, plan.source)} />)</p>}
        </div>
      ))}
      {d && (
        <p className="src">
          {translate(lang, "sources")}:{" "}
          {/* one link per site; toshstat publishes schools and kindergartens in separate files */}
          {Object.values(d.sources).filter((u): u is string => !!u).map((u, i, all) => {
            const h = new URL(u).hostname.replace("www.", "");
            const n = all.slice(0, i).filter(x => new URL(x).hostname.replace("www.", "") === h).length;
            return <span key={u}>{i > 0 && ", "}<a href={u} target="_blank" rel="noopener noreferrer">{n ? `${h} (${n + 1})` : h}</a></span>;
          })}
        </p>
      )}
    </section>
  );
}

function Pin({ kind }: { kind: PoiKind }) {
  return <span className="pin" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markerSvg(kind) }} />;
}

export function DistrictPanel({ lang, region, district, siblings, shorts, pois, kinds, onToggleKind, stats, facData = null, coverage, onPoi, onBack, an, sim, walk }: {
  lang: Lang; region: Area; district: Area; siblings: Area[]; shorts?: Record<string, Names | undefined>; pois: Poi[]; kinds: Set<PoiKind>; onToggleKind: (k: PoiKind) => void; facData?: FacilityData | null;
  stats: TashkentStats | null; coverage: DataIndex["regions"][number] | null; onPoi: (id: string) => void; onBack: () => void; an: AnalyticsProps; sim?: SimProps;
  walk?: React.ReactNode;
}) {
  const peerIds = useMemo(() => siblings.map(a => a.properties.id), [siblings]);
  const [listKind, setListKind] = useState<PoiKind | null>(null);
  const counts = useMemo(() => Object.fromEntries(POI_KINDS.map(k => [k, pois.filter(p => p.properties.kind === k).length])) as Record<PoiKind, number>, [pois]);
  const list = listKind ? pois.filter(p => p.properties.kind === listKind)
    .sort((a, b) => poiName(a.properties, lang).localeCompare(poiName(b.properties, lang), undefined, { numeric: true })) : [];
  return (
    <>
      <header className="p-head ornament">
        <button className="p-back" onClick={onBack}>{translate(lang, "backTo", { name: nameOf(region.properties.name, lang) })}</button>
        <h2>{nameOf(district.properties.name, lang)}</h2>
      </header>
      <div className="p-body">
        <Kpis area={district} lang={lang} />
        <div className="p-acts">
          <button className="btn btn-ghost btn-sm" onClick={() => {
            const el = document.getElementById("sim");
            el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            (document.getElementById("sim-flats") as HTMLInputElement | null)?.focus({ preventScroll: true });
          }}>{ta(lang, "simGo")}</button>
          <a className="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer"
            href={`https://t.me/share/url?url=${encodeURIComponent(typeof window === "undefined" ? "" : window.location.href)}&text=${encodeURIComponent(`${nameOf(district.properties.name, lang)} · Shahar Pulse`)}`}>
            {ta(lang, "shareTg")}
          </a>
        </div>
        {district.properties.includes?.map(c => {
          const f = trendForecast(c.population);
          return f ? <p key={c.id} className="note">{translate(lang, "includesCity", { name: capitalize(nameOf(c.name, lang)), p: fmt(lang, f.latest) })}</p> : null;
        })}
        {walk}
        <section className="block">
          <h3>{translate(lang, "infraTitle")}</h3>
          <div className="kinds">
            {POI_KINDS.map(k => (
              <div key={k} className={`kind ${kinds.has(k) ? "" : "is-off"}`}>
                <button className="kind-main" aria-pressed={kinds.has(k)} onClick={() => onToggleKind(k)}>
                  <Pin kind={k} />
                  <span className="kind-n">{fmt(lang, counts[k])}</span>
                  <span className="kind-l">{kindLabel(lang, k)}</span>
                </button>
                {counts[k] > 0 && (
                  <button className="kind-list" aria-expanded={listKind === k} onClick={() => setListKind(listKind === k ? null : k)}>
                    {translate(lang, "showList")}
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="muted small">{translate(lang, "infraNote")}</p>
          {coverage?.osmSchoolCoverage != null && coverage.osmSchoolCoverage < 0.8 && coverage.officialSchools && (
            <p className="note">{translate(lang, "coverageLow", {
              x: fmt(lang, Math.round(coverage.officialSchools * coverage.osmSchoolCoverage / 10) * 10),
              n: fmt(lang, coverage.officialSchools),
              y: coverage.officialSchoolsYear ?? "",
            })}</p>
          )}
          {listKind && (
            <ul className="plist">
              {list.map(p => (
                <li key={p.properties.id}>
                  <button onClick={() => onPoi(p.properties.id)}>
                    <i className="sw" style={{ background: KIND_COLOR[p.properties.kind] }} aria-hidden="true" />
                    <span>{poiName(p.properties, lang)}</span>
                    {p.properties.addr && <span className="plist-sub">{p.properties.addr}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <DistrictPosition lang={lang} district={district} siblings={siblings} parent={region} stats={region.properties.id === CAPITAL ? stats : null} facData={facData} shorts={shorts} />
        <Passport lang={lang} id={district.properties.id} level="district" data={an.data} peers={peerIds} parentId={region.properties.id} score={an.scores.get(district.properties.id) ?? null} />
        <NewHousing lang={lang} data={an.data} id={district.properties.id} regionId={region.properties.id} name={nameOf(district.properties.name, lang)} sim={sim} facData={facData} />
      </div>
    </>
  );
}

const LANG_NAMES: Record<string, Record<Lang, string>> = {
  uz: { ru: "узбекский", uz: "oʻzbek", en: "Uzbek" }, ru: { ru: "русский", uz: "rus", en: "Russian" },
  en: { ru: "английский", uz: "ingliz", en: "English" }, kk: { ru: "казахский", uz: "qozoq", en: "Kazakh" },
  tg: { ru: "таджикский", uz: "tojik", en: "Tajik" }, ky: { ru: "киргизский", uz: "qirgʻiz", en: "Kyrgyz" },
  tk: { ru: "туркменский", uz: "turkman", en: "Turkmen" }, kaa: { ru: "каракалпакский", uz: "qoraqalpoq", en: "Karakalpak" },
};

/** Filled share of the design capacity: calm up to 100%, ochre up to 130%, rust beyond. */
function Occupancy({ lang, n, cap, label, unit }: { lang: Lang; n: number; cap: number; label: string; unit: string }) {
  const r = n / cap;
  const st = r <= 1 ? "ok" : r <= 1.3 ? "warn" : "bad";
  const max = Math.max(1.5, r);
  return (
    <div className="metric">
      <div className="metric-head"><span>{label}</span><b>{pct(lang, r)}<small>{translate(lang, "ofCapacity")}</small></b></div>
      <div className="meter" role="img" aria-label={`${pct(lang, r)} ${translate(lang, "ofCapacity")}`}>
        <span className={`fill st-${st}`} style={{ transform: `scaleX(${r / max})` }} />
        <i className="cap" style={{ left: `${100 / max}%` }} />
      </div>
      <p className="cmp">
        <i className={`dot st-${st}`} aria-hidden="true" />
        {r > 1
          ? translate(lang, "occOver", { x: fmt(lang, n - cap), u: unit })
          : translate(lang, "occUnder", { x: fmt(lang, cap - n) })}
      </p>
    </div>
  );
}

const srcOf = (data: FacilityData | null, id?: string) => (id ? data?.sources.find(x => x.id === id) ?? null : null);
const host = (u?: string) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : ""; } catch { return ""; } };

function SrcLink({ src }: { src: FacilitySource | null }) {
  if (!src) return null;
  return src.url ? <a href={src.url} target="_blank" rel="noopener noreferrer">{host(src.url)}</a> : <>{src.publisher ?? src.title}</>;
}

/** Real per-facility figures from an official source; an honest note about what is not published. */
function FacilityBlock({ lang, poi, item, data, stats, districtId }: {
  lang: Lang; poi: Poi; item: FacilityItem | null; data: FacilityData | null; stats: TashkentStats | null; districtId: string | null;
}) {
  const kind = poi.properties.kind;
  if (kind !== "school" && kind !== "kindergarten") return null;
  const isSchool = kind === "school";
  const sch = item?.kind === "school" ? item.school ?? null : null;
  const kg = item?.kind === "kindergarten" ? item.kindergarten ?? null : null;
  const src = srcOf(data, item?.source);
  const city = data?.city;
  const dd = districtId ? data?.districts?.[districtId] ?? null : null;
  const d = districtId ? stats?.districts.find(x => x.id === districtId) ?? null : null;

  const count = isSchool ? sch?.pupils ?? null : kg?.children ?? null;
  const cap = isSchool ? sch?.capacity ?? null : kg?.capacity ?? null;
  const kpis: Array<[string, string]> = [];
  if (count != null) kpis.push([fmt(lang, count), translate(lang, isSchool ? "pupils" : "children")]);
  if (cap != null) kpis.push([fmt(lang, cap), translate(lang, count != null ? "designPlaces" : "buildingPlaces")]);

  const rows: Array<[string, string]> = [];
  if (sch?.classes) rows.push([translate(lang, "classes"), fmt(lang, sch.classes)]);
  if (sch?.pupils && sch.classes) rows.push([translate(lang, "perClass"), fmt(lang, sch.pupils / sch.classes)]);
  if (sch?.shifts) rows.push([translate(lang, "shifts"), fmt(lang, sch.shifts)]);
  if (sch?.teachers) rows.push([translate(lang, "teachers"), fmt(lang, sch.teachers)]);
  if (sch?.languages?.length) rows.push([translate(lang, "languages"), sch.languages.map(l => LANG_NAMES[l]?.[lang] ?? l).join(", ")]);
  if (kg?.groups) rows.push([translate(lang, "groups"), fmt(lang, kg.groups)]);
  if (kg?.ages) rows.push([translate(lang, "ages"), kg.ages]);
  if (kg?.queue != null) rows.push([translate(lang, "queueHere"), fmt(lang, kg.queue)]);
  if (item?.kind === "kindergarten" && item.addr && /MFY$/i.test(item.addr)) rows.push([translate(lang, "mahalla"), item.addr.replace(/\s*MFY$/i, "")]);

  const plan = dd?.kindergartenCoveragePctPlan2026 ?? null;
  const short = isSchool ? city?.schoolPlaceShortage : city?.kindergartenPlaceShortage;

  return (
    <section className="block">
      <h3>{translate(lang, isSchool ? "facSchool" : "facKinder")}</h3>
      {item && (
        <p className="reg">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" /></svg>
          <span>{translate(lang, item.kind === "kindergarten" ? "inRegistryKg" : "inRegistrySchool")}{item.asOf ? `, ${item.asOf.slice(0, 7).split("-").reverse().join(".")}` : ""}{item.status === "temporarily-closed" ? `. ${translate(lang, "tempClosed")}` : ""}</span>
        </p>
      )}
      {kpis.length > 0 && (
        <div className="kpis">
          {kpis.map(([v, l]) => <div key={l}><div className="kpi-v">{v}</div><div className="kpi-l">{l}</div></div>)}
        </div>
      )}
      {count != null && cap ? <Occupancy lang={lang} n={count} cap={cap} label={translate(lang, "occupancy")} unit={translate(lang, isSchool ? "unitPupils" : "unitKids")} /> : null}
      {sch?.shifts && sch.shifts > 1 && count != null && cap && count > cap ? <p className="muted small">{translate(lang, "shiftsNote", { n: sch.shifts })}</p> : null}
      {rows.length > 0 && (
        <dl className="facts">
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      {count == null && <p className="note">{translate(lang, isSchool ? "noFacSchool" : "noFacKinder")}</p>}
      {src && <p className="src">{translate(lang, "source")}: {src.publisher ?? src.title}{src.url ? <>, <SrcLink src={src} /></> : null}</p>}

      {(d || plan || short) && (
        <div className="ctx">
          <h4>{translate(lang, "context")}</h4>
          {isSchool && d && stats && (
            <p className="cmp"><i className="dot" style={{ background: KIND_COLOR.school }} aria-hidden="true" />
              <span>{capitalize(translate(lang, "ctxSchools", { n: fmt(lang, d.pupils / d.schools), c: fmt(lang, stats.city.pupilsPerSchool) }))}</span></p>
          )}
          {!isSchool && d && (
            <p className="cmp"><i className="dot" style={{ background: KIND_COLOR.kindergarten }} aria-hidden="true" />
              <span>{capitalize(translate(lang, "ctxKinder", { p: pct(lang, d.coverage3to6), c: stats ? pct(lang, stats.city.coverage3to6) : "—" }))}</span></p>
          )}
          {!isSchool && plan && (
            <p className="cmp"><i className="dot" style={{ background: KIND_COLOR.kindergarten }} aria-hidden="true" />
              <span>{capitalize(translate(lang, "ctxPlan", { p: `${fmt(lang, plan.value, 1)}%` }))} (<SrcLink src={srcOf(data, plan.source)} />)</span></p>
          )}
          {short && (
            <p className="cmp"><i className="dot" style={{ background: "var(--u4)" }} aria-hidden="true" />
              <span>{capitalize(translate(lang, isSchool ? "ctxShortSchool" : "ctxShortKg", { n: fmt(lang, short.value) }))} (<SrcLink src={srcOf(data, short.source)} />)</span></p>
          )}
        </div>
      )}
    </section>
  );
}

export function PlacePanel({ lang, poi, district, facility = null, facData = null, stats = null, onBack }: {
  lang: Lang; poi: Poi; district: Area | null; facility?: FacilityItem | null; facData?: FacilityData | null; stats?: TashkentStats | null; onBack: () => void;
}) {
  const p = poi.properties;
  const [lon, lat] = poi.geometry.coordinates;
  const osmType = { n: "node", w: "way", r: "relation" }[p.id[0]] ?? "node";
  const rows: Array<[string, string | number | undefined]> = [
    [translate(lang, "address"), p.addr],
    [translate(lang, "capacity"), p.capacity],
    [translate(lang, "beds"), p.beds],
    [translate(lang, "grades"), p.grades],
    [translate(lang, "levels"), p.levels],
    [translate(lang, "hours"), p.opening_hours],
    [translate(lang, "operator"), p.operator],
    [translate(lang, "phone"), p.phone],
  ];
  return (
    <>
      <header className="p-head place-head" style={{ ["--kind" as string]: KIND_COLOR[p.kind] }}>
        <button className="p-back" onClick={onBack}>{translate(lang, "backTo", { name: district ? nameOf(district.properties.name, lang) : translate(lang, "back") })}</button>
        <span className="place-kind"><Pin kind={p.kind} />{kindOne(lang, p.kind)}</span>
        <h2>{poiName(p, lang)}</h2>
        {district && <p className="place-sub">{nameOf(district.properties.name, lang)}</p>}
      </header>
      <div className="p-body">
        <FacilityBlock lang={lang} poi={poi} item={facility} data={facData} stats={stats} districtId={district?.properties.id ?? null} />
        <dl className="facts">
          {rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>
          ))}
          {p.website && <div><dt>{translate(lang, "website")}</dt><dd><a href={p.website.startsWith("http") ? p.website : `https://${p.website}`} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, "")}</a></dd></div>}
        </dl>
        <div className="actions">
          <a className="btn btn-primary" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`} target="_blank" rel="noopener noreferrer">{translate(lang, "route")}</a>
          <a className="btn btn-ghost" href={`https://www.openstreetmap.org/${osmType}/${p.id.slice(1)}`} target="_blank" rel="noopener noreferrer">{translate(lang, "openOsm")}</a>
        </div>
        <p className="src">{lat.toFixed(5)}, {lon.toFixed(5)} · © OpenStreetMap</p>
      </div>
    </>
  );
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
