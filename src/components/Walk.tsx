"use client";

import { fmt, pct } from "@/lib/format";
import { tw, type WKey } from "@/lib/i18nWalk";
import type { Lang } from "@/lib/types";
import { KIND_COLOR } from "@/lib/mapStyle";
import { ACCESS_KINDS, WALK_RAMP, WALK_SPEED, type Access, type TkMeta, type WalkMode } from "@/lib/tk/data";
import type { Route } from "@/lib/tk/walk";

export const WALK_MODES: WalkMode[] = ["school", "kindergarten", "clinic", "park", "m15"];
const KCOLOR: Record<WalkMode, string> = { school: KIND_COLOR.school, kindergarten: KIND_COLOR.kindergarten, clinic: KIND_COLOR.clinic, park: "#79A455", m15: "var(--ink-2)" };

export type WalkFigures = {
  far: Record<Access, number>; in15: Record<Access, number>; all: number; med: Record<Access, number>;
  people: Record<Access, number | null>; peopleAll: number | null;
};
/** figures of the city (geo = null) or one district: shares from the pipeline, people from the SIAT population */
export function walkFigures(meta: TkMeta, geo: string | null, pops: Record<string, number | undefined>): WalkFigures | null {
  const ids = geo ? [geo] : Object.keys(meta.districts);
  const w = (id: string) => pops[id] ?? meta.districts[id]?.pop_model ?? 0;
  const W = ids.reduce((s, id) => s + (meta.districts[id] ? w(id) : 0), 0);
  if (!W) return null;
  const avg = (f: (id: string) => number) => ids.reduce((s, id) => s + (meta.districts[id] ? f(id) * w(id) : 0), 0) / W;
  const havePop = ids.every(id => pops[id] != null);
  const out = { far: {}, in15: {}, med: {}, people: {} } as WalkFigures;
  for (const k of ACCESS_KINDS) {
    out.in15[k] = avg(id => meta.districts[id][k][2]);
    out.far[k] = 1 - out.in15[k];
    out.med[k] = geo ? meta.districts[geo][`${k}_median_min`] : meta.city[`${k}_median_min`];
    out.people[k] = havePop ? out.far[k] * W : null;
  }
  out.all = avg(id => meta.districts[id].m15[4]);
  out.peopleAll = havePop ? (1 - out.all) * W : null;
  return out;
}
const round100 = (n: number) => (n >= 10000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100);

/** the panel card: the share beyond 15 minutes, people, median walk, the four kinds side by side */
export function WalkCard({ lang, fig, city, mode, on, onToggle, onMode }: {
  lang: Lang; fig: WalkFigures; city: WalkFigures | null; mode: WalkMode; on: boolean; onToggle: () => void; onMode: (m: WalkMode) => void;
}) {
  const k: Access = mode === "m15" ? "school" : mode;
  const all = mode === "m15";
  const far = all ? 1 - fig.all : fig.far[k];
  const people = all ? fig.peopleAll : fig.people[k];
  return (
    <section className="block wk-card" aria-labelledby="wk-h">
      <h3 id="wk-h">{tw(lang, "wkTitle")}</h3>
      <div className="wk-big">
        <b>{pct(lang, far, 1)}</b>
        <span>{all ? tw(lang, "wkFarAll") : tw(lang, "wkFar", { to: tw(lang, `wkTo_${k}` as WKey) })}</span>
      </div>
      <div className="wk-kpis">
        {people != null && <div className="wk-kpi is-warm"><b>≈ {fmt(lang, round100(people))}</b><span>{tw(lang, "wkPeople")}</span></div>}
        {!all && <div className="wk-kpi"><b>{tw(lang, "wkMin", { m: fmt(lang, fig.med[k], 1) })}</b><span>{tw(lang, "wkMedian")}</span></div>}
      </div>
      <div className="wk-rows-h"><span>{tw(lang, "wkIn15")}</span><span>{tw(lang, "wkShareOf")}{city ? ` · ${tw(lang, "wkCityTick")}` : ""}</span></div>
      <ul className="wk-rows">
        {WALK_MODES.map(m => {
          const v = m === "m15" ? fig.all : fig.in15[m], c = city ? (m === "m15" ? city.all : city.in15[m]) : null;
          return (
            <li key={m}>
              <button className="wk-row" aria-pressed={mode === m} onClick={() => onMode(m)}>
                <span className="wk-row-l"><i style={{ background: KCOLOR[m] }} aria-hidden="true" />{tw(lang, `wkK_${m}` as WKey)}</span>
                <span className="wk-bar" aria-hidden="true"><i style={{ width: `${v * 100}%` }} />{c != null && <s style={{ left: `${c * 100}%` }} />}</span>
                <b>{pct(lang, v, 1)}</b>
              </button>
            </li>
          );
        })}
      </ul>
      <button className={on ? "btn btn-ghost btn-sm" : "btn btn-primary btn-sm"} onClick={onToggle} aria-pressed={on}>{on ? tw(lang, "wkHide") : tw(lang, "wkShow")}</button>
      <p className="muted small wk-src">{tw(lang, "wkSrc")}</p>
    </section>
  );
}

