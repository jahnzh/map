#!/usr/bin/env python3
"""
Reproducible data pipeline for the Ski Atlas view (src/views/ski-atlas/view.ts).

Run from the repo root, AT MOST ONCE A DAY (the operator's terms, below):

    python3 pipelines/build_ski_atlas.py            # reuse cached raw files, fetch what is missing or a day old
    python3 pipelines/build_ski_atlas.py --cached   # never touch the network; fail if a raw file is missing

Outputs:
  1. public/data/ski-areas.json          one point per ski area in the source (polygon centroid where needed)
  2. public/data/ski-area-outlines.json  boundary polygons for the areas the source maps as polygons
  3. public/data/ski-runs.json           downhill runs AND lifts for a chosen set of areas (see "Runs bundle")

Source — OpenSkiData, the data behind OpenSkiMap.org (https://openskidata.org), retrieved 2026-12-02
(build finished 2026-12-02T01:01:50Z, OpenStreetMap data of 2026-12-01T01:00:00Z):
  - https://tiles.openskimap.org/geojson/ski_areas.geojson   21.4 MB, 12,462 ski areas
  - https://tiles.openskimap.org/geojson/runs.geojson        852 MB, 232,142 runs
  - https://tiles.openskimap.org/geojson/lifts.geojson       120 MB, 33,421 lifts
  - https://tiles.openskimap.org/metadata.json               build time and per-dataset feature counts

Licence: Open Database License (ODbL), share-alike. The licence section of https://openskidata.org asks for
this credit wherever the data is shown:

    Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn

Terms of use (https://openskidata.org, "Terms of use"; https://openskimap.org/?about, "Acceptable Use"):
  - "Automated downloading is permitted at most once per day." fetch_raw() therefore reuses a cached file and
    refuses to download one that is less than 24 hours old.
  - "Direct use of the vector tiles at tiles.openskimap.org is not permitted. Build and host your own tiles
    from these files instead." The view requests nothing from tiles.openskimap.org; runs and lifts are
    bundled here from the bulk files instead.
  - "Feature IDs are content hashes. They change whenever the feature changes", so the outputs join areas to
    outlines and runs by an index assigned in this run, and all three files must be written by the same run.

Raw downloads go in gitignored pipelines/raw/ski-atlas/ (about 1 GB; on the build machine that path is a
symlink to a larger drive). runs.geojson is read as a stream and never held in memory whole.
"""

from __future__ import annotations

import json
import math
import sys
import time
import urllib.request
import zlib
from pathlib import Path
from typing import Any, Iterator

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
RAW = ROOT / "pipelines" / "raw" / "ski-atlas"

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"
BASE = "https://tiles.openskimap.org"
MIN_REFETCH_HOURS = 24.0


def fetch_json(url: str, timeout: int = 30) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def write_json(path: Path, payload: Any, count: int, noun: str) -> None:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({count:,} {noun}, {kb:.1f} KB)")


