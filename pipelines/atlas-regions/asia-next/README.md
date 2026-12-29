# Asian regional additions and amendments

Run `python pipelines/atlas-regions/asia-next/validate.py` from the repository root with Python 3.11+. It checks the CSV manifests, identities, citations, geography and update targets against the adjacent asia-cleared inputs offline.

| Atlas | Add | Restore | Replacement | Net associations | Evidence attachments | Existing row updates |
|---|---:|---:|---:|---:|---:|---:|
| Bread | 9 | 3 | 0 | 12 | 0 | 10 |
| Fermentation | 11 | 9 | 1 | 21 | 2 | 13 |

Use actions.csv as the ID manifest. Apply updates.csv by exact evidence ID on the 244-row import, retaining each record’s canonical registry target. It contains full replacement evidence rows for 14 names and nine municipal supplements. Two more names are included in the restored dosa rows. Preserve earlier aliases and canonical IDs, including peer targets. The distinct uruka-oita evidence ID covers only the Oita river basins. Keep external parent references even when the parent lives outside this packet.

Import bread.csv and fermentation.csv with the same 22 columns. The two keys in attachments.csv add evidence only. Limit chhaang-cn to the low-alcohol Tibetan barley drink and misti-dahi-bd to the Bangladeshi sweet curd. Keep existing verified positions. Reapplying the same evidence ID must be idempotent.

## Place scope

All input coordinates are empty. The only authorized new points are the 30 associations listed in placements.csv. Require the exact reviewed geographic key and place ID in place-matches, preserving the representative-area type, attribution and source. These 10 Bread and 20 Fermentation matches use 25 distinct IDs and add 7 and 14 distinct positions respectively. Updates and attachments keep their existing geometry. Never use this table for the separate asia-four packet. The twelve areaOnly flags identify corrected administrative labels. Other Chinese reporting units include towns and municipalities. These labels give no precise production site. Use only a separately reviewed exact country, region, locality and precision match for display. Keep the two India country records, the Oita basins and the composite Seoul–Gyeonggi evidence searchable as text. Remove any earlier single-city interpretation of that composite.

## Citation handling

Resolve sourceUrl, placeSource and every attributes key ending in Source against **this packet's** sources.csv. Carry each credit, title, article and revision links, license and changes through display and downloads. Keep the citation set with its evidence version. SHA256SUMS covers all input CSVs.

* 52 Wikipedia revisions use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep adaptations separately identifiable and under the same terms. See [Wikimedia terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en).
* One [MAFF](https://www.maff.go.jp/j/keikaku/syokubunka/k_ryouri/) record follows [PDL 1.0](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0) with ministry credit and editorial notice.
* Six official Chinese administrative notices supply individual annex facts under [article 5(1)](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html). This treatment covers only the official documents.
* [Gwangju Kimchi Town](https://www.gwangju.go.kr/kimchitown/contentsView.do?pageId=kimchitown144) supplies use or season evidence under [KOGL Type 1](https://www.kogl.or.kr/info/license.do). Publication year is unknown. Separate sources support fermentation.
* Two Frontiers papers under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) support food-level fermentation. Keep geographic citations distinct.

No third-party media, marks or copied tables are included.
