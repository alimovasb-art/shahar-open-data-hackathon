"use client";

/*
 * The analytics views: tabs of the country sheet (pressure index, population, schools,
 * health, housing and income, climate, neighbours) and the passport block in the side panel.
 * Every figure comes from public/data/stats; see lib/analytics.ts for the formulas.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Feature, Geometry } from "geojson";
import { CAPITAL, type AreaProps, type FacilityData, type Lang, type PoiKind } from "@/lib/types";
import { kwPerFlat, PLOT_KM, POWER_NORM, type Stove } from "@/lib/sim";
import { nameOf } from "@/lib/i18n";
import { fmt, pct, signedPct } from "@/lib/format";
import { KIND_COLOR } from "@/lib/mapStyle";
import { chartLabel, METRIC_COLOR } from "@/lib/areaMetrics";
import { RankBars, type BarRow } from "./charts";
import { ageShares, COMPONENTS, latest, MAP_COMPLETE, PRESETS, profile, schoolMapShare, type AccessKind, type Datasets, type Profile, type Score, type Val, type Weights } from "@/lib/analytics";
import { ta, type AKey } from "@/lib/i18nAnalytics";

type Area = Feature<Geometry, AreaProps>;
type T = (k: AKey, v?: Record<string, string | number>) => string;

const signed = (lang: Lang, v: number, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(lang, Math.abs(v), d);
const nb = (s: string) => s.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2");

/* ------------------------------------------------------------ catalogue */

type Def = {
  title: AKey;
  /** a shorter name for switches */
  short?: AKey;
  sub?: AKey;
  get: (p: Profile) => Val | null;
  show: (lang: Lang, v: number) => string;
  color: string;
  /** indicator keys whose SIAT pages are the source */
  src?: string[];
  /** extra source line (non-SIAT) */
  ext?: "access" | "env";
};

const pctRaw = (lang: Lang, v: number) => `${fmt(lang, v, 1)}%`;
const mln = (lang: Lang, v: number) => `${fmt(lang, v, v >= 10 ? 1 : 2)} ${ta(lang, "unitMln")}`;

const far = (k: AccessKind) => (p: Profile): Val | null => (p.far[k] ? { value: p.far[k]!.share, year: "" } : null);

export const DEFS = {
  natural: { title: "cNatural", sub: "cNaturalSub", get: p => p.naturalPer1000, show: (l, v) => signed(l, v), color: METRIC_COLOR.growth, src: ["naturalIncrease", "pop"] },
  migration: { title: "cMigration", sub: "cMigrationSub", get: p => p.migrationPer1000, show: (l, v) => signed(l, v), color: "var(--lapis)", src: ["arrivals", "departures"] },
  birth: { title: "cBirth", sub: "cBirthSub", get: p => p.birthRate, show: (l, v) => fmt(l, v, 1), color: METRIC_COLOR.growth, src: ["birthRate"] },
  age: { title: "cMedianAge", sub: "cMedianAgeSub", get: p => p.medianAge, show: (l, v) => fmt(l, v, 1), color: "var(--lapis)", src: ["medianAge"] },
  kids: { title: "cKids", sub: "cShareSub", get: p => p.kidsShare, show: (l, v) => pct(l, v, 1), color: KIND_COLOR.kindergarten, src: ["age0_2", "age3_5", "age6_7", "age8_15", "age16_17"] },
  old: { title: "cOld", sub: "cShareSub", get: p => p.oldShare, show: (l, v) => pct(l, v, 1), color: "var(--lapis)", src: ["age65p"] },
  urban: { title: "cUrban", sub: "cShareSub", get: p => p.urbanShare, show: (l, v) => pct(l, v), color: "var(--lapis)", src: ["popUrban"] },
  pupils: { title: "cPupilsPerSchool", get: p => p.pupilsPerSchool, show: (l, v) => fmt(l, v), color: KIND_COLOR.school, src: ["pupils", "schools"] },
  preschool: { title: "cPreschool", sub: "cPreschoolSub", get: p => p.preschoolCoverage, show: (l, v) => pct(l, v), color: KIND_COLOR.kindergarten, src: ["preschoolCoverage"] },
  doctors: { title: "cDoctors", sub: "cPerTenK", get: p => p.doctorsPer10k, show: (l, v) => fmt(l, v, 1), color: KIND_COLOR.clinic, src: ["doctorsPer10k", "doctors"] },
  beds: { title: "cBeds", sub: "cPerTenK", get: p => p.bedsPer10k, show: (l, v) => fmt(l, v, 1), color: KIND_COLOR.hospital, src: ["bedsPer10k", "beds"] },
  housing: { title: "cHousing", sub: "cHousingSub", get: p => p.housingPer1000, show: (l, v) => `${fmt(l, v)} ${ta(l, "unitM2")}`, color: "var(--ochre)", src: ["housingCommissioned", "pop"] },
  housingStock: { title: "cHousingStock", get: p => p.housingPerCapita, show: (l, v) => `${fmt(l, v, 1)} ${ta(l, "unitM2")}`, color: "var(--ochre)", src: ["housingPerCapita"] },
  wage: { title: "cWage", sub: "cMoneySub", get: p => p.wage, show: (l, v) => mln(l, v / 1e6), color: "var(--dome)", src: ["avgWage"] },
  unemp: { title: "cUnemp", sub: "cRateSub", get: p => p.unemployment, show: pctRaw, color: "var(--lapis)", src: ["unemploymentRate"] },
  poverty: { title: "cPoverty", sub: "cRateSub", get: p => p.poverty, show: pctRaw, color: "var(--lapis)", src: ["povertyRate"] },
  grp: { title: "cGrp", sub: "cMoneySub", get: p => p.grpPerCapita, show: (l, v) => mln(l, v / 1e3), color: "var(--dome)", src: ["grpPerCapita"] },
  invest: { title: "cInvest", sub: "cMoneySub", get: p => p.investPerCapita, show: (l, v) => mln(l, v / 1e3), color: "var(--dome)", src: ["investPerCapita"] },
  emis: { title: "cEmis", sub: "cEmisSub", get: p => p.emissionsPerCapita, show: (l, v) => `${fmt(l, v)} ${ta(l, "unitKg")}`, color: "var(--mark-mute)", src: ["emissions", "pop"] },
  water: { title: "pWater", short: "lgWater", get: p => p.waterPct, show: pctRaw, color: "var(--dome)", src: ["waterSupplyPct"] },
  gas: { title: "pGas", short: "lgGas", get: p => p.gasPct, show: pctRaw, color: "var(--ochre)", src: ["gasSupplyPct"] },
  sewer: { title: "pSewer", short: "lgSewer", get: p => p.sewerPct, show: pctRaw, color: "var(--lapis)", src: ["sewerPct"] },
  farSchool: { title: "cFar_school", sub: "cFarSub", get: far("school"), show: (l, v) => pct(l, v), color: KIND_COLOR.school, ext: "access" },
  farKinder: { title: "cFar_kindergarten", sub: "cFarSub", get: far("kindergarten"), show: (l, v) => pct(l, v), color: KIND_COLOR.kindergarten, ext: "access" },
  farClinic: { title: "cFar_clinic", sub: "cFarSub", get: far("clinic"), show: (l, v) => pct(l, v), color: KIND_COLOR.clinic, ext: "access" },
  farHospital: { title: "cFar_hospital", sub: "cFarSub", get: far("hospital"), show: (l, v) => pct(l, v), color: KIND_COLOR.hospital, ext: "access" },
  pm25: { title: "cPm25", sub: "cPm25Sub", get: p => p.pm25, show: (l, v) => fmt(l, v, 1), color: "var(--mark-mute)", ext: "env" },
} satisfies Record<string, Def>;
export type DefKey = keyof typeof DEFS;

