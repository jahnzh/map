#!/usr/bin/env python3
"""
Reproducible data pipeline for the `animal-migrations` view:
  public/data/animal-migrations.json  (12 species, 344 tagged individuals, 28,081 vertices)

Source: Movebank Data Repository — https://datarepository.movebank.org
  REST API (no login):  /server/api/core/bitstreams/<file id>           file name, size, MD5
                        /server/api/core/bitstreams/<file id>/bundle    -> its data package (item)
                        /server/api/core/bitstreams/<file id>/content   the CSV itself
  The licence is set per package in the item metadata (`dc.rights`, `dc.rights.uri`) and
  repeated in each package's README.txt. The repository also holds CC BY-NC packages, so
  build_animal_migrations() re-reads every package's licence on each run and leaves out
  any package that is not CC0 or CC BY.

Packages — all 12 retrieved 2026-12-02, licence as read from `dc.rights` that day:
  Bar-tailed godwit    doi:10.5441/001/1.327       CC BY 4.0  c1908560-b8b8-4fc4-8b76-d2fbbf7beee9
  Hudsonian godwit     doi:10.5441/001/1.t81488n5  CC0 1.0    75f1d579-dc16-45b1-9135-cc62a419ac74
  Sabine's gull        doi:10.5441/001/1.c745vb70  CC0 1.0    b50f6c9c-32e3-481d-b519-b4838c876cb7
  Stejneger's petrel   doi:10.5441/001/1.301       CC0 1.0    922b9685-6dcb-44a6-8b74-0995fe38c085
  Long-tailed jaeger   doi:10.5441/001/1.384g5hc7  CC0 1.0    f1a8bda2-11d0-420d-a43c-a06224df97c0
  Far Eastern curlew   doi:10.5441/001/1.v8r49083  CC0 1.0    82746625-64d3-4081-86e9-e26243e6197e
  Common cuckoo        doi:10.5441/001/1.vk36vq82  CC0 1.0    8405a4b2-f3dd-4c09-b84c-8c166a3961f8
  Galápagos albatross  doi:10.5441/001/1.3hp3s250  CC0 1.0    72f33630-876d-44a1-92c8-7ff15e252162
  Blue whale           doi:10.5441/001/1.5ph88fk2  CC0 1.0    bab61b80-771a-4568-bfb4-41ff356ee8c6
  Humpback whale       doi:10.5441/001/1.294       CC0 1.0    aca1254b-7574-4677-a4d0-5fc23415859f
  Loggerhead turtle    doi:10.5441/001/1.m3c90703  CC0 1.0    7045a29d-6034-43ff-8ec8-7ce46c736691
  Green turtle         doi:10.5441/001/1.313       CC0 1.0    a7e5ec27-e1e2-4863-a864-603e9bf4b59b

Every README asks that the package be cited, and CC BY 4.0 requires it for the bar-tailed
godwit: each species row carries the repository's own data-package citation
(`mdr.citation.CSE`), the paper it supplements (`dc.identifier.citation`) and the package
landing page (`dc.identifier.uri`), which the view shows in its inspector.

Method, per package:
  1. Drop rows with empty coordinates, `visible` = false, or any `*-outlier` column true.
  2. Keep the first fix per individual per UTC day, rounded to 0.01 degrees.
  3. The bar-tailed godwit file holds stationary periods, not fixes: each row is one site
     with `start-timestamp` and `end-timestamp`. Its vertex is the site on the start day,
     and the days until the end day are kept as that vertex's stay.
  Nothing is smoothed, interpolated or split here. The view runs the running median over
  the geolocator tracks, draws great-circle legs and splits lines at the antimeridian,
  because it cuts the tails by date in the browser.

Output shape (compact JSON, not GeoJSON):
  species[]  key, name, taxon, study, sensors, doi, license, licenseUrl, citation, paper,
             sourceUrl, individuals, vertices, years, and `stays` for the godwit
  tracks[]   sp (index into species), id (individual-local-identifier), t0 (ISO date of
             the first vertex), p (flat [dayOffset, lon, lat, ...] from t0), and for the
             godwit `stay` (days at each vertex)

Raw downloads are cached in gitignored pipelines/raw/movebank/<key>/tracks.csv and reused
while their MD5 matches the repository's.

Run from the repo root:  python3 pipelines/build_animal_migrations.py
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import html
import json
import re
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
RAW = ROOT / "pipelines" / "raw" / "movebank"

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"
API = "https://datarepository.movebank.org/server/api/core"

# Licences the public lane may redistribute, keyed by the item's `dc.rights.uri`.
ALLOWED_LICENSES = {
    "http://creativecommons.org/publicdomain/zero/1.0/": "CC0 1.0",
    "http://creativecommons.org/licenses/by/4.0/": "CC BY 4.0",
}

# (key, common name as the package's study name gives it, DOI, tracks file id)
PACKAGES: list[tuple[str, str, str, str]] = [
    ("bar-tailed-godwit", "Bar-tailed godwit", "10.5441/001/1.327", "c1908560-b8b8-4fc4-8b76-d2fbbf7beee9"),
    ("hudsonian-godwit", "Hudsonian godwit", "10.5441/001/1.t81488n5", "75f1d579-dc16-45b1-9135-cc62a419ac74"),
    ("sabines-gull", "Sabine's gull", "10.5441/001/1.c745vb70", "b50f6c9c-32e3-481d-b519-b4838c876cb7"),
    ("stejnegers-petrel", "Stejneger's petrel", "10.5441/001/1.301", "922b9685-6dcb-44a6-8b74-0995fe38c085"),
    ("long-tailed-jaeger", "Long-tailed jaeger", "10.5441/001/1.384g5hc7", "f1a8bda2-11d0-420d-a43c-a06224df97c0"),
    ("far-eastern-curlew", "Far Eastern curlew", "10.5441/001/1.v8r49083", "82746625-64d3-4081-86e9-e26243e6197e"),
    ("common-cuckoo", "Common cuckoo", "10.5441/001/1.vk36vq82", "8405a4b2-f3dd-4c09-b84c-8c166a3961f8"),
    ("galapagos-albatross", "Galápagos albatross", "10.5441/001/1.3hp3s250", "72f33630-876d-44a1-92c8-7ff15e252162"),
    ("blue-whale", "Blue whale", "10.5441/001/1.5ph88fk2", "bab61b80-771a-4568-bfb4-41ff356ee8c6"),
    ("humpback-whale", "Humpback whale", "10.5441/001/1.294", "aca1254b-7574-4677-a4d0-5fc23415859f"),
    ("loggerhead-turtle", "Loggerhead turtle", "10.5441/001/1.m3c90703", "7045a29d-6034-43ff-8ec8-7ce46c736691"),
    ("green-turtle", "Green turtle", "10.5441/001/1.313", "a7e5ec27-e1e2-4863-a864-603e9bf4b59b"),
]


def fetch_bytes(url: str, timeout: int = 180, attempts: int = 4) -> bytes:
    """One run makes 36 small requests, so a timeout or 5xx is retried; a 4xx is not."""
    for attempt in range(1, attempts + 1):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except (urllib.error.URLError, TimeoutError) as err:
            client_error = isinstance(err, urllib.error.HTTPError) and err.code < 500
            if client_error or attempt == attempts:
                raise
            print(f"    retry {attempt}/{attempts - 1} after {type(err).__name__}: {url}")
            time.sleep(3 * attempt)
    raise RuntimeError("unreachable")


def fetch_json(url: str, timeout: int = 30) -> Any:
    return json.loads(fetch_bytes(url, timeout).decode("utf-8"))


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {kb:.1f} KB)")


def first(metadata: dict[str, Any], key: str) -> str:
    values = metadata.get(key) or []
    return str(values[0]["value"]).strip() if values else ""


def plain(text: str) -> str:
    """The repository's CSE citation wraps its DOI in an <a> tag: keep the text only."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", text))).strip()


