"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { Feature, Geometry, MultiPolygon, Polygon } from "geojson";
import MapView, { maskFor, type AreaLayerFC, type Hover, type LabelFC } from "./MapView";
import SearchBox, { norm, type SearchItem } from "./SearchBox";
import { CityPanel, CountryPanel, DistrictPanel, PlacePanel, RegionPanel } from "./Panels";
import { CityDashboard, CountryDashboard } from "./Dashboard";
import { loadAccess, loadBenchmarks, loadCountry, loadEnvironment, loadFacilities, loadFootprints, loadIndex, loadIndicators, loadModels, loadPoi, loadRegion, loadTashkent } from "@/lib/data";
import { DEFAULT_WEIGHTS, profile, urgency, type Datasets, type Score, type Weights } from "@/lib/analytics";
import { ta } from "@/lib/i18nAnalytics";
import type { DashTab } from "./Analytics";
import type { AnalyticsProps } from "./Panels";
import { kindLabel, kindOne, mapLabel, nameOf, poiName, translate } from "@/lib/i18n";
import { fmt, signedPct, trendForecast } from "@/lib/format";
import { classOf, METRIC_SPEC, type Metric } from "@/lib/metrics";
import type { AreaFC, AreaProps, DataIndex, FacilityData, Lang, ModelsManifest, PoiFC, PoiKind, Selection, TashkentStats } from "@/lib/types";
import { CAPITAL, POI_KINDS } from "@/lib/types";
import { circle, contains, km, PLOT_KM } from "@/lib/sim";
import { WalkBuildingCard, WalkCard, walkFigures, WalkLegend, type WalkBuilding } from "./Walk";
import CensusTab from "./Census";
import Tour, { type TourStep } from "./Tour";
import { tourText } from "@/lib/i18nTour";
import { parseGeoText, type Upload } from "@/lib/upload";
import { loadCensus } from "@/lib/tk/census";
import { tc } from "@/lib/i18nCensus";
import { ACCESS_PROP, loadTk, TK, TK_GEO, type TkMeta, type WalkMode } from "@/lib/tk/data";
import { catchmentOf, routesFrom } from "@/lib/tk/walk";
import { TK_IDS } from "@/lib/tk/city3d";
import { collapse, explode, isExploded, resetExplode, type CutStats } from "@/lib/tk/explode";
import "@/lib/tk/explode.css";
import { tw, type WKey } from "@/lib/i18nWalk";
import { pct } from "@/lib/format";

type Area = Feature<Geometry, AreaProps>;
const UZ_BBOX: [number, number, number, number] = [55.9, 37.1, 73.2, 45.6];

const NARROW = "(max-width: 760px)";

function readLang(): Lang {
  const saved = localStorage.getItem("sp-lang");
  return saved === "uz" || saved === "en" || saved === "ru" ? saved : "ru";
}

// links made before the switch to SOATO codes used readable ids
const LEGACY_REGION: Record<string, string> = {
  karakalpakstan: "1735", andijan: "1703", bukhara: "1706", jizzakh: "1708", kashkadarya: "1710", navoi: "1712", namangan: "1714",
  samarkand: "1718", surkhandarya: "1722", syrdarya: "1724", "tashkent-city": "1726", "tashkent-region": "1727", fergana: "1730", khorezm: "1733",
};

function readHash(): Selection {
  // no hash (or the older "#r=") is the whole country
  const h = new URLSearchParams(window.location.hash.slice(1));
  const r = h.get("r") || null;
  return { regionId: r ? LEGACY_REGION[r] ?? r : null, districtId: h.get("d") || null, poiId: h.get("p") || null };
}

function readWeights(): Weights {
  try {
    const w = JSON.parse(localStorage.getItem("sp-weights") ?? "null");
    if (w && typeof w === "object") return { ...DEFAULT_WEIGHTS, ...w };
  } catch { /* a damaged value falls back to the defaults */ }
  return DEFAULT_WEIGHTS;
}

/** Index scores for a set of areas, compared with one another; empty when too few areas have one. */
function scoresFor(data: Datasets, ids: string[], weights: Weights): Map<string, Score> {
  if (!data.ind || ids.length < 3) return new Map();
  const all = urgency(ids.map(id => profile(data, id)), weights).filter(s => s.index != null);
  return all.length >= 3 ? new Map(all.map(s => [s.id, s])) : new Map();
}

function toLayer(fc: AreaFC | null, lang: Lang, metric: Metric, stats: TashkentStats | null, shorts?: Record<string, AreaProps["name"] | undefined>, scores?: Map<string, Score>): { areas: AreaLayerFC | null; labels: LabelFC | null } {
  if (!fc) return { areas: null, labels: null };
  const areas: AreaLayerFC = {
    type: "FeatureCollection",
    features: fc.features.map(f => ({
      type: "Feature",
      geometry: f.geometry as Polygon | MultiPolygon,
      properties: { id: f.properties.id, label: nameOf(f.properties.name, lang), c: classOf(metric, metric === "urgency" ? scores?.get(f.properties.id)?.index ?? null : METRIC_SPEC[metric].value(f.properties, stats)) },
    })),
  };
  const labels: LabelFC = {
    type: "FeatureCollection",
    features: fc.features.map(f => ({ type: "Feature", geometry: { type: "Point", coordinates: f.properties.center }, properties: { id: f.properties.id, label: mapLabel(f.properties.name, lang, shorts?.[f.properties.id]) } })),
  };
  return { areas, labels };
}

