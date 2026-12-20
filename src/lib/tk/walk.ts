// Walking over the street network of Tashkent, in the browser. The graph joins the city streets with OSM footways,
// paths and courtyard service roads; it is stored as CSR arrays: nodes in microdegrees, offsets, neighbours,
// lengths in decimetres.
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { metres, TK, type TkSite } from "./data";

type LL = [number, number];
export type Graph = {
  n: number; ll: Int32Array; off: Uint32Array; nbr: Uint32Array; w: Uint16Array;
  idx: { x0: number; y0: number; C: number; nx: number; ny: number; start: Uint32Array; items: Uint32Array };
};
const SNAP_SITE = 150; // a facility farther than this from any street is left out

let graphPromise: Promise<Graph> | null = null;
export function loadGraph(): Promise<Graph> {
  graphPromise ||= (async () => {
    const bin = async <T,>(f: string, make: (b: ArrayBuffer) => T) => {
      const r = await fetch(TK + f);
      if (!r.ok) throw new Error(f + " " + r.status);
      return make(await r.arrayBuffer());
    };
    const [ll, off, nbr, w] = await Promise.all([
      bin("graph_nodes.bin", b => new Int32Array(b)), bin("graph_off.bin", b => new Uint32Array(b)),
      bin("graph_nbr.bin", b => new Uint32Array(b)), bin("graph_w.bin", b => new Uint16Array(b)),
    ]);
    const n = ll.length / 2;
    // lattice index for "nearest street node": cells of 0.002° ≈ 170 × 220 m
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = ll[2 * i], y = ll[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const C = 2000, nx = Math.floor((x1 - x0) / C) + 1, ny = Math.floor((y1 - y0) / C) + 1;
    const start = new Uint32Array(nx * ny + 1), cellOf = new Uint32Array(n);
    for (let i = 0; i < n; i++) { const c = Math.floor((ll[2 * i] - x0) / C) + nx * Math.floor((ll[2 * i + 1] - y0) / C); cellOf[i] = c; start[c + 1]++; }
    for (let c = 0; c < nx * ny; c++) start[c + 1] += start[c];
    const fill = start.slice(0, nx * ny), items = new Uint32Array(n);
    for (let i = 0; i < n; i++) items[fill[cellOf[i]]++] = i;
    return { n, ll, off, nbr, w, idx: { x0, y0, C, nx, ny, start, items } };
  })();
  graphPromise.catch(() => { graphPromise = null; });
  return graphPromise;
}
const nodeLL = (G: Graph, i: number): LL => [G.ll[2 * i] / 1e6, G.ll[2 * i + 1] / 1e6];

export function nearestNode(G: Graph, p: LL) {
  const { x0, y0, C, nx, ny, start, items } = G.idx;
  const cx = Math.floor((p[0] * 1e6 - x0) / C), cy = Math.floor((p[1] * 1e6 - y0) / C);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= 6; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      if (y < 0 || y >= ny) continue;
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || x >= nx || Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
        for (let k = start[x + nx * y]; k < start[x + nx * y + 1]; k++) { const i = items[k], d = metres(p, nodeLL(G, i)); if (d < bd) { bd = d; best = i; } }
      }
    }
    if (best >= 0 && bd <= r * 165) break; // nothing in a farther ring can be closer
  }
  return { i: best, d: bd };
}

export type Reach = { dist: Float32Array; prev: Int32Array; seen: number[] };
/** binary-heap Dijkstra from one node, stopping at `cap` metres; prev[] lets a route be traced back */
export function reach(G: Graph, src: number, cap: number): Reach {
  const dist = new Float32Array(G.n).fill(Infinity), prev = new Int32Array(G.n).fill(-1), seen: number[] = [];
  const hd: number[] = [0], hn: number[] = [src];
  dist[src] = 0;
  const push = (d: number, v: number) => {
    let i = hd.length; hd.push(d); hn.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hn[i] = hn[p]; i = p; }
    hd[i] = d; hn[i] = v;
  };
  const pop = (): [number, number] => {
    const top: [number, number] = [hd[0], hn[0]];
    const ld = hd.pop()!, lv = hn.pop()!;
    const n = hd.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i, md = ld;
        if (l < n && hd[l] < md) { m = l; md = hd[l]; }
        if (r < n && hd[r] < md) { m = r; }
        if (m === i) break;
        hd[i] = hd[m]; hn[i] = hn[m]; i = m;
      }
      hd[i] = ld; hn[i] = lv;
    }
    return top;
  };
  const { off, nbr, w } = G;
  while (hd.length) {
    const [d, u] = pop(); if (d > dist[u]) continue;
    seen.push(u);
    for (let k = off[u]; k < off[u + 1]; k++) {
      const v = nbr[k], nd = Math.fround(d + w[k] / 10);
      if (nd < dist[v] && nd <= cap) { dist[v] = nd; prev[v] = u; push(nd, v); }
    }
  }
  return { dist, prev, seen };
}

