#!/usr/bin/env python3
"""
Reproducible data pipeline for the `orbital-launches` view — Every Orbital Launch Since Sputnik:
  1. public/data/orbital-launches.json       (7,234 orbital rows of GCAT's launch list, 4 Oct 1957 – 1 Dec 2026)
  2. public/data/orbital-launch-sites.json   (53 places the rows are drawn at, with GCAT's site codes, and the
                                              state, agency, platform and runway names the rows refer to)

Run from the repo root:
    python3 pipelines/build_orbital_launches.py            # download the six source files, then build
    python3 pipelines/build_orbital_launches.py --cached   # rebuild from pipelines/raw/orbital-launches/

Sources (each with its own retrieval date; GCAT Release 1.8.9 of 2026 Nov 6, data update 2026 Dec 2)
  GCAT: General Catalog of Artificial Space Objects, Jonathan C. McDowell
    https://planet4589.org/space/gcat/
    Retrieved 2026-12-02 (the five files below).
    Licence: CC-BY-4.0. The index page says: "GCAT is released under the Creative Commons CC-BY licence. You are
    free to use the data in GCAT as long as you include a citation to it. A suitable short citation is
    'data from GCAT (J. McDowell, planet4589.org/space/gcat)'." Both outputs carry that citation in `meta`.
  Launch list        https://planet4589.org/space/gcat/tsv/launch/launch.tsv      (13.8 MB, 76,051 launches)
  Launch sites       https://planet4589.org/space/gcat/tsv/tables/sites.tsv       (0.13 MB, 712 sites)
  Organizations      https://planet4589.org/space/gcat/tsv/tables/orgs.tsv        (0.71 MB; names of states and agencies)
  Launch platforms   https://planet4589.org/space/gcat/tsv/tables/platforms.tsv   (0.05 MB; ship, submarine or aircraft)
  Index page         https://planet4589.org/space/gcat/index.html                 (release number for the citation)
  Column definitions: https://planet4589.org/space/gcat/web/launch/lcols.html and .../web/sites/index.html
  Wikidata: the English label of item Q177477, which reads "Baikonur Cosmodrome"
    https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q177477&props=labels&languages=en&format=json
    Retrieved 2026-12-02, at 23:37 UTC: the same day as the GCAT files.
    The map label "Baikonur" follows this English label. GCAT writes "Baykonur" in the four name columns of the
    place's two site codes (NIIP-5 and GIK-5), and "Baikonur" in none of its five files above.
    Licence: CC0 1.0, which Wikidata states for its structured data (https://www.wikidata.org/wiki/Wikidata:Licensing).

Rules
  - An orbital row is one whose `LaunchCode` starts with `O`. The second letter is GCAT's outcome: `S` success,
    `F` failure, `E` pad explosion ("no launch occurred, but included in the lists for completeness") and `A` pad
    abort ("ignition but no launch"). All four are kept, with their code; the view counts only `S` and `F` as launches.
  - A row is drawn at its `Ascent_Site` when it has one, else at its `Launch_Site`. GCAT gives an ascent site only
    for air launches: `Launch_Site` is then the runway the carrier aircraft left from, and `Ascent_Site` the drop zone.
  - A trailing `?` on a site or platform code marks GCAT's doubt. It is kept in the row and dropped for the join.
  - A row's mode comes from the type of its `Platform` in platforms.tsv: `AIR` is an air launch, `SHIP` and `SUB`
    a sea launch, and `PLAT` (a mobile launch platform on land) or no platform a land launch.
  - Site codes that share coordinates and mode are one place: Plesetsk is NIIP-53, GNIIPV and GIK-1. Codes that
    GCAT puts at different coordinates stay apart: the two bases at Vandenberg, and Cape Canaveral and Kennedy.
  - A place's name is the `ShortName` of its codes in sites.tsv, in order of first use, joined with " / ".
    Ten codes take another label: seven from sites.tsv, one from orgs.tsv and two from Wikidata (NIIP-5 and GIK-5,
    both labelled "Baikonur"; see the vendored input). A code's own `Name` in sites.tsv stays in the output beside
    the label, for the inspector.
  - No coordinate, name or count is typed in: every value is copied or counted from the fetched files.

Vendored input (pipelines/orbital-launches/)
  site-labels.csv   Ten site codes whose `ShortName` is wrong, is only the code, is shared with another place, or
                    is spelled unlike the place's usual name (Baykonur, Andoya). Each row names the label to use
                    instead and where it is taken from: a table (`sites` or `orgs` of GCAT, or `wikidata`), the row
                    (a GCAT code, or a Wikidata item) and the column. The pipeline stops unless that cell contains
                    the label, with the same letters and capitals. It does not test that the label is the whole
                    cell, and none of the ten is: "Baikonur" is the first word of Wikidata's "Baikonur Cosmodrome",
                    and "Andøya" the first word of "Andøya Rakettskytefelt" in orgs.tsv. The pipeline also stops
                    when a listed code is not in sites.tsv.
"""

