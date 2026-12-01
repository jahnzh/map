# Architecture & Design Brainstorm

This document captures the architectural tradeoffs for **map**, specifically designed around one core constraint: **we do not yet know all the dataset types we will want to visualize in the future.**

The goal is to pick a foundation that makes simple datasets trivial to add while keeping the ceiling high enough for unexpected future ideas (massive point clouds, rasters, live streams, animations, 3D elevation, or custom shaders).

---

## 1. Core Architectural Principle: Separate the Shell from the Renderer

Whatever rendering engine we pick, the application should cleanly separate three concerns:

```
┌─────────────────────────────────────────────────────────────┐
│  App Shell (UI)                                             │
│  View Gallery · Cmd+K Switcher · Legend · Time Scrubber     │
│  Filters · Inspector Panel · POI Bookmarks · URL State      │
├─────────────────────────────────────────────────────────────┤
│  View Registry & Data Layer                                 │
│  Auto-discovered views/ folders · Schema validation (Zod)   │
│  Format adapters (GeoJSON, CSV, PMTiles, Parquet, COG, API) │
├─────────────────────────────────────────────────────────────┤
│  Globe Engine Adapter                                       │
│  Camera controller · Basemaps · Layer renderer              │
└─────────────────────────────────────────────────────────────┘
```

Even if we commit to a single primary rendering engine (recommended—supporting two engines simultaneously creates unnecessary maintenance drag), keeping the **View metadata, data loading, controls, and URL state** decoupled from the canvas keeps the system clean and hackable.

---

## 2. Globe Rendering Engine Comparison

Evaluated specifically on **breadth of future dataset types**:

| Capability | MapLibre GL JS (3D Globe) + deck.gl | CesiumJS | Globe.gl / Three.js |
| :--- | :--- | :--- | :--- |
| **Vector maps & street-level zoom** | Excellent (crisp vector tiles, labels, boundaries down to buildings) | Good (imagery/tiles, weaker vector cartography) | Weak (requires manual tiling/projections) |
| **Choropleths, lines, networks, arcs** | Excellent (`MapLibre` + `deck.gl` Path/Arc/GeoJson layers) | Good (entities/primitives, more verbose) | Great for stylized arcs/points, weaker for detailed GIS |
| **Large point clouds (100k–10M+)** | Excellent (`deck.gl` GPU WebGL/WebGPU, H3, Hexagon, Heatmap, PointCloud) | Good (3D Tiles point clouds) | Moderate (manual instancing/LOD needed) |
| **Rasters / satellite / climate grids** | Very good (raster tiles, PMTiles raster, COG via `deck.gl-raster` / TiTiler / custom) | Excellent (native imagery providers, terrain) | Basic (baked equirectangular textures) |
| **True 3D terrain, altitude, satellites, space** | Good for 2.5D/terrain DEM, limited for orbital/altitude/subsurface | Best-in-class (true WGS84 3D ellipsoid, 3D Tiles, atmosphere, orbits, camera flythroughs) | Good for artistic 3D/orbits, no real GIS terrain |
| **Time-series & animations** | Excellent (`deck.gl` TripsLayer, GPU data filtering, smooth transitions) | Excellent (built-in `Clock` & CZML time-dynamic scenes) | Great (full Three.js animation loop) |
| **Custom shaders / bespoke art** | Very good (`deck.gl` / `luma.gl` custom layers, MapLibre custom WebGL layers) | Moderate (custom GLSL shaders possible, steeper API) | Best-in-class (raw Three.js/WebGL freedom) |
| **Cost & vendor lock-in** | 100% open source; free basemaps via OpenFreeMap / Protomaps / CARTO | Apache-2.0 engine, though default terrain/imagery pushes toward Cesium Ion (open alternatives work) | 100% open source |
| **Bundle size & ergonomics** | Moderate, great TypeScript/React ergonomics | Heavyweight, older imperative API style | Lightweight, quick to prototype |

### When to pick each