def fetch_raw(name: str, url: str, cached_only: bool) -> Path:
    """Returns the cached raw file, downloading it only when it is missing or at least a day old."""
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / name
    if path.exists():
        age_h = (time.time() - path.stat().st_mtime) / 3600.0
        if cached_only or age_h < MIN_REFETCH_HOURS:
            print(f"  · {name}: reusing the cached copy ({age_h:.1f} h old; no download under {MIN_REFETCH_HOURS:.0f} h)")
            return path
    elif cached_only:
        raise SystemExit(f"{name} is not cached in {RAW} and --cached forbids downloading it")

    print(f"  ↓ {url}")
    part = path.with_name(name + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    started = time.time()
    written = 0
    with urllib.request.urlopen(req, timeout=120) as resp, part.open("wb") as fh:
        gz = resp.headers.get("Content-Encoding", "").lower() == "gzip"
        inflater = zlib.decompressobj(16 + zlib.MAX_WBITS) if gz else None
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            data = inflater.decompress(chunk) if inflater else chunk
            fh.write(data)
            written += len(data)
        if inflater:
            tail = inflater.flush()
            fh.write(tail)
            written += len(tail)
    part.replace(path)
    print(f"    {written / 1e6:,.1f} MB in {time.time() - started:.0f} s")
    return path

# ---------------------------------------------------------------------------
# Reading the bulk files
# ---------------------------------------------------------------------------

def iter_features(path: Path) -> Iterator[dict[str, Any]]:
    """Streams a bulk OpenSkiData GeoJSON file one feature at a time.

    The files hold one feature per line with a line of "," between them, so the 852 MB runs file never
    has to be in memory whole. Any other layout stops the run instead of being skipped silently.
    """
    with path.open("rb") as fh:
        for raw in fh:
            line = raw.strip()
            if line in (b"", b",", b"]}") or line.endswith(b'"features":['):
                continue
            try:
                feature = json.loads(line[:-1] if line.endswith(b",") else line)
            except json.JSONDecodeError:
                feature = None
            if not isinstance(feature, dict) or feature.get("type") != "Feature":
                raise SystemExit(f"{path.name}: unexpected line {line[:80]!r}; the file layout has changed")
            yield feature


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

SCALE = 100_000  # integer units per degree in the delta-encoded lines (about 1.1 m)
ENCODING_NOTE = (
    "Each line is a flat integer array [x0, y0, dx1, dy1, dx2, dy2, ...] in units of 1/scale degree: "
    "the first pair is the absolute [lng, lat], each later pair is the step from the previous vertex."
)

Point = tuple[float, float]


def sq_seg_dist(p: Point, a: Point, b: Point) -> float:
    x, y = p
    ax, ay = a
    bx, by = b
    dx = bx - ax
    dy = by - ay
    if dx != 0.0 or dy != 0.0:
        t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)
        if t > 1.0:
            ax, ay = bx, by
        elif t > 0.0:
            ax += dx * t
            ay += dy * t
    ex = x - ax
    ey = y - ay
    return ex * ex + ey * ey


def rdp_keep(pts: list[Point], eps: float) -> list[bool]:
    """Iterative Ramer-Douglas-Peucker; returns which vertices survive."""
    n = len(pts)
    keep = [False] * n
    if n == 0:
        return keep
    keep[0] = True
    keep[-1] = True
    sq_eps = eps * eps
    stack = [(0, n - 1)]
    while stack:
        first, last = stack.pop()
        max_dist = 0.0
        idx = first
        a = pts[first]
        b = pts[last]
        for i in range(first + 1, last):
            d = sq_seg_dist(pts[i], a, b)
            if d > max_dist:
                idx = i
                max_dist = d
        if max_dist > sq_eps:
            keep[idx] = True
            stack.append((first, idx))
            stack.append((idx, last))
    return keep


def simplify_m(coords: list[Any], tol_m: float) -> list[Point]:
    """Simplifies [lng, lat(, elevation)] vertices to a tolerance in metres; drops the elevation."""
    if len(coords) <= 2:
        return [(c[0], c[1]) for c in coords]
    kx = 111_320.0 * math.cos(math.radians(coords[0][1]))
    ky = 110_540.0
    keep = rdp_keep([(c[0] * kx, c[1] * ky) for c in coords], tol_m)
    return [(c[0], c[1]) for c, k in zip(coords, keep) if k]


def encode_line(pts: list[Point]) -> list[int]:
    out: list[int] = []
    px = py = 0
    for k, (x, y) in enumerate(pts):
        ix = round(x * SCALE)
        iy = round(y * SCALE)
        if k and ix == px and iy == py:
            continue
        out.append(ix - px)
        out.append(iy - py)
        px, py = ix, iy
    return out


def encode_simplified(coords: list[Any], tol_m: float) -> list[int]:
    """Simplified and encoded line; empty when every vertex rounds to one point (a run under about a metre)."""
    line = encode_line(simplify_m(coords, tol_m))
    if len(line) < 4:
        line = encode_line([(c[0], c[1]) for c in coords])
    return line if len(line) >= 4 else []


def collapses(coords: list[Any]) -> bool:
    """True when encode_simplified() would return nothing."""
    first = (round(coords[0][0] * SCALE), round(coords[0][1] * SCALE))
    return all((round(c[0] * SCALE), round(c[1] * SCALE)) == first for c in coords)


def line_km(coords: list[Any]) -> float:
    total = 0.0
    for a, b in zip(coords, coords[1:]):
        la1, la2 = math.radians(a[1]), math.radians(b[1])
        dla = la2 - la1
        dlo = math.radians(b[0] - a[0])
        h = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo / 2) ** 2
        total += 2 * 6371.0088 * math.asin(min(1.0, math.sqrt(h)))
    return total


