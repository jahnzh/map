# Beneath Kaifeng · 3D scenes

Reviewed 28 December 2026 against story commit `ed098b7`. All six scenes, shaders, materials and WebP frames are original. No map tiles, third-party illustrations, photographs, point clouds, measured geometry, testimony, text facsimiles or recordings are included. References below supply historical facts and physical relationships. All screen distances and trajectories are illustrative. This module makes no geographic coordinate claims.

## Kaifeng

[Storozum et al., Scientific Reports (2020)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), Results by site, Discussion and Figs. 2–9. The street combines contemporary paving, bicycles, wires and traditional storefronts. The sectional wall combines courses of brick, cobble paving, rubble, sediment and ceramics. The cut, colors, exact storefronts, alignment of deposits, decoration of vessels and all dimensions are artistic choices. The gatehouse, parapet and rising water illustrate the authors’ proposed trapping of water inside the walls. Neither the operator of the breach nor the flood elevation can be read from this scene.

| Excavation | What the model conveys | Evidence limits |
| --- | --- | --- |
| Xinzhengmen | Scoured paving, exposed cobbles, a trench about 8 m deep | Figs. 2–3. The trench reached Song remains outside Ming walls. Its depth includes layers older than 1642. |
| Yongning Wangfu | Porcelain and broken masonry in silt | Figs. 4–5. Approximately 3 m is the thickness of the 1642 deposit here. About 2 m below modern ground is the Discussion’s broader estimate for its position inside the walls. |
| Dichen Xiyuan | Sediment visible through the mouth of a vessel on its side | Fig. 6c documents an overturned vessel and preserved strata. The modeled bands indicate layering only. |
| Xinjiekou | Wooden plaque | Fig. 7. A date of 1637 was read at this site. No lettering is reproduced. |
| Yulongwan | Group of coins | Site description and Fig. 8. No specific denomination or number is inferred. |

Objects from different sites share a comparative display. Thin brass dividers and the heading “Separate excavations” mark the comparison. Each label uses a fixed point directly above its find. The camera holds for 4.08 s on the first three sites. Labels disappear during the two lateral moves and when their anchors leave the frame. The five excavations are separate and their spacing here has no archaeological significance. The final return uses the same seed, geometry and camera track as the opening. The siege wall now has a continuous backing and coping. The lens looks down far enough to show the rising water above the live captions.

## Rivers and printing

