/*
 * The new-housing simulator: geometry around the plot and the electric-load norm.
 * The demand formulas live in components/Analytics.tsx (NewHousing), next to the inputs.
 */
import type { Geometry, Polygon, Position } from "geojson";
import type { Lang } from "./types";

export type LngLat = [number, number];

/** Facilities within this distance of the plot count as "nearby". */
export const PLOT_KM = 1.5;

/** Great-circle distance in km. */
export function km(a: LngLat, b: LngLat): number {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLng = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A circle of radius rKm around c, as a polygon for the map. */
export function circle(c: LngLat, rKm: number, n = 72): Polygon {
  const ring: LngLat[] = [];
  const dLat = rKm / 111.32;
  const dLng = rKm / (111.32 * Math.cos((c[1] * Math.PI) / 180));
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    ring.push([c[0] + dLng * Math.cos(a), c[1] + dLat * Math.sin(a)]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

/** Is the point inside a polygon or multipolygon (ray casting, holes respected)? */
export function contains(g: Geometry, p: LngLat): boolean {
  const inRing = (ring: Position[]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const inPoly = (rings: Position[][]) => rings.length > 0 && inRing(rings[0]) && !rings.slice(1).some(inRing);
  if (g.type === "Polygon") return inPoly(g.coordinates);
  if (g.type === "MultiPolygon") return g.coordinates.some(inPoly);
  return false;
}

export type Stove = "gas" | "electric";

/**
 * Specific design load of flats, kW per flat, by the number of flats in the building:
 * ShNQ 2.04.17-2019 "Electrical equipment of residential and public buildings" (Ministry of
 * Construction of Uzbekistan, in force since 04.01.2020), table 2, row 1 (natural-gas stoves)
 * and row 3 (electric stoves up to 8 kW). Flats without air conditioners; the table gives
 * separate rows for flats with them, by climate zone. Building-wide loads, electric heating
 * and water heaters are not included (note 6). Between rows the norm says to interpolate
 * (note 2); the table ends at 1 000 flats, and above it the last value is used.
 * Rows: [flats, gas stoves, electric stoves].
 */
export const POWER_NORM: { rows: Array<[number, number, number]>; doc: Record<Lang, string>; url: string; last: number } = {
  doc: { ru: "ШНҚ 2.04.17-2019, табл. 2", uz: "ShNQ 2.04.17-2019, 2-jadval", en: "ShNQ 2.04.17-2019, table 2" },
  url: "https://gov.uz/oz/mc/pages/shaharsozlik-normalari-va-qoidalari",
  last: 1000,
  rows: [
    [3, 3, 7], [6, 2.3, 3.5], [9, 1.75, 2.8], [12, 1.45, 2.4], [15, 1.3, 2.15], [18, 1.15, 2], [24, 1, 1.8],
    [40, 0.8, 1.5], [60, 0.7, 1.3], [100, 0.6, 1.15], [200, 0.5, 1], [400, 0.45, 0.9], [600, 0.43, 0.85], [1000, 0.4, 0.8],
  ],
};

export function kwPerFlat(flats: number, stove: Stove): number | null {
  const rows = POWER_NORM.rows;
  if (!rows.length || flats <= 0) return null;
  const col = stove === "gas" ? 1 : 2;
  if (flats <= rows[0][0]) return rows[0][col];
  for (let i = 1; i < rows.length; i++) {
    const [n1] = rows[i - 1], [n2] = rows[i];
    if (flats <= n2) {
      const t = (flats - n1) / (n2 - n1);
      return rows[i - 1][col] + t * (rows[i][col] - rows[i - 1][col]);
    }
  }
  return rows[rows.length - 1][col];
}
