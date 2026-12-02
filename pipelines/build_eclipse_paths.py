#!/usr/bin/env python3
"""
Reproducible data pipeline for the `eclipse-paths` view — A Century of Solar Eclipse Paths:
  1. public/data/eclipse-paths.geojson   (288 features: one ribbon polygon and one central line for each of the
                                          144 total, annular and hybrid solar eclipses of 2001–2100 that have a
                                          path table)

Run from the repo root:
    python3 pipelines/build_eclipse_paths.py

Source (retrieved 2026-12-02)
  NASA Eclipse Web Site, Fred Espenak, NASA's Goddard Space Flight Center
    Catalog:      https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html
                  224 solar eclipses (77 partial, 72 annular, 68 total, 7 hybrid), one fixed-width row each.
    Catalog key:  https://eclipse.gsfc.nasa.gov/SEcat5/SEcatkey.html
    Path tables:  the 144 `SEpath` links of the catalog, such as
                  https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html
                  (`SEpath2001/` holds 2001–2050 at 120-second intervals, `SEpath2051/` holds 2051–2100 at
                  60-second intervals). 19,255 table rows in all.
    Licence:      https://eclipse.gsfc.nasa.gov/SEpubs/copyright.html — "NASA material is not protected by
                  copyright unless noted", with a requested credit:
                  "Eclipse predictions courtesy of Fred Espenak, NASA/Goddard Space Flight Center, from
                  eclipse.gsfc.nasa.gov". The view carries it in its legend and its `source`.

  The tables are fetched one after another with a pause and cached in pipelines/raw/eclipse-paths/ (4 MB),
  so a re-run fetches nothing.

What the source gives
  - Per catalog row: catalog number, date, Dynamical Time of greatest eclipse, ΔT, Saros, type, gamma,
    magnitude, latitude and longitude of greatest eclipse (whole degrees), Sun altitude, path width, duration.
  - Per path-table row: Universal Time, northern limit, southern limit, central line (degrees and minutes to
    0.1′, WGS 84), Moon/Sun diameter ratio, Sun altitude and azimuth, path width, duration on the central line.
    The first and last rows are `Limits`: the points where each of the three curves begins and ends.
  - Three eclipses of the 140 annular and total ones are non-central (the shadow axis misses Earth), so the
    catalog links no path table for them. They are listed in `meta.noPathTable` and not drawn.

Geometry rules
  - A ribbon is the northern limit, then the southern limit run backwards, closed at each end through the
    central line's end point (the three `Limits` points lie along the sunrise or sunset line). A dash in a
    limit column means the limit is off the Earth at that minute: the limit is joined across it.
  - 2003 May 31 and 2044 Feb 28 are central eclipses with one limit: their two limit columns begin at one
    point and end at one point, so the ribbon is closed by those and takes no cap from the central line.
  - In the seven hybrid tables the two limit columns cross where the path changes between annular and
    total (the path narrows to nothing there; at one change in 2067 Dec 06 both columns print the same
    point). The ribbon is cut at each such point into separate polygons, so a hybrid is a chain of two or
    three lobes that meet in a point.
  - Every edge is cut into great-circle steps short enough that a straight map segment stays within 1 km of
    the great circle (2° at most). Mid-path the table's points lie about 60 km apart, but at a path's two
    ends up to 1,374 km (2030 Jun 01, southern limit), so the edge there is a great-circle chord between
    them, not the true curve.
  - A ring whose longitude winds once around the globe encloses a pole and is closed through it. Rings are
    then split at the antimeridian.
  - Web Mercator tiles end at 85.05° latitude. Ribbons are cut at 85°; beyond it the map can only draw a wedge
    that reaches the pole, so a wedge is added over each run of meridians where the ribbon covers more than
    half of the meridian between 85° and the pole. Central lines stop at 85°.
  - Coordinates are rounded to 3 decimals (the source's 0.1′ is 0.0017°).
  - One table row is malformed: 2009 Jul 22 at 04:04 UT prints a dash for the northern limit's latitude beside
    a longitude. That point is left out and the limit runs from the 04:02 point to the 04:06 point.
  - The point of greatest eclipse is the central line at the catalog's instant (Dynamical Time minus ΔT),
    interpolated along the great circle between the two table rows on either side of it.
"""

from __future__ import annotations

import html
import json
import math
import re
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
RAW = ROOT / "pipelines" / "raw" / "eclipse-paths"

UA = "map-pipeline/1.0"
RETRIEVED = "2026-12-02"
BASE = "https://eclipse.gsfc.nasa.gov/"
CATALOG_URL = BASE + "SEcat5/SE2001-2100.html"
CATALOG_KEY_URL = BASE + "SEcat5/SEcatkey.html"
LICENCE_URL = BASE + "SEpubs/copyright.html"
CREDIT = "Eclipse predictions courtesy of Fred Espenak, NASA/Goddard Space Flight Center, from eclipse.gsfc.nasa.gov"
FETCH_PAUSE_S = 1.0