def polygons_of(geometry: dict[str, Any]) -> list[list[list[Any]]]:
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    return []


def polygon_centroid(polygons: list[list[list[Any]]]) -> Point:
    """Area-weighted centroid of the outer rings minus the holes (planar, longitude scaled by latitude)."""
    lat0 = polygons[0][0][0][1]
    kx = math.cos(math.radians(lat0))
    area_sum = cx_sum = cy_sum = 0.0
    for polygon in polygons:
        for r, ring in enumerate(polygon):
            a = cx = cy = 0.0
            for p, q in zip(ring, ring[1:]):
                x1, y1, x2, y2 = p[0] * kx, p[1], q[0] * kx, q[1]
                cross = x1 * y2 - x2 * y1
                a += cross
                cx += (x1 + x2) * cross
                cy += (y1 + y2) * cross
            if a == 0.0:
                continue
            sign = (1.0 if r == 0 else -1.0) * (1.0 if a > 0 else -1.0)
            area_sum += sign * a / 2.0
            cx_sum += sign * cx / 6.0
            cy_sum += sign * cy / 6.0
    if area_sum == 0.0:
        ring = polygons[0][0]
        return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    return (cx_sum / area_sum / kx, cy_sum / area_sum)


def distance_km(a: Point, b: Point) -> float:
    return line_km([a, b])


# ---------------------------------------------------------------------------
# Ski areas
# ---------------------------------------------------------------------------

def round_km(km: float) -> float:
    return round(km, 1) if km >= 1 else round(km, 2)


def activity_stats(stats: dict[str, Any], activity: str) -> tuple[float, int] | None:
    entry = stats.get("runs", {}).get("byActivity", {}).get(activity)
    if not entry:
        return None
    by = entry.get("byDifficulty", {})
    return (sum(v.get("lengthInKm") or 0.0 for v in by.values()), sum(v.get("count") or 0 for v in by.values()))


def join_some(values: list[str], limit: int = 3) -> str:
    if len(values) <= limit:
        return " / ".join(values)
    return " / ".join(values[:limit]) + f" +{len(values) - limit} more"


def distinct(values: Iterator[Any]) -> list[str]:
    seen: list[str] = []
    for v in values:
        if v and v not in seen:
            seen.append(v)
    return seen


def load_areas(path: Path) -> list[dict[str, Any]]:
    """Reads every ski area and reduces it to the point, the boundary and the properties the view shows.

    A field the source leaves empty is left out of the properties, never filled in.
    """
    areas: list[dict[str, Any]] = []
    for f in iter_features(path):
        p = f["properties"]
        g = f["geometry"]
        polygons = polygons_of(g)
        point: Point = polygon_centroid(polygons) if polygons else (g["coordinates"][0], g["coordinates"][1])

        props: dict[str, Any] = {}
        if p.get("name"):
            props["name"] = p["name"]
        if p.get("status"):
            props["status"] = p["status"]
        if p.get("activities"):
            props["activities"] = "+".join(sorted(p["activities"]))  # "downhill", "nordic" or "downhill+nordic"

        stats = p.get("statistics") or {}
        if stats.get("minElevation") is not None and stats.get("maxElevation") is not None:
            props["minElev"] = math.floor(stats["minElevation"] + 0.5)  # half up; round() would send 3846.5 to 3846
            props["maxElev"] = math.floor(stats["maxElevation"] + 0.5)
        downhill = activity_stats(stats, "downhill")
        if downhill:
            props["downhillKm"] = round_km(downhill[0])
            props["downhillRuns"] = downhill[1]
        nordic = activity_stats(stats, "nordic")
        if nordic:
            props["nordicKm"] = round_km(nordic[0])
            props["nordicRuns"] = nordic[1]
        lift_types = {k: v.get("count") or 0 for k, v in stats.get("lifts", {}).get("byType", {}).items()}
        if lift_types:
            props["liftTypes"] = ",".join(f"{k}:{n}" for k, n in sorted(lift_types.items(), key=lambda kv: (-kv[1], kv[0])))

        places = [pl.get("localized", {}).get("en", {}) for pl in p.get("places") or []]
        countries = distinct(pl.get("country") for pl in places)
        regions = distinct(pl.get("region") for pl in places)
        localities = distinct(pl.get("locality") for pl in places)
        if countries:
            props["country"] = join_some(countries)
        if regions:
            props["region"] = join_some(regions)
        if len(localities) == 1:
            props["locality"] = localities[0]

        # Link rule: the area's own website when it has one, otherwise its OpenSkiMap page, which the view
        # builds from this id plus the location hash (openskimap.org/?about: "include both the obj query
        # parameter and the location hash. Feature IDs may change over time").
        # Eight of the source's websites are not links (a bare domain, a typo, a name); they are kept as
        # text and the area keeps its id so the link falls back to OpenSkiMap rather than to a guess.
        website = (p.get("websites") or [None])[0]
        if website:
            props["website"] = website
        if not website or not website.startswith(("http://", "https://")):
            props["id"] = p["id"]

        # Durable identifiers ("For a durable join key use the Wikidata ID or the upstream OpenStreetMap
        # or Skimap.org source ID", openskidata.org).
        osm = [str(s["id"]) for s in p.get("sources") or [] if s.get("type") == "openstreetmap"]
        skimap = [str(s["id"]) for s in p.get("sources") or [] if s.get("type") == "skimap.org"]
        if osm:
            props["osm"] = ", ".join(osm[:2]) + (f" +{len(osm) - 2} more" if len(osm) > 2 else "")
        if skimap:
            props["skimap"] = ", ".join(skimap[:2]) + (f" +{len(skimap) - 2} more" if len(skimap) > 2 else "")
        if p.get("wikidataID"):
            props["wikidata"] = p["wikidataID"]

        areas.append(
            {
                "id": p["id"],
                "point": point,
                "polygons": polygons,
                "props": props,
                "downhillKm": downhill[0] if downhill else 0.0,
            }
        )
    return areas


