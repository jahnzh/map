#!/usr/bin/env python3
"""
Reproducible data pipeline for Group 6 — Outdoors & 3D Terrain Playgrounds:
  1. public/data/thru-hikes.geojson        (18 iconic long-distance thru-hikes from OSM via Waymarked Trails)
  2. public/data/mountain-passes.geojson   (42 legendary cycling cols & high mountain passes)
  3. public/data/dark-sky-parks.geojson    (97 certified DarkSky International Places)
  4. public/data/observatories.geojson     (42 major optical, radio, gravitational & neutrino observatories)
"""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"
MERCATOR_MAX = 20037508.342789244


def fetch_json(url: str, timeout: int = 30) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def mercator_to_wgs84(x: float, y: float) -> tuple[float, float]:
    lon = (x / MERCATOR_MAX) * 180.0
    lat = math.degrees(2.0 * math.atan(math.exp((y / MERCATOR_MAX) * math.pi)) - math.pi / 2.0)
    return (lon, lat)


def sq_seg_dist(p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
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


def rdp_simplify(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    """Iterative Ramer-Douglas-Peucker simplification."""
    n = len(pts)
    if n <= 2:
        return pts
    sq_eps = eps * eps
    keep = [False] * n
    keep[0] = True
    keep[-1] = True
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
    return [pts[i] for i in range(n) if keep[i]]


def collect_ways(node: dict[str, Any], out: list[list[tuple[float, float]]]) -> None:
    """Recursively collect ordered LineStrings from Waymarked Trails route JSON."""
    if not isinstance(node, dict):
        return
    rt = node.get("route_type")
    if rt == "base":
        geom = node.get("geometry") or {}
        coords = geom.get("coordinates") or []
        if len(coords) >= 2:
            pts = [mercator_to_wgs84(float(c[0]), float(c[1])) for c in coords]
            if node.get("direction") == -1:
                pts.reverse()
            out.append(pts)
        return
    for key in ("ways", "main"):
        children = node.get(key)
        if isinstance(children, list):
            for child in children:
                collect_ways(child, out)


def stitch_segments(
    raw_ways: list[list[tuple[float, float]]],
    join_tol_deg: float = 0.004,
) -> list[list[tuple[float, float]]]:
    """Merge consecutive ways whose endpoints touch or lie within join_tol_deg."""
    if not raw_ways:
        return []
    tol_sq = join_tol_deg * join_tol_deg
    stitched: list[list[tuple[float, float]]] = [list(raw_ways[0])]
    for seg in raw_ways[1:]:
        if not seg:
            continue
        cur = stitched[-1]
        dx = cur[-1][0] - seg[0][0]
        dy = cur[-1][1] - seg[0][1]
        if dx * dx + dy * dy <= tol_sq:
            cur.extend(seg[1:] if dx * dx + dy * dy < 1e-10 else seg)
        else:
            # Check reversed connection
            rx = cur[-1][0] - seg[-1][0]
            ry = cur[-1][1] - seg[-1][1]
            if rx * rx + ry * ry <= tol_sq:
                rev = list(reversed(seg))
                cur.extend(rev[1:] if rx * rx + ry * ry < 1e-10 else rev)
            else:
                stitched.append(list(seg))
    return stitched


def fetch_waymarked_trail(relation_ids: list[int], simplify_eps: float) -> tuple[dict[str, Any], int]:
    all_lines: list[list[list[float]]] = []
    total_pts = 0
    for rid in relation_ids:
        url = f"https://hiking.waymarkedtrails.org/api/v1/details/relation/{rid}"
        data = fetch_json(url, timeout=45)
        raw_ways: list[list[tuple[float, float]]] = []
        collect_ways(data.get("route") or {}, raw_ways)
        if not raw_ways:
            raise RuntimeError(f"No ways extracted for OSM relation {rid}")
        stitched = stitch_segments(raw_ways)
        for seg in stitched:
            simp = rdp_simplify(seg, simplify_eps)
            if len(simp) < 2:
                continue
            rounded = [[round(lon, 4), round(lat, 4)] for lon, lat in simp]
            all_lines.append(rounded)
            total_pts += len(rounded)
    if len(all_lines) == 1:
        geom = {"type": "LineString", "coordinates": all_lines[0]}
    else:
        geom = {"type": "MultiLineString", "coordinates": all_lines}
    return geom, total_pts


THRU_HIKES: list[dict[str, Any]] = [
    {
        "relations": [1657661],
        "eps": 0.0018,
        "name": "Kungsleden (The King's Trail)",
        "region": "Swedish Lapland",
        "country": "Sweden",
        "lengthKm": 440,
        "days": "25–30 days",
        "maxElevM": 1150,
        "difficulty": "Moderate–Challenging",
        "season": "July–September",
        "highlights": "Abisko to Hemavan across Arctic tundra, Tjäktjapasset, Kebnekaise massif, and STF mountain huts",
    },
    {
        "relations": [1370273, 5659125, 3917970, 3918309, 1671572, 5677571, 5697677, 5659103],
        "eps": 0.0020,
        "name": "Olavsleden (Gudbrandsdalsleden)",
        "region": "Eastern & Central Norway",
        "country": "Norway",
        "lengthKm": 643,
        "days": "28–35 days",
        "maxElevM": 1280,
        "difficulty": "Moderate",
        "season": "June–September",
        "highlights": "Medieval St. Olav pilgrimage from Oslo through Lake Mjøsa, Gudbrandsdalen, and Dovrefjell plateau to Nidaros Cathedral in Trondheim",
    },
    {
        "relations": [124456],
        "eps": 0.0009,
        "name": "Tour du Mont Blanc",
        "region": "Western Alps",
        "country": "France / Italy / Switzerland",
        "lengthKm": 170,
        "days": "9–11 days",
        "maxElevM": 2665,
        "difficulty": "Moderate–Challenging",
        "season": "June–September",
        "highlights": "Classic 3-country alpine circuit encircling Mont Blanc via Col de la Seigne, Grand Col Ferret, and Chamonix Valley",
    },
    {
        "relations": [101692],
        "eps": 0.0009,
        "name": "GR20",
        "region": "Corsica",
        "country": "France",
        "lengthKm": 180,
        "days": "14–16 days",
        "maxElevM": 2607,
        "difficulty": "Strenuous / Technical",
        "season": "June–September",
        "highlights": "Europe's toughest long-distance trail traversing Corsica's granite spine from Calenzana to Conca via Monte Cinto slopes and Bavella Needles",
    },
    {
        "relations": [2163573],
        "eps": 0.0022,
        "name": "Camino Francés",
        "region": "Pyrenees to Galicia",
        "country": "France / Spain",
        "lengthKm": 780,
        "days": "30–35 days",
        "maxElevM": 1505,
        "difficulty": "Moderate",
        "season": "April–October",
        "highlights": "Historic pilgrimage from Saint-Jean-Pied-de-Port over Roncesvalles, Rioja vineyards, Meseta plains, and Cruz de Ferro to Santiago de Compostela",
    },
    {
        "relations": [177743],
        "eps": 0.0008,
        "name": "Alta Via 1 (Dolomites)",
        "region": "Dolomites",
        "country": "Italy",
        "lengthKm": 120,
        "days": "8–10 days",
        "maxElevM": 2752,
        "difficulty": "Moderate–Challenging",
        "season": "July–September",
        "highlights": "Lago di Braies to Belluno past Lagazuoi WWI tunnels, Cinque Torri, Monte Pelmo, and Civetta pale limestone towers",
    },
    {
        "relations": [16287],
        "eps": 0.0010,
        "name": "West Highland Way",
        "region": "Scottish Highlands",
        "country": "United Kingdom",
        "lengthKm": 154,
        "days": "6–8 days",
        "maxElevM": 550,
        "difficulty": "Moderate",
        "season": "April–October",
        "highlights": "Milngavie to Fort William along Loch Lomond, Rannoch Moor, Glencoe, Devil's Staircase, and Ben Nevis",
    },
    {
        "relations": [1225037, 396940],
        "eps": 0.0007,
        "name": "Laugavegur & Fimmvörðuháls",
        "region": "Southern Highlands",
        "country": "Iceland",
        "lengthKm": 80,
        "days": "4–6 days",
        "maxElevM": 1070,
        "difficulty": "Challenging",
        "season": "Late June–September",
        "highlights": "Landmannalaugar rhyolite mountains, obsidian lava fields, Þórsmörk valley, Eyjafjallajökull volcanic pass, and Skógafoss waterfall",
    },
    {
        "relations": [1225378],
        "eps": 0.0045,
        "name": "Pacific Crest Trail",
        "region": "Sierra Nevada & Cascades",
        "country": "United States",
        "lengthKm": 4265,
        "days": "130–160 days",
        "maxElevM": 4009,
        "difficulty": "Epic / Strenuous",
        "season": "April–September",
        "highlights": "Mexico-to-Canada continuous spine spanning Mojave Desert, High Sierra passes (Forester Pass), Crater Lake, and North Cascades",
    },
    {
        "relations": [156553],
        "eps": 0.0045,
        "name": "Appalachian Trail",
        "region": "Appalachian Mountains",
        "country": "United States",
        "lengthKm": 3525,
        "days": "150–180 days",
        "maxElevM": 2025,
        "difficulty": "Epic / Strenuous",
        "season": "March–October",
        "highlights": "Springer Mountain (Georgia) to Mount Katahdin (Maine) across the Great Smoky Mountains, Blue Ridge, White Mountains, and 100-Mile Wilderness",
    },
    {
        "relations": [1244828],
        "eps": 0.0012,
        "name": "John Muir Trail",
        "region": "High Sierra, California",
        "country": "United States",
        "lengthKm": 340,
        "days": "18–24 days",
        "maxElevM": 4421,
        "difficulty": "Challenging",
        "season": "July–September",
        "highlights": "Yosemite Valley to Mount Whitney summit across alpine granite passes — Donohue, Muir, Mather, Pinchot, Glen, and Forester",
    },
    {
        "relations": [1187310],
        "eps": 0.0010,
        "name": "Annapurna Circuit",
        "region": "Annapurna Himalaya",
        "country": "Nepal",
        "lengthKm": 230,
        "days": "14–20 days",
        "maxElevM": 5416,
        "difficulty": "Strenuous / High-Altitude",
        "season": "March–May, Oct–Nov",
        "highlights": "Marsyangdi subtropical valley to arid Manang, crossing 5,416 m Thorong La into Mustang and the Kali Gandaki gorge",
    },
    {
        "relations": [1189003],
        "eps": 0.0008,
        "name": "Everest Base Camp Trek",
        "region": "Khumbu Himalaya",
        "country": "Nepal",
        "lengthKm": 130,
        "days": "12–14 days",
        "maxElevM": 5545,
        "difficulty": "Challenging / High-Altitude",
        "season": "March–May, Oct–Nov",
        "highlights": "Lukla through Namche Bazaar, Tengboche Monastery, and Khumbu Glacier to Everest Base Camp and Kala Patthar viewpoint",
    },
    {
        "relations": [15703494, 2376237],
        "eps": 0.0007,
        "name": "Inca Trail & Salkantay",
        "region": "Cordillera Vilcabamba",
        "country": "Peru",
        "lengthKm": 110,
        "days": "4–7 days",
        "maxElevM": 4630,
        "difficulty": "Challenging / High-Altitude",
        "season": "April–October",
        "highlights": "Classic stone-paved Inca Trail over Dead Woman's Pass (4,215 m) plus glaciated Abra Salkantay (4,630 m) descending to Machu Picchu",
    },
    {
        "relations": [2203617],
        "eps": 0.0007,
        "name": "W Circuit (Torres del Paine)",
        "region": "Patagonian Andes",
        "country": "Chile",
        "lengthKm": 80,
        "days": "4–5 days",
        "maxElevM": 1200,
        "difficulty": "Moderate–Challenging",
        "season": "November–March",
        "highlights": "Glacier Grey, Valle del Francés amphitheater, and granite spires of Base Las Torres in southern Patagonia",
    },
    {
        "relations": [1385121],
        "eps": 0.0006,
        "name": "Milford Track",
        "region": "Fiordland",
        "country": "New Zealand",
        "lengthKm": 54,
        "days": "4 days",
        "maxElevM": 1154,
        "difficulty": "Moderate",
        "season": "October–April",
        "highlights": "Lake Te Anau through temperate rainforest, Clinton Canyon, Mackinnon Pass, and Sutherland Falls to Milford Sound",
    },
    {
        "relations": [8518626],
        "eps": 0.0032,
        "name": "Te Araroa — South Island",
        "region": "Southern Alps / Te Waipounamu",
        "country": "New Zealand",
        "lengthKm": 1300,
        "days": "55–75 days",
        "maxElevM": 1925,
        "difficulty": "Epic / Strenuous",
        "season": "November–April",
        "highlights": "Queen Charlotte Track, Richmond Range, Waiau Pass, Lake Tekapo, Stag Saddle, and Longwood Forest to Bluff",
    },
    {
        "relations": [17094646, 17097854, 17095001],
        "eps": 0.0007,
        "name": "Kumano Kodo Nakahechi",
        "region": "Kii Peninsula",
        "country": "Japan",
        "lengthKm": 70,
        "days": "4–5 days",
        "maxElevM": 880,
        "difficulty": "Moderate",
        "season": "March–June, Sept–Nov",
        "highlights": "UNESCO World Heritage cedar-forest pilgrimage linking Takijiri-oji, Kumano Hongu Taisha, Yunomine Onsen, and Nachi Falls",
    },
]


def build_thru_hikes() -> None:
    print("1. Fetching & simplifying 18 iconic thru-hikes (OSM / Waymarked Trails)...")
    features: list[dict[str, Any]] = []
    for item in THRU_HIKES:
        geom, pts = fetch_waymarked_trail(item["relations"], item["eps"])
        print(f"    · {item['name']}: {pts:,} pts ({geom['type']})")
        features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "name": item["name"],
                "region": item["region"],
                "country": item["country"],
                "lengthKm": item["lengthKm"],
                "days": item["days"],
                "maxElevM": item["maxElevM"],
                "difficulty": item["difficulty"],
                "season": item["season"],
                "highlights": item["highlights"],
            },
        })
    write_geojson(OUT / "thru-hikes.geojson", features)