MONTHS = {m: i + 1 for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split())}
TYPE_NAMES = {"P": "partial", "A": "annular", "T": "total", "H": "hybrid"}

EARTH_RADIUS_KM = 6371.0
CHORD_TOLERANCE_KM = 1.0  # a straight map segment may stray this far from the great circle
MAX_STEP_DEG = 2.0
MIN_STEP_DEG = 0.5
MAP_MAX_LAT = 85.0  # ribbons and central lines are cut here, just inside Web Mercator's 85.0511°
CAP_SAMPLE_DEG = 0.5  # meridian spacing used to decide where a polar wedge is drawn

LngLat = tuple[float, float]
Vec = tuple[float, float, float]


# ── Fetch and write helpers ──────────────────────────────────────────────────


def fetch_text(url: str, timeout: int = 60) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def fetch_cached(url: str) -> str:
    """One page of the eclipse site, from pipelines/raw/eclipse-paths/ when it is already there."""
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / url.rsplit("/", 1)[-1]
    if path.exists() and path.stat().st_size > 0:
        return path.read_text(encoding="utf-8", errors="replace")
    text = fetch_text(url)
    path.write_text(text, encoding="utf-8")
    print(f"  ↓ {url}")
    time.sleep(FETCH_PAUSE_S)
    return text


