"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Feature, Geometry } from "geojson";
import { CAPITAL, type AreaProps, type DataIndex, type FacilityData, type Lang, type Names, type TashkentStats } from "@/lib/types";
import { nameOf, translate } from "@/lib/i18n";
import { compact, fmt, pct, signedPct, trendForecast } from "@/lib/format";
import { KIND_COLOR } from "@/lib/mapStyle";
import TrendChart from "./TrendChart";
import { RankBars, Scatter, type BarRow } from "./charts";
import { Shortage } from "./Panels";
import { areaBars, chartLabel, METRIC_COLOR, metricRef } from "@/lib/areaMetrics";
import { CountryTabs, type DashTab } from "./Analytics";
import type { Datasets, Score, Weights } from "@/lib/analytics";

type Area = Feature<Geometry, AreaProps>;

/** A modal sheet over the map: Esc and the close button leave it, focus returns to the opener. */
function Sheet({ lang, title, sub, onClose, children }: { lang: Lang; title: string; sub: string; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      // keep Tab inside the sheet while it is open
      if (e.key !== "Tab" || !sheetRef.current) return;
      const items = [...sheetRef.current.querySelectorAll<HTMLElement>('button, a[href], summary, [tabindex="0"]')].filter(el => el.offsetParent !== null || el instanceof SVGElement);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // back to the button that opened the sheet; if a pick replaced the panel, to the new panel's heading
      if (opener?.isConnected) { opener.focus(); return; }
      requestAnimationFrame(() => {
        const h = document.querySelector<HTMLElement>(".panel .p-head h2");
        if (h) { h.tabIndex = -1; h.focus(); }
      });
    };
  }, [onClose]);
  return (
    <>
    <div className="dash-scrim" onClick={onClose} aria-hidden="true" />
    <div ref={sheetRef} className="dash" role="dialog" aria-modal="true" aria-labelledby="dash-title">
      <header className="dash-head">
        <div>
          <h2 id="dash-title">{title}</h2>
          <p>{sub}</p>
        </div>
        <button ref={closeRef} className="ctl dash-close" onClick={onClose} aria-label={translate(lang, "close")} title={translate(lang, "close")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div className="dash-body">{children}</div>
    </div>
    </>
  );
}

/** Keep ranges like "3–6" on one line. */
const nb = (s: string) => s.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-l">{label}</div>
      <div className="tile-v">{value}</div>
      {sub && <div className="tile-s">{nb(sub)}</div>}
    </div>
  );
}

function Card({ title, sub, wide, children }: { title: string; sub?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`card ${wide ? "wide" : ""}`}>
      <h3>{title}</h3>
      {sub && <p className="card-sub">{nb(sub)}</p>}
      {children}
    </section>
  );
}

function Src({ items }: { items: Array<[string, string]> }) {
  return (
    <p className="dash-src">
      {items.map(([label, url], i) => (
        <span key={url}>{i > 0 && " · "}<a href={url} target="_blank" rel="noopener noreferrer">{label}</a></span>
      ))}
    </p>
  );
}

/* ---------------------------------------------------------------- city */

