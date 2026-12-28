# Beneath Kaifeng · 3D scenes

Reviewed 28 December 2026 against story commit `82b48c9`. All six scenes, shaders, materials and WebP frames are original. No map tiles, third-party illustrations, photographs, point clouds, measured geometry, testimony, text facsimiles or recordings are included. References below supply historical facts and physical relationships. All screen distances and trajectories are illustrative. This module makes no geographic coordinate claims.

## Kaifeng

[Storozum et al., Scientific Reports (2020)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), Results by site, Discussion and Figs. 2–9. The street combines contemporary paving, bicycles, wires and traditional storefronts. The sectional wall combines courses of brick, cobble paving, rubble, sediment and ceramics. The cut, colors, exact storefronts, alignment of deposits, decoration of vessels and all dimensions are artistic choices. The gatehouse, parapet and rising water illustrate the authors’ proposed trapping of water inside the walls. Neither the operator of the breach nor the flood elevation can be read from this scene.

| Excavation | What the model conveys | Evidence limits |
| --- | --- | --- |
| Xinzhengmen | Scoured paving, exposed cobbles, a trench about 8 m deep | Figs. 2–3. The trench reached Song remains outside Ming walls. Its depth includes layers older than 1642. |
| Yongning Wangfu | Porcelain and broken masonry in silt | Figs. 4–5. Approximately 3 m is the thickness of the 1642 deposit here. About 2 m below modern ground is the Discussion’s broader estimate for its position inside the walls. |
| Dichen Xiyuan | Sediment visible through the mouth of a vessel on its side | Fig. 6c documents an overturned vessel and preserved strata. The modeled bands indicate layering only. |
| Xinjiekou | Wooden plaque | Fig. 7. A date of 1637 was read at this site. No lettering is reproduced. |
| Yulongwan | Group of coins | Site description and Fig. 8. No specific denomination or number is inferred. |

Objects from different sites share a comparative display. The five excavations are separate and their spacing here has no archaeological significance. The final return uses the same seed, geometry and camera track as the opening.

## Rivers and printing

* **Lower Yellow River.** [Scientific Reports (2018)](https://www.nature.com/articles/s41598-018-30497-4), discussion of sedimentation, and [Storozum et al. Fig. 1d](https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/). Falling grains, accumulated beds and repeated dike raising compress a possible long-term sequence. The section exaggerates height and particle size. Neither deposition rate nor timing of maintenance is measured here.
* **Min River.** [Zheng et al., Sustainability (2020)](https://www.mdpi.com/2071-1050/12/6/2431), Fig. 2, headworks description and conclusions ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Looking downstream, the Fish Mouth divides the flow. The inner channel curves along the mountain side toward a constricted intake at Baopingkou. At high water flow crosses Feishayan toward the outer channel. Splines and moving flecks describe directions only. Terrain, pavilion, rockwork and timings are schematic. Auxiliary works, later gates and construction phases are omitted. No split ratio, historical layout or sediment transport rate is asserted.
* **Wuhan.** [Chris Courtney, DisasterHistory.org](https://disasterhistory.org/central-china-flood-1931), journalism discussion and note 19. Presses flooded across the disaster zone. The scene imagines a shop, a composing bench and blank sheets. No connection between this room and Xie Qianmao, his book or his exact experience is claimed. [Museums Victoria HT 15172](https://collections.museumsvictoria.com.au/items/715289) identifies a 1930s type of platen press. Its mechanical principle informed the original prop. Neither the historical account nor the catalog imagery was copied. This collection record cannot establish which machine was present in Wuhan.

## Playback and verification

The player imports `createShot(id, lowPower)` from `src/specials/beneath-kaifeng/models/index.ts` with Three.js and types 0.180.0. Use `update(p, aspect, reduced)` before projecting labels and rendering. The story citations cover the chapters. Append any scene-specific sources and show the accuracy note. Dispose on release. Run `node --test pipelines/test_kaifeng_models.mjs` on Node 24.

| Shot | Normalized landmarks | Still p |
| --- | --- | --- |
| street | .25 near paving, .58 date reveal, .78 hold on porcelain | 0 |
| silt | .35 settling, .69 raised bed and dike | .79 |
| dujiangyan | .37 branches, .57 spillway, .75 intake | .61 |
| siege | .26 wall, .427 comparative finds, .57 Yongning, .84 Dichen | .26 |
| wuhan | .34 press partly inundated, .68 water approaching paper | .57 |
| return | Reverse street, ending at the initial camera | .12 |

The six stills in `public/beneath-kaifeng/stills/` use the shot IDs and .webp extension. They are direct 1600 × 900 canvas exports with quality 0.9, sRGB, no tone mapping, antialiasing and PCF soft shadows in Chromium. To reproduce, render the high quality shot once at the listed p, aspect 16/9 and reduced motion off, then export the canvas immediately. Compression and rendering can vary by browser.

A temporary Vite harness on port 5243 served the isolated bundle without the public data directory. Chromium on ao used DevTools port 9363. Multiple frames of each shot were inspected at 800 × 450 and 360 × 710, including low power mode on portrait. The local evidence directory `pipelines/raw/kaifeng-models/` contains review iterations, the render harness, final still contact sheet, build log and source copies. The integrated player's overlays, label collision handling and frame rate on real devices require separate review.