def write_geojson(path: Path, features: list[dict[str, Any]], meta: dict[str, Any] | None = None) -> None:
    fc: dict[str, Any] = {"type": "FeatureCollection"}
    if meta is not None:
        fc["meta"] = meta
    fc["features"] = features
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def strip_tags(markup: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", markup))


# ── Catalog ──────────────────────────────────────────────────────────────────

CATALOG_ROW = re.compile(
    r"^(?P<cat>\d{5})\s+(?P<year>\d{4}) (?P<mon>[A-Z][a-z]{2}) (?P<day>\d{2})\s+(?P<td>\d{2}:\d{2}:\d{2})"
    r"\s+(?P<dt>-?\d+)\s+(?P<luna>-?\d+)\s+(?P<saros>\d+)\s+(?P<type>[PATH])(?P<mod>\S?)\s+(?P<qle>\S{2})"
    r"\s+(?P<gamma>-?\d\.\d{4})\s+(?P<mag>\d\.\d{4})\s+(?P<lat>\d{1,2})(?P<ns>[NS])\s+(?P<lng>\d{1,3})(?P<ew>[EW])"
    r"\s+(?P<alt>\d{1,2})(?:\s+(?P<width>\d+|-)\s+(?P<dm>\d{2})m(?P<ds>\d{2})s)?\s*$"
)
PATH_LINK = re.compile(r'href="\.\./(SEpath/SEpath\d{4}/SE\d{4}[A-Z][a-z]{2}\d{2}[ATH]path\.html)"')


def load_catalog() -> tuple[list[dict[str, Any]], dict[str, int]]:
    """The 224 catalog rows, and the catalog's own count of each eclipse type."""
    page = fetch_cached(CATALOG_URL)

    stated: dict[str, int] = {}
    stats = re.search(r"Solar Eclipses:\s+2001 -\s+2100</td>(.*?)</table>", page, flags=re.S)
    if not stats:
        raise RuntimeError("catalog statistics table not found")
    for name, count in re.findall(r"<td>([A-Za-z ]+)</td><td>[^<]*</td><td>\s*(\d+)</td>", stats.group(1)):
        stated[name.strip()] = int(count)

    rows: list[dict[str, Any]] = []
    for line in page.splitlines():
        m = CATALOG_ROW.match(strip_tags(line))
        if not m:
            continue
        link = PATH_LINK.search(line)
        row: dict[str, Any] = {
            "cat": m["cat"],
            "date": f"{m['year']}-{MONTHS[m['mon']]:02d}-{m['day']}",
            "year": int(m["year"]),
            "td": m["td"],
            "dT": int(m["dt"]),
            "saros": int(m["saros"]),
            "type": m["type"],
            "typeCode": m["type"] + m["mod"],
            "gamma": float(m["gamma"]),
            "mag": float(m["mag"]),
            "geLat": int(m["lat"]) * (1 if m["ns"] == "N" else -1),
            "geLng": int(m["lng"]) * (1 if m["ew"] == "E" else -1),
            "sunAlt": int(m["alt"]),
            "pathUrl": BASE + link.group(1) if link else None,
        }
        if m["width"] and m["width"] != "-":
            row["widthKm"] = int(m["width"])
        if m["dm"]:
            row["durS"] = int(m["dm"]) * 60 + int(m["ds"])
        rows.append(row)
    return rows, stated


# ── Path tables ──────────────────────────────────────────────────────────────

_LAT = r"(?:(\d{1,2}) (\d{2}\.\d)([NS])|-)"
_LNG = r"(?:(\d{3}) (\d{2}\.\d)([EW])|-)"
_PAIR = _LAT + r"\s+" + _LNG
TABLE_ROW = re.compile(
    r"^\s*(Limits|\d{2}:\d{2})\s+" + _PAIR + r"\s+" + _PAIR + r"\s+" + _PAIR + r"\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$"
)
ROW_LIKE = re.compile(r"^\s*(Limits|\d{2}:\d{2})\s")
DURATION = re.compile(r"^(\d{2})m(\d{2}\.\d)s$")


def parse_pair(g: tuple[str | None, ...]) -> tuple[LngLat | None, bool]:
    """A latitude/longitude pair in degrees and minutes. Second value: True when only half of it is printed."""
    has_lat, has_lng = g[0] is not None, g[3] is not None
    if not (has_lat and has_lng):
        return None, has_lat != has_lng
    lat = int(g[0]) + float(g[1]) / 60.0  # type: ignore[arg-type]
    lng = int(g[3]) + float(g[4]) / 60.0  # type: ignore[arg-type]
    return (-lng if g[5] == "W" else lng, -lat if g[2] == "S" else lat), False


def parse_path_table(page: str, expect_title: str) -> dict[str, Any]:
    title = " ".join(strip_tags(re.search(r"<title>(.*?)</title>", page, flags=re.S).group(1)).split())  # type: ignore[union-attr]
    if title != expect_title:
        raise RuntimeError(f"path table is titled {title!r}, expected {expect_title!r}")
    interval = re.search(r"(\d+)-second intervals", page)
    block = re.search(r"<pre>(.*?)</pre>", page, flags=re.S)
    if not interval or not block:
        raise RuntimeError(f"{expect_title}: table or interval not found")

    stations: list[dict[str, Any]] = []
    half_pairs = 0
    for line in strip_tags(block.group(1)).splitlines():
        if not ROW_LIKE.match(line):
            continue
        m = TABLE_ROW.match(line)
        if not m:
            raise RuntimeError(f"{expect_title}: unreadable row {line!r}")
        g = m.groups()
        station: dict[str, Any] = {"t": None if g[0] == "Limits" else int(g[0][:2]) * 60 + int(g[0][3:])}
        for key, at in (("n", 1), ("s", 7), ("c", 13)):
            station[key], half = parse_pair(g[at : at + 6])
            half_pairs += half
        ratio, alt, _azm, width, dur = g[19:24]
        if station["c"] is not None and station["t"] is not None:
            d = DURATION.match(dur)
            if not d:
                raise RuntimeError(f"{expect_title}: unreadable duration in {line!r}")
            station["ratio"] = float(ratio)
            station["alt"] = int(alt)
            station["widthKm"] = int(width)
            station["durS"] = round(int(d.group(1)) * 60 + float(d.group(2)), 1)
        stations.append(station)

    if len(stations) < 4 or stations[0]["t"] is not None or stations[-1]["t"] is not None:
        raise RuntimeError(f"{expect_title}: table does not begin and end with a Limits row")
    if any(s["t"] is None for s in stations[1:-1]):
        raise RuntimeError(f"{expect_title}: Limits row inside the table")
    for end in (stations[0], stations[-1]):
        if end["n"] is None or end["s"] is None or end["c"] is None:
            raise RuntimeError(f"{expect_title}: a Limits row lacks a point")
    return {"interval": int(interval.group(1)), "stations": stations, "halfPairs": half_pairs}


# ── Sphere geometry ──────────────────────────────────────────────────────────


def to_vec(p: LngLat) -> Vec:
    lng, lat = math.radians(p[0]), math.radians(p[1])
    return (math.cos(lat) * math.cos(lng), math.cos(lat) * math.sin(lng), math.sin(lat))


def to_lnglat(v: Vec) -> LngLat:
    norm = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (math.degrees(math.atan2(v[1], v[0])), math.degrees(math.asin(max(-1.0, min(1.0, v[2] / norm)))))


def arc_deg(a: LngLat, b: LngLat) -> float:
    va, vb = to_vec(a), to_vec(b)
    cx = va[1] * vb[2] - va[2] * vb[1]
    cy = va[2] * vb[0] - va[0] * vb[2]
    cz = va[0] * vb[1] - va[1] * vb[0]
    dot = va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]
    return math.degrees(math.atan2(math.sqrt(cx * cx + cy * cy + cz * cz), dot))


def slerp(a: LngLat, b: LngLat, t: float) -> LngLat:
    va, vb = to_vec(a), to_vec(b)
    omega = math.radians(arc_deg(a, b))
    if omega < 1e-12:
        return a
    ka = math.sin((1.0 - t) * omega) / math.sin(omega)
    kb = math.sin(t * omega) / math.sin(omega)
    return to_lnglat((ka * va[0] + kb * vb[0], ka * va[1] + kb * vb[1], ka * va[2] + kb * vb[2]))


def _cross(u: Vec, v: Vec) -> Vec:
    return (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])


def _dot(u: Vec, v: Vec) -> float:
    return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]