- **Pick MapLibre GL JS (Globe) + deck.gl** if most future views are *geographic data exploration*: boundaries, infrastructure, demographics, events, routes, densities, climate/weather grids, real-time feeds, and occasional 3D extrusions or terrain. It has the broadest coverage of GIS formats with the lowest friction per view.
- **Pick CesiumJS** if true 3D space is a primary theme: satellite constellations, flight paths with real altitude profiles, mountain/canyon terrain flythroughs, bathymetry, LiDAR/3D city models, or sunlight/shadow simulation.
- **Pick Globe.gl / Three.js** if you want an editorial, stylized "data art" globe (think *The Pudding* or GitHub's homepage globe) where visual polish matters more than zooming down to neighborhood GIS precision.

### Wildcard Idea: "Primary Engine + Rare Custom Canvas View"
If we go with **MapLibre + deck.gl** as the standard globe for 95% of views, the View Registry can still allow an occasional view to opt into a custom renderer (e.g., a lazy-loaded Three.js or Cesium scene) if a future dataset genuinely demands orbital mechanics or bespoke 3D shaders. You get the best daily driver without permanently foreclosing exotic views.

---

## 3. Cloud-Native, Zero-Backend Data Strategy

GIS datasets range from a 15 KB GeoJSON file to a 4 GB shapefile or GeoTIFF. Storing huge binaries in Git breaks the repo, while running a GIS database (PostGIS + tile server) adds hosting cost and ops burden.

Modern **cloud-native geospatial formats** solve this completely using plain static file hosting + HTTP Range Requests:

| Dataset Profile | Recommended Format | Where It Lives | How the Browser Reads It |
| :--- | :--- | :--- | :--- |
| Small vectors (< ~3 MB) | GeoJSON / TopoJSON | In-repo (`src/views/<id>/data/`) | Direct `fetch()` |
| Small tabular (< ~3 MB) | CSV / JSON / Parquet | In-repo (`src/views/<id>/data/`) | Direct `fetch()` + client parser |
| Large vectors (millions of polygons/lines) | **PMTiles** (vector) | Static bucket (Cloudflare R2 / GitHub Releases) | `pmtiles` protocol (streams only tiles in viewport) |
| Large tabular / spatial points | **GeoParquet** | Static bucket | `hyparquet` or `DuckDB-Wasm` (columnar partial reads) |
| Satellite / elevation / climate rasters | **COG** (Cloud-Optimized GeoTIFF) or **PMTiles** (raster) | Static bucket | Range-request tile reader in WebGL |
| Real-time / live data | Public JSON/GeoJSON API | External endpoint | `fetch()` with optional polling/refresh |

### Reproducible Data Pipelines (`pipelines/`)
Instead of committing raw 500 MB downloads, keep small conversion scripts in `pipelines/<view-slug>/` (Python, DuckDB, GDAL, or `tippecanoe`) that document:
1. Where the raw dataset came from (URL + license + date)
2. How it was cleaned, simplified, or tiled into the web-ready artifact
3. Where the built artifact is hosted

That way any dataset can be refreshed or reproduced years later.

---

## 4. Exploration UX Ideas

Beyond rendering a single dataset, a great personal GIS explorer makes *discovery* fun:

1. **Atlas Gallery + Command Palette (`Cmd+K`)**: Browse collected views by tags/domain (e.g. *Infrastructure*, *Nature*, *History*, *Live*) with smooth animated globe transitions between views.
2. **Curated Points of Interest (POIs)**: Every view can define a handful of camera bookmarks + short notes ("Look at the Luzon Strait chokepoint", "Notice the sharp border along the 38th parallel") so findings you discover while exploring are preserved.
3. **Shareable URL State**: Encode active view, camera coordinates/zoom/pitch, active filters, and timestamp in URL query params so interesting discoveries can be bookmarked or shared.
4. **Universal Scratchpad (Drag & Drop)**: Drop any local `.geojson`, `.csv`, `.parquet`, or `.pmtiles` onto the globe to inspect it immediately before deciding whether to turn it into a permanent view.
5. **View Compositing (Future)**: Allow pinning a secondary compatible view as an overlay (e.g. *Tectonic Plates* + *Live Earthquakes*, or *Population Density* + *Nighttime Lights*).
6. **Basemap & Projection Toggle**: Let the user switch between `Globe` and flat `Mercator`, or swap basemaps (`Dark`, `Light`, `Satellite`, `Minimal/No Labels`) on the fly when inspecting data.

---

## 5. Open Decisions to Refine Before Coding

1. **Primary Globe Engine**: Lock in `MapLibre GL JS + deck.gl` vs `CesiumJS` vs `Globe.gl` (or test a quick throwaway prototype of two engines side-by-side).
2. **Frontend Framework**: `Vite + React + TypeScript + Tailwind` (best `deck.gl` & `react-map-gl` ecosystem) vs `SvelteKit` vs `Vue`.
3. **Visual Aesthetic**: Minimalist dark cartography (data pops cleanly), realistic textured Earth with atmosphere/stars, or switchable per view?
4. **First 2–3 Seed Datasets**: Picking 2–3 contrasting real datasets early (e.g., one vector network, one tabular/time-series dataset, one raster or live feed) is the best way to stress-test the View Spec before committing to it.
5. **Hosting Target**: GitHub Pages, Cloudflare Pages (pairs nicely with Cloudflare R2 for large PMTiles/COG files), or Vercel.