# ---------------------------------------------------------------------------
# Runs bundle
# ---------------------------------------------------------------------------

# Bookmark centres [lng, lat], the same places as `bookmarks` in src/views/ski-atlas/view.ts. Every downhill
# area within BOOKMARK_RADIUS_KM of one is bundled first, so a bookmark never lands on half-drawn resorts.
BOOKMARKS: list[tuple[str, float, float]] = [
    ("AfriSki, Lesotho", 28.722, -28.819),
    ("Oukaïmeden, Morocco", -7.86, 31.19),
    ("Tochal and Dizin, Iran", 51.41, 35.89),
    ("Masikryong, North Korea", 127.251, 39.062),
    ("Gulmarg, Kashmir", 74.354, 34.026),
    ("Oslo, Norway", 10.7, 60.0),
    ("Kiwi Ski Hill, Ross Island", 166.825, -77.821),
]
BOOKMARK_RADIUS_KM = 25.0
CANDIDATE_POOL = 600  # how far down the ranking to simplify runs before the size budget picks the cut
RUNS_BUDGET_BYTES = 2_950_000  # the 3 MB target, with a little room
RUN_TOLERANCE_M = 5.0
LIFT_TOLERANCE_M = 3.0
OUTLINE_TOLERANCE_M = 8.0

