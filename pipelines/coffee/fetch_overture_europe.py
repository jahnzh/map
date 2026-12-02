#!/usr/bin/env python3
"""
Fetch European coffee roasteries, specialty cafes, and website-bearing coffee shops
from Overture Maps Places (CDLA-Permissive-2.0) via DuckDB directly from S3.

Saves locally to pipelines/raw/coffee-cache/overture_europe.ndjson so the main
pure-Python curation pipeline can merge OSM + Overture with zero runtime dependencies.

Usage:
  uv run --with duckdb python3 pipelines/coffee/fetch_overture_europe.py
"""

from __future__ import annotations

import json
import time
from pathlib import Path
import duckdb

ROOT = Path(__file__).resolve().parent.parent.parent
OUT_FILE = ROOT / "pipelines" / "raw" / "coffee-cache" / "overture_europe.ndjson"
OUT_FILE.parent.mkdir(parents=True, exist_ok=True)

OVERTURE_RELEASE = "2026-11-18.0"
S3_URL = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=places/type=place/*"

EU_COUNTRIES_SQL = ", ".join(
    f"'{c}'"
    for c in [
        "NO", "SE", "DK", "FI", "IS", "DE", "AT", "CH", "LI", "NL", "BE", "LU",
        "GB", "IE", "FR", "ES", "PT", "AD", "IT", "SM", "MT", "GR", "CY",
        "PL", "CZ", "SK", "HU", "RO", "BG", "SI", "HR", "BA", "RS", "ME", "MK",
        "AL", "XK", "EE", "LV", "LT", "UA", "MD", "TR",
    ]
)

NAME_HINT_REGEX = (
    "specialty|speciality|roast|rösterei|roesterei|brenneri|rosteri|risteri|"
    "branderij|brûlerie|brulerie|torréfact|torrefact|torrefazion|tostad|"
    "palarnia|pražírna|prazirna|pražiareň|paahtimo|pörkölő|prăjitor|prajitor|"
    "pržionica|pražarna|röstikoda|skrudykla|grauzdētava|ростер|обсмаж|"
    "espresso bar|brew bar|coffee lab|third wave|kaffebar|coffee bar|"
    "café de especialidad|café de spécialité|cafea de specialitate|výběrová káva"
)


def main():
    t0 = time.time()
    print(f"Querying Overture Maps Places ({OVERTURE_RELEASE}) for all 43 European countries…", flush=True)
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")

    query = f"""
    COPY (
      SELECT
        id,
        names.primary AS name,
        taxonomy.primary AS cat,
        taxonomy.alternates AS alts,
        websites[1] AS website,
        socials[1] AS social,
        addresses[1].freeform AS addr,
        addresses[1].locality AS city,
        addresses[1].postcode AS postcode,
        addresses[1].country AS country,
        round(confidence, 3) AS confidence,
        round(ST_X(geometry), 6) AS lon,
        round(ST_Y(geometry), 6) AS lat
      FROM read_parquet('{S3_URL}', filename=true, hive_partitioning=1)
      WHERE bbox.xmin BETWEEN -25.0 AND 45.0
        AND bbox.ymin BETWEEN 34.0 AND 71.5
        AND (operating_status IS NULL OR operating_status = 'open')
        AND confidence >= 0.45
        AND addresses[1].country IN ({EU_COUNTRIES_SQL})
        AND names.primary IS NOT NULL
        AND (
          taxonomy.primary = 'coffee_roastery'
          OR list_contains(taxonomy.alternates, 'coffee_roastery')
          OR (
            (
              basic_category IN ('coffee_shop', 'cafe')
              OR taxonomy.primary IN ('coffee_shop', 'cafe', 'espresso_bar', 'coffee_and_tea')
            )
            AND (
              websites[1] IS NOT NULL
              OR regexp_matches(lower(names.primary), '{NAME_HINT_REGEX}')
            )
          )
        )
    ) TO '{OUT_FILE.as_posix()}' (FORMAT JSON);
    """

    con.execute(query)
    dt = time.time() - t0
    lines = sum(1 for _ in OUT_FILE.open("rb"))
    mb = OUT_FILE.stat().st_size / (1024 * 1024)
    print(f"✓ Saved {lines:,} European Overture coffee POIs to {OUT_FILE.relative_to(ROOT)} ({mb:.1f} MB) in {dt:.1f}s", flush=True)

    # Quick breakdown by country & coffee_roastery
    by_co: dict[str, int] = {}
    roasteries = 0
    with_web = 0
    with OUT_FILE.open("r", encoding="utf-8") as fh:
        for line in fh:
            row = json.loads(line)
            co = row.get("country") or "??"
            by_co[co] = by_co.get(co, 0) + 1
            if row.get("cat") == "coffee_roastery" or "coffee_roastery" in (row.get("alts") or []):
                roasteries += 1
            if row.get("website"):
                with_web += 1
    print(f"  coffee_roastery category: {roasteries:,} | with website: {with_web:,}")
    print("  Top 15 countries:", sorted(by_co.items(), key=lambda x: -x[1])[:15])


if __name__ == "__main__":
    main()
