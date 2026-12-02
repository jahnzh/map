#!/usr/bin/env python3
"""
Reproducible data pipeline for the `cyclone-tracks` view:
  public/data/cyclone-tracks.json  (4,200 tropical cyclones of tropical-storm strength
                                    or more, seasons 1980-2027, 145,591 six-hourly fixes)

Run from the repo root:
  python3 pipelines/build_cyclone_tracks.py            # reuses the cached CSV when present
  python3 pipelines/build_cyclone_tracks.py --refresh  # downloads the CSV again first

Source
  IBTrACS v04r01, "since 1980" list file, NOAA National Centers for Environmental
  Information (NCEI).
  URL: https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.since1980.list.v04r01.csv
  Retrieved: 2026-12-02 (file last modified 2026-11-29; 145,416,699 bytes;
  312,498 rows by 174 columns; 5,019 storm identifiers).
  Licence: US Government data. The metadata record
  (https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc:C01552,
  read 2026-12-02) lists no licence restriction. Its use constraints are two
  citation requests:
    Gahtan, J., K. R. Knapp, C. J. Schreck III, H. J. Diamond, J. P. Kossin and
    M. C. Kruk (2024). International Best Track Archive for Climate Stewardship
    (IBTrACS) Project, Version 4.01 [since 1980 subset]. NOAA National Centers for
    Environmental Information. https://doi.org/10.25921/82ty-9e16
    Knapp, K. R., M. C. Kruk, D. H. Levinson, H. J. Diamond and C. J. Neumann (2010).
    The International Best Track Archive for Climate Stewardship (IBTrACS): Unifying
    tropical cyclone best track data. Bulletin of the American Meteorological
    Society, 91, 363-376. doi:10.1175/2009BAMS2755.1
  Column meanings: IBTrACS_v04r01_column_documentation.pdf in the same server's
  v04r01/doc/ directory (read 2026-12-02).

What is kept
  - Tracks whose TRACK_TYPE is `main`, `PROVISIONAL` or `US-PROVISIONAL`. The four
    spur types are dropped: the column documentation calls them alternate positions
    or interaction fragments of a main track that should not be counted as storms
    (54 identifiers in the 2026-11-29 file, 16 of them reaching 34 kt).
  - Storms whose peak wind reaches 34 kt. Wind is USA_WIND (1-minute mean) and,
    where that is blank, WMO_WIND (10-minute for most agencies, unadjusted). The
    peak is taken over every row of the storm, so it can exceed the strongest
    six-hourly fix (landfall and peak records fall between them).
  - Rows at 00, 06, 12 and 18 UTC, as vertices. The pipeline stops if a kept storm
    has a gap in them, because the view dates vertex i as start + 6 h x i.
  - LAT and LON rounded to 0.1 degree. LON runs past 180 for storms that cross the
    date line (John 1994: 266.9 to 172.9); it is brought into -180..180 here, and
    the view splits the line where two fixes straddle the date line.

Refreshing
  NCEI rebuilds the file about twice a week. After a refresh, compare the printed
  counts with the ones above, and raise the season slider's `max` in
  src/views/cyclone-tracks/view.ts when a new SEASON appears.

The raw CSV (145 MB) stays in gitignored pipelines/raw/cyclone-tracks/, which on
the build machine is a link to a larger disk. It can be deleted after a run.
"""

from __future__ import annotations

import csv
import datetime as dt
import email.utils
import json
import os
import sys
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
RAW = ROOT / "pipelines" / "raw" / "cyclone-tracks"

UA = "map-pipeline/1.0"

IBTRACS_URL = (
    "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/"
    "v04r01/access/csv/ibtracs.since1980.list.v04r01.csv"
)
IBTRACS_FILE = "ibtracs.since1980.list.v04r01.csv"

CITATIONS = [
    "Gahtan, J., K. R. Knapp, C. J. Schreck III, H. J. Diamond, J. P. Kossin and M. C. Kruk (2024). "
    "International Best Track Archive for Climate Stewardship (IBTrACS) Project, Version 4.01 "
    "[since 1980 subset]. NOAA National Centers for Environmental Information. "
    "https://doi.org/10.25921/82ty-9e16",
    "Knapp, K. R., M. C. Kruk, D. H. Levinson, H. J. Diamond and C. J. Neumann (2010). The International "
    "Best Track Archive for Climate Stewardship (IBTrACS): Unifying tropical cyclone best track data. "
    "Bulletin of the American Meteorological Society, 91, 363-376. doi:10.1175/2009BAMS2755.1",
]

