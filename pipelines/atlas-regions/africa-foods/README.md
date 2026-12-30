# African culinary evidence

[Food and place observations](africa.csv) cite the [nine studies and their authors](africa-sources.csv) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep the notices, author credits, links, locators and change statements with each observation. The descriptions and grouping are editorial. No illustrations are included.

Adjuevan and Siljo add two foods. Three more associations link names reported in Côte d’Ivoire, Mali and Senegal to the existing Soumbala entry. The 18 supporting observations refer to their parent by record ID. They do not add food identities or locations to the map. Market labels and language contexts apply only to the cited observation. The Ghanaian comparison under Irú is an index entry, without a claim that all seed seasonings are interchangeable. No coordinates are assigned.

From the repository root run `python3 pipelines/build_fermentation_atlas.py` and `PYTHONPATH=pipelines:. python3 -m unittest pipelines.test_africa_release`. The offline build joins citation keys to the ledger and exports the linked evidence in `public/data/fermentation-atlas-africa.json`. For updates, check each cited section and licence again, preserve record IDs and review changes to the expected counts in `release.py`.