def arc_crossing(a: LngLat, b: LngLat, c: LngLat, d: LngLat) -> LngLat | None:
    """The point where great-circle arc a–b crosses arc c–d strictly inside both, if there is one."""
    va, vb, vc, vd = to_vec(a), to_vec(b), to_vec(c), to_vec(d)
    n1, n2 = _cross(va, vb), _cross(vc, vd)
    p = _cross(n1, n2)
    norm = math.sqrt(_dot(p, p))
    if norm < 1e-15:
        return None
    for sign in (1.0, -1.0):
        q = (sign * p[0] / norm, sign * p[1] / norm, sign * p[2] / norm)
        if (
            _dot(_cross(va, q), n1) > 0
            and _dot(_cross(q, vb), n1) > 0
            and _dot(_cross(vc, q), n2) > 0
            and _dot(_cross(q, vd), n2) > 0
        ):
            return to_lnglat(q)
    return None


def step_deg(a: LngLat, b: LngLat, arc: float) -> float:
    """Longest great-circle step whose straight map segment stays within the tolerance of the arc.

    Between two points on one parallel a map segment follows the parallel, which leaves the great circle
    by step² · tan(latitude) / 8. The arc lies no further poleward than its higher end plus half its length.
    """
    lat = min(MAP_MAX_LAT + 1.0, max(abs(a[1]), abs(b[1])) + arc / 2.0)
    tol = CHORD_TOLERANCE_KM / EARTH_RADIUS_KM
    step = math.degrees(math.sqrt(8.0 * tol / max(math.tan(math.radians(lat)), 1e-9)))
    return max(MIN_STEP_DEG, min(MAX_STEP_DEG, step))


def densify(points: list[LngLat], closed: bool) -> list[LngLat]:
    """The same polyline with great-circle points added on every edge longer than its allowed step."""
    out: list[LngLat] = []
    count = len(points)
    for i in range(count if closed else count - 1):
        a, b = points[i], points[(i + 1) % count]
        out.append(a)
        arc = arc_deg(a, b)
        pieces = math.ceil(arc / step_deg(a, b, arc) - 1e-9)
        for k in range(1, pieces):
            out.append(slerp(a, b, k / pieces))
    if not closed:
        out.append(points[-1])
    return out


def unwrap(points: list[LngLat]) -> list[list[float]]:
    """Longitudes made continuous: each step takes the short way round, as a great-circle arc does."""
    out = [[points[0][0], points[0][1]]]
    for p in points[1:]:
        delta = (p[0] - out[-1][0] + 180.0) % 360.0 - 180.0
        out.append([out[-1][0] + delta, p[1]])
    return out


def dedupe(points: list[Any], closed: bool) -> list[Any]:
    out: list[Any] = []
    for p in points:
        if not out or p != out[-1]:
            out.append(p)
    if closed and len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def ring_area(ring: list[list[float]]) -> float:
    area = 0.0
    for i, a in enumerate(ring):
        b = ring[(i + 1) % len(ring)]
        area += a[0] * b[1] - b[0] * a[1]
    return area / 2.0


# ── Planar cuts (longitude/latitude plane, after unwrapping) ─────────────────


def cut_ring(ring: list[list[float]], axis: int, bound: float, keep_low: bool) -> list[list[list[float]]]:
    """The parts of a simple ring on one side of the line `coordinate[axis] = bound`, as simple rings.

    The ring's crossings of the line, sorted along it, bound the stretches of the line inside the ring in
    pairs. Each kept chain leaves the line at one crossing and the walk resumes at that crossing's partner.
    """
    other = 1 - axis

    def inside(p: list[float]) -> bool:
        return p[axis] <= bound if keep_low else p[axis] >= bound

    def crossing(a: list[float], b: list[float]) -> list[float]:
        t = (bound - a[axis]) / (b[axis] - a[axis])
        p = [0.0, 0.0]
        p[axis] = bound
        p[other] = a[other] + t * (b[other] - a[other])
        return p

    flags = [inside(p) for p in ring]
    if all(flags):
        return [ring]
    if not any(flags):
        return []

    count = len(ring)
    start = flags.index(False)
    chains: list[list[list[float]]] = []
    current: list[list[float]] = []
    for k in range(1, count + 1):
        i = (start + k) % count
        prev = (i - 1) % count
        if flags[i] and not flags[prev]:
            current = [crossing(ring[prev], ring[i]), ring[i]]
        elif flags[i]:
            current.append(ring[i])
        elif flags[prev]:
            current.append(crossing(ring[prev], ring[i]))
            chain = dedupe(current, closed=False)
            if len(chain) > 1:  # a single point is a touch from outside
                chains.append(chain)

    ends: list[tuple[float, int, int]] = []  # position along the line, 0 = entry / 1 = exit, chain
    for j, chain in enumerate(chains):
        ends.append((chain[0][other], 0, j))
        ends.append((chain[-1][other], 1, j))
    ends.sort()
    partner: dict[tuple[int, int], tuple[int, int]] = {}
    for k in range(0, len(ends), 2):
        (_, kind_a, chain_a), (_, kind_b, chain_b) = ends[k], ends[k + 1]
        if kind_a == kind_b:
            raise RuntimeError("ring crosses the cut line twice in the same direction: it is not simple")
        partner[(kind_a, chain_a)] = (kind_b, chain_b)
        partner[(kind_b, chain_b)] = (kind_a, chain_a)

    rings: list[list[list[float]]] = []
    used: set[int] = set()
    for j in range(len(chains)):
        if j in used:
            continue
        out: list[list[float]] = []
        k = j
        while k not in used:
            used.add(k)
            out.extend(chains[k])
            k = partner[(1, k)][1]
        out = dedupe(out, closed=True)
        if len(out) >= 3 and abs(ring_area(out)) > 1e-9:
            rings.append(out)
    return rings


