"use client";

import { useState } from "react";
import type { Lang, Years } from "@/lib/types";
import { compact, fmt, trendForecast } from "@/lib/format";
import { translate } from "@/lib/i18n";

/** Actual population (solid) and trend forecast to 2030 (dashed, with a spread band). */
export default function TrendChart({ pop, lang }: { pop: Years; lang: Lang }) {
  const f = trendForecast(pop);
  const [hover, setHover] = useState<{ y: number; v: number } | null>(null);
  if (!f) return null;
  const W = 360, H = 150, L = 6, R = 10, T = 22, B = 22;
  const vals = f.years.map(y => pop[y]);
  const vmax = Math.max(...vals, f.value + f.band) * 1.03;
  const vmin = Math.min(...vals) * 0.96;
  const X = (y: number) => L + ((y - f.first) / (f.target - f.first)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - vmin) / (vmax - vmin)) * (H - T - B);
  const pts = f.years.map(y => [X(y), Y(pop[y])] as const);
  const xl = X(f.last), yl = Y(f.latest), xf = X(f.target), yf = Y(f.value);
  const all: Array<{ y: number; v: number; fc: boolean }> = [...f.years.map(y => ({ y, v: pop[y], fc: false })), { y: f.target, v: f.value, fc: true }];
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`${translate(lang, "trend")}: ${f.first} — ${fmt(lang, pop[f.first])}, ${f.last} — ${fmt(lang, f.latest)}, ${f.target} — ${fmt(lang, f.value)}`}>
        <line className="c-base" x1={L} x2={W - R} y1={H - B} y2={H - B} />
        <path className="c-band" d={`M${xl},${yl} L${xf},${Y(f.value + f.band)} L${xf},${Y(Math.max(vmin, f.value - f.band))} Z`} />
        <polyline className="c-fact" points={pts.map(p => p.join(",")).join(" ")} />
        <line className="c-fc" x1={xl} y1={yl} x2={xf} y2={yf} />
        {pts.map(([x, y], i) => <circle key={i} className="c-pt" cx={x} cy={y} r={3.5} />)}
        <circle className="c-pt-fc" cx={xf} cy={yf} r={4.5} />
        <text className="c-lbl" x={xl} y={yl - 10} textAnchor="middle">{compact(lang, f.latest)}</text>
        <text className="c-lbl" x={xf} y={yf - 10} textAnchor="end">{compact(lang, f.value)}</text>
        {[f.first, f.last, f.target].map(y => (
          <text key={y} className="c-axis" x={X(y)} y={H - 5} textAnchor={y === f.first ? "start" : y === f.target ? "end" : "middle"}>{y}</text>
        ))}
        {hover && <line className="c-cross" x1={X(hover.y)} x2={X(hover.y)} y1={T - 6} y2={H - B} />}
        {all.map(d => (
          <rect key={d.y} x={X(d.y) - 13} y={0} width={26} height={H} fill="transparent"
            onPointerEnter={() => setHover(d)} onPointerLeave={() => setHover(null)} />
        ))}
      </svg>
      <figcaption className="chart-cap" aria-live="polite">
        {hover
          ? `${hover.y}: ${fmt(lang, hover.v)} (${hover.y > f.last ? translate(lang, "forecastWord") : translate(lang, "fact")})`
          : translate(lang, "trendNote", { a: f.first, b: f.last })}
      </figcaption>
    </figure>
  );
}