/** How a part of the index reads, in its own units. */
export function partText(lang: Lang, key: string, v: number) {
  switch (key) {
    case "schoolAgeChange": return signedPct(lang, v);
    case "pupilsPerSchool": return fmt(lang, v);
    case "preschoolCoverage": return pct(lang, v);
    case "migration": case "natural": return signed(lang, v);
    case "doctors": return fmt(lang, v, 1);
    case "heat": return `${signed(lang, v, 0)} ${ta(lang, "unitDays")}`;
    default: return fmt(lang, v, 1);
  }
}

/* -------------------------------------------------------------- helpers */

export function useProfiles(data: Datasets, ids: string[]) {
  return useMemo(() => new Map(ids.map(id => [id, profile(data, id)])), [data, ids]);
}

function rowsFor(def: Def, areas: Area[], profiles: Map<string, Profile>, lang: Lang, data?: Datasets): BarRow[] {
  return areas.flatMap(a => {
    const v = profiles.get(a.properties.id) ? def.get(profiles.get(a.properties.id)!) : null;
    if (!v || !isFinite(v.value)) return [];
    const display = def.show(lang, v.value);
    // distances to schools: hatched where the map holds too few of the region's schools
    const share = def.ext === "access" && data ? schoolMapShare(data, a.properties.id) : null;
    const weak = share != null && share < MAP_COMPLETE;
    return [{ id: a.properties.id, label: chartLabel(a, lang), value: v.value, display, light: weak,
      detail: `${nameOf(a.properties.name, lang)}: ${display}${v.year ? ` (${v.year})` : ""}${weak ? `; ${ta(lang, "mapShare", { p: pct(lang, share!) })}` : ""}` }];
  }).sort((x, y) => y.value - x.value);
}

function SiatLinks({ data, keys, lang }: { data: Datasets; keys?: string[]; lang: Lang }) {
  const metas = (keys ?? []).map(k => data.ind?.meta[k]).filter((m): m is NonNullable<typeof m> => !!m?.url);
  const seen = new Set<string>();
  const uniq = metas.filter(m => (seen.has(m.url) ? false : (seen.add(m.url), true)));
  if (!uniq.length) return null;
  return (
    <p className="src">{ta(lang, "source")}:{" "}
      {uniq.map((m, i) => <span key={m.url}>{i > 0 && ", "}<a href={`${m.url}?lang=${lang === "uz" ? "uz" : lang}`} target="_blank" rel="noopener noreferrer" title={nameOf(m.title, lang)}>SIAT {m.siatId}</a></span>)}
    </p>
  );
}

function ExtSrc({ data, kind, lang }: { data: Datasets; kind: "access" | "env" | "air"; lang: Lang }) {
  if (kind === "access" && data.acc) {
    const m = data.acc.meta;
    return <p className="src">{ta(lang, "source")}: <a href={m.population.url} target="_blank" rel="noopener noreferrer">WorldPop</a>, © OpenStreetMap</p>;
  }
  const m = kind === "air" ? data.env?.meta.air : data.env?.meta.heat;
  if (!m) return null;
  return <p className="src">{ta(lang, "source")}: <a href={m.url} target="_blank" rel="noopener noreferrer">{m.source}</a></p>;
}

function Card({ title, sub, wide, children }: { title: string; sub?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`card ${wide ? "wide" : ""}`}>
      <h3>{nb(title)}</h3>
      {sub && <p className="card-sub">{nb(sub)}</p>}
      {children}
    </section>
  );
}

/** One measure across the regions, with the country as the dashed reference. */
function MetricCard({ k, data, areas, profiles, country, lang, onPick, note, refKey = "refCountry", src }: {
  k: DefKey; data: Datasets; areas: Area[]; profiles: Map<string, Profile>; country: Profile | null; lang: Lang; onPick?: (id: string) => void; note?: string; refKey?: AKey;
  /** a source line that replaces the default one */
  src?: React.ReactNode;
}) {
  const def: Def = DEFS[k];
  const rows = rowsFor(def, areas, profiles, lang, data);
  if (rows.length < 3) return null;
  // a country figure would mix complete and incomplete map areas
  const c0 = country && def.ext !== "access" ? def.get(country) : null;
  const firstYear = def.get(profiles.get(rows[0].id)!)?.year || c0?.year || "";
  // a reference from another year would compare different things
  const c = c0 && (!c0.year || !firstYear || c0.year === firstYear) ? c0 : null;
  return (
    <Card title={ta(lang, def.title)} sub={def.sub ? ta(lang, def.sub, { y: c?.year || firstYear }) : firstYear ? ta(lang, "yearShort", { y: firstYear }) : undefined}>
      <RankBars rows={rows} color={def.color} onPick={onPick} caption={ta(lang, def.title)}
        refLine={c ? { value: c.value, label: ta(lang, refKey, { v: def.show(lang, c.value) }) } : null} />
      {note && <p className="card-note">{note}</p>}
      {src ?? (def.ext ? <ExtSrc data={data} kind={k === "pm25" ? "air" : def.ext} lang={lang} /> : <SiatLinks data={data} keys={def.src} lang={lang} />)}
    </Card>
  );
}

/* --------------------------------------------------------- small charts */