KEPT_TRACK_TYPES = ("main", "PROVISIONAL", "US-PROVISIONAL")
SYNOPTIC_TIMES = ("00:00:00", "06:00:00", "12:00:00", "18:00:00")
MIN_PEAK_KT = 34
MAX_BYTES = 3 * 1024 * 1024


def fetch_file(url: str, dest: Path, timeout: int = 120) -> None:
    """Stream a large download to disk and give it the server's Last-Modified time."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp, part.open("wb") as fh:
        modified = resp.headers.get("Last-Modified")
        expected = resp.headers.get("Content-Length")
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            fh.write(chunk)
    size = part.stat().st_size
    if expected and size != int(expected):
        part.unlink()
        raise RuntimeError(f"Incomplete download of {url}: {size:,} of {int(expected):,} bytes")
    if modified:
        stamp = email.utils.parsedate_to_datetime(modified).timestamp()
        os.utime(part, (stamp, stamp))
    part.replace(dest)
    print(f"  ↓ {dest.relative_to(ROOT)} ({size / 1e6:.1f} MB, last modified {modified})")


def write_json(path: Path, head: dict[str, Any], storms: list[list[Any]]) -> None:
    """Write the header fields, then one storm per line so a refresh diffs storm by storm."""
    dump = lambda value: json.dumps(value, separators=(",", ":"), ensure_ascii=False)  # noqa: E731
    lines = ["{" + ",".join(f"{dump(key)}:{dump(value)}" for key, value in head.items()) + ',"storms":[']
    lines.append(",\n".join(dump(storm) for storm in storms))
    lines.append("]}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    size = path.stat().st_size
    print(f"  ✓ {path.relative_to(ROOT)} ({len(storms):,} storms, {size / 1024:.1f} KB)")
    if size > MAX_BYTES:
        raise RuntimeError(f"{path.name} is {size:,} bytes, over the 3 MB limit for public/data/")


def tenth(value: float) -> float | int:
    """Round to 0.1 and drop a trailing .0 so the JSON stays short."""
    rounded = round(value, 1)
    return int(rounded) if rounded == int(rounded) else rounded


def build_cyclone_tracks(refresh: bool = False) -> None:
    print("Building tropical cyclone tracks from IBTrACS v04r01 (since 1980)...")
    raw = RAW / IBTRACS_FILE
    if refresh or not raw.exists():
        fetch_file(IBTRACS_URL, raw)
    source_modified = dt.datetime.fromtimestamp(raw.stat().st_mtime, dt.timezone.utc).date().isoformat()

    # One streaming pass: rows of a storm are contiguous, but nothing here relies on it.
    storms: dict[str, dict[str, Any]] = {}
    rows = 0
    with raw.open(newline="", encoding="utf-8") as fh:
        reader = csv.reader(fh)
        header = next(reader)
        next(reader)  # second line holds the units
        col = {name: i for i, name in enumerate(header)}
        c_sid, c_season, c_basin, c_name = col["SID"], col["SEASON"], col["BASIN"], col["NAME"]
        c_time, c_lat, c_lon, c_type = col["ISO_TIME"], col["LAT"], col["LON"], col["TRACK_TYPE"]
        c_usa_wind, c_wmo_wind = col["USA_WIND"], col["WMO_WIND"]
        c_usa_agency, c_wmo_agency = col["USA_AGENCY"], col["WMO_AGENCY"]
        for row in reader:
            rows += 1
            sid = row[c_sid]
            storm = storms.get(sid)
            if storm is None:
                storm = storms[sid] = {
                    "sid": sid,
                    "name": row[c_name].strip(),
                    "season": int(row[c_season]),
                    "type": row[c_type].strip(),
                    "basins": [],
                    "peak": None,
                    "peak_source": "",
                    "times": [],
                    "vertices": [],
                }
            basin = row[c_basin].strip()
            if basin not in storm["basins"]:
                storm["basins"].append(basin)

            usa, wmo = row[c_usa_wind].strip(), row[c_wmo_wind].strip()
            wind: int | None = None
            source = ""
            if usa:
                wind, source = int(usa), f"USA_WIND {row[c_usa_agency].strip()}".strip()
            elif wmo:
                wind, source = int(wmo), f"WMO_WIND {row[c_wmo_agency].strip()}".strip()
            if wind is not None:
                peak = storm["peak"]
                # Interpolated rows carry a wind but no agency: prefer a row that names one.
                if peak is None or wind > peak or (wind == peak and " " not in storm["peak_source"] and " " in source):
                    storm["peak"], storm["peak_source"] = wind, source

            when = row[c_time]
            if when[11:] in SYNOPTIC_TIMES:
                lon = tenth(float(row[c_lon]))
                if lon > 180:
                    lon = tenth(lon - 360)
                storm["times"].append(when)
                storm["vertices"].append((lon, tenth(float(row[c_lat])), wind))

    by_type = Counter(s["type"] for s in storms.values())
    print(f"  {rows:,} rows, {len(header)} columns, {len(storms):,} storm identifiers")
    print("  identifiers by TRACK_TYPE: " + ", ".join(f"{k} {v:,}" for k, v in sorted(by_type.items())))

    kept: list[dict[str, Any]] = []
    weak = spur = 0
    for storm in storms.values():
        if storm["type"] not in KEPT_TRACK_TYPES:
            spur += 1
            continue
        if storm["peak"] is None or storm["peak"] < MIN_PEAK_KT:
            weak += 1
            continue
        if len(storm["vertices"]) < 2:
            print(f"  ! {storm['sid']} {storm['name']}: fewer than two six-hourly fixes, left out")
            continue
        stamps = [dt.datetime.strptime(t, "%Y-%m-%d %H:%M:%S") for t in storm["times"]]
        for a, b in zip(stamps, stamps[1:]):
            if b - a != dt.timedelta(hours=6):
                raise RuntimeError(
                    f"{storm['sid']} {storm['name']} has a gap between {a} and {b}: the output format "
                    "dates vertices at six-hour steps from the start and needs extending first"
                )
        for lon, lat, _ in storm["vertices"]:
            if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                raise RuntimeError(f"{storm['sid']} has a fix outside the globe: {lon}, {lat}")
        kept.append(storm)
    print(f"  left out: {spur} spur tracks, {weak:,} storms that never reach {MIN_PEAK_KT} kt")

    track_types = [t for t in KEPT_TRACK_TYPES if any(s["type"] == t for s in kept)]
    wind_sources = sorted({s["peak_source"] for s in kept})
    out: list[list[Any]] = []
    for storm in kept:
        flat: list[Any] = []
        for vertex in storm["vertices"]:
            flat.extend(vertex)
        out.append(
            [
                storm["sid"],
                storm["name"],
                storm["season"],
                " ".join(storm["basins"]),
                storm["peak"],
                wind_sources.index(storm["peak_source"]),
                track_types.index(storm["type"]),
                storm["times"][0][:13].replace(" ", "T"),
                flat,
            ]
        )

    head = {
        "source": "IBTrACS v04r01, since-1980 list file, NOAA National Centers for Environmental Information",
        "sourceUrl": IBTRACS_URL,
        "sourceModified": source_modified,
        "retrieved": dt.date.today().isoformat(),
        "citation": CITATIONS,
        "note": (
            "Storms whose peak wind reaches 34 kt, spur tracks left out. Wind in knots: USA_WIND, else WMO_WIND. "
            "vertices is a flat list of lon, lat, wind per six-hourly fix (00, 06, 12, 18 UTC), lon in -180..180, "
            "wind null where the source gives none; fix i is at start + 6 h x i (UTC). basins lists BASIN codes "
            "in the order the track enters them. peakWindSource and trackType index the lists below."
        ),
        "fields": [
            "sid", "name", "season", "basins", "peakWind", "peakWindSource", "trackType", "start", "vertices",
        ],
        "windSources": wind_sources,
        "trackTypes": track_types,
    }
    write_json(OUT / "cyclone-tracks.json", head, out)

    vertices = sum(len(s["vertices"]) for s in kept)
    no_wind = sum(1 for s in kept for v in s["vertices"] if v[2] is None)
    peaks = [s["peak"] for s in kept]
    seasons = sorted({s["season"] for s in kept})
    print(f"  {vertices:,} vertices, {no_wind:,} without a wind value; seasons {seasons[0]}-{seasons[-1]}")
    print(
        "  peak wind: "
        + ", ".join(f">= {kt} kt {sum(1 for p in peaks if p >= kt):,}" for kt in (34, 64, 83, 96, 113, 137))
    )
    print("  by TRACK_TYPE: " + ", ".join(f"{k} {v:,}" for k, v in Counter(s["type"] for s in kept).items()))
    print("  by first basin: " + ", ".join(f"{k} {v:,}" for k, v in Counter(s["basins"][0] for s in kept).most_common()))
    print(
        "  peak from: "
        + ", ".join(f"{k} {v:,}" for k, v in Counter(s["peak_source"].split()[0] for s in kept).most_common())
    )


if __name__ == "__main__":
    build_cyclone_tracks(refresh="--refresh" in sys.argv[1:])
