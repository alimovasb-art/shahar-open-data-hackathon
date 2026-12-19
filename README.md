# Shahar: web app

Map of Uzbekistan with population trends by region and district, and schools, kindergartens, clinics and hospitals shown on the map, some as 3D models. Russian, Uzbek and English.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

## How it is put together

- Next.js 16 (App Router). The map is client-only: `src/components/ClientMap.tsx` loads `MapApp` with `ssr: false`.
- MapLibre GL **5.x** with the OpenFreeMap "liberty" basemap (no API key). Stay on 5.x: deck.gl 9.4 reads `map.transform`, which MapLibre 6 removed, and the 3D layer breaks.
- deck.gl `ScenegraphLayer` in an interleaved `MapboxOverlay` draws the GLB models from zoom 14.6 up.
- The view is kept in the address bar (`#r=<region>&d=<district>&p=<facility>`), so any view can be shared as a link. With no hash the app opens on the whole country; Tashkent city is `#r=1726` and is offered first in the country panel.
- Regions and districts are keyed by their SOATO code, the official administrative classifier used by the Statistics Agency: `1726` is Tashkent city, `1726266` is Yunusobod. Data files are named the same way (`geo/regions/1726.json`, `poi/1726.json`). The earlier readable ids are kept in `slug`, and old links that use them still open.

| Path | What it holds |
|---|---|
| `src/components/MapApp.tsx` | state, data loading, search, breadcrumbs, side panel |
| `src/components/MapView.tsx` | MapLibre + deck.gl layers, picking, camera |
| `src/components/Panels.tsx` | country, region, district and facility panels |
| `src/lib/` | types, i18n (ru/uz/en), number formatting and trend forecast, basemap style tweaks |
| `public/data/` | boundaries, population, facilities, keyed by SOATO (built by `scripts/data/`, `npm run all`; step `04-soato.mjs` switches the keys) |
| `public/models/` | 3D models and their licences |

## Data and licences

- Boundaries and facilities: © OpenStreetMap contributors, ODbL.
- Population 2021–2026: Statistics Agency of Uzbekistan, SIAT table 246.
- Tashkent schools and kindergartens: toshstat.uz reports, links in the district panel.
- 3D models: "Schoolhouse", "House" and "Hospital" by Poly by Google, via Poly Pizza, CC BY 3.0, modified. Details in `public/models/LICENSES.md`.
- The forecast to 2030 extends the average annual growth of 2021–2026. It is a trend line, not an official projection.
