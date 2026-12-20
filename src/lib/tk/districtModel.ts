// The 12 districts of Tashkent as prisms on a 2D canvas: height and colour are an indicator, the model turns
// with a drag and a click picks a district. No WebGL: one canvas, redrawn only while something moves.
import type { Census } from "./census";

export type Layer = "school" | "kindergarten" | "clinic" | "power" | "parking" | "metro" | "up";
export const LAYERS: Layer[] = ["school", "kindergarten", "clinic", "power", "parking", "metro", "up"];
export const LAYER_COLOR: Record<Layer, string> = {
  school: "#008C7E", kindergarten: "#C8862A", clinic: "#2F5D9E", power: "#13243F", parking: "#6B7787", metro: "#13243F", up: "#6B3FA0",
};

type Pts = { n: number; x: Float32Array; y: Float32Array; d: Int8Array };
type Power = { n: number; x1: number[]; y1: number[]; x2: number[]; y2: number[]; d: number[]; c: number[] };
type Geo = { xs: number[]; ys: number[]; n: number; ax: number; ay: number; rx: Float32Array; ry: Float32Array; lo: number; hi: number; box: [number, number, number, number] };

export type ModelState = {
  /** target height 0..1 and colour of each district */
  h: number[];
  col: string[];
  sel: number;
  on: Record<Layer, boolean>;
  labels: string[];
};

const INK = "#13243F", GROUND = "#E3E9E7", FADE = "#F4F7F6";
const NB = 44, TILT = 0.52;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function mix(a: string, b: string, f: number) {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, "0")).join("");
}
function inPoly(x: number, y: number, xs: ArrayLike<number>, ys: ArrayLike<number>, n: number) {
  let c = false;
  for (let i = 0, j = n - 1; i < n; j = i++) if ((ys[i] > y) !== (ys[j] > y) && x < ((xs[j] - xs[i]) * (y - ys[i])) / (ys[j] - ys[i]) + xs[i]) c = !c;
  return c;
}
/** The part of a polygon with y <= c (below) or y >= c. */
function clipY(xs: ArrayLike<number>, ys: ArrayLike<number>, c: number, below: boolean): [number[], number[]] {
  const ox: number[] = [], oy: number[] = [], n = xs.length;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1, y1 = ys[i], y2 = ys[j];
    const in1 = below ? y1 <= c : y1 >= c, in2 = below ? y2 <= c : y2 >= c;
    if (in1) { ox.push(xs[i]); oy.push(y1); }
    if (in1 !== in2) { ox.push(xs[i] + ((c - y1) / (y2 - y1)) * (xs[j] - xs[i])); oy.push(c); }
  }
  return [ox, oy];
}

export class DistrictModel {
  private ctx: CanvasRenderingContext2D;
  private G: Geo[];
  private R = 1; private cx = 0; private cy = 0;
  private OV: Partial<Record<Layer | "subs", Pts>> = {};
  private power: Power | null = null;
  private w = 0; private h = 0; private dpr = 1; private Hmax = 110;
  private rot = -0.42;
  private hc: number[]; private ht: number[];
  private sx: Float32Array[]; private sy: Float32Array[];
  private hover = -1;
  private raf = 0;
  private drag: { x0: number; y0: number; rot: number; moved: boolean } | null = null;
  private st: ModelState;
  private ro: ResizeObserver;
  private off: Array<() => void> = [];
  /** while set, the model moves the year itself and reports it */
  private player: { t0: number; y: number; end: number; speed: number; tick: (y: number) => void; done: () => void } | null = null;

