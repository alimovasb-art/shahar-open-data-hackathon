# Tashkent at building level

Files for the walking-access view of Tashkent, built by the Shahar Pulse pipeline
(github.com/AsanAshirov/OpenData-Challenge, commit 8cd0691, 20.12.2026).

| File | What it is | Source | Licence |
|---|---|---|---|
| `tiles/{z}/{x}/{y}.pbf` | 257 228 buildings with heights and streets, z12–14; each building has the walking distance in metres to the nearest school (`ws`), kindergarten (`wk`), clinic or hospital (`wc`) and park (`wp`) | OpenStreetMap; heights from OSM tags, floors, GHSL or building type | ODbL |
| `graph_*.bin` | street and footpath graph (CSR arrays: nodes in microdegrees, offsets, neighbours, lengths in decimetres) | OpenStreetMap, December 2026 | ODbL |
| `cells.json`, `cells.geojson` | residents per 90 m cell (district population spread over building volume) and metres on foot to each kind | model on OpenStreetMap buildings | — |
| `sites.json`, `poi.geojson` | 1 339 schools, kindergartens and clinics | OpenStreetMap | ODbL |
| `parks.geojson`, `water.geojson`, `districts.geojson` | parks, rivers and canals, the 12 district outlines | OpenStreetMap | ODbL |
| `city.json` | shares of residents within 5, 10 and 15 minutes by district and kind, median walks | computed from the files above | — |

Walking speed is 80 m a minute. Facilities are OSM points, not the official register, so the shares
beyond 15 minutes are estimates. The satellite plate of the 3D layers is Sentinel-2 cloudless 2025
by EOX (CC BY-NC-SA 4.0), shown only, not stored.