export default function MapApp() {
  // client-only component (see ClientMap), so the browser state can seed the initial values
  const [lang, setLang] = useState<Lang>(readLang);
  const [sel, setSel] = useState<Selection>(readHash);
  const [country, setCountry] = useState<AreaFC | null>(null);
  const [poiByRegion, setPoiByRegion] = useState<Record<string, PoiFC | null>>({});
  const [fpByRegion, setFpByRegion] = useState<Record<string, GeoJSON.FeatureCollection | null>>({});
  const [models, setModels] = useState<ModelsManifest | null>(null);
  const [stats, setStats] = useState<TashkentStats | null>(null);
  const [dataIndex, setDataIndex] = useState<DataIndex | null>(null);
  const [kinds, setKinds] = useState<Set<PoiKind>>(new Set(POI_KINDS));
  const [tilt, setTilt] = useState(true);
  const [hover, setHover] = useState<Hover>(null);
  const [error, setError] = useState(false);
  const [allRegions, setAllRegions] = useState<Record<string, AreaFC>>({});
  const [panelOpen, setPanelOpen] = useState(true);
  const mapRef = useRef<MLMap | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const [cityMetric, setCityMetric] = useState<Metric>("schools");
  const [facByRegion, setFacByRegion] = useState<Record<string, FacilityData | null>>({});
  const [dash, setDash] = useState<{ kind: "city" | "country"; tab: DashTab; focus: string | null } | null>(null);
  const [data, setData] = useState<Datasets>({ ind: null, env: null, acc: null, bench: null });
  const [weights, setWeightsState] = useState<Weights>(readWeights);
  const [countryMetric, setCountryMetric] = useState<Metric>("growth");
  // the housing plot the simulator measures from; it belongs to one district
  const [plot, setPlot] = useState<{ at: [number, number]; districtId: string } | null>(null);
  // picking belongs to the district it started in, so leaving the district ends it
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [pickDistrict, setPickDistrict] = useState<string | null>(null);
  // Tashkent at building level: walking access over the street network
  const [walkOn, setWalkOn] = useState(false);
  const [walkMode, setWalkMode] = useState<WalkMode>("school");
  const [tkMeta, setTkMeta] = useState<TkMeta | null>(null);
  const [walkB, setWalkB] = useState<WalkBuilding | null>(null);
  const [walkCatch, setWalkCatch] = useState<{ key: string; fc: GeoJSON.FeatureCollection | null } | null>(null);
  const [x3d, setX3d] = useState<"off" | "busy" | "on">("off");
  const [mapZoom, setMapZoom] = useState(5);
  // a file the reader uploaded in the census tab; shown on the map on request, the camera fits it once
  const [upload, setUpload] = useState<Upload | null>(null);
  const [userOnMap, setUserOnMap] = useState(false);
  const [userFit, setUserFit] = useState(0);
  const [touring, setTouring] = useState(false);
  const [tourPlay, setTourPlay] = useState(0);
  const [tourSearch, setTourSearch] = useState<string | null>(null);
  const [tourX3dAsk, setTourX3dAsk] = useState(0);
  const setWeights = useCallback((w: Weights) => { setWeightsState(w); localStorage.setItem("sp-weights", JSON.stringify(w)); }, []);
  const onIndex = useCallback((focus?: string) => setDash({ kind: "country", tab: "index", focus: focus ?? null }), []);
  const closeDash = useCallback(() => setDash(null), []);

  const t = useCallback((k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v), [lang]);

  /* ---------- boot ---------- */
  useEffect(() => {
    loadCountry().then(setCountry).catch(() => setError(true));
    loadModels().then(setModels).catch(() => setModels(null));
    loadTashkent().then(setStats).catch(() => setStats(null));
    loadIndex().then(setDataIndex).catch(() => setDataIndex(null));
    // the analytics files are optional: each view appears when its file has loaded
    loadIndicators().then(ind => setData(d => ({ ...d, ind }))).catch(() => {});
    loadEnvironment().then(env => setData(d => ({ ...d, env }))).catch(() => {});
    loadAccess().then(acc => setData(d => ({ ...d, acc }))).catch(() => {});
    loadBenchmarks().then(bench => setData(d => ({ ...d, bench }))).catch(() => {});
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    const onHash = () => {
      if (mapRef.current && isExploded()) resetExplode(mapRef.current);
      setX3d("off");
      setSel(readHash());
    };
    window.addEventListener("hashchange", onHash);
    return () => { mq.removeEventListener("change", on); window.removeEventListener("hashchange", onHash); };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "uz" ? "uz-Latn" : lang;
    document.title = `Shahar Pulse · ${translate(lang, "appSub")}`;
    localStorage.setItem("sp-lang", lang);
  }, [lang]);

  // keep the address bar in step, so a view can be shared
  const go = useCallback((next: Selection) => {
    // going anywhere puts the 3D layers back first
    if (mapRef.current) resetExplode(mapRef.current);
    setX3d("off");
    setSel(next);
    setCameraKey(k => k + 1);
    setUserFit(0);
    setPanelOpen(true);
    const h = new URLSearchParams();
    if (next.regionId) h.set("r", next.regionId);
    if (next.districtId) h.set("d", next.districtId);
    if (next.poiId) h.set("p", next.poiId);
    const s = h.toString();
    history.replaceState(null, "", s ? `#${s}` : location.pathname);
  }, []);

  // region data follows the selection
  useEffect(() => {
    if (!sel.regionId) return;
    const id = sel.regionId;
    loadRegion(id).then(fc => {
      if (!fc) return;
      setAllRegions(a => ({ ...a, [id]: fc }));
      // an old link may name the district by its readable id
      const cur = readHash();
      const d = cur.regionId === id && cur.districtId ? fc.features.find(f => f.properties.slug === cur.districtId) : null;
      if (d) go({ ...cur, districtId: d.properties.id });
    }).catch(() => setError(true));
    loadPoi(id).then(fc => setPoiByRegion(a => ({ ...a, [id]: fc }))).catch(() => setPoiByRegion(a => ({ ...a, [id]: null })));
    loadFootprints(id).then(fc => setFpByRegion(a => ({ ...a, [id]: fc }))).catch(() => setFpByRegion(a => ({ ...a, [id]: null })));
    // per-facility figures exist for Tashkent only
    if (id === CAPITAL) loadFacilities(id).then(fc => setFacByRegion(a => ({ ...a, [id]: fc }))).catch(() => setFacByRegion(a => ({ ...a, [id]: null })));
  }, [sel.regionId, go]);
  const region = sel.regionId ? allRegions[sel.regionId] ?? null : null;
  const pois = sel.regionId ? poiByRegion[sel.regionId] ?? null : null;
  const footprints = sel.regionId ? fpByRegion[sel.regionId] ?? null : null;
  const facData = sel.regionId ? facByRegion[sel.regionId] ?? null : null;
  const facByPoi = useMemo(() => new Map((facData?.items ?? []).filter(i => i.poiId).map(i => [i.poiId!, i])), [facData]);

  /* ---------- derived ---------- */
  const level = sel.districtId ? "district" : sel.regionId ? "region" : "country";
  const regionArea = country?.features.find(f => f.properties.id === sel.regionId) ?? null;
  const districtArea = region?.features.find(f => f.properties.id === sel.districtId) ?? null;
  const poi = pois?.features.find(f => f.properties.id === sel.poiId) ?? null;
  const districtPois = useMemo(() => (pois && sel.districtId ? pois.features.filter(f => f.properties.districtId === sel.districtId) : []), [pois, sel.districtId]);

  /* ---------- housing plot ---------- */
  const plotHere = plot && plot.districtId === sel.districtId && !sel.poiId ? plot : null;
  const plotMap = useMemo(() => (plotHere ? { at: plotHere.at, ring: circle(plotHere.at, PLOT_KM) } : null), [plotHere]);
  // facilities on the map within PLOT_KM of the plot, any district of the region
  const nearby = useMemo(() => {
    if (!plotHere || !pois) return null;
    const n = Object.fromEntries(POI_KINDS.map(k => [k, 0])) as Record<PoiKind, number>;
    for (const f of pois.features) {
      const c = f.geometry.coordinates as [number, number];
      if (km(plotHere.at, c) <= PLOT_KM) n[f.properties.kind]++;
    }
    return n;
  }, [plotHere, pois]);
  // leaving the district ends picking (adjusted while rendering, not in an effect)
  if (pickDistrict !== sel.districtId) { setPickDistrict(sel.districtId); if (pickingFor !== null) setPickingFor(null); }
  const picking = pickingFor !== null && pickingFor === sel.districtId && !sel.poiId;
  useEffect(() => {
    if (!picking) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setPickingFor(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [picking]);

  const isCapital = sel.regionId === CAPITAL;
  // what the district colours mean: a choice in Tashkent, where official school and kindergarten figures exist
  // OSM counts tell the views how complete the facility map is in each region
  const dataAll = useMemo<Datasets>(() => ({
    ...data,
    osm: dataIndex ? Object.fromEntries(dataIndex.regions.map(r => [r.id, r.poiCounts ?? {}])) : null,
    // Tashkent's district school and kindergarten figures (toshstat.uz), which SIAT does not publish by district
    extra: stats ? Object.fromEntries(stats.districts.map(d => [d.id, {
      pupilsPerSchool: d.schools ? { value: d.pupils / d.schools, year: d.schoolsYear } : undefined,
      preschoolCoverage: { value: d.coverage3to6, year: "2024" },
    }])) : null,
  }), [data, dataIndex, stats]);
  const regionIds = useMemo(() => country?.features.map(f => f.properties.id) ?? [], [country]);
  const regionScores = useMemo(() => scoresFor(dataAll, regionIds, weights), [dataAll, regionIds, weights]);
  const districtIds = useMemo(() => region?.features.map(f => f.properties.id) ?? [], [region]);
  // doctors are counted where they work, so a district with the regional hospital would look well served: left out here
  const districtScores = useMemo(() => scoresFor(dataAll, districtIds, { ...weights, doctors: 0 }), [dataAll, districtIds, weights]);
  // the index colours the map only once its scores exist; elsewhere schools and kindergartens are Tashkent-only
  const metric: Metric = cityMetric === "urgency" ? (districtScores.size ? "urgency" : "growth") : isCapital ? cityMetric : "growth";
  const cMetric: Metric = countryMetric === "urgency" && regionScores.size ? "urgency" : "growth";
  const reg = useMemo(() => toLayer(country, lang, cMetric, null, undefined, regionScores), [country, lang, cMetric, regionScores]);
  const shorts = useMemo(() => Object.fromEntries((stats?.districts ?? []).map(d => [d.id, d.short])), [stats]);
  const dis = useMemo(() => toLayer(region, lang, metric, stats, isCapital ? shorts : undefined, districtScores), [region, lang, metric, stats, shorts, isCapital, districtScores]);
  const anCountry: AnalyticsProps = { data: dataAll, scores: regionScores, metric: cMetric, onMetric: setCountryMetric, onIndex };
  const anRegion: AnalyticsProps = { data: dataAll, scores: districtScores, metric, onMetric: setCityMetric, onIndex };
  const regionScore = sel.regionId ? regionScores.get(sel.regionId) ?? null : null;
  const poiCounts = useMemo(() => {
    const c = Object.fromEntries(POI_KINDS.map(k => [k, 0])) as Record<PoiKind, number>;
    for (const f of pois?.features ?? []) c[f.properties.kind]++;
    return c;
  }, [pois]);

  const countryTotal = useMemo<Area | null>(() => {
    if (!country) return null;
    const pop: Record<string, number> = {};
    for (const f of country.features) for (const [y, v] of Object.entries(f.properties.population ?? {})) pop[y] = (pop[y] ?? 0) + v;
    return { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] }, properties: { id: "uz", kind: "republic", name: { ru: "Узбекистан" }, center: [0, 0], bbox: UZ_BBOX, population: pop } };
  }, [country]);

  const mask = useMemo(() => {
    if (level === "district" && districtArea) return maskFor([districtArea.geometry as Polygon]);
    if (level === "region" && regionArea) return maskFor([regionArea.geometry as Polygon]);
    if (country) return maskFor(country.features.map(f => f.geometry as Polygon));
    return null;
  }, [level, districtArea, regionArea, country]);

  const camera = useMemo(() => {
    const key = `${cameraKey}|${sel.regionId}|${sel.districtId}|${sel.poiId}|${!!region}|${!!pois}|${!!country}`;
    if (userFit && upload) return { bbox: upload.bbox, key: `user-${userFit}` };
    if (poi) return { center: poi.geometry.coordinates as [number, number], zoom: 17.3, key };
    if (districtArea) return { bbox: districtArea.properties.bbox, key };
    if (regionArea) return { bbox: regionArea.properties.bbox, key };
    return { bbox: UZ_BBOX, key };
  }, [cameraKey, sel.regionId, sel.districtId, sel.poiId, region, pois, country, poi, districtArea, regionArea, userFit, upload]);

  const padding = useMemo(() => (narrow
    ? { left: 20, right: 20, top: 120, bottom: panelOpen ? Math.round(window.innerHeight * 0.45) : 40 }
    : { left: panelOpen ? 440 : 40, right: 80, top: 110, bottom: 40 }), [narrow, panelOpen]);

  /* ---------- walking access, Tashkent only ---------- */
  useEffect(() => {
    if (!isCapital || tkMeta) return;
    fetch(TK + "city.json").then(r => (r.ok ? r.json() : null)).then(m => { if (m) setTkMeta(m); }).catch(() => {});
  }, [isCapital, tkMeta]);
  // leaving Tashkent turns it off (adjusted while rendering, not in an effect)
  if (!isCapital && (walkOn || walkB)) { setWalkOn(false); setWalkB(null); setX3d("off"); }
  const walkPops = useMemo(() => {
    const out: Record<string, number | undefined> = {};
    if (!isCapital || !region) return out;
    for (const d of region.features) { const g = TK_GEO[d.properties.id]; if (g) out[g] = trendForecast(d.properties.population)?.latest; }
    return out;
  }, [isCapital, region]);
  const walkCity = useMemo(() => (tkMeta ? walkFigures(tkMeta, null, walkPops) : null), [tkMeta, walkPops]);
  const walkGeo = sel.districtId ? TK_GEO[sel.districtId] ?? null : null;
  const walkHere = useMemo(() => (tkMeta && walkGeo ? walkFigures(tkMeta, walkGeo, walkPops) : null), [tkMeta, walkGeo, walkPops]);
  const walkFar = useMemo(() => {
    const out: Record<string, number | null> = {};
    if (!tkMeta) return out;
    for (const [g, m] of Object.entries(tkMeta.districts)) out[g] = walkMode === "m15" ? 1 - m.m15[4] : 1 - m[walkMode][2];
    return out;
  }, [tkMeta, walkMode]);
  const walkProp = useMemo(() => (walkOn && tkMeta ? { mode: walkMode, meta: tkMeta, far: walkFar } : null), [walkOn, tkMeta, walkMode, walkFar]);
  const toggleWalk = useCallback(() => {
    if (walkOn) {
      if (mapRef.current) resetExplode(mapRef.current);
      setX3d("off"); setWalkB(null); setWalkOn(false);
    } else {
      setTilt(true); setWalkOn(true);
      loadTk();   // facilities and cells for the routes, in the background
    }
  }, [walkOn]);
  const onBuilding = useCallback((b: { id: string | number | null; at: [number, number]; h: number | null }) => {
    const nb: WalkBuilding = { ...b, routes: undefined };
    setWalkB(nb);
    loadTk().then(d => (d ? routesFrom(b.at, d.sites) : null)).then(routes => setWalkB(cur => (cur === nb ? { ...nb, routes } : cur))).catch(() => setWalkB(cur => (cur === nb ? { ...nb, routes: null } : cur)));
  }, []);
  // a selected facility: the streets within 5, 10 and 15 minutes of it
  const catchKey = walkOn && poi ? poi.properties.id : null;
  useEffect(() => {
    if (!catchKey || !poi) return;
    const c = poi.geometry.coordinates as [number, number];
    catchmentOf(c).then(fc => setWalkCatch({ key: catchKey, fc })).catch(() => setWalkCatch({ key: catchKey, fc: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catchKey]);
  const walkCatchFc = walkCatch && walkCatch.key === catchKey ? walkCatch.fc : null;
  // the 3D layers: one square of the city pulled apart into plates
  const plateTexts = useCallback((st: CutStats) => {
    const k = walkMode === "m15" ? "school" : walkMode;
    const r100 = (n: number) => Math.round(n / 100) * 100;
    return {
      bld: [tw(lang, "plBld"), tw(lang, "plBldS", { n: fmt(lang, st.bld) })] as [string, string],
      roads: [tw(lang, "plRoads"), tw(lang, "plRoadsS", { km: fmt(lang, st.roadKm, 1), s: st.n.school, k: st.n.kindergarten, c: st.n.clinic })] as [string, string],
      pop: [tw(lang, "plPop"), tw(lang, "plPopS", { n: fmt(lang, r100(st.pop)) })] as [string, string],
      walk: [tw(lang, `plWalk_${k}` as WKey), st.far == null ? "" : tw(lang, "plWalkS", { p: pct(lang, st.far, 1) })] as [string, string],
      green: [tw(lang, "plGreen"), st.canopy == null ? "" : tw(lang, "plGreenS", { p: pct(lang, st.canopy, 1) })] as [string, string],
      sat: [tw(lang, "plSat"), tw(lang, "plSatS")] as [string, string],
    };
  }, [lang, walkMode]);
  const onX3d = useCallback(async () => {
    const map = mapRef.current;
    if (!map || x3d === "busy") return;
    if (x3d === "on") {
      setX3d("busy");
      try { await collapse(map); } catch { resetExplode(map); }
      setX3d("off");
      return;
    }
    setX3d("busy");
    setHover(null);
    try {
    const data = await loadTk();
    if (!data || !tkMeta) { setX3d("off"); return; }
    // from afar the buildings are not loaded yet: fly down to a block first
    if (map.getZoom() < 14.6) {
      const to = walkB ? walkB.at : districtArea ? districtArea.properties.center as [number, number] : (map.getCenter().toArray() as [number, number]);
      map.flyTo({ center: to, zoom: 15.4, pitch: 55, duration: 1600, essential: true });
      await new Promise<void>(res => map.once("moveend", () => res()));
      await new Promise<void>(res => { if (map.loaded()) res(); else map.once("idle", () => res()); });
    }
    const c = walkB ? { lng: walkB.at[0], lat: walkB.at[1] } : map.getCenter();
    const basemap3d = map.getStyle().layers.filter(l => l.type === "fill-extrusion" && !l.id.startsWith("tk-") && !l.id.startsWith("xp-")).map(l => l.id);
    const hide = [...TK_IDS, ...basemap3d, "pois", "pois-dot", "poi-sel", "districts-fill", "districts-line", "regions-line", "selected-line", "mask",
      "district-labels", "region-labels", "plot-fill", "plot-line", "plot-dot", "footprints-fill", "footprints-line"].filter(id => map.getLayer(id));
    const scale = data.cells ? data.cells.districts.map(g => { const p = walkPops[g], m = tkMeta.districts[g]; return p && m?.pop_model ? p / m.pop_model : 1; }) : [];
    const st = await explode(map, {
      center: { lng: c.lng, lat: c.lat }, metric: ACCESS_PROP[walkMode === "m15" ? "school" : walkMode].cell, data, hide,
      texts: plateTexts, popScale: di => scale[di] ?? 1, sidePad: narrow ? 40 : padding.left + 120,
    });
    setX3d(st ? "on" : "off");
    } catch (e) {
      console.warn("3D layers", e);
      resetExplode(map);
      setX3d("off");
    }
  }, [x3d, tkMeta, walkB, walkMode, walkPops, plateTexts, narrow, padding.left, districtArea]);
  useEffect(() => () => { if (mapRef.current) resetExplode(mapRef.current); }, []);
  // walking switched off by leaving Tashkent: the plates must not stay on the map
  useEffect(() => { if (!walkOn && mapRef.current && isExploded()) resetExplode(mapRef.current); }, [walkOn]);
  // the button in the top bar: from anywhere in the country straight into Tashkent in 3D
  const open3d = useCallback(() => {
    if (isCapital) { toggleWalk(); return; }
    go({ regionId: CAPITAL, districtId: null, poiId: null });
    setTilt(true); setWalkOn(true);
    loadTk();
  }, [isCapital, toggleWalk, go]);
  // the analytics button: the Tashkent sheet, open on the census tab
  const openCensus = useCallback(() => {
    if (!isCapital) go({ regionId: CAPITAL, districtId: null, poiId: null });
    setDash({ kind: "city", tab: "census", focus: null });
  }, [isCapital, go]);
  const census = (
    <CensusTab lang={lang} upload={upload} autoplay={tourPlay}
      setUpload={u => { setUpload(u); if (!u) setUserOnMap(false); }}
      onOpen={id => { setDash(null); go({ regionId: CAPITAL, districtId: id, poiId: null }); }}
      onShowUpload={() => { setDash(null); setUserOnMap(true); setUserFit(n => n + 1); }} />
  );
  /* ---------- the guided tour: each step sets the app to what it describes ---------- */
  // the 3D layers wait for the walking view and its data; the step asks, the effect below starts them when ready
  const tourX3d = useRef(false);
  useEffect(() => {
    if (!tourX3d.current || !walkOn || !tkMeta || x3d !== "off") return;
    tourX3d.current = false;
    onX3d();
  }, [tourX3dAsk, walkOn, tkMeta, x3d, onX3d]);
  const tourUpload = useRef<Upload | null>(null);
  const endTour = useCallback(() => {
    setTouring(false);
    setTourSearch(null);
    tourX3d.current = false;
    // the sample file belongs to the tour, not to the reader
    if (tourUpload.current) { setUpload(u => (u === tourUpload.current ? null : u)); setUserOnMap(false); tourUpload.current = null; }
  }, []);
  const tourSteps: TourStep[] = (() => {
    const YUNUSOBOD = "1726266", HOME: [number, number] = [69.2846, 41.3641];
    const map = () => mapRef.current;
    const later = (ms: number, f: () => void) => { const id = window.setTimeout(f, ms); return () => window.clearTimeout(id); };
    const flat = () => { if (x3d !== "off") { if (map()) resetExplode(map()!); setX3d("off"); } };
    const calm = () => { flat(); setTourSearch(null); setPlot(null); setPickingFor(null); setWalkB(null); setWalkOn(false); };
    const country = () => { setDash(null); calm(); if (sel.regionId) go({ regionId: null, districtId: null, poiId: null }); };
    const city = () => { setDash(null); calm(); if (sel.regionId !== CAPITAL || sel.districtId) go({ regionId: CAPITAL, districtId: null, poiId: null }); };
    const district = () => { if (sel.districtId !== YUNUSOBOD || sel.poiId) go({ regionId: CAPITAL, districtId: YUNUSOBOD, poiId: null }); };
    const walking = () => { setDash(null); setTourSearch(null); setPlot(null); setPickingFor(null); district(); setTilt(true); setWalkOn(true); loadTk(); };
    const fly = (to: { center: [number, number]; zoom: number; pitch: number; bearing: number }, ms = 1800) =>
      map()?.flyTo({ ...to, duration: ms, essential: true });
    const sheet = () => { calm(); if (sel.regionId !== CAPITAL || sel.districtId) go({ regionId: CAPITAL, districtId: null, poiId: null }); setDash({ kind: "city", tab: "census", focus: null }); };
    return [
      { id: "country", run: () => { country(); loadCensus(); }, target: ".panel" },
      { id: "countryDash", run: () => { country(); setDash({ kind: "country", tab: "overview", focus: null }); }, target: ".dash .tabs" },
      { id: "index", run: () => { country(); setDash({ kind: "country", tab: "index", focus: null }); }, target: "#tab-panel" },
      // the 3D data loads in the background while the reader looks at the city
      { id: "city", run: () => { city(); return later(1500, () => { loadTk(); }); }, target: ".panel" },
      { id: "search", run: () => { city(); loadAllRegions(); setTourSearch(tourText(lang).ui.query); }, target: ".topbar .search" },
      { id: "district", run: () => {
        setDash(null); calm(); district();
        return later(sel.districtId === YUNUSOBOD ? 0 : 1300, () => fly({ center: [69.2771, 41.3678], zoom: 16.3, pitch: 60, bearing: -30 }));
      }, target: ".topbar .chips" },
      { id: "sim", run: () => {
        setDash(null); calm(); district(); setPlot({ at: HOME, districtId: YUNUSOBOD });
        return later(sel.districtId === YUNUSOBOD ? 0 : 1300, () => fly({ center: HOME, zoom: 13.3, pitch: 35, bearing: 0 }, 1400));
      }, target: "#sim" },
      { id: "walk", run: () => {
        flat(); setWalkB(null); walking();
        // after the walking view has set its own tilt
        return later(sel.districtId === YUNUSOBOD ? 500 : 1300, () => fly({ center: [69.2846, 41.3560], zoom: 14.7, pitch: 58, bearing: -18 }, 2000));
      }, target: ".wk-legend, .panel .wk-card" },
      { id: "routes", run: () => {
        flat(); walking();
        onBuilding({ id: null, at: HOME, h: null });
        return later(sel.districtId === YUNUSOBOD ? 0 : 1300, () => fly({ center: HOME, zoom: 15.6, pitch: 55, bearing: -10 }, 1600));
      }, target: ".wk-bcard" },
      { id: "layers", run: () => {
        walking();
        if (!walkB) onBuilding({ id: null, at: HOME, h: null });
        tourX3d.current = true; setTourX3dAsk(n => n + 1);
        return () => { tourX3d.current = false; };
      }, target: ".wk-x3d" },
      { id: "census", run: () => { sheet(); setTourPlay(n => n + 1); }, target: "#cz-model, .topbar .chip-an" },
      { id: "upload", run: () => {
        sheet();
        if (upload) return;
        let live = true;
        fetch("/samples/example-sites.geojson").then(r => r.text()).then(text => {
          if (!live) return;
          const u = parseGeoText(text, "example-sites.geojson");
          tourUpload.current = u; setUpload(u);
        }).catch(() => {});
        return () => { live = false; };
      }, target: ".cz-up, .cz-head .cz-btn.is-dark" },
      { id: "export", run: sheet, target: ".dash .dl, .topbar .lang" },
    ];
  })();
  const walkCard = isCapital && tkMeta && (level === "region" ? walkCity : walkHere)
    ? <WalkCard lang={lang} fig={(level === "region" ? walkCity : walkHere)!} city={level === "region" ? null : walkCity} mode={walkMode} on={walkOn}
        onToggle={toggleWalk} onMode={m => { setWalkMode(m); if (!walkOn) toggleWalk(); }} />
    : null;

  /* ---------- search ---------- */
  const loadAllRegions = useCallback(() => {
    if (!country) return;
    for (const f of country.features) {
      const id = f.properties.id;
      if (!allRegions[id]) loadRegion(id).then(fc => fc && setAllRegions(a => ({ ...a, [id]: fc }))).catch(() => {});
    }
  }, [country, allRegions]);

  const searchItems = useMemo<SearchItem[]>(() => {
    if (!country) return [];
    const terms = (n: AreaProps["name"]) => norm(Object.values(n ?? {}).join(" "));
    const items: SearchItem[] = country.features.map(f => ({
      key: `r:${f.properties.id}`, type: "region", title: nameOf(f.properties.name, lang), sub: translate(lang, "country"),
      terms: terms(f.properties.name), regionId: f.properties.id,
    }));
    for (const [rid, fc] of Object.entries(allRegions)) {
      const rname = nameOf(country.features.find(f => f.properties.id === rid)?.properties.name, lang);
      for (const f of fc.features) items.push({
        key: `d:${rid}/${f.properties.id}`, type: "district", title: nameOf(f.properties.name, lang), sub: rname,
        terms: terms(f.properties.name), regionId: rid, districtId: f.properties.id,
      });
    }
    if (pois && region && sel.regionId) for (const f of pois.features) {
      if (!f.properties.name && !f.properties.ref) continue;
      const d = region.features.find(x => x.properties.id === f.properties.districtId);
      items.push({
        key: `p:${f.properties.id}`, type: "poi", title: poiName(f.properties, lang), sub: `${kindOne(lang, f.properties.kind)}${d ? " · " + nameOf(d.properties.name, lang) : ""}`,
        terms: norm([...Object.values(f.properties.name ?? {}), f.properties.ref ? `№${f.properties.ref} ${f.properties.ref}-maktab` : ""].join(" ")), regionId: sel.regionId, districtId: f.properties.districtId ?? undefined, poiId: f.properties.id,
      });
    }
    return items;
  }, [country, allRegions, pois, region, sel.regionId, lang]);

  /* ---------- callbacks for the map ---------- */
  const poiTitle = useCallback((id: string) => {
    const f = pois?.features.find(x => x.properties.id === id);
    if (!f) return null;
    return { title: poiName(f.properties, lang), sub: kindOne(lang, f.properties.kind) };
  }, [pois, lang]);

  const areaSub = useCallback((kind: "region" | "district", id: string) => {
    const fc = kind === "region" ? country : region;
    const f = fc?.features.find(x => x.properties.id === id);
    const idx = (kind === "region" ? cMetric : metric) === "urgency" ? (kind === "region" ? regionScores : districtScores).get(id)?.index : null;
    if (idx != null) return `${ta(lang, "m_urgency")}: ${ta(lang, "idxScore", { v: fmt(lang, idx) })}`;
    if (kind === "district" && f && metric !== "growth" && metric !== "urgency") {
      const v = METRIC_SPEC[metric].value(f.properties, stats);
      return v == null ? "" : translate(lang, metric === "schools" ? "tipSchools" : "tipKinder", { v: METRIC_SPEC[metric].label(lang, v) });
    }
    const fc2 = trendForecast(f?.properties.population);
    return fc2 ? `${fmt(lang, fc2.latest)} · ${signedPct(lang, fc2.cagr)} ${translate(lang, "growth").toLowerCase()}` : "";
  }, [country, region, lang, metric, stats, cMetric, regionScores, districtScores]);

  const toggleKind = (k: PoiKind) => setKinds(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  /* ---------- breadcrumbs ---------- */
  const crumbs: Array<{ label: string; to: Selection }> = [{ label: t("country"), to: { regionId: null, districtId: null, poiId: null } }];
  if (regionArea) crumbs.push({ label: nameOf(regionArea.properties.name, lang), to: { regionId: sel.regionId, districtId: null, poiId: null } });
  if (districtArea) crumbs.push({ label: nameOf(districtArea.properties.name, lang), to: { regionId: sel.regionId, districtId: sel.districtId, poiId: null } });
  if (poi) crumbs.push({ label: poiName(poi.properties, lang), to: sel });

  /* ---------- panel ---------- */
  let panel: React.ReactNode = <div className="p-body"><p className="muted">{error ? t("loadError") : t("loading")}</p></div>;
  if (country && level === "country") {
    panel = <CountryPanel lang={lang} regions={country.features} total={countryTotal} onPick={id => go({ regionId: id, districtId: null, poiId: null })} onDashboard={() => setDash({ kind: "country", tab: "overview", focus: null })} an={anCountry} />;
  } else if (regionArea && level === "region" && region && isCapital) {
    panel = <CityPanel lang={lang} region={regionArea} districts={region.features} stats={stats} facData={facData} metric={cityMetric} onMetric={setCityMetric}
      poiCounts={poiCounts} shorts={shorts} onDashboard={() => setDash({ kind: "city", tab: "overview", focus: null })} an={anRegion} regionScore={regionScore} regionIds={regionIds} walk={walkCard}
      onPick={id => go({ regionId: sel.regionId, districtId: id, poiId: null })} onBack={() => go({ regionId: null, districtId: null, poiId: null })} />;
  } else if (regionArea && level === "region" && region) {
    panel = <RegionPanel lang={lang} region={regionArea} districts={region.features} onPick={id => go({ regionId: sel.regionId, districtId: id, poiId: null })} onBack={() => go({ regionId: null, districtId: null, poiId: null })}
      an={anRegion} regionScore={regionScore} regionIds={regionIds} />;
  } else if (regionArea && districtArea && poi) {
    panel = <PlacePanel lang={lang} poi={poi} district={districtArea} facility={facByPoi.get(poi.properties.id) ?? null} facData={facData}
      stats={isCapital ? stats : null} onBack={() => go({ ...sel, poiId: null })} />;
  } else if (regionArea && districtArea) {
    panel = <DistrictPanel lang={lang} region={regionArea} district={districtArea} siblings={region?.features ?? []} shorts={isCapital ? shorts : undefined} pois={districtPois} kinds={kinds} onToggleKind={toggleKind} stats={stats} facData={facData}
      coverage={dataIndex?.regions.find(r => r.id === sel.regionId) ?? null}
      onPoi={id => go({ ...sel, poiId: id })} onBack={() => go({ regionId: sel.regionId, districtId: null, poiId: null })} an={anRegion} walk={walkCard}
      sim={{ plot: plotHere?.at ?? null, nearby, picking, onPick: () => setPickingFor(picking ? null : sel.districtId), onClear: () => { setPlot(null); setPickingFor(null); } }} />;
  }

  return (
    <div className="app">
      <MapView
        lang={lang} level={level} sel={sel}
        regions={reg.areas} regionLabels={reg.labels} districts={dis.areas} districtLabels={level === "region" ? dis.labels : null}
        mask={mask} pois={pois} footprints={footprints} models={models} kinds={kinds}
        camera={camera} tilt={tilt} padding={padding}
        onRegion={id => go({ regionId: id, districtId: null, poiId: null })}
        onDistrict={id => go({ regionId: sel.regionId, districtId: id, poiId: null })}
        onPoi={id => go({ ...sel, poiId: id })}
        onHover={setHover}
        onMap={m => { mapRef.current = m; m?.on("zoomend", () => setMapZoom(m.getZoom())); if (process.env.NODE_ENV !== "production") (window as unknown as { __map?: MLMap | null }).__map = m; }}
        walk={walkProp} walkSel={walkOn ? walkB : null} walkCatch={walkCatchFc} onBuilding={onBuilding} frozen={x3d !== "off"}
        user={userOnMap ? upload?.fc ?? null : null}
        poiTitle={poiTitle}
        areaSub={areaSub}
        picking={picking && level === "district"}
        plot={plotMap}
        onPlot={at => {
          // only a point inside the selected district; elsewhere picking simply goes on
          if (!sel.districtId || (districtArea && !contains(districtArea.geometry, at))) return;
          setPlot({ at, districtId: sel.districtId });
          setPickingFor(null);
        }}
      />

      {picking && level === "district" && <div className="pick-hint" role="status">{ta(lang, "simPickHint")}</div>}
      {userOnMap && upload && !picking && (
        <div className="user-pill" role="status">
          <i aria-hidden="true" />{tc(lang, "map.user", { name: upload.name || "—", n: tc(lang, "up.n", { n: fmt(lang, upload.n) }) })}
          <button onClick={() => setUserOnMap(false)}>{tc(lang, "up.remove")}</button>
        </div>
      )}
      {walkOn && tkMeta && !(narrow && walkB && x3d === "off") && (
        <WalkLegend lang={lang} mode={walkMode} onMode={setWalkMode} zoomedIn={mapZoom >= 12.4} x3d={x3d} onX3d={onX3d} catchment={!!walkCatchFc} />
      )}
      {walkOn && walkB && x3d === "off" && <WalkBuildingCard lang={lang} b={walkB} onClose={() => setWalkB(null)} />}

      {/* top bar */}
      <div className="topbar">
        <div className="brandbox">
          <Image src="/brand/logo-mark.svg" alt="" width={32} height={32} priority />
          <div className="brand-txt"><span className="brand-name">Shahar Pulse</span><span className="brand-sub">{t("appSub")}</span></div>
        </div>
        <SearchBox lang={lang} items={searchItems} onFocus={loadAllRegions} demo={tourSearch}
          onPick={i => go({ regionId: i.regionId, districtId: i.districtId ?? null, poiId: i.poiId ?? null })} />
        <div className="chips" role="group" aria-label={t("catAria")}>
          <button className="chip chip-3d" aria-pressed={walkOn} onClick={open3d} title={tw(lang, "wk3dAria")} aria-label={tw(lang, "wk3dAria")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></svg>
            {tw(lang, "wk3d")}
          </button>
          <button className="chip chip-3d chip-an" aria-pressed={dash?.kind === "city" && dash.tab === "census"} onClick={openCensus} title={tc(lang, "chip.aria")} aria-label={tc(lang, "chip.aria")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" /></svg>
            {tc(lang, "chip")}
          </button>
          {(level === "district" || (level === "region" && isCapital)) && POI_KINDS.map(k => (
              <button key={k} className="chip" aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
                <i style={{ background: `var(--k-${k})` }} aria-hidden="true" />{kindLabel(lang, k)}
              </button>
          ))}
        </div>
        <button className="chip chip-tour" aria-pressed={touring} onClick={() => (touring ? endTour() : setTouring(true))} title={tourText(lang).ui.startAria} aria-label={tourText(lang).ui.startAria}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
          {tourText(lang).ui.start}
        </button>
        <div className="lang" role="group" aria-label={t("langAria")}>
          {(["ru", "uz", "en"] as Lang[]).map(l => (
            <button key={l} lang={l === "uz" ? "uz-Latn" : l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
          ))}
        </div>
      </div>

      {/* side panel */}
      <aside className={`panel ${panelOpen ? "is-open" : ""}`} aria-label={crumbs[crumbs.length - 1].label}>
        <nav className="crumbs" aria-label="breadcrumbs">
          <ol>
            {crumbs.map((c, i) => (
              <li key={i}>
                {i < crumbs.length - 1
                  ? <button onClick={() => go(c.to)}>{c.label}</button>
                  : <span aria-current="location">{c.label}</span>}
              </li>
            ))}
          </ol>
          {narrow && (
            <button className="sheet-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen(o => !o)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={panelOpen ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} /></svg>
            </button>
          )}
        </nav>
        <div className="panel-scroll" key={`${level}-${sel.regionId}-${sel.districtId}-${sel.poiId}`}>{panel}</div>
      </aside>

      {/* map controls */}
      <div className="controls">
        <button className="ctl" aria-label={tilt ? t("tilt2d") : t("tilt3d")} title={tilt ? t("tilt2d") : t("tilt3d")} onClick={() => setTilt(v => !v)}>
          <span className="ctl-3d">{tilt ? "2D" : "3D"}</span>
        </button>
        <button className="ctl" aria-label={t("resetNorth")} title={t("resetNorth")} onClick={() => mapRef.current?.easeTo({ bearing: 0, duration: 500 })}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l4 9h-8z" fill="#A63D2A" stroke="none" /><path d="M12 21l-4-9h8z" fill="#9AA7B5" stroke="none" /></svg>
        </button>
        <div className="ctl-group">
          <button className="ctl" aria-label={t("zoomIn")} title={t("zoomIn")} onClick={() => mapRef.current?.zoomIn()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg>
          </button>
          <button className="ctl" aria-label={t("zoomOut")} title={t("zoomOut")} onClick={() => mapRef.current?.zoomOut()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" /></svg>
          </button>
        </div>
      </div>

      {dash?.kind === "city" && regionArea && region && isCapital && (
        <CityDashboard lang={lang} region={regionArea} districts={region.features} stats={stats} facData={facData} shorts={shorts}
          data={dataAll} scores={districtScores} weights={weights} onWeights={setWeights}
          tab={dash.tab} onTab={tab => setDash(d => (d ? { ...d, tab } : d))} focus={dash.focus} onFocus={focus => setDash(d => (d ? { ...d, focus } : d))}
          onClose={closeDash} onPick={id => { setDash(null); go({ regionId: CAPITAL, districtId: id, poiId: null }); }} census={census} />
      )}
      {dash?.kind === "country" && country && (
        <CountryDashboard lang={lang} regions={country.features} total={countryTotal} index={dataIndex}
          data={dataAll} scores={regionScores} weights={weights} onWeights={setWeights}
          tab={dash.tab} onTab={tab => setDash(d => (d ? { ...d, tab } : d))} focus={dash.focus} onFocus={focus => setDash(d => (d ? { ...d, focus } : d))}
          onClose={closeDash} onPick={id => { setDash(null); go({ regionId: id, districtId: null, poiId: null }); }} />
      )}

      {touring && <Tour lang={lang} steps={tourSteps} onClose={endTour} />}

      {hover && (
        <div className="tip" style={{ left: hover.x, top: hover.y }} role="presentation">
          <b>{hover.title}</b>{hover.sub && <span>{hover.sub}</span>}
        </div>
      )}
    </div>
  );
}