RUN_DIFFICULTIES = ["novice", "easy", "intermediate", "advanced", "expert", "freeride", "extreme"]
RUN_COLORS = ["green", "blue", "red", "black", "orange", "grey"]
# The bulk file gives each run a `difficulty` and a regional `difficultyConvention`; the colour the source
# draws it in follows from the two. This table is getRunColorName() in openskidata-format (MIT),
# https://github.com/russellporter/openskidata-format/blob/ddac97d25c6dba38dc3a6e4f1c24aba548b06e45/src/Run.ts
# Anything not listed (a run with no difficulty) is grey.
RUN_COLOR_BY_CONVENTION: dict[str, dict[str, str]] = {
    "europe": {"novice": "green", "easy": "blue", "intermediate": "red", "advanced": "black",
               "expert": "black", "freeride": "orange", "extreme": "orange"},
    "japan": {"novice": "green", "easy": "green", "intermediate": "red", "advanced": "black",
              "expert": "black", "freeride": "orange", "extreme": "orange"},
    "north_america": {"novice": "green", "easy": "green", "intermediate": "blue", "advanced": "black",
                      "expert": "black", "freeride": "orange", "extreme": "orange"},
}
LIFT_TYPES = ["cable_car", "gondola", "chair_lift", "mixed_lift", "drag_lift", "t-bar", "j-bar", "platter",
              "rope_tow", "magic_carpet", "funicular", "railway"]


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def select_bundle(areas: list[dict[str, Any]], lifts_path: Path, runs_path: Path) -> dict[str, Any]:
    """Chooses the areas whose downhill runs and lifts are bundled, and encodes them.

    Order: every downhill area near a bookmark, then the largest areas by the source's downhill run length,
    until the next area would take the file past the size budget. A run or lift shared by several areas is
    stored once. Only operating lifts and downhill runs mapped as lines are kept (runs mapped as polygons, and
    line runs shorter than about a metre, are counted and left out).
    """
    index_of = {a["id"]: i for i, a in enumerate(areas)}
    ranked = sorted((i for i, a in enumerate(areas) if a["downhillKm"] > 0), key=lambda i: (-areas[i]["downhillKm"], i))
    near_bookmark = [
        i for i in ranked
        if any(distance_km(areas[i]["point"], (lng, lat)) <= BOOKMARK_RADIUS_KM for _, lng, lat in BOOKMARKS)
    ]
    order = near_bookmark + [i for i in ranked[:CANDIDATE_POOL] if i not in set(near_bookmark)]
    candidates = set(order)

    # --- lifts -------------------------------------------------------------
    lifts: list[dict[str, Any]] = []
    lifts_of: dict[int, list[int]] = {i: [] for i in candidates}
    n_lifts = n_lift_unresolved = 0
    for f in iter_features(lifts_path):
        n_lifts += 1
        p = f["properties"]
        ids = [a["properties"]["id"] for a in p.get("skiAreas") or []]
        n_lift_unresolved += sum(1 for x in ids if x not in index_of)
        idxs = sorted(index_of[x] for x in ids if x in index_of)
        if p.get("status") != "operating" or f["geometry"]["type"] != "LineString" or not candidates.intersection(idxs):
            continue
        line = encode_simplified(f["geometry"]["coordinates"], LIFT_TOLERANCE_M)
        if not line:
            continue
        lift_type = LIFT_TYPES.index(p["liftType"]) if p.get("liftType") in LIFT_TYPES else None
        entry = dumps([idxs, p.get("name") or 0, lift_type, line])
        for i in candidates.intersection(idxs):
            lifts_of[i].append(len(lifts))
        lifts.append({"json": entry, "km": line_km(f["geometry"]["coordinates"])})

    # --- runs --------------------------------------------------------------
    runs: list[dict[str, Any]] = []
    runs_of: dict[int, list[int]] = {i: [] for i in candidates}
    line_runs_total: dict[int, int] = {}
    n_runs = n_run_unresolved = n_downhill_lines = n_downhill_polygons = n_downhill_points = 0
    downhill_line_km = 0.0
    for f in iter_features(runs_path):
        n_runs += 1
        p = f["properties"]
        if "downhill" not in (p.get("uses") or []):
            continue
        if f["geometry"]["type"] != "LineString":
            n_downhill_polygons += 1
            continue
        coords = f["geometry"]["coordinates"]
        if collapses(coords):
            n_downhill_points += 1
            continue
        n_downhill_lines += 1
        km = line_km(coords)
        downhill_line_km += km
        ids = [a["properties"]["id"] for a in p.get("skiAreas") or []]
        n_run_unresolved += sum(1 for x in ids if x not in index_of)
        idxs = sorted(index_of[x] for x in ids if x in index_of)
        for i in idxs:
            line_runs_total[i] = line_runs_total.get(i, 0) + 1
        if not candidates.intersection(idxs):
            continue
        line = encode_simplified(coords, RUN_TOLERANCE_M)
        difficulty = p.get("difficulty")
        color = RUN_COLOR_BY_CONVENTION.get(p.get("difficultyConvention") or "", {}).get(difficulty or "", "grey")
        entry = dumps([
            idxs,
            p.get("name") or 0,
            RUN_DIFFICULTIES.index(difficulty) if difficulty in RUN_DIFFICULTIES else None,
            RUN_COLORS.index(color),
            line,
        ])
        for i in candidates.intersection(idxs):
            runs_of[i].append(len(runs))
        runs.append({"json": entry, "km": km, "areas": idxs})

    if n_run_unresolved or n_lift_unresolved:
        raise SystemExit(
            f"{n_run_unresolved} run and {n_lift_unresolved} lift references name a ski area that is not in "
            "ski_areas.geojson: the raw files come from different daily builds. Run again tomorrow."
        )

    # --- fill the file -----------------------------------------------------
    def size_of(entries: list[dict[str, Any]], picked: list[int]) -> int:
        return sum(len(entries[k]["json"].encode("utf-8")) + 1 for k in picked)

    used = 2_000  # header
    run_in: set[int] = set()
    lift_in: set[int] = set()
    chosen: list[int] = []
    for i in order:
        new_runs = [k for k in runs_of[i] if k not in run_in]
        new_lifts = [k for k in lifts_of[i] if k not in lift_in]
        cost = size_of(runs, new_runs) + size_of(lifts, new_lifts)
        if used + cost > RUNS_BUDGET_BYTES:
            break
        used += cost
        run_in.update(new_runs)
        lift_in.update(new_lifts)
        chosen.append(i)
    if len(chosen) == len(order):
        raise SystemExit("the size budget did not bind: raise CANDIDATE_POOL so the cut is set by the budget")

    # An area counts as bundled when every downhill line run the source gives it is in the file. That holds
    # for each chosen area and for the smaller areas that sit wholly inside a chosen one.
    bundled_runs: dict[int, int] = {}
    for k in run_in:
        for i in runs[k]["areas"]:
            bundled_runs[i] = bundled_runs.get(i, 0) + 1
    complete = sorted(i for i, n in bundled_runs.items() if n == line_runs_total.get(i))
    missing = [i for i in chosen if runs_of[i] and i not in complete]
    if missing:
        raise SystemExit(f"chosen areas are not complete in the bundle: {missing[:5]}")

    return {
        "runs": [runs[k]["json"] for k in sorted(run_in)],
        "lifts": [lifts[k]["json"] for k in sorted(lift_in)],
        "runKm": sum(runs[k]["km"] for k in run_in),
        "liftKm": sum(lifts[k]["km"] for k in lift_in),
        "chosen": chosen,
        "nearBookmark": [i for i in near_bookmark if i in set(chosen)],
        "complete": complete,
        "counts": {
            "runsInSource": n_runs,
            "liftsInSource": n_lifts,
            "downhillLineRunsInSource": n_downhill_lines,
            "downhillPolygonRunsLeftOut": n_downhill_polygons,
            "downhillRunsUnderAMetreLeftOut": n_downhill_points,
            "downhillLineKmInSource": round(downhill_line_km, 1),
        },
    }