from __future__ import annotations

import csv
import functools
import json
import re
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

RAW = ROOT / "pipelines" / "raw" / "orbital-launches"
VENDORED = ROOT / "pipelines" / "orbital-launches"

UA = "map-pipeline/1.0"

GCAT = "https://planet4589.org/space/gcat/"
# Wikidata items whose English label a row of site-labels.csv takes a spelling from.
WIKIDATA_ITEMS = ["Q177477"]
SOURCES = {
    "launch.tsv": GCAT + "tsv/launch/launch.tsv",
    "sites.tsv": GCAT + "tsv/tables/sites.tsv",
    "orgs.tsv": GCAT + "tsv/tables/orgs.tsv",
    "platforms.tsv": GCAT + "tsv/tables/platforms.tsv",
    "index.html": GCAT + "index.html",
    "wikidata-labels.json": (
        "https://www.wikidata.org/w/api.php?action=wbgetentities"
        f"&ids={'|'.join(WIKIDATA_ITEMS)}&props=labels&languages=en&format=json"
    ),
}
CITATION = "data from GCAT (J. McDowell, planet4589.org/space/gcat)"
LICENCE = "CC-BY-4.0"
LAUNCH_LIST_PAGE = GCAT + "web/launch/index.html"

OUTCOMES = {"S": "success", "F": "failure", "E": "pad explosion", "A": "pad abort"}
PLATFORM_MODES = {"AIR": "air", "SHIP": "sea", "SUB": "sea", "PLAT": "land"}
NULLS = {"-", "*", ""}

LAUNCH_FIELDS = [
    "tag",  # Launch_Tag
    "date",  # Launch_Date, GCAT's vague-date string with its runs of spaces collapsed
    "place",  # index into `places` of orbital-launch-sites.json
    "site",  # Ascent_Site when the row has one, else Launch_Site
    "pad",  # Ascent_Pad when the row has an ascent site, else Launch_Pad
    "vehicle",  # LV_Type
    "agency",  # Agency
    "code",  # LaunchCode
    "flight",  # Flight
    "platform",  # Platform
    "runway",  # Launch_Site of an air launch: where the carrier aircraft took off
]

# Set by main() from --cached: reuse the files already in pipelines/raw/orbital-launches/.
USE_CACHED = False