* **Lower Yellow River.** [Scientific Reports (2018)](https://www.nature.com/articles/s41598-018-30497-4), discussion of sedimentation, and [Storozum et al. Fig. 1d](https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/). Falling grains, accumulated beds and repeated dike raising compress a possible long-term sequence. The section exaggerates height and particle size. A fixed lens and dashed field-level datum keep the change in relative height visible. Neither deposition rate nor timing of maintenance is measured here.
* **Min River.** [Zheng et al., Sustainability (2020)](https://www.mdpi.com/2071-1050/12/6/2431), Fig. 2, headworks description and conclusions ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Oblique view from downstream, looking upstream. The Min moves toward the viewer, along positive Z. The Fish Mouth divides the flow. The Inner River on screen right curves along the mountain side toward a constricted intake at Baopingkou. The Outer River on screen left takes much of the high flow and sediment. Once the surface rises above the low crest, water crosses Feishayan from the Inner River toward the Outer River. Arrows, splines and moving flecks indicate direction only. Terrain, pavilion, rockwork and timings are schematic. Auxiliary works, later gates and construction phases are omitted. No split ratio, historical layout or sediment transport rate is asserted.
* **Wuhan.** [Chris Courtney, DisasterHistory.org](https://disasterhistory.org/central-china-flood-1931), journalism discussion and note 19. Presses flooded across the disaster zone. The scene imagines a shop, a composing bench and blank sheets. No connection between this room and Xie Qianmao, his book or his exact experience is claimed. [Museums Victoria HT 15172](https://collections.museumsvictoria.com.au/items/715289) catalogs a platen press, estimated 1930s. The catalog title mentions treadle operation but the description mentions an electric motor. The date of manufacture is uncertain. The original prop illustrates one possible platen mechanism. Neither the historical account nor the catalog imagery was copied. This collection record cannot establish which machine was present in Wuhan.

## Playback and verification

The player imports `createShot(id, lowPower)` from `src/specials/beneath-kaifeng/models/index.ts` with Three.js and types 0.180.0. Use `update(p, aspect, reduced)` before projecting labels and rendering. The story citations cover the chapters. Append any scene-specific sources and show the accuracy note. Dispose on release. Run `node --test pipelines/test_kaifeng_models.mjs` on Node 24.

## Still edition

The import-free [cue metadata](../src/specials/beneath-kaifeng/models/stills.ts) supplies filenames including extensions, optional cue slugs and chapter notes. Use `stillOverrides[id][cueIndex]` and `stillCaptions[id][cueIndex]` with **zero-based** array indexes. Filenames count cues from one. The notes in `stillNotes[id]` describe the full sequence for that chapter. Use the chapter’s own evidence and source credit as well. Keep the full width visible on narrow screens, especially in the three-part comparison and hydraulic diagrams.

The 19 model cues reuse existing frames where appropriate. Fourteen new 1280 × 720 WebPs total 1,057,074 bytes. Existing single-frame assets are retained, including unused posters. Values below are normalized **render positions** within a model. Display changes happen at the narration boundaries, independently of where a representative still was rendered.

| Chapter | Frames in cue order | Meaning |
| --- | --- | --- |
| street | street.webp, .316, .602, return.webp | Modern street, exposed paving, 1642 reveal, close view of the finds |
| silt | .048, .516, .93 | Suspended silt, sediment accumulation, raised bed relative to a fixed field-level line |
| dujiangyan | .24, .593, .872 | Divider, irrigation branch on the right, spillway and intake |
| siege | .247, .46, .685, .91 | Water at the wall, three separate excavations, Yongning porcelain, Dichen vessel with preserved layers |
| wuhan | .078, wuhan.webp, .915 | Rising water in an imagined shop. Blank pages are illustrative props, with no attributed text |
| return | return.webp, street.webp | Buried remains followed by the same opening image for the final question |

At film time 124.16 s the fourth siege cue shows the overturned vessel. The comparison at the second cue uses three isolated crops of the illustrative display, with gutters and names for each site. Two additional sites receive their own close views. No shared trench or single depth is implied. The transition in the animated edition holds on the comparison at .38–.55, moves to Yongning Wangfu at .55–.63 and reaches Dichen Xiyuan at .84.

### Rendering and verification

New frames were rendered from the high-quality models in Chromium with sRGB, antialiasing, no tone mapping and PCF soft shadows. The output canvas is 1280 × 720, WebP quality .846. On cue 2 of siege the camera at (5.27, −3.12, 4.56) faces (5.27, −4.31, 1) with zoom 1.55. The 370 × 197 crops are centered horizontally on each model object and begin 100 pixels above its projected center. Cue 3 uses camera (2.62, −3.48, 3.04), target (2.48, −4.39, 1), zoom 1.28. Cue 4 uses camera (.53, −3.90, 3.13), target (.10, −4.23, 1.19). The final Dujiangyan view uses a vertical view offset of 19% of the image height to clear the subtitle. Other cues use the normal camera. Original English labels and leaders are drawn onto the still canvas after rendering. The three reused frames come from the earlier 1600 × 900 exports at quality .9, using street at 0, return at .12 and Wuhan at .57. Compression and font metrics can vary by browser.

A temporary Vite harness on port 5243 served the isolated bundle without the public data directory. Chromium on ao used DevTools port 9363. Multiple frames of each shot were inspected at 800 × 450 and 360 × 710, including low power mode on portrait. The local evidence directory `pipelines/raw/kaifeng-models/` contains review iterations, the render harness, final still contact sheet, build log and source copies. The integrated player's overlays, label collision handling and frame rate on real devices require separate review.

### Evidence review follow-up

The ignored directory `pipelines/raw/kaifeng-models/revision/` contains an isolated Chromium harness using the tracked player annotation function and CSS from `d17f2cd`, plus its Dujiangyan camera offset. The captures exercise out-of-order seeks in normal and reduced motion at 800 × 450 and 360 × 710. Reduced motion here means the model’s stepped camera mode. That earlier review covered the original single-frame posters. The release pass supersedes those poster choices with the cue sequence above. The Wuhan press correction changes catalog credit only.

Run `node --test pipelines/test_kaifeng_models.mjs` to check the held camera, fixed positions over all five finds, off-screen culling, upstream camera, downstream flow markers, overflow onset, and press attribution. The final pass includes model and annotation rendering only. The assembled player should still be checked with its live subtitle heights and dissolve.

### Release review follow-up

The ignored directory `pipelines/raw/kaifeng-models/release/` holds the isolated render recipe (`art.js`, `art-index.html`, `art-harness.mjs`), animated samples, still proofs and logs. Animated samples use the reviewed player CSS and annotation code from `d4fc9ce`. The still proofs exercise the cue metadata with the reviewed typography and full-width containment at 800 × 450 and 360 × 710. They are a layout check in an isolated harness. The integrating player owns the final scaling, cue selection, loading behavior and captions.

Regression tests additionally check image availability, the pot and street choices, continuous wall coverage at both edges from portrait to ultrawide, waterline position, and a stable projected field level.