function quad(p: LL, q: LL, half: number, props: Record<string, unknown>): Feature<Polygon> {
  const mLon = 1 / (111320 * Math.cos(p[1] * Math.PI / 180)), mLat = 1 / 111320;
  const dx = (q[0] - p[0]) / mLon, dy = (q[1] - p[1]) / mLat, L = Math.hypot(dx, dy) || 1;
  const ox = -dy / L * half * mLon, oy = dx / L * half * mLat;
  return { type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [[[p[0] + ox, p[1] + oy], [q[0] + ox, q[1] + oy], [q[0] - ox, q[1] - oy], [p[0] - ox, p[1] - oy], [p[0] + ox, p[1] + oy]]] } };
}

const bandOf = (d: number) => (d <= 400 ? 0 : d <= 800 ? 1 : 2);
/** street pieces reached from a point within 15 minutes, as thin quads with the 5/10/15-minute band */
export function reachQuads(G: Graph, R: Reach, halfWidth = 4): FeatureCollection<Polygon> {
  const feats: Feature<Polygon>[] = [], { dist } = R;
  for (const u of R.seen) {
    for (let k = G.off[u]; k < G.off[u + 1]; k++) {
      const v = G.nbr[k]; if (v < u || !(dist[v] < Infinity)) continue;
      feats.push(quad(nodeLL(G, u), nodeLL(G, v), halfWidth, { band: bandOf(Math.max(dist[u], dist[v])) }));
    }
  }
  return { type: "FeatureCollection", features: feats };
}

const siteNodes = new WeakMap<TkSite, { i: number; d: number }>();
const siteNode = (G: Graph, s: TkSite) => { let n = siteNodes.get(s); if (!n) { n = nearestNode(G, [s.lon, s.lat]); siteNodes.set(s, n); } return n; };
const near = (s: TkSite, c: LL, r: number) => Math.abs(s.lat - c[1]) * 111320 <= r && Math.abs(s.lon - c[0]) * 111320 * Math.cos(c[1] * Math.PI / 180) <= r;

export type Route = { site: TkSite; d: number; line: LL[] };
/** nearest school, kindergarten and clinic by the street network, with the route to each (from `c` to the facility) */
export function nearestByKind(G: Graph, R: Reach, sites: TkSite[], c: LL, cap: number): Partial<Record<TkSite["k"], Route>> {
  const best: Partial<Record<TkSite["k"], { site: TkSite; d: number; node: number }>> = {};
  for (const s of sites) {
    if (!near(s, c, cap)) continue;
    const sn = siteNode(G, s); if (sn.i < 0 || sn.d > SNAP_SITE) continue;
    const d = R.dist[sn.i] + sn.d; if (!(d < Infinity)) continue;
    const b = best[s.k];
    if (!b || d < b.d) best[s.k] = { site: s, d, node: sn.i };
  }
  const out: Partial<Record<TkSite["k"], Route>> = {};
  for (const [k, b] of Object.entries(best) as [TkSite["k"], { site: TkSite; d: number; node: number }][]) {
    const line: LL[] = [[b.site.lon, b.site.lat]];
    for (let u = b.node; u >= 0; u = R.prev[u]) line.push(nodeLL(G, u));
    out[k] = { site: b.site, d: b.d, line: line.reverse() };
  }
  return out;
}
/** routes as quads; `share` (0..1) keeps only the first part of each, to draw them step by step */
export function routeQuads(routes: Partial<Record<string, Route>>, share = 1, halfWidth = 3.5): FeatureCollection<Polygon> {
  const feats: Feature<Polygon>[] = [];
  for (const [k, b] of Object.entries(routes)) {
    if (!b) continue;
    const n = Math.max(1, Math.round((b.line.length - 1) * share));
    for (let i = 0; i < n && i + 1 < b.line.length; i++) feats.push(quad(b.line[i], b.line[i + 1], halfWidth, { k }));
  }
  return { type: "FeatureCollection", features: feats };
}

/** routes from a point to the nearest school, kindergarten and clinic; null when no street is within 300 m */
export async function routesFrom(c: LL, sites: TkSite[]) {
  const G = await loadGraph();
  const s = nearestNode(G, c);
  if (s.i < 0 || s.d > 300) return null;
  const R = reach(G, s.i, 2400);
  const routes = nearestByKind(G, R, sites, c, 2800);
  for (const b of Object.values(routes)) { if (!b) continue; b.d += s.d; b.line.unshift(c); }
  return routes;
}
/** the streets within 5, 10 and 15 minutes of a facility */
export async function catchmentOf(c: LL, snap = 150) {
  const G = await loadGraph();
  const sn = nearestNode(G, c);
  if (sn.i < 0 || sn.d > snap) return null;
  const extra = Math.min(sn.d, 150);
  const R = reach(G, sn.i, 1200 - extra);
  for (const u of R.seen) R.dist[u] += extra;
  return reachQuads(G, R, 4);
}
