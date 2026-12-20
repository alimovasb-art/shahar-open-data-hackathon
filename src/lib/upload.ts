// A user's own file: GeoJSON, or a CSV table with latitude and longitude columns.
// The file is read in the browser and is not sent anywhere.
import type { Feature, FeatureCollection, Geometry, GeoJsonProperties, Position } from "geojson";

const MAX_BYTES = 20e6, MAX_FEATURES = 50_000, MAX_PROPS = 16, MAX_TEXT = 200;
const LAT = /^(lat|latitude|y|широта|shirota|kenglik)$/i;
const LON = /^(lon|lng|long|longitude|x|долгота|dolgota|uzunlik|uzoqlik)$/i;
type Kind = "point" | "line" | "polygon";
const KIND: Record<string, Kind> = { Point: "point", MultiPoint: "point", LineString: "line", MultiLineString: "line", Polygon: "polygon", MultiPolygon: "polygon" };
type Simple = Exclude<Geometry, GeoJSON.GeometryCollection>;

export type UploadError = "empty" | "format" | "nocoords" | "toobig";
export type Upload = {
  fc: FeatureCollection<Simple, Record<string, string | number | boolean>>;
  name: string;
  n: number;
  kinds: Record<Kind, number>;
  bbox: [number, number, number, number];
  fields: string[];
};

export class UploadFailed extends Error {
  constructor(public code: UploadError) { super(code); }
}

const okPos = (p: unknown): p is Position =>
  Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

/** Every position of a geometry, whatever its nesting. */
export function eachPos(c: unknown, fn: (p: Position) => void) {
  if (!Array.isArray(c)) return;
  if (typeof c[0] === "number") fn(c as Position);
  else for (const x of c) eachPos(x, fn);
}

function cleanProps(src: GeoJsonProperties) {
  const out: Record<string, string | number | boolean> = {};
  let k = 0;
  if (src && typeof src === "object") for (const key of Object.keys(src)) {
    const v = src[key];
    if (v == null || typeof v === "object") continue;
    out[key.slice(0, 40)] = typeof v === "string" ? v.slice(0, MAX_TEXT) : v;
    if (++k >= MAX_PROPS) break;
  }
  return out;
}

function fromGeoJSON(text: string): Upload["fc"]["features"] {
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new UploadFailed("format"); }
  const feats: Upload["fc"]["features"] = [];
  let projected = 0;
  const addGeom = (g: Geometry | null | undefined, props: GeoJsonProperties) => {
    if (!g || typeof g !== "object") return;
    if (g.type === "GeometryCollection") { for (const x of g.geometries ?? []) addGeom(x, props); return; }
    if (!KIND[g.type] || !Array.isArray(g.coordinates)) return;
    let good = true, any = false;
    eachPos(g.coordinates, p => {
      any = true;
      if (!okPos(p)) { good = false; if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) projected++; }
    });
    if (good && any) feats.push({ type: "Feature", properties: cleanProps(props), geometry: { type: g.type, coordinates: g.coordinates } as Simple });
  };
  const add = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const y of x) add(y); return; }
    const o = x as { type?: string; features?: unknown[]; geometry?: Geometry; properties?: GeoJsonProperties };
    if (o.type === "FeatureCollection") { for (const f of o.features ?? []) add(f); return; }
    if (o.type === "Feature") { addGeom(o.geometry, o.properties ?? null); return; }
    addGeom(x as Geometry, null);
  };
  add(j);
  if (!feats.length) throw new UploadFailed(projected ? "nocoords" : "empty");
  return feats;
}

/** One CSV line into cells; quotes may hold the delimiter and doubled quotes. */
function splitLine(line: string, d: string) {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function fromCSV(text: string): Upload["fc"]["features"] {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new UploadFailed("format");
  const head = lines[0];
  const d = [";", "\t", ","].map(c => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const cols = splitLine(head, d), iLat = cols.findIndex(c => LAT.test(c)), iLon = cols.findIndex(c => LON.test(c));
  if (iLat < 0 || iLon < 0) throw new UploadFailed("nocoords");
  // with ";" or tab between cells the decimal mark may be a comma
  const num = (s: string) => Number(d === "," ? s : s.replace(",", "."));
  const feats: Upload["fc"]["features"] = [];
  for (let r = 1; r < lines.length; r++) {
    const cells = splitLine(lines[r], d), p = [num(cells[iLon] ?? ""), num(cells[iLat] ?? "")];
    if (!cells[iLon] || !cells[iLat] || !okPos(p)) continue;
    const props: Record<string, string | number> = {};
    cols.forEach((c, i) => {
      if (i === iLat || i === iLon || !c || cells[i] == null || cells[i] === "") return;
      const n = num(cells[i]);
      props[c] = Number.isFinite(n) && /^-?[\d.,]+$/.test(cells[i]) ? n : cells[i];
    });
    feats.push({ type: "Feature", properties: cleanProps(props), geometry: { type: "Point", coordinates: p } });
  }
  if (!feats.length) throw new UploadFailed("nocoords");
  return feats;
}

/** Text of a file → features in WGS 84 with a short description of what is inside. */
export function parseGeoText(text: string, fileName = ""): Upload {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) throw new UploadFailed("empty");
  const feats = body[0] === "{" || body[0] === "[" ? fromGeoJSON(body) : fromCSV(body);
  if (feats.length > MAX_FEATURES) throw new UploadFailed("toobig");
  const kinds: Record<Kind, number> = { point: 0, line: 0, polygon: 0 };
  const bbox: Upload["bbox"] = [180, 90, -180, -90], fields: string[] = [];
  feats.forEach((f, i) => {
    f.id = i;
    kinds[KIND[f.geometry.type]]++;
    eachPos(f.geometry.coordinates, p => {
      if (p[0] < bbox[0]) bbox[0] = p[0];
      if (p[1] < bbox[1]) bbox[1] = p[1];
      if (p[0] > bbox[2]) bbox[2] = p[0];
      if (p[1] > bbox[3]) bbox[3] = p[1];
    });
    if (i < 50) for (const k of Object.keys(f.properties)) if (!fields.includes(k)) fields.push(k);
  });
  const name = (fileName.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "").slice(0, 60);
  return { fc: { type: "FeatureCollection", features: feats }, name, n: feats.length, kinds, bbox, fields };
}

export async function readGeoFile(file: File): Promise<Upload> {
  if (file.size > MAX_BYTES) throw new UploadFailed("toobig");
  return parseGeoText(await file.text(), file.name);
}

/** A representative point: the point itself, the middle vertex of a line, the mean of the outer ring. */
export function anchorOf(f: Feature<Simple>): Position {
  const g = f.geometry;
  switch (g.type) {
    case "Point": return g.coordinates;
    case "MultiPoint": return g.coordinates[0];
    case "LineString": return g.coordinates[g.coordinates.length >> 1];
    case "MultiLineString": return g.coordinates[0][g.coordinates[0].length >> 1];
    default: {
      const ring = g.type === "Polygon" ? g.coordinates[0] : g.coordinates[0][0];
      let x = 0, y = 0;
      for (const p of ring) { x += p[0]; y += p[1]; }
      return [x / ring.length, y / ring.length];
    }
  }
}
