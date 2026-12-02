# Dataset & View Ideas

A living backlog of datasets to explore, synthesize, or purchase on a small budget for **map**.

---

## 1. Free & Open Public Datasets

### Infrastructure & Human Networks *(Lines, Arcs, Points)*
- **Submarine Internet Cables & Landing Stations** (TeleGeography) — physical backbone of the internet and geopolitical chokepoints.
- **Global Power Plants** (WRI Global Power Plant Database) — ~35k plants by fuel type (solar, nuclear, hydro, coal, wind) and capacity.
- **Aviation & Maritime** — OpenFlights routes, live ADS-B aircraft (OpenSky / airplanes.live), global shipping lanes & dark-vessel fishing activity (Global Fishing Watch).
- **Railways, Pipelines & Power Grids** (OpenStreetMap / Open Infrastructure Map).

### Earth Systems & Live Phenomena *(Live Feeds, Rasters, Time-Series)*
- **Live Earthquakes & Tectonic Plates** (USGS real-time GeoJSON + PB2002 plate boundaries).
- **Active Wildfires & Thermal Anomalies** (NASA FIRMS — updated every few hours globally).
- **Nighttime Lights & Light Pollution** (NASA Black Marble) — urbanization, economic activity, dark-sky areas.
- **Weather, Climate & Cyclones** (NOAA, Copernicus ERA5, Open-Meteo, IBTrACS historical hurricane/typhoon tracks).
- **Elevation, Bathymetry & Sea-Level Modeling** (GEBCO, Copernicus DEM).

### Society, History & Nature *(Choropleths, Hexbins, Polygons, Time-Series)*
- **High-Resolution Population** — Kontur Population (global 400m **H3 hexagons**), WorldPop, GHSL.
- **Historical Borders & Empires** (CShapes, OpenHistoricalMap).
- **Language Families & Endangered Languages** (Glottolog / Endangered Languages Project).
- **Animal Migration & Biodiversity** (Movebank GPS tracks of whales/birds/monarchs, GBIF).
- **Global Places, Buildings & Roads** — **Overture Maps** (Meta/Microsoft/Amazon/TomTom GeoParquet) + OpenStreetMap.

---

## 2. Agent-Created & Synthesized Datasets

Datasets that do not exist as clean GIS files today—where research/coding agents extract, geocode, join, or continuously curate them.

### A. Prose-to-Geo Extraction *(Unstructured Knowledge → Structured GIS)*
- **Semiconductor & AI Supply Chains** — cutting-edge fabs (node size, owner, water usage), AI datacenter clusters, lithium/rare-earth mine-to-refinery flows.
- **Historical Journeys & Timelines** — Silk Road caravanserais, famous expeditions (Magellan, Ibn Battuta, Lewis & Clark) with primary-source excerpts pinned along the route.
- **Cultural & Culinary Geographies** — origins & spread of coffee varietals, regional noodle/ramen traditions, architectural movements, filming locations, literary maps (*where novels are set*).
- **Science & Frontier Infrastructure** — deep-sea hydrothermal vents, particle accelerators, neutrino observatories, radio telescope arrays & VLBI baselines (as globe arcs).

### B. Multi-Dataset Synthesis *(Joining Open Data Into New Metrics)*
- **AI Datacenters × Water Stress × Grid Carbon Intensity** (facility locations + WRI Aqueduct + regional electricity mix).
- **Remoteness / Accessibility Index** — distance from each hex to nearest airport, hospital, coastline, or dark-sky zone.
- **Sea-Level Risk × Critical Infrastructure** — ports, coastal power plants, and submarine cable landings intersected with +1m / +2m elevation contours.
- **Urban Form Scores** — Overture/OSM building footprints + street orientation entropy / walkability comparisons across cities.

### C. Scheduled "Agent Curator" Live Feeds *(GitHub Actions / Cron)*
- **Space Launches** — upcoming & recent orbital launches with launchpad metadata, trajectories, and payload summaries.
- **Seismic & Volcanic Weekly Digest** — USGS/Smithsonian feeds enriched with plain-English geological context.
- **Megaprojects & Infrastructure Tracker** — newly announced submarine cables, grid interconnectors, or major renewable builds extracted from news/RSS with source citations.