export function CityDashboard({ lang, region, districts, stats, facData, shorts, onPick, onClose, data, scores, weights, onWeights, tab, onTab, focus, onFocus, census }: {
  lang: Lang; region: Area; districts: Area[]; stats: TashkentStats | null; facData: FacilityData | null;
  shorts?: Record<string, Names | undefined>; onPick: (id: string) => void; onClose: () => void;
  data: Datasets; scores: Map<string, Score>; weights: Weights; onWeights: (w: Weights) => void;
  tab: DashTab; onTab: (t: DashTab) => void; focus: string | null; onFocus: (id: string) => void;
  /** the census tab, made by the app, which keeps the reader's file */
  census?: React.ReactNode;
}) {
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v);
  const f = trendForecast(region.properties.population);
  const sum = (k: "schools" | "pupils" | "preschools" | "preschoolKids") => (stats?.districts ?? []).reduce((s, d) => s + (d[k] ?? 0), 0);
  const c = facData?.city;
  const bars = (m: "population" | "growth" | "schools" | "kinder") => areaBars(districts, m, lang, stats, shorts);
  const schoolBars = bars("schools"), kinderBars = bars("kinder"), growthBars = bars("growth"), popBars = bars("population");
  const over100 = kinderBars.some(r => r.value > 1);
  const points = useMemo(() => districts.flatMap(a => {
    const g = trendForecast(a.properties.population)?.cagr;
    const d = stats?.districts.find(x => x.id === a.properties.id);
    return g != null && d?.schools ? [{ id: a.properties.id, label: chartLabel(a, lang, shorts), x: g, y: d.pupils / d.schools }] : [];
  }), [districts, stats, lang, shorts]);
  const gRef = metricRef(lang, "growth", region, stats);
  const sRef = metricRef(lang, "schools", region, stats);

  return (
    <Sheet lang={lang} title={cap(t("dashTitle", { name: nameOf(region.properties.name, lang) }))} sub={t("dashSubCity", { n: districts.length })} onClose={onClose}>
      <CountryTabs scope="city" title={cap(t("dashTitle", { name: nameOf(region.properties.name, lang) }))} sub={t("dashSubCity", { n: districts.length })} lang={lang} regions={districts} data={data} scores={scores} weights={weights} onWeights={onWeights}
        tab={tab} onTab={onTab} focus={focus} onFocus={onFocus} onPick={onPick} census={census} overview={<>
      <div className="dash-kpis">
        {f && <Tile label={t("population")} value={fmt(lang, f.latest)} sub={t("tilePopSub", { g: signedPct(lang, f.cagr), f: compact(lang, f.value) })} />}
        {stats && <Tile label={t("tileSchools")} value={fmt(lang, sum("schools"))} sub={t("tileSchoolsSub", { p: fmt(lang, sum("pupils")), a: fmt(lang, stats.city.pupilsPerSchool) })} />}
        {stats && <Tile label={t("tileKg")} value={fmt(lang, sum("preschools"))} sub={t("tileKgSub", { k: fmt(lang, sum("preschoolKids")), c: pct(lang, stats.city.coverage3to6) })} />}
        {c?.schoolPlaceShortage && <Tile label={t("tileShortSchool")} value={fmt(lang, c.schoolPlaceShortage.value)} sub={c.schoolPlaceShortageForecast2030 ? t("tileShortSchoolSub", { n: fmt(lang, c.schoolPlaceShortageForecast2030.value) }) : undefined} />}
        {c?.kindergartenPlaceShortage && <Tile label={t("tileShortKg")} value={fmt(lang, c.kindergartenPlaceShortage.value)} sub={c.kindergartenPlacesPlannedBy2030 ? t("tileShortKgSub", { n: fmt(lang, c.kindergartenPlacesPlannedBy2030.value) }) : undefined} />}
      </div>

      <div className="dash-grid">
        {stats && points.length > 2 && gRef && sRef && (
          <Card title={t("cScatter")} sub={t("cScatterSub")} wide>
            <Scatter points={points} color={METRIC_COLOR.growth} onPick={onPick}
              xRef={gRef} yRef={sRef} xFmt={v => signedPct(lang, v)} yFmt={v => fmt(lang, v)}
              xTitle={t("axGrowth")} yTitle={t("axPupils")} caption={t("cScatter")}
              isHot={p => p.x > gRef.value && p.y > sRef.value} hotLabel={t("scHot")} otherLabel={t("scOther")}
              tableLabel={t("showTable")} nameCol={t("colDistrict")} />
          </Card>
        )}
        {schoolBars.length > 0 && (
          <Card title={t("cSchools")} sub={t("cSchoolsSub")}>
            <RankBars rows={schoolBars} color={METRIC_COLOR.schools} refLine={sRef} onPick={onPick} caption={t("cSchools")} />
          </Card>
        )}
        {kinderBars.length > 0 && (
          <Card title={t("cKinder")} sub={t("cKinderSub")}>
            <RankBars rows={kinderBars} color={METRIC_COLOR.kinder} refLine={metricRef(lang, "kinder", region, stats)} onPick={onPick} caption={t("cKinder")} />
            {over100 && <p className="card-note">{t("kgOver100")}</p>}
          </Card>
        )}
        {growthBars.length > 0 && (
          <Card title={t("cGrowth")} sub={t("cGrowthSub")}>
            <RankBars rows={growthBars} color={METRIC_COLOR.growth} refLine={gRef} onPick={onPick} caption={t("cGrowth")} />
          </Card>
        )}
        {popBars.length > 0 && (
          <Card title={t("cPop")} sub={t("cPopSub")}>
            <RankBars rows={popBars} color={METRIC_COLOR.population} onPick={onPick} caption={t("cPop")} />
          </Card>
        )}
        {region.properties.population && (
          <Card title={t("cTrend")} sub={t("cTrendSub")}>
            <TrendChart pop={region.properties.population} lang={lang} />
          </Card>
        )}
        {c && (
          <Card title={t("shortTitle")}>
            <Shortage lang={lang} data={facData} heading={false} />
          </Card>
        )}
      </div>

      <Src items={[
        ["SIAT", "https://siat.stat.uz/data/246/?lang=ru"],
        ["toshstat.uz", "https://toshstat.uz/2024/Umumiy%20urta/umumtalim2024.pdf"],
        ["toshstat.uz", "https://toshstat.uz/2023/talim/ijtimoiyavgust.pdf"],
        ...(facData?.sources.find(s => s.id === "s5")?.url ? [["gazeta.uz", facData.sources.find(s => s.id === "s5")!.url!] as [string, string]] : []),
      ]} />
      </>} />
    </Sheet>
  );
}

