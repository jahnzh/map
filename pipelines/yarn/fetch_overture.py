#!/usr/bin/env python3
"""
Pull yarn-shop candidates from Overture Maps Places with DuckDB, straight from the public S3 bucket.

    uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py           # both passes, if missing
    uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py --refresh # pull again
    uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py --check   # compare three small
                                                                                 # boxes with the pull

Source: Overture Maps Places, release 2026-11-18.0 (pinned in OVERTURE_RELEASE; a new release appears
about monthly), s3://overturemaps-us-west-2/release/<release>/theme=places/type=place/*, 16 GeoParquet
files, 12.05 GB. Nothing is downloaded whole: DuckDB reads the columns it needs with range requests.
Each pass scans every file once and takes about four and a half minutes; --check reads only the row
groups of three city boxes and takes under a minute.

Licence, read from `sources[].license` of the rows themselves: CDLA-Permissive-2.0 for the Overture,
meta, Microsoft, BrightQuery and Uberall rows, Apache-2.0 for Foursquare rows, CC0-1.0 for AllThePlaces.

Pass 1 keeps a place when its category names yarn (primary or alternate), or when it is a craft,
fabric, sewing or hobby shop whose name holds a yarn word. Pass 2 adds the name words pass 1 missed.
The word lists are in words.py. Output: pipelines/raw/yarn-shops/overture_yarn.ndjson (17,078 rows on
2026-12-02) and overture_yarn2.ndjson (1,691 rows on 2026-12-03), one JSON object per line. A third,
small step fetches the places that overrides.csv adds by Overture id (overture_overrides.ndjson); it
reads two island boxes only.

Pass 2 was pulled again for this build: the first pull searched for "wol" with a doubled backslash, so
no Dutch "wol" shop matched, and it did not know Spanish, Portuguese, Turkish, Icelandic or Faroese
words. All 1,126 rows of the first pull are among the 1,691.
"""

from __future__ import annotations

import csv
import json
import sys
import time
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
import words  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent.parent
RAW = ROOT / "pipelines" / "raw" / "yarn-shops"

