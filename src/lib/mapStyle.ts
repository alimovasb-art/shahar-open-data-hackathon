import type { StyleSpecification, ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Lang, PoiKind } from "./types";

export const BASEMAP_URL = "https://tiles.openfreemap.org/styles/liberty";

// Kind colours: dome turquoise, ochre, lapis blue, madder. Each marker also carries its own glyph,
// so identity never depends on colour alone.
export const KIND_COLOR: Record<PoiKind, string> = {
  school: "#008C7E",
  kindergarten: "#C8862A",
  clinic: "#2F5D9E",
  hospital: "#A63D2A",
};

// Population growth per year → one warm sequential ramp (light → dark)
// Breaks near the quintiles of district growth 2021–2026 (median 1.97%), so the map is not one colour.
export const GROWTH_STEPS = [0.015, 0.019, 0.022, 0.025];
export const GROWTH_COLORS = ["#F5EEDC", "#EFD5A4", "#E2A867", "#C9713A", "#94401F"];
export const growthColorExpr: ExpressionSpecification = [
  "step", ["coalesce", ["get", "g"], 0],
  GROWTH_COLORS[0], GROWTH_STEPS[0], GROWTH_COLORS[1], GROWTH_STEPS[1], GROWTH_COLORS[2],
  GROWTH_STEPS[2], GROWTH_COLORS[3], GROWTH_STEPS[3], GROWTH_COLORS[4],
];

/** Fill colour from a precomputed ramp class (0…4) in the "c" property; grey when there is no value. */
export const classColorExpr: ExpressionSpecification = [
  "match", ["coalesce", ["get", "c"], -1],
  0, GROWTH_COLORS[0], 1, GROWTH_COLORS[1], 2, GROWTH_COLORS[2], 3, GROWTH_COLORS[3], 4, GROWTH_COLORS[4],
  "#E6ECEB",
];

const nameExpr = (lang: Lang): ExpressionSpecification =>
  lang === "ru"
    ? ["coalesce", ["get", "name:ru"], ["get", "name"]]
    : lang === "uz"
      ? ["coalesce", ["get", "name:uz"], ["get", "name:latin"], ["get", "name"]]
      : ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

const HIDE_POI_CLASSES = ["school", "college", "kindergarten", "hospital", "doctors", "clinic", "dentist"];

/** Fetch the basemap style once and adapt it: our language, our palette accents, no duplicate facility icons. */
let base: Promise<StyleSpecification> | null = null;
export async function basemapStyle(lang: Lang): Promise<StyleSpecification> {
  if (!base) base = fetch(BASEMAP_URL).then(r => r.json());
  const style: StyleSpecification = structuredClone(await base);
  for (const layer of style.layers) {
    if (layer.type === "symbol" && layer.layout && "text-field" in layer.layout) {
      const src = (layer as { "source-layer"?: string })["source-layer"];
      if (src && ["place", "poi", "transportation_name", "water_name", "waterway", "aerodrome_label"].includes(src)) {
        layer.layout["text-field"] = nameExpr(lang);
      }
    }
    if (layer.type === "symbol" && (layer as { "source-layer"?: string })["source-layer"] === "poi") {
      const notFacility: ExpressionSpecification = ["!", ["in", ["get", "class"], ["literal", HIDE_POI_CLASSES]]];
      layer.filter = layer.filter ? (["all", layer.filter, notFacility] as ExpressionSpecification) : notFacility;
    }
    // our own area labels replace the basemap's province names
    // our own area labels name regions and the capital; the basemap's capital label would sit on top of the district names
    if (layer.id === "label_state" || layer.id === "label_city_capital") (layer.layout ??= {}).visibility = "none";
    // road-number shields render as empty white boxes for most roads here: drop them
    if (layer.id.includes("shield")) (layer.layout ??= {}).visibility = "none";
    if (layer.id === "building-3d" && layer.type === "fill-extrusion") {
      layer.paint = { ...layer.paint, "fill-extrusion-color": "#E7ECEA", "fill-extrusion-opacity": 0.85 };
    }
    if (layer.id === "water" && layer.type === "fill") layer.paint = { ...layer.paint, "fill-color": "#A9D3DE" };
    if (layer.id === "background" && layer.type === "background") layer.paint = { ...layer.paint, "background-color": "#F4F2EC" };
  }
  return style;
}

/* ---------- marker images (drawn once, added with map.addImage) ---------- */
const GLYPH: Record<PoiKind, string> = {
  school: '<path d="M4 7.2c2.7-1.3 5.4-1.2 8 .6 2.6-1.8 5.3-1.9 8-.6v10.4c-2.7-1.3-5.4-1.2-8 .6-2.6-1.8-5.3-1.9-8-.6z"/><path d="M12 7.8v10.4"/>',
  kindergarten: '<circle cx="12" cy="9" r="4.6"/><path d="M12 13.6v2.2M12 15.8c-1.6 1.2 1.6 2.3 0 4"/><path d="M10.2 7.4a2.4 2.4 0 0 1 2-1.4"/>',
  clinic: '<path d="M12 6v12M6 12h12"/>',
  hospital: '<path d="M8 6v12M16 6v12M8 12h8"/>',
};

export function markerSvg(kind: PoiKind, selected = false) {
  const c = KIND_COLOR[kind];
  const r = selected ? 17 : 14;
  const s = 44;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    <defs><filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.6" flood-color="#13243F" flood-opacity=".35"/></filter></defs>
    <circle cx="22" cy="22" r="${r}" fill="${c}" stroke="#fff" stroke-width="${selected ? 3.5 : 2.5}" filter="url(#sh)"/>
    <g transform="translate(${22 - 12 * (r / 15)} ${22 - 12 * (r / 15)}) scale(${r / 15})" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${GLYPH[kind]}</g>
  </svg>`;
}

export function svgToImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}