const TICKS = ["<5", "5–10", "10–15", "15–20", "20+"];
/** the legend on the map: which facility the minutes are counted to, the colour steps, the 3D layers button */
export function WalkLegend({ lang, mode, onMode, zoomedIn, x3d, onX3d, catchment = false }: {
  lang: Lang; mode: WalkMode; onMode: (m: WalkMode) => void; zoomedIn: boolean;
  x3d: "off" | "busy" | "on"; onX3d: () => void;
  /** a facility is selected and the streets within 15 minutes of it are drawn */
  catchment?: boolean;
}) {
  const all = mode === "m15";
  return (
    <div className="wk-legend" role="group" aria-label={tw(lang, "wkTitle")}>
      {x3d === "off" && (
        <div className="wk-seg" role="radiogroup" aria-label={tw(lang, "wkKindAria")}>
          {WALK_MODES.map(m => (
            <button key={m} role="radio" aria-checked={mode === m} onClick={() => onMode(m)}>{tw(lang, `wkK_${m}` as WKey)}</button>
          ))}
        </div>
      )}
      <div className="wk-scale">
        <span className="wk-scale-t">{all ? tw(lang, "wkLegendAll") : `${tw(lang, "wkLegend")} · ${tw(lang, "wkMin", { m: "" }).trim()}`}</span>
        <div className="wk-ramp" aria-hidden="true">{WALK_RAMP.map(c => <i key={c} style={{ background: c }} />)}</div>
        <div className="wk-ticks">{(all ? ["4", "3", "2", "1", "0"] : TICKS).map(t => <span key={t}>{t}</span>)}</div>
      </div>
      <div className="wk-foot">
        <span className="wk-hint">
          {catchment && x3d === "off" && <i className="wk-catch-key" aria-hidden="true"><s /><s /><s /></i>}
          {x3d === "on" ? tw(lang, "wkX3dHint") : catchment ? tw(lang, "wkCatch") : zoomedIn ? tw(lang, "wkHint") : tw(lang, "wkHintFar")}
        </span>
        {zoomedIn && (
          <button className={x3d === "on" ? "btn btn-ghost btn-sm wk-x3d" : "btn btn-primary btn-sm wk-x3d"} onClick={onX3d} disabled={x3d === "busy"} aria-pressed={x3d === "on"} aria-busy={x3d === "busy"}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5" /></svg>
            {x3d === "busy" ? tw(lang, "wkX3dBusy") : x3d === "on" ? tw(lang, "wkX3dOff") : tw(lang, "wkX3d")}
          </button>
        )}
      </div>
    </div>
  );
}

export type WalkBuilding = { id: string | number | null; at: [number, number]; h: number | null; routes?: Partial<Record<"school" | "kindergarten" | "clinic", Route>> | null };
const RK = ["school", "kindergarten", "clinic"] as const;
/** a clicked building: the nearest school, kindergarten and clinic along the streets */
export function WalkBuildingCard({ lang, b, onClose }: { lang: Lang; b: WalkBuilding; onClose: () => void }) {
  return (
    <div className="wk-bcard" role="dialog" aria-label={b.h ? tw(lang, "wkBld", { h: fmt(lang, b.h) }) : tw(lang, "wkBldNoH")}>
      <div className="wk-bcard-h">
        <b>{b.h ? tw(lang, "wkBld", { h: fmt(lang, b.h) }) : tw(lang, "wkBldNoH")}</b>
        <button className="wk-x" onClick={onClose} aria-label={tw(lang, "wkClose")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <span className="wk-bcard-s">{tw(lang, "wkWalkTo")}</span>
      {b.routes === undefined ? <p className="muted small" role="status">{tw(lang, "wkLoading")}</p>
        : b.routes === null ? <p className="muted small">{tw(lang, "wkNoStreet")}</p>
        : (
          <ul>
            {RK.map(k => {
              const r = b.routes?.[k];
              const min = r ? Math.max(1, Math.round(r.d / WALK_SPEED)) : null;
              return (
                <li key={k}>
                  <i style={{ background: KIND_COLOR[k] }} aria-hidden="true" />
                  <span className="wk-bk">{tw(lang, `wkK_${k}` as WKey)}{r && <small>{r.site.n}</small>}</span>
                  <b className={min != null && min > 15 ? "is-far" : ""}>{min != null ? tw(lang, "wkMin", { m: fmt(lang, min) }) : tw(lang, "wkNone")}</b>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