# ---------------------------------------------------------------------------
# Outputs
# ---------------------------------------------------------------------------

ATTRIBUTION = (
    "Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, "
    "Who's On First, © Mapterhorn"
)


def provenance(meta: dict[str, Any], retrieved: str) -> dict[str, Any]:
    return {
        "source": "OpenSkiData, https://openskidata.org",
        "license": "ODbL-1.0 (share-alike), https://opendatacommons.org/licenses/odbl/",
        "attribution": ATTRIBUTION,
        "retrieved": retrieved,
        "build": meta["run"]["finishedAt"],
    }


def build_ski_runs(areas: list[dict[str, Any]], bundle: dict[str, Any], header: dict[str, Any]) -> None:
    """public/data/ski-runs.json: downhill runs and operating lifts of the bundled areas."""
    head = dict(header)
    head.update(
        {
            "scale": SCALE,
            "encoding": ENCODING_NOTE,
            "selection": (
                f"Downhill runs mapped as lines, and operating lifts, for {len(bundle['chosen'])} ski areas: "
                f"the {len(bundle['nearBookmark'])} downhill areas within {BOOKMARK_RADIUS_KM:.0f} km of a bookmark, "
                "then the largest areas by the source's downhill run length until the file reached 3 MB. "
                f"{len(bundle['complete'])} areas are complete in this file, counting the smaller areas inside a chosen one."
            ),
            "areas": bundle["complete"],
            "difficulties": RUN_DIFFICULTIES,
            "colors": RUN_COLORS,
            "liftTypes": LIFT_TYPES,
            "runFields": ["areas", "name (0 = none)", "difficulty (index, null = none)", "color (index)", "line"],
            "liftFields": ["areas", "name (0 = none)", "liftType (index, null = none)", "line"],
            "runKm": round(bundle["runKm"], 1),
            "liftKm": round(bundle["liftKm"], 1),
        }
    )
    text = dumps(head)[:-1] + ',"runs":[' + ",".join(bundle["runs"]) + '],"lifts":[' + ",".join(bundle["lifts"]) + "]}"
    json.loads(text)  # the hand-joined text must still be valid JSON
    path = OUT / "ski-runs.json"
    path.write_text(text, encoding="utf-8")
    print(
        f"  ✓ {path.relative_to(ROOT)} ({len(bundle['runs']):,} runs, {len(bundle['lifts']):,} lifts, "
        f"{path.stat().st_size / 1024:.1f} KB)"
    )


