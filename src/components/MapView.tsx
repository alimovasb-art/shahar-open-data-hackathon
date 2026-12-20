"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Map as MapLibreMap, type GeoJSONSource, type MapGeoJSONFeature, type MapMouseEvent } from "maplibre-gl";
import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { AmbientLight, DirectionalLight, LightingEffect } from "@deck.gl/core";
import { ScenegraphLayer } from "@deck.gl/mesh-layers";
type MLMap = MapLibreMap;

// MapLibre 5, not 6: deck.gl 9.4 reads map.transform, which MapLibre 6 removed.

// Light set-up verified with these models (public/models/models.json → deckProps.lighting)
const lighting = new LightingEffect({
  ambient: new AmbientLight({ color: [255, 255, 255], intensity: 1.3 }),
  sun: new DirectionalLight({ color: [255, 250, 240], intensity: 2, direction: [0.6, -1.2, 3] }),
  fill: new DirectionalLight({ color: [225, 238, 255], intensity: 0.7, direction: [-1.5, 1, 1] }),
});
const MODELS_CREDIT = '<a href="/models/LICENSES.md" target="_blank" rel="noopener">3D: «Schoolhouse», «House», «Hospital», Poly by Google, CC BY 3.0, modified</a>';
import type { FeatureCollection, Point, Polygon, MultiPolygon, Position } from "geojson";
import { basemapStyle, classColorExpr, KIND_COLOR, markerSvg, svgToImage } from "@/lib/mapStyle";
import type { Lang, Level, ModelsManifest, PoiFC, PoiKind, Selection } from "@/lib/types";
import { CAPITAL, POI_KINDS } from "@/lib/types";
import { Marker } from "maplibre-gl";
import { addTkLayers, setTkMode, showTk, tkClear, tkHover, tkPosts, tkSelect, tkSet } from "@/lib/tk/city3d";
import { ACCESS_PROP, WALK_SPEED, type TkMeta, type WalkMode } from "@/lib/tk/data";
import { routeQuads, type Route } from "@/lib/tk/walk";
import { tw, type WKey } from "@/lib/i18nWalk";

export type AreaLayerFC = FeatureCollection<Polygon | MultiPolygon, { id: string; label: string; c: number | null }>;
export type LabelFC = FeatureCollection<Point, { id: string; label: string }>;
export type Hover = { x: number; y: number; title: string; sub?: string } | null;

type Props = {
  lang: Lang;
  level: Level;
  sel: Selection;
  regions: AreaLayerFC | null;
  regionLabels: LabelFC | null;
  districts: AreaLayerFC | null;
  districtLabels: LabelFC | null;
  mask: FeatureCollection | null;
  pois: PoiFC | null;
  footprints: FeatureCollection | null;
  models: ModelsManifest | null;
  kinds: Set<PoiKind>;
  camera: { bbox?: [number, number, number, number]; center?: [number, number]; zoom?: number; key: string } | null;
  tilt: boolean;
  padding: { left: number; top: number; right: number; bottom: number };
  onRegion: (id: string) => void;
  onDistrict: (id: string) => void;
  onPoi: (id: string) => void;
  onHover: (h: Hover) => void;
  onMap: (m: MLMap | null) => void;
  poiTitle: (id: string) => { title: string; sub: string } | null;
  areaSub: (kind: "region" | "district", id: string) => string;
  /** while true, a click on the map places the housing plot instead of selecting */
  picking?: boolean;
  /** the plot and the circle around it */
  plot?: { at: [number, number]; ring: Polygon } | null;
  onPlot?: (at: [number, number]) => void;
  /** Tashkent at building level: buildings coloured by minutes on foot; null when off */
  walk?: { mode: WalkMode; meta: TkMeta; far: Record<string, number | null> } | null;
  /** the clicked building and its routes (undefined while they are being found) */
  walkSel?: { id: string | number | null; at: [number, number]; routes?: Partial<Record<string, Route>> | null } | null;
  /** streets within 15 minutes of the selected facility */
  walkCatch?: FeatureCollection | null;
  onBuilding?: (b: { id: string | number | null; at: [number, number]; h: number | null }) => void;
  /** while the 3D layers are apart the map only turns */
  frozen?: boolean;
  /** a file the reader uploaded in the census tab (points, lines, polygons in WGS 84) */
  user?: FeatureCollection | null;
};

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const USER_COLOR = "#6B3FA0";
const MODEL_ZOOM = 14.6;
const BASEMAP_TEXT_LAYERS = ["place", "poi", "transportation_name", "water_name", "waterway", "aerodrome_label"];

