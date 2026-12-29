# Non-dairy Fermentation Atlas evidence

The coordinate-free inputs produce 28 new associations and 28 individually searchable supporting records. All 56 rows describe a particular association, including use, preference, preparation or community affiliation. The original comparison inventory contains 1,221 records and 1,078 food IDs. Its broader associations remain intact.

| Area | Evidence | New tradition rows | Named form | Additional association | Enrichment |
|---|---:|---:|---:|---:|---:|
| Africa | 31 | 6 | 1 | 5 | 19 |
| South America | 18 | 11 | 0 | 5 | 2 |
| North America | 7 | 0 | 0 | 0 | 7 |
| Total | 56 | 17 | 1 | 10 | 28 |

The 38 distinct food IDs include 22 existing IDs, 15 new traditions and one named form. Kokoro accounts for three of the 17 new tradition rows. The named form is iru-pete under iru. Across the combined inventory these 16 additions bring the distinct ID count from 1,273 to 1,289, including products and six cider designations.

## Integration

* Join fermentation.csv to dispositions.csv by id, never by order. The stable evidenceId identifies the disposition. Use the exact country, region, locality and precision fields to verify the join. Keep id and evidenceId stable through display edits. Keep attributes.scope, attributes.locator, uncertainty and description together.
* For enrich, referenceId identifies the existing record to retain. The 27 country refinements cover 17 records. The other enrichment is the northern Nigerian use of Daddawa under the wider West Africa Irú record, which has no single country code. Keep the wider region and the Nigerian evidence distinct.
* For new association, referenceId identifies a prior example of the same food in another country. Reuse the food ID only. Never transfer ingredients, names, method or coordinates from that example. The ten rows cover garri (3), chicha (4), pito, lanhouin and tocosh. Both garri colours are English descriptions under attributes.colour. Lanhouin retains the existing category for continuity. Its source documents fish without specifying culinary function.
* For named form, referenceId identifies the parent record. For new tradition it is empty. Keep Nigerian masa distinct from Colombian masa agria, kokoro from koko, Otika from Oti-oka, and chicha from chicha de jora.
* Terms in terms.csv apply only to the referenced evidence row. The two article-level tocosh alternatives have no row ID and no specific country. Do not promote terms to global aliases or local names on other records. Ibe is Idoma and omu ibe is Igala. The label es records Spanish usage only. Undetermined names retain und.
* All 43 text-only rows stay unpinned. Of 13 reviewed settlements, Quiotepec, Joga and Jaguapiru also remain without points. Six Mexican interview locations, two Ogun production study villages and two Jujuy production study towns use [GeoNames settlement references](../place-matches) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Use no household, production-site or country fallback. Four country, 38 region and 14 locality labels describe textual scope. Barra do Bugres is a community affiliation even though the source names a locality. Preserve source spelling Maimara for lookup and display [Maimará](https://www.turismo.jujuy.gob.ar/maimara/) per the Jujuy Ministry of Culture and Tourism. This spelling reference supplies no food or coordinate claim.
* The seven Mexican communities follow the study sites and Table 1. Figure 4 differs. Fruit patterns apply to regions. The three Ogun villages have explicit production evidence. Jujuy and Jaguapiru refer to production described in studies, without implying a general local recipe.

The dedicated release.py importer requires the full location key and publication DOI. The exported fermentation-atlas-nondairy.json carries the row-specific article credits and changes, plus the settlement decision and GeoNames credit where applicable. Keep the join independent of country-level map anchors. The settlement points do not identify origins or venues.

## Offline verification

Run from the repository root with Python 3.10 or newer.

```sh
python3 pipelines/build_fermentation_atlas.py
python3 pipelines/atlas-regions/nondairy/validate.py
python3 pipelines/atlas-regions/place-matches/settlement_check.py --inventory pipelines/atlas-regions/nondairy
python3 -m unittest pipelines.test_nondairy_release
python3 -m unittest discover -s pipelines/atlas-regions/nondairy -p test_inputs.py
```

Validation checks the four CSV digests in SHA256SUMS, source joins, identifiers, counts, claim scope and relationships against public/data/fermentation-atlas.geojson. Use --snapshot with the original release GeoJSON if the atlas later changes. Use --compare followed by regional food and mapping CSV paths to check normalized IDs, names and aliases. Action manifests are checked for row ID collisions. Spelling normalization cannot establish equivalence across languages. Review translations and repeated food identities by hand.

For a new edition, revisit each cited passage and licence, review place scope and terms, update the curated CSVs and test expectations, and renew the digests after review. Offline verification does not renew the source dates.

## Credits

The six articles were checked on 29 December 2026 under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Join rights to sources.csv id. Carry the full credit, title, publication, copyright notice, DOI link, locator, licence link and changes with each claim. The adaptation uses original summaries, editorial categories, spelling notes and scoped names. No rights in third-party data, photographs, maps or coordinates are inferred.

* [Ojeda-Linares, Vallejo, Lappe-Oliveras and Casas (2020)](https://doi.org/10.1186/s13002-019-0351-y) · © The Author(s) 2019. Seven interview communities.
* [Oranusi and Dahunsi (2015)](https://doi.org/10.1186/s40064-015-1026-3) · © Oranusi and Dahunsi 2015. Three villages.
* [Olanbiwoninu et al. (2026)](https://doi.org/10.3390/foods15173087) · © 2026 by the authors. Twenty-five Nigerian associations from a single review. Regional preferences do not establish exclusive distribution.
* [Khongthaw et al. (2026)](https://doi.org/10.1111/1541-4337.70457) · © 2026 The Author(s), Comprehensive Reviews in Food Science and Food Safety published by Wiley Periodicals LLC on behalf of Institute of Food Technologists. Three national fish associations.
* [Jimenez et al. (2022)](https://doi.org/10.3389/fmicb.2022.941866) · © 2022 Jimenez, O’Donovan, Fernandez de Ullivarri and Cotter. Nine South American associations.
* [Lima, Hosken, Venturim, Lopes and Martin (2022)](https://doi.org/10.1186/s42779-022-00153-4). Nine Brazilian associations.
