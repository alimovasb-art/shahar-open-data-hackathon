# Shahar Pulse: web app

Map of Uzbekistan with official statistics by region and district: population and where its growth comes from, schools and kindergartens, doctors, housing, incomes, utilities, heat and air quality, and Uzbekistan next to its neighbours. A 0–100 pressure index compares areas with each other, with weights the reader can change. Schools, kindergartens, clinics and hospitals are shown on the map, some as 3D models. Russian, Uzbek and English.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

Rebuilding the data (optional; the built files are in `public/data`):

```bash
cd scripts/data
npm install
npm run all      # boundaries, facilities, index, SOATO keys, official statistics
npm run env      # heat, air quality, World Bank comparison
npm run access   # distance from homes to the nearest school
```

## How it is put together

- Next.js 16 (App Router). The map is client-only: `src/components/ClientMap.tsx` loads `MapApp` with `ssr: false`.
- MapLibre GL **5.x** with the OpenFreeMap "liberty" basemap (no API key). Stay on 5.x: deck.gl 9.4 reads `map.transform`, which MapLibre 6 removed, and the 3D layer breaks.
- deck.gl `ScenegraphLayer` in an interleaved `MapboxOverlay` draws the GLB models from zoom 14.6 up.
- The view is kept in the address bar (`#r=<region>&d=<district>&p=<facility>`), so any view can be shared as a link. With no hash the app opens on the whole country; Tashkent city is `#r=1726` and is offered first in the country panel.
- Regions and districts are keyed by their SOATO code, the official administrative classifier used by the Statistics Agency: `1700` is the country, `1726` is Tashkent city, `1726266` is Yunusobod. Data files are named the same way (`geo/regions/1726.json`, `poi/1726.json`). The earlier readable ids are kept in `slug`, and old links that use them still open.

| Path | What it holds |
|---|---|
| `src/components/MapApp.tsx` | state, data loading, index scores, search, breadcrumbs, side panel |
| `src/components/MapView.tsx` | MapLibre + deck.gl layers, picking, camera |
| `src/components/Panels.tsx` | country, region, district and facility panels |
| `src/components/Dashboard.tsx` | the "in figures" sheets for the country and for Tashkent |
| `src/components/Analytics.tsx` | analytics tabs, index weights, region and district passports |
| `src/lib/analytics.ts` | area profiles, school-age projection, pressure index |
| `src/lib/` (other) | types, i18n (ru/uz/en), number formatting and trend forecast, basemap style tweaks |
| `public/data/` | boundaries, population, facilities and statistics, keyed by SOATO (built by `scripts/data/`) |
| `public/models/` | 3D models and their licences |

## Analytics

All figures come from the files in `public/data/stats`; `src/lib/analytics.ts` holds every formula.

- **Where growth comes from.** Natural increase (births minus deaths) and net migration (arrivals minus departures, moves within the country included), each per 1,000 residents of the same year.
- **School-age children in 2030.** SIAT publishes children by age band (0–2, 3–5, 6–7, 8–15, 16–17). Each band is spread evenly over its years and moved forward to 2030, so the children who will be 6–17 then are counted from today's ages. Moves in and out are not included.
- **Pressure index, 0–100.** Each factor (growth in school-age children, pupils per school, preschool coverage, net migration, natural increase, doctors per 10,000, extra hot days) is rescaled between the lowest and highest value among the areas compared, then averaged with the reader's weights (0–3). It compares areas with each other and does not grade anyone's work. Factors an area has no data for are left out of its average, and the count of factors used is shown. The district index leaves doctors out, because doctors are counted where they work.
- **Distance to school.** Straight-line distance from each populated 100 m cell of WorldPop 2020 to the nearest school in OpenStreetMap. Regions where the map holds under 90% of the official number of schools are hatched, because their distances come out too long. Clinics and kindergartens are mapped too sparsely, so their distances are not shown.
- **Heat and air.** Days reaching 35 °C at each regional capital (ERA5-Land reanalysis, one model for every year), 2000–2009 against 2016–2025; PM2.5 from the CAMS model (about 40 km grid). Both are model estimates, not station measurements.

## Data and licences

- Official statistics: Statistics Agency of Uzbekistan, SIAT open data API (`api.siat.stat.uz`), CC BY 4.0. Each chart links to its SIAT table; the list of tables is in `public/data/stats/indicators.json` (`meta`).
- Tashkent schools and kindergartens by district: toshstat.uz reports, links in the district panel.
- Gridded population: WorldPop, constrained 2020, UN-adjusted, 100 m (DOI 10.5258/SOTON/WP00685), CC BY 4.0.
- Heat: Open-Meteo Historical Weather API, ERA5-Land (Copernicus / ECMWF), CC BY 4.0.
- Air quality: Open-Meteo Air Quality API, CAMS (Copernicus), CC BY 4.0.
- Neighbouring countries: World Bank, World Development Indicators, CC BY 4.0.
- Boundaries and facilities: © OpenStreetMap contributors, ODbL.
- 3D models: "Schoolhouse", "House" and "Hospital" by Poly by Google, via Poly Pizza, CC BY 3.0, modified. Details in `public/models/LICENSES.md`.
- The population forecast to 2030 extends the average annual growth of 2021–2026. It is a trend line, not an official projection.
