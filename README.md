# map

An explorable 3D globe web application for visualizing and investigating an evolving collection of GIS datasets—from live orbital phenomena down to street-level specialty coffee shops and 3D buildings.

## Features

- **Real High-Resolution 3D Globe**: Powered by **MapLibre GL JS v6** with native 3D globe ↔ Mercator switching, atmospheric lighting, optional 3D elevation terrain (AWS Terrarium DEM), and curated uncluttered basemap presets (*Dark Minimal*, *Dark No Labels*, *Clean Light*, *Full Vector OSM*, *Satellite*, *Ocean Bathymetry*).
- **Standardized Drop-In View System**: Drop a `src/views/<slug>/view.ts` file exporting `defineView({ ... })` and it auto-registers into the searchable View Catalog (`Cmd+K`), category filters, URL routing (`?view=<slug>`), inspector sidebar, controls, and fly-to bookmarks.
- **Private/Local View Lane**: `src/views.local/` is gitignored so licensed or personal datasets can use the exact same View Spec locally without ever entering the public repo.
- **15 Built-In Real Datasets**:
  - **Coffee & Culture**: Global Specialty Coffee Shops & Micro-Roasters (OpenStreetMap)
  - **Infrastructure**: Submarine Internet Cables (TeleGeography), Global Power Plants (WRI 35k), Global Aviation Network (OpenFlights), Global Railways (Natural Earth), 3D Buildings & Urban Explorer (OpenFreeMap)
  - **Earth & Live**: Live Earthquakes & Tectonic Plates (USGS + PB2002), Active Global Wildfires (NASA FIRMS MODIS), Earth at Night (NASA Black Marble), Live Weather Radar (RainViewer), Elevation & Ocean Bathymetry (GEBCO + 3D DEM)
  - **Society & History**: Global Population Density (NASA GPW v4), Historical World Borders & Empires (10 eras: 1000 BCE → 1994), World Languages & Families (Glottolog 8,300+)
  - **Nature & Bio**: Global Biodiversity & Migration (GBIF 2.8B+ live tiles)
  - **Agent Built**: AI Silicon Supply Chain (prose-to-geo example with facility citations)

## Quick Start

```bash
npm install
npm run dev
```

Open **http://localhost:5173/** and press **`Cmd+K`** (or click the top view selector) to search and jump between all 15 views.

## Refreshing the Open Datasets

All static datasets in `public/data/` are generated reproducibly by:

```bash
python3 pipelines/build_datasets.py
# Curate & website-verify specialty coffee shops by region (oslo, nuremberg, ...):
python3 pipelines/coffee/curate_region.py oslo nuremberg
```

## Design Docs

- [Architecture & Stack Brainstorm](docs/architecture.md)
- [Standardized View Specification](docs/view-spec.md)
- [Dataset & View Ideas](docs/dataset-ideas.md)