  constructor(private cv: HTMLCanvasElement, private c: Census, st: ModelState,
    private cb: { hover: (d: number, x: number, y: number) => void; pick: (d: number) => void }) {
    this.ctx = cv.getContext("2d")!;
    this.st = st;
    const P = c.proj, cx = P.width / 2, cy = P.height / 2;
    let far = 1;
    this.G = c.districts.map(d => {
      const ring = d.poly.slice();
      const a = ring[0], b = ring[ring.length - 1];
      if (a[0] === b[0] && a[1] === b[1]) ring.pop();
      let area = 0;
      for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; }
      if (area < 0) ring.reverse(); // counter-clockwise: the outward normal of an edge (dx, dy) is (dy, -dx)
      const xs = ring.map(p => p[0] - cx), ys = ring.map(p => p[1] - cy);
      for (let i = 0; i < xs.length; i++) far = Math.max(far, Math.hypot(xs[i], ys[i]));
      return { xs, ys, n: xs.length, ax: d.at[0] - cx, ay: d.at[1] - cy, rx: new Float32Array(xs.length), ry: new Float32Array(xs.length), lo: 0, hi: 0,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
    this.R = far; this.cx = cx; this.cy = cy;
    this.hc = this.G.map(() => 0); this.ht = this.G.map(() => 0);
    this.sx = this.G.map(g => new Float32Array(g.n)); this.sy = this.G.map(g => new Float32Array(g.n));
    const pts = (a: number[] | undefined): Pts => {
      const n = a ? (a.length / 3) | 0 : 0, o = { n, x: new Float32Array(n), y: new Float32Array(n), d: new Int8Array(n) };
      for (let i = 0; i < n; i++) { o.x[i] = a![i * 3] - cx; o.y[i] = a![i * 3 + 1] - cy; o.d[i] = a![i * 3 + 2]; }
      return o;
    };
    const O = c.overlay;
    this.OV = { school: pts(O.school), kindergarten: pts(O.kindergarten), clinic: pts(O.clinic), subs: pts(O.subs), parking: pts(O.parking), metro: pts(O.metro) };
    if (O.power) {
      const p: Power = { n: 0, x1: [], y1: [], x2: [], y2: [], d: [], c: [] };
      for (const ln of O.power) for (let i = 2; i + 3 < ln.length; i += 2) {
        const ax = ln[i] - cx, ay = ln[i + 1] - cy, bx = ln[i + 2] - cx, by = ln[i + 3] - cy;
        p.x1.push(ax); p.y1.push(ay); p.x2.push(bx); p.y2.push(by); p.c.push(ln[0]); p.d.push(this.districtAt((ax + bx) / 2, (ay + by) / 2));
      }
      p.n = p.x1.length;
      this.power = p;
    }
    this.targets(true);
    this.wire();
    this.ro = new ResizeObserver(() => { this.w = 0; this.invalidate(); });
    this.ro.observe(cv.parentElement!);
  }

  /** Points of a user's file in model coordinates; returns the district of each (-1 outside the city). */
  setUpload(lonlat: Array<[number, number]> | null) {
    if (!lonlat) { this.OV.up = undefined; this.invalidate(); return null; }
    const P = this.c.proj, n = lonlat.length, o: Pts = { n, x: new Float32Array(n), y: new Float32Array(n), d: new Int8Array(n) };
    for (let i = 0; i < n; i++) {
      const x = (lonlat[i][0] - P.w) * P.kx - this.cx, y = (lonlat[i][1] - P.s) * P.ky - this.cy;
      o.x[i] = x; o.y[i] = y; o.d[i] = this.districtAt(x, y);
    }
    this.OV.up = o;
    this.invalidate();
    return o.d;
  }

  set(st: ModelState, snap = false) {
    this.st = st;
    this.targets(snap);
    this.invalidate();
  }

  /** Move through the years: `tick` gets the fractional year on every frame, `done` once at the end. */
  play(from: number, end: number, tick: (y: number) => void, done: () => void) {
    this.player = { t0: 0, y: from, end, speed: 1.8, tick, done };
    this.invalidate();
  }
  stop() { this.player = null; }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.player = null;
    this.ro.disconnect();
    for (const f of this.off) f();
  }

  private districtAt(x: number, y: number) {
    for (let d = 0; d < this.G.length; d++) {
      const g = this.G[d], b = g.box;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly(x, y, g.xs, g.ys, g.n)) return d;
    }
    return -1;
  }

  private targets(snap: boolean) {
    for (let i = 0; i < this.G.length; i++) {
      this.ht[i] = this.st.h[i] > 0 ? Math.max(2, this.st.h[i] * this.Hmax) : 0;
      if (snap) this.hc[i] = this.ht[i];
    }
  }

