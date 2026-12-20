"use client";

// "Census 2026" tab of the Tashkent sheet: the city or one district by the 2026 census, the walking model,
// SIAT series, OpenStreetMap networks and the AlphaEarth change detector, with a 3D model of the districts
// and a user's own file. Every figure comes from public/data/tk/census.json (lib/tk/census.ts).
import { loadTk } from "@/lib/tk/data";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Lang } from "@/lib/types";
import { compact, fmt, pct } from "@/lib/format";
import { tc, type CKey } from "@/lib/i18nCensus";
import { classOf, domainOf, GROUPS, IND, IND_KEYS, indLabel, LAPIS, lastIdx, lastOf, loadCensus, nameOf, popAt, shortOf, WARM,
  type Census, type CensusArea, type IndKey } from "@/lib/tk/census";
import { DistrictModel, LAYER_COLOR, LAYERS, type Layer } from "@/lib/tk/districtModel";
import { anchorOf, readGeoFile, UploadFailed, type Upload } from "@/lib/upload";
import { RankBars, type BarRow } from "./charts";
import "./census.css";

type T = (k: CKey, v?: Record<string, string | number>) => string;
const S1 = "#1E3A6B", S2 = "#C9713A";   // two series on one chart: lapis, then the warm accent
const NO_DATA = "#D5DCDA";

/* ---------------------------------------------------------------- a shared tooltip */

