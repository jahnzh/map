# Bread geography supplement

For the 38 cleared associations only, call `Lookup("bread38").resolve(row)`
using the exact country, region, locality and precision fields. Filter IDs
before lookup. Keep all five corrected country rows textual. Do not stack
bread94 for this batch. It assigns points to New England and the Southern
United States, both deliberately absent here. Those two broad regions and
Western Kenya remain text alongside 29 country associations.

The three cities represent settlements. Trinidad represents the island,
North Carolina and Hawaii the states. The island point falls in
Couva-Tabaquite-Talparo. The Hawaii point does not narrow the association
to one island. No point identifies a community boundary, producer or venue.
Keep food evidence and credits separate.

Display the [GeoNames](https://www.geonames.org/) CC BY 4.0 attribution and
record URL in [places.csv](places.csv). [Archive hashes](sources.csv) retain
the original dates for US and ZA snapshots, fetched again with identical
hashes on 2026-12-30. That day's public domain Natural Earth 1:10m Admin 1
states and provinces with lakes check uses the first [boundary manifest
entry](../bread_boundaries.csv). The check verifies only the containing
administrative unit of each point. Expected units are in [the replay
script](../test_bread38.py).

From the parent directory, place the four country archives and the
manifest-named JSON in one download directory and run offline.

```sh
python3 -m unittest test_bread38
python3 test_bread38.py /path/to/downloads
```