def build_ski_area_outlines(areas: list[dict[str, Any]], header: dict[str, Any]) -> int:
    """public/data/ski-area-outlines.json: the boundary of every area the source maps as a polygon."""
    outlines = []
    for i, area in enumerate(areas):
        if not area["polygons"]:
            continue
        encoded = []
        for polygon in area["polygons"]:
            rings = []
            for ring in polygon:
                simple = simplify_m(ring, OUTLINE_TOLERANCE_M)
                line = encode_line(simple if len(simple) >= 4 else [(c[0], c[1]) for c in ring])
                if len(line) >= 8:
                    rings.append(line)
            if rings:
                encoded.append(rings)
        if encoded:
            outlines.append([i, encoded])
    head = dict(header)
    head.update(
        {
            "scale": SCALE,
            "encoding": ENCODING_NOTE,
            "fields": ["area (index into ski-areas.json features)", "polygons: [[outer ring, hole, ...], ...]"],
            "outlines": outlines,
        }
    )
    write_json(OUT / "ski-area-outlines.json", head, len(outlines), "outlines")
    return len(outlines)


AREA_STATUSES = ["operating", "abandoned", "disused", "proposed", "never_opened"]
AREA_ACTIVITIES = ["downhill", "nordic", "downhill+nordic"]
# Row layout of ski-areas.json, most often filled first so that trailing empty fields can be cut off a row.
AREA_FIELDS = [
    "lng", "lat", "place", "activities", "status", "minElev", "maxElev", "name", "id", "website",
    "nordicKm", "nordicRuns", "skimap", "liftTypes", "downhillKm", "downhillRuns", "osm", "locality",
    "outline", "wikidata", "runs",
]
AREA_FIELD_NOTES = {
    "lng": "longitude of the area's point, or of the centroid of its boundary polygon",
    "lat": "latitude, same",
    "place": "index into `places`: [country, region] from the source's `places` (English names)",
    "activities": "index into `activities`",
    "status": "index into `statuses`",
    "minElev": "statistics.minElevation, metres",
    "maxElev": "statistics.maxElevation, metres",
    "name": "name, as the source joins its languages",
    "id": "OpenSkiData feature id, kept only for areas without a linkable website (it changes between builds)",
    "website": "first entry of `websites`",
    "nordicKm": "summed statistics.runs.byActivity.nordic lengthInKm",
    "nordicRuns": "summed nordic run count",
    "skimap": "Skimap.org source id(s)",
    "liftTypes": "statistics.lifts.byType as type:count, most numerous first",
    "downhillKm": "summed statistics.runs.byActivity.downhill lengthInKm",
    "downhillRuns": "summed downhill run count",
    "osm": "OpenStreetMap source id(s)",
    "locality": "locality, when the area lies in exactly one",
    "outline": "1 when ski-area-outlines.json holds this area's boundary",
    "wikidata": "wikidataID",
    "runs": "1 when ski-runs.json holds every downhill line run of this area",
}


