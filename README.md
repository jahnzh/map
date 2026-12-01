# map

An explorable 3D globe web application for visualizing and investigating GIS datasets collected over time.

## Vision

- **Explorable Globe First**: Smoothly explore Earth from an orbital overview down to regional and local detail.
- **Built for an Evolving Collection**: Datasets will span many domains and formats—many not even imagined yet. Adding a new dataset should feel like dropping a self-contained folder into the repo, not rewriting app plumbing.
- **Standardized Views, Unlimited Escape Hatches**: Common visualizations (choropleths, point clouds, networks, heatmaps, rasters, time-series) should work declaratively out of the box, while bespoke visualizations can drop down to custom rendering layers without fighting the framework.
- **Zero-Backend Static Architecture**: Hostable as a static site, streaming large spatial datasets directly in the browser via cloud-native formats (PMTiles, GeoParquet, Cloud-Optimized GeoTIFFs).

## Status

Currently in the **architecture & design phase**. Before locking in the rendering stack and scaffolding code, we are refining the core design documents:

- [Architecture & Stack Brainstorm](docs/architecture.md) — rendering engine comparison, future-proofing for unknown dataset types, data hosting strategy, and open decisions.
- [Standardized View Specification (Draft)](docs/view-spec.md) — folder convention, two-tier declarative + custom view contract, auto-generated UI controls, and stress-test examples.
- [Dataset & View Ideas](docs/dataset-ideas.md) — living backlog of open GIS datasets, agent-synthesized views, and indie-budget marketing datasets.