def split_at_antimeridian(ring: list[list[float]]) -> list[list[list[float]]]:
    """An unwrapped ring as rings that each lie within −180…180."""
    lo = min(p[0] for p in ring)
    hi = max(p[0] for p in ring)
    out: list[list[list[float]]] = []
    for k in range(math.floor((lo + 180.0) / 360.0), math.floor((hi + 180.0) / 360.0) + 1):
        west, east = -180.0 + 360.0 * k, 180.0 + 360.0 * k
        for part in cut_ring(ring, 0, west, keep_low=False):
            for piece in cut_ring(part, 0, east, keep_low=True):
                out.append([[p[0] - 360.0 * k, p[1]] for p in piece])
    return out


def meridian_cover(rings: list[list[list[float]]], lng: float, lat_from: float, lat_to: float) -> float:
    """Length of the meridian `lng` between two latitudes that lies inside the rings."""
    hits: list[float] = []
    for ring in rings:
        for i, a in enumerate(ring):
            b = ring[(i + 1) % len(ring)]
            if (a[0] <= lng) != (b[0] <= lng):
                hits.append(a[1] + (lng - a[0]) / (b[0] - a[0]) * (b[1] - a[1]))
    hits.sort()
    covered = 0.0
    for k in range(0, len(hits) - 1, 2):
        covered += max(0.0, min(hits[k + 1], lat_to) - max(hits[k], lat_from))
    return covered


def polar_wedges(rings: list[list[list[float]]], north: bool) -> list[list[list[float]]]:
    """Rectangles from the map's last parallel to a pole, over the meridians the rings mostly cover there."""
    sign = 1.0 if north else -1.0
    if not any(sign * p[1] > MAP_MAX_LAT for ring in rings for p in ring):
        return []
    flipped = rings if north else [[[p[0], -p[1]] for p in ring] for ring in rings]
    half = (90.0 - MAP_MAX_LAT) / 2.0
    steps = round(360.0 / CAP_SAMPLE_DEG)
    covered = [
        meridian_cover(flipped, -180.0 + (k + 0.5) * CAP_SAMPLE_DEG, MAP_MAX_LAT, 90.0) > half for k in range(steps)
    ]
    wedges: list[list[list[float]]] = []
    k = 0
    while k < steps:
        if not covered[k]:
            k += 1
            continue
        first = k
        while k < steps and covered[k]:
            k += 1
        west, east = -180.0 + first * CAP_SAMPLE_DEG, -180.0 + k * CAP_SAMPLE_DEG
        wedges.append([[west, sign * MAP_MAX_LAT], [east, sign * MAP_MAX_LAT], [east, sign * 90.0], [west, sign * 90.0]])
    return wedges


def ring_to_polygons(points: list[LngLat]) -> tuple[list[list[list[float]]], dict[str, Any]]:
    """A ring on the sphere as map polygons: densified, closed through a pole it encloses, split and cut."""
    notes: dict[str, Any] = {}
    dense = densify(points, closed=True)
    # Start at the vertex nearest a pole: if the ring encloses that pole, the meridian from there to the pole
    # meets no other part of the ring.
    top = max(range(len(dense)), key=lambda i: abs(dense[i][1]))
    dense = dense[top:] + dense[:top]
    flat = unwrap(dense + [dense[0]])
    winding = flat[-1][0] - flat[0][0]
    ring = flat[:-1]
    if abs(winding) > 1.0:
        if abs(abs(winding) - 360.0) > 1e-6:
            raise RuntimeError(f"ring winds {winding}° in longitude")
        pole = 90.0 if dense[0][1] > 0 else -90.0
        notes["pole"] = "N" if pole > 0 else "S"
        ring = ring + [flat[-1], [flat[-1][0], pole], [flat[0][0], pole]]

    pieces = split_at_antimeridian(ring)
    polygons: list[list[list[float]]] = []
    for piece in pieces:
        for part in cut_ring(piece, 1, MAP_MAX_LAT, keep_low=True):
            polygons.extend(cut_ring(part, 1, -MAP_MAX_LAT, keep_low=False))
    wedges = polar_wedges(pieces, north=True) + polar_wedges(pieces, north=False)
    if wedges:
        notes["wedgeDeg"] = round(sum(w[1][0] - w[0][0] for w in wedges), 1)
    if any(abs(p[1]) > MAP_MAX_LAT for piece in pieces for p in piece):
        notes["beyondMap"] = True
    return polygons + wedges, notes