def build_ski_areas(areas: list[dict[str, Any]], outlined: set[int], bundled: set[int], header: dict[str, Any]) -> None:
    """public/data/ski-areas.json: one row per ski area, in source order.

    Rows instead of GeoJSON features because the same fields as GeoJSON come to 4.3 MB; the view turns each
    row into a point feature. A field the source leaves empty is null, or cut off the end of the row.
    """
    statuses = list(AREA_STATUSES)  # a status or activity mix the source adds later is appended, not dropped
    activities = list(AREA_ACTIVITIES)
    places: list[list[str | None]] = []
    place_index: dict[tuple[str | None, str | None], int] = {}
    rows = []
    for i, area in enumerate(areas):
        props = area["props"]
        place = (props.get("country"), props.get("region"))
        if place != (None, None) and place not in place_index:
            place_index[place] = len(places)
            places.append(list(place))
        values: dict[str, Any] = dict(props)
        values["lng"] = round(area["point"][0], 4)
        values["lat"] = round(area["point"][1], 4)
        values["place"] = place_index.get(place)
        for key, table in (("status", statuses), ("activities", activities)):
            if key in props and props[key] not in table:
                table.append(props[key])
            values[key] = table.index(props[key]) if key in props else None
        values["outline"] = 1 if i in outlined else None
        values["runs"] = 1 if i in bundled else None
        row = [values.get(field) for field in AREA_FIELDS]
        while row[-1] is None:
            row.pop()
        rows.append(row)
    head = dict(header)
    head.update(
        {
            "counts": {"areas": len(rows), "outlines": len(outlined), "bundledRuns": len(bundled)},
            "fields": AREA_FIELDS,
            "fieldNotes": AREA_FIELD_NOTES,
            "statuses": statuses,
            "activities": activities,
            "places": places,
            "rows": rows,
        }
    )
    write_json(OUT / "ski-areas.json", head, len(rows), "areas")


def main() -> None:
    cached_only = "--cached" in sys.argv[1:]
    print("Ski Atlas pipeline")
    meta_path = fetch_raw("metadata.json", f"{BASE}/metadata.json", cached_only)
    paths = {name: fetch_raw(name, f"{BASE}/geojson/{name}", cached_only)
             for name in ("ski_areas.geojson", "lifts.geojson", "runs.geojson")}
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    retrieved = time.strftime("%Y-%m-%d", time.gmtime(paths["ski_areas.geojson"].stat().st_mtime))
    header = provenance(meta, retrieved)

    areas = load_areas(paths["ski_areas.geojson"])
    print(f"  · {len(areas):,} ski areas read")
    bundle = select_bundle(areas, paths["lifts.geojson"], paths["runs.geojson"])
    counts = bundle["counts"]
    print(f"  · {counts['runsInSource']:,} runs and {counts['liftsInSource']:,} lifts streamed")

    expected = meta["counts"]
    found = {"skiAreas": len(areas), "runs": counts["runsInSource"], "lifts": counts["liftsInSource"]}
    wanted = {"skiAreas": expected["skiAreas"]["total"], "runs": expected["runs"], "lifts": expected["lifts"]}
    if found != wanted:
        raise SystemExit(f"feature counts {found} do not match metadata.json {wanted}: the raw files are from different builds")

    # All three files are written together: outlines and runs point at areas by their index in this run.
    n_outlines = build_ski_area_outlines(areas, header)
    build_ski_runs(areas, bundle, header)
    outlined = {i for i, a in enumerate(areas) if a["polygons"]}
    if n_outlines != len(outlined):
        raise SystemExit(f"{len(outlined) - n_outlines} polygon areas lost their outline in simplification")
    build_ski_areas(areas, outlined, set(bundle["complete"]), header)

    total_km = meta["totals"]["runLengthKm"]
    print(
        f"  · bundled: {len(bundle['chosen'])} chosen areas ({len(bundle['nearBookmark'])} near bookmarks), "
        f"{len(bundle['complete'])} complete areas, {bundle['runKm']:,.0f} km of downhill runs "
        f"= {100 * bundle['runKm'] / total_km:.1f}% of the source's {total_km:,.1f} km of runs of every kind "
        f"({100 * bundle['runKm'] / counts['downhillLineKmInSource']:.1f}% of its {counts['downhillLineKmInSource']:,.0f} km of downhill line runs); "
        f"{counts['downhillPolygonRunsLeftOut']:,} downhill runs mapped as polygons and "
        f"{counts['downhillRunsUnderAMetreLeftOut']:,} under a metre long left out"
    )
    smallest = areas[bundle["chosen"][-1]]
    print(f"  · smallest ranked area bundled: {smallest['props'].get('name')} ({smallest['downhillKm']:.1f} km)")


if __name__ == "__main__":
    main()