export default function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(5);
  // map event handlers are bound once; they read the latest props through this ref
  const props = useRef(p);
  useLayoutEffect(() => { props.current = p; });

  /* ---------- create map once ---------- */
  useEffect(() => {
    let cancelled = false;
    let map: MLMap | null = null;
    (async () => {
      const style = await basemapStyle(props.current.lang);
      if (cancelled || !el.current) return;
      const m = new MapLibreMap({
        container: el.current,
        style,
        bounds: [55.9, 37.1, 73.2, 45.6],
        fitBoundsOptions: { padding: 40 },
        attributionControl: { compact: true, customAttribution: MODELS_CREDIT },
        maxPitch: 70,
        dragRotate: true,
        canvasContextAttributes: { antialias: true },
      });
      map = m;
      mapRef.current = m;
      const overlay = new MapboxOverlay({ interleaved: true, layers: [], effects: [lighting] });
      overlayRef.current = overlay;
      m.addControl(overlay);

      // the basemap sprite lacks a few rare icons: give them an empty image instead of a console warning
      m.on("styleimagemissing", e => {
        if (!m.hasImage(e.id)) m.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
      });
      map.on("load", async () => {
        if (!map) return;
        for (const k of POI_KINDS) {
          map.addImage(`pin-${k}`, await svgToImage(markerSvg(k)), { pixelRatio: 2 });
          map.addImage(`pin-${k}-sel`, await svgToImage(markerSvg(k, true)), { pixelRatio: 2 });
        }
        const firstSymbol = map.getStyle().layers.find(l => l.type === "symbol")?.id;
        const src = (id: string) => map!.addSource(id, { type: "geojson", data: EMPTY, promoteId: "id" });
        ["regions", "region-labels", "districts", "district-labels", "mask", "pois", "poi-sel", "footprints", "selected-area", "plot", "user"].forEach(src);

        // regions (country level)
        map.addLayer({ id: "regions-fill", type: "fill", source: "regions", paint: {
          "fill-color": classColorExpr,
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.85, 0.62],
        } }, firstSymbol);
        map.addLayer({ id: "regions-line", type: "line", source: "regions", paint: { "line-color": "#FFFFFF", "line-width": 1.4 } }, firstSymbol);

        // districts (region level)
        map.addLayer({ id: "districts-fill", type: "fill", source: "districts", paint: {
          "fill-color": classColorExpr,
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.8, 0.55],
        } }, firstSymbol);
        map.addLayer({ id: "districts-line", type: "line", source: "districts", paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 12, 2.2] } }, firstSymbol);

        // focus: soften everything outside the selected area
        map.addLayer({ id: "mask", type: "fill", source: "mask", paint: { "fill-color": "#F4F7F6", "fill-opacity": 0.55 } }, firstSymbol);
        map.addLayer({ id: "selected-line", type: "line", source: "selected-area", paint: {
          "line-color": "#0F6E6E", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2, 14, 4],
        }, layout: { "line-join": "round" } });

        // facility grounds (real OSM footprints), tinted by kind
        map.addLayer({ id: "footprints-fill", type: "fill", source: "footprints", minzoom: 13, paint: {
          "fill-color": ["match", ["get", "kind"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, "clinic", KIND_COLOR.clinic, "hospital", KIND_COLOR.hospital, "#888"],
          "fill-opacity": 0.18,
        } }, firstSymbol);
        map.addLayer({ id: "footprints-line", type: "line", source: "footprints", minzoom: 14, paint: {
          "line-color": ["match", ["get", "kind"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, "clinic", KIND_COLOR.clinic, "hospital", KIND_COLOR.hospital, "#888"],
          "line-width": 1.5, "line-opacity": 0.7,
        } });

        // labels for our areas
        const isCapital: ExpressionSpecification = ["==", ["get", "id"], CAPITAL];
        const areaLabel = (id: string, source: string, size: number) => map!.addLayer({ id, type: "symbol", source, layout: {
          "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-max-width": 8, "text-padding": 4,
          "text-size": ["case", isCapital, size + 3, size],
          "symbol-sort-key": ["case", isCapital, 0, 1],
        }, paint: { "text-color": ["case", isCapital, "#0A5555", "#13243F"], "text-halo-color": "rgba(255,255,255,.92)", "text-halo-width": 1.8 } });
        areaLabel("region-labels", "region-labels", 13);
        areaLabel("district-labels", "district-labels", 12.5);

        // the housing plot: the circle of nearby facilities and the point itself
        map.addLayer({ id: "plot-fill", type: "fill", source: "plot", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#0A5555", "fill-opacity": 0.07 } }, firstSymbol);
        map.addLayer({ id: "plot-line", type: "line", source: "plot", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": "#0A5555", "line-width": 2, "line-dasharray": [2, 1.5] } }, firstSymbol);
        map.addLayer({ id: "plot-dot", type: "circle", source: "plot", filter: ["==", ["geometry-type"], "Point"], paint: {
          "circle-radius": 7, "circle-color": "#B5562F", "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 2.5, "circle-pitch-alignment": "map",
        } });

        // the reader's own file, in a colour no other layer uses
        map.addLayer({ id: "user-fill", type: "fill", source: "user", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": USER_COLOR, "fill-opacity": 0.22 } }, firstSymbol);
        map.addLayer({ id: "user-line", type: "line", source: "user", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": USER_COLOR, "line-width": 2 } }, firstSymbol);

        // ring on the ground under the selected place
        map.addLayer({ id: "poi-sel", type: "circle", source: "poi-sel", paint: {
          "circle-pitch-alignment": "map",
          "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 13, 10, 17, 64, 19, 200],
          "circle-color": ["match", ["get", "kind"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, "clinic", KIND_COLOR.clinic, "hospital", KIND_COLOR.hospital, "#888"],
          "circle-opacity": 0.16,
          "circle-stroke-width": 2.5,
          "circle-stroke-color": ["match", ["get", "kind"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, "clinic", KIND_COLOR.clinic, "hospital", KIND_COLOR.hospital, "#888"],
        } }, firstSymbol);

        // whole-city view: small dots; pins take over when zoomed in or inside one district
        map.addLayer({ id: "pois-dot", type: "circle", source: "pois", paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 1.6, 11, 2.6, 13, 4.2],
          "circle-color": ["match", ["get", "kind"], "school", KIND_COLOR.school, "kindergarten", KIND_COLOR.kindergarten, "clinic", KIND_COLOR.clinic, "hospital", KIND_COLOR.hospital, "#888"],
          "circle-stroke-color": "#FFFFFF", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.4, 13, 1.2],
        } });
        // the reader's points above the facility dots, larger, so they stand out
        map.addLayer({ id: "user-dot", type: "circle", source: "user", filter: ["==", ["geometry-type"], "Point"], paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4.5, 13, 7, 16, 9], "circle-color": USER_COLOR, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 2.5,
        } });

        // facility markers
        map.addLayer({ id: "pois", type: "symbol", source: "pois", minzoom: 7, layout: {
          "icon-image": ["concat", "pin-", ["get", "kind"], ["case", ["boolean", ["get", "sel"], false], "-sel", ""]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 11, 0.62, 14, 0.9, 17, 1],
          "icon-allow-overlap": true,
          "symbol-sort-key": ["case", ["boolean", ["get", "sel"], false], 0, 1],
          "text-field": ["step", ["zoom"], "", 15.2, ["get", "label"]],
          "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [0, 1.5], "text-anchor": "top", "text-max-width": 10,
          "text-optional": true,
        }, paint: { "text-color": "#13243F", "text-halo-color": "#FFFFFF", "text-halo-width": 1.4 } });

        const hoverState = new Map<string, string | number>();
        const setHover = (source: string, id: string | number | undefined) => {
          const prev = hoverState.get(source);
          if (prev !== undefined && prev !== id) map!.setFeatureState({ source, id: prev }, { hover: false });
          if (id !== undefined) { map!.setFeatureState({ source, id }, { hover: true }); hoverState.set(source, id); }
          else hoverState.delete(source);
        };

        const pick = (e: MapMouseEvent): { layer: string; f: MapGeoJSONFeature } | null => {
          const z = map!.getZoom();
          const walkOn = !!props.current.walk;
          const layers = ["pois", "pois-dot", ...(walkOn ? ["tk-bld"] : []), "districts-fill", "regions-fill"].filter(l => {
            const layer = map!.getLayer(l);
            return layer && map!.getLayoutProperty(l, "visibility") !== "none" && z >= (layer.minzoom ?? 0) && z < (layer.maxzoom ?? 24);
          });
          // dots are tiny: search a few pixels around the pointer
          const box: [[number, number], [number, number]] = [[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]];
          const fs = map!.queryRenderedFeatures(box, { layers });
          if (!fs.length) return null;
          const order = ["pois", "pois-dot", "tk-bld", "districts-fill", "regions-fill"];
          fs.sort((a, b) => order.indexOf(a.layer.id) - order.indexOf(b.layer.id));
          return { layer: fs[0].layer.id, f: fs[0] };
        };

        map.on("mousemove", e => {
          const P = props.current;
          if (P.frozen) { P.onHover(null); return; }
          if (P.picking) {
            map!.getCanvas().style.cursor = "crosshair";
            P.onHover(null);
            setHover("regions", undefined);
            setHover("districts", undefined);
            return;
          }
          const modelId = pickModel(e.point.x, e.point.y);
          if (modelId) {
            map!.getCanvas().style.cursor = "pointer";
            const t = P.poiTitle(modelId);
            P.onHover(t ? { x: e.point.x, y: e.point.y, title: t.title, sub: t.sub } : null);
            return;
          }
          const hit = pick(e);
          map!.getCanvas().style.cursor = hit ? "pointer" : "";
          if (P.walk) tkHover(map!, hit?.layer === "tk-bld" ? (hit.f.id ?? null) : null);
          if (hit?.layer === "tk-bld" && P.walk) {
            const w = P.walk, pr = hit.f.properties as Record<string, number | undefined>;
            const h = pr.height_m ? Math.round(pr.height_m) : null;
            const line = (m: WalkMode) => {
              if (m === "m15") {
                const n = (["ws", "wk", "wc", "wp"] as const).filter(q => pr[q] != null && pr[q]! >= 0 && pr[q]! <= 1200).length;
                return `${tw(P.lang, "wkK_m15")}: ${n} / 4`;
              }
              const d = pr[ACCESS_PROP[m].bld];
              return `${tw(P.lang, `wkK_${m}` as WKey)}: ${d == null || d < 0 ? "—" : tw(P.lang, "wkMin", { m: Math.max(1, Math.round(d / WALK_SPEED)) })}`;
            };
            P.onHover({ x: e.point.x, y: e.point.y, title: h ? tw(P.lang, "wkBld", { h }) : tw(P.lang, "wkBldNoH"), sub: `${line(w.mode)} · ${tw(P.lang, "wkHint")}` });
            return;
          }
          setHover("regions", hit?.layer === "regions-fill" ? (hit.f.id as string) : undefined);
          setHover("districts", hit?.layer === "districts-fill" ? (hit.f.id as string) : undefined);
          if (!hit) { P.onHover(null); return; }
          const id = String(hit.f.properties.id);
          if (hit.layer === "pois" || hit.layer === "pois-dot") {
            const t = P.poiTitle(id);
            P.onHover(t ? { x: e.point.x, y: e.point.y, title: t.title, sub: t.sub } : null);
          } else {
            const kind = hit.layer === "regions-fill" ? "region" : "district";
            if ((kind === "district" && id === P.sel.districtId) || (kind === "region" && id === P.sel.regionId && P.level !== "country")) { P.onHover(null); return; }
            P.onHover({ x: e.point.x, y: e.point.y, title: String(hit.f.properties.label), sub: P.areaSub(kind, id) });
          }
        });
        map.on("mouseout", () => { props.current.onHover(null); setHover("regions", undefined); setHover("districts", undefined); if (map!.getSource("tk")) tkHover(map!, null); });
        // 3D models are drawn by deck.gl: ask it first, then fall back to MapLibre features
        const pickModel = (x: number, y: number) => {
          const o = overlayRef.current?.pickObject({ x, y, radius: 4 });
          return (o?.object as { properties?: { id?: string } } | undefined)?.properties?.id ?? null;
        };
        map.on("click", e => {
          const P = props.current;
          P.onHover(null);
          if (P.frozen) return;
          if (P.picking && P.onPlot) { map!.getCanvas().style.cursor = ""; P.onPlot([e.lngLat.lng, e.lngLat.lat]); return; }
          const modelId = pickModel(e.point.x, e.point.y);
          if (modelId) { P.onPoi(modelId); return; }
          const hit = pick(e);
          if (!hit) return;
          const id = String(hit.f.properties.id);
          if (hit.layer === "pois" || hit.layer === "pois-dot") P.onPoi(id);
          else if (hit.layer === "tk-bld") {
            const h = (hit.f.properties as { height_m?: number }).height_m;
            P.onBuilding?.({ id: hit.f.id ?? null, at: [e.lngLat.lng, e.lngLat.lat], h: h ? Math.round(h) : null });
          }
          else if (hit.layer === "districts-fill") { if (id !== P.sel.districtId || P.sel.poiId) P.onDistrict(id); }
          else if (hit.layer === "regions-fill") P.onRegion(id);
        });
        map.on("zoom", () => {
          const z = Math.round(map!.getZoom() * 4) / 4;
          setZoom(prev => (prev === z ? prev : z));
        });
        setReady(true);
        props.current.onMap(map);
      });
    })();
    return () => {
      cancelled = true;
      props.current.onMap(null);
      overlayRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  /* ---------- language of the basemap ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const expr = p.lang === "ru" ? ["coalesce", ["get", "name:ru"], ["get", "name"]]
      : p.lang === "uz" ? ["coalesce", ["get", "name:uz"], ["get", "name:latin"], ["get", "name"]]
      : ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
    for (const l of map.getStyle().layers) {
      const sl = (l as { "source-layer"?: string })["source-layer"];
      if (l.type === "symbol" && sl && BASEMAP_TEXT_LAYERS.includes(sl) && map.getLayoutProperty(l.id, "text-field") !== undefined) {
        map.setLayoutProperty(l.id, "text-field", expr as ExpressionSpecification);
      }
    }
  }, [ready, p.lang]);

  /* ---------- data ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const set = (id: string, data: FeatureCollection | null) => (map.getSource(id) as GeoJSONSource).setData(data ?? EMPTY);
    set("regions", p.regions);
    set("region-labels", p.level === "country" ? p.regionLabels : null);
    set("districts", p.districts);
    set("district-labels", p.districtLabels);
    set("mask", p.mask);
    set("footprints", p.level === "district" ? p.footprints : null);

    const selArea = p.level === "district"
      ? p.districts?.features.filter(f => f.properties.id === p.sel.districtId)
      : p.level === "region" ? p.regions?.features.filter(f => f.properties.id === p.sel.regionId) : [];
    set("selected-area", { type: "FeatureCollection", features: selArea ?? [] });

    const vis = (id: string, on: boolean) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("regions-fill", p.level === "country");
    vis("regions-line", true);
    vis("districts-fill", p.level !== "country" && !p.walk);
    vis("footprints-fill", !p.walk);
    vis("footprints-line", !p.walk);
    vis("districts-line", p.level !== "country");
    map.setPaintProperty("districts-fill", "fill-opacity", p.level === "district"
      ? ["case", ["==", ["get", "id"], p.sel.districtId ?? ""], 0, ["boolean", ["feature-state", "hover"], false], 0.45, 0.12]
      : ["case", ["boolean", ["feature-state", "hover"], false], 0.8, 0.55]);
    map.setPaintProperty("regions-line", "line-color", p.level === "country" ? "#FFFFFF" : "#9FB3B0");
    map.setPaintProperty("mask", "fill-opacity", p.level === "country" ? 0.35 : 0.55);
  }, [ready, p.regions, p.regionLabels, p.districts, p.districtLabels, p.mask, p.footprints, p.level, p.sel.regionId, p.sel.districtId, p.walk]);

  /* ---------- Tashkent at building level ---------- */
  const walkOn = !!p.walk;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (p.walk) {
      addTkLayers(map, p.walk.meta, "mask");
      showTk(map, true);
      for (const l of map.getStyle().layers) if (l.type === "fill-extrusion" && !l.id.startsWith("tk-") && !l.id.startsWith("xp-")) map.setLayoutProperty(l.id, "visibility", "none");
      setTkMode(map, p.walk.mode, p.walk.far);
    } else if (map.getSource("tk")) {
      tkClear(map);
      showTk(map, false);
      for (const l of map.getStyle().layers) if (l.type === "fill-extrusion" && !l.id.startsWith("tk-") && !l.id.startsWith("xp-")) map.setLayoutProperty(l.id, "visibility", "visible");
    }
  }, [ready, p.walk]);
  // turning it on tilts the camera so the buildings and the resident columns read as 3D
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !walkOn) return;
    if (map.getPitch() < 40) map.easeTo({ pitch: p.level === "district" ? 55 : 50, bearing: map.getBearing() || -12, duration: 900 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, walkOn]);

  // a clicked building: routes drawn from the house outwards, posts and names where they end
  const pinsRef = useRef<Marker[]>([]);
  const walkSel = p.walkSel;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !map.getSource("tk")) return;
    for (const m of pinsRef.current) m.remove();
    pinsRef.current = [];
    tkSelect(map, walkSel?.id ?? null);
    tkSet(map, "tk-route", null);
    tkPosts(map, []);
    if (!walkSel?.routes) return;
    const routes = walkSel.routes, ends = Object.values(routes).filter((r): r is Route => !!r);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = reduce ? 1 : Math.min(1, (now - t0) / 900);
      tkSet(map, "tk-route", routeQuads(routes, 1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    tkPosts(map, ends.map(r => ({ lon: r.site.lon, lat: r.site.lat, h: 120, c: KIND_COLOR[r.site.k] })));
    pinsRef.current = ends.map(r => {
      const el = document.createElement("div");
      el.className = "wk-pin";
      const dot = document.createElement("i"); dot.style.background = KIND_COLOR[r.site.k];
      el.append(dot, `${tw(props.current.lang, `wkK_${r.site.k}` as WKey)} · ${tw(props.current.lang, "wkMin", { m: Math.max(1, Math.round(r.d / WALK_SPEED)) })}`);
      // facilities next to each other would cover each other's names: each kind keeps its own height
      const lift = { school: -12, kindergarten: -42, clinic: -72 }[r.site.k];
      return new Marker({ element: el, anchor: "bottom", offset: [0, lift] }).setLngLat([r.site.lon, r.site.lat]).addTo(map);
    });
    // come close enough to see the house and where the routes end
    const pts = [walkSel.at, ...ends.map(r => [r.site.lon, r.site.lat] as [number, number])];
    const w = Math.min(...pts.map(q => q[0])), e = Math.max(...pts.map(q => q[0])), s = Math.min(...pts.map(q => q[1])), n = Math.max(...pts.map(q => q[1]));
    const pad = props.current.padding;
    const cam = map.cameraForBounds([[w, s], [e, n]], { padding: { top: pad.top + 60, bottom: pad.bottom + 150, left: pad.left + 40, right: pad.right + 40 }, maxZoom: 16 });
    if (cam && cam.zoom != null) map.flyTo({ center: cam.center, zoom: Math.max(14, Math.min(16, cam.zoom - 0.3)), pitch: 58, bearing: map.getBearing(), duration: reduce ? 0 : 1400, essential: true });
    return () => cancelAnimationFrame(raf);
  }, [ready, walkSel]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !map.getSource("tk")) return;
    tkSet(map, "tk-catch", p.walkCatch ?? null);
  }, [ready, p.walkCatch]);

  /* ---------- the reader's own file ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("user") as GeoJSONSource | undefined)?.setData(p.user ?? EMPTY);
  }, [ready, p.user]);

  /* ---------- housing plot ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const src = map.getSource("plot") as GeoJSONSource | undefined;
    src?.setData(p.plot ? {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { id: "ring" }, geometry: p.plot.ring },
        { type: "Feature", properties: { id: "at" }, geometry: { type: "Point", coordinates: p.plot.at } },
      ],
    } : EMPTY);
  }, [ready, p.plot]);

  // facilities: flat markers always, 3D models when close enough to read them
  const feats = useMemoFeats(p);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const withSel = feats.map(f => ({ ...f, properties: { ...f.properties, sel: f.properties.id === p.sel.poiId, label: props.current.poiTitle(f.properties.id)?.title ?? "" } }));
    (map.getSource("pois") as GeoJSONSource).setData({ type: "FeatureCollection", features: withSel });
    // one district: pins at any zoom; a whole city or region: dots, then pins from street level
    const district = p.level === "district";
    if (map.getLayer("pois")) map.setLayerZoomRange("pois", district ? 7 : 13.5, 24);
    if (map.getLayer("pois-dot")) map.setLayerZoomRange("pois-dot", 0, district ? 0 : 13.5);
    const sel = feats.find(f => f.properties.id === p.sel.poiId);
    (map.getSource("poi-sel") as GeoJSONSource).setData({ type: "FeatureCollection", features: sel ? [sel] : [] });
  }, [ready, feats, p.sel.poiId, p.lang, p.level]);

  // with the city buildings on, the facility models would crowd them: the pins stay
  const showModels = zoom >= MODEL_ZOOM && !!p.models && !p.frozen && !p.walk;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    // where a 3D model stands, the flat pin steps aside and only the name stays
    const withModel = POI_KINDS.filter(k => showModels && p.models?.[k]);
    map.setPaintProperty("pois", "icon-opacity", withModel.length ? ["case", ["in", ["get", "kind"], ["literal", withModel]], 0, 1] : 1);
    const overlay = overlayRef.current;
    if (!overlay) return;
    // models are icon-like: grow them a little when zoomed out so they stay readable
    // at street level ~0.55 of the catalogue size sits well beside 3–5 storey blocks
    const k = 0.55 * Math.min(4, Math.max(1, Math.pow(2, (16.8 - zoom) * 0.9)));
    const layers = showModels
      ? POI_KINDS.filter(kind => p.models?.[kind] && p.kinds.has(kind)).map(kind => {
          const spec = p.models![kind]!;
          return new ScenegraphLayer<(typeof feats)[number]>({
            id: `models-${kind}`,
            data: feats.filter(f => f.properties.kind === kind),
            scenegraph: spec.url,
            getPosition: f => f.geometry.coordinates as [number, number],
            getOrientation: () => spec.orientation,
            getTranslation: () => spec.translation ?? [0, 0, 0],
            sizeScale: spec.sizeMeters * k,
            _lighting: "pbr",
            pickable: true,
            transitions: { sizeScale: 250 },
          });
        })
      : [];
    overlay.setProps({ layers });
  }, [ready, feats, p.kinds, p.models, showModels, zoom]);

  /* ---------- camera ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !p.camera) return;
    const pitch = p.tilt ? (p.camera.center ? 62 : p.level === "district" ? 52 : p.level === "region" ? 30 : 0) : 0;
    const bearing = p.tilt && p.level !== "country" ? -12 : 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (p.camera.center) {
      // offset instead of padding: padding would stick to the map and shift every later move
      const { left, right, top, bottom } = p.padding;
      map.flyTo({ center: p.camera.center, zoom: p.camera.zoom ?? 17.3, pitch, bearing, offset: [(left - right) / 2, (top - bottom) / 2], duration: reduce ? 0 : 1400, essential: true });
    } else if (p.camera.bbox) {
      const [w, s, e, n] = p.camera.bbox;
      // Solve the zoom for a flat view, then tilt: fitBounds from an already tilted camera
      // (e.g. coming back from a building at pitch 62) zooms out too far.
      const cam = map.cameraForBounds([[w, s], [e, n]], { padding: p.padding, bearing, maxZoom: p.level === "district" ? 15.2 : 12 });
      if (cam) map.flyTo({ center: cam.center, zoom: cam.zoom, pitch, bearing, duration: reduce ? 0 : 1300, essential: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, p.camera?.key]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.easeTo({ pitch: p.tilt ? (p.level === "country" ? 0 : 55) : 0, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.tilt]);

  return <div ref={el} className="map-canvas" aria-hidden="true" />;
}

/** World rectangle with the given areas cut out: dims everything outside the focus. */
export function maskFor(polys: Array<Polygon | MultiPolygon>): FeatureCollection {
  const world: Position[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const holes: Position[][] = [];
  for (const g of polys) {
    if (g.type === "Polygon") holes.push(g.coordinates[0]);
    else for (const poly of g.coordinates) holes.push(poly[0]);
  }
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ...holes] } }] };
}

function useMemoFeats(p: Props) {
  return useMemo(
    () => (!p.pois || p.level === "country" ? []
      : p.level === "district"
        ? p.pois.features.filter(f => f.properties.districtId === p.sel.districtId && p.kinds.has(f.properties.kind))
        : p.pois.features.filter(f => p.kinds.has(f.properties.kind))),
    [p.level, p.pois, p.sel.districtId, p.kinds]
  );
}