type TipFn = (text: string | null, x?: number, y?: number) => void;
const TipCtx = createContext<TipFn>(() => {});
function useTipBox() {
  const ref = useRef<HTMLDivElement>(null);
  const show = useCallback<TipFn>((text, x = 0, y = 0) => {
    const el = ref.current;
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.textContent = text;
    el.hidden = false;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(6, Math.min(x + 14, innerWidth - w - 6))}px`;
    el.style.top = `${y + h + 22 > innerHeight ? y - h - 12 : y + 16}px`;
  }, []);
  return { ref, show };
}

function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    let t = 0;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(() => setW(el.clientWidth), 80); });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  return [ref, w] as const;
}

/* ---------------------------------------------------------------- small charts */

function ticks(lo: number, hi: number, n = 4) {
  const span = hi - lo || Math.abs(hi) || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), q = raw / mag;
  const step = (q >= 5 ? 10 : q >= 2 ? 5 : q >= 1 ? 2 : 1) * mag, out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(+v.toFixed(8));
  return out;
}

type Line = { name: string; vals: (number | null)[]; color: string; dash?: boolean };
/** Lines over years with an optional forecast part (after `split`) and its range. */
function LineChart({ years, series, band, split, mark, h = 230, left = 54, fmtV, tick, cap, label, lang }: {
  years: number[]; series: Line[]; band?: { lo: (number | null)[]; hi: (number | null)[]; color: string }; split?: number; mark?: number | null;
  h?: number; left?: number; fmtV: (v: number) => string; tick: (v: number) => string; cap?: number; label: string; lang: Lang;
}) {
  const tip = useContext(TipCtx);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = years.length, L = left, R = 14, T = 12, B = 24;
  let lo = Infinity, hi = -Infinity;
  const scan = (a?: (number | null)[]) => { for (const v of a ?? []) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
  series.forEach(s => scan(s.vals)); scan(band?.lo); scan(band?.hi);
  const ok = isFinite(lo) && w > 0;
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
  lo -= pad; hi += pad;
  if (cap != null) hi = Math.min(hi, cap);
  const tk = ok ? ticks(lo, hi, 4).filter(v => cap == null || v <= cap) : [];
  if (tk.length) { lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]); }
  const X = (i: number) => L + (n < 2 ? 0 : i / (n - 1)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const path = (vals: (number | null)[]) => {
    let d = "", pen = false;
    vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const every = n > 12 ? 5 : n > 6 ? 2 : 1;
  const fcName = tc(lang, "fc");
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - L) / (w - L - R)) * (n - 1))));
    setHover(i);
    const rows = [String(years[i]) + (split != null && i > split ? ` · ${fcName}` : "")];
    for (const s of series) { const v = s.vals[i]; if (v != null && !(s.dash && split != null && i <= split)) rows.push(`${s.name}: ${fmtV(v)}`); }
    if (band && split != null && i > split && band.lo[i] != null) rows.push(tc(lang, "pop.range", { a: fmtV(band.lo[i]!), b: fmtV(band.hi[i]!) }));
    tip(rows.length > 1 ? rows.join("\n") : null, e.clientX, e.clientY);
  };
  let poly = "";
  if (ok && band) {
    const up: string[] = [], dn: string[] = [];
    band.hi.forEach((v, i) => { const l = band.lo[i]; if (v != null && l != null) { up.push(`${X(i).toFixed(1)},${Y(v).toFixed(1)}`); dn.unshift(`${X(i).toFixed(1)},${Y(l).toFixed(1)}`); } });
    if (up.length > 1) poly = [...up, ...dn].join(" ");
  }
  const mi = mark == null ? -1 : mark - years[0];
  return (
    <div ref={ref} className="cz-chart">
      {!ok ? (w > 0 && <div className="cz-empty">{tc(lang, "nodata")}</div>) : (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => { setHover(null); tip(null); }}>
          {tk.map(v => (
            <g key={v}>
              <line className="cz-grid" x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} />
              <text className="cz-ax" x={L - 8} y={Y(v) + 4} textAnchor="end">{tick(v)}</text>
            </g>
          ))}
          {years.map((y, i) => (y % every === 0 ? <text key={y} className="cz-ax" x={X(i)} y={h - 5} textAnchor="middle">{y}</text> : null))}
          {poly && <polygon points={poly} fill={band!.color} opacity={0.16} />}
          {split != null && (
            <>
              <line className="cz-split" x1={X(split)} x2={X(split)} y1={T} y2={h - B} />
              <text className="cz-ax" x={X(split) + 6} y={T + 9}>{fcName}</text>
            </>
          )}
          {series.map(s => <path key={s.name} d={path(s.vals)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? "5 4" : undefined} />)}
          {mi >= 0 && mi < n && <line className="cz-mark" x1={X(mi)} x2={X(mi)} y1={T} y2={h - B} />}
          {hover != null && (
            <>
              <line className="cz-cross" x1={X(hover)} x2={X(hover)} y1={T} y2={h - B} />
              {series.map(s => (s.vals[hover] != null ? <circle key={s.name} cx={X(hover)} cy={Y(s.vals[hover]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={1.5} /> : null))}
            </>
          )}
          <rect x={L} y={T} width={Math.max(0, w - L - R)} height={h - T - B} fill="transparent" />
        </svg>
      )}
    </div>
  );
}

/** Columns per year; the title of each column is its value. */
function ColChart({ years, vals, color, h = 110, fmtV, tick, name, lang }: {
  years: number[]; vals: (number | null)[]; color: string; h?: number; fmtV: (v: number) => string; tick: (v: number) => string; name: string; lang: Lang;
}) {
  const tip = useContext(TipCtx);
  const [ref, w] = useWidth<HTMLDivElement>();
  const ok = vals.filter((v): v is number => v != null);
  if (!ok.length) return <div ref={ref} className="cz-empty">{tc(lang, "nodata")}</div>;
  const L = 46, R = 6, T = 8, B = 20, n = years.length;
  let lo = Math.min(0, ...ok), hi = Math.max(0, ...ok);
  if (hi === lo) hi = lo + 1;
  const tk = ticks(lo, hi, 3);
  lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]);
  const bw = (w - L - R) / n, bar = Math.max(2, Math.min(34, bw * 0.7)), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const every = n > 12 ? 5 : n > 8 ? 2 : 1;
  return (
    <div ref={ref} className="cz-chart">
      {w > 0 && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={name} onPointerLeave={() => tip(null)}>
          {tk.map(v => (
            <g key={v}>
              <line className={v === 0 ? "cz-zero" : "cz-grid"} x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} />
              <text className="cz-ax" x={L - 7} y={Y(v) + 4} textAnchor="end">{tick(v)}</text>
            </g>
          ))}
          {years.map((y, i) => {
            const x = L + i * bw + (bw - bar) / 2, v = vals[i];
            const lab = y % every === 0 || (i === n - 1 && n > 12) ? <text className="cz-ax" x={x + bar / 2} y={h - 5} textAnchor="middle">{y}</text> : null;
            if (v == null) return <g key={y}>{lab}</g>;
            const y0 = Y(0), y1 = Y(v);
            return (
              <g key={y}>
                {lab}
                <rect className="cz-col" x={x} y={Math.min(y0, y1)} width={bar} height={Math.max(1, Math.abs(y1 - y0))} rx={2} fill={color}
                  onPointerMove={e => tip(`${y}\n${name}: ${fmtV(v)}`, e.clientX, e.clientY)} />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

function Card({ id, title, place, sub, src, wide, children }: { id?: string; title: string; place?: string; sub?: string; src?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className={`card cz-card ${wide ? "wide" : ""}`}>
      <h3>{title}{place && <span className="cz-place"> · {place}</span>}</h3>
      {sub && <p className="card-sub">{sub}</p>}
      {children}
      {src && <p className="src">{src}</p>}
    </section>
  );
}

/* ---------------------------------------------------------------- the 3D model of the districts */

function ModelCard({ c, lang, t, ind, setInd, year, setYear, sel, onSel, up, autoplay }: {
  c: Census; lang: Lang; t: T; ind: IndKey; setInd: (k: IndKey) => void; year: number; setYear: (y: number) => void;
  sel: number; onSel: (i: number) => void; up: Array<[number, number]> | null; autoplay: number;
}) {
  const tip = useContext(TipCtx);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const model = useRef<DistrictModel | null>(null);
  const [on, setOn] = useState<Record<Layer, boolean>>({ school: false, kindergarten: false, clinic: false, power: false, parking: false, metro: false, up: true });
  const [playing, setPlaying] = useState(false);
  const [live, setLive] = useState<number | null>(null);   // the fractional year while playing
  const liveRef = useRef<number | null>(null);
  const Y = c.years, y0 = Y.pop[0], y1 = Y.fc[Y.fc.length - 1];
  const I = IND[ind], dom = useMemo(() => domainOf(c, ind), [c, ind]);
  const yr = live ?? year;
  const labels = useMemo(() => c.districts.map(d => shortOf(d, lang)), [c, lang]);

  const stateOf = useCallback((k: IndKey, d: { lo: number; hi: number }, y: number) => {
    const J = IND[k], vals = c.districts.map(a => J.get(c, a, y));
    return {
      h: vals.map(v => (v == null ? 0 : d.lo < 0 ? 0.15 + (0.85 * (v - d.lo)) / (d.hi - d.lo) : v / d.hi)),
      col: vals.map(v => (v == null ? NO_DATA : J.ramp[classOf(d, v)])),
      sel, on, labels,
    };
  }, [c, sel, on, labels]);
  const has = (k: Layer) => (k === "power" ? !!c.overlay.power?.length : k === "up" ? !!up?.length : !!c.overlay[k]?.length);

  // hover and pick go through refs, so the model is made once
  const hoverRef = useRef<(d: number, x: number, y: number) => void>(() => {});
  const pickRef = useRef(onSel);
  useEffect(() => {
    pickRef.current = onSel;
    hoverRef.current = (d, x, y) => {
      if (d < 0) { tip(null); return; }
      const v = I.get(c, c.districts[d], yr);
      tip(`${nameOf(c.districts[d], lang)}\n${t(indLabel(ind))}${I.timed ? ` · ${Math.round(yr)}` : ""}: ${v == null ? t("nodata") : I.fmt(lang, v)}`, x, y);
    };
  });
  useEffect(() => {
    if (!cvRef.current) return;
    const m = new DistrictModel(cvRef.current, c, stateOf(ind, dom, year), { hover: (d, x, y) => hoverRef.current(d, x, y), pick: d => pickRef.current(d) });
    model.current = m;
    return () => { m.destroy(); model.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the model is made once per data file; set() below keeps it current
  }, [c]);
  useEffect(() => { if (!playing) model.current?.set(stateOf(ind, dom, year)); }, [stateOf, ind, dom, year, playing]);
  useEffect(() => { model.current?.setUpload(up); }, [up]);

  // while the years play only the model and its year move; the panels below follow once it stops
  const stop = useCallback(() => {
    const y = liveRef.current;
    liveRef.current = null;
    model.current?.stop();
    setPlaying(false);
    setLive(null);
    if (y != null) setYear(Math.round(y));
  }, [setYear]);
  const play = () => {
    if (playing) { stop(); return; }
    // only residents and density change with the years: playing switches to residents
    const k: IndKey = I.timed ? ind : "pop", d = k === ind ? dom : domainOf(c, k);
    if (k !== ind) setInd(k);
    const from = year >= y1 ? y0 : year;
    setPlaying(true);
    model.current?.play(from, y1, y => {
      model.current?.set(stateOf(k, d, y), true);
      liveRef.current = y;
      setLive(y);
    }, () => { liveRef.current = null; setPlaying(false); setLive(null); setYear(y1); });
  };
  useEffect(() => stop, [stop]);
  // a request from outside (the tour) to play the years from the start, once the model is there
  const playRef = useRef<() => void>(() => {});
  useEffect(() => { playRef.current = () => { if (!playing) { setYear(y0); requestAnimationFrame(() => play()); } }; });
  useEffect(() => { if (!autoplay) return; const id = window.setTimeout(() => playRef.current(), 900); return () => window.clearTimeout(id); }, [autoplay]);

  const cur = sel < 0 ? c.city : c.districts[sel];
  const shownYear = Math.round(yr);
  const opts = GROUPS.map(g => (
    <optgroup key={g} label={t(`g.${g}` as CKey)}>
      {IND_KEYS.filter(k => IND[k].group === g).map(k => <option key={k} value={k}>{t(indLabel(k))}</option>)}
    </optgroup>
  ));
  return (
    <section id="cz-model" className="card cz-card">
      <div className="cz-modelhead">
        <div>
          <h3>{t("map.title")}</h3>
          <p className="card-sub">{t("map.sub")}</p>
        </div>
        <label className="cz-field">
          <span>{t("ind")}</span>
          <select value={ind} onChange={e => { stop(); setInd(e.target.value as IndKey); }}>{opts}</select>
        </label>
      </div>
      <div className="cz-stage">
        <canvas ref={cvRef} aria-label={t("map.title")} />
        {I.timed && (
          <div className="cz-year" aria-live="polite">
            <b>{shownYear}</b>{shownYear > Y.pop[Y.pop.length - 1] && <i>{t("fc")}</i>}
            <span>{shortOf(cur, lang) || t("cityname")}: {shownYear > 2026 ? "≈ " : ""}{compact(lang, popAt(c, cur, yr) ?? 0)}</span>
          </div>
        )}
        <div className="cz-scale" aria-hidden="true">
          <div>{I.ramp.map(col => <i key={col} style={{ background: col }} />)}</div>
          <span><em>{I.fmt(lang, dom.lo)}</em><em>{I.fmt(lang, dom.hi)}</em></span>
        </div>
      </div>
      <div className={`cz-time ${I.timed ? "" : "is-off"}`}>
        <button type="button" className="cz-btn" onClick={play} title={t("play.tip")} aria-pressed={playing}>{playing ? t("pause") : t("play")}</button>
        <span>{y0}</span>
        <input type="range" min={y0} max={y1} step={1} value={shownYear} aria-label={t("year")}
          onChange={e => { stop(); if (!I.timed) setInd("pop"); setYear(+e.target.value); }} />
        <span>{y1}</span>
      </div>
      <div className="cz-layers" role="group" aria-label={t("layers")}>
        <span>{t("layers")}</span>
        {LAYERS.filter(has).map(k => (
          <button key={k} type="button" className="chip" aria-pressed={on[k]} onClick={() => setOn(o => ({ ...o, [k]: !o[k] }))}>
            <i style={{ background: LAYER_COLOR[k] }} aria-hidden="true" />{t(`l.${k}` as CKey)}
          </button>
        ))}
      </div>
      <p className="src">{t("map.src")} {t("yearnote")}</p>
    </section>
  );
}

/* ---------------------------------------------------------------- the tab */

const WALK = [["school", "walk.school"], ["kindergarten", "walk.kindergarten"], ["clinic", "walk.clinic"], ["park", "walk.park"], ["any", "walk.any"]] as const;
const OUT = ["elektr", "gaz", "issiqlik", "suv"] as const;
const VK: Record<string, CKey> = { 220: "osm.v220", 110: "osm.v110", 35: "osm.v35", low: "osm.vlow", na: "osm.vna" };

/** Residents of the 90 m cells within 500 m of any vertex of the uploaded objects (census totals spread by the building model). */
async function nearResidents(c: Census, fc: Upload["fc"], alive: () => boolean) {
  // the same file the 3D city uses, loaded and parsed once for both
  const cells = (await loadTk())?.cells;
  if (!cells) return null;
  const P = c.proj, grid = new Map<number, number[]>();
  let left = 300_000;
  const add = (p: number[]) => {
    if (left-- <= 0) return;
    const x = (p[0] - P.w) * P.kx, y = (p[1] - P.s) * P.ky, key = Math.floor(x / 50) * 65536 + Math.floor(y / 50);
    let a = grid.get(key);
    if (!a) grid.set(key, (a = []));
    if (a.length < 48) a.push(x, y);
  };
  const walk = (co: unknown): void => { if (!Array.isArray(co)) return; if (typeof co[0] === "number") add(co as number[]); else co.forEach(walk); };
  for (const f of fc.features) walk(f.geometry.coordinates);
  const k = new Map(c.districts.map(d => [d.key, d.pop_model ? d.pop / d.pop_model : 1]));
  const kd = cells.districts.map(id => k.get(id) ?? 1);
  let sum = 0;
  for (let i = 0; i < cells.pop.length; i++) {
    if (i % 9000 === 8999) { await new Promise(r => setTimeout(r)); if (!alive()) return null; }
    const p = cells.pop[i];
    if (!p) continue;
    const x = (cells.lon[i] - P.w) * P.kx, y = (cells.lat[i] - P.s) * P.ky, gx = Math.floor(x / 50), gy = Math.floor(y / 50);
    let hit = false;
    for (let u = -1; u <= 1 && !hit; u++) for (let v = -1; v <= 1 && !hit; v++) {
      const a = grid.get((gx + u) * 65536 + gy + v);
      if (a) for (let q = 0; q < a.length; q += 2) { const dx = a[q] - x, dy = a[q + 1] - y; if (dx * dx + dy * dy <= 2500) { hit = true; break; } }
    }
    if (hit) sum += p * kd[cells.di[i]];
  }
  return sum;
}

export default function CensusTab({ lang, onOpen, onShowUpload, upload, setUpload, autoplay = 0 }: {
  lang: Lang;
  /** changes to a new number when the years should play (the tour) */
  autoplay?: number;
  /** open a district (SOATO code) on the map */
  onOpen: (id: string) => void;
  /** show the user's file on the city map */
  onShowUpload: (u: Upload) => void;
  /** the file loaded last; it lives in the app, so it stays while the sheet is closed */
  upload: Upload | null;
  setUpload: (u: Upload | null) => void;
}) {
  const t: T = useCallback((k, v) => tc(lang, k, v), [lang]);
  const [c, setC] = useState<Census | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState(-1);
  const [ind, setInd] = useState<IndKey>("pop");
  const [year, setYear] = useState(2026);
  const [err, setErr] = useState<CKey | null>(null);
  // residents near the uploaded objects: null while counting, undefined when unknown
  const [nearOf, setNearOf] = useState<{ u: Upload; v: number | undefined } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { ref: tipRef, show: tip } = useTipBox();

  useEffect(() => { loadCensus().then(setC, () => setFailed(true)); }, []);

  // where the uploaded objects fall: one representative point each
  const upPts = useMemo(() => (upload ? upload.fc.features.map(f => anchorOf(f) as [number, number]) : null), [upload]);
  const upStats = useMemo(() => {
    if (!c || !upPts) return null;
    const P = c.proj, byD = c.districts.map(() => 0);
    const polys = c.districts.map(d => d.poly);
    let inside = 0;
    for (const [lon, lat] of upPts) {
      const x = (lon - P.w) * P.kx, y = (lat - P.s) * P.ky;
      const d = polys.findIndex(r => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins; return ins; });
      if (d >= 0) { byD[d]++; inside++; }
    }
    return { byD, inside };
  }, [c, upPts]);
  useEffect(() => {
    if (!c || !upload) return;
    let alive = true;
    nearResidents(c, upload.fc, () => alive).then(v => { if (alive) setNearOf({ u: upload, v: v ?? undefined }); }, () => { if (alive) setNearOf({ u: upload, v: undefined }); });
    return () => { alive = false; };
  }, [c, upload]);
  const near = !upload ? undefined : nearOf?.u === upload ? nearOf.v : null;

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try { setUpload(await readGeoFile(f)); }
    catch (e) { setErr(`up.e.${e instanceof UploadFailed ? e.code : "other"}` as CKey); }
  };

  if (failed) return <p className="cz-empty">{t("fail")}</p>;
  if (!c) return <div className="cz-loading" aria-busy="true" />;

  const r: CensusArea = sel < 0 ? c.city : c.districts[sel];
  const place = sel < 0 ? t("cityname") : shortOf(r, lang);
  const isD = sel >= 0, C = c.city, Y = c.years;
  const n0 = (v: number | null | undefined) => fmt(lang, v);
  const n1 = (v: number | null | undefined) => fmt(lang, v, 1);
  const p1 = (v: number | null | undefined) => (v == null ? "—" : `${fmt(lang, v, 1)}%`);
  const nK = (v: number) => compact(lang, v);
  const of = (a: number, b: number) => (isD && b ? t("ofcity", { p: pct(lang, a / b, 1) }) : "");
  const vs = (v: string) => (isD ? t("vscity", { v }) : "");
  const select = (i: number) => setSel(s => (s === i ? -1 : i));
  const pickId = (id: string) => select(c.districts.findIndex(d => d.id === id));

  /* KPIs */
  const kpis: Array<[CKey, string, string, string, string]> = [
    ["k.pop", n0(r.pop), "", of(r.pop, C.pop), t("k.pop.n")],
    ["k.dens", n0(r.density), t("perkm"), vs(n0(C.density)), t("k.dens.n", { a: n1(r.area) })],
    ["k.kids", nK(r.kids717), "", of(r.kids717, C.kids717), t("k.kids.n", { p: pct(lang, r.share717, 1) })],
    ["k.far", pct(lang, r.far.school, 1), "", vs(pct(lang, C.far.school, 1)), t("k.far.n", { n: nK(r.far.school * r.pop) })],
    ["k.shift", pct(lang, r.shift2, 1), "", vs(pct(lang, C.shift2, 1)), t("k.shift.n", { n: n0((r.shift[1] ?? 0) + (r.shift[2] ?? 0)) })],
    ["k.new", n0(r.new_ha), t("ha"), of(r.new_ha, C.new_ha), t("k.new.n", { p: pct(lang, r.new_share, 1) })],
  ];

  /* indicator by district */
  const I = IND[ind], tot = I.sum ? I.get(c, C, year) : null;
  const barRows: BarRow[] = c.districts.map(d => {
    const v = I.get(c, d, year);
    return { id: d.id, label: shortOf(d, lang), value: v ?? NaN, display: v == null ? "—" : I.fmt(lang, v),
      detail: tot && v != null ? t("ofcity", { p: pct(lang, v / tot, 1) }) : undefined };
  }).sort((a, b) => (isFinite(b.value) ? b.value : -Infinity) - (isFinite(a.value) ? a.value : -Infinity));
  const ref = I.sum ? null : I.get(c, C, year);

  /* population: history, forecast and its range */
  const nh = Y.pop.length, nf = Y.fc.length, li = lastIdx(r.pop_hist), lv = r.pop_hist[li];
  const pad = (k: number) => Array<null>(k).fill(null);
  const popYears = [...Y.pop, ...Y.fc];
  const fcm = r.fc;

  /* walking matrix */
  const far = (a: CensusArea, k: (typeof WALK)[number][0]) => 100 * (k === "any" ? a.far_any : a.far[k]);
  const fcls = (v: number) => (v < 10 ? 0 : v < 20 ? 1 : v < 30 ? 2 : v < 45 ? 3 : 4);
  const walkRows = c.districts.map((d, i) => [d, i] as const).sort((a, b) => b[0].far_any - a[0].far_any);

  /* school load now and in 2030 */
  const loads = [...c.districts.map((d, i) => [d, i] as const).sort((a, b) => (b[0].load ?? 0) - (a[0].load ?? 0)), [C, -1] as const];
  const lv2 = loads.flatMap(([a]) => [a.load, a.load2030]).filter((v): v is number => v != null);
  const llo = Math.min(90, Math.floor(Math.min(...lv2) / 10) * 10 - 5), lhi = Math.ceil(Math.max(...lv2) / 10) * 10 + 5;
  const LX = (v: number) => `${(((v - llo) / (lhi - llo)) * 100).toFixed(2)}%`;

  const sh = r.shift, shTot = (sh[0] ?? 0) + (sh[1] ?? 0) + (sh[2] ?? 0), shCol = [LAPIS[3], WARM[2], WARM[4]];
  const sumOf = (a: (number | null)[]) => a.reduce<number>((s, v) => s + (v ?? 0), 0);
  const heat = Y.gas.map(y => { const i = Y.heating.indexOf(y); return i < 0 ? null : r.heating[i]; });
  const o = r.osm;
  const per = (v: number) => (r.pop ? t("osm.per", { v: n1((v / r.pop) * 1e4) }) : "");
  const pw = o ? Object.values(o.power_km).reduce((s, v) => s + v, 0) : 0;
  const orow = (key: CKey, v: number, sub = false, note = "") => (
    <div className={`cz-orow ${sub ? "is-sub" : ""}`} key={key}><span>{t(key)}</span><b>{Number.isInteger(v) ? n0(v) : n1(v)}{note && <small>{note}</small>}</b></div>
  );
  const ages = r.ages, amax = ages ? Math.max(...ages.male, ...ages.female) || 1 : 1;

  return (
    <TipCtx.Provider value={tip}>
      <div className="cz" onWheel={() => tip(null)}>
        <div className="cz-head">
          <p>{t("sub")}</p>
          <div className="cz-ctl">
            <label className="cz-field">
              <span>{t("place")}</span>
              <select value={sel} onChange={e => setSel(+e.target.value)}>
                <option value={-1}>{t("city")}</option>
                {c.districts.map((d, i) => [i, shortOf(d, lang)] as const).sort((a, b) => a[1].localeCompare(b[1], lang)).map(([i, nm]) => <option key={i} value={i}>{nm}</option>)}
              </select>
            </label>
            {isD && <button type="button" className="cz-btn" onClick={() => setSel(-1)}>{t("reset")}</button>}
            {isD && <button type="button" className="cz-btn" onClick={() => onOpen(c.districts[sel].id)}>{t("openmap")}</button>}
            <button type="button" className="cz-btn is-dark" onClick={() => fileRef.current?.click()} title={t("upload.hint")}>{t("upload")}</button>
            <input ref={fileRef} type="file" accept=".geojson,.json,.csv,.txt" hidden onChange={e => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
        {err && <p className="cz-err" role="alert">{t(err)}</p>}

        <div className="dash-kpis">
          {kpis.map(([k, v, unit, cmp, note]) => (
            <div className="tile" key={k}>
              <div className="tile-l">{t(k)}</div>
              <div className="tile-v">{v}{unit && <small className="cz-unit">{unit}</small>}</div>
              {cmp && <div className="tile-s cz-cmp">{cmp}</div>}
              <div className="tile-s">{note}</div>
            </div>
          ))}
        </div>

        {upload && upStats && (
          <section className="card cz-card cz-up" aria-label={t("up.title")}>
            <div>
              <h3>{t("up.title")}</h3>
              <p className="cz-upname">{upload.name || "—"}</p>
              <p className="cz-big">{t("up.n", { n: n0(upload.n) })}</p>
              <p className="card-sub">{t("up.kinds", { a: n0(upload.kinds.point), b: n0(upload.kinds.line), c: n0(upload.kinds.polygon) })}</p>
              <dl>
                <dt>{t("up.inside")}</dt><dd>{n0(upStats.inside)}</dd>
                <dt>{t("up.outside")}</dt><dd>{n0(upload.n - upStats.inside)}</dd>
                <dt>{t("up.near")}</dt><dd>{near === null ? t("up.wait") : near === undefined ? t("nodata") : `≈ ${nK(near)}`}</dd>
              </dl>
              {near ? <p className="card-sub">{t("up.near.n", { p: pct(lang, near / C.pop, 1) })}</p> : null}
              {upload.fields.length > 0 && <p className="card-sub">{t("up.fields")}: {upload.fields.slice(0, 8).join(", ")}</p>}
            </div>
            <div>
              <h4 className="cz-h4">{t("up.bydist")}</h4>
              <RankBars caption={t("up.bydist")} color={LAYER_COLOR.up} rows={c.districts.map((d, i) => ({ id: d.id, label: shortOf(d, lang), value: upStats.byD[i], display: n0(upStats.byD[i]) })).sort((a, b) => b.value - a.value)} />
            </div>
            <div className="cz-upacts">
              <button type="button" className="cz-btn is-dark" onClick={() => onShowUpload(upload)}>{t("up.show")}</button>
              <button type="button" className="cz-btn" onClick={() => setUpload(null)}>{t("up.remove")}</button>
            </div>
          </section>
        )}

        <div className="cz-top">
          <ModelCard c={c} lang={lang} t={t} ind={ind} setInd={k => { setInd(k); if (!IND[k].timed) setYear(2026); }} year={year} setYear={setYear}
            sel={sel} onSel={select} up={upPts} autoplay={autoplay} />

          <Card title={t("bars.title")} sub={`${t(indLabel(ind))}${I.timed ? ` · ${year}${year > 2026 ? ` · ${t("fc")}` : ""}` : ""}`} src={t("bars.sub")}>
            <RankBars rows={barRows} color={I.ramp[3]} caption={t("bars.title")} onPick={pickId} focusId={isD ? r.id : null}
              refLine={ref == null ? null : { value: ref, label: `${t("cityval")} ${I.fmt(lang, ref)}` }} />
          </Card>
        </div>

        <div className="dash-grid cz-grid">

          <Card id="cz-pop" title={t("pop.title")} place={place} wide
            src={`${isD ? t("pop.method", { a: fcm.window[0], b: fcm.window[1], r: n1(fcm.rate), lo: n1(fcm.rate_lo), hi: n1(fcm.rate_hi) }) : t("pop.method.city")}${r.series_start > Y.pop[0] ? ` ${t("pop.start", { y: r.series_start })}` : ""} ${t("pop.src")}`}>
            <LineChart lang={lang} years={popYears} h={250} split={nh - 1} mark={I.timed ? year : null} label={t("pop.title")} fmtV={n0} tick={nK}
              series={[{ name: t("k.pop"), vals: [...r.pop_hist, ...pad(nf)], color: S1 }, { name: `${t("k.pop")} (${t("fc")})`, vals: [...pad(nh - 1), lv, ...fcm.mid], color: S1, dash: true }]}
              band={{ lo: [...pad(nh - 1), lv, ...fcm.lo], hi: [...pad(nh - 1), lv, ...fcm.hi], color: S1 }} />
            <div className="cz-legend">
              <span><i style={{ borderColor: S1 }} />{t("fact")} <b>{Y.pop[li]}: {n0(lv)}</b></span>
              <span><i className="is-dash" style={{ borderColor: S1 }} />{t("fc")} <b>{Y.fc[nf - 1]}: ≈ {nK(fcm.mid[nf - 1])}</b></span>
              <span><i className="is-band" style={{ background: S1 }} />{t("pop.range", { a: nK(fcm.lo[nf - 1]), b: nK(fcm.hi[nf - 1]) })}</span>
            </div>
          </Card>

          <Card title={t("vital.title")} place={place} src={t("vital.src")}>
            {([["births", "vital.births"], ["deaths", "vital.deaths"], ["mig", "vital.mig"]] as const).map(([k, key]) => {
              const i = lastIdx(r[k]);
              return (
                <div className="cz-mini" key={k}>
                  <h4 className="cz-h4">{t(key)}<span>{i < 0 ? "—" : `${Y.vital[i]}: ${k === "mig" && r[k][i]! > 0 ? "+" : ""}${n0(r[k][i])}`}</span></h4>
                  <ColChart lang={lang} years={Y.vital} vals={r[k]} color={LAPIS[3]} h={86} name={t(key)} fmtV={n0} tick={nK} />
                </div>
              );
            })}
          </Card>

          <Card title={t("walk.title")} sub={t("walk.sub")} src={t("walk.src")} wide>
            <div className="cz-mxwrap">
              <table className="cz-mx">
                <thead><tr><th>{t("district")}</th>{WALK.map(([, key]) => <th key={key}>{t(key)}, %</th>)}</tr></thead>
                <tbody>
                  {[...walkRows, [C, -1] as const].map(([a, i]) => (
                    <tr key={i} className={`${i === sel ? "is-sel" : ""} ${i < 0 ? "is-city" : ""}`} onClick={i < 0 ? undefined : () => select(i)}>
                      <th scope="row">{i < 0 ? <span>{t("city")}</span> : <button type="button" onClick={e => { e.stopPropagation(); select(i); }}>{shortOf(a, lang)}</button>}</th>
                      {WALK.map(([k, key]) => {
                        const v = far(a, k), cl = fcls(v);
                        return <td key={k} className={cl > 2 ? "is-dark" : ""} style={{ background: WARM[cl] }} title={`${nameOf(a, lang) || t("cityname")}\n${t(key)}: ${p1(v)}\n≈ ${nK((v / 100) * a.pop)} ${t("people")}`}>{n1(v)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={t("load.title")} sub={t("load.sub")} src={t("load.src")}>
            <div className="cz-dumb">
              <div className="cz-drow is-head"><span /><span className="cz-dtrack"><span className="cz-dref-l" style={{ left: LX(100) }}>100%</span></span><span /></div>
              {loads.map(([a, i]) => {
                const x = a.load, y = a.load2030, ok = x != null && y != null;
                const row = (
                  <>
                    <span className="cz-dname">{i < 0 ? t("city") : shortOf(a, lang)}</span>
                    <span className="cz-dtrack">
                      <b className="cz-dref" style={{ left: LX(100) }} />
                      {ok && <>
                        <s style={{ left: LX(Math.min(x, y)), width: `${((Math.abs(y - x) / (lhi - llo)) * 100).toFixed(2)}%` }} />
                        <u style={{ left: LX(x) }} /><u className="is-b" style={{ left: LX(y) }} />
                      </>}
                    </span>
                    <span className="cz-dval">{ok ? `${n0(x)} → ${n0(y)}%` : "—"}</span>
                  </>
                );
                const title = `${nameOf(a, lang) || t("cityname")}\n${t("load.now")}: ${p1(x)}\n${t("load.then")}: ${p1(y)}${(a.seat_gap2030 ?? 0) > 0 ? `\n${t("load.gap", { n: n0(a.seat_gap2030) })}` : ""}`;
                return i < 0
                  ? <div key="city" className="cz-drow is-city" title={title}>{row}</div>
                  : <button key={a.id} type="button" className={`cz-drow ${i === sel ? "is-sel" : ""}`} title={title} onClick={() => select(i)}>{row}</button>;
              })}
            </div>
            <div className="cz-legend"><span><i className="is-dot" />{t("load.now")}</span><span><i className="is-dot is-b" />{t("load.then")}</span></div>
          </Card>

          <Card title={t("shift.title")} place={place} src={t("shift.src", { n: n0(r.schools), m: n0(r.fac.school) })}>
            {!shTot ? <div className="cz-empty">{t("nodata")}</div> : <>
              <div className="cz-stack" role="img" aria-label={t("shift.title")}>
                {sh.map((v, i) => (v ? <i key={i} style={{ flex: `${v} 0 0`, background: shCol[i] }} title={`${t(`shift.${i + 1}` as CKey)}: ${n0(v)} · ${pct(lang, v / shTot, 1)}`} /> : null))}
              </div>
              {sh.map((v, i) => (
                <div className="cz-lrow" key={i}><span><i style={{ background: shCol[i] }} />{t(`shift.${i + 1}` as CKey)}</span><span><b>{n0(v ?? 0)}</b><small>{pct(lang, (v ?? 0) / shTot, 1)}</small></span></div>
              ))}
            </>}
          </Card>

          <Card title={t("built.title")} place={place} src={t("built.src")}>
            <div className="cz-duo">
              <div className="cz-mini"><h4 className="cz-h4">{t("built.apts")}</h4><ColChart lang={lang} years={Y.built} vals={r.apts} color={LAPIS[3]} h={130} name={t("built.apts")} fmtV={n0} tick={nK} /></div>
              <div className="cz-mini"><h4 className="cz-h4">{t("built.seats")}</h4><ColChart lang={lang} years={Y.built} vals={r.seats} color={S2} h={130} name={t("built.seats")} fmtV={n0} tick={nK} /></div>
            </div>
            <p className="card-note">{t("built.sum", { a: Y.built[0], b: Y.built[Y.built.length - 1], x: n0(sumOf(r.apts)), y: n0(sumOf(r.seats)) })}</p>
          </Card>

          <Card title={t("age.title")} place={place} src={t("age.src")}>
            {!ages ? <div className="cz-empty">{t("nodata")}</div> : (
              <div className="cz-pyr">
                <div className="cz-pyr-h"><span>{t("age.m")}</span><span>{t("age.years")}</span><span>{t("age.f")}</span></div>
                {c.ages.map((_, i) => c.ages.length - 1 - i).map(i => (
                  <div className="cz-prow" key={i} title={`${c.ages[i]} ${t("age.years")}\n${t("age.m")}: ${n0(ages.male[i])}\n${t("age.f")}: ${n0(ages.female[i])}`}>
                    <div><i style={{ width: `${((ages.male[i] / amax) * 100).toFixed(1)}%` }} /></div>
                    <span>{c.ages[i]}</span>
                    <div><i style={{ width: `${((ages.female[i] / amax) * 100).toFixed(1)}%` }} /></div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title={t("gas.title")} place={place} src={`${t("gas.src")}${!isD && C.gas_weighted ? ` ${t("gas.w")}` : ""}`}>
            <LineChart lang={lang} years={Y.gas} h={190} left={44} cap={100} fmtV={p1} tick={v => `${n0(v)}%`} label={t("gas.title")}
              series={[{ name: t("gas.gas"), vals: r.gas, color: S1 }, { name: t("gas.heating"), vals: heat, color: S2 }]} />
            <div className="cz-legend">
              <span><i style={{ borderColor: S1 }} />{t("gas.gas")} <b>{p1(lastOf(r.gas))}</b></span>
              <span><i style={{ borderColor: S2 }} />{t("gas.heating")} <b>{p1(lastOf(r.heating))}</b></span>
            </div>
            {r.no_gas != null && <p className="card-note">{t("gas.note", { n: nK(r.no_gas) })}</p>}
          </Card>

          <Card title={t("health.title")} place={place} src={t("health.src")}>
            <div className="cz-duo">
              <div className="cz-mini"><h4 className="cz-h4">{t("health.doctors")}<span>{n0(lastOf(r.doctors))}</span></h4><ColChart lang={lang} years={Y.health} vals={r.doctors} color={LAPIS[3]} h={150} name={t("health.doctors")} fmtV={n0} tick={nK} /></div>
              <div className="cz-mini"><h4 className="cz-h4">{t("health.beds")}<span>{n0(lastOf(r.beds))}</span></h4><ColChart lang={lang} years={Y.health} vals={r.beds} color={LAPIS[3]} h={150} name={t("health.beds")} fmtV={n0} tick={nK} /></div>
            </div>
            <p className="card-note">{t("health.note", { a: n1(r.doctors10k), b: n1(r.beds10k) })}</p>
          </Card>

          <Card title={t("out.title")} place={place} sub={t("out.sub", { p: c.outage_period })} src={t("out.src")}>
            {!r.outages?.n ? <div className="cz-empty">{t("out.none")}</div> : <>
              <RankBars caption={t("out.title")} color={WARM[3]} rows={OUT.map(k => ({ id: k, label: t(`out.${k}`), value: r.outages![k] ?? 0, display: n0(r.outages![k] ?? 0) }))} />
              <p className="card-note">{t("out.total", { n: n0(r.outages.n), h: n0(r.outages.hours) })}</p>
            </>}
          </Card>

          {o && (
            <Card title={t("osm.title")} place={place} src={t("osm.src")} wide>
              <div className="cz-osm">
                <div>
                  <h4 className="cz-h4">{t("osm.g.power")}</h4>
                  {orow("osm.power", +pw.toFixed(1))}
                  {c.v_classes.filter(k => o.power_km[k] > 0).map(k => orow(VK[k], o.power_km[k], true))}
                  {o.cable_km > 0 && orow("osm.cable", o.cable_km)}
                  {orow("osm.subs", o.subs)}{orow("osm.plants", o.plants)}
                  {o.pipe_km > 0 && orow("osm.pipe", o.pipe_km)}
                </div>
                <div>
                  <h4 className="cz-h4">{t("osm.g.move")}</h4>
                  {orow("osm.parking", o.parking, false, per(o.parking))}{orow("osm.parking_ha", o.parking_ha)}
                  {orow("osm.bus_stop", o.bus_stop, false, per(o.bus_stop))}{orow("osm.metro", o.metro)}{orow("osm.rail", o.rail)}
                  {orow("osm.fuel", o.fuel, false, per(o.fuel))}{orow("osm.charging", o.charging, false, per(o.charging))}
                </div>
                <div>
                  <h4 className="cz-h4">{t("osm.g.serv")}</h4>
                  {orow("osm.pharmacy", o.pharmacy, false, per(o.pharmacy))}{orow("osm.hospital", o.hospital, false, per(o.hospital))}{orow("osm.market", o.market, false, per(o.market))}
                </div>
              </div>
            </Card>
          )}

          <Card title={t("new.title")} place={place} sub={t("new.sub")} src={t("new.src")}>
            <ColChart lang={lang} years={Y.aef} vals={r.new_by_year} color={WARM[3]} h={190} name={t("k.new")} fmtV={v => `${n1(v)} ${t("ha")}`} tick={n0} />
          </Card>
        </div>
        <div ref={tipRef} className="cz-tip" role="status" hidden />
      </div>
    </TipCtx.Provider>
  );
}