def fetch_package(doi: str, file_id: str) -> dict[str, Any] | None:
    """Read the file's and its package's metadata; None when the licence is not allowed."""
    bitstream = fetch_json(f"{API}/bitstreams/{file_id}")
    bundle = fetch_json(f"{API}/bitstreams/{file_id}/bundle")
    item = fetch_json(bundle["_links"]["item"]["href"])
    md = item["metadata"]

    found_doi = first(md, "dc.identifier.doi").removeprefix("doi:")
    if found_doi != doi:
        raise RuntimeError(f"file {file_id} belongs to doi:{found_doi}, expected doi:{doi}")

    rights_uri = first(md, "dc.rights.uri")
    license_name = ALLOWED_LICENSES.get(rights_uri)
    if license_name is None:
        print(f"  ! doi:{doi} left out: licence is {first(md, 'dc.rights')!r} ({rights_uri})")
        return None

    return {
        "fileName": bitstream["name"],
        "md5": bitstream["checkSum"]["value"],
        "license": license_name,
        "licenseUrl": rights_uri,
        "citation": plain(first(md, "mdr.citation.CSE")),
        "paper": plain(first(md, "dc.identifier.citation")),
        "sourceUrl": first(md, "dc.identifier.uri"),
    }


def download_tracks(key: str, file_id: str, md5: str) -> Path:
    path = RAW / key / "tracks.csv"
    if path.exists() and hashlib.md5(path.read_bytes()).hexdigest() == md5:
        return path
    body = fetch_bytes(f"{API}/bitstreams/{file_id}/content")
    if hashlib.md5(body).hexdigest() != md5:
        raise RuntimeError(f"{key}: downloaded file does not match the repository's MD5")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return path


def parse_day(timestamp: str) -> dt.date:
    """Movebank timestamps are UTC, 'YYYY-MM-DD HH:MM:SS.sss'."""
    return dt.date(int(timestamp[0:4]), int(timestamp[5:7]), int(timestamp[8:10]))