# 42 legendary mountain passes & cycling cols
# Tuple: (lon, lat, name, range, country, elevM, category, gradePct, famousFor)
MOUNTAIN_PASSES: list[tuple[float, float, str, str, str, int, str, float, str]] = [
    # Cycling Monuments (Tour de France / Giro d'Italia)
    (6.4077, 45.0641, "Col du Galibier", "Dauphiné Alps", "France", 2642, "Cycling Monument", 6.9, "Iconic Tour de France roof (Henri Desgrange monument), climbed over 60 times since 1911"),
    (0.1453, 42.9084, "Col du Tourmalet", "Pyrenees", "France", 2115, "Cycling Monument", 7.4, "Most climbed pass in Tour de France history (85+ ascents) beneath Pic du Midi"),
    (6.0697, 45.0924, "Alpe d'Huez", "Grandes Rousses Alps", "France", 1850, "Cycling Monument", 8.1, "21 numbered switchbacks — cycling's most famous summit finish"),
    (5.2787, 44.1741, "Mont Ventoux", "Provence / Vaucluse", "France", 1909, "Cycling Monument", 7.5, "The Giant of Provence — windswept white limestone moonscape rising above the Rhône"),
    (7.0308, 45.4170, "Col de l'Iseran", "Graian Alps", "France", 2770, "Cycling Monument", 7.3, "Highest paved mountain pass in the Alps linking Tarentaise and Maurienne valleys"),
    (10.4533, 46.5286, "Passo dello Stelvio", "Ortler Alps", "Italy", 2758, "Cycling Monument", 7.4, "48 dramatic numbered hairpins on the Prato ramp — Giro d'Italia Cima Coppi monument"),
    (10.4877, 46.3435, "Passo Gavia", "Sobretta-Gavia Alps", "Italy", 2621, "Cycling Monument", 7.9, "Site of Andy Hampsten's legendary 1988 Giro d'Italia snowstorm stage"),
    (10.2994, 46.2480, "Passo del Mortirolo", "Lombardy Alps", "Italy", 1852, "Cycling Monument", 10.5, "Relentless narrow climb hitting 18% pitches — Marco Pantani's 1994 Giro breakthrough"),
    (11.8124, 46.4875, "Passo Pordoi", "Dolomites", "Italy", 2239, "Cycling Monument", 6.8, "Most frequently crossed Giro d'Italia pass and centerpiece of the Sella Ronda"),
    (6.4050, 45.0352, "Col du Lautaret", "Dauphiné Alps", "France", 2058, "Cycling Monument", 4.5, "Historic year-round Alpine pass and gateway to the southern ramp of Col du Galibier"),
    (6.8075, 44.3266, "Cime de la Bonette", "Mercantour Alps", "France", 2802, "Cycling Monument", 6.8, "Highest paved through-road loop in France circling the Bonette peak"),
    (-0.3396, 42.9767, "Col d'Aubisque", "Pyrenees", "France", 1709, "Cycling Monument", 7.2, "Pyrenean Tour de France monument paired with Col du Soulor along Cirque du Litor"),
    (6.3755, 45.4351, "Col de la Madeleine", "Savoie Alps", "France", 1993, "Cycling Monument", 8.0, "Hors catégorie Tour de France climb with sweeping Mont Blanc panoramas"),
    (12.9261, 46.5020, "Monte Zoncolan", "Carnic Alps", "Italy", 1750, "Cycling Monument", 11.9, "The Kaiser of the Giro d'Italia — one of professional cycling's steepest ascents"),

    # Nordic Scenic Passes
    (7.6636, 62.4533, "Trollstigen", "Romsdal / Sunnmøre Alps", "Norway", 850, "Nordic Scenic Pass", 9.0, "11 dramatic hairpins past 320 m Stigfossen waterfall along Norway's National Tourist Route"),
    (7.9978, 61.5597, "Sognefjellet", "Jotunheimen", "Norway", 1434, "Nordic Scenic Pass", 7.5, "Northern Europe's highest paved mountain pass between Sognefjord and Jotunheimen glaciers"),
    (7.2836, 60.9964, "Aurlandsfjellet", "Aurland / Lærdal", "Norway", 1306, "Nordic Scenic Pass", 8.5, "The Snow Road climbing above Aurlandsfjord and the cantilevered Stegastein overlook"),
    (8.8035, 61.3917, "Valdresflye", "Jotunheimen", "Norway", 1389, "Nordic Scenic Pass", 6.0, "High alpine plateau highway framing Jotunheimen peaks and the Besseggen ridge"),

    # Alpine & Mountain Road Passes (Europe, North America, New Zealand)
    (8.4150, 46.5726, "Furka Pass", "Urner / Lepontine Alps", "Switzerland", 2429, "Alpine Road Pass", 7.8, "Rhône Glacier overlook and iconic serpentine Alpine highway featured in Goldfinger"),
    (8.3378, 46.5614, "Grimsel Pass", "Bernese Alps", "Switzerland", 2164, "Alpine Road Pass", 7.2, "Granite glacial reservoirs and sweeping switchbacks linking Haslital and Valais"),
    (8.4478, 46.7294, "Susten Pass", "Urner Alps", "Switzerland", 2224, "Alpine Road Pass", 7.5, "Masterpiece of Alpine road engineering skirting the Stein Glacier on the Swiss 3-pass loop"),
    (12.8427, 47.0819, "Grossglockner Hochalpenstrasse", "Hohe Tauern", "Austria", 2504, "Alpine Road Pass", 10.2, "Austria's highest surfaced mountain pass road overlooking Pasterze Glacier and Grossglockner"),
    (24.6170, 45.5985, "Transfăgărășan", "Făgăraș Mountains", "Romania", 2042, "Alpine Road Pass", 8.0, "Spectacular Carpathian viaducts and switchbacks climbing to glacial Bâlea Lake"),
    (11.0975, 46.9053, "Timmelsjoch (Passo del Rombo)", "Ötztal Alps", "Austria / Italy", 2474, "Alpine Road Pass", 9.5, "High Tyrolean border crossing connecting Ötztal and Passeier valleys"),
    (8.5614, 46.5564, "Gotthard Pass (Tremola)", "Lepontine Alps", "Switzerland", 2106, "Alpine Road Pass", 7.4, "Historic cobblestone Tremola switchbacks — Europe's classic north–south Alpine trade axis"),
    (9.1708, 46.4961, "San Bernardino Pass", "Lepontine Alps", "Switzerland", 2066, "Alpine Road Pass", 7.0, "High granite pass dotted with alpine lakes linking Graubünden to southern Ticino"),
    (-109.4714, 44.9708, "Beartooth Pass", "Beartooth Mountains", "United States", 3337, "Alpine Road Pass", 6.5, "High alpine tundra highway approaching Yellowstone — dubbed America's most scenic drive"),
    (-105.7547, 40.4408, "Trail Ridge Road", "Rocky Mountains", "United States", 3713, "Alpine Road Pass", 6.0, "Highest continuous paved highway in the United States crossing Rocky Mountain National Park"),
    (-106.5641, 39.1086, "Independence Pass", "Sawatch Range", "United States", 3687, "Alpine Road Pass", 6.5, "Narrow Continental Divide crossing plunging into Aspen past Colorado's 14ers"),
    (-113.7183, 48.6967, "Going-to-the-Sun Road (Logan Pass)", "Northern Rockies", "United States", 2026, "Alpine Road Pass", 6.0, "Clinging to the Garden Wall cliffside across Glacier National Park's Continental Divide"),
    (-119.2577, 37.9107, "Tioga Pass", "Sierra Nevada", "United States", 3031, "Alpine Road Pass", 6.2, "California's highest highway pass, linking Yosemite's Tuolumne Meadows to Mono Lake"),
    (167.9869, -44.7644, "Milford Road / Homer Tunnel", "Darran Mountains", "New Zealand", 945, "Alpine Road Pass", 9.5, "Unlined granite tunnel piercing Fiordland's sheer cirques into Milford Sound"),

    # Himalayan, Karakoram, Andean & Southern Hemisphere High Passes
    (77.6047, 34.2787, "Khardung La", "Ladakh Range", "India", 5359, "Himalayan / Andean High Pass", 5.5, "High Himalayan gateway linking Leh with the Nubra and Shyok river valleys"),
    (79.2089, 32.6956, "Umling La", "Ladakh / Changthang", "India", 5798, "Himalayan / Andean High Pass", 6.2, "World's highest paved motorable pass, sitting higher than Everest Base Camp"),
    (77.2466, 32.3716, "Rohtang Pass", "Pir Panjal Range", "India", 3978, "Himalayan / Andean High Pass", 6.5, "Dramatic climatic divide between lush Kullu Valley and high-altitude Lahaul & Spiti"),
    (83.9378, 28.7936, "Thorong La", "Annapurna Himalaya", "Nepal", 5416, "Himalayan / Andean High Pass", 11.0, "Crux high-altitude trekking pass of the Annapurna Circuit between Manang and Muktinath"),
    (75.4281, 36.8501, "Khunjerab Pass", "Karakoram", "Pakistan / China", 4693, "Himalayan / Andean High Pass", 5.0, "Highest paved international border crossing on Earth along the Karakoram Highway"),
    (29.2869, -29.5867, "Sani Pass", "Drakensberg", "South Africa / Lesotho", 2876, "Himalayan / Andean High Pass", 12.0, "Steep 4×4 gravel hairpins scaling the Drakensberg escarpment into the Lesotho highlands"),
    (-70.0706, -32.8253, "Paso de los Libertadores", "Central Andes", "Chile / Argentina", 3832, "Himalayan / Andean High Pass", 7.5, "Los Caracoles' 29 iconic Andean hairpins climbing beneath Mount Aconcagua"),
    (-66.2389, -24.4328, "Abra del Acay", "Andes (Salta)", "Argentina", 4895, "Himalayan / Andean High Pass", 6.8, "Highest point along Argentina's legendary Ruta Nacional 40"),
    (-76.1833, -11.5967, "Ticlio (Abra Anticona)", "Central Andes", "Peru", 4818, "Himalayan / Andean High Pass", 5.8, "One of Earth's highest paved highway and railway crossings above Lima"),
    (-69.8261, -30.1931, "Paso del Agua Negra", "Andes (Coquimbo)", "Chile / Argentina", 4780, "Himalayan / Andean High Pass", 6.5, "High-desert Andean crossing flanked by glacial penitentes linking Elqui Valley and San Juan"),
]