  private wire() {
    const cv = this.cv;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      cv.addEventListener(type, fn as EventListener);
      this.off.push(() => cv.removeEventListener(type, fn as EventListener));
    };
    on("pointerdown", e => { this.drag = { x0: e.clientX, y0: e.clientY, rot: this.rot, moved: false }; cv.setPointerCapture(e.pointerId); });
    on("pointermove", e => {
      const g = this.drag;
      if (g) {
        if (Math.abs(e.clientX - g.x0) + Math.abs(e.clientY - g.y0) > 4) { g.moved = true; cv.classList.add("is-drag"); this.cb.hover(-1, 0, 0); }
        if (g.moved) { this.rot = g.rot + (e.clientX - g.x0) * 0.008; this.invalidate(); }
        return;
      }
      const r = cv.getBoundingClientRect(), d = this.pick(e.clientX - r.left, e.clientY - r.top);
      if (d !== this.hover) { this.hover = d; this.invalidate(); }
      this.cb.hover(d, e.clientX, e.clientY);
    });
    const up = (e: PointerEvent) => {
      const g = this.drag;
      this.drag = null;
      cv.classList.remove("is-drag");
      if (g && !g.moved && e.type === "pointerup") {
        const r = cv.getBoundingClientRect(), d = this.pick(e.clientX - r.left, e.clientY - r.top);
        if (d >= 0) this.cb.pick(d);
      }
    };
    on("pointerup", up);
    on("pointercancel", up);
    on("pointerleave", () => { if (this.hover >= 0) { this.hover = -1; this.invalidate(); } this.cb.hover(-1, 0, 0); });
  }

  private size() {
    const box = this.cv.parentElement!, w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    const hm = Math.min(120, h * 0.27);
    if (hm !== this.Hmax) { this.Hmax = hm; this.targets(true); }
    this.w = w; this.h = h; this.dpr = dpr;
    return true;
  }

  private invalidate() { if (!this.raf) this.raf = requestAnimationFrame(ts => this.frame(ts)); }

  private frame(ts: number) {
    this.raf = 0;
    if (!this.w && !this.size()) return;
    let again = false;
    const p = this.player;
    if (p) {
      const dt = p.t0 ? Math.min(0.06, (ts - p.t0) / 1000) : 0;
      p.t0 = ts;
      p.y = Math.min(p.end, p.y + dt * p.speed);
      p.tick(p.y);           // the owner answers with set(…, true)
      if (p.y >= p.end) { this.player = null; p.done(); } else again = true;
    } else {
      for (let i = 0; i < this.hc.length; i++) {
        const dl = this.ht[i] - this.hc[i];
        if (Math.abs(dl) > 0.4) { this.hc[i] += dl * 0.24; again = true; } else this.hc[i] = this.ht[i];
      }
    }
    this.paint();
    if (again) this.invalidate();
  }

  // Painter's order that holds for any shapes: the ground is cut into depth bands drawn far to near; inside a band
  // the walls go first and the tops follow from low to high (a higher flat face can hide a lower one, never the reverse).
  private paint() {
    const { ctx, w, h, dpr, G, R, Hmax: Hm, st } = this;
    const cs = Math.cos(this.rot), sn = Math.sin(this.rot);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = Math.min((w - 36) / (2 * R), (h - Hm - 34) / (2 * R * TILT));
    const ox = w / 2, oy = (h - (2 * R * TILT * s + Hm)) / 2 + Hm + R * TILT * s;
    const SX = (x: number) => ox + s * x, SY = (y: number) => oy - s * TILT * y;
    const col = (d: number) => (st.sel >= 0 && st.sel !== d ? mix(st.col[d], FADE, 0.6) : st.col[d]);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    G.forEach((g, d) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < g.n; i++) {
        const x = g.xs[i] * cs - g.ys[i] * sn, y = g.xs[i] * sn + g.ys[i] * cs;
        g.rx[i] = x; g.ry[i] = y; lo = Math.min(lo, y); hi = Math.max(hi, y);
        this.sx[d][i] = SX(x); this.sy[d][i] = SY(y);
      }
      g.lo = lo; g.hi = hi;
      for (let i = 0; i < g.n; i++) if (i) ctx.lineTo(this.sx[d][i], this.sy[d][i] + 2); else ctx.moveTo(this.sx[d][i], this.sy[d][i] + 2);
      ctx.closePath();
    });
    ctx.fillStyle = GROUND; ctx.fill();

    // overlays sorted into the depth bands
    const dB = (2 * R) / NB, band = (y: number) => clamp(Math.floor((R - y) / dB), 0, NB - 1);
    const kinds = (["parking", "school", "kindergarten", "clinic", "metro", "up"] as const).filter(k => st.on[k] && this.OV[k]?.n);
    const bk: Partial<Record<(typeof kinds)[number] | "subs", number[][]>> = {};
    const sortIn = (k: (typeof kinds)[number] | "subs") => {
      const o = this.OV[k]!, b = (bk[k] = Array.from({ length: NB }, () => [] as number[]));
      for (let i = 0; i < o.n; i++) b[band(o.x[i] * sn + o.y[i] * cs)].push(i);
    };
    kinds.forEach(sortIn);
    if (st.on.power && this.OV.subs?.n) sortIn("subs");
    let pwr: number[][] | null = null;
    const P = this.power;
    if (st.on.power && P) {
      pwr = Array.from({ length: NB }, () => []);
      for (let i = 0; i < P.n; i++) pwr[band(((P.x1[i] + P.x2[i]) / 2) * sn + ((P.y1[i] + P.y2[i]) / 2) * cs)].push(i);
    }
    const hOf = (d: number) => (d >= 0 ? this.hc[d] : 0);

    for (let b = 0; b < NB; b++) {
      const hi = R - b * dB, lo = hi - dB;
      const pieces: Array<{ d: number; px: ArrayLike<number>; py: ArrayLike<number>; n: number; hp: number }> = [];
      for (let d = 0; d < G.length; d++) {
        const g = G[d];
        if (g.lo >= hi || g.hi <= lo) continue;
        let px: ArrayLike<number> = g.rx, py: ArrayLike<number> = g.ry;
        if (g.hi > hi) [px, py] = clipY(px, py, hi, true);
        if (g.lo < lo && px.length) [px, py] = clipY(px, py, lo, false);
        if (px.length > 2) pieces.push({ d, px, py, n: px.length, hp: this.hc[d] });
      }
      // walls: only the edges of the real outline that face the viewer (they run left to right on a counter-clockwise ring)
      for (const p of pieces) {
        if (p.hp < 0.6) continue;
        for (let side = 0; side < 2; side++) {
          ctx.beginPath();
          let any = false;
          for (let i = 0; i < p.n; i++) {
            const j = i + 1 === p.n ? 0 : i + 1, x1 = p.px[i], y1 = p.py[i], x2 = p.px[j], y2 = p.py[j];
            if (x2 - x1 <= 1e-4 || (y1 === hi && y2 === hi) || (y1 === lo && y2 === lo) || (y2 - y1 < 0 ? 0 : 1) !== side) continue;
            const X1 = SX(x1), Y1 = SY(y1), X2 = SX(x2), Y2 = SY(y2);
            ctx.moveTo(X1, Y1); ctx.lineTo(X2, Y2); ctx.lineTo(X2, Y2 - p.hp); ctx.lineTo(X1, Y1 - p.hp); ctx.closePath();
            any = true;
          }
          if (any) { const c = mix(col(p.d), INK, side ? 0.2 : 0.34); ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 0.8; ctx.fill(); ctx.stroke(); }
        }
      }
      pieces.sort((a, c) => a.hp - c.hp);
      for (const p of pieces) {
        const c = col(p.d);
        ctx.beginPath();
        for (let i = 0; i < p.n; i++) { const X = SX(p.px[i]), Y = SY(p.py[i]) - p.hp; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
        ctx.closePath();
        ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i < p.n; i++) {
          const j = i + 1 === p.n ? 0 : i + 1;
          if ((p.py[i] === hi && p.py[j] === hi) || (p.py[i] === lo && p.py[j] === lo)) continue;
          ctx.moveTo(SX(p.px[i]), SY(p.py[i]) - p.hp); ctx.lineTo(SX(p.px[j]), SY(p.py[j]) - p.hp);
        }
        const sel = p.d === st.sel, hov = p.d === this.hover;
        ctx.strokeStyle = sel ? INK : hov ? "#4A5A70" : "rgba(255,255,255,.95)";
        ctx.lineWidth = sel ? 1.8 : hov ? 1.3 : 1;
        ctx.stroke();
      }
      // what stands on the tops of this band
      if (pwr && P && pwr[b].length) {
        for (const wd of [1, 1.9]) {
          ctx.beginPath();
          let any = false;
          for (const i of pwr[b]) {
            if ((P.c[i] < 2 ? 1.9 : 1) !== wd) continue;
            const hh = hOf(P.d[i]);
            ctx.moveTo(SX(P.x1[i] * cs - P.y1[i] * sn), SY(P.x1[i] * sn + P.y1[i] * cs) - hh);
            ctx.lineTo(SX(P.x2[i] * cs - P.y2[i] * sn), SY(P.x2[i] * sn + P.y2[i] * cs) - hh);
            any = true;
          }
          if (any) { ctx.strokeStyle = "rgba(19,36,63,.82)"; ctx.lineWidth = wd; ctx.stroke(); }
        }
      }
      const subs = bk.subs?.[b];
      if (subs?.length) {
        const o = this.OV.subs!;
        ctx.fillStyle = INK;
        ctx.beginPath();
        for (const i of subs) { const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]); ctx.rect(X - 2, Y - 2, 4, 4); }
        ctx.fill();
      }
      for (const k of kinds) {
        const list = bk[k]![b];
        if (!list.length) continue;
        const o = this.OV[k]!, many = o.n > 4000, r = k === "parking" ? 1.5 : k === "metro" ? 3.2 : 2.5;
        ctx.beginPath();
        for (const i of list) {
          const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]);
          if (k === "up") {
            if (many) ctx.rect(X - 1.2, Y - 1.2, 2.4, 2.4);
            else { ctx.moveTo(X, Y - 4); ctx.lineTo(X + 4, Y); ctx.lineTo(X, Y + 4); ctx.lineTo(X - 4, Y); ctx.closePath(); }
          } else { ctx.moveTo(X + r, Y); ctx.arc(X, Y, r, 0, Math.PI * 2); }
        }
        if (k === "parking") { ctx.fillStyle = "rgba(107,119,135,.75)"; ctx.fill(); continue; }
        if (!(k === "up" && many)) { ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 1.6; ctx.stroke(); }
        ctx.fillStyle = LAYER_COLOR[k]; ctx.fill();
        if (k === "metro") {
          ctx.beginPath();
          for (const i of list) { const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]); ctx.moveTo(X + 1.2, Y); ctx.arc(X, Y, 1.2, 0, Math.PI * 2); }
          ctx.fillStyle = "#fff"; ctx.fill();
        }
      }
    }
    // names
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.fillStyle = INK;
    const font = getComputedStyle(this.cv).fontFamily || "system-ui, sans-serif", small = w < 560;
    G.forEach((g, d) => {
      const X = SX(g.ax * cs - g.ay * sn), Y = SY(g.ax * sn + g.ay * cs) - this.hc[d];
      ctx.font = `${d === st.sel ? 700 : 600} ${small ? 10 : 11.5}px ${font}`;
      ctx.globalAlpha = st.sel >= 0 && st.sel !== d ? 0.55 : 1;
      ctx.strokeText(st.labels[d], X, Y); ctx.fillText(st.labels[d], X, Y);
    });
    ctx.globalAlpha = 1;
  }

  /** The district whose top is under the pointer: of the tops that hold the point, the highest is the visible one. */
  private pick(x: number, y: number) {
    let best = -1, bh = -1;
    for (let d = 0; d < this.G.length; d++) if (this.hc[d] > bh && inPoly(x, y + this.hc[d], this.sx[d], this.sy[d], this.G[d].n)) { best = d; bh = this.hc[d]; }
    return best;
  }
}
