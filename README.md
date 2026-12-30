# map

An explorable 3D globe web application for visualizing and investigating an evolving collection of GIS datasets—from live orbital phenomena down to street-level specialty coffee shops and 3D buildings.

## Beneath Kaifeng

[China and the rivers that shaped power](https://map.pecori.no/?view=beneath-kaifeng) is an interactive documentary with optional English narration alongside the 52 globe views. It runs for 5 minutes. Open the feature in the View Catalog or visit `/map/?view=beneath-kaifeng` on a Pages build. Add `&chapter=siege` to open paused at the first word of a chapter. The link button copies the current chapter. **Catalog** returns to the map picker.

- **Listen from start** restarts the film with a synthetic English voice from OpenAI Sound. The speaker button plays from the current position or mutes narration. Captions stay visible. The [voice and timing notes](docs/kaifeng-story.md#english-narration) describe the recording.
- Use Space to play or pause, the arrow keys to seek five seconds, Page Up / Page Down to move between chapters and Home / End to jump to either end. Scroll or drag the playback line to stop on a frame. Open **Chapters** to jump directly or switch editions.
- **Sources** pauses the film for the current transcript, scene descriptions, reconstruction notes and citations. Select a line in the transcript to jump to that cue.
- **Still edition** follows the same 36 cues. It plays automatically on software renderers and starts paused for reduced motion. Narration and subtitles continue while illustrations load. The image date follows the picture and clears if it lags behind a chapter change. If a request fails, choose Retry or read the transcript.
- **Try animated edition** in Chapters requests WebGL 2 in a worker using OffscreenCanvas. Supported devices start animation automatically after the opening paint. Missing graphics support, a lost context or repeated stalls switch playback to stills.
- **River record** opens the Yellow River archive. Drag across the chart, step one year at a time or skip between listed years. Bars count 563 distinct documentary years from 602 BCE to 1982 CE in 25-year intervals, ending with 1974–1982. Diamonds mark independent film dates across both rivers. The archive provides no locations or event counts. The downloaded file and the [paper’s tables](https://doi.org/10.1126/sciadv.adf8576) differ. A year alone cannot identify a location or an event.
- **Laboratory ages** shows all 137 samples in source order, with their original estimates, errors and units. The first 112 use optically stimulated luminescence and the last 25 are uncalibrated radiocarbon ages. These samples have no marks on the calendar chart.

The archive adapts [Yu, Jiangsu Normal University (2022), *Human disturbances dominated the unprecedentedly high frequency of Yellow River flood over the last millennium*](https://doi.org/10.5281/zenodo.7062395) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We reformatted selected fields, retained lab order and added labels and notes. See [story sources and archive methods](docs/kaifeng-story.md) for table discrepancies, sample units and checks. The catalog illustration is an original abstract line drawing. Rendering uses [Three.js](public/three-license.txt) under the MIT license.

The [original models and illustrations](docs/kaifeng-models.md) interpret the evidence. The [map ledger](pipelines/kaifeng-maps/README.md) documents the modern reference relief, approximate historical corridors and image processing. Public-domain inputs include USGS SRTM and GMTED2010 and NOAA ETOPO1 via Mapzen, Natural Earth river and place data, the China Inland Mission map of 1900 (Library of Congress 2006459040) and USGS Landsat 5 and 8 imagery. The Three Gorges comparison uses the same short reach near the dam on 24 September 1993 and 15 September 2013. Filling began in June 2003. The observations cannot establish a total flooded area.

The entry point loads the film and globe separately. To regenerate the archive and check the Pages build, run these commands from the repository root with Python 3.10+ and Node 24. The pipeline checks the pinned Zenodo ZIP and caches it under `pipelines/raw/kaifeng-story/`. To download again, remove only the cached `Yellow_River_flood_hazard.zip` first.

```sh
python3 pipelines/build_kaifeng_floods.py
python3 -m unittest pipelines.test_kaifeng_floods
python3 pipelines/build_kaifeng_maps.py
python3 pipelines/kaifeng-maps/test_maps.py
node pipelines/kaifeng-maps/test_shots.mjs
node --test pipelines/test_kaifeng_models.mjs pipelines/test_kaifeng_story.mjs src/lib/view-navigation.test.mjs src/specials/beneath-kaifeng/timeline.test.mjs src/specials/beneath-kaifeng/stills.test.mjs
VITE_BASE=/map/ npm run build
```

## Features

- **Real High-Resolution 3D Globe**: Powered by **MapLibre GL JS v6** with native 3D globe ↔ Mercator switching, atmospheric lighting, optional 3D elevation terrain (AWS Terrarium DEM), and curated uncluttered basemap presets (*Dark Minimal*, *Dark No Labels*, *Clean Light*, *Full Vector OSM*, *Satellite*, *Ocean Bathymetry*).
- **Standardized Drop-In View System**: Drop a `src/views/<slug>/view.ts` file exporting `defineView({ ... })` and it auto-registers into the searchable View Catalog (`Cmd+K`), category filters, URL routing (`?view=<slug>`), inspector sidebar, controls, and fly-to bookmarks.
- **Private/Local View Lane**: `src/views.local/` is gitignored so licensed or personal datasets can use the exact same View Spec locally without ever entering the public repo.
- **52 Built-In Views**:
  - **Coffee & Culture**: Global Specialty Coffee Shops & Micro-Roasters (OpenStreetMap), Green Coffee Trade Flows 1986–2024 (FAOSTAT), Where Your Food Came From: Crop Origins and Today's Growers (Khoury et al. 2016, FAOSTAT), Yarn Shop Atlas: 6,037 Yarn Shops in 89 Countries (OpenStreetMap, Overture Maps, Enhetsregisteret), Coffee Origins: the Belt, the Fields and the Mills (CROPGRIDS, OpenStreetMap, SDPT, IBGE, INEI), [Fermentation Atlas](https://map.pecori.no/?view=fermentation-atlas) (1,656 food associations, 28 supporting records and six cider designations), Bread Atlas (837 records across 111 countries and territories), [The Microbial World of Food](https://map.pecori.no/?view=microbial-world-of-food)
  - **Space & Sky**: Live Satellites, Aurora Oval, Solar Terminator, Solar Eclipse Paths 2001–2100 (NASA Eclipse Web Site), Every Orbital Launch Since Sputnik (GCAT)
  - **Infrastructure**: Submarine Cables, Power Plants, Aviation Network, Railways, 3D Buildings, Dams & Reservoirs, Internet Exchanges & Root DNS, Maritime Chokepoints, [A Thousand Lighthouses](https://map.pecori.no/?view=a-thousand-lighthouses)
  - **Earth & Live**: Earthquakes, Wildfires, Earth at Night, Weather Radar, Elevation & Bathymetry, Air Quality & Plumes, Impact Craters & Meteorites, Volcanoes & Shipwrecks, Tropical Cyclone Tracks, Continents Through Deep Time, The Invisible Ocean (Argo, 2021–22), [The Drowned World](https://map.pecori.no/?view=drowned-world) (GEBCO 2026)
  - **Society & History**: Global Population Density & Megacities, Historical Borders, World Languages, Ancient World Gazetteer, UNESCO World Heritage, Solar Time Offset, Border Oddities, Antipodes & Poles of Inaccessibility, Every Nuclear Detonation 1945–2017, Refugee Flows 1980–2025 (UNHCR)
  - **Nature & Bio**: Global Biodiversity & Migration, River Drainage Basins, Tracked Animal Migrations
  - **Outdoors & Terrain**: Thru-Hikes & Mountain Passes, Dark-Sky Places & Observatories, Ski Atlas (OpenSkiData)
  - **Agent Built**: AI Silicon Supply Chain, Critical Minerals & Battery Supply Chain

## Quick Start

```bash
npm install
npm run dev
```

Open **http://localhost:5173/** and press **`Cmd+K`** or **`Ctrl+K`** to open the view catalog.

## Refreshing the Open Datasets

The site ships with snapshots in `public/data/`. Refresh the datasets for the views you are working on.

```bash
python3 pipelines/build_microbial_world_of_food.py  # Offline from the curated evidence, taxa, studies and places CSVs
python3 pipelines/build_datasets.py
python3 pipelines/build_bread_atlas.py  # Offline replay of 837 records and separate glossary
python3 pipelines/build_group1.py  # Orbital and atmospheric
python3 pipelines/build_group2.py  # Rivers, impacts, volcanoes, wrecks and dams
python3 pipelines/build_group4.py  # Internet infrastructure and maritime traffic
python3 pipelines/build_a_thousand_lighthouses.py  # OSM lighthouse signals via QLever. Use --cached to verify and replay the pinned release extract.
python3 pipelines/build_group5.py  # Ancient places, heritage and civil time
# Argo: link pipelines/raw/invisible-ocean to external storage first (~203 MB).
python3 pipelines/build_invisible_ocean.py  # Verify frozen files or fetch missing files. --refresh accepts upstream changes and updates hashes.
python3 pipelines/build_group6.py  # Trails, passes and dark skies
python3 pipelines/build_coffee_trade_flows.py  # Green coffee trade flows and production (FAOSTAT; downloads about 480 MB)
python3 pipelines/build_animal_migrations.py  # Tracked animal migrations (Movebank)
python3 pipelines/build_cyclone_tracks.py --refresh  # Tropical cyclone tracks (IBTrACS, 145 MB download)
# Ski atlas: run at most once a day (OpenSkiData's terms). It downloads about 1 GB into
# pipelines/raw/ski-atlas/, so link that folder to a larger disk first.
python3 pipelines/build_ski_atlas.py  # Ski areas, boundaries, runs and lifts (OpenSkiData); --cached rebuilds without downloading
python3 pipelines/build_drowned_world.py  # Remove pipelines/raw/drowned-world/grid.dods to refetch the 9 MB CEDA subset.
python3 pipelines/build_paleo_globe.py  # Continents through deep time (GPlates Web Service); delete pipelines/raw/paleo-globe/ first to fetch again (57 requests)
python3 pipelines/build_nuclear_tests.py  # Nuclear detonations 1945–2017 (SIPRI/FOA table, Wikidata); --cached reuses the downloads in pipelines/raw/nuclear-tests/
python3 pipelines/build_eclipse_paths.py  # Solar eclipse paths 2001–2100 (NASA; 148 pages, 4 MB)
python3 pipelines/build_orbital_launches.py  # Every orbital launch since Sputnik (GCAT; downloads about 15 MB); --cached rebuilds without downloading
python3 pipelines/build_refugee_flows.py --refresh  # Refugee flows 1980–2025 (UNHCR via HDX, footnotes and UNRWA figures from UNHCR's API); without --refresh it downloads only what is missing
python3 pipelines/build_crop_origins.py  # Crop origins, top producers and food-supply dependence (Khoury et al. 2016, FAOSTAT; downloads about 62 MB)
# Yarn shops: link pipelines/raw/yarn-shops to a larger disk first (220 MB of cache)
uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py  # Overture Places 2026-11-18.0, two scans of about 5 minutes
python3 pipelines/build_yarn_shops.py  # Yarn shops (OpenStreetMap, Enhetsregisteret, Kartverket, World Bank); asks about 5,800 shop websites once, about 15 minutes; --offline rebuilds from the cache
uv run --no-project --with rasterio==1.5.2 --with geopandas==1.2.1 python pipelines/build_coffee_origins.py all  # Coffee belt, mapped fields, places and farm counts (CROPGRIDS, OSM via QLever, SDPT, IBGE, INEI …); reuses raw copies in pipelines/raw/coffee-origins/ and needs the GeoNames dump placed there by hand
python3 pipelines/build_fermentation_atlas.py  # offline from the reviewed registers
python3 -m unittest pipelines.test_fermentation_atlas
# Curate and website-verify specialty coffee shops by region.
python3 pipelines/coffee/curate_region.py oslo nuremberg
```

### Food photographs

Bread and Fermentation show representative photographs from Wikimedia Commons contributors and Yilmaz, Bekiroglu and Ozulku (2026). The [photo ledger](pipelines/food-photos/ledger.json) credits each creator and links the source and individual CC BY, CC BY-SA or CC0 terms. Cropped and resized WebP versions retain those terms. The historical Pueblo bread photograph by Milton E. Porter comes from the Library of Congress and is in the US public domain. [Rebuild or extend the collection](pipelines/food-photos/README.md) with Node and Sharp.

### Regional evidence in both atlases

The offline builders attach [Asian](pipelines/atlas-regions/asia-cleared) and [western](pipelines/atlas-regions/west-cleared) evidence to existing records and add regional associations. Inspect a record for the place scope, aliases, sources, revisions, contributors, changes and terms. Keep the nested evidence when exporting. Separate downloads preserve the Wikimedia contributors’ [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) adaptations independently of MAFF material, article summaries, Regione Umbria and Polish agriculture ministry records, and INAO designation and area data. Each source retains its own terms. The [place crosswalk](pipelines/atlas-regions/place-matches) uses GeoNames under CC BY 4.0 and Wikidata under CC0. Exact matches provide representative locations. Unresolved associations have no new pin.

The [regional amendments](pipelines/atlas-regions/asia-next/README.md) and [China and India evidence](pipelines/atlas-regions/asia-four/README.md) include summaries of seven Frontiers studies under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), official Chinese administrative annex facts and regional usage from [김치타운관리사무소 · 김치의 종류](https://www.gwangju.go.kr/kimchitown/contentsView.do?pageId=kimchitown144) under [KOGL Type 1](https://www.kogl.or.kr/info/license.do). The separate Kullu description credits [Rajani Gairshail and Wikimedia Commons contributors](https://commons.wikimedia.org/w/index.php?oldid=1225079111) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each adaptation retains its own linked credit and change notice. Study observations are searchable without pins.

### Bread Atlas

[Explore injera](https://map.pecori.no/?view=bread-atlas&food=injera) or use Clear all to browse 837 records across 111 countries and territories. The 747 food IDs include families, varieties, traditions and products. Select a group to browse nearby or overlapping records. 497 associations use 321 representative points. The 340 text-only associations remain searchable, as does the separate glossary. Bakery locations have city precision. Pins imply neither birthplace nor exact premises. A grain or method describes one documented example. Unknowns are omitted from the snapshot and available as filters. Hydration is water divided by flour by mass for a separate example recipe, excluding other liquids and fats.

The separate [EU protected bread download](public/data/bread-atlas-eu-gi-facts.json) credits the European Commission, DG Agriculture and Rural Development, eAmbrosia, [Pane casareccio di Genzano](https://webgate.ec.europa.eu/eambrosia-api/api/geographical-indications/EUGI00000013334), PGI-IT-1553 / EUGI00000013334. Retrieved and verified 30 December 2026. We selected registration facts, normalized the date and place and wrote an English summary. The [Italian specification](https://webgate.ec.europa.eu/eambrosia-api/api/v1/attachments/59721) (page 1, articles 1–3), MASAF and Comune di Genzano di Roma support the municipal scope. Keep the source links and notices. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) applies to eligible Commission content under the [Commission notice](https://commission.europa.eu/legal-notice_en). No rights to protected names, logos, third-party documents or certification are granted. No endorsement implied.

The [European bread selection](pipelines/bread-atlas/regional/western.csv) documents 113 associations without map points. The [source ledger](pipelines/bread-atlas/regional/western-sources.csv) and western download credit Italian, Polish, German and English Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep revision, history and adaptation notices with these accounts. The Pasimata account covers the Lucca area, while Ciaffagnoni refers to Manciano. The Brindisi olive puccia and Fasano Good Friday focaccia have their own accounts. The default links still open Salento and Genoa. The Bisceglie calzone summary combines the Italian Wikipedia account with [Cultura — Cucina tipica](https://www.comune.bisceglie.bt.it/vivere-il-comune/conoscere-il-territorio/cultura/) by Comune di Bisceglie, updated 11 June 2025, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The English adaptation selects one filling and a local name. Keep both credits with the [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) adaptation.

The [Emilia-Romagna download](public/data/bread-atlas-emilia-by.json) covers ten more varieties and two regional accounts of existing breads. The [source ledger](pipelines/bread-atlas/regional/emilia-by-sources.csv) credits Regione Emilia-Romagna, Agricoltura, caccia e pesca under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Place and food facts selected, English summaries and scoped names. No images, marks or third-party extracts. The regional sheet describes a maize version of batarò in Val Tidone. Guiglia’s Borlengo has its own batter account. The Monte Colombo account of Pagnotta pasquale concerns the former parish before 1934. To open that account directly, use `?view=bread-atlas&food=europe-west-bread-it-pagnotta-pasquale-monte-colombo`.

The [local bread accounts](pipelines/bread-atlas/regional/practices.csv) add 31 searchable records without pins. The [citations](pipelines/bread-atlas/regional/practices-sources.csv) and [Dutch Crunch naming note](pipelines/bread-atlas/regional/tiger-name.json) credit Wikipedia and Wikivoyage contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The Belmont article also incorporates work from other sites under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Retain its [contributor history](https://en.wikivoyage.org/w/index.php?title=Belmont_(California)&action=history). The separate siSwati note selects and summarizes one steamed bread from the [Africa-Europe Cookbook](https://www.eeas.europa.eu/sites/default/files/cookbook_final_july_18_2019_nn.pdf#page=22), Traditional Swazi Meal, p. 43, European Union Delegation to the African Union, Publications Office of the European Union, © European Union 2019. Keep this acknowledgement under the [EU reuse notice](https://www.eeas.europa.eu/sites/default/files/cookbook_final_july_18_2019_nn.pdf#page=3).

The [regional bread accounts](pipelines/bread-atlas/regional) include 29 adaptations by place from Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). A separate collection of nine Sesotho names and summaries credits Pulane Nkhabutlane, Henriëtte L. de Kock and Gerrie E. du Rand, [Journal of Ethnic Foods 6, 12 (2019)](https://doi.org/10.1186/s42779-019-0012-8), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The two downloads include source links and changes.

The original [curated tables](pipelines/bread-atlas) and their derived records adapt facts from Wikipedia and Wikibooks contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each record links its article and any separate recipe. Notes, classifications and calculations are original. Original city coordinates are rounded from [Natural Earth populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) and country label points come from [Natural Earth countries](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) (both public domain). Bakery websites are corroborating links only. Sources checked 27–29 December 2026.

The [Italian regional accounts](pipelines/bread-atlas/italy) credit Italian Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) and [Città di Troina](https://www.comune.troina.en.it/it/eventi/sagra-della-vastedda-cu-sammucu) separately under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). English summaries, local names and geographic associations are adapted from the credited sources.

To refresh the Bread Atlas, check the articles, geographic evidence, recipes and bakery links in the [source notes](pipelines/bread-atlas/README.md). Update the CSV rows and checked dates, keep food IDs stable across views, then run the offline build, coverage audit and tests listed there.

### Fermentation Atlas

[Historical popoe](https://map.pecori.no/?view=fermentation-atlas&food=popoe) in the Mangareva Islands draws on James L. Flexner, [The colonial buildings of the Mangareva Islands, French Polynesia](https://doi.org/10.70460/jpa.v13i2.347), Journal of Pacific Archaeology 13(2), online 2023, issue 2024, [p. 76](https://pacificarchaeology.org/index.php/journal/article/download/347/485#page=8). Adapted and condensed for a historical food-use record under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [downloadable evidence](public/data/fermentation-atlas-mangareva.json) retains the qualification that the paste was usually made from breadfruit.

[Explore the atlas](https://map.pecori.no/?view=fermentation-atlas) or [compare injera records](https://map.pecori.no/?view=fermentation-atlas&food=injera). The atlas links 910 food identities and 503 separately catalogued products to 1,656 associations. Of these, 1,368 use 350 reference points and 288 have text only. The [West African studies](pipelines/atlas-regions/west-africa/sources.csv) contribute 32 of these associations and two observations on existing records under CC BY 4.0. The [West African inventories](pipelines/atlas-regions/west-africa/revisions.csv) add 13 associations, seven alternate names and three notes adapted from Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the revision links, contributor histories and changes in the [separate evidence download](public/data/fermentation-atlas-africa-west-by-sa.json). The [Southeast Asian studies](pipelines/atlas-regions/southeast-asia/sources.csv) document 43 associations, 15 observations and nine alternate names. Preserve the separate [CC BY 4.0](public/data/fermentation-atlas-sea-by.json) and [CC BY-SA 4.0](public/data/fermentation-atlas-sea-by-sa.json) credits, article links and changes when reusing these summaries. The separate [Maloha credit](pipelines/atlas-regions/africa-foods/sudan-sources.csv) carries the article’s Creative Commons Attribution notice without a specified version. [African culinary evidence](pipelines/atlas-regions/africa-foods) includes 18 attached observations outside these totals and credits nine studies under CC BY 4.0. The atlas also includes 28 supporting records, with six interview locations and 22 text-only accounts. The [Africa and Latin America ledger](pipelines/atlas-regions/nondairy) credits six studies and GeoNames under CC BY 4.0. Six further records describe French cider designations and have their own filter. A country or region point represents the stated area. It does not identify an origin, producer address or production boundary. Search across scripts and aliases, filter by region and category, or choose a map point to browse every record there. Durations cover 47 documented examples and may refer to one stage.

The [Maghreb sources](pipelines/atlas-regions/maghreb/sources.csv) document 46 unpinned associations, 63 alternate names and 20 notes. Keep the authors and source notices for the [nine journal accounts under CC BY 4.0](public/data/fermentation-atlas-maghreb-by.json) and the contributors, revisions, histories and changes for the [26 Wikimedia revisions under CC BY-SA 4.0](public/data/fermentation-atlas-maghreb-by-sa.json). Both downloads include per-use credits. Retain the licence of each attachment when reusing it.

The [Central Asian ledger](pipelines/atlas-regions/central-asia/sources.csv) covers 29 unpinned associations, 19 attached notes and 13 spellings. Retain the authors and notices for [journal summaries](public/data/fermentation-atlas-central-by.json) under CC BY 4.0 and the contributors, histories and revisions for [Wikimedia adaptations](public/data/fermentation-atlas-central-by-sa.json) under CC BY-SA 4.0.

The [additional Southeast Asian sources](pipelines/atlas-regions/southeast-asia/local-sources.csv) support 12 unpinned associations, three local labels, six alternate spellings and nine notes. Keep the [Lautem field account](public/data/fermentation-atlas-sea-local-by.json) under CC BY 4.0 and the [Wikimedia adaptations](public/data/fermentation-atlas-sea-local-by-sa.json) under CC BY-SA 4.0, including contributor histories and changes.

[Latin American and Caribbean evidence](pipelines/atlas-regions/latin-america/latin-america-sources.csv) credits 14 studies under CC BY 4.0 for 22 text-only associations and 28 attached observations. A separate [Shuar account](pipelines/atlas-regions/latin-america/shuar-sources.csv) by Colehour et al., PeerJ 2 e479 (2014), contributes one observation under CC BY 3.0. Both downloads retain the article credits and changes.

[Barbados historical accounts](pipelines/atlas-regions/latin-america/barbados-sources.csv) summarize public-domain works by Richard Ligon (1657) and Griffith Hughes (1750). Fermentation is inferred for Perino. The separate Puerto Rican Maví download adapts [English Wikipedia contributors](https://en.wikipedia.org/w/index.php?title=Mauby&oldid=1353589067) and [Colaboradores de Wikipedia](https://es.wikipedia.org/w/index.php?title=Mab%C3%AD&oldid=166727206) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It translates and narrows the accounts to the fermented Puerto Rican drink.

[Cuban historical accounts](pipelines/atlas-regions/latin-america/cuba-history-sources.csv) credit Estéban Pichardo, Constantino Suárez, Samuel Hazard in Adrián del Valle’s translation, and the collection edited by Rafael Cowley and Andrés Pego. [Grenada’s estate cacao](pipelines/atlas-regions/latin-america/grenada-sources.csv) draws on Arthur W. Knapp’s 1920 trade account, public domain in the US. [Haiti’s cacao](pipelines/atlas-regions/latin-america/haiti-sources.csv) credits the International Labour Organization’s PROFIT project for its account of 2023 production. The separate [eastern Cuba and El Seibo accounts](pipelines/atlas-regions/latin-america/island-accounts-sources.csv) credit Colaboradores de Wikipedia under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The summaries limit the evidence to culinary names, forms and places. See the [individual credits and changes](pipelines/fermentation-atlas/README.md#cuba-and-el-seibo).

The [source ledger and replay guide](pipelines/fermentation-atlas/README.md) documents the credits, licences, modifications and limits of each source. The [original register](pipelines/fermentation-atlas/traditions.csv) retains 100 records adapted from English, Japanese and Spanish Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), with supplementary work by [Kharnaior and Tamang](https://doi.org/10.3389/fmicb.2022.868383) and [Mukherjee et al.](https://doi.org/10.3389/fnut.2022.902642). Additional names, classifications and associations adapt [FermDB by Hernández-Velázquez et al.](https://doi.org/10.1016/j.tifs.2024.104569), [Zinno et al., Table S1](https://pmc.ncbi.nlm.nih.gov/articles/PMC9658602/#app1-nutrients-14-04581) and [regional studies](pipelines/fermentation-atlas/reviews.csv) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Place references also use [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) public domain data and [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access) under CC0. Retain individual source links and modification credits on reuse.

For a refresh, check the sources, licences and row decisions first. Run `python3 pipelines/fermentation-atlas/acquire.py --download` for pinned exports, review the hand-edited registers and rebuild and test with the commands above. Run `python3 pipelines/fermentation-atlas/audit.py` to check counts and `node --test src/views/fermentation-atlas/atlas.test.mjs` to check navigation. Offline replay does not renew the verification date.

### The Invisible Ocean

[Explore the replay](https://map.pecori.no/?view=invisible-ocean). These data were collected and made freely available by the international Argo project and the national programs that contribute to it. [Argo (2000), Argo float data and metadata from Global Data Assembly Centre (Argo GDAC), SEANOE](https://doi.org/10.17882/42182). [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Argo acknowledgement](https://argo.ucsd.edu/data/acknowledging-argo/).

- Retrieved 26 December 2026 from the [Ifremer GDAC](https://data-argo.ifremer.fr/dac/). The [manifest](pipelines/invisible-ocean/floats.csv) pins 21 floats with sustained tracks in the Atlantic, Indian, Pacific and southern waters. This curated sample favours moving floats with usable profiles. The source files change as quality control continues. Keep the original cache to reproduce the snapshot.
- 1 January 2021 through 31 December 2022 UTC. The [pipeline](pipelines/build_invisible_ocean.py) kept 1,526 of 1,531 stations, dropping five for position or time. One delayed-mode ascent per float and cycle, station time and position QC 1. Positions are rounded to four decimals and shown on the UTC station day. The replay estimates travel linearly across consecutive fixes up to 15 days apart, splitting at 180°. Ten gaps remain open. A float's actual underwater route is unknown.
- [Adjusted values and QC](https://argo.ucsd.edu/data/how-to-use-argo-files/) must pass together at the same level. All three flags must be 1. This view caps reported adjustment errors at 5 dbar, 0.02 °C and 0.05 on the practical salinity scale. It retains the shallowest qualifying sample per 10 dbar above 200 dbar and per 50 dbar below, down to 2,100 dbar. This leaves 79,346 triples from 1,065,981 qualifying levels across 1,425 profiles. The other 101 fixes have no qualifying pairs. Charts show the latest fix at or before the replay day. Pressure is rounded to 0.1 dbar, in-situ temperature and practical salinity to 0.001. The [standard-ocean conversion](https://data.ngdc.noaa.gov/platforms/ocean/nos/DAPRs/OPR-O167-FA-04.pdf#page=94) estimates depth from pressure and latitude.

### The Drowned World

GEBCO Bathymetric Compilation Group 2026 (2026). [The GEBCO_2026 Grid - a continuous terrain model for oceans and land at 15 arc-second intervals](https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2026-grid). doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa. Retrieved 27 December 2026 via [CEDA](https://data.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf). Public domain with attribution under the [GEBCO terms](https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use). This independent illustration has no official endorsement. Unsuitable for navigation or safety decisions.

- The [pipeline](pipelines/build_drowned_world.py) takes one point per 40 × 40 block of the modern ice-surface grid, including seafloor relief and the tops of the Greenland and Antarctic ice sheets. GEBCO assumes mean sea level, but [some shallow-water inputs use other vertical datums](https://www.gebco.net/data-products/gridded-bathymetry-data). WGS84 pixel centres, integer metres, 2,160 × 1,080 samples. Each hemisphere stores south-to-north rows of little-endian signed 16-bit values, compressed with zlib and encoded as base64.
- A 10′ cell spans about 18.5 km at the equator. Point sampling misses small islands, narrow straits, summits and trenches. The screen interpolates heights, shades local slopes and traces the modern zero contour from the same samples, including inland depressions. Area totals classify each cell by its sample and weight it by the difference in sine of its latitude bounds. At 0 m, 71.01% lies at or below the threshold. A one-metre slider increment gives no guarantee of metre accuracy.
- Water fills disconnected basins too. Ice, landforms and crust stay fixed as the threshold moves. Bookmarks illustrate modern shelves and ridges, with no claim to reconstruct past geography or predict flooding. Run `node --test src/views/drowned-world/model.test.mjs` with Node 24 to validate the snapshots and controls.

## Design Docs

- [Architecture & Stack Brainstorm](docs/architecture.md)
- [Standardized View Specification](docs/view-spec.md)
- [Dataset & View Ideas](docs/dataset-ideas.md)

## Data Attribution

**The Microbial World of Food** connects 24 taxa with 23 foods through 55 associations in 33 records. The [20 open papers](pipelines/microbial-world-of-food/studies.csv) are credited by author, date and title in the explorer. Summaries and name cross-references are adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The 24 [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) country labels are public domain. See [the pipeline](pipelines/build_microbial_world_of_food.py) for source URLs. To refresh, check each paper’s license, evidence and geographic scope, update the [curated CSVs](pipelines/microbial-world-of-food/) and verification dates, rebuild and run `python3 -m unittest pipelines.test_microbial_world_of_food`. Each row in the pipe-delimited evidence CSV cites the finding for all taxa on that row. Country labels may refer to food practice, a collection, or material provenance. They do not pinpoint study sites.

**A Thousand Lighthouses** uses [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The [downloadable GeoJSON](public/data/a-thousand-lighthouses.geojson) is a derivative database offered under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Retrieved 2026-12-26 via [QLever](https://qlever.dev/api/osm-planet?cmd=stats), with OSM updates through 2026-12-25 23:00 UTC.

The worldwide sample contains 3,880 stations with one usable unnumbered [light characteristic](https://wiki.openstreetmap.org/wiki/Seamarks/Lights). The extract starts with 4,499 OSM features tagged `man_made=lighthouse` with an unnumbered character. In order, exclusions cover 201 other structures, 32 lifecycle or status conflicts, 34 indexed lights, 25 multiple-lamp arrangements, four unsupported categories, five emergency or conditional signals, 315 complex or unknown signals and three probable duplicates. The pipeline checks all numbered light keys found in this extract, including sector limits and sequences. Unnumbered sector limits appear in the inspector. The globe does not simulate directions or operating schedules.

Coverage depends on local mapping. A station represents an OSM record. The physical lamp count and current operation are unverified. Small footprints use bounding-box centres, coordinates are rounded to four decimals and the same-colour 25 m duplicate check may combine nearby stations. Each record links to OSM. A fresh download saves a separate file by SHA-256. Exact replay requires the matching cached file in `pipelines/raw/a-thousand-lighthouses/`, with its hash pinned in the pipeline.

All 3,880 stations have colours, 3,605 have numeric periods and 3,198 have numeric ranges. Playback uses 1,752 sequences consistent with the recorded period and characteristic, 213 equal light/dark cycles and 1,594 inferred rhythms. Another 196 are fixed and 125 unresolved lights stay steady. Conflicting groups, durations or character tags remain visible in the inspector. Starting phases and fades are artistic. Slow displays can miss brief flashes. Halo size suggests [nominal range](https://www.iala.int/wiki/dictionary/index.php/Nominal_Range) at 10 NM meteorological visibility. Unknown ranges use small halos. Weather, elevation and obstacles affect actual visibility. **Art only. Unsuitable for navigation.**

Run `python3 -m unittest pipelines.test_a_thousand_lighthouses` and `node --test src/views/a-thousand-lighthouses/signal.test.mjs` (Node 24) to check eligibility, the snapshot and playback.

- FAO. 2025. FAOSTAT: Detailed trade matrix. [Accessed on 2 December 2026]. https://www.fao.org/faostat/en/#data/TM Licence: CC-BY-4.0.
- FAO. 2025. FAOSTAT: Crops and livestock products. [Accessed on 2 December 2026]. https://www.fao.org/faostat/en/#data/QCL Licence: CC-BY-4.0.
- Bar-tailed godwit tracks: Battley PF, Lisovski S, Conklin JR. 2024. Data from: Study "Bar-tailed Godwit geolocator tracking New Zealand 2013-2014". Movebank Data Repository. https://doi.org/10.5441/001/1.327 (CC BY 4.0). The other 11 Movebank packages are CC0 1.0; each package's citation is shown in the view's inspector.
- Gahtan, Jennifer; Knapp, Kenneth R.; Schreck, Carl J. III; Diamond, Howard J.; Kossin, James P.; Kruk, Michael C. (2024). International Best Track Archive for Climate Stewardship (IBTrACS) Project, Version 4.01. [since 1980 subset]. NOAA National Centers for Environmental Information. https://doi.org/10.25921/82ty-9e16 [accessed 2026-12-02].
- Knapp, K. R., M. C. Kruk, D. H. Levinson, H. J. Diamond, and C. J. Neumann, 2010: The International Best Track Archive for Climate Stewardship (IBTrACS): Unifying tropical cyclone best track data. Bulletin of the American Meteorological Society, 91, 363-376. doi:10.1175/2009BAMS2755.1
- Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn
- Plate reconstructions from Müller, R. D., Flament, N., Cannon, J., Tetley, M. G., Williams, S. E., Cao, X., Bodur, Ö. F., Zahirovic, S., and Merdith, A. (2022), "A tectonic-rules-based mantle reference frame since 1 billion years ago – implications for supercontinent cycles and plate–mantle system evolution", Solid Earth 13, 1127–1159, doi:10.5194/se-13-1127-2022. Model files v1.2.2, doi:10.5281/zenodo.10910449, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), reconstructed with the GPlates Web Service (https://gws.gplates.org). Changes made: coordinates rounded to 0.1°, polygons under 500 km² dropped.
- Nuclear explosions table: Bergkvist & Ferm, *Nuclear Explosions 1945–1998* (FOA and SIPRI, 2000), transcribed in data-is-plural/nuclear-explosions, MIT License, Copyright (c) 2016, Jeremy Singer-Vine.
- North Korean tests 2006–2017: Wikidata (CC0 1.0).
- Eclipse predictions courtesy of Fred Espenak, NASA/Goddard Space Flight Center, from eclipse.gsfc.nasa.gov.
- McDowell, Jonathan C., 2020. General Catalog of Artificial Space Objects, Release 1.8.9, https://planet4589.org/space/gcat. Licence: CC-BY-4.0. Retrieved 2 December 2026.
- Orbital launches, the place label "Baikonur": it follows the English label of Wikidata item Q177477 (CC0 1.0), because GCAT spells it "Baykonur".
- UNHCR Refugee Population Statistics Database. End-year figures and mid-2026 figures, from the Humanitarian Data Exchange (https://data.humdata.org/dataset/unhcr-population-data-for-world), CC BY 3.0 IGO. Footnotes and UNRWA figures from UNHCR's API, CC BY 4.0, under UNHCR's Terms of Use for Datasets (https://www.unhcr.org/what-we-do/data-and-publications/data-and-statistics/terms-use-datasets). UNHCR has not endorsed this map.
- Country points: Natural Earth (public domain).
- Khoury CK, Achicanoy HA, Bjorkman AD, et al. 2016. Origins of food crops connect countries worldwide. Proc. R. Soc. B 283: 20160792. doi:10.1098/rspb.2016.0792. Data: Zenodo record 5006466, CC0.
- © OpenStreetMap contributors. Yarn shops from OpenStreetMap, queried through QLever on 3 December 2026, under the Open Database License (https://www.openstreetmap.org/copyright). `public/data/yarn-shops.geojson` is derived from it and is offered under the ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/).
- Overture Maps Foundation, overturemaps.org. Places, release 2026-11-18.0, CDLA-Permissive-2.0. Includes Foursquare OS Places: Copyright 2024 Foursquare Labs, Inc., Apache License 2.0. Includes AllThePlaces, CC0-1.0.
- Contains data under the Norwegian licence for Open Government data (NLOD) distributed by Brønnøysundregistrene. Enhetsregisteret, retrieved 3 December 2026, https://data.brreg.no/enhetsregisteret/api/; licence https://data.norge.no/nlod/en/2.0. The rows were filtered, merged with other sources and placed on the map.
- © Kartverket. Address points from "Matrikkelen - Adresse" through ws.geonorge.no, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), used to place the register rows.
- World Bank, World Development Indicators: Population, total (SP.POP.TOTL), 2023. https://data.worldbank.org/indicator/SP.POP.TOTL Licence: CC BY 4.0.
- Tang, F.H.M., Nguyen, T.H., Conchedda, G. et al. 2024. CROPGRIDS: a global geo-referenced dataset of 173 crops. Scientific Data 11, 413. Figshare doi:10.6084/m9.figshare.22491997, v1.08 coffee layer. Licence: CC BY 4.0.
- Coffee plots, mills and processing sites: © OpenStreetMap contributors (ODbL 1.0), queried through QLever.
- Harris, N.L., Goldman, E.D. & Gibbes, S. 2019. Spatial Database of Planted Trees Version 1.0. World Resources Institute. Honduras coffee from the Instituto de Conservación Forestal map of 2013. Licence: CC BY 4.0.
- Perroy, R. & Collier, E. 2021. 2020 Update to the Hawaiʻi Statewide Agricultural Land Use Baseline. Hawaii Department of Agriculture. Public domain (State of Hawaii Terms of Use).
- GeoNames (CC BY 4.0): coffee estates and the centroids of Brazil's municípios and Peru's districts.
- Macchiavello, R. & Morjaria, A. 2020. Replication data for "Competition and Relational Contracts in the Rwanda Coffee Chain". Harvard Dataverse, doi:10.7910/DVN/IGJFVP. Licence: CC0 1.0.
- Fuente: INEGI, Directorio Estadístico Nacional de Unidades Económicas (DENUE), noviembre 2026, clase 311921 "Beneficio del café". Transformed: only name, class, municipality, state and ID kept.
- IBGE, Censo Agropecuário 2017, SIDRA table 6955 (establishments with 50 or more coffee trees and area existing, arabica and canephora).
- INEI, IV Censo Nacional Agropecuario 2012, open microdata. Licence: Open Data Commons Attribution.
- Wikidata (CC0 1.0): coffee estates.
- Fundación Circuito del Café and Esri Panamá, "Fincas de café" (reuse with credit, per the item licence).