def build_mountain_passes() -> None:
    print("2. Building 42 legendary mountain passes & cycling cols...")
    features = []
    for lon, lat, name, rng, country, elev, cat, grade, famous in MOUNTAIN_PASSES:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            "properties": {
                "name": name,
                "range": rng,
                "country": country,
                "elevM": elev,
                "category": cat,
                "gradePct": grade,
                "famousFor": famous,
            },
        })
    write_geojson(OUT / "mountain-passes.geojson", features)


# 97 certified International Dark Sky Places (Reserves, Sanctuaries, Parks, Communities)
# Tuple: (lon, lat, name, country, designation, bortle, yearCertified, areaKm2)
DARK_SKY_PARKS: list[tuple[float, float, str, str, str, str, int, float]] = [
    # New Zealand & Oceania
    (170.4648, -43.9856, "Aoraki Mackenzie International Dark Sky Reserve", "New Zealand", "Reserve", "Class 1", 2012, 4367),
    (175.4050, -41.1500, "Wairarapa Dark Sky Reserve", "New Zealand", "Reserve", "Class 1", 2023, 3665),
    (168.1260, -46.9000, "Stewart Island / Rakiura Dark Sky Sanctuary", "New Zealand", "Sanctuary", "Class 1", 2019, 1746),
    (175.4120, -36.1920, "Great Barrier Island / Aotea Dark Sky Sanctuary", "New Zealand", "Sanctuary", "Class 1", 2017, 285),
    (139.5500, -34.6000, "River Murray International Dark Sky Reserve", "Australia", "Reserve", "Class 1", 2019, 3200),
    (149.0050, -31.2980, "Warrumbungle National Park", "Australia", "Park", "Class 1", 2016, 233),
    (139.3380, -30.3120, "Arkaroola Wilderness Sanctuary", "Australia", "Sanctuary", "Class 1", 2023, 630),
    (142.8520, -22.2560, "The Jump-Up (Australian Age of Dinosaurs)", "Australia", "Sanctuary", "Class 1", 2019, 250),
    (131.0369, -25.3444, "Uluru-Kata Tjuta Outback Dark Sky Area", "Australia", "Park", "Class 1", 2020, 1326),
    (-169.8672, -19.0544, "Niue International Dark Sky Sanctuary", "Niue", "Sanctuary", "Class 1", 2020, 261),
    (-130.1015, -25.0667, "Mata ki te Rangi (Pitcairn Islands)", "Pitcairn Islands", "Sanctuary", "Class 1", 2019, 47),

    # Africa & Middle East
    (15.9500, -25.0000, "NamibRand Nature Reserve", "Namibia", "Reserve", "Class 1", 2012, 2022),
    (20.6167, -26.4667, "!Ae!Hai Kalahari Heritage Park", "South Africa", "Sanctuary", "Class 1", 2019, 500),
    (34.8120, 30.5850, "Ramon Crater (Makhtesh Ramon)", "Israel", "Park", "Class 2", 2017, 1100),

    # South America
    (-70.8065, -30.1697, "Gabriela Mistral Dark Sky Sanctuary", "Chile", "Sanctuary", "Class 1", 2015, 364),

    # Asia
    (123.8180, 24.3360, "Iriomote-Ishigaki National Park", "Japan", "Park", "Class 1", 2018, 406),
    (139.1333, 34.2167, "Kozushima Island Dark Sky Park", "Japan", "Park", "Class 2", 2020, 18.6),
    (133.5450, 34.6750, "Bisei Town Dark Sky Community", "Japan", "Community", "Class 2", 2021, 72),
    (129.2770, 36.7980, "Yeongyang Firefly Eco Park", "South Korea", "Park", "Class 2", 2015, 3.9),
    (121.2810, 24.1420, "Hehuanshan Dark Sky Park", "Taiwan", "Park", "Class 2", 2019, 45),
    (80.0250, 32.3260, "Ngari Dark Sky Park (Ali)", "China", "Park", "Class 1", 2018, 2500),

    # Europe — UK & Ireland
    (-10.1750, 51.8550, "Kerry International Dark Sky Reserve", "Ireland", "Reserve", "Class 1", 2014, 700),
    (-9.7500, 54.0200, "Mayo International Dark Sky Park", "Ireland", "Park", "Class 2", 2016, 150),
    (-3.4320, 51.8830, "Bannau Brycheiniog (Brecon Beacons)", "United Kingdom", "Reserve", "Class 2", 2013, 1347),
    (-3.6500, 51.1400, "Exmoor National Park", "United Kingdom", "Reserve", "Class 2", 2011, 693),
    (-2.3500, 55.2800, "Northumberland International Dark Sky Park", "United Kingdom", "Park", "Class 2", 2013, 1483),
    (-3.9000, 52.9200, "Eryri (Snowdonia) National Park", "United Kingdom", "Reserve", "Class 2", 2015, 2132),
    (-4.4800, 55.0700, "Galloway Forest Park", "United Kingdom", "Park", "Class 2", 2009, 777),
    (-2.1500, 54.2300, "Yorkshire Dales National Park", "United Kingdom", "Reserve", "Class 2", 2020, 2178),
    (-0.8800, 54.3700, "North York Moors National Park", "United Kingdom", "Reserve", "Class 2", 2020, 1436),
    (-0.7500, 50.9800, "South Downs National Park", "United Kingdom", "Reserve", "Class 3", 2016, 1627),
    (-2.0500, 51.0000, "Cranborne Chase", "United Kingdom", "Reserve", "Class 2", 2019, 981),
    (-7.1330, 54.7250, "OM Dark Sky Park (Davagh Forest)", "United Kingdom", "Park", "Class 2", 2020, 20),
    (-6.5560, 56.6330, "Isle of Coll Dark Sky Community", "United Kingdom", "Community", "Class 2", 2013, 77),
    (-2.3600, 49.4330, "Isle of Sark", "Channel Islands", "Community", "Class 2", 2011, 5.5),

    # Europe — Mainland & Atlantic Islands
    (12.2700, 52.7100, "Westhavelland Star Park", "Germany", "Reserve", "Class 2", 2014, 1315),
    (10.0200, 50.5200, "Rhön Biosphere Reserve", "Germany", "Park", "Class 2", 2014, 1720),
    (6.4200, 50.6000, "Eifel National Park", "Germany", "Park", "Class 2", 2014, 107),
    (12.5830, 47.6610, "Winklmoosalm Star Park", "Germany", "Park", "Class 2", 2018, 0.8),
    (0.1428, 42.9364, "Pic du Midi International Dark Sky Reserve", "France", "Reserve", "Class 2", 2013, 3112),
    (3.5800, 44.2000, "Cévennes National Park", "France", "Reserve", "Class 2", 2018, 3560),
    (7.0500, 44.1300, "Alpes Azur Mercantour", "France", "Reserve", "Class 2", 2019, 2249),
    (1.9800, 45.6500, "Millevaches en Limousin", "France", "Reserve", "Class 2", 2021, 3350),
    (5.4300, 44.9500, "Vercors Regional Natural Park", "France", "Reserve", "Class 2", 2023, 2060),
    (-7.5000, 38.2500, "Dark Sky Alqueva Reserve", "Portugal", "Reserve", "Class 2", 2011, 3000),
    (-17.8800, 28.7100, "La Palma Starlight Reserve", "Spain", "Reserve", "Class 1", 2012, 708),
    (-16.6400, 28.2700, "Teide National Park Starlight Reserve", "Spain", "Reserve", "Class 1", 2014, 190),
    (4.1100, 39.9600, "Menorca Starlight Reserve", "Spain", "Reserve", "Class 2", 2019, 700),
    (2.7200, 42.3050, "Albanyà International Dark Sky Park", "Spain", "Park", "Class 2", 2017, 94),
    (17.7600, 46.2500, "Zselic Starry Sky Park", "Hungary", "Park", "Class 2", 2009, 90),
    (21.1500, 47.5800, "Hortobágy Starry Sky Park", "Hungary", "Park", "Class 2", 2011, 800),
    (20.5300, 48.0700, "Bükk National Park", "Hungary", "Park", "Class 2", 2017, 431),
    (22.6500, 49.1500, "Bieszczady Starry-Sky Park", "Poland", "Park", "Class 2", 2013, 1138),
    (22.3600, 49.0500, "Poloniny Dark-Sky Park", "Slovakia", "Park", "Class 2", 2010, 485),
    (15.3600, 50.8500, "Izera Dark-Sky Park", "Poland / Czechia", "Park", "Class 2", 2009, 75),
    (18.4500, 49.4700, "Beskydy Dark-Sky Park", "Czechia / Slovakia", "Park", "Class 2", 2013, 308),
    (15.8050, 45.2450, "Petrova Gora–Biljeg Dark Sky Park", "Croatia", "Park", "Class 2", 2019, 30),
    (17.3000, 45.6200, "Vrani Kamen Dark Sky Park", "Croatia", "Park", "Class 2", 2019, 80),
    (12.3000, 54.9900, "Møn & Nyord Dark Sky Park", "Denmark", "Park", "Class 2", 2017, 237),
    (8.5550, 55.2800, "Mandø Dark Sky Park", "Denmark", "Park", "Class 2", 2023, 8),
    (6.2000, 53.3600, "Lauwersmeer National Park", "Netherlands", "Park", "Class 2", 2016, 60),
    (5.4500, 53.4400, "De Boschplaat (Terschelling)", "Netherlands", "Park", "Class 2", 2015, 44),

    # North America — Canada
    (-71.1520, 45.4550, "Mont-Mégantic International Dark Sky Reserve", "Canada", "Reserve", "Class 2", 2007, 5275),
    (-118.0814, 52.8734, "Jasper National Park", "Canada", "Park", "Class 1", 2011, 11228),
    (-112.2500, 59.4000, "Wood Buffalo National Park", "Canada", "Park", "Class 1", 2013, 44807),
    (-107.4000, 49.1500, "Grasslands National Park", "Canada", "Park", "Class 1", 2009, 907),

    # North America — United States
    (-103.2500, 29.2500, "Big Bend National Park", "United States", "Park", "Class 1", 2012, 3242),
    (-103.8000, 30.1500, "Greater Big Bend International Dark Sky Reserve", "United States / Mexico", "Reserve", "Class 1", 2022, 38850),
    (-114.6000, 44.0500, "Central Idaho Dark Sky Reserve", "United States", "Reserve", "Class 1", 2017, 3668),
    (-112.1871, 37.5930, "Bryce Canyon National Park", "United States", "Park", "Class 1", 2019, 145),
    (-110.0138, 37.6014, "Natural Bridges National Monument", "United States", "Park", "Class 1", 2007, 31),
    (-117.0794, 36.5054, "Death Valley National Park", "United States", "Park", "Class 1", 2013, 13650),
    (-112.1129, 36.1069, "Grand Canyon National Park", "United States", "Park", "Class 1", 2019, 4926),
    (-109.5925, 38.7331, "Arches National Park", "United States", "Park", "Class 2", 2019, 310),
    (-109.8783, 38.3269, "Canyonlands National Park", "United States", "Park", "Class 1", 2015, 1366),
    (-111.2615, 38.2822, "Capitol Reef National Park", "United States", "Park", "Class 1", 2015, 979),
    (-113.0263, 37.2982, "Zion National Park", "United States", "Park", "Class 2", 2021, 593),
    (-110.9642, 37.0775, "Rainbow Bridge National Monument", "United States", "Sanctuary", "Class 1", 2018, 0.65),
    (-113.5167, 43.4167, "Craters of the Moon National Monument", "United States", "Park", "Class 1", 2017, 2893),
    (-115.9010, 33.8734, "Joshua Tree National Park", "United States", "Park", "Class 2", 2017, 3218),
    (-114.2197, 38.9833, "Great Basin National Park", "United States", "Park", "Class 1", 2016, 312),
    (-119.5320, 41.5850, "Massacre Rim Dark Sky Sanctuary", "United States", "Sanctuary", "Class 1", 2019, 409),
    (-108.4618, 37.2309, "Mesa Verde National Park", "United States", "Park", "Class 1", 2021, 212),
    (-107.7416, 38.5754, "Black Canyon of the Gunnison", "United States", "Park", "Class 1", 2015, 124),
    (-105.5943, 37.7916, "Great Sand Dunes National Park", "United States", "Park", "Class 1", 2019, 603),
    (-107.9561, 36.0530, "Chaco Culture National Historical Park", "United States", "Park", "Class 1", 2013, 137),
    (-108.9225, 33.4795, "Cosmic Campground Dark Sky Sanctuary", "United States", "Sanctuary", "Class 1", 2016, 0.01),
    (-100.9700, 29.9200, "Devils River State Natural Area", "United States", "Sanctuary", "Class 1", 2019, 150),
    (-113.7870, 48.7596, "Waterton-Glacier International Peace Park", "United States / Canada", "Park", "Class 1", 2017, 4556),
    (-92.8270, 48.4839, "Voyageurs National Park", "United States", "Park", "Class 1", 2020, 883),
    (-91.4800, 48.0000, "Boundary Waters Canoe Area Wilderness", "United States", "Sanctuary", "Class 1", 2020, 4411),
    (-68.6700, 45.9500, "Katahdin Woods and Waters", "United States", "Sanctuary", "Class 1", 2020, 354),
    (-84.7830, 45.7740, "Headlands International Dark Sky Park", "United States", "Park", "Class 2", 2011, 2.2),
    (-77.8230, 41.6626, "Cherry Springs State Park", "United States", "Park", "Class 2", 2008, 0.3),
    (-111.6513, 35.1983, "Flagstaff Dark Sky Community", "United States", "Community", "Class 3", 2001, 166),
    (-111.7610, 34.8697, "Sedona Dark Sky Community", "United States", "Community", "Class 3", 2014, 49),
    (-116.3750, 33.2559, "Borrego Springs Dark Sky Community", "United States", "Community", "Class 2", 2009, 110),
]


