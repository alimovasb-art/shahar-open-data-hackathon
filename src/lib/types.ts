// Shapes of the static data in public/data (written by scripts/data).
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";

export type Lang = "ru" | "uz" | "en";
export type Names = { ru?: string; uz?: string; en?: string; local?: string };
export type Years = Record<string, number>;

/** Regions and districts are keyed by their SOATO code (the official administrative classifier). */
export const CAPITAL = "1726"; // Tashkent city

export type AreaProps = {
  /** SOATO code, e.g. "1726" (Tashkent city) or "1726266" (Yunusobod) */
  id: string;
  /** the earlier readable id, still accepted in old links */
  slug?: string;
  kind: "region" | "city" | "republic" | "district";
  regionId?: string;
  osm?: number;
  soato?: string | null;
  name: Names;
  center: [number, number];
  bbox: [number, number, number, number];
  population?: Years | null;
  /** cities with no boundary of their own in OSM, counted separately from this area's population */
  includes?: Array<{ id: string; kind: string; name: Names; center: [number, number]; population?: Years | null }>;
};
export type AreaFC = FeatureCollection<Geometry, AreaProps>;

export type PoiKind = "school" | "kindergarten" | "clinic" | "hospital";
export const POI_KINDS: PoiKind[] = ["school", "kindergarten", "clinic", "hospital"];

export type PoiProps = {
  id: string;
  kind: PoiKind;
  regionId: string;
  districtId?: string | null;
  name?: Names;
  addr?: string;
  capacity?: string | number;
  beds?: string | number;
  operator?: string;
  phone?: string;
  website?: string;
  levels?: string | number;
  opening_hours?: string;
  isced?: string;
  grades?: string;
  ref?: string | number;
};
export type Poi = Feature<Point, PoiProps>;
export type PoiFC = FeatureCollection<Point, PoiProps>;

export type ModelSpec = {
  url: string;
  sizeMeters: number;
  orientation: [number, number, number];
  translation?: [number, number, number];
  source?: string;
  author?: string;
  licence?: string;
  attribution?: string;
};
export type ModelsManifest = Partial<Record<PoiKind, ModelSpec>> & { deckProps?: Record<string, unknown> };

// Tashkent detail (official school / kindergarten statistics), see code/prototype/data
export type TashkentStats = {
  asOf: Record<Lang, string>;
  city: {
    householdSize: number;
    shareSchoolAge: number;
    shareAge3to6: number;
    pupilsPerSchool: number;
    coverage3to6: number;
    lackingSchools?: number;
  };
  districts: Array<{
    /** district SOATO code */
    id: string;
    slug?: string;
    short?: Names;
    schools: number;
    schoolsYear: string;
    pupils: number;
    preschools: number;
    preschoolKids: number;
    preschoolPlaces: number;
    coverage3to6: number;
    sources: Record<string, string | null>;
  }>;
};

export type Level = "country" | "region" | "district";
export type Selection = { regionId: string | null; districtId: string | null; poiId: string | null };

export type DataIndex = {
  regions: Array<{ id: string; officialSchools?: number; officialSchoolsYear?: string; osmSchoolCoverage?: number; poiCounts?: Record<PoiKind, number> }>;
};

/* ---------- per-facility figures (public/data/facilities/<region SOATO>.json) ---------- */
export type Figure = { value: number; asOf?: string; source?: string } | null;

export type FacilitySource = { id: string; title: string; publisher?: string; url?: string; asOf?: string; licence?: string | null };

export type FacilityItem = {
  id: string;
  kind: "school" | "kindergarten";
  poiId: string | null;
  match?: string | null;
  districtId?: string | null;
  name?: Names;
  number?: string | null;
  addr?: string | null;
  coords?: [number, number] | null;
  ownership?: "state" | "private" | null;
  school?: { pupils?: number | null; classes?: number | null; capacity?: number | null; shifts?: number | null; teachers?: number | null; languages?: string[] | null; grades?: string | null };
  kindergarten?: { capacity?: number | null; children?: number | null; groups?: number | null; queue?: number | null; ages?: string | null };
  /** name and type exactly as in the official registry */
  registryName?: string;
  registryType?: string;
  status?: string;
  asOf?: string;
  source?: string;
};

export type FacilityCity = {
  kindergartenQueue?: Figure;
  kindergartenPlaceShortage?: Figure;
  kindergartenPlacesPlannedBy2030?: Figure;
  preschoolCoveragePct?: Figure;
  preschoolCoverageTarget2030Pct?: Figure;
  schoolPlaceShortage?: Figure;
  schoolPlaceShortageForecast2030?: Figure;
  nationalKindergartenQueue?: Figure;
  stateKindergartensInRegistry?: Figure;
};

export type FacilityDistrict = {
  kindergartenQueue?: Figure;
  kindergartenCoveragePct2023?: Figure;
  kindergartenCoveragePctPlan2026?: Figure;
  stateKindergartensInRegistry?: Figure;
  nonStateKindergartensInRegistry?: Figure;
};

export type FacilityData = {
  generatedAt?: string;
  regionId?: string;
  sources: FacilitySource[];
  coverage?: Partial<Record<"school" | "kindergarten", { official?: number; withData?: number; matchedToMap?: number }>>;
  city?: FacilityCity;
  districts?: Record<string, FacilityDistrict>;
  items: FacilityItem[];
};