def download(url: str, path: Path, timeout: int = 120) -> None:
    """Stream a download to disk through a .part file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp, part.open("wb") as fh:
        while chunk := resp.read(1 << 20):
            fh.write(chunk)
    part.replace(path)
    print(f"  ↓ {path.relative_to(ROOT)} ({path.stat().st_size / 1e6:.2f} MB)")


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {kb:.1f} KB)")


def ensure_raw() -> None:
    """Fetch the source files one after another, or only the missing ones with --cached."""
    fetched = False
    for name, url in SOURCES.items():
        path = RAW / name
        if USE_CACHED and path.exists():
            continue
        if fetched:
            time.sleep(1)
        download(url, path)
        fetched = True


def read_tsv(path: Path) -> tuple[list[dict[str, str]], str]:
    """Read a GCAT table: a `#`-prefixed header row, an `# Updated …` line, then space-padded values."""
    header: list[str] = []
    updated = ""
    rows: list[dict[str, str]] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not header:
                header = [name.strip() for name in line.lstrip("#").split("\t")]
            elif line.startswith("#"):
                if line.startswith("# Updated"):
                    updated = squeeze(line.removeprefix("# Updated"))
            elif line.strip():
                values = [value.strip() for value in line.split("\t")]
                if len(values) != len(header):
                    raise SystemExit(f"{path.name}: {len(values)} values for {len(header)} columns: {line[:80]!r}")
                rows.append(dict(zip(header, values)))
    return rows, updated


def squeeze(text: str) -> str:
    """Collapse runs of spaces: `1957 Oct  4 1928:34` -> `1957 Oct 4 1928:34`."""
    return " ".join(text.split())


def given(value: str) -> str:
    """A GCAT value, or an empty string for its null markers `-` and `*`."""
    return "" if value in NULLS else value


def known(code: str) -> str:
    """A site or platform code without the `?` that marks GCAT's doubt."""
    return code.rstrip("?")


def wikidata_labels() -> dict[str, dict[str, str]]:
    """The fetched Wikidata items as rows with one column, `labels.en`."""
    entities = json.loads((RAW / "wikidata-labels.json").read_text(encoding="utf-8"))["entities"]
    return {item: {"labels.en": entity["labels"]["en"]["value"]} for item, entity in entities.items()}