def build_dark_sky_parks() -> None:
    print("3. Building certified DarkSky International Places...")
    features = []
    for lon, lat, name, country, desig, bortle, year, area in DARK_SKY_PARKS:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            "properties": {
                "name": name,
                "country": country,
                "designation": desig,
                "bortle": bortle,
                "yearCertified": year,
                "areaKm2": area,
            },
        })
    write_geojson(OUT / "dark-sky-parks.geojson", features)


# 42 major optical, radio, gravitational & neutrino observatories
# Tuple: (lon, lat, name, country, kind, elevM, aperture, highlights)
OBSERVATORIES: list[tuple[float, float, str, str, str, int, str, str]] = [
    # Optical / IR
    (-70.4042, -24.6272, "Paranal Observatory (ESO VLT)", "Chile", "Optical / IR", 2635, "4 × 8.2 m optical/IR", "World's premier ground-based optical interferometer (VLTI), direct exoplanet imaging & Sagittarius A* orbits"),
    (-70.1918, -24.5895, "Extremely Large Telescope (ELT)", "Chile", "Optical / IR", 3046, "39.3 m segmented primary", "Cerro Armazones megaproject — largest optical/near-IR telescope ever constructed"),
    (-70.7346, -29.2563, "La Silla Observatory (ESO)", "Chile", "Optical / IR", 2400, "3.6 m (HARPS) & 3.58 m NTT", "HARPS exoplanet hunter and active-optics pioneer in the southern Atacama"),
    (-70.6926, -29.0146, "Las Campanas Observatory", "Chile", "Optical / IR", 2380, "2 × 6.5 m Magellan (+ 25.4 m GMT)", "Twin Magellan telescopes and future Giant Magellan Telescope site"),
    (-70.7494, -30.2446, "Vera C. Rubin Observatory", "Chile", "Optical / IR", 2682, "8.4 m wide-field (3.2 GP camera)", "10-year Legacy Survey of Space and Time (LSST) mapping the entire southern sky every 3 nights"),
    (-70.8065, -30.1697, "Cerro Tololo Inter-American Observatory", "Chile", "Optical / IR", 2207, "4.0 m Víctor M. Blanco", "Dark Energy Camera (DECam) and heart of the Gabriela Mistral Dark Sky Sanctuary"),
    (-155.4781, 19.8260, "Mauna Kea Observatories", "United States", "Optical / IR", 4207, "2 × 10 m Keck, 8.2 m Subaru, 8.1 m Gemini", "13 telescopes perched above 40% of Earth's atmosphere atop a dormant Pacific shield volcano"),
    (-17.8920, 28.7636, "Roque de los Muchachos Observatory (GTC)", "Spain", "Optical / IR", 2396, "10.4 m Gran Telescopio Canarias", "World's largest single-aperture optical telescope above La Palma's trade-wind cloud inversion"),
    (-16.5105, 28.3009, "Teide Observatory (IAC)", "Spain", "Optical / IR", 2390, "1.5 m GREGOR solar & optical array", "Premier European solar and nighttime observatory on Tenerife's volcanic ridge"),
    (-116.8650, 33.3563, "Palomar Observatory", "United States", "Optical / IR", 1712, "5.1 m Hale Telescope & ZTF", "200-inch Hale Telescope and Zwicky Transient Facility scanning northern skies"),
    (-111.5967, 31.9583, "Kitt Peak National Observatory", "United States", "Optical / IR", 2096, "4.0 m Mayall (DESI)", "Dark Energy Spectroscopic Instrument building the largest 3D map of the universe"),
    (-118.0572, 34.2258, "Mount Wilson Observatory", "United States", "Optical / IR", 1742, "2.5 m Hooker & CHARA Array", "Where Edwin Hubble discovered cosmic expansion; today hosts the 6-telescope CHARA interferometer"),
    (-104.0225, 30.6714, "McDonald Observatory", "United States", "Optical / IR", 2070, "10 m Hobby-Eberly Telescope", "Dark skies of West Texas powering the Hobby-Eberly Telescope Dark Energy Experiment"),
    (-105.8203, 32.7803, "Apache Point Observatory", "United States", "Optical / IR", 2788, "3.5 m ARC & 2.5 m SDSS", "Home of the Sloan Digital Sky Survey (SDSS) mapping millions of galaxies and quasars"),
    (20.8107, -32.3760, "Sutherland Observatory (SALT)", "South Africa", "Optical / IR", 1798, "11 m Southern African Large Telescope", "Largest single optical telescope in the Southern Hemisphere in the arid Karoo"),
    (149.0661, -31.2770, "Siding Spring Observatory", "Australia", "Optical / IR", 1165, "3.9 m Anglo-Australian Telescope", "Australia's flagship optical observatory beside Warrumbungle Dark Sky Park"),
    (0.1428, 42.9364, "Pic du Midi Observatory", "France", "Optical / IR", 2877, "2.0 m Bernard Lyot Telescope", "High Pyrenean summit famed for razor-sharp planetary imaging and Apollo lunar mapping"),
    (14.7836, 49.9106, "Ondřejov Observatory", "Czechia", "Optical / IR", 500, "2.0 m Perek Telescope", "Historic Central European stellar spectroscopy and solar physics observatory"),
    (-109.8920, 32.7013, "Mount Graham (Large Binocular Telescope)", "United States", "Optical / IR", 3191, "2 × 8.4 m binocular mirrors", "World's most powerful single-mount optical interferometer in Arizona's Pinaleño Mountains"),
    (-2.5463, 37.2236, "Calar Alto Observatory", "Spain", "Optical / IR", 2168, "3.5 m & 2.2 m optical/IR", "Mainland Europe's largest optical observatory in Andalusia's Sierra de los Filabres"),
    (170.4648, -43.9856, "Mount John University Observatory", "New Zealand", "Optical / IR", 1029, "1.8 m MOA Telescope", "Southern microlensing exoplanet hub inside the Aoraki Mackenzie Dark Sky Reserve"),

    # Radio / mm
    (-67.7549, -23.0234, "ALMA (Chajnantor Plateau)", "Chile", "Radio / mm", 5058, "66 × 12 m / 7 m mm antennas", "Highest major radio observatory on Earth — imaging protoplanetary disks & Event Horizon Telescope anchor"),
    (106.8567, 25.6529, "FAST (Tianyan)", "China", "Radio / mm", 1110, "500 m spherical dish", "World's largest filled-aperture radio telescope nestled in a natural Guizhou karst depression"),
    (-66.7528, 18.3464, "Arecibo Observatory (Historic)", "Puerto Rico", "Radio / mm", 497, "305 m dish (1963–2020)", "Legendary radar & pulsar observatory that discovered the first binary pulsar and first exoplanets"),
    (-107.6184, 34.0784, "Karl G. Jansky Very Large Array (VLA)", "United States", "Radio / mm", 2124, "27 × 25 m Y-array dishes", "Iconic reconfigurable centimeter-wave interferometer across the Plains of San Agustin"),
    (-79.8398, 38.4331, "Green Bank Telescope (GBT)", "United States", "Radio / mm", 807, "100 × 110 m steerable dish", "World's largest fully steerable radio telescope inside the US National Radio Quiet Zone"),
    (6.8836, 50.5248, "Effelsberg 100-m Radio Telescope", "Germany", "Radio / mm", 319, "100 m steerable dish", "Max Planck flagship radio dish and core European VLBI & pulsar timing station"),
    (-2.3072, 53.2367, "Jodrell Bank (Lovell Telescope)", "United Kingdom", "Radio / mm", 77, "76.2 m steerable dish", "UNESCO World Heritage radio astronomy pioneer and headquarters of the Square Kilometre Array"),
    (148.2635, -32.9984, "Parkes Radio Observatory (Murriyang)", "Australia", "Radio / mm", 415, "64 m steerable dish", "Relayed Apollo 11 Moonwalk television to the world and discovered fast radio bursts (FRBs)"),
    (21.4439, -30.7130, "MeerKAT / SKA-Mid", "South Africa", "Radio / mm", 1050, "64 × 13.5 m dishes (SKA-Mid core)", "Ultra-sensitive Karoo radio array revealing galactic center filaments and seeding SKA-Mid"),
    (116.6708, -26.7033, "Murchison Radio-astronomy Observatory (SKA-Low)", "Australia", "Radio / mm", 378, "131,072 SKA-Low dipole antennas", "Radio-quiet Western Australian outback hosting MWA, ASKAP, and the SKA-Low telescope"),
    (11.9261, 57.3958, "Onsala Space Observatory", "Sweden", "Radio / mm", 20, "20 m & 25 m VLBI + LOFAR", "Sweden's national radio astronomy facility for geodesy, VLBI, and millimeter astrophysics"),
    (19.2272, 69.5864, "EISCAT Tromsø Radar", "Norway", "Radio / mm", 86, "32 m UHF & VHF auroral radar", "Arctic space-weather and ionospheric research radar beneath the auroral oval"),
    (-3.3927, 37.0662, "IRAM 30m Telescope (Pico Veleta)", "Spain", "Radio / mm", 2850, "30 m millimeter dish", "High Sierra Nevada millimeter telescope — key European node of the Event Horizon Telescope"),
    (-97.3147, 18.9858, "Large Millimeter Telescope (LMT)", "Mexico", "Radio / mm", 4580, "50 m steerable mm dish", "World's largest single-dish steerable millimeter telescope atop Volcán Sierra Negra"),

    # Gravitational / Neutrino / Cosmic Ray
    (0.0000, -89.9900, "IceCube Neutrino Observatory", "Antarctica", "Gravitational / Neutrino", 2835, "1 km³ instrumented glacial ice", "5,160 optical sensors buried 2.4 km deep at the South Pole catching astrophysical neutrinos"),
    (-119.4077, 46.4551, "LIGO Hanford Observatory", "United States", "Gravitational / Neutrino", 142, "4 km L-shaped laser interferometer", "Co-detected the first gravitational waves from colliding black holes (GW150914)"),
    (-90.7742, 30.5629, "LIGO Livingston Observatory", "United States", "Gravitational / Neutrino", 15, "4 km L-shaped laser interferometer", "Twin gravitational-wave detector measuring spacetime ripples smaller than a proton's width"),
    (10.5045, 43.6314, "Virgo Gravitational Wave Interferometer", "Italy", "Gravitational / Neutrino", 5, "3 km laser interferometer", "European gravitational-wave detector enabling 3D sky localization of neutron-star mergers"),
    (137.3058, 36.4125, "KAGRA Gravitational Wave Detector", "Japan", "Gravitational / Neutrino", 414, "3 km cryogenic underground arms", "World's first underground sapphire-mirror cryogenic gravitational-wave observatory"),
    (137.3104, 36.4267, "Super-Kamiokande", "Japan", "Gravitational / Neutrino", 370, "50,000-ton water Cherenkov detector", "Underground Kamioka mine tank that proved neutrinos have mass (Nobel Prize 2015)"),
    (-69.5150, -35.4950, "Pierre Auger Observatory", "Argentina", "Gravitational / Neutrino", 1400, "3,000 km² cosmic-ray array", "World's largest cosmic-ray detector spanning Pampa Amarilla in Mendoza"),
]


def build_observatories() -> None:
    print("4. Building 42 major optical, radio, gravitational & neutrino observatories...")
    features = []
    for lon, lat, name, country, kind, elev, aperture, highlights in OBSERVATORIES:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            "properties": {
                "name": name,
                "country": country,
                "kind": kind,
                "elevM": elev,
                "aperture": aperture,
                "highlights": highlights,
            },
        })
    write_geojson(OUT / "observatories.geojson", features)


def main() -> None:
    print("Building Group 6 — Outdoors & 3D Terrain Playgrounds datasets...")
    build_thru_hikes()
    build_mountain_passes()
    build_dark_sky_parks()
    build_observatories()
    print("Done.")


if __name__ == "__main__":
    main()
