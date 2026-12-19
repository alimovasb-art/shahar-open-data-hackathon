import type { AccessFile, BenchFile, EnvFile, IndicatorsFile } from "./analytics";
import { CAPITAL, type AreaFC, type FacilityData, type DataIndex, type ModelsManifest, type PoiFC, type TashkentStats } from "./types";

const cache = new Map<string, Promise<unknown>>();

function load<T>(url: string, optional = false): Promise<T | null> {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url).then(r => {
        if (!r.ok) {
          if (optional) return null;
          throw new Error(`${r.status} ${url}`);
        }
        return r.json();
      })
    );
  }
  return cache.get(url) as Promise<T | null>;
}

export const loadCountry = () => load<AreaFC>("/data/geo/country.json");
export const loadRegion = (id: string) => load<AreaFC>(`/data/geo/regions/${id}.json`);
export const loadPoi = (id: string) => load<PoiFC>(`/data/poi/${id}.json`, true);
export const loadFootprints = (id: string) => load<GeoJSON.FeatureCollection>(`/data/footprints/${id}.json`, true);
export const loadModels = () => load<ModelsManifest>("/models/models.json", true);
export const loadTashkent = () => load<TashkentStats>(`/data/stats/${CAPITAL}.json`, true);
export const loadFacilities = (regionId: string) => load<FacilityData>(`/data/facilities/${regionId}.json`, true);
export const loadIndex = () => load<DataIndex>("/data/index.json", true);
export const loadIndicators = () => load<IndicatorsFile>("/data/stats/indicators.json", true);
export const loadEnvironment = () => load<EnvFile>("/data/stats/environment.json", true);
export const loadAccess = () => load<AccessFile>("/data/stats/access.json", true);
export const loadBenchmarks = () => load<BenchFile>("/data/stats/benchmarks.json", true);