/* ---------------------------------------------------------------- country */

export function CountryDashboard({ lang, regions, total, index, onPick, onClose, data, scores, weights, onWeights, tab, onTab, focus, onFocus }: {
  lang: Lang; regions: Area[]; total: Area | null; index: DataIndex | null; onPick: (id: string) => void; onClose: () => void;
  data: Datasets; scores: Map<string, Score>; weights: Weights; onWeights: (w: Weights) => void;
  tab: DashTab; onTab: (t: DashTab) => void; focus: string | null; onFocus: (id: string) => void;
}) {
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v);
  const f = trendForecast(total?.properties.population);
  // schools of year Y against the population of the same year; shown only when every region has both
  const per100k = useMemo(() => {
    const rows = regions.flatMap(a => {
      const r = index?.regions.find(x => x.id === a.properties.id);
      const p = r?.officialSchoolsYear ? a.properties.population?.[r.officialSchoolsYear] : undefined;
      return r?.officialSchools && p ? [{ a, schools: r.officialSchools, year: r.officialSchoolsYear, pop: p, v: (r.officialSchools / p) * 1e5 }] : [];
    });
    const sameYear = rows.every(x => x.year === rows[0]?.year);
    return rows.length === regions.length && sameYear ? rows : [];
  }, [regions, index]);
  const schoolsTotal = per100k.reduce((s, x) => s + x.schools, 0);
  const popSameYear = per100k.reduce((s, x) => s + x.pop, 0);
  const country100k = schoolsTotal && popSameYear ? (schoolsTotal / popSameYear) * 1e5 : null;
  const year = per100k[0]?.year;
  const bars = (m: "population" | "growth") => areaBars(regions, m, lang, null);
  const schoolBars: BarRow[] = [...per100k].sort((x, y) => x.v - y.v).map(x => ({
    id: x.a.properties.id, label: chartLabel(x.a, lang), value: x.v, display: fmt(lang, x.v, 1),
    detail: `${nameOf(x.a.properties.name, lang)}: ${fmt(lang, x.schools)}`,
  }));
  const gRef = metricRef(lang, "growth", total, null);
  const capital = regions.find(a => a.properties.id === CAPITAL);
  const cap100 = trendForecast(capital?.properties.population);
  const sRef = country100k ? { value: country100k, label: t("refCountry", { v: fmt(lang, country100k, 1) }) } : null;
  const points = per100k.flatMap(x => {
    const g = trendForecast(x.a.properties.population)?.cagr;
    return g == null ? [] : [{ id: x.a.properties.id, label: chartLabel(x.a, lang), x: g, y: x.v }];
  });

  return (
    <Sheet lang={lang} title={t("dashTitle", { name: t("country") })} sub={t("dashSubCountry", { n: regions.length })} onClose={onClose}>
      <CountryTabs title={t("dashTitle", { name: t("country") })} sub={t("dashSubCountry", { n: regions.length })} lang={lang} regions={regions} data={data} scores={scores} weights={weights} onWeights={onWeights}
        tab={tab} onTab={onTab} focus={focus} onFocus={onFocus} onPick={onPick} overview={<>
      <div className="dash-kpis">
        {f && <Tile label={t("population")} value={fmt(lang, f.latest)} sub={t("tileGrowthSub", { g: signedPct(lang, f.cagr) })} />}
        {f && <Tile label={t("forecast2030")} value={compact(lang, f.value)} sub={t("tileForecastSub")} />}
        {cap100 && f && <Tile label={t("tileCapital")} value={fmt(lang, cap100.latest)} sub={t("tileCapitalSub", { s: pct(lang, cap100.latest / f.latest, 1), g: signedPct(lang, cap100.cagr) })} />}
        {schoolsTotal > 0 && <Tile label={t("tileSchoolsCountry")} value={fmt(lang, schoolsTotal)} sub={country100k ? t("tileSchoolsCountrySub", { n: fmt(lang, country100k, 1), y: year ?? "" }) : undefined} />}
      </div>
      <div className="dash-grid">
        {sRef && gRef && points.length > 2 && (
          <Card title={t("cScatterCountry")} sub={t("cScatterCountrySub", { y: year ?? "" })} wide>
            <Scatter points={points} color={METRIC_COLOR.growth} onPick={onPick}
              xRef={gRef} yRef={sRef} xFmt={v => signedPct(lang, v)} yFmt={v => fmt(lang, v, 1)} yTick={v => fmt(lang, v)}
              xTitle={t("axGrowth")} yTitle={t("axSchools100k")} caption={t("cScatterCountry")}
              isHot={p => p.x > gRef.value && p.y < sRef.value} hotLabel={t("scHotCountry")} otherLabel={t("scOtherCountry")}
              tableLabel={t("showTable")} nameCol={t("colRegion")} />
          </Card>
        )}
        <Card title={t("cGrowthRegions")} sub={t("cGrowthSub")}>
          <RankBars rows={bars("growth")} color={METRIC_COLOR.growth} refLine={gRef} onPick={onPick} caption={t("cGrowthRegions")} />
        </Card>
        {schoolBars.length > 0 && (
          <Card title={t("axSchools100k")} sub={t("cSchools100kSub", { y: year ?? "" })}>
            <RankBars rows={schoolBars} color={KIND_COLOR.school} refLine={sRef} onPick={onPick} caption={t("axSchools100k")} />
          </Card>
        )}
        <Card title={t("cPopRegions")} sub={t("cPopSub")}>
          <RankBars rows={bars("population")} color={METRIC_COLOR.population} onPick={onPick} caption={t("cPopRegions")} />
        </Card>
        {total?.properties.population && (
          <Card title={t("cTrendCountry")} sub={t("cTrendSub")}>
            <TrendChart pop={total.properties.population} lang={lang} />
          </Card>
        )}
      </div>
      <Src items={[["SIAT 246", "https://siat.stat.uz/data/246/?lang=ru"], ["SIAT 829", "https://siat.stat.uz/data/829/?lang=ru"]]} />
      </>} />
    </Sheet>
  );
}