OVERTURE_RELEASE = "2026-11-18.0"
S3_URL = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=places/type=place/*"

COLUMNS = """
    id, names.primary AS name, taxonomy.primary AS cat, basic_category AS basic,
    array_to_string(taxonomy.alternates, ',') AS alts,
    websites[1] AS website, socials[1] AS social, confidence,
    addresses[1].country AS country, addresses[1].locality AS locality, addresses[1].region AS region,
    operating_status AS status, brand.names.primary AS brand,
    array_to_string(list_distinct(list_transform(sources, lambda s: s.dataset)), ',') AS datasets,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
"""


def sql_text(pattern: str) -> str:
    return pattern.replace("'", "''")


NAME = "lower(coalesce(names.primary, ''))"
PRIMARY = "lower(coalesce(taxonomy.primary, ''))"
ALTERNATES = "lower(coalesce(array_to_string(taxonomy.alternates, ','), ''))"

PASSES = {
    "overture_yarn.ndjson": f"""
        regexp_matches({PRIMARY}, '{sql_text(words.PULL_CATEGORY_1)}')
        OR regexp_matches({ALTERNATES}, '{sql_text(words.PULL_CATEGORY_1)}')
        OR (regexp_matches({PRIMARY}, '{sql_text(words.PULL_CRAFT_CATEGORY_1)}')
            AND regexp_matches({NAME}, '{sql_text(words.PULL_NAME_1)}'))
    """,
    "overture_yarn2.ndjson": f"""
        regexp_matches({PRIMARY}, '{sql_text(words.PULL_CRAFT_CATEGORY_2)}')
        AND regexp_matches({NAME}, '{sql_text(words.PULL_NAME_2)}')
        AND NOT regexp_matches({NAME}, '{sql_text(words.PULL_NAME_1)}')
    """,
}

# Pass 3 fetches the single places that overrides.csv names by their Overture id. They are looked for
# inside these boxes (west, south, east, north) only, so the files' row-group statistics do the work.
OVERRIDE_BOXES = {
    "Shetland": (-2.2, 59.8, -0.6, 60.9),
    "Faroe Islands": (-7.8, 61.3, -6.1, 62.5),
}
OVERRIDES_CSV = Path(__file__).resolve().parent / "overrides.csv"
OVERRIDES_OUT = "overture_overrides.ndjson"

# Three boxes (west, south, east, north) for --check: Copenhagen, Oslo, Portland (Oregon).
CHECK_BOXES = {
    "Copenhagen": (12.45, 55.62, 12.65, 55.74),
    "Oslo": (10.65, 59.88, 10.85, 59.96),
    "Portland": (-122.75, 45.47, -122.58, 45.58),
}


def connect() -> duckdb.DuckDBPyConnection:
    con = duckdb.connect()
    # This machine has 4 cores and other work beside this: three threads, 3 GB.
    con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'; SET memory_limit='3GB'; SET threads=3;")
    return con


def pull(refresh: bool) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    con = connect()
    for name, where in PASSES.items():
        out = RAW / name
        if out.exists() and not refresh:
            print(f"  {out.relative_to(ROOT)} exists ({sum(1 for _ in out.open('rb')):,} rows); --refresh pulls again")
            continue
        t0 = time.time()
        print(f"  scanning Overture {OVERTURE_RELEASE} for {name} …", flush=True)
        tmp = out.with_suffix(".tmp")
        con.execute(f"COPY (SELECT {COLUMNS} FROM read_parquet('{S3_URL}') WHERE {where}) TO '{tmp.as_posix()}' (FORMAT JSON)")
        tmp.replace(out)
        print(f"  ✓ {out.relative_to(ROOT)}: {sum(1 for _ in out.open('rb')):,} rows in {time.time() - t0:.0f} s")
    pull_overrides(con)


def pull_overrides(con: duckdb.DuckDBPyConnection) -> None:
    """The places overrides.csv names with `overture:<id>`, as one small file."""
    ids = []
    if OVERRIDES_CSV.exists():
        with OVERRIDES_CSV.open(encoding="utf-8", newline="") as fh:
            ids = [
                row["record"].split(":", 1)[1]
                for row in csv.DictReader(fh)
                if row["record"].startswith("overture:") and row["kind"] != "x"  # x: a record to leave out
            ]
    out = RAW / OVERRIDES_OUT
    have = set()
    if out.exists():
        have = {json.loads(line)["id"] for line in out.open(encoding="utf-8")}
    if set(ids) <= have:
        return
    boxes = " OR ".join(
        f"(bbox.xmin BETWEEN {w} AND {e} AND bbox.ymin BETWEEN {s} AND {n})" for w, s, e, n in OVERRIDE_BOXES.values()
    )
    id_list = ", ".join("'" + i.replace("'", "") + "'" for i in ids)
    con.execute(
        f"COPY (SELECT {COLUMNS} FROM read_parquet('{S3_URL}') WHERE ({boxes}) AND id IN ({id_list})) "
        f"TO '{out.as_posix()}' (FORMAT JSON)"
    )
    print(f"  ✓ {out.relative_to(ROOT)}: {sum(1 for _ in out.open('rb'))} of {len(ids)} places named in overrides.csv")


def check() -> None:
    """Fetch the rows of three city boxes again and compare them with the pull, field by field."""
    con = connect()
    for name, where in PASSES.items():
        pulled = {}
        with (RAW / name).open(encoding="utf-8") as fh:
            for line in fh:
                row = json.loads(line)
                pulled[row["id"]] = row
        for city, (west, south, east, north) in CHECK_BOXES.items():
            cur = con.execute(
                f"SELECT {COLUMNS} FROM read_parquet('{S3_URL}') "
                f"WHERE bbox.xmin BETWEEN {west} AND {east} AND bbox.ymin BETWEEN {south} AND {north} AND ({where})"
            )
            columns = [d[0] for d in cur.description]
            fresh = [dict(zip(columns, values)) for values in cur.fetchall()]
            local = {i for i, r in pulled.items() if west <= r["lon"] <= east and south <= r["lat"] <= north}
            same = 0
            for row in fresh:
                old = pulled.get(row["id"])
                if old and all(
                    abs(old[k] - row[k]) < 1e-6 if isinstance(row[k], float) else old[k] == row[k] for k in columns
                ):
                    same += 1
            fresh_ids = {r["id"] for r in fresh}
            print(
                f"  {name} · {city}: {len(fresh)} rows at the source, {len(local)} in the pull, "
                f"{same} identical, {len(fresh_ids - local)} only at the source, {len(local - fresh_ids)} only in the pull"
            )


if __name__ == "__main__":
    if "--check" in sys.argv:
        check()
    else:
        pull(refresh="--refresh" in sys.argv)
