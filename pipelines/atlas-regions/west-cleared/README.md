# Western regional evidence

These curated UTF-8 inputs describe food associations. The 78 Bread rows and 40 Fermentation rows share 18 bread identities. The separate six French products describe cider designations. The records contain no coordinates. Precision describes the named association, including municipalities, approximate subregions and sampling contexts. A town in a name alone supplies no point.

## Offline use

Run from the repository root with Python 3.11 or newer.

```sh
cd pipelines/atlas-regions/west-cleared
python3 verify.py
python3 test_release.py
python3 verify.py --export bread
```

The CSVs are the editorial source of truth. Export writes deterministic JSON Lines to stdout with a record and its credit entries. Choose one of `bread`, `fermentation`, `cider` or `areas` per invocation. The first two correspond to the top-level atlas files. The latter two read `west-cider/fermentation.csv` and `areas.csv` respectively. Keep the licence groups separate. The manifest pins the exact curated inputs. For additional verification, `python3 verify.py --evidence DIR` hashes local source copies named by ledger key without extensions and rechecks the Polish and Italian names, Polish provinces, French product links and area aggregates. The two EU legal citations are manual reading checks without archived file hashes.

## Credit and reuse

**Distribute [sources.csv](sources.csv) with the inputs.** Resolve each row's rights key and any relatedSource URL there. Retain the authors, title, source link, dates, licence and link, changes, publisher notices and locator in exports and inspector credits. For area lookups resolve both rights columns. The ledger describes upstream rights only. It makes no blanket grant for the combined atlas, linked sites, trademarks, images, specifications or third-party material. No endorsement is implied.

* The article summaries draw on author-owned findings under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Pasqualone and colleagues document survey associations, including reported household practices. Yilmaz and colleagues describe traditional breads in their introduction. Two individual Turkish name and province checks corroborate those findings. Laranjo and colleagues provide the Iberian bread discussion and Table 5. The official gazette corroborates the geographical scope at Cea and Valpaços. Alebidi and colleagues describe fermented sap and seed preparation. Boussekine and colleagues distinguish the Algerian sampling survey from a single household process. Only article material is adapted. External databases mentioned in the literature are excluded.
* Ministerstwo Rolnictwa i Rozwoju Wsi, [dataset 450](https://api.dane.gov.pl/1.4/datasets/450), [22 December 2026 edition](https://api.dane.gov.pl/1.4/resources/3274933). The dataset declares CC BY 4.0. Read sheet 1 columns A–C. Use the province and trimmed full name. Select explicit bread names with grain, leaven, ingredient or baking cues in the bakery class. Only an explicit sourdough label supports a second bread association. Restrict vegetables to named fermented cabbage and cucumbers in the produce class. These summaries translate label evidence only.
* Regione Umbria, [regional data and methods](https://dati.regione.umbria.it/dataset/prodotti-agroalimentari-tradizionali), [national catalogue licence](https://www.dati.gov.it/node/view-dataset/dataset?id=821746ed-42a7-4aae-8f35-f4986d67d1c5), CC BY 4.0. Count semicolon-delimited CSV records from one after the header. Read the method and territory separately. Carryover leaven supports fermentation without identifying its culture.
* Institut national de l’origine et de la qualité, data.gouv.fr. SIQO of 31 December 2025 uses [Licence Ouverte 2.0](https://github.com/etalab/licence-ouverte/blob/master/LO.md). Group published ciders by appellation, keeping denomination and product IDs paired. The three area sources updated 9 October 2025 use [Licence Ouverte](https://www.etalab.gouv.fr/wp-content/uploads/2014/05/Licence_Ouverte.pdf). Join the March 10 bridge by product ID, then join area ID to AO for AOP or IG for IGP. Retain department labels only. Editions and commune statuses differ. Cambremer is nested within Pays d’Auge. The lookup describes historical associations only.

## Integration and refresh

Use Ftira as supplementary evidence on both leads and Fougasse as supplementary Bread evidence. In Bread, expose Piadina, Mollete and Pa de pagès as parents of the narrower products. In Fermentation, load the nested directory as a separate regional release with cider-designation scope. Keep the area lookup separate. Resolve downstream display, approvals, anchors and notices at integration.

For refresh, use only copies acquired under current access rules and recheck dataset-level terms, attribution and third-party exclusions first. This pipeline makes no network calls. The XML and French exports were checked from licensed local copies. Their retrieval dates in the ledger describe the cached editions. Automated redownload is not assumed. Revisit locators and spelling checks, compare names and aliases with both leads, preserve food IDs across corrections and review changed evidence before updating the ledger, tests and SHA256SUMS. Never commit raw inputs.

## Portable imports

Use `python3 west_release.py` for counts and `python3 test_import.py` to check routing, aliases, identities and credits. Each invocation of `python3 west_release.py --export core`, `--export wiki` or `--export cider` writes one JSON object keyed by evidence ID. The exports are independent. Each entry carries the atlas, relation, optional target ID and a complete `west` evidence object. Its citations group source, place and supplementary roles by URL. Preserve the entire object in downloads, search results and feature properties. Keep the source notices and edition dates visible with the credits. Individual factual checks have no separate licence URL.

The [Wikimedia collection](wiki/LICENSE.md) is licensed separately under CC BY-SA 4.0. The 40 credited revisions cover 84 evidence entries, including one Berlin glossary term without a food ID. Its records, attribution ledger, licence and checksum manifest are self-contained under `wiki/`. Carry linked contributor credit and revision links with every adaptation. Keep this download separate from the CC BY inputs and the INAO releases. For updates use authorized article access, verify the revision against the page and recheck contributor notices and scope. Repin both file hashes and the corresponding manifest digest in the importer after review.

The optional adapter uses the same citation and display fields as the Asian release. Load it with `importlib.import_module("pipelines.atlas-regions.west-cleared.west_release")` from the repository root. Add `BREAD_PARENTS` to the Bread identity rules before constructing features. The rules pin the four existing parent rows. The regional Piadina Romagnola product also groups Crescione by culinary relationship only. Then call `apply(atlas, items, countries, collection, lookup)` after other approved records and before final validation. Pass the Bread place dictionary or the Fermentation anchor dictionary as appropriate. Call once per approved collection. The cider layer is optional and separate from food totals. Pass a reviewed place lookup to enable representative coordinates. Leaving it out yields null geometry for new associations.

Enrichments attach evidence without renaming or moving a lead entry. Include the attached name and aliases in search within the cited geography. The glossary stays outside the feature list. The German cider association adds a country under the existing family. The Fermentation pretzel links to the Bread family through `west.parentAtlas` and `west.parentId`. Use `python3 west_release.py --export areas` for the independent coverage lookup keyed by product ID. Render their two source credits together whenever showing department labels.
