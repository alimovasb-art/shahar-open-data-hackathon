"use client";

/*
 * Small, quiet charts for the side panel and the dashboards.
 * Rules: one hue per chart, thin marks with a 4px rounded data end,
 * dashed 1.5px reference lines in the secondary text colour with their name and number,
 * values in text tokens (never in the series colour), every value readable without hover.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

export type BarRow = {
  id: string;
  label: string;
  value: number;
  /** the one number printed at the end of the bar */
  display: string;
  /** extra detail for the tooltip and the screen-reader name */
  detail?: string;
  /** a forecast or a plan: same hue, hatched */
  light?: boolean;
};

export type RefLine = { value: number; label: string };

/** Grey for the marks that are not the subject (≥3:1 on white). */
const MUTED = "var(--mark-mute)";

const clampPct = (v: number) => `${Math.max(0, Math.min(100, v)).toFixed(2)}%`;
const finite = (v: number) => Number.isFinite(v);

/** Ranked horizontal bars on one baseline. Rows are buttons when `onPick` is given. */
export function RankBars({ rows: all, color, refLine = null, onPick, focusId = null, caption, max }: {
  rows: BarRow[];
  color: string;
  refLine?: RefLine | null;
  onPick?: (id: string) => void;
  focusId?: string | null;
  caption: string;
  max?: number;
}) {
  const rows = all.filter(r => finite(r.value));
  if (!rows.length) return null;
  const ref = refLine && finite(refLine.value) ? refLine : null;
  const vals = rows.map(r => r.value).concat(ref ? [ref.value] : []);
  // the baseline is zero; a negative value grows left from it
  const lo = Math.min(0, ...vals);
  const hi = max && max > 0 ? max : Math.max(0, ...vals) * 1.04;
  const span = hi - lo || 1;
  const pos = (v: number) => ((v - lo) / span) * 100;
  const zero = pos(0);
  const refX = ref ? pos(ref.value) : 0;
  // keep the reference label inside the plot
  const refShift = refX > 72 ? "-100%" : refX < 18 ? "0%" : "-50%";
  return (
    <figure className={`rb ${focusId ? "has-focus" : ""}`} style={{ ["--c" as string]: color }}>
      <figcaption className="sr-only">{caption}</figcaption>
      {ref && (
        <div className="rb-grid rb-head" aria-hidden="true">
          <span />
          <span className="rb-track">
            <span className="rb-ref-l" style={{ left: clampPct(refX), transform: `translateX(${refShift})` }}>{ref.label}</span>
          </span>
          <span />
        </div>
      )}
      <ol className="rb-list">
        {rows.map(r => {
          const neg = r.value < 0;
          const inner = (
            <>
              <span className="rb-name">{r.label}</span>
              <span className="rb-track">
                <i className={`rb-bar ${r.light ? "is-light" : ""} ${neg ? "is-neg" : ""}`}
                  style={{ left: clampPct(neg ? pos(r.value) : zero), width: clampPct(Math.abs(pos(r.value) - zero)) }} />
                {lo < 0 && <i className="rb-zero" style={{ left: clampPct(zero) }} />}
                {ref && <i className="rb-ref" style={{ left: clampPct(refX) }} />}
              </span>
              <span className="rb-val">{r.display}</span>
            </>
          );
          return (
            <li key={r.id} className={focusId === r.id ? "is-focus" : undefined}>
              {onPick
                ? <button className="rb-grid rb-row" onClick={() => onPick(r.id)} title={r.detail} aria-current={focusId === r.id ? "true" : undefined} aria-label={`${r.label}: ${r.display}${r.detail ? `. ${r.detail}` : ""}`}>{inner}</button>
                : <div className="rb-grid rb-row" title={r.detail}>{inner}</div>}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/** One district among its peers: grey dots, the chosen one in colour, a dashed reference. */
export function DotStrip({ items: all, focusId, color, refLine = null, caption, format }: {
  items: Array<{ id: string; label: string; value: number }>;
  focusId: string;
  color: string;
  refLine?: RefLine | null;
  caption: string;
  format: (v: number) => string;
}) {
  const items = all.filter(i => finite(i.value));
  if (!items.length) return null;
  const W = 360, L = 14, R = 14, AX = 36;
  const ref = refLine && finite(refLine.value) ? refLine : null;
  const vals = items.map(i => i.value).concat(ref ? [ref.value] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const X = (v: number) => L + ((v - lo) / span) * (W - L - R);
  const focus = items.find(i => i.id === focusId);
  const anchor = (x: number) => (x > W - 60 ? "end" : x < 60 ? "start" : "middle");
  // dots that would sit on top of each other step up and down a little
  const peers = items.filter(i => i.id !== focusId).sort((a, b) => a.value - b.value);
  const placed: Array<{ i: (typeof peers)[number]; x: number; y: number }> = [];
  for (const i of peers) {
    const x = X(i.value);
    const near = placed.filter(p => Math.abs(p.x - x) < 9);
    const offsets = [0, -8, 8, -16, 16];
    const y = AX + (offsets.find(o => !near.some(p => p.y === AX + o)) ?? 0);
    placed.push({ i, x, y });
  }
  return (
    <figure className="strip">
      <svg viewBox={`0 0 ${W} 66`} role="img" aria-label={caption}>
        <line x1={L} x2={W - R} y1={AX} y2={AX} className="strip-axis" />
        {ref && (
          <>
            <line x1={X(ref.value)} x2={X(ref.value)} y1={14} y2={AX + 12} className="strip-ref" />
            <text x={X(ref.value)} y={10} textAnchor={anchor(X(ref.value))} className="strip-ref-t">{ref.label}</text>
          </>
        )}
        {placed.map(({ i, x, y }) => (
          <circle key={i.id} cx={x} cy={y} r={4.5} className="strip-dot"><title>{`${i.label}: ${format(i.value)}`}</title></circle>
        ))}
        {focus && (
          <g>
            <circle cx={X(focus.value)} cy={AX} r={7} fill={color} stroke="#fff" strokeWidth={2} />
            <text x={X(focus.value)} y={AX + 26} textAnchor={anchor(X(focus.value))} className="strip-focus-t">{format(focus.value)}</text>
          </g>
        )}
        <text x={L} y={AX + 26} className="strip-end" textAnchor="start" opacity={focus && X(focus.value) < 90 ? 0 : 1}>{format(lo)}</text>
        <text x={W - R} y={AX + 26} className="strip-end" textAnchor="end" opacity={focus && X(focus.value) > W - 90 ? 0 : 1}>{format(hi)}</text>
      </svg>
    </figure>
  );
}

export type ScatterPoint = { id: string; label: string; x: number; y: number };

/** Round tick values inside [a, b]. */
function niceTicks(a: number, b: number, n = 4) {
  const raw = (b - a) / n;
  if (!(raw > 0)) return [a];
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) out.push(+v.toPrecision(12));
  return out;
}

/** Width of the element, measured before paint, so SVG text keeps its real size. */
function useWidth<T extends HTMLElement>(initial: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const textW = (s: string, px = 6.6) => s.length * px + 6;

/** Two measures per area, with the overall values as dashed crosshairs. A table twin sits below. */
export function Scatter({ points: all, xRef, yRef, xFmt, yFmt, yTick = yFmt, xTitle, yTitle, caption, isHot, hotLabel, otherLabel, color, onPick, tableLabel, nameCol }: {
  points: ScatterPoint[];
  xRef: RefLine;
  yRef: RefLine;
  xFmt: (v: number) => string;
  yFmt: (v: number) => string;
  /** shorter form for the round axis ticks */
  yTick?: (v: number) => string;
  xTitle: string;
  yTitle: string;
  caption: string;
  isHot: (p: ScatterPoint) => boolean;
  hotLabel: string;
  otherLabel: string;
  color: string;
  onPick?: (id: string) => void;
  tableLabel: string;
  nameCol: string;
}) {
  const points = useMemo(() => all.filter(p => finite(p.x) && finite(p.y)), [all]);
  const [hover, setHover] = useState<string | null>(null);
  const touchTapped = useRef<string | null>(null);
  const lastPointer = useRef<string>("mouse");
  const tipId = useId();
  const [wrap, W] = useWidth<HTMLDivElement>(560);
  const H = Math.round(Math.min(380, Math.max(260, W * 0.52)));
  const xs = points.map(p => p.x).concat(xRef.value), ys = points.map(p => p.y).concat(yRef.value);
  const pad = (a: number, b: number) => { const d = (b - a) * 0.1 || 1; return [a - d, b + d] as const; };
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
  const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const yTicks = niceTicks(y0, y1);
  // room for the widest tick label plus the rotated axis title
  const ml = Math.max(48, 30 + Math.max(...yTicks.map(t => yTick(t).length)) * 6.6), mr = 16, mt = 28, mb = 48;
  const X = (v: number) => ml + ((v - x0) / (x1 - x0)) * (W - ml - mr);
  const Y = (v: number) => H - mb - ((v - y0) / (y1 - y0)) * (H - mt - mb);

  // reference labels: the x one sits above the plot, the y one at the left end of its line
  const xr = X(xRef.value), yr = Y(yRef.value);
  const xrAnchor = xr > W - 90 ? "end" : xr < ml + 60 ? "start" : "middle";
  const yrBox: Box = { x: ml + 4, y: yr - 18, w: textW(yRef.label, 6), h: 14 };

  // direct labels for the highlighted points only, placed where they collide with nothing
  const labels = useMemo(() => {
    const taken: Box[] = points.map(p => ({ x: X(p.x) - 7, y: Y(p.y) - 7, w: 14, h: 14 }));
    taken.push(yrBox, { x: xr - 3, y: mt, w: 6, h: H - mt - mb }, { x: ml, y: yr - 3, w: W - ml - mr, h: 6 });
    const out: Record<string, { x: number; y: number; anchor: "start" | "end" }> = {};
    for (const p of [...points].filter(isHot).sort((a, b) => b.y - a.y)) {
      const cx = X(p.x), cy = Y(p.y), w = textW(p.label, 6.9), h = 15;
      const tries: Array<[number, number, "start" | "end"]> = [[cx + 10, cy - 8, "start"], [cx + 10, cy + 17, "start"], [cx - 10, cy - 8, "end"], [cx - 10, cy + 17, "end"], [cx - w / 2, cy - 14, "start"], [cx - w / 2, cy + 24, "start"]];
      const fits = (box: Box) => box.x >= ml && box.x + box.w <= W - mr && box.y >= mt - 10 && box.y + box.h <= H - mb;
      const boxOf = ([tx, ty, anchor]: [number, number, "start" | "end"]) => ({ x: anchor === "end" ? tx - w : tx, y: ty - 12, w, h });
      // first a free spot; failing that, any spot inside the plot so no highlighted point goes unnamed
      const pickT = tries.find(t => fits(boxOf(t)) && !taken.some(b => hit(b, boxOf(t)))) ?? tries.find(t => fits(boxOf(t)));
      if (!pickT) continue;
      taken.push(boxOf(pickT));
      out[p.id] = { x: pickT[0], y: pickT[1], anchor: pickT[2] };
    }
    return out;
    // X, Y and the boxes are derived from the values listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, W, H, x0, x1, y0, y1, isHot, yRef.label, ml]);

  if (points.length < 2) return null;
  const hp = points.find(p => p.id === hover);
  const pick = (p: ScatterPoint) => {
    // on touch the first tap names the point, the second opens it
    if (lastPointer.current === "touch" && touchTapped.current !== p.id) {
      touchTapped.current = p.id;
      setHover(p.id);
      return;
    }
    touchTapped.current = null;
    onPick?.(p.id);
  };
  return (
    <figure className="sc">
      <p className="sc-legend">
        <span><i style={{ background: color }} />{hotLabel}</span>
        <span><i style={{ background: MUTED }} />{otherLabel}</span>
      </p>
      <div ref={wrap} className="sc-wrap">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={caption}>
          {yTicks.map(t => (
            <g key={`y${t}`}>
              <line x1={ml} x2={W - mr} y1={Y(t)} y2={Y(t)} className="sc-grid" />
              <text x={ml - 8} y={Y(t) + 4} textAnchor="end" className="sc-tick">{yTick(t)}</text>
            </g>
          ))}
          {niceTicks(x0, x1, Math.max(3, Math.round(W / 140))).map(t => (
            <text key={`x${t}`} x={X(t)} y={H - mb + 18} textAnchor="middle" className="sc-tick">{xFmt(t)}</text>
          ))}
          <text x={(ml + W - mr) / 2} y={H - 8} textAnchor="middle" className="sc-axis-t">{xTitle}</text>
          <text x={13} y={(mt + H - mb) / 2} textAnchor="middle" transform={`rotate(-90 13 ${(mt + H - mb) / 2})`} className="sc-axis-t">{yTitle}</text>
          <line x1={xr} x2={xr} y1={mt} y2={H - mb} className="sc-ref" />
          <text x={xr} y={mt - 10} textAnchor={xrAnchor} className="sc-ref-t">{xRef.label}</text>
          <line x1={ml} x2={W - mr} y1={yr} y2={yr} className="sc-ref" />
          <text x={yrBox.x} y={yr - 6} className="sc-ref-t">{yRef.label}</text>
          {points.map(p => {
            const hot = isHot(p);
            const l = labels[p.id];
            return (
              <g key={p.id} className={`sc-pt ${hot ? "is-hot" : ""}`} tabIndex={0} role={onPick ? "button" : undefined}
                aria-label={`${p.label}: ${xTitle} ${xFmt(p.x)}, ${yTitle} ${yFmt(p.y)}`}
                aria-describedby={hover === p.id ? tipId : undefined}
                onPointerDown={e => { lastPointer.current = e.pointerType; }}
                onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}
                onClick={() => pick(p)}
                onKeyDown={e => {
                  if (e.key === "Escape" && hover) { e.stopPropagation(); setHover(null); return; }
                  if (onPick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(p.id); }
                }}>
                <circle cx={X(p.x)} cy={Y(p.y)} r={14} fill="transparent" />
                <circle cx={X(p.x)} cy={Y(p.y)} r={hot ? 6.5 : 5} fill={hot ? color : MUTED} stroke="#fff" strokeWidth={2} />
                {l && <text x={l.x} y={l.y} textAnchor={l.anchor} className="sc-lab">{p.label}</text>}
              </g>
            );
          })}
        </svg>
        {hp && (
          <div id={tipId} className="sc-tip" role="tooltip"
            style={{ left: X(hp.x), top: Y(hp.y), transform: `translate(${X(hp.x) > W - 180 ? "calc(-100% - 12px)" : "12px"}, ${Y(hp.y) < mt + 50 ? "8px" : "calc(-100% - 8px)"})` }}>
            <b>{hp.label}</b>
            <span>{xTitle}: {xFmt(hp.x)}</span>
            <span>{yTitle}: {yFmt(hp.y)}</span>
          </div>
        )}
      </div>
      <details className="tbl">
        <summary>{tableLabel}</summary>
        <table>
          <thead><tr><th scope="col">{nameCol}</th><th scope="col">{xTitle}</th><th scope="col">{yTitle}</th></tr></thead>
          <tbody>
            {[...points].sort((a, b) => b.y - a.y).map(p => (
              <tr key={p.id}><th scope="row">{p.label}</th><td>{xFmt(p.x)}</td><td>{yFmt(p.y)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** A single share against a target: filled track, target tick with its label under it. */
export function TargetMeter({ value, target, color, valueLabel, targetLabel, caption }: {
  value: number; target: number; color: string; valueLabel: string; targetLabel: string; caption: string;
}) {
  const max = Math.max(1, target * 1.05, value);
  const t = (target / max) * 100;
  return (
    <div className="tm" role="img" aria-label={caption}>
      <div className="tm-track" style={{ ["--c" as string]: color }}>
        <i className="tm-fill" style={{ width: clampPct((value / max) * 100) }} />
        <i className="tm-target" style={{ left: clampPct(t) }} />
      </div>
      <div className="tm-labels" aria-hidden="true">
        <span>{valueLabel}</span>
        <span className="tm-t" style={{ left: clampPct(t), transform: `translateX(${t > 80 ? "-100%" : "-50%"})` }}>{targetLabel}</span>
      </div>
    </div>
  );
}