def read_tracks(path: Path) -> dict[str, Any]:
    """Filter one tracks CSV down to the first fix per individual per UTC day."""
    with open(path, newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        columns = reader.fieldnames or []
        rows = list(reader)

    outlier_cols = [c for c in columns if c.endswith("-outlier")]
    has_stays = "start-timestamp" in columns and "end-timestamp" in columns

    kept: list[dict[str, str]] = []
    for row in rows:
        if not row["location-long"] or not row["location-lat"]:
            continue
        if row.get("visible", "true").strip().lower() == "false":
            continue
        if any(row[c].strip().lower() == "true" for c in outlier_cols):
            continue
        kept.append(row)
    kept.sort(key=lambda r: r["timestamp"])

    # individual -> {day: (lon, lat, stay days)}; dicts keep the first fix of each day
    per_individual: dict[str, dict[dt.date, tuple[float, float, int]]] = {}
    taxa: Counter[str] = Counter()
    sensors: Counter[str] = Counter()
    studies: Counter[str] = Counter()
    for row in kept:
        day = parse_day(row["timestamp"])
        stay = (parse_day(row["end-timestamp"]) - day).days if has_stays else 0
        fixes = per_individual.setdefault(row["individual-local-identifier"], {})
        if day not in fixes:
            fixes[day] = (round(float(row["location-long"]), 2), round(float(row["location-lat"]), 2), stay)
        taxa[row["individual-taxon-canonical-name"]] += 1
        sensors[row["sensor-type"]] += 1
        studies[row["study-name"]] += 1

    tracks: list[dict[str, Any]] = []
    for individual in sorted(per_individual):
        fixes = per_individual[individual]
        days = sorted(fixes)
        t0 = days[0]
        flat: list[float] = []
        stays: list[int] = []
        for i, day in enumerate(days):
            lon, lat, stay = fixes[day]
            if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                raise RuntimeError(f"{path}: {individual} has a fix outside the globe ({lon}, {lat})")
            if i + 1 < len(days):
                # A stationary period never runs past the start of the next one.
                stay = min(stay, (days[i + 1] - day).days)
            flat += [(day - t0).days, lon, lat]
            stays.append(max(stay, 0))
        track: dict[str, Any] = {"id": individual, "t0": t0.isoformat(), "p": flat}
        if has_stays:
            track["stay"] = stays
        tracks.append(track)

    all_days = [d for fixes in per_individual.values() for d in fixes]
    return {
        "rows": len(rows),
        "kept": len(kept),
        "tracks": tracks,
        "taxon": taxa.most_common(1)[0][0],
        "study": studies.most_common(1)[0][0],
        "sensors": [name for name, _ in sensors.most_common()],
        "years": [min(all_days).year, max(all_days).year],
        "stays": has_stays,
    }


def build_animal_migrations() -> None:
    print("Building tracked animal migrations from 12 Movebank Data Repository packages...")
    species: list[dict[str, Any]] = []
    tracks: list[dict[str, Any]] = []
    total_rows = 0

    for key, name, doi, file_id in PACKAGES:
        package = fetch_package(doi, file_id)
        if package is None:
            continue
        parsed = read_tracks(download_tracks(key, file_id, package["md5"]))
        vertices = sum(len(t["p"]) // 3 for t in parsed["tracks"])
        total_rows += parsed["rows"]

        row: dict[str, Any] = {
            "key": key,
            "name": name,
            "taxon": parsed["taxon"],
            "study": parsed["study"],
            "sensors": parsed["sensors"],
            "doi": doi,
            "license": package["license"],
            "licenseUrl": package["licenseUrl"],
            "citation": package["citation"],
            "paper": package["paper"],
            "sourceUrl": package["sourceUrl"],
            "individuals": len(parsed["tracks"]),
            "vertices": vertices,
            "years": parsed["years"],
        }
        if parsed["stays"]:
            row["stays"] = True
        index = len(species)
        species.append(row)
        for track in parsed["tracks"]:
            tracks.append({"sp": index, **track})

        print(
            f"    {name:<20} {package['license']:<9} {parsed['rows']:>6,} rows -> {parsed['kept']:>6,} kept"
            f" -> {len(parsed['tracks']):>3} individuals, {vertices:>5,} vertices"
            f" ({parsed['years'][0]}–{parsed['years'][1]})"
        )

    payload = {
        "source": "Movebank Data Repository",
        "sourceUrl": "https://datarepository.movebank.org",
        "retrieved": dt.date.today().isoformat(),
        "species": species,
        "tracks": tracks,
    }
    total_vertices = sum(s["vertices"] for s in species)
    write_json(
        OUT / "animal-migrations.json",
        payload,
        f"{len(species)} species, {len(tracks):,} individuals, {total_vertices:,} vertices from {total_rows:,} source rows",
    )


def main() -> None:
    build_animal_migrations()
    print("Done.")


if __name__ == "__main__":
    main()
