# First Asian regional release · 2026-12-29

These UTF-8 CSVs are curated inputs. They contain one record per reviewed
atlas association. Counts describe evidence, not distinct foods or point counts.

| Atlas | Wikipedia | MAFF | Total | Excluded (Wikipedia + MAFF) | Enhancements | New associations |
|---|---:|---:|---:|---:|---:|---:|
| Bread | 112 | 15 | 127 | 23 + 1 | 15 | 112 |
| Fermentation | 61 | 56 | 117 | 33 + 5 | 34 | 83 |

## Validate and refresh

Run from the repository root with Python 3.11+ and the standard library.

```sh
python pipelines/atlas-regions/asia-cleared/validate.py
# Optional coverage replay with the separately reviewed place-matches at ad61218
python pipelines/atlas-regions/asia-cleared/validate.py --places pipelines/atlas-regions/place-matches
```

The first command requires only this directory. The second verifies the exact
gazetteer and crosswalk bytes before joining. SHA256SUMS freezes all four
input files, including the approved record set. For a refresh, read the
linked article versions and ministry pages, recheck exceptions, specific
names, place context and food-level evidence, then review target IDs with
the atlas maintainers. Preserve existing IDs. Update the citations, totals
and checksums only after reviewing the diff. The source collection spans
2026-12-28 and 2026-12-29. verifiedOn is the review date. Exact original
request times are unknown.

## Credits and distribution

Resolve each sourceUrl, placeSource and every attributes key ending in
Source through **sources.csv** by exact sourceUrl. This includes relatedSource,
familySource and giSource. Deduplicate identical links within a record.
Use title, articleUrl, revisionUrl when available, credit, license, licenseUrl
and changes from each referenced row in inspectors, downloads and refresh
documentation. Preserve the original URLs and locator with the citation.
A redirect may change the title. For example Rava_dosa credits Dosa (food),
[revision 1393430562](https://en.wikipedia.org/wiki/Special:PermanentLink/1393430562).

* **wiki** — Wikipedia contributors, each article and its history linked by
  articleUrl. The atlas project selected, edited and translated material
  into regional records. The wiki rows, including their adapted text and
  selection, are released under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Carry credit, links, notices and modifications forward. License further
  adaptations accordingly without additional restrictions. See
  [Wikimedia terms §7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en).
  The reviewed material yielded 161 article revisions. The ledger pins the
  143 used here, including supporting pages. The other 18 were used only by
  excluded records. Each pin uses the actual language host and revision ID.
* **maff** — 出典：農林水産省。各ページの情報を地図プロジェクトが選定・編集・英訳。
  Japan's Ministry of Agriculture, Forestry and Fisheries. The atlas project
  selected, edited and translated information from 74 pages under
  [PDL 1.0](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0).
  See the [ministry notice](https://www.maff.go.jp/j/use/link.html)
  and [exceptions](https://www.maff.go.jp/j/use/bessi.html).
  Preserve the page-specific attribution and changes. No endorsement is
  implied. The ministry requests link notification. None was sent.

Filter by rights and carry the corresponding ledger subset to separate the
two collections. Each record uses only one rights group. Keep adapted
material as independently credited evidence when enhancing an existing
record. Do not flatten it into differently licensed descriptions. Excludes
media, logos, marks, copied recipes and third-party quotations. No permission
for other material or external sites is implied.

## Import contract

Read bread.csv and fermentation.csv with a CSV parser. Decode aliases as
a JSON string array and attributes as a JSON object. locator identifies
the name or section to inspect. name is an attested source spelling.
For language=en, display the source label and leave the local name unknown.
Other language tags describe the documented form. They do not establish
a preferred spelling or independent native-speaker verification.

* Preserve id as the association evidence key and foodId as the input
  identity. Join enhancements.csv by id within this batch. Verify the
  canonicalFoodId, targetRecordId and country against the corresponding
  lead's registry before attaching evidence. Hold missing targets for
  reconciliation. Keep the regional scope intact, especially Tây Nguyên
  versus the existing Đà Lạt anchor for ruou-can. For IDs outside the
  enhancement table, insert a regional association subject to the combined
  registry check. Pakistani taftan shares the food key with Iranian taftan.
* The scoped key changes are cong-you-bing → green-onion-pancake,
  Lucknow sheermal → shirmal, Nagaland axone → aakhone and Korean
  saeujeot → saeu-jeot. Keep Uzbek shirmoy-non separate. Poi here means
  Goan poee. Keep Visayan pan de leche and Gujarati Bajra roti aliases
  regional. Bhakri and jolada-rotti can overlap without being equivalent.
  Keep kapi, mam-tom and terasi distinct. Avoid global alias or QID joins.
* Test exact shared food keys and scopes only after both endpoints exist.
  The two inputs share amboli (Maharashtra), baursak (Kazakhstan) and
  sake-manju (Uenohara). Bread chakuli-pitha matches the separate Odisha
  Fermentation entry chakuli-pitha-in-odisha-india. Puto is Fermentation
  only. Palappam stays with existing appam-kerala under appam. Neither
  creates a cross-link here. Keep vellayappam as a named appam form.
* parentId is a food grouping, never an implicit link to a record or
  evidence for a recipe. Resolve external parents in the combined registry
  or leave the relationship inactive. Bread references appam, dosa and
  tandyr-nan (including Toshkent obi-non). Fermentation references dosa,
  fish-sauce, kimchi, miso, natto, sake, tempeh and yogurt. Toshkent and
  Tashkent are the same place. Uzbek regional lists support names only.
  Avoid inferring fermentation for all variants of a listed family.

## Geographic evidence

Keep country, region, locality and precision as written. Source lat and
lon are empty throughout. At ad61218 join those four exact fields with
place-matches Lookup().resolve(row) after filtering. Use verified existing
placements first. Keep multiple matches on one association. Country-only,
unmatched and unsupported scopes have no geometry. Putian is 莆田地区 only.
Preserve historical and cultural names as text without imposing modern
boundaries. Korean country indexes do not delimit peninsula-wide traditions.

| Atlas | Matched locality | Matched region | Unmatched locality | Unmatched region | Country only |
|---|---:|---:|---:|---:|---:|
| Bread | 29 | 52 | 0 | 14 | 32 |
| Fermentation | 32 | 48 | 1 | 13 | 23 |

The unmatched locality is brem-madiun.
For a display match retain the separate placeId, displayLon, displayLat,
displayPrecision, type, sourceUrl, attribution, modified and retrieved.
These representative points indicate areas or settlements only.
Credit [GeoNames](https://www.geonames.org/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and Wikidata under CC0 for this lookup
and note any display changes. Recheck coverage and source-specific credits
before using a different crosswalk.
