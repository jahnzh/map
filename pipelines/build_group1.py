#!/usr/bin/env python3
"""
Data pipeline for Group 1 — Live Orbital & Atmospheric Views.
Generates lean static/fallback datasets under public/data/:
  1. public/data/satellites-tle.json
  2. public/data/aurora-snapshot.json
  3. public/data/air-quality-stations.geojson
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"


def fetch_bytes(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def parse_tle_text(text: str) -> list[dict[str, str]]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    entries: list[dict[str, str]] = []
    i = 0
    while i + 2 < len(lines):
        name, l1, l2 = lines[i], lines[i + 1], lines[i + 2]
        if l1.startswith("1 ") and l2.startswith("2 "):
            norad_id = l1[2:7].strip()
            entries.append(
                {
                    "name": " ".join(name.split()),
                    "noradId": norad_id,
                    "tle1": l1,
                    "tle2": l2,
                }
            )
            i += 3
        else:
            i += 1
    return entries


def build_satellites_tle() -> None:
    print("1. Fetching CelesTrak TLE elements...")
    out_path = OUT / "satellites-tle.json"
    existing_by_group: dict[str, list[dict[str, str]]] = {}
    if out_path.exists():
        try:
            prev = json.loads(out_path.read_text(encoding="utf-8"))
            for sat in prev.get("satellites", []):
                existing_by_group.setdefault(sat.get("group", ""), []).append(sat)
        except Exception:
            pass

    groups_spec: list[tuple[list[str], str, int]] = [
        (["GROUP=stations&FORMAT=tle"], "stations", 16),
        (["GROUP=gps-ops&FORMAT=tle"], "gnss", 32),
        (["GROUP=galileo&FORMAT=tle"], "gnss", 32),
        (["GROUP=resource&FORMAT=tle"], "earth-observation", 72),
        (["GROUP=science&FORMAT=tle"], "science", 44),
        (["NAME=STARLINK&FORMAT=tle", "GROUP=starlink&FORMAT=tle"], "starlink", 80),
    ]

    priority_eo_keywords = (
        "LANDSAT",
        "SENTINEL",
        "AQUA",
        "TERRA",
        "AURA",
        "SUOMI",
        "NOAA",
        "SWOT",
        "ICESAT",
        "GRACE",
        "SMAP",
        "OCO-",
        "CYGNSS",
        "CRYOSAT",
        "JASON",
        "SPOT",
        "PLEIADES",
        "ALOS",
        "ENVISAT",
        "METOP",
        "CALIPSO",
        "CLOUDSAT",
    )

    seen_ids: set[str] = set()
    satellites: list[dict[str, str]] = []
    counts: dict[str, int] = {}

    for queries, out_group, limit in groups_spec:
        parsed: list[dict[str, str]] = []
        last_err: Exception | None = None
        for q in queries:
            url = f"https://celestrak.org/NORAD/elements/gp.php?{q}"
            try:
                raw = fetch_bytes(url, timeout=30).decode("utf-8", errors="replace")
                parsed = parse_tle_text(raw)
                if parsed:
                    break
            except Exception as exc:
                last_err = exc
            time.sleep(0.4)

        if not parsed:
            cached = [s for s in existing_by_group.get(out_group, []) if s["noradId"] not in seen_ids]
            if cached:
                print(f"  ! CelesTrak rate-limited {queries[0]} ({last_err}); reusing {len(cached)} cached {out_group} TLEs")
                parsed = cached
            else:
                print(f"  ! Warning: failed fetching {queries[0]}: {last_err}")

        if out_group == "earth-observation" and len(parsed) > limit:
            priority = [
                s for s in parsed if any(k in s["name"].upper() for k in priority_eo_keywords)
            ]
            others = [s for s in parsed if s not in priority]
            step = max(1, len(others) // max(1, limit - len(priority)))
            selected = (priority + others[::step])[:limit]
        elif out_group == "starlink" and len(parsed) > limit:
            step = max(1, len(parsed) // limit)
            selected = parsed[::step][:limit]
        else:
            selected = parsed[:limit]

        added = 0
        for sat in selected:
            nid = sat["noradId"]
            if nid in seen_ids:
                continue
            seen_ids.add(nid)
            satellites.append(
                {
                    "name": sat["name"],
                    "noradId": nid,
                    "group": out_group,
                    "tle1": sat["tle1"],
                    "tle2": sat["tle2"],
                }
            )
            added += 1

        counts[out_group] = counts.get(out_group, 0) + added
        time.sleep(0.4)

    payload = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "CelesTrak NORAD GP Elements",
        "counts": counts,
        "satellites": satellites,
    }
    out_path.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )
    kb = out_path.stat().st_size / 1024
    print(f"  ✓ {out_path.relative_to(ROOT)} ({len(satellites)} satellites, {kb:.1f} KB) {counts}")


def build_aurora_snapshot() -> None:
    print("2. Fetching NOAA SWPC OVATION aurora & Kp index...")
    ovation = json.loads(
        fetch_bytes("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json").decode(
            "utf-8"
        )
    )

    latest_kp: float | None = None
    kp_time: str | None = None
    try:
        kp_raw = json.loads(
            fetch_bytes("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json").decode(
                "utf-8"
            )
        )
        if isinstance(kp_raw, list) and kp_raw:
            last = kp_raw[-1]
            if isinstance(last, dict):
                kp_val = last.get("Kp", last.get("kp"))
                latest_kp = float(kp_val) if kp_val is not None else None
                kp_time = str(last.get("time_tag", ""))
            elif isinstance(last, list) and len(last) >= 2:
                latest_kp = float(last[1])
                kp_time = str(last[0])
    except Exception as exc:
        print(f"  ! Warning: failed fetching Kp index: {exc}")

    filtered: list[list[int]] = []
    for pt in ovation.get("coordinates", []):
        if len(pt) < 3:
            continue
        raw_lon, lat, prob = int(pt[0]), int(pt[1]), int(pt[2])
        if prob >= 5:
            lon = raw_lon - 360 if raw_lon > 180 else raw_lon
            filtered.append([lon, lat, prob])

    payload = {
        "observationTime": ovation.get("Observation Time"),
        "forecastTime": ovation.get("Forecast Time"),
        "kp": latest_kp,
        "kpTime": kp_time,
        "minProbability": 5,
        "coordinates": filtered,
    }
    out_path = OUT / "aurora-snapshot.json"
    out_path.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )
    kb = out_path.stat().st_size / 1024
    print(
        f"  ✓ {out_path.relative_to(ROOT)} ({len(filtered):,} grid cells >=5%, Kp={latest_kp}, {kb:.1f} KB)"
    )


# Curated global air quality cities + major atmospheric dust, smoke, industrial & background stations
# Tuple: (city, country, region, lat, lon, source_type, baseline_pm25)
STATIONS: list[tuple[str, str, str, float, float, str, float]] = [
    # Indo-Gangetic Plain & South Asia
    ("New Delhi", "India", "South Asia", 28.614, 77.209, "Urban PM2.5", 98.0),
    ("Lahore", "Pakistan", "South Asia", 31.520, 74.359, "Industrial Haze", 104.0),
    ("Dhaka", "Bangladesh", "South Asia", 23.810, 90.413, "Urban PM2.5", 82.0),
    ("Kolkata", "India", "South Asia", 22.573, 88.364, "Industrial Haze", 68.0),
    ("Mumbai", "India", "South Asia", 19.076, 72.878, "Urban PM2.5", 46.0),
    ("Karachi", "Pakistan", "South Asia", 24.861, 67.001, "Urban PM2.5", 58.0),
    ("Kanpur", "India", "South Asia", 26.450, 80.332, "Industrial Haze", 92.0),
    ("Lucknow", "India", "South Asia", 26.847, 80.946, "Industrial Haze", 85.0),
    ("Patna", "India", "South Asia", 25.594, 85.138, "Industrial Haze", 88.0),
    ("Varanasi", "India", "South Asia", 25.318, 82.974, "Industrial Haze", 79.0),
    ("Kathmandu", "Nepal", "South Asia", 27.717, 85.324, "Urban PM2.5", 49.0),
    ("Bengaluru", "India", "South Asia", 12.972, 77.595, "Urban PM2.5", 31.0),
    ("Chennai", "India", "South Asia", 13.083, 80.271, "Urban PM2.5", 34.0),
    ("Hyderabad", "India", "South Asia", 17.385, 78.487, "Urban PM2.5", 39.0),
    ("Ahmedabad", "India", "South Asia", 23.023, 72.571, "Industrial Haze", 54.0),
    ("Islamabad", "Pakistan", "South Asia", 33.684, 73.048, "Urban PM2.5", 44.0),
    ("Colombo", "Sri Lanka", "South Asia", 6.927, 79.861, "Urban PM2.5", 22.0),
    ("Kabul", "Afghanistan", "South Asia", 34.555, 69.208, "Desert Dust", 52.0),
    # East & Southeast Asia
    ("Beijing", "China", "East Asia", 39.904, 116.407, "Industrial Haze", 42.0),
    ("Shanghai", "China", "East Asia", 31.230, 121.474, "Industrial Haze", 34.0),
    ("Guangzhou", "China", "East Asia", 23.129, 113.264, "Industrial Haze", 31.0),
    ("Shenzhen", "China", "East Asia", 22.543, 114.058, "Urban PM2.5", 26.0),
    ("Chengdu", "China", "East Asia", 30.573, 104.067, "Industrial Haze", 45.0),
    ("Wuhan", "China", "East Asia", 30.593, 114.305, "Industrial Haze", 41.0),
    ("Xi'an", "China", "East Asia", 34.342, 108.940, "Industrial Haze", 48.0),
    ("Tianjin", "China", "East Asia", 39.343, 117.362, "Industrial Haze", 46.0),
    ("Chongqing", "China", "East Asia", 29.563, 106.552, "Industrial Haze", 38.0),
    ("Shenyang", "China", "East Asia", 41.806, 123.432, "Industrial Haze", 43.0),
    ("Harbin", "China", "East Asia", 45.804, 126.535, "Industrial Haze", 44.0),
    ("Urumqi", "China", "East Asia", 43.826, 87.617, "Desert Dust", 51.0),
    ("Hotan (Taklamakan)", "China", "East Asia", 37.114, 79.922, "Desert Dust", 78.0),
    ("Ulaanbaatar", "Mongolia", "East Asia", 47.886, 106.906, "Industrial Haze", 56.0),
    ("Seoul", "South Korea", "East Asia", 37.567, 126.978, "Urban PM2.5", 24.0),
    ("Busan", "South Korea", "East Asia", 35.180, 129.076, "Urban PM2.5", 21.0),
    ("Tokyo", "Japan", "East Asia", 35.676, 139.650, "Urban PM2.5", 13.0),
    ("Osaka", "Japan", "East Asia", 34.694, 135.502, "Urban PM2.5", 14.0),
    ("Sapporo", "Japan", "East Asia", 43.062, 141.354, "Clean Background", 8.0),
    ("Taipei", "Taiwan", "East Asia", 25.033, 121.565, "Urban PM2.5", 18.0),
    ("Hong Kong", "China", "East Asia", 22.319, 114.169, "Urban PM2.5", 21.0),
    ("Hanoi", "Vietnam", "Southeast Asia", 21.029, 105.854, "Industrial Haze", 52.0),
    ("Ho Chi Minh City", "Vietnam", "Southeast Asia", 10.823, 106.630, "Urban PM2.5", 33.0),
    ("Bangkok", "Thailand", "Southeast Asia", 13.756, 100.502, "Urban PM2.5", 36.0),
    ("Chiang Mai", "Thailand", "Southeast Asia", 18.788, 98.985, "Boreal Smoke", 41.0),
    ("Jakarta", "Indonesia", "Southeast Asia", -6.209, 106.846, "Urban PM2.5", 45.0),
    ("Palangkaraya (Borneo)", "Indonesia", "Southeast Asia", -2.214, 113.911, "Boreal Smoke", 34.0),
    ("Singapore", "Singapore", "Southeast Asia", 1.352, 103.820, "Urban PM2.5", 17.0),
    ("Kuala Lumpur", "Malaysia", "Southeast Asia", 3.139, 101.687, "Urban PM2.5", 24.0),
    ("Manila", "Philippines", "Southeast Asia", 14.600, 120.984, "Urban PM2.5", 29.0),
    ("Yangon", "Myanmar", "Southeast Asia", 16.841, 96.174, "Urban PM2.5", 37.0),
    ("Phnom Penh", "Cambodia", "Southeast Asia", 11.556, 104.928, "Urban PM2.5", 28.0),
    # Saharan Dust Corridor, Middle East & Central Asia
    ("Cairo", "Egypt", "MENA", 30.044, 31.236, "Saharan Dust", 58.0),
    ("Riyadh", "Saudi Arabia", "MENA", 24.714, 46.675, "Desert Dust", 64.0),
    ("Jeddah", "Saudi Arabia", "MENA", 21.486, 39.193, "Desert Dust", 49.0),
    ("Dubai", "UAE", "MENA", 25.205, 55.271, "Desert Dust", 48.0),
    ("Doha", "Qatar", "MENA", 25.285, 51.531, "Desert Dust", 53.0),
    ("Kuwait City", "Kuwait", "MENA", 29.376, 47.977, "Desert Dust", 61.0),
    ("Baghdad", "Iraq", "MENA", 33.315, 44.366, "Desert Dust", 68.0),
    ("Tehran", "Iran", "MENA", 35.689, 51.389, "Industrial Haze", 44.0),
    ("Muscat", "Oman", "MENA", 23.588, 58.383, "Desert Dust", 36.0),
    ("Amman", "Jordan", "MENA", 31.954, 35.911, "Desert Dust", 33.0),
    ("Beirut", "Lebanon", "MENA", 33.894, 35.502, "Urban PM2.5", 29.0),
    ("Tel Aviv", "Israel", "MENA", 32.085, 34.782, "Desert Dust", 24.0),
    ("Tashkent", "Uzbekistan", "Central Asia", 41.300, 69.240, "Desert Dust", 42.0),
    ("Almaty", "Kazakhstan", "Central Asia", 43.222, 76.851, "Industrial Haze", 39.0),
    ("Bishkek", "Kyrgyzstan", "Central Asia", 42.875, 74.569, "Industrial Haze", 46.0),
    ("Dushanbe", "Tajikistan", "Central Asia", 38.560, 68.787, "Desert Dust", 49.0),
    ("Ashgabat", "Turkmenistan", "Central Asia", 37.960, 58.326, "Desert Dust", 41.0),
    ("Baku", "Azerbaijan", "Central Asia", 40.409, 49.867, "Industrial Haze", 26.0),
    # Saharan Dust Belt & Sub-Saharan Africa
    ("Nouakchott", "Mauritania", "Africa", 18.074, -15.958, "Saharan Dust", 68.0),
    ("Dakar", "Senegal", "Africa", 14.717, -17.468, "Saharan Dust", 59.0),
    ("Mindelo (Cape Verde)", "Cabo Verde", "Africa", 16.890, -24.980, "Saharan Dust", 42.0),
    ("Las Palmas (Canary Is.)", "Spain", "Africa", 28.124, -15.436, "Saharan Dust", 29.0),
    ("Bamako", "Mali", "Africa", 12.639, -8.003, "Saharan Dust", 63.0),
    ("Niamey", "Niger", "Africa", 13.512, 2.125, "Saharan Dust", 72.0),
    ("N'Djamena (Bodélé)", "Chad", "Africa", 12.135, 15.056, "Saharan Dust", 86.0),
    ("Ouagadougou", "Burkina Faso", "Africa", 12.371, -1.520, "Saharan Dust", 61.0),
    ("Khartoum", "Sudan", "Africa", 15.501, 32.560, "Saharan Dust", 69.0),
    ("Tamanrasset", "Algeria", "Africa", 22.785, 5.523, "Saharan Dust", 54.0),
    ("Algiers", "Algeria", "Africa", 36.754, 3.059, "Saharan Dust", 28.0),
    ("Casablanca", "Morocco", "Africa", 33.573, -7.590, "Saharan Dust", 27.0),
    ("Tunis", "Tunisia", "Africa", 36.807, 10.182, "Saharan Dust", 25.0),
    ("Tripoli", "Libya", "Africa", 32.887, 13.191, "Saharan Dust", 44.0),
    ("Lagos", "Nigeria", "Africa", 6.524, 3.379, "Urban PM2.5", 51.0),
    ("Kano", "Nigeria", "Africa", 12.002, 8.592, "Saharan Dust", 66.0),
    ("Accra", "Ghana", "Africa", 5.604, -0.187, "Saharan Dust", 43.0),
    ("Abidjan", "Côte d'Ivoire", "Africa", 5.360, -4.008, "Urban PM2.5", 37.0),
    ("Kinshasa", "DR Congo", "Africa", -4.442, 15.266, "Boreal Smoke", 46.0),
    ("Douala", "Cameroon", "Africa", 4.051, 9.768, "Urban PM2.5", 41.0),
    ("Addis Ababa", "Ethiopia", "Africa", 9.032, 38.747, "Urban PM2.5", 34.0),
    ("Nairobi", "Kenya", "Africa", -1.292, 36.822, "Urban PM2.5", 26.0),
    ("Kampala", "Uganda", "Africa", 0.348, 32.583, "Urban PM2.5", 43.0),
    ("Dar es Salaam", "Tanzania", "Africa", -6.792, 39.208, "Urban PM2.5", 25.0),
    ("Luanda", "Angola", "Africa", -8.838, 13.289, "Boreal Smoke", 32.0),
    ("Lusaka", "Zambia", "Africa", -15.388, 28.323, "Boreal Smoke", 29.0),
    ("Johannesburg", "South Africa", "Africa", -26.204, 28.047, "Industrial Haze", 31.0),
    ("Cape Town", "South Africa", "Africa", -33.925, 18.424, "Clean Background", 12.0),
    ("Antananarivo", "Madagascar", "Africa", -18.879, 47.508, "Urban PM2.5", 24.0),
    # Europe
    ("London", "United Kingdom", "Europe", 51.507, -0.128, "Urban PM2.5", 11.0),
    ("Paris", "France", "Europe", 48.857, 2.352, "Urban PM2.5", 12.0),
    ("Berlin", "Germany", "Europe", 52.520, 13.405, "Urban PM2.5", 11.0),
    ("Madrid", "Spain", "Europe", 40.417, -3.704, "Urban PM2.5", 12.0),
    ("Barcelona", "Spain", "Europe", 41.387, 2.169, "Urban PM2.5", 14.0),
    ("Lisbon", "Portugal", "Europe", 38.722, -9.139, "Clean Background", 9.0),
    ("Milan (Po Valley)", "Italy", "Europe", 45.464, 9.190, "Industrial Haze", 24.0),
    ("Rome", "Italy", "Europe", 41.903, 12.496, "Urban PM2.5", 15.0),
    ("Amsterdam", "Netherlands", "Europe", 52.368, 4.904, "Urban PM2.5", 11.0),
    ("Brussels", "Belgium", "Europe", 50.850, 4.352, "Urban PM2.5", 12.0),
    ("Zurich", "Switzerland", "Europe", 47.377, 8.542, "Clean Background", 8.0),
    ("Vienna", "Austria", "Europe", 48.208, 16.374, "Urban PM2.5", 12.0),
    ("Prague", "Czechia", "Europe", 50.076, 14.438, "Urban PM2.5", 13.0),
    ("Kraków", "Poland", "Europe", 50.065, 19.945, "Industrial Haze", 25.0),
    ("Warsaw", "Poland", "Europe", 52.230, 21.012, "Industrial Haze", 19.0),
    ("Budapest", "Hungary", "Europe", 47.498, 19.040, "Urban PM2.5", 16.0),
    ("Bucharest", "Romania", "Europe", 44.427, 26.103, "Urban PM2.5", 18.0),
    ("Sofia", "Bulgaria", "Europe", 42.698, 23.322, "Industrial Haze", 21.0),
    ("Sarajevo", "Bosnia & Herz.", "Europe", 43.856, 18.413, "Industrial Haze", 28.0),
    ("Athens", "Greece", "Europe", 37.984, 23.728, "Urban PM2.5", 17.0),
    ("Istanbul", "Turkey", "Europe", 41.008, 28.978, "Urban PM2.5", 22.0),
    ("Ankara", "Turkey", "Europe", 39.933, 32.860, "Urban PM2.5", 21.0),
    ("Kyiv", "Ukraine", "Europe", 50.450, 30.523, "Urban PM2.5", 16.0),
    ("Moscow", "Russia", "Europe", 55.756, 37.617, "Urban PM2.5", 15.0),
    ("Saint Petersburg", "Russia", "Europe", 59.934, 30.335, "Urban PM2.5", 11.0),
    ("Stockholm", "Sweden", "Europe", 59.329, 18.069, "Clean Background", 6.0),
    ("Oslo", "Norway", "Europe", 59.914, 10.752, "Clean Background", 7.0),
    ("Helsinki", "Finland", "Europe", 60.170, 24.938, "Clean Background", 6.0),
    ("Copenhagen", "Denmark", "Europe", 55.676, 12.568, "Clean Background", 8.0),
    ("Dublin", "Ireland", "Europe", 53.350, -6.260, "Clean Background", 7.0),
    ("Reykjavik", "Iceland", "Europe", 64.147, -21.943, "Clean Background", 4.0),
    ("Ny-Ålesund (Svalbard)", "Norway", "Arctic", 78.923, 11.909, "Clean Background", 3.0),
    # Siberia & Boreal Smoke Corridor (Eurasia)
    ("Novosibirsk", "Russia", "Eurasia", 55.008, 82.936, "Boreal Smoke", 18.0),
    ("Krasnoyarsk", "Russia", "Eurasia", 56.015, 92.893, "Boreal Smoke", 24.0),
    ("Irkutsk", "Russia", "Eurasia", 52.287, 104.305, "Boreal Smoke", 21.0),
    ("Yakutsk", "Russia", "Eurasia", 62.036, 129.675, "Boreal Smoke", 26.0),
    ("Vladivostok", "Russia", "Eurasia", 43.116, 131.885, "Urban PM2.5", 16.0),
    ("Norilsk", "Russia", "Arctic", 69.356, 88.189, "Industrial Haze", 29.0),
    # North America & Boreal Smoke Corridor
    ("New York", "United States", "North America", 40.713, -74.006, "Urban PM2.5", 10.0),
    ("Los Angeles", "United States", "North America", 34.052, -118.244, "Urban PM2.5", 14.0),
    ("San Francisco", "United States", "North America", 37.775, -122.419, "Urban PM2.5", 9.0),
    ("Chicago", "United States", "North America", 41.878, -87.630, "Urban PM2.5", 11.0),
    ("Houston", "United States", "North America", 29.760, -95.370, "Industrial Haze", 13.0),
    ("Phoenix", "United States", "North America", 33.448, -112.074, "Desert Dust", 13.0),
    ("Denver", "United States", "North America", 39.739, -104.990, "Urban PM2.5", 9.0),
    ("Seattle", "United States", "North America", 47.606, -122.332, "Boreal Smoke", 9.0),
    ("Atlanta", "United States", "North America", 33.749, -84.388, "Urban PM2.5", 11.0),
    ("Miami", "United States", "North America", 25.762, -80.192, "Saharan Dust", 10.0),
    ("Boston", "United States", "North America", 42.360, -71.059, "Urban PM2.5", 8.0),
    ("Bakersfield", "United States", "North America", 35.373, -119.019, "Industrial Haze", 19.0),
    ("Fairbanks", "United States", "North America", 64.838, -147.716, "Boreal Smoke", 14.0),
    ("Mauna Loa Obs.", "United States", "Pacific", 19.536, -155.576, "Clean Background", 2.0),
    ("Toronto", "Canada", "North America", 43.653, -79.383, "Urban PM2.5", 9.0),
    ("Montreal", "Canada", "North America", 45.502, -73.567, "Boreal Smoke", 10.0),
    ("Vancouver", "Canada", "North America", 49.283, -123.121, "Boreal Smoke", 8.0),
    ("Calgary", "Canada", "North America", 51.045, -114.072, "Boreal Smoke", 10.0),
    ("Yellowknife", "Canada", "North America", 62.454, -114.372, "Boreal Smoke", 12.0),
    ("Fort McMurray", "Canada", "North America", 56.727, -111.379, "Boreal Smoke", 13.0),
    ("Mexico City", "Mexico", "North America", 19.433, -99.133, "Urban PM2.5", 26.0),
    ("Monterrey", "Mexico", "North America", 25.687, -100.316, "Industrial Haze", 24.0),
    ("Guadalajara", "Mexico", "North America", 20.660, -103.350, "Urban PM2.5", 21.0),
    ("San Juan (Trade Winds)", "Puerto Rico", "Caribbean", 18.466, -66.106, "Saharan Dust", 14.0),
    ("Bridgetown (Barbados)", "Barbados", "Caribbean", 13.106, -59.613, "Saharan Dust", 16.0),
    ("Havana", "Cuba", "Caribbean", 23.114, -82.367, "Urban PM2.5", 15.0),
    ("Guatemala City", "Guatemala", "Central America", 14.635, -90.507, "Urban PM2.5", 22.0),
    ("San José", "Costa Rica", "Central America", 9.928, -84.091, "Clean Background", 11.0),
    ("Panama City", "Panama", "Central America", 8.982, -79.520, "Urban PM2.5", 13.0),
    # South America & Amazon Smoke Belt
    ("Bogotá", "Colombia", "South America", 4.711, -74.072, "Urban PM2.5", 18.0),
    ("Medellín", "Colombia", "South America", 6.244, -75.581, "Urban PM2.5", 21.0),
    ("Caracas", "Venezuela", "South America", 10.481, -66.904, "Urban PM2.5", 17.0),
    ("Quito", "Ecuador", "South America", -0.181, -78.468, "Urban PM2.5", 16.0),
    ("Lima", "Peru", "South America", -12.046, -77.043, "Urban PM2.5", 29.0),
    ("La Paz", "Bolivia", "South America", -16.490, -68.119, "Boreal Smoke", 22.0),
    ("Santa Cruz (Chiquitania)", "Bolivia", "South America", -17.783, -63.182, "Boreal Smoke", 34.0),
    ("Manaus (Amazon)", "Brazil", "South America", -3.119, -60.022, "Boreal Smoke", 26.0),
    ("Porto Velho (Arc of Defor.)", "Brazil", "South America", -8.761, -63.904, "Boreal Smoke", 38.0),
    ("Cuiabá (Cerrado)", "Brazil", "South America", -15.601, -56.098, "Boreal Smoke", 29.0),
    ("Belém", "Brazil", "South America", -1.456, -48.502, "Boreal Smoke", 19.0),
    ("São Paulo", "Brazil", "South America", -23.551, -46.633, "Urban PM2.5", 18.0),
    ("Rio de Janeiro", "Brazil", "South America", -22.907, -43.173, "Urban PM2.5", 16.0),
    ("Brasília", "Brazil", "South America", -15.798, -47.892, "Boreal Smoke", 15.0),
    ("Santiago", "Chile", "South America", -33.449, -70.669, "Industrial Haze", 28.0),
    ("Buenos Aires", "Argentina", "South America", -34.604, -58.382, "Urban PM2.5", 14.0),
    ("Montevideo", "Uruguay", "South America", -34.901, -56.165, "Clean Background", 10.0),
    ("Asunción", "Paraguay", "South America", -25.264, -57.576, "Boreal Smoke", 21.0),
    ("Ushuaia", "Argentina", "South America", -54.802, -68.303, "Clean Background", 4.0),
    # Oceania & Antarctic Clean Background
    ("Sydney", "Australia", "Oceania", -33.869, 151.209, "Clean Background", 8.0),
    ("Melbourne", "Australia", "Oceania", -37.814, 144.963, "Clean Background", 8.0),
    ("Brisbane", "Australia", "Oceania", -27.470, 153.025, "Clean Background", 7.0),
    ("Perth", "Australia", "Oceania", -31.951, 115.861, "Clean Background", 8.0),
    ("Darwin", "Australia", "Oceania", -12.463, 130.846, "Boreal Smoke", 13.0),
    ("Alice Springs", "Australia", "Oceania", -23.698, 133.881, "Desert Dust", 12.0),
    ("Cape Grim (Tasmania)", "Australia", "Oceania", -40.683, 144.689, "Clean Background", 3.0),
    ("Auckland", "New Zealand", "Oceania", -36.849, 174.763, "Clean Background", 6.0),
    ("Christchurch", "New Zealand", "Oceania", -43.532, 172.636, "Clean Background", 7.0),
    ("Port Moresby", "Papua New Guinea", "Oceania", -9.444, 147.180, "Clean Background", 11.0),
    ("Suva", "Fiji", "Oceania", -18.142, 178.442, "Clean Background", 7.0),
    ("McMurdo Station", "Antarctica", "Antarctica", -77.842, 166.686, "Clean Background", 2.0),
]


def pm25_to_us_aqi(pm25: float) -> int:
    # EPA PM2.5 breakpoint approximation for fallback
    bps = [
        (0.0, 9.0, 0, 50),
        (9.1, 35.4, 51, 100),
        (35.5, 55.4, 101, 150),
        (55.5, 125.4, 151, 200),
        (125.5, 225.4, 201, 300),
        (225.5, 500.0, 301, 500),
    ]
    c = max(0.0, min(500.0, pm25))
    for clo, chi, ilo, ihi in bps:
        if c <= chi:
            return round(((ihi - ilo) / (chi - clo)) * (c - clo) + ilo)
    return 500


def build_air_quality_stations() -> None:
    print(f"3. Fetching Open-Meteo Air Quality readings for {len(STATIONS)} global stations...")
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    batch_size = 45
    live_readings: dict[int, dict[str, float | str | None]] = {}

    for start in range(0, len(STATIONS), batch_size):
        chunk = STATIONS[start : start + batch_size]
        lats = ",".join(f"{s[3]:.3f}" for s in chunk)
        lons = ",".join(f"{s[4]:.3f}" for s in chunk)
        url = (
            "https://air-quality-api.open-meteo.com/v1/air-quality"
            f"?latitude={lats}&longitude={lons}"
            "&current=pm2_5,pm10,european_aqi,us_aqi,dust"
        )
        try:
            raw = json.loads(fetch_bytes(url, timeout=30).decode("utf-8"))
            items = raw if isinstance(raw, list) else [raw]
            for offset, entry in enumerate(items):
                cur = entry.get("current") or {}
                live_readings[start + offset] = {
                    "pm25": cur.get("pm2_5"),
                    "pm10": cur.get("pm10"),
                    "eaqi": cur.get("european_aqi"),
                    "usaqi": cur.get("us_aqi"),
                    "dust": cur.get("dust"),
                    "time": cur.get("time"),
                }
        except Exception as exc:
            print(f"  ! Batch {start}..{start + len(chunk)} fallback ({exc})")
        time.sleep(0.25)

    features: list[dict] = []
    live_count = 0
    for idx, (city, country, region, lat, lon, source_type, baseline_pm25) in enumerate(STATIONS):
        reading = live_readings.get(idx)
        live_pm25 = reading.get("pm25") if reading else None
        if isinstance(live_pm25, (int, float)):
            pm25 = round(float(live_pm25), 1)
            pm10 = round(float(reading["pm10"]), 1) if isinstance(reading.get("pm10"), (int, float)) else round(pm25 * 1.6, 1)
            eaqi = int(round(float(reading["eaqi"]))) if isinstance(reading.get("eaqi"), (int, float)) else max(5, min(150, round(pm25 * 1.8)))
            usaqi = int(round(float(reading["usaqi"]))) if isinstance(reading.get("usaqi"), (int, float)) else pm25_to_us_aqi(pm25)
            dust = round(float(reading["dust"]), 1) if isinstance(reading.get("dust"), (int, float)) else 0.0
            observed = str(reading.get("time") or now_iso)
            live_count += 1
        else:
            pm25 = round(baseline_pm25, 1)
            pm10 = round(baseline_pm25 * 1.7, 1)
            eaqi = max(5, min(150, round(baseline_pm25 * 1.8)))
            usaqi = pm25_to_us_aqi(baseline_pm25)
            dust = round(baseline_pm25 * 1.2, 1) if "Dust" in source_type else 2.0
            observed = f"climatology-fallback ({now_iso[:10]})"

        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
                "properties": {
                    "city": city,
                    "country": country,
                    "region": region,
                    "sourceType": source_type,
                    "pm25": pm25,
                    "pm10": pm10,
                    "eaqi": eaqi,
                    "usaqi": usaqi,
                    "dust": dust,
                    "observedAt": observed,
                },
            }
        )

    fc = {"type": "FeatureCollection", "features": features}
    out_path = OUT / "air-quality-stations.geojson"
    out_path.write_text(
        json.dumps(fc, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )
    kb = out_path.stat().st_size / 1024
    print(
        f"  ✓ {out_path.relative_to(ROOT)} ({len(features)} stations, {live_count} live Open-Meteo, {kb:.1f} KB)"
    )


def main() -> None:
    print("Building Group 1 orbital & atmospheric datasets...")
    build_satellites_tle()
    build_aurora_snapshot()
    build_air_quality_stations()
    print("Done.")


if __name__ == "__main__":
    main()
