# Reviewed place matches

Use Python 3.11+ from this directory. No checkout of an inventory, network connection, or third-party package is needed for the crosswalk or tests.

```sh
python -m unittest -v
python lookup.py < /path/to/approved-associations.csv
```

The second command is optional. It reports coverage for an already filtered UTF-8 inventory. Country-only records have no point. Eligibility, cultural scope and rights must be checked upstream. Matching a key cannot approve an association.

## Join and display

```python
from lookup import Lookup

lookup = Lookup()
places, reason = lookup.resolve(row)
```

* Join the exact four strings `country,region,locality,precision` to matches.csv, including blanks. The regional or locality wording is the local association label. Review homonyms again for a new context, particularly where the basis cites a specific article. An empty placeIds field carries a reason. Unknown keys fail closed.
* Split nonempty placeIds on | and join to places.csv by placeId. IDs carry a geonames: or wikidata: prefix. Keep that prefix. The present release has at most one ID per key. Keep existing verified placements including Shaoxing and Meghalaya ahead of this supplemental lookup. Preserve the original source URL and association precision.
* Use displayLon then displayLat as decimal WGS84 coordinates. They are unaltered source representative points for an area or settlement, never a venue or evidence of production. Keep displayPrecision, attribution, sourceUrl, modified and retrieved attached to each point. Omit geometry for uncertain matches. Never use a province capital as a substitute.
* Country uses ISO alpha-2. adminCodes lists country then available GeoNames hierarchy codes in order. Wikidata rows carry only the association country. Empty intermediate fields and zero codes come from the dump. [Feature codes](https://www.geonames.org/export/codes.html) distinguish administrative levels (ADM1 through ADM4), former units (ADM3H), regions (RGN), islands (ISL and ISLS) and settlements or neighborhoods (PPL family). Historical records do not establish present boundaries.
* name and asciiName use gazetteer fields or the English Wikidata label. localNames combines reviewed source labels and selected geographic alternatives separated by |. They are display variants, not an unscoped alias index. Some source labels are English. The Korean traditional region mapping uses [AKS geographic terminology](https://encykorea.aks.ac.kr/Article/E0063706) only at broad regional scope. The wider 莆田地区 association remains text only.

## Coverage on 2026-12-29

| Reviewed Asian inventory | Rows | Country only | Region points | Locality points | Unresolved below country | Matched keys | Distinct places |
|---|---:|---:|---:|---:|---:|---:|---:|
| Fermentation |117|23|48|32|14|70|70|
| Bread |127|32|52|29|14|64|60|

Six places are shared across 124 distinct places. The 25 unresolved keys in matches.csv cover 28 rows. Madiun is the only unresolved locality. All 55 country rows remain without coordinates. No food records are bundled.

### Why the earlier counts differ

The initial comparison on the retained rows found 71 Bread candidates including Putian city. Suppressing it left 70 Bread and 73 Fermentation. Exactly three context checks brought the first standalone lookup to 72 and 74. The same city exclusion applies throughout.

| Retained association ID | Evidence for the additional match | Display scope |
|---|---|---|
| asia-east-bread-jam-pan | The [Japanese article](https://ja.wikipedia.org/w/index.php?oldid=110725323) connects sales in 銀座 to Kimuraya. Its [history](https://www.kimuraya-sohonten.co.jp/ayumi) identifies the Ginza brick district. | [Ginza neighborhood](https://www.geonames.org/1863623/) in Tokyo code 40. The Fukuoka homonym is excluded. |
| asia-east-bread-serabi | The [Indonesian article](https://id.wikipedia.org/w/index.php?oldid=28693574) explicitly identifies Srabi Solo as the Surakarta version. | [Kota Surakarta](https://www.geonames.org/1625811/) in Central Java, code 07.3372. |
| asia-east-fermentation-tauco | The [Indonesian source](https://id.wikipedia.org/w/index.php?oldid=29719730) links Cianjur to [the district](https://id.wikipedia.org/wiki/Cianjur,_Cianjur). | [Kecamatan Cianjur](https://www.geonames.org/6578896/) in West Java, code 30. The regency and namesake settlements are excluded. |

### Second pass

All earlier place IDs and placements were preserved. Eleven of 36 unresolved keys gained ten area records. Every new point was screened against Natural Earth country and first-level polygons. Containment is a plausibility check. It does not establish cultural boundaries. See matches.csv for links and remaining exclusions.

| Inventory | New rows | Geographic evidence |
|---|---:|---|
| Bread | 4 | The [Uzbek list](https://uz.wikipedia.org/w/index.php?oldid=6386017) names the whole Fargʻona vodiysi. The [valley](https://www.wikidata.org/wiki/Q486324) spans three countries. Its point falls in Uzbekistan. UZ indexes the association only. |
| Bread | 3 | Malwa in Madhya Pradesh, North Karnataka and Tulu Nadu have separate regional items. [Tulu Nadu](https://www.keralatourism.org/bekal/tulu-nadu.php) extends into Kerala. |
| Bread | 2 | Both capitalizations of miền Nam Việt Nam map to the Nam Bộ geographic region. |
| Fermentation | 4 | Two ภาคเหนือ associations use Northern Thailand. One miền Bắc Việt Nam uses Bắc Bộ. One 中國大陸 uses the explicitly named mainland region. |
| Fermentation | 1 | JMA area 012020 and Hokkaido’s Rumoi subprefecture cover eight municipalities. JMA separates Haboro’s islands. GeoNames supplies the subprefecture point. |
| Fermentation | 1 | [Tottori City](https://www.city.tottori.lg.jp/page/6852.html) confirms the former Fukube village became 福部町. The [historical municipal reference](https://geoshape.ex.nii.ac.jp/city/resource/31303A1968.html) uses the branch office as the area label point. No food venue is implied. |

## Evidence and reuse

GeoNames subset © [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Country archives were downloaded without authentication on 2026-12-29. The [dump description](https://download.geonames.org/export/dump/readme.txt) specifies this license. Redistribution and adaptation require credit, a license link and indication of changes. This subset selects records and aliases, adds reviewed association keys and labels display scope. Include equivalent attribution in applications and exports. This credit covers the geographic data only.

sources.csv pins the source URL, retrieval date and SHA-256 of each archive. For the GeoNames offline comparison, run `python gazetteer.py /path/to/archives` against those original country ZIPs. The public URLs roll daily. A changed checksum requires fresh review. The audit compares the record fields including coordinates and checks variants against the dump or the reviewed keys. It cannot verify the underlying cultural association.

The [Wikidata structured records](https://www.wikidata.org/wiki/Wikidata:Licensing) are CC0. wikidata.csv pins the freely downloaded JSON revisions. Save each url as its qid plus .json outside Git and run `python wikidata_places.py /path/to/entities` to replay the second audit offline. The check compares entity revision, country membership (P17), Earth coordinates (P625), labels and metadata. RGN, VAL and ADM3H here are editorial scope classifications for a region, valley and former municipality. ADMD on the GeoNames row means administrative division. The cited articles support geographic interpretation only. No article text or media are included.

For independent work on another country use `AdminIndex(records(Path("XX.zip")), retrieved)` from gazetteer.py with the actual retrieval date. Call `find(country, level, name, parent=parent_scope, code=unit_code)` with known GeoNames codes as strings. This returns a candidate and reason using exact primary or ASCII names after NFC normalization, trimming and case folding. Check parent, historical scope and source evidence before adopting any candidate. Composite areas need independent review.

### Other crosswalk keys

Use blank locality and retain the qualified reporting unit, including 临沂市沂水县, 临沂市兰山区 and 兰陵县卞庄街道. The [Linyi register](https://mzj.linyi.gov.cn/info/1296/12532.htm) and [Lanling administrative history](https://www.lanling.gov.cn/zjll/llgk1/xzqh.htm) distinguish counties, districts, subdistricts and towns. Pinned Wikidata records for 卞庄街道 and 磨山镇 share parent Q1033215 and carry distinct administrative codes 371324001 and 371324104. ADM4 denotes their township-level administrative scope. A reporting city likewise uses the whole jurisdiction. Never interpret the display point as a production address.

The Korean regional matches preserve the historical names. Hoseo and Honam cover broader areas than individual modern provinces. Jeju uses the island. The Gangwon match supplies geographic context only for the historical preparation where the evidence restricts it. Name or locality reuse cannot broaden the historical or food-specific evidence.

### Western reporting areas

The western check covers 172 eligible named associations, including six enrichments and one family association. It excludes country-only entries, separate designations and glossary terms. The two releases use 83 distinct keys. Of these, 71 resolve to 70 geographic records. The two Milano keys share one municipality. All records are representative areas, including municipalities for explicitly named localities.

| Source group | Atlas | Named rows | Matched | Region rows matched | Locality rows matched | Distinct places |
|---|---|---:|---:|---:|---:|---:|
| Registers and articles | Bread |56|55|52|3|24|
| Registers and articles | Fermentation |37|36|33|3|21|
| Wikimedia evidence | Bread |47|37|24|13|31|
| Wikimedia evidence | Fermentation |32|28|15|13|25|

The twelve unresolved keys account for sixteen rows. Partial ranges, surroundings and loosely bounded production areas stay textual. In particular, the Frankfurt surroundings do not identify the city. Mungia surroundings and southern Tunisia do not identify a municipal site. No French commune counts, overlapping designations, study sites or business names supplied points.

All sixteen Polish province names resolve to distinct ADM1 records. Göppingen uses Landkreis 08117, and the [former Schwäbisch Gmünd district](https://www.wikidata.org/wiki/Q1803457) is explicitly historical. The regional [source wording](https://de.wikipedia.org/wiki/Seele_%28Geb%C3%A4ck%29) distinguishes those scopes. Salento uses the Apulian peninsula (PEN). The Campanian municipality is a homonym. Südtirol uses autonomous province BZ. San Cristovo de Cea and Valpaços use the municipal scopes described in [section 4.3](https://eur-lex.europa.eu/LexUriServ/LexUriServ.do?uri=OJ%3AC%3A2004%3A098%3A0029%3A0033%3AES%3APDF#page=2) and [section 4](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52016XC1018%2803%29). These scope checks confer no designation status.

When exporting a join, retain the association key, its basis or unresolved reason, and all returned place fields. The original association has its own evidence and credits. Keep them separate from the geographic attribution and link. Wikidata asciiName uses a decomposed ASCII rendering of its English label. The original name and local variants remain available.

### Settlement observations and production studies

The 56-row follow-on has 13 settlement references. Ten have distinct representative settlement points. The other three lack an unambiguous point. The 43 rows designated text-only remain without geometry, including the Barra do Bugres community affiliation. None of the original placements change.

Join `settlement_evidence.csv` on the same four strings as matches.csv. Require the publication DOI to equal the input placeSource. Carry scope, locator, corroboration and referenceUrl with the decision. Join publication to `settlement_publications.csv` for the article title, authors, journal, copyright, license and changes. These independently checked article credits accompany the place attribution in places.csv. Neither a community interview nor a documented preparation identifies a household, a general local recipe or a production boundary.

| Study scope | Settlement references | Text-only decisions |
|---|---|---|
| [Ojeda-Linares et al.](https://doi.org/10.1186/s13002-019-0351-y), producer interviews | Laguna de Guadalupe, Mexquitic de Carmona, Pinos, Los Reyes Metzontla, Coxcatlán and Cuicatlán | Quiotepec could mean Santiago or Estación Quiotepec in the same municipality. Use the site list and Table 1 over conflicting Figure 4 labels. |
| [Oranusi and Dahunsi](https://doi.org/10.1186/s40064-015-1026-3), village production | Imashayi and Iboro in Yewa North, also called Egbado North | Joga lacks an independent match. The study lists Joga-Orile separately. No interpolation or study coordinates used. |
| [Jimenez et al.](https://doi.org/10.3389/fmicb.2022.941866), reported preparation | Maimara (display Maimará) and Tumbaya in Jujuy | IBGE lists several occurrences of Jaguapiru in Dourados. No single location selected. |

Settlement coordinates come from GeoNames populated-place records. PPLA2 identifies a settlement serving as an administrative seat. INEGI locality records, Argentina’s Georef service, the Nigerian administrative name reference and IBGE were used for cross-checks only. [INEGI terms](https://www.inegi.org.mx/inegi/terminos.html) apply to its locality catalog. Publication XML files, maps, census microdata and boundary geometries are not bundled.

For offline replay, save the six unmodified [geoBoundaries gbOpen](https://www.geoboundaries.org/) simplified GeoJSON snapshots under the filenames in `settlement_boundaries.csv`. The manifest records the source, license, edition, download URL and hash for each layer. The check requires one enclosing first-level and one enclosing second-level unit with the expected names. The vintages differ. This is a containment check against the listed snapshots only. It does not reconstruct historical boundaries.

```sh
python settlement_check.py /path/to/boundary-files
python settlement_check.py --inventory /path/to/clean-nondairy-export
```

The second check reads fermentation.csv, dispositions.csv and sources.csv from an optional clean export and reports every settlement decision. It rejects accidental placements on text-only rows. The portable lookup and unit tests require neither input directory.

## Bread additions reviewed 2026-12-29

Use `Lookup("bread94")` or `python lookup.py bread94 < approved.csv` for this opt-in addition. The original four base CSVs stay unchanged. The [supplement](bread94/) follows the same schemas and rejects conflicting definitions. Add `bread94` after the directory argument to gazetteer.py and wikidata_places.py to verify both sets of sources.

Join the approved inventory IDs in [bread_decisions.csv](bread_decisions.csv) after checking all four key fields. Each row records the geographic decision, including every omission. Keep the inventory’s Wikipedia revision credits, CC BY-SA 4.0 notices, changes, supplements and locators with its association text. The geographic lookup supplements those credits. The 41 new points use 29 GeoNames CC BY 4.0 records and 12 Wikidata CC0 entities. Carry the credits and URLs in places.csv with every display join.

| Batch | Rows | Country only | Unresolved regions | Region joins | Locality joins | Distinct points |
|---|---:|---:|---:|---:|---:|---:|
| Corrected |43|14|5|19|5|20|
| South |51|22|8|15|6|21|

Preserve language and evidence scope. Luruaco documents a festival. West Yorkshire concerns dialect usage. Chelsea is a district. The metropolitan examples are regional representatives, including one in New Jersey for the New York City area. The containing unit is a polygon check on a point and does not restrict the association to that unit. Use the former region for Nord-Pas-de-Calais. No inference of a venue, origin, certification, producer or current administrative extent follows.

Optional offline replay from this directory uses the two approved exports or their frozen source files, selecting only listed IDs. Save the two [boundary downloads](bread_boundaries.csv) under their listed filenames. Natural Earth Admin 1 (public domain) supplies the independent containment check except at coastal Dellys, where the generalized shoreline misses the settlement. The detailed geoBoundaries gbOpen Algeria layer (© OpenStreetMap contributors via Wambacher, ODbL 1.0) confirms Boumerdès. These validation layers supply no display geometry. Checks performed 2026-12-29.

```sh
python bread_check.py --inventory /path/to/corrected/bread.csv /path/to/south/bread.csv --boundaries /path/to/boundaries
```

## Northern Bread supplement reviewed 2026-12-29

Use `Lookup("northern")` independently or `Lookup("bread94", "northern")` together. The [44 decisions](northern/decisions.csv) are the eligible ID list. Filter by ID first and verify the four fields. Preserve the separate Finnish inventory and Wikimedia credits and adaptation notices supplied with the approved text. Carry place attribution and URLs with every display. The [new geographic records](northern/places.csv) comprise 20 GeoNames CC BY 4.0 and three Wikidata CC0 points. The base lookup supplies Munich municipality, Southern Germany, Swabia and Upper Swabia.

There are 21 regional and ten locality joins to 27 distinct points. Munich uses the existing municipal area representative. The other locality joins use settlements. Four country-only and nine regional rows remain textual, including both evidence additions. Retain world-lefse and next-basler-brot without moving either. Basel locality applies separately to two other breads. Keep Wachau and Montefeltro regional, even where a town appears in a name or biography.

* The [regional council](https://paijat-hame.fi/paijat-hameen-maakunta/jasenkunnat/) groups Hartola, Sysmä and Heinola in Päijät-Häme. This supports the grouped Finnish examples and disambiguates the Kymenlaakso namesake. Keep Sysmä and North Ostrobothnia in the text where relevant. Northern Savo represents one context for a practice reported in some Orthodox communities across two regions.
* The offline check uses the Natural Earth layer in [bread_boundaries.csv](bread_boundaries.csv). Its units are snapshot labels. A second check used geoBoundaries gbOpen [Finland](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/FIN/ADM1/geoBoundaries-FIN-ADM1_simplified.geojson) (© OpenStreetMap contributors via Wambacher, ODbL 1.0) and [Norway](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/NOR/ADM1/geoBoundaries-NOR-ADM1_simplified.geojson) (Kartverket, CC BY 4.0). Inntrøndelag falls in Trøndelag on the 2022 layer and Nord-Trøndelag on Natural Earth. [Northern Norway’s regional point](https://www.wikidata.org/wiki/Special:EntityData/Q214041.json?revision=2550116446) failed both land checks and is omitted.

```sh
python bread_check.py --batch northern --inventory /path/to/north/bread.csv --boundaries /path/to/boundaries
python gazetteer.py /path/to/archives bread94 northern
python wikidata_places.py /path/to/entities bread94 northern
```
