# Tashkent at building level

Files for the walking-access view of Tashkent, built by the Shahar Pulse pipeline
(github.com/AsanAshirov/OpenData-Challenge, commit 1ca975d, 20.12.2026; `census.json` from commit 15e84a9).

| File | What it is | Source | Licence |
|---|---|---|---|
| `tiles/{z}/{x}/{y}.pbf` | 257 228 buildings with heights and streets, z12–14; each building has the walking distance in metres to the nearest school (`ws`), kindergarten (`wk`), clinic or hospital (`wc`) and park (`wp`) | OpenStreetMap; heights from OSM tags, floors, GHSL or building type | ODbL |
| `graph_*.bin` | street and footpath graph (CSR arrays: nodes in microdegrees, offsets, neighbours, lengths in decimetres) | OpenStreetMap, December 2026 | ODbL |
| `cells.json`, `cells.geojson` | residents per 90 m cell (district population spread over building volume) and metres on foot to each kind | model on OpenStreetMap buildings | — |
| `sites.json`, `poi.geojson` | 1 339 schools, kindergartens and clinics | OpenStreetMap | ODbL |
| `parks.geojson`, `water.geojson`, `districts.geojson` | parks, rivers and canals, the 12 district outlines | OpenStreetMap | ODbL |
| `city.json` | shares of residents within 5, 10 and 15 minutes by district and kind, median walks | computed from the files above | — |
| `census.json` | district analytics for the "Census 2026 and forecast" tab: census 2026 population, age groups and density; population 2010–2026 and its trend to 2035; births, deaths, migration; pupils by shift and school load now and in 2030; walking access by kind; gas and heating; doctors and beds; housing and school places commissioned; network outages; OpenStreetMap networks and services; new built-up land 2017–2025 | census 2026 district tables (stat.uz); SIAT 223, 237, 238, 239, 246, 1243, 2846, 1432, 4549, 4553, 1907; data.egov.uz school register and outage reports; OpenStreetMap; AlphaEarth Foundations satellite embeddings (Google, CC BY 4.0). Built by `pipeline/build_dash.py` there and re-keyed to SOATO by `scripts/data/08-tk-census.mjs` | CC BY 4.0, ODbL |

Walking speed is 80 m a minute. Facilities are OSM points, not the official register, so the shares
beyond 15 minutes are estimates. The satellite plate of the 3D layers is Sentinel-2 cloudless 2025
by EOX (CC BY-NC-SA 4.0), shown only, not stored.
