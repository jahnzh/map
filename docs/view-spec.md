# Standardized View Specification (Draft)

This document proposes how new datasets ("views") are structured, registered, and rendered so adding a new view takes minutes—while never blocking unconventional future datasets.

---

## 1. Design Goals

1. **Drop-in Discovery**: Adding a folder under `src/views/<slug>/` automatically registers the view in the app (gallery, switcher, URL routing) with zero edits to central wiring files.
2. **Two-Tier Extensibility**:
   - **Tier 1 (Declarative, ~80% of views)**: Define data source, visual encoding, tooltips, legend, and filters in a strongly typed manifest. The app renders layers and UI controls automatically.
   - **Tier 2 (Custom Escape Hatch, ~20% of views)**: Provide a custom layer factory, custom data loader, or custom side-panel widget when a dataset needs bespoke animations, shaders, or domain-specific UI.
3. **Self-Documenting**: Each view carries its own attribution, data provenance, and optional markdown writeup.
4. **Validated Early**: View definitions are checked by TypeScript + a runtime schema validator (e.g. Zod) so mistakes fail fast during development.

---

## 2. Folder Convention

```text
src/views/
  <view-slug>/
    view.ts          # Required: default export defineView({ ... })
    notes.md         # Optional: long-form context, methodology, interesting findings
    thumbnail.png    # Optional: preview card image for the gallery
    data/            # Optional: small static assets (< ~3 MB)
    custom.tsx       # Optional: custom inspector/panel or custom layer builder (Tier 2)
```

A scaffold script (`npm run new-view <slug>`) generates the starter folder with typed boilerplate.

---

## 3. Proposed View Contract (Conceptual)

Exact types will depend on the chosen rendering engine, but the conceptual shape stays engine-agnostic:

```ts
export default defineView({
  // 1. Identity & Catalog Metadata
  id: 'example-view',
  title: 'Example Dataset',
  subtitle: 'One-line summary shown in cards and headers',
  tags: ['infrastructure', 'global'],
  addedAt: '2026-12-01',
  sources: [
    { name: 'Dataset Author / Org', url: 'https://example.org', license: 'CC-BY-4.0' },
  ],

  // 2. Globe Stage Defaults
  stage: {
    projection: 'globe', // 'globe' | 'mercator'
    basemap: 'dark',     // 'dark' | 'light' | 'satellite' | 'minimal'
    camera: { lng: 0, lat: 20, zoom: 1.8, pitch: 0, bearing: 0 },
  },

  // 3. Data Sources (uniform adapters)
  data: {
    main: {
      type: 'geojson', // 'geojson' | 'topojson' | 'csv' | 'pmtiles' | 'parquet' | 'cog' | 'custom'
      url: './data/example.geojson',
      // Optional transforms: coordinate columns for CSV, join keys, refresh interval for live feeds
    },
  },

  // 4. Visual Layers (Tier 1 declarative OR Tier 2 custom)
  layers: [
    {
      id: 'primary',
      source: 'main',
      kind: 'points', // 'points' | 'lines' | 'polygons' | 'choropleth' | 'arcs' | 'heatmap' | 'hexbin' | 'extrusion' | 'raster'
      style: {
        color: { field: 'category', palette: 'categorical' },
        radius: { field: 'magnitude', range: [2, 18] },
        opacity: 0.85,
      },
      // Optional escape hatch for bespoke rendering:
      // renderCustom: (ctx) => [...]
    },
  ],

  // 5. Auto-Generated Interactive UI
  controls: [
    { type: 'toggle', layerId: 'primary', label: 'Show points', default: true },
    { type: 'range', field: 'magnitude', label: 'Min Magnitude', min: 0, max: 10 },
    // { type: 'time-slider', field: 'timestamp', step: 'day', autoplay: true }
  ],

  // 6. Hover Tooltip & Click Inspector
  inspect: {
    titleField: 'name',
    fields: [
      { key: 'magnitude', label: 'Magnitude', format: 'number:1' },
      { key: 'timestamp', label: 'Date', format: 'date' },
    ],
  },

  // 7. Curated Exploration Bookmarks
  bookmarks: [
    {
      label: 'Interesting Region',
      description: 'Short note explaining what stands out here.',
      camera: { lng: 139.7, lat: 35.7, zoom: 5.5, pitch: 35 },
    },
  ],
});
```

---

## 4. Stress-Testing Against Diverse Future Datasets

To make sure this contract does not box us in, here is how four very different datasets fit into it:

### A. Global Submarine Internet Cables *(Static Vector Network)*
- **Data**: Small GeoJSON (cables + landing stations) bundled in `data/`.
- **Layers**: `lines` layer colored by `ready_for_service_year` + `points` layer for landing stations.
- **Controls**: Range filter on year (`1990–2026`), toggle for landing stations.
- **Tier**: Pure Tier 1 (zero custom rendering code).

### B. Live Global Earthquakes *(Real-Time Feed + Time Series)*
- **Data**: USGS GeoJSON feed URL with `refreshIntervalMs: 60_000`.
- **Layers**: `points` sized exponentially by magnitude, colored by depth.
- **Controls**: `time-slider` over the last 7 days + minimum magnitude slider.
- **Tier**: Pure Tier 1.

### C. Historical City Populations or Migration Flows *(Tabular CSV + Animated Arcs)*
- **Data**: CSV or GeoParquet (`origin_lat`, `origin_lng`, `dest_lat`, `dest_lng`, `year`, `count`).
- **Layers**: `arcs` layer (3D curved great-circle arcs rising off the globe) filtered by `year`.
- **Controls**: `time-slider` with autoplay + top-N threshold slider.
- **Tier**: Tier 1 for standard arcs; Tier 2 if adding animated glowing pulses along arcs.

### D. Global Elevation / Sea-Level Rise / Climate Anomaly *(Large Raster)*
- **Data**: Cloud-Optimized GeoTIFF (COG) or raster PMTiles hosted on Cloudflare R2.
- **Layers**: `raster` layer with a custom color ramp or dynamic threshold shader (`elevation <= seaLevelRiseMeters`).
- **Controls**: Numeric slider (`Sea Level Rise: 0m to +70m`).
- **Tier**: Tier 2 custom shader/layer hook, while still reusing the standard Stage, Controls, Legend, Bookmarks, and URL state from the shell!

---

## 5. Questions to Refine

- **Declarative format**: Prefer TypeScript (`view.ts` with full IDE autocomplete, type checking, and seamless Tier 2 functions) vs JSON/YAML manifests? *(TypeScript `defineView(...)` is strongly recommended so Tier 1 and Tier 2 live cleanly in one file.)*
- **Multi-view compositing**: Should two views be stackable on the same globe at once, or is one active view at a time (with multiple internal layers per view) cleaner to start?
- **Legend & Color Scales**: Should we bake in perceptually uniform palettes (`viridis`, `magma`, `plasma`, `cividis`, `RdBu`, colorblind-safe categorical) so new views look sharp by default?