def line_to_parts(points: list[LngLat]) -> list[list[list[float]]]:
    """A polyline on the sphere as map lines: densified, split at the antimeridian, cut at the last parallel."""
    flat = unwrap(densify(points, closed=False))
    parts: list[list[list[float]]] = [[]]

    def emit(p: list[float]) -> None:
        shift = math.floor((p[0] + 180.0) / 360.0) * 360.0
        parts[-1].append([p[0] - shift, p[1]])

    for i, b in enumerate(flat):
        if i == 0:
            if abs(b[1]) <= MAP_MAX_LAT:
                emit(b)
            continue
        a = flat[i - 1]
        # Cut points on this segment: antimeridians and the two last parallels.
        cuts: list[float] = []
        for k in range(math.floor((min(a[0], b[0]) + 180.0) / 360.0) + 1, math.floor((max(a[0], b[0]) + 180.0) / 360.0) + 1):
            edge = -180.0 + 360.0 * k
            if a[0] != b[0] and min(a[0], b[0]) < edge < max(a[0], b[0]):
                cuts.append((edge - a[0]) / (b[0] - a[0]))
        for bound in (MAP_MAX_LAT, -MAP_MAX_LAT):
            if (a[1] - bound) * (b[1] - bound) < 0:
                cuts.append((bound - a[1]) / (b[1] - a[1]))
        prev_t = 0.0
        for t in sorted(cuts) + [1.0]:
            mid_t = (prev_t + t) / 2.0
            mid_lat = a[1] + mid_t * (b[1] - a[1])
            end = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
            if abs(mid_lat) <= MAP_MAX_LAT:
                if not parts[-1]:
                    start = [a[0] + prev_t * (b[0] - a[0]), a[1] + prev_t * (b[1] - a[1])]
                    mid_lng = a[0] + mid_t * (b[0] - a[0])
                    shift = math.floor((mid_lng + 180.0) / 360.0) * 360.0
                    parts[-1].append([start[0] - shift, start[1]])
                mid_lng = a[0] + mid_t * (b[0] - a[0])
                shift = math.floor((mid_lng + 180.0) / 360.0) * 360.0
                parts[-1].append([end[0] - shift, end[1]])
            if t < 1.0:
                parts.append([])
            prev_t = t
    return [part for part in (dedupe(p, closed=False) for p in parts) if len(part) >= 2]


def round_ring(ring: list[list[float]]) -> list[list[float]]:
    """A closed GeoJSON ring, counter-clockwise, rounded to 3 decimals."""
    out = dedupe([[round(p[0], 3), round(p[1], 3)] for p in ring], closed=True)
    if ring_area(out) < 0:
        out.reverse()
    return out + [out[0]]


