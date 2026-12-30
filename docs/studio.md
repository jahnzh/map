# RustGIS Studio

Open **Studio** from the globe toolbar or **Open in Studio** from a supported inspector, for example `?view=bread-atlas`. The full-screen dialog keeps the current URL and globe mounted. The active supported view starts checked. Select one or more layers and choose **Launch RustGIS**. **New tab** always starts from the original layers. Use **Globe** to return.

## Navigation and keyboard

Inside the canvas, RustGIS can consume Tab, Escape and Alt + Left. Use the browser’s Back key or switch browser tabs and return to focus **Globe** without losing the project. In desktop Chromium with two tabs, press Ctrl + Tab, then Ctrl + Shift + Tab. With only one tab, press Ctrl + T to open another, then Ctrl + Shift + Tab to return. This leaves the extra tab open. Press Enter to request closing it. Cancel to keep the project, then choose **Resume project** to continue working. **Reset layers** discards the current workspace only after confirmation. On narrow screens, tap the × beside Data Sources in RustGIS to close its side pane and widen the map. Tap the up chevron above the ribbon to collapse the tools. Save your project before leaving.

Both launch options check for a live WebGL2 context or a WebGPU adapter that can create a device. If neither works, enable browser graphics acceleration, restart the browser or try another device. The test runs before any snapshot or RustGIS request from Studio.

## Data and hosting

[OpenGeos RustGIS](https://github.com/opengeos/RustGIS) publishes the [web application](https://rustgis.app/installation/#web-app) and [Apache 2.0 licence](https://github.com/opengeos/RustGIS/blob/main/LICENSE). The site frames their hosted build. No upstream code, WASM, sample data or artwork is copied into the deployment. The app can change independently. Its HTML includes Google Analytics. Its other resources and any data or files opened inside it are subject to that external application. Use trusted files and save projects locally.

The [embed protocol](https://github.com/opengeos/RustGIS/blob/2e286126515d56e8aba426640c4697a2caca8770/apps/rustgis-web/src/embed.rs) explicitly permits framing. The [startup implementation](https://github.com/opengeos/RustGIS/blob/2e286126515d56e8aba426640c4697a2caca8770/apps/rustgis-web/src/web.rs) skips URL data in embed mode. Only after launch does the page create a sandboxed frame at `https://web.rustgis.app/?embed` and fetch the selected public GeoJSON from `https://jahnzh.github.io/map/data/` without credentials, redirects or a referrer. The frame also suppresses the referrer and requests credentialless mode where supported.

The page accepts only the exact ready notification from its current frame and origin, then sends one [format 2 project](https://github.com/opengeos/RustGIS/blob/main/schema/fixtures/layer_credit.rgis) to that origin. No URL input, map source, local file, filter or stored project is consulted for the payload. Numeric columns remain numeric. Nested evidence is JSON text. Null geometries remain null. Layer colours, source links and credits are in `src/studio/project.ts`. Each dataset keeps its own terms. **New tab** opens a first-party `?studio` page with no opener or referrer. A one-use, same-origin BroadcastChannel delivers only the explicitly chosen layer IDs. The tab removes the temporary random channel name from the address and validates the list independently. Reloading or following a copied URL returns to the picker. The same embedded project and visible credit links are used in both modes. If framing fails, **Open RustGIS directly (blank)** opens the upstream blank app with no data attached.

The [Glottolog 5.4 release](https://github.com/glottolog/glottolog-cldf/releases/tag/v5.4) matches all 8,312 published language rows. Keep the pipeline tag, [CLDF DOI](https://doi.org/10.5281/zenodo.24101243) and `public/studio-credits.html` in sync. Pleiades transformations are described on that page too. Lighthouses retain the OpenStreetMap snapshot and licence details in the project. A project created on a narrow screen stores full links and provenance in its **Layer credits** table so long URLs stay off the map. The linked credits remain visible below RustGIS.

RustGIS emits project changes including pans, without a reliable saved flag or import acknowledgement. The parent ignores these messages. It asks before discarding a running frame, even after a save, and requests the browser's unload warning. Mobile browsers may omit that warning. **Save** downloads a project. There is no automatic recovery here.

## Verification

Run `node --test tests/studio.test.mjs` with Node 22.18 or newer. Run `npm run build` and `VITE_BASE=/map/ npm run build` separately and preview each with its matching base. Check framing headers with `curl -sSL -D - -o /dev/null 'https://web.rustgis.app/?embed'`.

1. With a clean Chromium profile, inspect Network while browsing the catalog, switching views and opening the picker. There should be no RustGIS requests or resource hints. Try an unknown view and extra query parameters. They cannot add a layer.
2. Search Bread for injera and open Studio. Add Fermentation. Launch and check the frame has no referrer, receives one project, and draws both orange and blue points. Toggle Bread in the Layers pane and inspect the change. Check Edit and Analyze.
3. Under Home → Add Data, import a disposable GeoJSON FeatureCollection containing a point. Use Save, confirm the download, and inspect the three datasets under `maps[0].layers` in the saved project. Compare feature counts and unlocated rows with the original snapshots.
4. Tab into the frame and open RustGIS command search. Use browser Back to focus Globe. Cancel the Globe and Reset layers prompts, then cancel a reload. Verify the project survives. Confirm Globe and check the search and URL. Repeat with touch emulation.
5. Block snapshot requests and check the error and New tab option. Block the frame and check the delayed guidance. With Chromium `--disable-webgl --disable-gpu`, try both launch options. Check that neither creates a frame or requests RustGIS assets, even when `navigator.gpu` exists.
6. Select all six layers, choose **New tab** and verify the six names, visible OSM attribution, Glottolog credit page, blank referrer and null opener. At 360 × 800 and 390 × 844 tap the in-frame × and try zooming the widened map.
