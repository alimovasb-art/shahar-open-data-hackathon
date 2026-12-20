# Shahar Pulse

**District analytics for Uzbekistan on a map.** Official statistics for every region and district, the 2026 census for the 12 districts of Tashkent, and walking access from each of Tashkent's 257,228 buildings to the nearest school, kindergarten, clinic and park, in 3D. Russian, Uzbek and English.

Open Data Challenge, IT Park Tashkent, December 2026 · Social sector track: population and agricultural census.

**Live demo: [shahar-pulse.vercel.app](https://shahar-pulse.vercel.app/#r=1726)** (opens on Tashkent; press **Tour** in the top bar for a walk through every feature).

![Tashkent in 3D: every building coloured by the minutes on foot to the nearest school](docs/screenshots/walk-3d.jpg)

| | |
|---|---|
| ![Six layers of one square kilometre](docs/screenshots/layers.jpg) | ![The census tab: districts in 3D](docs/screenshots/census.jpg) |
| **3D layers.** One square kilometre pulled apart into six plates: satellite, greenery and water, minutes on foot, residents, streets with facilities, buildings. | **Census 2026 and forecast.** The 12 districts as 3D blocks; height and colour are the chosen indicator, and the years play from 2010 to 2035. |

## Team

| | Role |
|---|---|
| **Azizbek Alimov** | web app: interface and map |
| **Asilbek Asqarov** | data analysis, methodology, presentation |
| **Asan Ashirov** | team lead, data and geoanalytics |

## Contents

- [The problem](#the-problem)
- [What the app does](#what-the-app-does)
- [Guided tour](#guided-tour)
- [Run it](#run-it)
- [Where the data comes from](#where-the-data-comes-from)
- [How the figures are calculated](#how-the-figures-are-calculated)
- [How it is built](#how-it-is-built)
- [Speed](#speed)

## The problem

Tashkent grows by about 2% a year, and the growth is uneven: whole districts of new housing are built faster than schools, kindergartens and clinics. The figures in the app show where:

| | Tashkent, 2026 |
|---|---|
| Residents, 2026 census | 3,224,838 |
| Pupils who do not study in the first shift | 153,801, 27.4% (school register, data.egov.uz) |
| Residents more than 15 minutes' walk from a school | ≈ 533,000, 16.5% (OpenStreetMap streets) |
| School load in Yangihayot, pupils per 100 first-shift places | 162 today, ≈ 183 by 2030 |
| Land built up since 2017 | 1,704 ha, 5.0% of the built-up city (AlphaEarth satellite embeddings) |

The data to see this is public, but it is spread over the census tables, the SIAT statistics portal, data.egov.uz registers, OpenStreetMap and satellite archives, in different formats and keyed in different ways. Shahar Pulse joins them by the official SOATO district code and puts them on one map, so a district officer, a planner or a parent can see in a minute what a district has, what it lacks and what is coming.

## What the app does

### The country

Fourteen regions coloured by population growth or by the pressure index. The side panel holds the country's figures and the population forecast to 2030. **Uzbekistan in figures** puts every regional indicator on one screen: population, schools and preschools, health, housing and incomes, climate and air, and the neighbouring countries. A click on a region in any chart opens it on the map.

The **pressure index** compares regions from 0 to 100 on seven factors: growth in school-age children, pupils per school, preschool coverage, net migration, natural increase, doctors per 10,000 and extra hot days. The weights are sliders; the ranking and the map follow at once.

| | |
|---|---|
| ![The country map](docs/screenshots/country.jpg) | ![The pressure index with its weights](docs/screenshots/country-index.jpg) |

### Tashkent and its districts

The 12 districts coloured by the chosen indicator, with every school, kindergarten, clinic and hospital on the map. Search finds a district or a facility by name or number. Zoom in and the facilities become 3D models. Each district panel holds its population, forecast, walking access, facilities and a link to share it.

| | |
|---|---|
| ![Tashkent city](docs/screenshots/city.jpg) | ![Yunusobod district with 3D facilities](docs/screenshots/district-3d.jpg) |

### A new housing block

Put a point on the district map and enter the number of flats. The calculator shows how many residents and children will come (by the district's own age structure), how many school and preschool places they need, the power the flats will draw, and which schools and kindergartens are within 1.5 km.

![The new housing calculator](docs/screenshots/sim.jpg)

### Tashkent in 3D

Every building of the city, coloured by the minutes on foot to the nearest school, kindergarten, clinic or park, along real streets and footpaths. A click on a building draws the walking routes to the nearest school, kindergarten and clinic with the time for each. **3D layers** pulls one square kilometre apart into six plates to show what the figures are made of.

| | |
|---|---|
| ![Walking routes from a building](docs/screenshots/routes.jpg) | ![3D layers](docs/screenshots/layers.jpg) |

### Census 2026 and forecast

The **Analytics** button in the top bar opens the Tashkent sheet on this tab. A district picked in the selector, in the 3D model or in any chart recalculates every panel for that district.

- **Districts in 3D**: height and colour are the chosen indicator (residents, density, children, growth, walking access, second shift, school load now and in 2030, new built-up land, heat, gas, doctors). Drag to turn, click to pick, **Play** runs the years from 2010 to 2035. School, kindergarten, clinic, power line, parking and metro layers can be laid on top.
- **Residents, fact and forecast** to 2035 with the range of yearly growth; births, deaths and migration since 2010.
- **Who walks more than 15 minutes** to a school, kindergarten, clinic or park, by district.
- **School load now and in 2030**, pupils by shift, flats and school places commissioned each year.
- **Age of residents**, gas and heating in homes, doctors and hospital beds, network outages, the networks and services mapped in OpenStreetMap, new built-up land by year.

| | |
|---|---|
| ![Census tab, whole city](docs/screenshots/census.jpg) | ![Census tab, Yangihayot picked, walking access shown](docs/screenshots/census-district.jpg) |

![Walking access by district and school load in 2030](docs/screenshots/census-access.jpg)

### Your own data

**Upload data** reads a GeoJSON file or a CSV table with latitude and longitude columns (planned schools, survey points, a project area). The objects appear on the 3D model, by district, and on the city map; the card counts the residents within 500 m of them. The file is read in the browser and is not sent anywhere. A sample to try: [`public/samples/example-sites.geojson`](public/samples/example-sites.geojson).

| | |
|---|---|
| ![Uploaded points by district](docs/screenshots/upload.jpg) | ![Uploaded points on the city map](docs/screenshots/upload-map.jpg) |

### Downloads, languages, links

Every sheet downloads as Excel (all figures) and PDF (all tabs). The interface is in Russian, Uzbek and English. The address bar keeps the view (`#r=<region>&d=<district>&p=<facility>`), so any view can be shared as a link.

## Guided tour

The **Tour** button in the top bar walks through every feature in 13 steps, each on its own screen: the country map, Uzbekistan in figures, the pressure index, Tashkent, search, a district in 3D, the housing calculator, Tashkent in 3D, routes from a building, 3D layers, the census tab, your own data (a sample file is loaded), downloads and languages. Each step sets the app and the camera to the state it describes and outlines the controls it talks about. Arrow keys move between steps; Esc closes the tour.

![The guided tour](docs/screenshots/tour.jpg)

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

No accounts or API keys are needed: the basemap is OpenFreeMap and all data is in `public/data`.

Rebuilding the data (optional):

```bash
cd scripts/data
npm install
npm run all      # boundaries, facilities, index, SOATO keys, official statistics
npm run env      # heat, air quality, World Bank comparison
npm run access   # distance from homes to the nearest school
npm run census -- <path to dash.json>   # the census tab, from the census pipeline (see below)
```

## Where the data comes from

All sources are open. Each chart in the app names its source; SIAT charts link to their table.

| Data | Source | Coverage | Licence |
|---|---|---|---|
| Population, births, deaths, migration, age groups, preschool attendance, doctors, beds, housing, incomes, utilities | Statistics Agency of Uzbekistan, SIAT open data API (`api.siat.stat.uz`); table list in `public/data/stats/indicators.json` | all regions and districts, 2010–2026 | CC BY 4.0 |
| 2026 census by district: residents, age, density | 2026 population census district tables, stat.uz/census2026 | 12 districts of Tashkent | open data |
| Population 2010–2026 recalculated to the census; births, deaths, migration | SIAT 246, 223, 237, 238, 239 | 12 districts of Tashkent | CC BY 4.0 |
| Gas and heating in homes | SIAT 1243 (2010–2024), 3197 (2016–2025) | 12 districts | CC BY 4.0 |
| Doctors, hospital beds; flats and school places commissioned | SIAT 2846, 1432; 4549, 4553, 1907 | 12 districts | CC BY 4.0 |
| Schools and pupils by shift | school register, data.egov.uz | every school of Tashkent | open data |
| Network outages | data.egov.uz outage reports, 1 Nov – 5 Dec 2026 | Tashkent | open data |
| Tashkent schools and kindergartens by district | toshstat.uz reports, linked in the district panel | 12 districts | open data |
| Boundaries, facilities, buildings, streets and footpaths, parks, water, power lines, parking, metro | © OpenStreetMap contributors (Overpass, December 2026) | Uzbekistan; Tashkent at building level | ODbL |
| Building heights where OSM has none | GHSL built-up height, or floors and building type | Tashkent | CC BY 4.0 |
| Gridded population | WorldPop constrained 2020, UN-adjusted, 100 m (DOI 10.5258/SOTON/WP00685) | Uzbekistan | CC BY 4.0 |
| New built-up land 2017–2025 | AlphaEarth Foundations Satellite Embedding V1 (Google, Google DeepMind), Source Cooperative mirror | Tashkent, 20 m | CC BY 4.0 |
| Satellite plate of the 3D layers | Sentinel-2 cloudless 2025, EOX IT Services; shown, not stored | — | CC BY-NC-SA 4.0 |
| Heat | Open-Meteo Historical Weather API, ERA5-Land (Copernicus / ECMWF) | regional capitals | CC BY 4.0 |
| Air quality | Open-Meteo Air Quality API, CAMS (Copernicus) | regional capitals | CC BY 4.0 |
| Neighbouring countries | World Bank, World Development Indicators | Central Asia | CC BY 4.0 |
| Basemap | OpenFreeMap "liberty", OpenMapTiles | — | ODbL, CC BY |
| 3D models | "Schoolhouse", "House", "Hospital" by Poly by Google, via Poly Pizza, modified; `public/models/LICENSES.md` | — | CC BY 3.0 |

The Tashkent building-level files and the census tab data are built by our pipeline in [github.com/AsanAshirov/OpenData-Challenge](https://github.com/AsanAshirov/OpenData-Challenge) (Python: census tables, SIAT, data.egov.uz, OSM street graph, AlphaEarth). File by file sources are in [`public/data/tk/SOURCES.md`](public/data/tk/SOURCES.md).

## How the figures are calculated

All formulas for the country and regions are in `src/lib/analytics.ts`; those of the census tab are in the pipeline and in `src/lib/tk/census.ts`.

- **Where growth comes from.** Natural increase (births minus deaths) and net migration (arrivals minus departures, moves within the country included), each per 1,000 residents of the same year.
- **School-age children in 2030.** SIAT publishes children by age band (0–2, 3–5, 6–7, 8–15, 16–17). Each band is spread evenly over its years and moved forward to 2030, so the children who will be 6–17 then are counted from today's ages. Moves in and out are not included.
- **Pressure index, 0–100.** Each factor is rescaled between the lowest and highest value among the areas compared, then averaged with the reader's weights (0–3). It compares areas with each other and does not grade anyone's work. Factors an area has no data for are left out of its average, and the count of factors used is shown. The district index leaves doctors out, because doctors are counted where they work.
- **Distance to school, whole country.** Straight-line distance from each populated 100 m cell of WorldPop 2020 to the nearest school in OpenStreetMap. Regions where the map holds under 90% of the official number of schools are hatched, because their distances come out too long.
- **Walking access, Tashkent.** Shortest path along OpenStreetMap streets, footpaths and courtyard passages from every building, at 80 m a minute; "more than 15 minutes" means a path longer than 1,200 m. Residents are the census population of each district spread over building volume in 90 m cells. Facilities are OSM points, not the official register, so the shares beyond 15 minutes are upper estimates.
- **Census and current estimate.** The census counts 3,224,838 residents; SIAT's estimate for 1 January 2026 is 3,222,300. The census tab uses the census, the rest of the app uses SIAT.
- **Forecast to 2035.** Each district's average growth of recent years is extended; the band is the lowest and highest yearly growth of that period. It is a trend, not an official projection. The forecast to 2030 in the side panels extends the average growth of 2021–2026.
- **School load.** Pupils per 100 first-shift places, where first-shift places are taken as first-shift pupils from the school register. The 2030 value adds the children who are 3–13 in the census; moves in and out are not included, so fast-growing districts are underestimated.
- **New built-up land.** A 90 m cell has changed if 1 − cosine similarity of its 2017 and 2025 AlphaEarth embeddings is at least 0.25 and it has buildings now. It is a change detector, not a housing classifier.
- **Residents near uploaded objects.** The sum of residents of the 90 m cells within 500 m of any uploaded point or vertex of a line or outline.
- **Housing calculator.** 500 flats, 85% occupancy and 4.4 people per household by default (SIAT 2025); children by the district's age structure; a school place for every child aged 6–17 and preschool places at the region's coverage of children aged 3–5. The number of flats, occupancy and the kind of stoves can be changed.
- **Heat and air.** Days reaching 35 °C at each regional capital (ERA5-Land), 2000–2009 against 2016–2025; PM2.5 from CAMS (about 40 km grid). Both are model estimates, not station measurements.

## How it is built

| Layer | What is used |
|---|---|
| App | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4 |
| Map | MapLibre GL 5 with the OpenFreeMap basemap; deck.gl 9.4 `ScenegraphLayer` for the GLB models; vector tiles of 257,228 buildings |
| Walking | street graph in binary CSR arrays, shortest paths computed in the browser for routes and catchments |
| Census tab | its own canvas 2D renderer for the district model (no extra library), SVG charts |
| Downloads | write-excel-file (Excel), html-to-image and jsPDF (PDF) |
| Data scripts | Node: mapshaper, Turf, osmtogeojson, geotiff (`scripts/data`); Python pipeline for the census and the street graph |

- The map is client-only: `src/components/ClientMap.tsx` loads `MapApp` with `ssr: false`.
- Stay on MapLibre **5.x**: deck.gl 9.4 reads `map.transform`, which MapLibre 6 removed, and the 3D layer breaks.
- Regions and districts are keyed by their SOATO code: `1700` is the country, `1726` is Tashkent city, `1726266` is Yunusobod. Data files are named the same way (`geo/regions/1726.json`, `poi/1726.json`). The readable ids are kept in `slug`, and old links that use them still open.

| Path | What it holds |
|---|---|
| `src/components/MapApp.tsx` | state, data loading, index scores, search, breadcrumbs, side panel, tour steps |
| `src/components/MapView.tsx` | MapLibre and deck.gl layers, picking, camera, uploaded data layer |
| `src/components/Panels.tsx` | country, region, district and facility panels |
| `src/components/Dashboard.tsx` | the "in figures" sheets for the country and for Tashkent |
| `src/components/Analytics.tsx` | analytics tabs, index weights, region and district passports, housing calculator |
| `src/components/Census.tsx` | the "Census 2026 and forecast" tab |
| `src/components/Walk.tsx` | Tashkent in 3D: legend, building card, walking figures |
| `src/components/Tour.tsx` | the guided tour |
| `src/lib/analytics.ts` | area profiles, school-age projection, pressure index |
| `src/lib/tk/` | walking graph and routes, 3D layers, census data and indicators, the district model renderer |
| `src/lib/upload.ts` | reading uploaded GeoJSON and CSV files |
| `src/lib/i18n*.ts` | Russian, Uzbek and English text |
| `public/data/` | boundaries, population, facilities and statistics keyed by SOATO; `tk/` holds Tashkent at building level |
| `public/models/` | 3D models and their licences |
| `scripts/data/` | data build scripts |

## Speed

- Only the data for the current view is loaded: a region's file when it is opened, the Tashkent building tiles and street graph when Tashkent in 3D is switched on, the census data (90 KB) when its tab is opened.
- The census model draws on a 2D canvas, so it does not add a second WebGL context next to the map; while the years play only the model moves, and the panels update once it stops.
- Uploaded files are parsed in the browser, up to 20 MB and 50,000 objects.

The Uzbek text is our own translation and has not been checked by a native editor.