/** Population growth split in two: natural increase and migration, per 1 000 residents, on one zero line. */
function SplitBars({ rows, lang, onPick, caption }: {
  rows: Array<{ id: string; label: string; natural: number; migration: number }>; lang: Lang; onPick?: (id: string) => void; caption: string;
}) {
  if (!rows.length) return null;
  const lo = Math.min(0, ...rows.map(r => Math.min(r.natural, 0) + Math.min(r.migration, 0)));
  const hi = Math.max(0, ...rows.map(r => Math.max(r.natural, 0) + Math.max(r.migration, 0))) * 1.04;
  const span = hi - lo || 1;
  const X = (v: number) => ((v - lo) / span) * 100;
  const sorted = [...rows].sort((a, b) => (b.natural + b.migration) - (a.natural + a.migration));
  return (
    <figure className="rb split">
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="lg" aria-hidden="true">
        <span><i style={{ background: METRIC_COLOR.growth }} />{ta(lang, "lgNatural")}</span>
        <span><i style={{ background: "var(--lapis)" }} />{ta(lang, "lgMigration")}</span>
      </div>
      <ol className="rb-list">
        {sorted.map(r => {
          const n0 = Math.min(0, r.natural), n1 = Math.max(0, r.natural);
          const m0 = r.migration >= 0 ? n1 : n0 + r.migration, m1 = r.migration >= 0 ? n1 + r.migration : n0;
          const total = r.natural + r.migration;
          const label = `${r.label}: ${ta(lang, "lgNatural")} ${signed(lang, r.natural)}, ${ta(lang, "lgMigration")} ${signed(lang, r.migration)}`;
          const inner = (
            <>
              <span className="rb-name">{r.label}</span>
              <span className="rb-track">
                <i className="rb-bar sp-n" style={{ left: `${X(n0)}%`, width: `${X(n1) - X(n0)}%` }} />
                <i className="rb-bar sp-m" style={{ left: `${X(m0)}%`, width: `${X(m1) - X(m0)}%` }} />
                <i className="rb-zero" style={{ left: `${X(0)}%` }} />
              </span>
              <span className="rb-val">{signed(lang, total)}</span>
            </>
          );
          return (
            <li key={r.id}>
              {onPick
                ? <button className="rb-grid rb-row" onClick={() => onPick(r.id)} title={label} aria-label={label}>{inner}</button>
                : <div className="rb-grid rb-row" title={label}>{inner}</div>}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/** Then and now on one scale: a grey dot for the past, a coloured dot for today. */
function Dumbbell({ rows, lang, onPick, caption, unit }: {
  rows: Array<{ id: string; label: string; from: number; to: number }>; lang: Lang; onPick?: (id: string) => void; caption: string; unit: string;
}) {
  if (!rows.length) return null;
  const hi = Math.max(...rows.map(r => Math.max(r.from, r.to))) * 1.06 || 1;
  const X = (v: number) => (v / hi) * 100;
  const sorted = [...rows].sort((a, b) => b.to - a.to);
  return (
    <figure className="rb db" style={{ ["--val-w" as string]: "74px" }}>
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="lg" aria-hidden="true">
        <span><i className="lg-dot" style={{ background: "var(--mark-mute)" }} />{ta(lang, "lg2000s")}</span>
        <span><i className="lg-dot" style={{ background: "var(--u4)" }} />{ta(lang, "lg2016")}</span>
      </div>
      <ol className="rb-list">
        {sorted.map(r => {
          const label = `${r.label}: ${fmt(lang, r.from)} → ${fmt(lang, r.to)} ${unit}`;
          const a = X(Math.min(r.from, r.to)), b = X(Math.max(r.from, r.to));
          const inner = (
            <>
              <span className="rb-name">{r.label}</span>
              <span className="rb-track">
                <i className="db-line" style={{ left: `${a}%`, width: `${b - a}%` }} />
                <i className="db-dot is-from" style={{ left: `${X(r.from)}%` }} />
                <i className="db-dot is-to" style={{ left: `${X(r.to)}%` }} />
              </span>
              <span className="rb-val">{fmt(lang, r.from)}→{fmt(lang, r.to)}</span>
            </>
          );
          return (
            <li key={r.id}>
              {onPick
                ? <button className="rb-grid rb-row" onClick={() => onPick(r.id)} title={label} aria-label={label}>{inner}</button>
                : <div className="rb-grid rb-row" title={label}>{inner}</div>}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/* ------------------------------------------------------------ the index */

function radioKeys<V extends string>(options: readonly V[], value: V | null, set: (v: V) => void) {
  return (e: React.KeyboardEvent<HTMLElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = value ? options.indexOf(value) : -1;
    set(options[(i + step + options.length) % options.length]);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
}

const PRESET_KEYS = Object.keys(PRESETS) as Array<keyof typeof PRESETS>;
const same = (a: Weights, b: Weights) => COMPONENTS.every(c => (a[c.key] ?? 0) === (b[c.key] ?? 0));

export function WeightsEditor({ lang, weights, onWeights, available }: { lang: Lang; weights: Weights; onWeights: (w: Weights) => void; available: Set<string> }) {
  // a preset is offered only where at least two of its factors have data
  const presets = PRESET_KEYS.filter(k => COMPONENTS.filter(c => available.has(c.key) && (PRESETS[k][c.key] ?? 0) > 0).length >= 2);
  const preset = presets.find(k => same(PRESETS[k], weights)) ?? null;
  const comps = COMPONENTS.filter(c => available.has(c.key));
  return (
    <>
      <div className="seg-sm wrap" role="radiogroup" aria-label={ta(lang, "presetsAria")} onKeyDown={radioKeys(presets, preset, k => onWeights(PRESETS[k]))}>
        {presets.map(k => (
          <button key={k} role="radio" aria-checked={preset === k} tabIndex={preset === k || (!preset && k === "balanced") ? 0 : -1} onClick={() => onWeights(PRESETS[k])}>{ta(lang, `preset_${k}` as AKey)}</button>
        ))}
      </div>
      <div className="wts">
        {comps.map(c => {
          const w = weights[c.key] ?? 0;
          const label = ta(lang, `comp_${c.key}` as AKey);
          return (
            <label key={c.key} className={`wt ${w ? "" : "is-off"}`}>
              <span>{label}<small>{ta(lang, c.dir > 0 ? "dir_up" : "dir_down")}</small></span>
              <input type="range" min={0} max={3} step={1} value={w} aria-valuetext={w ? String(w) : ta(lang, "idxOff")}
                onChange={e => onWeights({ ...weights, [c.key]: Number(e.target.value) })} />
              <b aria-hidden="true">{w}</b>
            </label>
          );
        })}
      </div>
    </>
  );
}

/** What one area's score is made of: each counted part on a 0–100 scale, in its own units. */
export function Parts({ lang, score, caption }: { lang: Lang; score: Score; caption?: string }) {
  const counted = score.parts.filter(p => p.weight > 0 && p.score != null);
  const rest = score.parts.filter(p => !(p.weight > 0 && p.score != null) && (p.weight > 0 || p.value != null));
  const rows: BarRow[] = counted
    .sort((a, b) => b.score! * b.weight - a.score! * a.weight)
    .map(p => ({ id: p.key, label: ta(lang, `comp_${p.key}` as AKey), value: p.score! * 100, display: partText(lang, p.key, p.value!), detail: `${fmt(lang, p.score! * 100)} / 100` }));
  return (
    <>
      <RankBars rows={rows} color="var(--u4)" max={100} caption={caption ?? ta(lang, "idxPartsSub")} />
      {rest.length > 0 && (
        <p className="card-note">
          {rest.map((p, i) => <span key={p.key}>{i > 0 && "; "}{ta(lang, `comp_${p.key}` as AKey)}: {p.value == null ? ta(lang, "idxNoData") : `${partText(lang, p.key, p.value)}, ${ta(lang, "idxOff")}`}</span>)}
        </p>
      )}
    </>
  );
}

function IndexTab({ lang, areas, scores, weights, onWeights, available, focus, onFocus, onPick, dk }: {
  lang: Lang; areas: Area[]; scores: Map<string, Score>; weights: Weights; onWeights: (w: Weights) => void; available: Set<string>;
  focus: string | null; onFocus: (id: string) => void; onPick: (id: string) => void; dk: (k: AKey) => AKey;
}) {
  const rows: BarRow[] = areas.flatMap(a => {
    const s = scores.get(a.properties.id);
    return s?.index != null ? [{ id: a.properties.id, label: chartLabel(a, lang), value: s.index, display: fmt(lang, s.index), detail: `${nameOf(a.properties.name, lang)}: ${ta(lang, "idxScore", { v: fmt(lang, s.index) })}` }] : [];
  }).sort((x, y) => y.value - x.value);
  const sel = focus && scores.get(focus)?.index != null ? focus : rows[0]?.id ?? null;
  const selArea = areas.find(a => a.properties.id === sel);
  const s = sel ? scores.get(sel) : null;
  return (
    <>
      <p className="tab-lead">{ta(lang, dk("idxLead"), { n: areas.length })}</p>
      <div className="dash-grid">
        <Card title={ta(lang, dk("idxRank"))} sub={ta(lang, dk("idxRankSub"))}>
          {rows.length ? <RankBars rows={rows} color="var(--u4)" max={100} focusId={sel} onPick={onFocus} caption={ta(lang, dk("idxRank"))} /> : <p className="muted">{ta(lang, "idxNa")}</p>}
        </Card>
        <>
          {s && selArea && (
            <Card title={ta(lang, "idxParts", { name: nameOf(selArea.properties.name, lang) })} sub={ta(lang, dk("idxPartsSub"))}>
              <p className="idx-big"><b>{fmt(lang, s.index ?? 0)}</b><span>/100 · {ta(lang, "rankOf", { r: s.rank, n: rows.length })} · {ta(lang, "idxUsed", { k: s.used, n: COMPONENTS.filter(c => available.has(c.key) && (weights[c.key] ?? 0) > 0).length })}</span></p>
              <Parts lang={lang} score={s} caption={ta(lang, dk("idxPartsSub"))} />
              <button className="btn btn-ghost btn-sm" onClick={() => onPick(sel!)}>{ta(lang, "idxOpen")}</button>
            </Card>
          )}
          <Card title={ta(lang, "idxWeights")} sub={ta(lang, "idxWeightsSub")}>
            <WeightsEditor lang={lang} weights={weights} onWeights={onWeights} available={available} />
            <p className="card-note">{ta(lang, dk("idxMethod"))}</p>
            <p className="card-note">{ta(lang, dk("idxMapHint"))}</p>
          </Card>
        </>
      </div>
    </>
  );
}

/* ------------------------------------------------------------- the tabs */

export type DashTab = "overview" | "census" | "index" | "people" | "education" | "health" | "living" | "climate" | "world";

/** The analytics tabs: across the regions of the country, or across the districts of Tashkent ("city"). */
export function CountryTabs({ lang, regions, data, scores, weights, onWeights, tab, onTab, focus, onFocus, onPick, overview, census, scope = "country", title = "", sub = "" }: {
  lang: Lang; regions: Area[]; data: Datasets; scores: Map<string, Score>; weights: Weights; onWeights: (w: Weights) => void;
  tab: DashTab; onTab: (t: DashTab) => void; focus: string | null; onFocus: (id: string) => void; onPick: (id: string) => void; overview: React.ReactNode;
  /** Tashkent only: the census tab, a page of its own after the overview */
  census?: React.ReactNode;
  scope?: "country" | "city";
  /** the sheet's title and subtitle, repeated on the first page of the PDF */
  title?: string; sub?: string;
}) {
  const t: T = (k, v) => ta(lang, k, v);
  const city = scope === "city";
  const dk = (k: AKey) => (city ? (`${k}D` as AKey) : k);
  const refKey: AKey = city ? "refCity" : "refCountry";
  const ids = useMemo(() => regions.map(r => r.properties.id), [regions]);
  const profiles = useProfiles(data, ids);
  const country = useMemo(() => (data.ind ? profile(data, city ? CAPITAL : "1700") : null), [data, city]);
  // districts: doctors are counted where they work and heat is sampled once per city, so neither enters the index
  const available = useMemo(() => new Set(COMPONENTS
    .filter(c => !(city && (c.key === "doctors" || c.key === "heat")))
    .filter(c => ids.filter(id => c.get(profiles.get(id)!) != null).length >= 3).map(c => c.key)), [ids, profiles, city]);

  const tabs: DashTab[] = ["overview"];
  if (census) tabs.push("census");
  if (data.ind) tabs.push("index", "people", "education");
  if (data.ind && !city) tabs.push("health");
  if (data.ind) tabs.push("living");
  if (!city && (data.env || data.ind)) tabs.push("climate");
  if (!city && data.bench) tabs.push("world");
  const cur = tabs.includes(tab) ? tab : "overview";

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : step ? (tabs.indexOf(cur) + step + tabs.length) % tabs.length : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(tabs[to]);
    const list = e.currentTarget;
    requestAnimationFrame(() => list.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  // in Tashkent the district school and kindergarten figures come from the city statistics office
  const tashSrc = (url: string) => <p className="src">{t("source")}: <a href={url} target="_blank" rel="noopener noreferrer">toshstat.uz</a></p>;
  const CITY_SRC: Partial<Record<DefKey, React.ReactNode>> = city ? {
    pupils: tashSrc("https://toshstat.uz/2024/Umumiy%20urta/umumtalim2024.pdf"),
    preschool: tashSrc("https://toshstat.uz/2023/talim/ijtimoiyavgust.pdf"),
  } : {};
  const mc = (k: DefKey, note?: string) => <MetricCard key={k} k={k} data={data} areas={regions} profiles={profiles} country={city && CITY_SRC[k] ? null : country} lang={lang} onPick={onPick} note={note} refKey={refKey} src={CITY_SRC[k]} />;

  const bodyFor = (k: DashTab): React.ReactNode => {
  if (k === "index") {
    return <IndexTab lang={lang} areas={regions} scores={scores} weights={weights} onWeights={onWeights} available={available} focus={focus} onFocus={onFocus} onPick={onPick} dk={dk} />;
  } else if (k === "people") {
    const split = regions.flatMap(a => {
      const p = profiles.get(a.properties.id)!;
      return p.naturalPer1000 && p.migrationPer1000 ? [{ id: a.properties.id, label: chartLabel(a, lang), natural: p.naturalPer1000.value, migration: p.migrationPer1000.value }] : [];
    });
    const y = country?.naturalPer1000?.year ?? "";
    return (
      <>
      {city && <p className="tab-lead">{t("regNoteD")}</p>}
      <div className="dash-grid">
        {split.length > 2 && (
          <Card title={t("cGrowthSrc")} sub={t("cGrowthSrcSub", { y })} wide>
            <SplitBars rows={split} lang={lang} onPick={onPick} caption={t("cGrowthSrc")} />
            <SiatLinks data={data} keys={["naturalIncrease", "arrivals", "departures", "pop"]} lang={lang} />
          </Card>
        )}
        {mc("age")}{mc("kids")}{mc("old")}{!city && mc("urban")}{mc("birth")}
      </div>
      </>
    );
  } else if (k === "education") {
    const sa = regions.flatMap(a => {
      const s = profiles.get(a.properties.id)!.schoolAge;
      return s ? [{ id: a.properties.id, label: chartLabel(a, lang), value: s.change, display: signedPct(lang, s.change), detail: `${nameOf(a.properties.name, lang)}: ${t("schoolAgeDetail", { now: fmt(lang, s.now), then: fmt(lang, s.target), t: s.targetYear })}` }] : [];
    }).sort((x, y) => y.value - x.value);
    const cs = country?.schoolAge;
    const h = cs ? cs.targetYear - Number(cs.baseYear) : 4;
    return (
      <div className="dash-grid">
        {sa.length > 2 && cs && (
          <Card title={t("cSchoolAge2030", { t: cs.targetYear })} sub={t("cSchoolAge2030Sub", { h, t: cs.targetYear })}>
            <RankBars rows={sa} color={KIND_COLOR.school} onPick={onPick} caption={t("cSchoolAge2030", { t: cs.targetYear })}
              refLine={{ value: cs.change, label: t(refKey, { v: signedPct(lang, cs.change) }) }} />
            <p className="card-note">{t("schoolAgeDetail", { now: fmt(lang, cs.now), then: fmt(lang, cs.target), t: cs.targetYear })} · {t("eduMethod", { b: cs.baseYear, h, a1: 6 - h, a2: 17 - h, t: cs.targetYear })}</p>
            <SiatLinks data={data} keys={["age0_2", "age3_5", "age6_7", "age8_15", "age16_17"]} lang={lang} />
          </Card>
        )}
        {mc("pupils")}{mc("preschool", [...profiles.values()].some(p => (p.preschoolCoverage?.value ?? 0) > 1) ? t("over100") : undefined)}
        {data.acc && data.osm && mc("farSchool", t("accNote"))}
      </div>
    );
  } else if (k === "health") {
    return (
      <div className="dash-grid">
        {mc("doctors")}{mc("beds")}
      </div>
    );
  } else if (k === "living") {
    return (
      <div className="dash-grid">
        {mc("housing")}{mc("housingStock")}{mc("wage")}{mc("unemp")}{mc("poverty")}{mc("grp")}{mc("invest")}
        <UtilCard lang={lang} data={data} regions={regions} profiles={profiles} country={country} onPick={onPick} refKey={refKey} />
      </div>
    );
  } else if (k === "climate") {
    const heat = regions.flatMap(a => {
      const h = profiles.get(a.properties.id)!.hot35Change;
      return h ? [{ id: a.properties.id, label: chartLabel(a, lang), from: h.from, to: h.to }] : [];
    });
    return (
      <div className="dash-grid">
        {heat.length > 2 && (
          <Card title={t("cHeat")} sub={t("cHeatSub")} wide>
            <Dumbbell rows={heat} lang={lang} onPick={onPick} caption={t("cHeat")} unit={t("unitDays")} />
            <p className="card-note">{t("heatNote")}</p>
            <ExtSrc data={data} kind="env" lang={lang} />
          </Card>
        )}
        {mc("pm25", t("airNote"))}
        {mc("emis")}
        {!data.env && <p className="muted">{t("noEnv")}</p>}
      </div>
    );
  } else if (k === "world" && data.bench) {
    return <World lang={lang} data={data} />;
  } else if (k === "census" && census) {
    return census;
  }
  return overview;
  };
  const body = bodyFor(cur);

  /* ----- downloads: Excel with every figure, PDF with every tab */
  const [busy, setBusy] = useState<null | "xlsx" | "pdf">(null);
  const [failed, setFailed] = useState(false);
  const repRef = useRef<HTMLDivElement>(null);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const base = `shahar-pulse-${city ? "tashkent" : "uzbekistan"}-${stamp}`;
  const saveXlsx = async () => {
    if (busy) return;
    setBusy("xlsx"); setFailed(false);
    try {
      const { downloadXlsx } = await import("./exportFiles");
      await downloadXlsx({ lang, city, title, fileName: `${base}.xlsx`, areas: regions, data, profiles, ref: country, refId: city ? CAPITAL : "1700", scores, weights, available });
    } catch (e) { console.error(e); setFailed(true); }
    setBusy(null);
  };
  useEffect(() => {
    if (busy !== "pdf") return;
    let live = true;
    (async () => {
      try {
        await document.fonts.ready;
        await new Promise(r => setTimeout(r, 400));
        if (!repRef.current) throw new Error("report not mounted");
        const { downloadPdf } = await import("./exportFiles");
        await downloadPdf(repRef.current, `${base}.pdf`, `${stamp}  ·  siat.stat.uz`);
      } catch (e) { console.error(e); if (live) setFailed(true); }
      if (live) setBusy(null);
    })();
    return () => { live = false; };
  }, [busy, base, stamp]);

  const dlIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14" /></svg>;
  return (
    <>
      <div className="tabbar">
        <div className="tabs" role="tablist" aria-label={t("tabsAria")} onKeyDown={onKey}>
          {tabs.map(k => (
            <button key={k} id={`tab-${k}`} role="tab" aria-selected={cur === k} aria-controls="tab-panel" tabIndex={cur === k ? 0 : -1} className="tab" onClick={() => onTab(k)}>
              {t(`tab_${k}` as AKey)}
            </button>
          ))}
        </div>
        <div className="dl" role="group" aria-label={t("dlAria")}>
          <button className="dl-btn" onClick={saveXlsx} disabled={!!busy} title={t("dlXlsxTitle")} aria-label={t("dlXlsxTitle")}>{dlIcon}{t("dlXlsx")}</button>
          <button className="dl-btn" onClick={() => { if (!busy) { setFailed(false); setBusy("pdf"); } }} disabled={!!busy} title={t("dlPdfTitle")} aria-label={t("dlPdfTitle")}>{dlIcon}{t("dlPdf")}</button>
        </div>
      </div>
      <p className="dl-status" role="status" aria-live="polite">{busy === "xlsx" ? t("dlBusyXlsx") : busy === "pdf" ? t("dlBusyPdf") : failed ? t("dlFail") : ""}</p>
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${cur}`}>{body}</div>
      {busy === "pdf" && createPortal(
        <div ref={repRef} className="report" aria-hidden="true" inert>
          <header className="rep-cover">
            <p className="rep-brand">Shahar Pulse</p>
            <h1>{title}</h1>
            {sub && <p>{sub}</p>}
            <p className="rep-meta">{t("repDate", { d: new Date().toLocaleDateString(lang === "en" ? "en-GB" : lang === "uz" ? "uz-Latn-UZ" : "ru-RU") })}</p>
            <p className="rep-meta">{t("repSrc")}</p>
          </header>
          {tabs.filter(k => k !== "census").map((k, i) => (
            <Fragment key={k}>
              <h2 className="rep-h" data-first={i === 0 ? "1" : undefined}>{t(`tab_${k}` as AKey)}</h2>
              <div className="rep-tab">{bodyFor(k)}</div>
            </Fragment>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

const UTIL = ["water", "gas", "sewer"] as const;

function UtilCard({ lang, data, regions, profiles, country, onPick, refKey }: { lang: Lang; data: Datasets; regions: Area[]; profiles: Map<string, Profile>; country: Profile | null; onPick: (id: string) => void; refKey: AKey }) {
  const [k, setK] = useState<(typeof UTIL)[number]>("water");
  const def: Def = DEFS[k];
  const rows = rowsFor(def, regions, profiles, lang);
  if (rows.length < 3) return null;
  const c = country ? def.get(country) : null;
  return (
    <Card title={ta(lang, "cUtil")} sub={ta(lang, "cUtilSub", { y: c?.year ?? def.get(profiles.get(rows[0].id)!)?.year ?? "" })}>
      <div className="seg-sm" role="radiogroup" aria-label={ta(lang, "cUtil")} onKeyDown={radioKeys(UTIL, k, setK)}>
        {UTIL.map(u => <button key={u} role="radio" aria-checked={k === u} tabIndex={k === u ? 0 : -1} onClick={() => setK(u)}>{ta(lang, DEFS[u].short)}</button>)}
      </div>
      <RankBars rows={rows} color={def.color} onPick={onPick} caption={`${ta(lang, "cUtil")}: ${ta(lang, def.short ?? def.title)}`} max={100}
        refLine={c ? { value: c.value, label: ta(lang, refKey, { v: def.show(lang, c.value) }) } : null} />
      <SiatLinks data={data} keys={def.src} lang={lang} />
    </Card>
  );
}

function World({ lang, data }: { lang: Lang; data: Datasets }) {
  const b = data.bench!;
  const codes = Object.keys(b.indicators);
  return (
    <>
      <p className="tab-lead">{ta(lang, "worldLead")}</p>
      <div className="dash-grid">
        {codes.map(code => {
          const ind = b.indicators[code];
          const rows: BarRow[] = Object.entries(b.countries).flatMap(([iso, c]) => {
            const l = c.values[code]?.latest;
            return l ? [{ id: iso, label: nameOf(c.name, lang), value: l.value, display: fmt(lang, l.value, Math.abs(l.value) >= 100 ? 0 : 1), detail: `${nameOf(c.name, lang)}: ${fmt(lang, l.value, 1)} (${l.year})` }] : [];
          }).sort((x, y) => y.value - x.value);
          if (rows.length < 2) return null;
          const years = [...new Set(Object.values(b.countries).map(c => c.values[code]?.latest?.year).filter(Boolean))].sort();
          const hib = ind.higherIsBetter;
          return (
            <Card key={code} title={nameOf(ind.title, lang)} sub={`${nameOf(ind.unit, lang)}, ${years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0] ?? ""}${hib == null ? "" : ` · ${ta(lang, hib ? "higherBetter" : "lowerBetter")}`}`}>
              <RankBars rows={rows} color="var(--dome)" focusId="UZB" caption={nameOf(ind.title, lang)} />
            </Card>
          );
        })}
      </div>
      <p className="dash-src">{ta(lang, "source")}: <a href={b.meta.url} target="_blank" rel="noopener noreferrer">{b.meta.source}</a>, {b.meta.licence}</p>
    </>
  );
}

/* ------------------------------------------------------------ passport */

const MONEY = new Set<DefKey>(["wage", "grp", "invest"]);
const REGION_FIGS: DefKey[] = ["natural", "migration", "pupils", "preschool", "doctors", "beds", "farSchool", "housingStock", "wage", "unemp", "water"];
const DISTRICT_FIGS: DefKey[] = ["natural", "migration", "birth", "kids", "farSchool", "housingStock", "wage", "unemp", "water", "gas", "sewer"];

/** The side-panel summary of one area: its pressure index among its peers and key figures with their rank. */
export function Passport({ lang, id, level, data, peers, parentId, score, onMore }: {
  lang: Lang; id: string; level: "region" | "district"; data: Datasets; peers: string[]; parentId: string; score: Score | null; onMore?: () => void;
}) {
  const ids = useMemo(() => [...new Set([...peers, id, parentId])], [peers, id, parentId]);
  const profiles = useProfiles(data, ids);
  const me = profiles.get(id);
  if (!data.ind || !me) return null;
  const parent = profiles.get(parentId) ?? null;
  // school distances only where the region's map is close to complete
  const regionOfMe = level === "region" ? id : parentId;
  const mapOk = (schoolMapShare(data, regionOfMe) ?? 0) >= MAP_COMPLETE;
  const inCity = level === "district" && parentId === CAPITAL;
  const figs = (level === "region" ? REGION_FIGS : DISTRICT_FIGS).flatMap(k => {
    if (k === "farSchool" && !mapOk) return [];
    const def: Def = DEFS[k];
    const v = def.get(me);
    if (!v) return [];
    // school distances: ranked only among regions whose school map is near complete, and no country figure
    const access = k === "farSchool" && level === "region";
    const peerIds = access ? peers.filter(p => (schoolMapShare(data, p) ?? 0) >= MAP_COMPLETE) : peers;
    const vals = peerIds.map(p => profiles.get(p)).map(p => (p ? def.get(p)?.value : undefined)).filter((x): x is number => x != null && isFinite(x));
    const rank = vals.length >= 3 ? 1 + vals.filter(x => x > v.value).length : null;
    const r = parent && !access ? def.get(parent) : null;
    // the parent's figure only for the same year
    const ref = r && (!r.year || !v.year || r.year === v.year) ? r : null;
    return [{ k, def, v, rank, n: vals.length, ref }];
  });
  const scored = score?.index != null;
  // only the parts where the area is in the upper half of its peers
  const top = scored ? score!.parts.filter(p => p.weight > 0 && p.score != null && p.score >= 0.5).sort((a, b) => b.score! * b.weight - a.score! * a.weight).slice(0, 3) : [];
  const n = peers.length;
  const refWord = ta(lang, level === "region" ? "passRefCountry" : inCity ? "passRefCity" : "passRefRegion");
  return (
    <section className="block">
      <h3>{level === "region" ? ta(lang, "passTitle") : ta(lang, "distFig")}</h3>
      {level === "district" && <p className="muted small">{ta(lang, inCity ? "distFigSubC" : "distFigSub", { n })}</p>}
      {scored && (
        <div className="pp-idx">
          <div className="pp-num"><b>{fmt(lang, score!.index!)}</b><small>/100</small></div>
          <div className="pp-lab">
            <span>{level === "region" ? ta(lang, "passIndex") : ta(lang, "idxDistrict")}</span>
            <small>{ta(lang, level === "region" ? "passIndexSub" : inCity ? "idxDistrictSubC" : "idxDistrictSub", { r: score!.rank, n })} · {ta(lang, "passUsed", { k: score!.used })}</small>
          </div>
          <div className="pp-meter" role="img" aria-label={ta(lang, "idxScore", { v: fmt(lang, score!.index!) })}><i style={{ width: `${score!.index}%` }} /></div>
          {top.length > 0 && (
            <div className="pp-top">
              <span>{ta(lang, "passTop")}</span>
              <ul>{top.map(p => <li key={p.key}><span>{ta(lang, `comp_${p.key}` as AKey)}</span><b>{partText(lang, p.key, p.value!)}</b></li>)}</ul>
            </div>
          )}
        </div>
      )}
      {figs.some(f => f.rank) && <p className="muted small">{ta(lang, "passRankNote")}</p>}
      <dl className="pp-figs">
        {figs.map(({ k, def, v, rank, n: m, ref }) => (
          <div key={k}>
            <dt>{nb(ta(lang, def.title))}</dt>
            <dd>{def.show(lang, v.value)}{MONEY.has(k) ? ` ${ta(lang, "sum")}` : ""}</dd>
            <span className="pp-cmp">
              {[rank ? ta(lang, "passRank", { r: rank, n: m }) : "", ref ? `${refWord} ${def.show(lang, ref.value)}` : "", v.year].filter(Boolean).join(" · ")}
            </span>
          </div>
        ))}
      </dl>
      {level === "district" && scored && <p className="muted small">{ta(lang, "distDocNote")}</p>}
      {onMore && <button className="btn btn-ghost btn-sm" onClick={onMore}>{ta(lang, "passMore")}</button>}
    </section>
  );
}

/* ---------------------------------------------------------- new housing */

export type SimProps = {
  plot: [number, number] | null;
  nearby: Record<PoiKind, number> | null;
  picking: boolean;
  onPick: () => void;
  onClear: () => void;
};

const STOVES: readonly Stove[] = ["gas", "electric"];
const LOCALE: Record<Lang, string> = { ru: "ru-RU", uz: "uz-Latn-UZ", en: "en-GB" };
/** "2026-10" → "октябрь 2026 г." */
const monthYear = (lang: Lang, s?: string) => {
  const m = s?.match(/^(\d{4})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 15).toLocaleDateString(LOCALE[lang], { month: "long", year: "numeric" }) : s ?? "";
};
type Verdict = "ok" | "cond" | "no";
// status colours stay apart from the facility (series) colours; each comes with an icon and a label
const VERDICT: Record<Verdict, { title: AKey; color: string; icon: string }> = {
  ok: { title: "simOk", color: "#0AAC23", icon: "M5 10.5l3.2 3.2L15 7" },
  cond: { title: "simCond", color: "#FBB315", icon: "M10 5.5v5.5M10 14.2v.3" },
  no: { title: "simNo", color: "#DC3C3D", icon: "M6.5 6.5l7 7M13.5 6.5l-7 7" },
};

type Shares = NonNullable<ReturnType<typeof ageShares>>;

/** Context ages: one light grey, so the two ages that need places stand out. */
const AGE_CONTEXT = "#B4C0BD";

/**
 * New residents by age: a thin segmented bar above the list that names each part and gives its
 * figures (the list is the bar's table). Emphasis: school and preschool ages wear the facility
 * colours (validated pair), the other ages share one context grey; the order is the age order.
 */
function AgeMix({ lang, residents, shares }: { lang: Lang; residents: number; shares: Shares }) {
  const full = shares.s0_2 != null && shares.s65 != null;
  const rows: Array<{ k: AKey; share: number; color: string; key?: boolean }> = full
    ? [
      { k: "simA0", share: shares.s0_2!, color: AGE_CONTEXT },
      { k: "simA3", share: shares.s3_5, color: KIND_COLOR.kindergarten, key: true },
      { k: "simA6", share: shares.s6_17, color: KIND_COLOR.school, key: true },
      { k: "simA18", share: Math.max(0, 1 - shares.s0_2! - shares.s3_5 - shares.s6_17 - shares.s65!), color: AGE_CONTEXT },
      { k: "simA65", share: shares.s65!, color: AGE_CONTEXT },
    ]
    : [
      { k: "simA3", share: shares.s3_5, color: KIND_COLOR.kindergarten, key: true },
      { k: "simA6", share: shares.s6_17, color: KIND_COLOR.school, key: true },
      { k: "simAOther", share: Math.max(0, 1 - shares.s3_5 - shares.s6_17), color: AGE_CONTEXT },
    ];
  const n = (sh: number) => (residents * sh >= 100 ? Math.round((residents * sh) / 10) * 10 : Math.round(residents * sh));
  return (
    <div className="agemix">
      <div className="agebar" aria-hidden="true">
        {rows.filter(r => r.share > 0).map(r => <i key={r.k} style={{ flexGrow: r.share, background: r.color }} title={`${ta(lang, r.k)}: ${fmt(lang, n(r.share))} (${pct(lang, r.share)})`} />)}
      </div>
      <ul className="agelist">
        {rows.map(r => (
          <li key={r.k} className={r.key ? "is-key" : undefined}>
            <i className="sw" style={{ background: r.color }} aria-hidden="true" />
            <span>{nb(ta(lang, r.k))}</span>
            <b>{fmt(lang, n(r.share))}</b>
            <small>{pct(lang, r.share)}</small>
          </li>
        ))}
      </ul>
      <p className="muted small">{ta(lang, "simAgeNote", { y: shares.year })}</p>
    </div>
  );
}

/** Places needed for one kind of facility, with icons that fill as much as an average facility would. */
function NeedTile({ lang, color, title, value, unit, sub, eq, note }: {
  lang: Lang; color: string; title: string; value: string; unit: string; sub: string; eq: number | null; note: string | null;
}) {
  const icons = eq == null ? 0 : Math.min(8, Math.max(1, Math.ceil(eq - 1e-9)));
  return (
    <div className="need" style={{ ["--c" as string]: color }}>
      <span className="need-t"><i aria-hidden="true" />{title}</span>
      <span className="need-v">{value}<small>{unit}</small></span>
      <span className="need-s">{sub}</span>
      {eq != null && (
        <div className="pictos" role="img" aria-label={`≈ ${fmt(lang, eq, 1)} × ${note ?? ""}`}>
          {Array.from({ length: icons }, (_, i) => <span key={i} className="picto" style={{ ["--f" as string]: Math.max(0, Math.min(1, eq - i)) }} />)}
          {eq > 8 && <b>+</b>}
          <em>≈ {fmt(lang, eq, eq < 1 ? 2 : eq < 10 ? 1 : 0)}</em>
        </div>
      )}
      {note && <p className="need-u">{note}</p>}
    </div>
  );
}

/**
 * "Will the district cope with a new housing complex?"
 *  residents = flats × occupied share × household size (SIAT, region);
 *  children  = residents × the district's own age shares (6–17, 3–5);
 *  preschool places = children 3–5 × the region's preschool coverage today;
 *  an average school / preschool = pupils ÷ schools and children ÷ preschools in the region (SIAT);
 *  a facility is needed when the new children fill at least half of an average one;
 *  0 facilities → green, 1 → yellow, 2+ → red;
 *  grid load = flats × the specific design load per flat (POWER_NORM, by stove type).
 * The occupied share is the reader's assumption and starts at 85%.
 */
export function NewHousing({ lang, data, id, regionId, name, sim, facData = null }: {
  lang: Lang; data: Datasets; id: string; regionId: string; name: string; sim?: SimProps; facData?: FacilityData | null;
}) {
  const [flats, setFlats] = useState(500);
  const [occ, setOcc] = useState(85);
  const [stove, setStove] = useState<Stove>("gas");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const shares = useMemo(() => ageShares(data, id), [data, id]);
  const v = data.ind?.values;
  const hh = latest(v?.householdSize?.[regionId]);
  const me = useMemo(() => profile(data, id), [data, id]);
  const reg = useMemo(() => profile(data, regionId), [data, regionId]);
  if (!shares || !hh) return null;
  // region averages from SIAT, the same level as the preschool average below and the sources listed
  const pps = reg.pupilsPerSchool ?? me.pupilsPerSchool;
  const cov = reg.preschoolCoverage ?? me.preschoolCoverage;
  const kgKids = latest(v?.preschoolKids?.[regionId]);
  const kgN = latest(v?.preschools?.[regionId]);
  const kgAvg = kgKids && kgN && kgN.value > 0 ? kgKids.value / kgN.value : null;

  const perFlat = (occ / 100) * hh.value;
  const residents = Math.max(0, flats) * perFlat;
  const kids = residents * shares.s6_17;
  const pre = residents * shares.s3_5;
  const preNeed = cov ? pre * Math.min(1, cov.value) : null;
  const schoolEq = pps && pps.value > 0 ? kids / pps.value : null;
  const kgEq = preNeed != null && kgAvg ? preNeed / kgAvg : null;
  const nSchools = schoolEq != null ? Math.round(schoolEq) : 0;
  const nKg = kgEq != null ? Math.round(kgEq) : 0;
  const objects = nSchools + nKg;
  const verdict: Verdict | null = flats <= 0 || (schoolEq == null && kgEq == null) ? null : objects === 0 ? "ok" : objects === 1 ? "cond" : "no";
  // the most flats that still need no new facility (each share stays under half of an average one)
  const caps = [
    pps && pps.value > 0 && shares.s6_17 > 0 ? (0.5 * pps.value) / (perFlat * shares.s6_17) : null,
    kgAvg && cov && cov.value > 0 && shares.s3_5 > 0 ? (0.5 * kgAvg) / (perFlat * shares.s3_5 * Math.min(1, cov.value)) : null,
  ].filter((x): x is number => x != null && isFinite(x));
  const maxFlats = caps.length ? Math.floor((Math.min(...caps) - 1e-6) / 10) * 10 : null;
  const kw = kwPerFlat(flats, stove);
  const mw = kw != null ? (flats * kw) / 1000 : null;
  const round = (x: number) => (x >= 100 ? Math.round(x / 10) * 10 : Math.round(x));
  // places are rounded to tens: the estimate is not more precise than that
  const places = (x: number) => (x <= 0 ? 0 : Math.max(10, Math.round(x / 10) * 10));
  const near = sim?.plot && sim.nearby ? sim.nearby : null;
  const grow = near && near.school > 0 && pps ? kids / (near.school * pps.value) : null;
  const city = regionId === CAPITAL ? facData?.city : null;

  const pdf = async () => {
    if (!ref.current || busy) return;
    setBusy(true);
    // a static copy at document width, off screen, so the panel does not move while the PDF is made
    const wrap = document.createElement("div");
    wrap.style.cssText = "position:fixed;left:-10000px;top:0;width:720px;background:#fff";
    wrap.setAttribute("aria-hidden", "true");
    const copy = ref.current.cloneNode(true) as HTMLElement;
    copy.classList.add("pdf-on");
    copy.removeAttribute("id");
    copy.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
    copy.querySelectorAll("details").forEach(e => { e.open = true; });
    // a conclusion document leads with the conclusion
    const verdictEl = copy.querySelector(".verdict"), firstHeading = copy.querySelector(":scope > h3");
    if (verdictEl && firstHeading) copy.insertBefore(verdictEl, firstHeading);
    wrap.appendChild(copy);
    document.body.appendChild(wrap);
    try {
      const { downloadPdf } = await import("./exportFiles");
      const now = new Date();
      const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      await downloadPdf(copy, `Shahar-Pulse-${name.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "-")}-${d}.pdf`, `${d}  ·  siat.stat.uz, OpenStreetMap, ${POWER_NORM.doc.en}`);
    } finally {
      wrap.remove();
      setBusy(false);
    }
  };

  return (
    <section className="block sim" id="sim" ref={ref}>
      <div className="pdf-only">
        <h2>{ta(lang, "simPdfTitle")}</h2>
        <p className="muted">{ta(lang, "simPdfDate", { name, d: new Date().toLocaleDateString(LOCALE[lang]) })}</p>
      </div>
      <h3>{ta(lang, "simTitle")}</h3>
      <p className="muted small">{ta(lang, "simLead")}</p>
      <div className="sim-in">
        <label>
          <span>{ta(lang, "simFlats")}</span>
          <input id="sim-flats" type="number" inputMode="numeric" min={0} max={20000} step={50} value={flats}
            onChange={e => setFlats(Math.min(20000, Math.max(0, Number(e.target.value) || 0)))} />
        </label>
        <label>
          <span>{ta(lang, "simOcc")}: <b>{occ}%</b></span>
          <input type="range" min={50} max={100} step={5} value={occ} aria-valuetext={`${occ}%`} onChange={e => setOcc(Number(e.target.value))} />
        </label>
      </div>
      <div className="sim-stove">
        <span>{ta(lang, "simStove")}</span>
        <div className="seg-sm" role="radiogroup" aria-label={ta(lang, "simStove")} onKeyDown={radioKeys(STOVES, stove, setStove)}>
          {STOVES.map(k => <button key={k} role="radio" aria-checked={stove === k} tabIndex={stove === k ? 0 : -1} onClick={() => setStove(k)}>{ta(lang, k === "gas" ? "simGas" : "simElectric")}</button>)}
        </div>
      </div>

      {sim && (
        <div className={sim.plot || sim.picking ? "sim-plot" : "sim-plot no-pdf"}>
          <div className="sim-plot-row">
            <b>{ta(lang, "simPlot")}</b>
            <div className="sim-plot-btns no-pdf">
              {sim.plot && !sim.picking && <button className="btn btn-ghost btn-sm" onClick={sim.onClear}>{ta(lang, "simClear")}</button>}
              <button className="btn btn-ghost btn-sm" aria-pressed={sim.picking} onClick={sim.onPick}>
                {ta(lang, sim.picking ? "simPickCancel" : sim.plot ? "simMove" : "simPick")}
              </button>
            </div>
          </div>
          {sim.picking ? <p className="small no-pdf" role="status">{ta(lang, "simPickHint")}</p>
            : near ? (
              <>
                <p className="small">{ta(lang, "simNear", { r: fmt(lang, PLOT_KM, 1), s: near.school, k: near.kindergarten, c: near.clinic + near.hospital })}</p>
                {grow != null ? <p className="small">{ta(lang, "simNearGrow", { g: pct(lang, grow) })}</p>
                  : near.school === 0 && kids > 0 ? <p className="small">{ta(lang, "simNearNone", { r: fmt(lang, PLOT_KM, 1) })}</p> : null}
              </>
            ) : <p className="muted small">{ta(lang, "simNoPlot", { r: fmt(lang, PLOT_KM, 1) })}</p>}
        </div>
      )}

      <div className="sim-total" aria-live="polite">
        <span>{ta(lang, "simResidents")}</span>
        <b>{fmt(lang, round(residents))}</b>
        <small>{ta(lang, "simHow", { f: fmt(lang, Math.max(0, flats)), o: occ, h: fmt(lang, hh.value, 1), y: hh.year })}</small>
      </div>
      <AgeMix lang={lang} residents={residents} shares={shares} />

      {/* one block, so the heading never parts from its tiles in the PDF */}
      <div className="sim-need">
      <h4 className="sim-h">{ta(lang, "simNeed")}</h4>
      <div className="sim-tiles" aria-live="polite">
        <NeedTile color={KIND_COLOR.school} title={ta(lang, "simNeedSchool")} value={fmt(lang, places(kids))} unit={ta(lang, "simPlaces")}
          sub={ta(lang, "simNeedSchoolSub")} eq={schoolEq} note={pps ? ta(lang, "simUnitSchool", { n: fmt(lang, pps.value) }) : null} lang={lang} />
        <NeedTile color={KIND_COLOR.kindergarten} title={ta(lang, "simNeedKg")} value={preNeed != null ? fmt(lang, places(preNeed)) : "—"} unit={ta(lang, "simPlaces")}
          sub={cov ? ta(lang, "simNeedKgSub", { c: pct(lang, Math.min(1, cov.value)) }) : ""} eq={kgEq} note={kgAvg ? ta(lang, "simUnitKg", { n: fmt(lang, Math.round(kgAvg)) }) : null} lang={lang} />
      </div>
      </div>

      {mw != null && kw != null && (
        <dl className="sim-out">
          <div>
            <dt>{ta(lang, "simPower")}</dt><dd>{ta(lang, "simPowerVal", { v: fmt(lang, mw, mw < 10 ? 2 : 1) })}</dd>
            <span className="pp-cmp">
              {ta(lang, "simPowerSub", { kw: fmt(lang, kw, 2) })} <a href={POWER_NORM.url} target="_blank" rel="noopener noreferrer">{POWER_NORM.doc[lang]}</a>.
              {" "}{ta(lang, flats > POWER_NORM.last ? "simPowerNoteBig" : "simPowerNote")}
            </span>
          </div>
        </dl>
      )}

      {verdict && (
        <div className={`verdict v-${verdict}`} style={{ ["--v" as string]: VERDICT[verdict].color }} role="status">
          <svg className="v-dot" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" /><path d={VERDICT[verdict].icon} /></svg>
          <div>
            <span className="v-k">{ta(lang, "simVerdict")}</span>
            <b>{ta(lang, VERDICT[verdict].title)}</b>
            <p>{verdict === "ok" ? ta(lang, "simOkSub")
              : verdict === "cond" ? ta(lang, nSchools ? "simCondSchool" : "simCondKg", { n: fmt(lang, places(nSchools ? kids : preNeed ?? pre)) })
              : ta(lang, "simNoSub", { s: nSchools, k: nKg })}</p>
            {maxFlats != null && maxFlats > 0 && <p className="v-max">{ta(lang, "simMax", { n: fmt(lang, maxFlats) })}</p>}
          </div>
        </div>
      )}
      {city?.schoolPlaceShortage && city.kindergartenPlaceShortage && (
        <p className="small">{ta(lang, "simCity", { d: monthYear(lang, city.schoolPlaceShortage.asOf), s: fmt(lang, city.schoolPlaceShortage.value), k: fmt(lang, city.kindergartenPlaceShortage.value) })}</p>
      )}
      <details className="tbl sim-more">
        <summary>{ta(lang, "simHowTitle")}</summary>
        <p className="muted small">{ta(lang, "simRule")}</p>
        <p className="muted small">{ta(lang, "simNote")}</p>
        <SiatLinks data={data} keys={["householdSize", "age0_2", "age3_5", "age6_7", "age8_15", "age16_17", "age65p", "pop", "pupils", "schools", "preschools", "preschoolKids", "preschoolCoverage"]} lang={lang} />
      </details>
      <div className="no-pdf">
        <button className="dl-btn" onClick={pdf} disabled={busy} aria-busy={busy}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
          {ta(lang, busy ? "simPdfBusy" : "simPdf")}
        </button>
      </div>
    </section>
  );
}