### D. Discovery & Annotation Agents
- For *any* public dataset, run exploratory Python/DuckDB queries to surface statistical outliers and geographic anomalies, automatically generating curated **POI Bookmarks** and `notes.md`.

### E. Personal Datasets *(Public or Local-Only)*
- Travel / hikes / flights from EXIF photos and GPX tracks.
- Books read, films watched, or coffees brewed mapped by origin, roaster, or setting.

---

## 3. Indie-Budget Marketing & Commercial GIS ($0–$250 Total)

Avoiding $10k+ enterprise brokers by combining a **$0 open backbone** with **selective $10–$200 pay-as-you-go APIs and agent synthesis**.

### The $0 Marketing Backbone
- **Demographics, Income & Housing**: US Census ACS (block-group level), IRS SOI (tax-return income & capital gains by ZIP), HMDA (mortgage activity by tract), Zillow Research CSVs (home values & rents by ZIP/neighborhood), Kontur H3 population.
- **Daytime Population & Mobility Proxies**: Census **LODES / LEHD** (home-block → work-block commute flows + wages/industries) and State DOT **AADT** road traffic counts.
- **Businesses & Buildings**: Overture Maps POIs/buildings/addresses + OpenStreetMap.
- **Local Momentum**: Municipal open-data portals (building permits, business licenses, liquor licenses, state LLC filings).

### High-Leverage Small Spends ($10–$200)
- **Local Search Demand ($10–$50)**: DataForSEO / SerpAPI for monthly keyword search volume by city/metro.
- **Niche POI & Review Enrichment ($10–$50)**: Google Places / Foursquare / Apify for a single vertical + metro (review count, rating, price tier `$$$` as foot-traffic & willingness-to-pay proxies).
- **One-Time Scoped Packs ($50–$200)**: SimpleMaps (clean pre-joined city/ZIP demographic tables) or a single-county Regrid parcel export.
- **Agent Compute ($20–$100)**: Joining free datasets onto H3 hexes, classifying messy Overture POIs into custom niches, or scraping local news for store openings/closings.

### Example High-ROI Marketing Views
- **Supply vs. Demand Gap Map**: Local search volume (DataForSEO) ÷ existing competitors (Overture/Places) × median income (Census ACS) × rent growth (Zillow).
- **Daytime vs. Nighttime Vitality**: Census resident population vs. LODES workplace population vs. DOT traffic counts.
- **Neighborhood "Up-and-Coming" Radar**: Zillow appreciation + municipal building permits + café/restaurant review velocity.

> **Licensing note:** Any paid or scraped commercial data that cannot be redistributed publicly should live strictly in gitignored `src/views.local/` (or be inspected via the local drag-and-drop scratchpad), never committed to the public repo.

---

## 4. Specialty Coffee Atlas Rollout Plan

Curated + automated 12-language website-verification pipeline (`pipelines/coffee/curate_region.py`):

- [x] **Phase 1**: Oslo (Norway) & Nuremberg / Fürth / Erlangen / Bamberg Region (Germany)
- [x] **Phase 2**: All of Norway (137 verified venues across Oslo, Bergen, Trondheim, Stavanger, Tromsø, Ålesund, Kristiansand, Sogndal, etc.)
- [x] **Phase 3**: All of Germany (474 verified venues across 10 regional zones)
- [x] **Phase 4**: All of Europe (1,460 total verified venues across Norway, Germany, 26 European coffee capitals & continent-wide roaster sweep; Tier 1 / Tier 2 / toggleable Tier 3 chains)

## 5. Candidate First 2–3 Seed Views (To Stress-Test the App)

*(Pick a diverse trio before scaffolding the View Spec so we cover multiple geometry types, data formats, and UI controls right away.)*

- [ ] **Vector network**: e.g., Submarine Internet Cables (lines + points + year filter)
- [ ] **Live / time-series**: e.g., USGS Live Earthquakes + Tectonic Plates (live feed + magnitude/time controls)
- [ ] **H3 / Marketing or Agent-synthesized**: e.g., Kontur H3 Population or an agent-compiled dataset with citations & curated story bookmarks