def assert_simple(ring: list[list[float]]) -> None:
    """Raise when two edges of a closed ring cross: the cuts above and the map's triangulation need simple rings."""

    def orient(a: list[float], b: list[float], c: list[float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    count = len(ring) - 1
    boxes = [
        (min(ring[i][0], ring[i + 1][0]), max(ring[i][0], ring[i + 1][0]), min(ring[i][1], ring[i + 1][1]), max(ring[i][1], ring[i + 1][1]))
        for i in range(count)
    ]
    order = sorted(range(count), key=lambda i: boxes[i][0])
    for at, i in enumerate(order):
        for j in order[at + 1 :]:
            if boxes[j][0] > boxes[i][1]:
                break
            if boxes[j][2] > boxes[i][3] or boxes[j][3] < boxes[i][2] or abs(i - j) in (1, count - 1):
                continue
            a, b, c, d = ring[i], ring[i + 1], ring[j], ring[j + 1]
            if orient(a, b, c) * orient(a, b, d) < 0 and orient(c, d, a) * orient(c, d, b) < 0:
                raise RuntimeError(f"ribbon outline crosses itself near {a}")


def round_line(line: list[list[float]]) -> list[list[float]]:
    return dedupe([[round(p[0], 3), round(p[1], 3)] for p in line], closed=False)


# ── One eclipse ──────────────────────────────────────────────────────────────


def between(a: LngLat, c: LngLat, b: LngLat) -> bool:
    """True when c lies on the way from a to b (within a tenth of the direct distance)."""
    direct = arc_deg(a, b)
    return direct > 0 and arc_deg(a, c) + arc_deg(c, b) <= 1.1 * direct


def limit_crossings(north: list[tuple[int, LngLat]], south: list[tuple[int, LngLat]]) -> list[tuple[int, int, LngLat]]:
    """Where the northern limit meets the southern one: (north segment, south segment, point), in path order.

    Both lists pair a point with its row number in the table. The limits can only meet where the path has
    no width, which both reach at the same minute, so segments more than three rows apart are not compared.
    A crossing inside segments north[i]–north[i+1] and south[j]–south[j+1] is (i, j, crossing point). Where
    the table prints one and the same point for both limits away from the path's two ends, the segments
    that end there are (i, j, that point): the lobe before it closes on that point and the next opens there.
    """
    found: list[tuple[int, int, LngLat]] = []
    for i in range(len(north) - 1):
        for j in range(len(south) - 1):
            if north[i][0] - south[j + 1][0] > 3 or south[j][0] - north[i + 1][0] > 3:
                continue
            a, b, c, d = north[i][1], north[i + 1][1], south[j][1], south[j + 1][1]
            if b == d and i + 1 < len(north) - 1 and j + 1 < len(south) - 1:
                found.append((i, j, b))
            if a == c or a == d or b == c or b == d:
                continue  # segments that share an end point meet there, not inside
            p = arc_crossing(a, b, c, d)
            if p is not None:
                found.append((i, j, p))
    found.sort()
    if any(a[1] >= b[1] for a, b in zip(found, found[1:])):
        raise RuntimeError("limits cross out of order")
    return found


def path_rings(stations: list[dict[str, Any]]) -> tuple[list[list[LngLat]], bool]:
    """The ribbon's outline on the sphere, one ring per lobe, and whether the table has a single limit."""
    north = [(i, s["n"]) for i, s in enumerate(stations) if s["n"] is not None]
    south = [(i, s["s"]) for i, s in enumerate(stations) if s["s"] is not None]
    centre = [s["c"] for s in stations if s["c"] is not None]
    one_limit = north[0][1] == south[0][1] and north[-1][1] == south[-1][1]
    if not one_limit:
        for a, c, b in ((north[0][1], centre[0], south[0][1]), (north[-1][1], centre[-1], south[-1][1])):
            if not between(a, c, b):
                raise RuntimeError("central line's end point does not lie between the two limits' end points")
    start_cap = [] if one_limit else [centre[0]]
    end_cap = [] if one_limit else [centre[-1]]

    rings: list[list[LngLat]] = []
    n_from, s_from = 0, 0
    opening: list[LngLat] = []  # the crossing that the current lobe starts from
    for i, j, p in limit_crossings(north, south):
        n_side = opening + [pt for _, pt in north[n_from : i + 1]] + [p]
        s_side = [pt for _, pt in south[s_from : j + 1]]
        rings.append(n_side + s_side[::-1] + ([] if opening else start_cap))
        n_from, s_from, opening = i + 1, j + 1, [p]
    n_side = opening + [pt for _, pt in north[n_from:]]
    s_side = [pt for _, pt in south[s_from:]]
    rings.append(n_side + end_cap + s_side[::-1] + ([] if opening else start_cap))

    rings = [dedupe(ring, closed=True) for ring in rings]
    return [ring for ring in rings if len(ring) >= 3], one_limit


def greatest_eclipse_point(row: dict[str, Any], stations: list[dict[str, Any]]) -> LngLat | None:
    """The central line at the catalog's instant of greatest eclipse (Dynamical Time minus ΔT)."""
    h, m, s = (int(x) for x in row["td"].split(":"))
    ut_min = (h * 60 + m + s / 60.0 - row["dT"] / 60.0) % 1440.0
    timed = [st for st in stations if st["t"] is not None and st["c"] is not None]
    for a, b in zip(timed, timed[1:]):
        span = (b["t"] - a["t"]) % 1440
        offset = (ut_min - a["t"]) % 1440.0
        if 0 < span <= 2 and offset <= span:  # a table has gaps where the central line is off the Earth
            return slerp(a["c"], b["c"], offset / span)
    return None


def build_eclipse(row: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    year, month, day = row["date"].split("-")
    month_name = next(name for name, number in MONTHS.items() if number == int(month))
    title = f"Path of {TYPE_NAMES[row['type']].title()} Solar Eclipse of {year} {month_name} {day}"
    table = parse_path_table(fetch_cached(row["pathUrl"]), title)
    stations = table["stations"]

    outlines, one_limit = path_rings(stations)
    polygons: list[list[list[float]]] = []
    notes: dict[str, Any] = {}
    for outline in outlines:
        parts, part_notes = ring_to_polygons(outline)
        polygons.extend(parts)
        notes.update(part_notes)
    rings = [round_ring(p) for p in polygons]
    rings = [r for r in rings if len(r) >= 4]
    for ring in rings:
        assert_simple(ring)
    if not rings:
        raise RuntimeError(f"{row['date']}: no ribbon")
    geometry: dict[str, Any] = (
        {"type": "Polygon", "coordinates": [rings[0]]}
        if len(rings) == 1
        else {"type": "MultiPolygon", "coordinates": [[r] for r in rings]}
    )

    centre = dedupe([s["c"] for s in stations if s["c"] is not None], closed=False)
    lines = [round_line(part) for part in line_to_parts(centre)]
    lines = [line for line in lines if len(line) >= 2]
    line_geometry: dict[str, Any] = (
        {"type": "LineString", "coordinates": lines[0]}
        if len(lines) == 1
        else {"type": "MultiLineString", "coordinates": lines}
    )

    props: dict[str, Any] = {"kind": "path", "id": row["date"]}
    for key in ("date", "year", "type", "typeCode", "cat", "td", "dT", "saros", "gamma", "mag", "geLat", "geLng", "sunAlt", "widthKm", "durS"):
        if key in row:
            props[key] = row[key]
    props["interval"] = table["interval"]
    props["sourceUrl"] = row["pathUrl"]
    if one_limit:
        props["oneLimit"] = True
    if len(outlines) > 1:
        props["lobes"] = len(outlines)
    if "pole" in notes:
        props["pole"] = notes["pole"]
    if notes.get("beyondMap"):
        props["beyondMap"] = True

    timed = [s for s in stations if s["t"] is not None and s["c"] is not None]
    central_props: dict[str, Any] = {
        "kind": "central",
        "id": row["date"],
        "year": row["year"],
        "type": row["type"],
        # [minutes after 00:00 UT, lng, lat, Moon/Sun diameter ratio, Sun altitude °, path width km, duration s]
        "rows": [
            [s["t"], round(s["c"][0], 3), round(s["c"][1], 3), s["ratio"], s["alt"], s["widthKm"], s["durS"]] for s in timed
        ],
    }
    ge = greatest_eclipse_point(row, stations)
    if ge is not None:
        central_props["ge"] = [round(ge[0], 3), round(ge[1], 3)]

    stats = {
        "rows": len(stations),
        "halfPairs": table["halfPairs"],
        "notes": notes,
        "oneLimit": one_limit,
        "lobes": len(outlines),
        "parts": len(rings),
        "lineParts": len(lines),
        "vertices": sum(len(r) for r in rings) + sum(len(line) for line in lines),
        "ge": ge is not None,
    }
    return (
        {"type": "Feature", "geometry": geometry, "properties": props},
        {"type": "Feature", "geometry": line_geometry, "properties": central_props},
        stats,
    )


# ── Dataset ──────────────────────────────────────────────────────────────────


def build_eclipse_paths() -> None:
    print("eclipse-paths: NASA Eclipse Web Site path tables, 2001–2100")
    catalog, stated = load_catalog()
    counts = {name: sum(1 for r in catalog if r["type"] == code) for code, name in TYPE_NAMES.items()}
    print(f"  catalog rows: {len(catalog)} ({', '.join(f'{v} {k}' for k, v in counts.items())})")
    expected = {"All Eclipses": len(catalog), "Partial": counts["partial"], "Annular": counts["annular"], "Total": counts["total"], "Hybrid": counts["hybrid"]}
    if stated != expected:
        raise RuntimeError(f"catalog states {stated}, its rows give {expected}")

    with_table = [r for r in catalog if r["pathUrl"]]
    without = [r for r in catalog if r["type"] != "P" and not r["pathUrl"]]
    if any(r["type"] == "P" for r in with_table):
        raise RuntimeError("a partial eclipse links a path table")

    features: list[dict[str, Any]] = []
    total_rows = 0
    for row in with_table:
        try:
            path, central, stats = build_eclipse(row)
        except Exception as exc:
            raise RuntimeError(f"{row['date']}: {exc}") from exc
        features.extend((path, central))
        total_rows += stats["rows"]
        flags = []
        if stats["halfPairs"]:
            flags.append(f"{stats['halfPairs']} half-printed point left out")
        if stats["oneLimit"]:
            flags.append("one limit")
        if stats["lobes"] > 1:
            flags.append(f"limits cross: {stats['lobes']} lobes")
        if "pole" in stats["notes"]:
            flags.append(f"encloses the {stats['notes']['pole']} pole")
        if "wedgeDeg" in stats["notes"]:
            flags.append(f"polar wedge over {stats['notes']['wedgeDeg']}° of longitude")
        elif stats["notes"].get("beyondMap"):
            flags.append("cut at 85°, no wedge")
        if not stats["ge"]:
            flags.append("no greatest-eclipse point")
        if flags:
            print(f"    {row['date']} {row['typeCode']:<2} {'; '.join(flags)}")

    drawn = {name: sum(1 for r in with_table if r["type"] == code) for code, name in TYPE_NAMES.items() if code != "P"}
    print(f"  path tables: {len(with_table)} ({', '.join(f'{v} {k}' for k, v in drawn.items())}), {total_rows:,} table rows")
    for r in without:
        print(f"  no path table: {r['date']} {r['typeCode']} (gamma {r['gamma']})")

    meta = {
        "source": "NASA Eclipse Web Site (Fred Espenak, NASA's Goddard Space Flight Center)",
        "catalogUrl": CATALOG_URL,
        "catalogKeyUrl": CATALOG_KEY_URL,
        "licenceUrl": LICENCE_URL,
        "credit": CREDIT,
        "retrieved": RETRIEVED,
        "catalog": counts,
        "drawn": drawn,
        "tableRows": total_rows,
        "noPathTable": [
            {k: r[k] for k in ("date", "type", "typeCode", "cat", "gamma", "mag", "geLat", "geLng") if k in r} for r in without
        ],
    }
    write_geojson(OUT / "eclipse-paths.geojson", features, meta)


def main() -> None:
    build_eclipse_paths()


if __name__ == "__main__":
    main()