def site_labels(sites: dict[str, dict[str, str]], tables: dict[str, dict[str, dict[str, str]]]) -> dict[str, str]:
    """The label of every site: its `ShortName`, or the vendored replacement taken from the cell the row names."""
    labels = {code: site["ShortName"] for code, site in sites.items()}
    with (VENDORED / "site-labels.csv").open(encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            source = tables.get(row["source_table"], {}).get(row["source_code"])
            if row["code"] not in sites or source is None or row["label"] not in source.get(row["source_column"], ""):
                raise SystemExit(
                    f"site-labels.csv: {row['label']!r} for {row['code']!r} is not in {row['source_column']} "
                    f"of {row['source_code']!r} in {row['source_table']}"
                )
            labels[row["code"]] = row["label"]
    return labels


@functools.lru_cache(maxsize=1)
def load_model() -> dict[str, Any]:
    """Parse the five files once: the orbital rows, the places they are drawn at, and the lookups."""
    ensure_raw()
    launch_rows, launches_updated = read_tsv(RAW / "launch.tsv")
    site_rows, sites_updated = read_tsv(RAW / "sites.tsv")
    org_rows, _ = read_tsv(RAW / "orgs.tsv")
    platform_rows, _ = read_tsv(RAW / "platforms.tsv")

    sites = {row["Site"]: row for row in site_rows}
    orgs = {row["Code"]: row for row in org_rows}
    platforms = {row["Code"]: row for row in platform_rows}
    if len(sites) != len(site_rows):
        raise SystemExit("sites.tsv: a site code occurs twice")
    labels = site_labels(sites, {"sites": sites, "orgs": orgs, "wikidata": wikidata_labels()})

    orbital = [row for row in launch_rows if row["LaunchCode"].startswith("O")]
    orbital.sort(key=lambda row: (float(row["Launch_JD"]), row["Launch_Tag"]))

    # ── One record per orbital row, and the place it is drawn at ──────────────
    records: list[dict[str, Any]] = []
    by_place: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    for row in orbital:
        outcome_letter = row["LaunchCode"][1:2]
        if outcome_letter not in OUTCOMES:
            raise SystemExit(f"{row['Launch_Tag']}: LaunchCode {row['LaunchCode']!r} has an outcome this pipeline does not know")
        air = given(row["Ascent_Site"]) != ""
        drawn = row["Ascent_Site"] if air else row["Launch_Site"]
        site = sites.get(known(drawn))
        if site is None or not given(site["Longitude"]) or not given(site["Latitude"]):
            raise SystemExit(f"{row['Launch_Tag']}: site {drawn!r} has no coordinates in sites.tsv")
        mode = "land"
        if given(row["Platform"]):
            platform = platforms.get(known(row["Platform"]))
            if platform is None or platform["Type"] not in PLATFORM_MODES:
                raise SystemExit(f"{row['Launch_Tag']}: platform {row['Platform']!r} has no known type in platforms.tsv")
            mode = PLATFORM_MODES[platform["Type"]]
        if air != (mode == "air"):
            raise SystemExit(f"{row['Launch_Tag']}: ascent site {row['Ascent_Site']!r} with platform {row['Platform']!r}")
        record = {
            "tag": row["Launch_Tag"],
            "date": squeeze(row["Launch_Date"]),
            "site": drawn,
            "pad": given(row["Ascent_Pad"] if air else row["Launch_Pad"]),
            "vehicle": row["LV_Type"],
            "agency": given(row["Agency"]),
            "code": row["LaunchCode"],
            "flight": given(row["Flight"]),
            "platform": given(row["Platform"]),
            "runway": row["Launch_Site"] if air else "",
            "outcome": OUTCOMES[outcome_letter],
        }
        records.append(record)
        by_place.setdefault((site["Longitude"], site["Latitude"], mode), []).append(record)

    # ── Places: site codes that share coordinates and mode ────────────────────
    places: list[dict[str, Any]] = []
    for (lon, lat, mode), members in by_place.items():
        codes: list[str] = []
        for record in members:  # members are in date order, so codes come out in order of first use
            code = known(record["site"])
            if code not in codes:
                codes.append(code)
        names: list[str] = []
        for code in codes:
            if labels[code] not in names:
                names.append(labels[code])
        entries = []
        for code in codes:
            site = sites[code]
            entry = {"code": code, "name": site["Name"], "state": site["StateCode"]}
            # `Parent` is the organization operating the site; its name comes from orgs.tsv.
            operator = orgs.get(site["Parent"])
            if operator is not None:
                entry["operator"] = given(operator["ShortEName"]) or operator["ShortName"]
            entries.append(entry)
        places.append(
            {
                "name": " / ".join(names),
                "lon": float(lon),
                "lat": float(lat),
                "mode": mode,
                "error": max(float(sites[code]["Error"]) for code in codes),
                "codes": entries,
                "_members": members,
            }
        )
    places.sort(key=lambda place: (-len(place["_members"]), place["name"], place["lon"]))
    for index, place in enumerate(places):
        for record in place.pop("_members"):
            record["place"] = index

    # ── Names the rows refer to by code ───────────────────────────────────────
    def org_name(code: str) -> dict[str, str] | None:
        org = orgs.get(code)
        if org is None:
            return None
        return {
            "name": given(org["ShortEName"]) or org["ShortName"],
            "long": given(org["EName"]) or org["Name"],
        }

    states = {}
    for place in places:
        for entry in place["codes"]:
            name = org_name(entry["state"])
            if name is None:
                raise SystemExit(f"state code {entry['state']!r} is not in orgs.tsv")
            states[entry["state"]] = name

    agencies = {}
    for record in records:
        for code in record["agency"].split("/"):
            org = orgs.get(known(code))
            if org is not None:
                # Agencies are companies and services: their own short name reads better than the English one.
                agencies[known(code)] = {"name": org["ShortName"], "long": given(org["EName"]) or org["Name"]}

    used_platforms = {}
    runways = {}
    for record in records:
        if record["runway"]:
            runway = sites[known(record["runway"])]
            runways[known(record["runway"])] = {"name": labels[known(record["runway"])], "long": runway["Name"]}
        if record["platform"]:
            platform = platforms[known(record["platform"])]
            if PLATFORM_MODES[platform["Type"]] != "land":
                used_platforms[known(record["platform"])] = {"type": platform["Type"], "name": platform["Name"]}

    # ── What both files say about their source ────────────────────────────────
    counts = Counter(record["outcome"] for record in records)
    retrieved = datetime.fromtimestamp((RAW / "launch.tsv").stat().st_mtime, tz=timezone.utc).date().isoformat()
    meta: dict[str, Any] = {
        "source": "GCAT: General Catalog of Artificial Space Objects (Jonathan C. McDowell)",
        "citation": CITATION,
        "licence": LICENCE,
        "url": GCAT,
        "launchListUrl": LAUNCH_LIST_PAGE,
        "retrieved": retrieved,
        "launchListUpdated": launches_updated,
        "sitesUpdated": sites_updated,
        "rows": len(records),
        "launches": counts["success"] + counts["failure"],
        "failures": counts["failure"],
        "padExplosions": counts["pad explosion"],
        "padAborts": counts["pad abort"],
        "places": len(places),
        "first": records[0]["date"],
        "latest": records[-1]["date"],
    }
    release = re.search(r"GCAT Release\s+([0-9.]+)\s*\(([^)]+)\)", (RAW / "index.html").read_text(encoding="utf-8", errors="replace"))
    if release:
        meta["release"] = f"{release.group(1)} ({squeeze(release.group(2))})"
        meta["fullCitation"] = (
            "McDowell, Jonathan C., 2020. General Catalog of Artificial Space Objects, "
            f"Release {release.group(1)}, https://planet4589.org/space/gcat"
        )
    else:
        print("  ! index.html no longer states a GCAT release: the outputs carry the short citation only")

    print(
        f"  launch.tsv: {len(launch_rows):,} rows, {len(records):,} orbital "
        f"({counts['success']:,} successes, {counts['failure']:,} failures, "
        f"{counts['pad explosion']} pad explosions, {counts['pad abort']} pad aborts), "
        f"{records[0]['date']} – {records[-1]['date']}"
    )
    drawn_codes = {known(record["site"]) for record in records}
    modes = Counter(place["mode"] for place in places)
    print(
        f"  sites.tsv: {len(site_rows):,} rows, {len(drawn_codes)} codes drawn as {len(places)} places "
        f"({modes['land']} land, {modes['sea']} sea, {modes['air']} air)"
    )
    return {
        "meta": meta,
        "records": records,
        "places": places,
        "states": states,
        "agencies": agencies,
        "platforms": used_platforms,
        "runways": runways,
    }


def build_orbital_launches() -> None:
    """public/data/orbital-launches.json: one array per orbital row, in date order."""
    model = load_model()
    launches = [[record[field] for field in LAUNCH_FIELDS] for record in model["records"]]
    write_json(
        OUT / "orbital-launches.json",
        {"meta": model["meta"], "fields": LAUNCH_FIELDS, "launches": launches},
        f"{len(launches):,} orbital rows",
    )


def build_orbital_launch_sites() -> None:
    """public/data/orbital-launch-sites.json: the places, and the names behind the codes in the rows."""
    model = load_model()
    write_json(
        OUT / "orbital-launch-sites.json",
        {
            "meta": model["meta"],
            "places": model["places"],
            "states": dict(sorted(model["states"].items())),
            "agencies": dict(sorted(model["agencies"].items())),
            "platforms": dict(sorted(model["platforms"].items())),
            "runways": dict(sorted(model["runways"].items())),
        },
        f"{len(model['places'])} places, {len(model['states'])} states, {len(model['agencies'])} agencies",
    )


def main() -> None:
    global USE_CACHED
    USE_CACHED = "--cached" in sys.argv[1:]
    print("Building the orbital-launches datasets…")
    build_orbital_launches()
    build_orbital_launch_sites()
    print("Done.")


if __name__ == "__main__":
    main()
