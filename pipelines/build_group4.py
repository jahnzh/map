#!/usr/bin/env python3
"""
Reproducible data pipeline for Group 4 views:
  1. Internet Exchange Points (PeeringDB public API) -> public/data/internet-ixps.geojson
  2. DNS Root Server Anycast Sites (root-servers.org) -> public/data/root-dns.geojson
  3. Strategic Maritime Chokepoints (IMF PortWatch / EIA / UNCTAD) -> public/data/maritime-chokepoints.geojson
  4. Major Global Maritime Ports (Lloyd's List / UNCTAD / WSC) -> public/data/major-ports.geojson
  5. Global Ocean Shipping Corridors (ocean-routed trunk/energy/reroute lanes) -> public/data/shipping-lanes.geojson
"""

from __future__ import annotations

import json
import math
import re
import statistics
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"


def fetch_bytes(url: str, timeout: int = 90, retries: int = 3) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code == 429:
                raise
            if attempt < retries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            raise
        except Exception as e:
            last_err = e
            if attempt < retries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


def fetch_peeringdb_tables() -> tuple[list[dict], list[dict], list[dict]]:
    """Fetch PeeringDB ix/fac/ixfac via live API, falling back to CAIDA's daily PeeringDB snapshot on 429."""
    try:
        ixs = json.loads(fetch_bytes("https://www.peeringdb.com/api/ix?depth=0", timeout=30, retries=1))["data"]
        time.sleep(1.0)
        facs = json.loads(fetch_bytes("https://www.peeringdb.com/api/fac?depth=0", timeout=30, retries=1))["data"]
        time.sleep(1.0)
        ixfacs = json.loads(fetch_bytes("https://www.peeringdb.com/api/ixfac?depth=0", timeout=30, retries=1))["data"]
        return ixs, facs, ixfacs
    except Exception as e:
        print(f"    PeeringDB live API unavailable ({e}); using latest CAIDA PeeringDB daily snapshot...")

    root_url = "https://publicdata.caida.org/datasets/peeringdb/"
    years = sorted(re.findall(r'href="(20\d{2}/)"', fetch_bytes(root_url).decode("utf-8", errors="replace")))
    for year in reversed(years):
        months = sorted(
            re.findall(r'href="(\d{2}/)"', fetch_bytes(root_url + year).decode("utf-8", errors="replace"))
        )
        for month in reversed(months):
            dir_url = f"{root_url}{year}{month}"
            dumps = sorted(
                re.findall(
                    r'href="(peeringdb_2_dump_[^"]+\.json)"',
                    fetch_bytes(dir_url).decode("utf-8", errors="replace"),
                )
            )
            if dumps:
                dump_url = dir_url + dumps[-1]
                print(f"    downloading {dump_url} ...")
                snap = json.loads(fetch_bytes(dump_url, timeout=180))
                return snap["ix"]["data"], snap["fac"]["data"], snap["ixfac"]["data"]
    raise RuntimeError("Could not locate any CAIDA PeeringDB snapshot")


def write_geojson(path: Path, features: list[dict]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def norm_city(name: str) -> str:
    s = (name or "").strip()
    if "/" in s:
        s = s.split("/")[0].strip()
    if "," in s:
        s = s.split(",")[0].strip()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower()
    for suffix in (" city", " metro", " area"):
        if s.endswith(suffix):
            s = s[: -len(suffix)].strip()
    aliases = {
        "kiev": "kyiv",
        "киев": "kyiv",
        "bogata": "bogota",
        "frankfurt am main": "frankfurt",
        "st. petersburg": "saint petersburg",
        "sao paulo": "sao paulo",
        "dusseldorf": "dusseldorf",
        "koln": "cologne",
        "munchen": "munich",
        "wien": "vienna",
        "praha": "prague",
        "warszawa": "warsaw",
        "moskva": "moscow",
        "москва": "moscow",
    }
    return aliases.get(s, s)


# Curated city fallback only for major PeeringDB IXPs whose city string doesn't match a fac city
CITY_FALLBACK_COORDS: dict[tuple[str, str], tuple[float, float]] = {
    ("indonesia", "ID"): (106.845, -6.208),       # OpenIXP / NiCE (Jakarta)
    ("fujairah", "AE"): (56.326, 25.129),
    ("kansas", "US"): (-94.579, 39.099),
    ("san pedro sula", "HN"): (-88.025, 15.505),
    ("campina grande", "BR"): (-35.881, -7.231),
    ("teresina", "BR"): (-42.802, -5.089),
    ("rostov", "RU"): (39.701, 47.236),
    ("hangzhou", "CN"): (120.155, 30.274),
    ("fukuoka", "JP"): (130.402, 33.590),
    ("dusseldorf", "DE"): (6.773, 51.228),
    ("kyiv", "UA"): (30.523, 50.450),
    ("taipei", "TW"): (121.565, 25.033),
    ("bogota", "CO"): (-74.072, 4.711),
    ("sao paulo", "BR"): (-46.633, -23.550),
    ("guangzhou", "CN"): (113.264, 23.129),
    ("chengdu", "CN"): (104.067, 30.573),
    ("shenzhen", "CN"): (114.058, 22.543),
    ("manaus", "BR"): (-60.022, -3.119),
    ("belem", "BR"): (-48.504, -1.456),
    ("natal", "BR"): (-35.209, -5.795),
    ("maceio", "BR"): (-35.735, -9.666),
    ("aracaju", "BR"): (-37.073, -10.947),
    ("joao pessoa", "BR"): (-34.864, -7.115),
    ("sao luis", "BR"): (-44.303, -2.530),
    ("cuiaba", "BR"): (-56.097, -15.601),
    ("campo grande", "BR"): (-54.620, -20.469),
    ("florianopolis", "BR"): (-48.548, -27.595),
    ("vitoria", "BR"): (-40.313, -20.315),
    ("goiania", "BR"): (-49.265, -16.687),
    ("londrina", "BR"): (-51.169, -23.304),
    ("maringa", "BR"): (-51.938, -23.421),
    ("campinas", "BR"): (-47.061, -22.906),
    ("sao jose dos campos", "BR"): (-45.887, -23.180),
}


def build_internet_ixps() -> None:
    print("1. PeeringDB Internet Exchange Points (IXPs)...")
    ixs, facs, ixfacs = fetch_peeringdb_tables()

    fac_by_id: dict[int, tuple[float, float, str]] = {}
    city_coords: dict[tuple[str, str], list[tuple[float, float]]] = {}
    for f in facs:
        lat, lon = f.get("latitude"), f.get("longitude")
        if lat is None or lon is None:
            continue
        lat_f, lon_f = float(lat), float(lon)
        if abs(lat_f) < 1e-4 and abs(lon_f) < 1e-4:
            continue
        if not (-90 <= lat_f <= 90 and -180 <= lon_f <= 180):
            continue
        cc = (f.get("country") or "").strip().upper()
        fac_by_id[f["id"]] = (lon_f, lat_f, cc)
        nc = norm_city(f.get("city") or "")
        if nc and cc:
            city_coords.setdefault((nc, cc), []).append((lon_f, lat_f))

    ix_facs: dict[int, list[tuple[float, float, str]]] = {}
    for rel in ixfacs:
        if rel.get("status") != "ok":
            continue
        fid = rel.get("fac_id")
        if fid in fac_by_id:
            ix_facs.setdefault(rel["ix_id"], []).append(fac_by_id[fid])

    features: list[dict] = []
    for ix in ixs:
        if ix.get("status") != "ok":
            continue
        ix_id = ix["id"]
        cc = (ix.get("country") or "").strip().upper()
        city = (ix.get("city") or "").strip()
        net_count = int(ix.get("net_count") or ix.get("ixf_net_count") or 0)
        fac_count = int(ix.get("fac_count") or 0)
        # Skip empty/inactive stub IXPs with 0 peers to keep map high-signal
        if net_count < 1:
            continue

        coords: tuple[float, float] | None = None
        matched_facs = ix_facs.get(ix_id, [])
        if matched_facs:
            same_cc = [(lo, la) for lo, la, fcc in matched_facs if fcc == cc]
            pts = same_cc if same_cc else [(lo, la) for lo, la, _ in matched_facs]
            coords = (statistics.median(p[0] for p in pts), statistics.median(p[1] for p in pts))
        else:
            nc = norm_city(city)
            if (nc, cc) in city_coords:
                pts = city_coords[(nc, cc)]
                coords = (statistics.median(p[0] for p in pts), statistics.median(p[1] for p in pts))
            elif (nc, cc) in CITY_FALLBACK_COORDS:
                coords = CITY_FALLBACK_COORDS[(nc, cc)]

        if coords is None:
            continue

        website = (ix.get("website") or "").strip()
        if website and not website.startswith(("http://", "https://")):
            website = "https://" + website

        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [round(coords[0], 4), round(coords[1], 4)],
            },
            "properties": {
                "id": ix_id,
                "name": (ix.get("name") or "IXP").strip(),
                "city": city,
                "country": cc,
                "netCount": net_count,
                "facCount": fac_count,
                "website": website,
                "region": (ix.get("region_continent") or "Other").strip(),
            },
        })

    features.sort(key=lambda f: f["properties"]["netCount"], reverse=True)
    write_geojson(OUT / "internet-ixps.geojson", features)


def build_root_dns() -> None:
    print("2. DNS Root Server Anycast Sites (root-servers.org)...")
    text = fetch_bytes("https://root-servers.org/map-data.js").decode("utf-8", errors="replace")

    m_roots = re.search(r"const\s+roots\s*=\s*new\s+Map\((\[.*?\])\);", text, re.DOTALL)
    m_sites = re.search(r"const\s+sites\s*=\s*(\[.*?\]);", text, re.DOTALL)
    if not m_roots or not m_sites:
        raise RuntimeError("Could not parse roots/sites from root-servers.org/map-data.js")

    roots_list = json.loads(m_roots.group(1))
    roots_meta = {letter: meta for letter, meta in roots_list}
    sites = json.loads(m_sites.group(1))

    features: list[dict] = []
    for s in sites:
        lat, lon = s.get("lat"), s.get("lon")
        if lat is None or lon is None:
            continue
        lat_f, lon_f = float(lat), float(lon)
        if not (-90 <= lat_f <= 90 and -180 <= lon_f <= 180):
            continue
        letter = str(s.get("root") or "").strip().upper()
        meta = roots_meta.get(letter, {})
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [round(lon_f, 4), round(lat_f, 4)],
            },
            "properties": {
                "letter": letter,
                "operator": str(meta.get("operator") or f"{letter}-Root Operator"),
                "town": str(s.get("town") or "").strip(),
                "country": str(s.get("country") or "").strip().upper(),
                "ipv4": str(meta.get("ipv4") or "") if s.get("ipv4") else "",
                "ipv6": str(meta.get("ipv6") or "") if s.get("ipv6") else "",
                "asn": int(meta.get("asn") or 0),
                "instances": int(s.get("instances") or 1),
            },
        })

    write_geojson(OUT / "root-dns.geojson", features)


def build_maritime_chokepoints() -> None:
    print("3. Strategic Maritime Chokepoints (IMF PortWatch / EIA / UNCTAD)...")
    chokepoints = [
        # portwatchId maps to IMF PortWatch Daily_Chokepoints_Data.portid when available.
        {
            "name": "Suez Canal",
            "coords": [32.345, 30.585],
            "portwatchId": "chokepoint1",
            "region": "Middle East / North Africa",
            "countries": "Egypt",
            "dailyTransits": "55–68/day baseline (~30–35/day post-Red Sea crisis)",
            "tradeShare": "~12% of global seaborne trade · ~30% of global container traffic",
            "oilFlow": "8.8 mb/d crude & refined products (pre-rerouting) · ~8% global LNG",
            "constraints": "193 km long · 205–313 m wide · 20.1 m max draft (Suezmax)",
            "riskLevel": "Critical",
            "disruptionRisks": "Red Sea drone/missile attacks (2023–25 rerouting), grounding blockages (Ever Given 2021), canal congestion",
            "citation": "IMF PortWatch · US EIA World Oil Transit Chokepoints (2024) · UNCTAD Review of Maritime Transport",
        },
        {
            "name": "Strait of Malacca",
            "coords": [101.200, 2.550],
            "portwatchId": "chokepoint5",
            "region": "Southeast Asia",
            "countries": "Malaysia / Indonesia / Singapore",
            "dailyTransits": "~250–260 vessels/day (90,000+ transits/year)",
            "tradeShare": "~25–30% of global seaborne trade · primary Indo-Pacific artery",
            "oilFlow": "~23.7 mb/d oil & products · ~40% of global LNG trade",
            "constraints": "900 km long · 2.8 km narrowest (Phillips Channel) · 25 m Malaccamax draft",
            "riskLevel": "Critical",
            "disruptionRisks": "Extreme vessel density, collision/grounding in Phillips Channel, seasonal haze, piracy & strategic blockade risk",
            "citation": "US EIA (2024) · IMF PortWatch · MPA Singapore",
        },
        {
            "name": "Strait of Hormuz",
            "coords": [56.450, 26.580],
            "portwatchId": "chokepoint6",
            "region": "Middle East / Persian Gulf",
            "countries": "Oman / Iran / UAE",
            "dailyTransits": "~100–120 vessels/day (tankers & LNG carriers)",
            "tradeShare": "~20% of global petroleum liquids · ~20% of global LNG (Qatar)",
            "oilFlow": "~20.9 mb/d crude, condensate & refined products",
            "constraints": "39 km narrowest · dual 3.2 km inbound/outbound traffic separation lanes",
            "riskLevel": "Critical",
            "disruptionRisks": "Geopolitical escalation, naval mining, tanker seizures, GPS spoofing; limited pipeline bypass capacity",
            "citation": "US EIA World Oil Transit Chokepoints (2024) · IMF PortWatch",
        },
        {
            "name": "Panama Canal",
            "coords": [-79.920, 9.080],
            "portwatchId": "chokepoint2",
            "region": "Central America",
            "countries": "Panama",
            "dailyTransits": "~32–38 vessels/day (cut to 22–24/day during 2023–24 drought)",
            "tradeShare": "~5% of global maritime trade · ~40% of US East Coast–Asia container trade",
            "oilFlow": "~2.1 mb/d petroleum products & US Gulf LNG/LPG exports",
            "constraints": "82 km long · Neopanamax locks 55 m wide × 15.2 m max draft",
            "riskLevel": "Critical",
            "disruptionRisks": "El Niño freshwater shortage in Gatun Lake forcing draft & transit caps, multi-week queues, climate variability",
            "citation": "Panama Canal Authority (ACP) · IMF PortWatch · UNCTAD (2024)",
        },
        {
            "name": "Bab el-Mandeb Strait",
            "coords": [43.330, 12.580],
            "portwatchId": "chokepoint4",
            "region": "Red Sea / Horn of Africa",
            "countries": "Yemen / Djibouti / Eritrea",
            "dailyTransits": "~55–65/day baseline (~20–25/day during Red Sea crisis)",
            "tradeShare": "~12% of global seaborne trade (southern lock to Suez Canal)",
            "oilFlow": "~8.6 mb/d oil & products · ~4.1 Bcf/d LNG (pre-2024)",
            "constraints": "29 km total width; Perim Island splits into 3 km eastern & 25 km western channels",
            "riskLevel": "Critical",
            "disruptionRisks": "Anti-ship missiles, sea drones & vessel hijackings forcing 10–14 day Cape of Good Hope reroutes",
            "citation": "IMF PortWatch · US EIA (2024) · UKMTO",
        },
        {
            "name": "Turkish Straits (Bosporus & Dardanelles)",
            "coords": [29.080, 41.180],
            "portwatchId": "chokepoint3",
            "region": "Black Sea / Eastern Mediterranean",
            "countries": "Turkey",
            "dailyTransits": "~105–115 vessels/day (~40,000/year)",
            "tradeShare": "Primary Black Sea grain, fertilizer, steel & Caspian crude gateway",
            "oilFlow": "~3.4 mb/d Kazakh (CPC), Azerbaijani & Russian crude exports",
            "constraints": "Bosporus narrowest 700 m · sharp 80° bends · strong surface currents",
            "riskLevel": "High",
            "disruptionRisks": "Black Sea conflict & floating mines, one-way pilotage delays, dense Istanbul ferry traffic, fog closures",
            "citation": "US EIA (2024) · Turkish Ministry of Transport · IMF PortWatch",
        },
        {
            "name": "Strait of Gibraltar",
            "coords": [-5.600, 35.970],
            "portwatchId": "chokepoint8",
            "region": "Western Mediterranean / Atlantic",
            "countries": "Spain / Morocco / Gibraltar",
            "dailyTransits": "~250–300 vessels/day (100,000+ transits/year)",
            "tradeShare": "~18% of global seaborne trade (sole natural Med–Atlantic exit)",
            "oilFlow": "~5.5 mb/d crude, refined fuels & Algerian/Med LNG",
            "constraints": "14.3 km narrowest · deep >300 m sill · strong opposing Atlantic/Med currents",
            "riskLevel": "High",
            "disruptionRisks": "Dense crossing ferry traffic between Algeciras & Tanger-Med, severe Levante gales, vessel collisions",
            "citation": "IMF PortWatch · EMSA · Port of Algeciras Authority",
        },
        {
            "name": "English Channel (Dover Strait)",
            "coords": [1.550, 51.050],
            "portwatchId": "chokepoint9",
            "region": "Northern Europe",
            "countries": "United Kingdom / France",
            "dailyTransits": "~400–500 commercial vessels/day (world's busiest shipping lane)",
            "tradeShare": "Core gateway to Rotterdam, Antwerp-Bruges, Hamburg & UK ports",
            "oilFlow": "~4.0+ mb/d North Sea/Atlantic crude, refined products & LNG",
            "constraints": "33.3 km narrowest · mandatory Traffic Separation Scheme (TSS)",
            "riskLevel": "High",
            "disruptionRisks": "Extreme collision exposure with cross-channel ferries, winter storms, shifting sandbanks (Goodwin Sands)",
            "citation": "UK Maritime & Coastguard Agency · IMF PortWatch · EMSA",
        },
        {
            "name": "Danish Straits (Great Belt & Øresund)",
            "coords": [10.950, 55.350],
            "portwatchId": "chokepoint10",
            "region": "Northern Europe / Baltic Sea",
            "countries": "Denmark / Sweden",
            "dailyTransits": "~160–180 vessels/day (~60,000/year)",
            "tradeShare": "Sole maritime gateway for 9 Baltic Sea economies",
            "oilFlow": "~3.2 mb/d Baltic & Russian crude oil exports (Primorsk / Ust-Luga)",
            "constraints": "Great Belt max draft 15.4 m (Baltimax) · 65 m air draft under bridge",
            "riskLevel": "High",
            "disruptionRisks": "Aging 'shadow fleet' tanker spill risk, winter sea ice, shallow shoals & subsea cable/pipeline vulnerability",
            "citation": "US EIA (2024) · Danish Maritime Authority · HELCOM",
        },
        {
            "name": "Taiwan Strait",
            "coords": [119.500, 24.150],
            "portwatchId": "chokepoint11",
            "region": "East Asia",
            "countries": "Taiwan / China",
            "dailyTransits": "~200+ vessels/day (nearly half of global container fleet transits/yr)",
            "tradeShare": "~40–48% of global container ship tonnage passes annually",
            "oilFlow": "~4.5+ mb/d crude & LNG bound for Japan, South Korea & North China",
            "constraints": "130 km narrowest · ~60 m average depth · seasonal typhoon corridor",
            "riskLevel": "Critical",
            "disruptionRisks": "Geopolitical military exercises/blockade scenarios, summer typhoons, heavy coastal fishing traffic",
            "citation": "CSIS China Power · IMF PortWatch · UNCTAD",
        },
        {
            "name": "Cape of Good Hope",
            "coords": [18.450, -34.550],
            "portwatchId": "chokepoint7",
            "region": "Southern Africa",
            "countries": "South Africa",
            "dailyTransits": "~80–135 vessels/day (+85% surge during 2024 Red Sea rerouting)",
            "tradeShare": "Primary global Suez bypass & major Atlantic–Indian Ocean trade hinge",
            "oilFlow": "~6.0–9.2 mb/d crude & LNG (surged during Red Sea diversions)",
            "constraints": "Open ocean passage · no width/draft limits · adds ~3,500 nm / 10–14 days vs Suez",
            "riskLevel": "Elevated",
            "disruptionRisks": "Rogue waves (Agulhas Current vs Southern Ocean swells), winter storm delays, South African port bunker congestion",
            "citation": "IMF PortWatch · US EIA (2024) · Lloyd's List Intelligence",
        },
        {
            "name": "Cape Horn & Strait of Magellan",
            "coords": [-67.250, -56.100],
            "portwatchId": "chokepoint21",
            "region": "South America",
            "countries": "Chile / Argentina",
            "dailyTransits": "~10–15 vessels/day (bulk, Capesize & Panama bypasses)",
            "tradeShare": "Strategic deep-water bypass for vessels exceeding Panama Neopanamax limits",
            "oilFlow": "~0.4 mb/d regional crude & South American bulk/LNG shipments",
            "constraints": "Open Drake Passage (800 km) or narrow 3.3 km Strait of Magellan",
            "riskLevel": "Elevated",
            "disruptionRisks": "Furious 50s hurricane-force winds, 15 m+ waves, katabatic gusts, extreme remoteness for salvage",
            "citation": "DIRECTEMAR Chile · UNCTAD · IMF PortWatch",
        },
        {
            "name": "Sunda Strait",
            "coords": [105.750, -6.050],
            "portwatchId": "chokepoint19",
            "region": "Southeast Asia",
            "countries": "Indonesia (Java / Sumatra)",
            "dailyTransits": "~55–65 vessels/day",
            "tradeShare": "Secondary Indian Ocean–Java Sea & Australian bulk corridor",
            "oilFlow": "~1.2 mb/d regional refined products, coal & crude",
            "constraints": "24 km narrowest · shallow <20 m north end excludes laden VLCCs",
            "riskLevel": "Elevated",
            "disruptionRisks": "Active Anak Krakatau volcano & tsunami hazard, strong tidal currents, dense Java–Sumatra ferry crossings",
            "citation": "UNCTAD · US EIA · Indonesian Hydrographic Office",
        },
        {
            "name": "Lombok Strait",
            "coords": [115.720, -8.650],
            "portwatchId": "chokepoint15",
            "region": "Southeast Asia",
            "countries": "Indonesia (Bali / Lombok)",
            "dailyTransits": "~35–45 vessels/day (Capesize & post-Malaccamax VLCCs)",
            "tradeShare": "Premier deep-water Malacca bypass (~3.5 days longer) & Australia–China iron ore route",
            "oilFlow": "~1.8 mb/d ultra-large crude & Australian LNG exports",
            "constraints": "20 km narrowest · deep >250 m channel accommodates largest ships afloat",
            "riskLevel": "Elevated",
            "disruptionRisks": "Strong Indonesian Throughflow currents, seismic/tsunami zone, busy Bali–Lombok crossings",
            "citation": "US EIA · Australian Bureau of Resources · IMF PortWatch",
        },
        {
            "name": "Luzon Strait (Bashi Channel)",
            "coords": [121.400, 20.550],
            "portwatchId": "chokepoint14",
            "region": "East / Southeast Asia",
            "countries": "Philippines / Taiwan",
            "dailyTransits": "~130–150 vessels/day",
            "tradeShare": "Key South China Sea–Pacific container, bulk & subsea fiber gateway",
            "oilFlow": "~3.5 mb/d crude, LNG & iron ore bound for Japan/Korea/China",
            "constraints": "250 km wide archipelago channels · deep >1,000 m trenches",
            "riskLevel": "High",
            "disruptionRisks": "Frequent Category 5 super-typhoons, submarine landslides severing fiber cables, geopolitical naval chokepoint",
            "citation": "IMF PortWatch · TeleGeography · CSIS",
        },
        {
            "name": "Korea Strait (Tsushima Strait)",
            "coords": [129.400, 34.450],
            "portwatchId": "chokepoint12",
            "region": "Northeast Asia",
            "countries": "South Korea / Japan",
            "dailyTransits": "~180–200 vessels/day",
            "tradeShare": "Primary Northeast Asia maritime nexus serving Busan & Sea of Japan",
            "oilFlow": "~2.8 mb/d crude, LNG & petrochemical flows to Korea & Japan",
            "constraints": "180 km overall width · 47 km Western & Eastern Channels flanking Tsushima",
            "riskLevel": "Elevated",
            "disruptionRisks": "Heavy container/feeder congestion around Busan, seasonal typhoons & fog, regional military tensions",
            "citation": "IMF PortWatch · Ministry of Oceans & Fisheries (ROK)",
        },
        {
            "name": "Northern Sea Route (Vilkitsky & Bering Straits)",
            "coords": [104.500, 77.950],
            "portwatchId": "chokepoint26",
            "region": "Arctic Ocean",
            "countries": "Russia (Arctic Coast)",
            "dailyTransits": "~3–6 vessels/day seasonal (~36M tons cargo/year, mostly LNG/minerals)",
            "tradeShare": "Emerging Arctic shortcut: ~35–40% shorter Europe–East Asia vs Suez",
            "oilFlow": "~0.8 mb/d oil-equivalent (Yamal LNG & Arctic crude shipments)",
            "constraints": "Ice-class hull & nuclear icebreaker escort required · narrow Vilkitsky Strait (56 km)",
            "riskLevel": "Elevated",
            "disruptionRisks": "Unpredictable multi-year sea ice, polar darkness, lack of search-and-rescue/ports, Western sanctions",
            "citation": "Arctic Council (PAME) · Center for High North Logistics (2024)",
        },
        {
            "name": "Florida Straits & Gulf Energy Exit",
            "coords": [-80.850, 24.300],
            "region": "North America / Caribbean",
            "countries": "United States / Cuba / Bahamas",
            "dailyTransits": "~160–180 vessels/day",
            "tradeShare": "Primary Gulf of Mexico gateway for US energy, grain & petrochemical exports",
            "oilFlow": "~4.1 mb/d US crude/refined exports · ~11 Bcf/d US Gulf LNG",
            "constraints": "150 km wide · strong 3–5 knot Gulf Stream current",
            "riskLevel": "High",
            "disruptionRisks": "Major Atlantic hurricanes shutting Gulf ports & terminals, dense cruise/tanker traffic",
            "citation": "US EIA · US Maritime Administration (MARAD) · IMF PortWatch",
        },
    ]

    features = [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": cp["coords"]},
            "properties": {k: v for k, v in cp.items() if k != "coords"},
        }
        for cp in chokepoints
    ]
    write_geojson(OUT / "maritime-chokepoints.geojson", features)


def build_major_ports() -> None:
    print("4. Major Global Ports (Container, Energy/LNG & Bulk)...")
    # Tuple: (name, country, region, type, lon, lat, throughput, scale, rank, citation)
    # scale: normalized 4..50 visual throughput weight
    ports = [
        # Top Container Mega-Ports (Asia)
        ("Port of Shanghai", "China", "East Asia", "Container", 121.85, 31.23, "49.2M TEU/yr", 49.2, "#1 Global Container Port", "Lloyd's List One Hundred Ports 2024"),
        ("Port of Singapore", "Singapore", "Southeast Asia", "Container", 103.82, 1.26, "39.0M TEU/yr", 39.0, "#2 Global Container · #1 Transshipment & Bunkering", "MPA Singapore · Lloyd's List 2024"),
        ("Port of Ningbo-Zhoushan", "China", "East Asia", "Multi-purpose", 121.95, 29.88, "35.3M TEU · 1.32B tons/yr", 36.0, "#3 Global Container · #1 Total Cargo Tonnage", "Lloyd's List 2024"),
        ("Port of Shenzhen", "China", "East Asia", "Container", 114.27, 22.56, "29.9M TEU/yr", 29.9, "#4 Global Container Port", "Lloyd's List 2024"),
        ("Port of Qingdao", "China", "East Asia", "Multi-purpose", 120.32, 36.06, "28.8M TEU · 700M tons/yr", 28.8, "#5 Global Container · Major Iron Ore & Crude Hub", "Lloyd's List 2024"),
        ("Port of Guangzhou", "China", "East Asia", "Container", 113.62, 22.68, "25.4M TEU/yr", 25.4, "#6 Global Container Port", "Lloyd's List 2024"),
        ("Port of Busan", "South Korea", "East Asia", "Container", 129.06, 35.10, "23.2M TEU/yr", 23.2, "#7 Global Container · Northeast Asia Transshipment Hub", "Lloyd's List 2024"),
        ("Port of Tianjin", "China", "East Asia", "Multi-purpose", 117.75, 38.99, "22.2M TEU/yr", 22.2, "#8 Global Container · Beijing Gateway", "Lloyd's List 2024"),
        ("Port of Hong Kong", "Hong Kong SAR", "East Asia", "Container", 114.13, 22.33, "14.4M TEU/yr", 14.4, "#11 Global Container Port", "Lloyd's List 2024"),
        ("Port Klang", "Malaysia", "Southeast Asia", "Container", 101.36, 3.00, "14.1M TEU/yr", 14.1, "#12 Global Container · Malacca Hub", "Lloyd's List 2024"),
        ("Port of Xiamen", "China", "East Asia", "Container", 118.06, 24.49, "12.6M TEU/yr", 12.6, "#13 Global Container Port", "Lloyd's List 2024"),
        ("Port of Tanjung Pelepas", "Malaysia", "Southeast Asia", "Container", 103.55, 1.36, "10.5M TEU/yr", 10.5, "#15 Global Container · Maersk Transshipment Hub", "Lloyd's List 2024"),
        ("Port of Taicang (Suzhou)", "China", "East Asia", "Container", 121.22, 31.64, "8.0M TEU/yr", 8.0, "Top 20 Global Container · Yangtze Delta", "Lloyd's List 2024"),
        ("Port of Laem Chabang", "Thailand", "Southeast Asia", "Container", 100.88, 13.08, "8.9M TEU/yr", 8.9, "#19 Global Container · Thailand Gateway", "Lloyd's List 2024"),
        ("Port of Kaohsiung", "Taiwan", "East Asia", "Container", 120.28, 22.60, "8.8M TEU/yr", 8.8, "#20 Global Container · Taiwan Strait Hub", "Lloyd's List 2024"),
        ("Port of Ho Chi Minh (Cat Lai / Cai Mep)", "Vietnam", "Southeast Asia", "Container", 107.02, 10.52, "12.8M TEU/yr combined", 12.8, "Fastest-Growing SE Asia Export Complex", "Lloyd's List 2024"),
        ("Port of Tanjung Priok (Jakarta)", "Indonesia", "Southeast Asia", "Container", 106.88, -6.10, "7.3M TEU/yr", 7.3, "#1 Indonesian Container Gateway", "Lloyd's List 2024"),
        ("Port of Manila", "Philippines", "Southeast Asia", "Container", 120.96, 14.59, "5.3M TEU/yr", 5.3, "#1 Philippine Maritime Gateway", "Lloyd's List 2024"),
        ("Port of Tokyo", "Japan", "East Asia", "Container", 139.78, 35.61, "4.6M TEU/yr", 4.6, "#1 Japanese Container Port", "Lloyd's List 2024"),
        ("Port of Yokohama", "Japan", "East Asia", "Multi-purpose", 139.67, 35.45, "3.0M TEU · Major Auto & LNG", 5.5, "Major Japan Pacific Deep-Water Hub", "Japan MLIT"),
        ("Port of Nagoya", "Japan", "East Asia", "Multi-purpose", 136.85, 35.03, "2.7M TEU · 165M tons/yr", 6.5, "#1 Japanese Cargo Tonnage & Auto Export", "Japan MLIT"),
        ("Port of Kobe", "Japan", "East Asia", "Container", 135.22, 34.67, "2.8M TEU/yr", 4.5, "Kansai International Container Hub", "Japan MLIT"),
        ("Port of Dalian", "China", "East Asia", "Multi-purpose", 121.66, 38.93, "5.0M TEU · Oil & Grain", 8.0, "Northeast China Deep-Water Hub", "Lloyd's List 2024"),
        ("Port of Qinhuangdao", "China", "East Asia", "Bulk", 119.62, 39.91, "200M+ tons coal/yr", 9.0, "Major Chinese Domestic Coal Hub", "UNCTAD"),

        # South Asia & Middle East
        ("Port of Jebel Ali (Dubai)", "UAE", "Middle East", "Container", 55.06, 25.01, "14.5M TEU/yr", 14.5, "#10 Global Container · #1 Middle East Hub", "DP World · Lloyd's List 2024"),
        ("Port of Colombo", "Sri Lanka", "South Asia", "Container", 79.84, 6.95, "7.0M TEU/yr", 7.0, "#1 South Asia Transshipment Hub", "Lloyd's List 2024"),
        ("Port of Mundra", "India", "South Asia", "Multi-purpose", 69.71, 22.74, "7.4M TEU · 180M tons/yr", 8.5, "#1 Indian Container & Private Mega-Port", "Adani Ports · Lloyd's List 2024"),
        ("Jawaharlal Nehru Port (Nhava Sheva)", "India", "South Asia", "Container", 72.95, 18.95, "6.4M TEU/yr", 6.4, "#2 Indian Container Gateway (Mumbai)", "Lloyd's List 2024"),
        ("Port of Chennai", "India", "South Asia", "Container", 80.30, 13.09, "2.0M TEU/yr", 4.5, "Bay of Bengal Industrial Gateway", "Indian Ports Assoc."),
        ("Port of Karachi", "Pakistan", "South Asia", "Container", 66.98, 24.84, "2.2M TEU/yr", 4.5, "#1 Pakistani Maritime Gateway", "UNCTAD"),
        ("Port of Chittagong", "Bangladesh", "South Asia", "Container", 91.80, 22.31, "3.1M TEU/yr", 5.0, "#1 Bangladesh Apparel Export Port", "Lloyd's List 2024"),
        ("Port of Fujairah", "UAE", "Middle East", "Energy & LNG", 56.37, 25.18, "Top 3 Global Bunkering · Crude Bypass", 12.5, "Strategic Outside-Hormuz Oil & Bunkering Hub", "Port of Fujairah · EIA"),
        ("Ras Tanura Oil Terminal", "Saudi Arabia", "Middle East", "Energy & LNG", 50.16, 26.64, "~6.5 mb/d export capacity", 18.0, "World's Largest Offshore Crude Oil Loading Terminal", "Saudi Aramco · US EIA"),
        ("Ras Laffan LNG Terminal", "Qatar", "Middle East", "Energy & LNG", 51.55, 25.92, "~77M tons LNG/yr", 17.5, "World's Largest LNG Export Facility", "QatarEnergy · IGU"),
        ("Kharg Island Terminal", "Iran", "Middle East", "Energy & LNG", 50.32, 29.24, "~90% of Iranian crude exports", 10.0, "Primary Persian Gulf Crude Export Terminal", "US EIA"),
        ("Port of Jeddah", "Saudi Arabia", "Middle East", "Container", 39.15, 21.48, "5.6M TEU/yr", 6.0, "#1 Red Sea Container Port", "Lloyd's List 2024"),
        ("Port of Salalah", "Oman", "Middle East", "Container", 54.00, 16.94, "3.8M TEU/yr", 5.5, "Strategic Arabian Sea Transshipment Hub", "APM Terminals · Lloyd's List"),
        ("King Abdullah / Yanbu Terminal", "Saudi Arabia", "Middle East", "Energy & LNG", 38.06, 24.08, "East-West Pipeline Red Sea Oil Exit", 8.5, "Red Sea Strategic Crude Bypass Terminal", "US EIA"),
        ("Port Said (SCCT)", "Egypt", "Middle East", "Container", 32.35, 31.26, "4.4M TEU/yr", 6.5, "Northern Suez Canal Gateway Hub", "Lloyd's List 2024"),
        ("Port of Damietta", "Egypt", "Middle East", "Multi-purpose", 31.76, 31.46, "2.0M TEU · LNG Export", 5.0, "Eastern Med Container & LNG Hub", "UNCTAD"),

        # Europe (North Sea, Med, Baltic, Black Sea)
        ("Port of Rotterdam", "Netherlands", "Europe", "Multi-purpose", 4.08, 51.95, "13.4M TEU · 439M tons/yr", 16.5, "#1 European Port · Europe's Energy & Container Gateway", "Port of Rotterdam · Lloyd's List 2024"),
        ("Port of Antwerp-Bruges", "Belgium", "Europe", "Multi-purpose", 4.30, 51.30, "12.5M TEU · 271M tons/yr", 14.0, "#2 European Container · #1 European Petrochemical Cluster", "Lloyd's List 2024"),
        ("Port of Hamburg", "Germany", "Europe", "Container", 9.93, 53.53, "7.7M TEU/yr", 9.0, "#3 European Container · Germany's Rail-Sea Hub", "Lloyd's List 2024"),
        ("Port of Bremerhaven", "Germany", "Europe", "Container", 8.55, 53.56, "4.2M TEU · #1 European Auto Hub", 6.2, "Major North Sea Container & Ro-Ro Terminal", "Lloyd's List 2024"),
        ("Port of Felixstowe", "United Kingdom", "Europe", "Container", 1.32, 51.95, "3.3M TEU/yr", 5.8, "#1 UK Container Port (~48% UK container trade)", "Port of Felixstowe"),
        ("Port of Southampton / London Gateway", "United Kingdom", "Europe", "Container", -1.42, 50.89, "3.6M TEU/yr combined", 5.5, "UK Deep-Water Asia-Europe Hub", "DP World UK"),
        ("HAROPA Port of Le Havre", "France", "Europe", "Multi-purpose", 0.12, 49.48, "2.6M TEU · 82M tons/yr", 5.5, "#1 French Container & Paris Maritime Gateway", "HAROPA Port"),
        ("Port of Marseille-Fos", "France", "Europe", "Energy & LNG", 4.88, 43.42, "72M tons/yr · Major LNG & Oil", 6.5, "#1 French Cargo Tonnage & Med Energy Hub", "Port of Marseille"),
        ("Port of Algeciras", "Spain", "Europe", "Container", -5.43, 36.13, "4.7M TEU · 105M tons/yr", 7.2, "Gibraltar Strait Deep-Water Transshipment Hub", "Lloyd's List 2024"),
        ("Port of Valencia", "Spain", "Europe", "Container", -0.32, 39.44, "4.8M TEU/yr", 7.3, "#1 Western Mediterranean Container Gateway", "Lloyd's List 2024"),
        ("Port of Barcelona", "Spain", "Europe", "Multi-purpose", 2.16, 41.34, "3.3M TEU · LNG & Cruise Hub", 5.5, "Iberian Med Trade & Energy Hub", "Port de Barcelona"),
        ("Port of Piraeus", "Greece", "Europe", "Container", 23.62, 37.94, "5.1M TEU/yr", 7.8, "#1 Eastern Mediterranean Container Hub", "COSCO / PPA · Lloyd's List 2024"),
        ("Port of Gioia Tauro", "Italy", "Europe", "Container", 15.89, 38.45, "3.6M TEU/yr", 5.6, "#1 Italian Transshipment Container Port", "Lloyd's List 2024"),
        ("Port of Genoa", "Italy", "Europe", "Multi-purpose", 8.90, 44.40, "2.7M TEU · 66M tons/yr", 5.8, "Northern Italy Industrial & Crude Gateway", "Ports of Genoa"),
        ("Port of Trieste", "Italy", "Europe", "Energy & LNG", 13.76, 45.64, "56M tons/yr · TAL Alpine Crude Pipeline", 6.0, "#1 Italian Tonnage & Central Europe Oil Gateway", "Port of Trieste"),
        ("Port of Gothenburg", "Sweden", "Europe", "Multi-purpose", 11.86, 57.69, "0.9M TEU · 39M tons/yr", 5.5, "#1 Nordic Port · Scandinavia's Ocean Gateway", "Port of Gothenburg"),
        ("Port of Oslo", "Norway", "Europe", "Multi-purpose", 10.74, 59.89, "0.26M TEU · Zero-Emission Urban Hub", 4.5, "#1 Norwegian General Cargo & Ro-Ro Port", "Oslo Havn"),
        ("Port of Gdansk", "Poland", "Europe", "Multi-purpose", 18.70, 54.40, "2.1M TEU · 81M tons/yr", 6.5, "#1 Baltic Deep-Water Container & Energy Hub", "Port of Gdansk"),
        ("Port of Klaipeda", "Lithuania", "Europe", "Energy & LNG", 21.12, 55.70, "33M tons · Baltic FSRU LNG Terminal", 4.8, "Key Eastern Baltic Ice-Free Port & LNG Hub", "Port of Klaipeda"),
        ("Port of Primorsk / St. Petersburg", "Russia", "Europe", "Energy & LNG", 28.62, 60.35, "~100M+ tons/yr (Baltic crude & cargo)", 8.0, "Primary Russian Baltic Crude & Trade Terminal", "US EIA · UNCTAD"),
        ("Port of Ambarli (Istanbul)", "Turkey", "Europe", "Container", 28.68, 40.97, "3.2M TEU/yr", 5.4, "#1 Turkish Container Complex (Marmara)", "Lloyd's List 2024"),
        ("Port of Constanta", "Romania", "Europe", "Bulk", 28.66, 44.14, "92M tons/yr · Black Sea Grain Hub", 6.8, "#1 Black Sea EU Grain & Energy Gateway", "Port of Constanta"),
        ("Port of Novorossiysk", "Russia", "Europe", "Energy & LNG", 37.80, 44.72, "160M tons/yr · CPC Crude & Grain", 10.5, "#1 Black Sea Cargo & Kazakh CPC Oil Export Port", "US EIA · UNCTAD"),

        # Africa
        ("Port of Tanger-Med", "Morocco", "Africa", "Container", -5.50, 35.89, "8.6M TEU/yr", 10.2, "#1 African & Mediterranean Container Port", "Tanger Med · Lloyd's List 2024"),
        ("Port of Durban", "South Africa", "Africa", "Container", 31.04, -29.87, "2.6M TEU/yr", 5.8, "#1 Sub-Saharan Container & Auto Gateway", "Transnet"),
        ("Port of Richards Bay", "South Africa", "Africa", "Bulk", 32.08, -28.80, "~80M tons/yr coal & bulk", 6.8, "Africa's Largest Bulk Export Terminal", "Transnet"),
        ("Port of Cape Town", "South Africa", "Africa", "Multi-purpose", 18.43, -33.90, "0.9M TEU · Suez Reroute Bunker Hub", 5.2, "Strategic Cape of Good Hope Logistics & Refuel Port", "Transnet"),
        ("Port of Alexandria", "Egypt", "Africa", "Multi-purpose", 29.87, 31.19, "1.8M TEU · 60% of Egyptian foreign trade", 5.0, "Primary Egyptian Mediterranean Import Gateway", "UNCTAD"),
        ("Port of Mombasa", "Kenya", "Africa", "Container", 39.65, -4.06, "1.6M TEU/yr", 4.8, "#1 East African Container Gateway", "Kenya Ports Authority"),
        ("Port of Djibouti", "Djibouti", "Africa", "Multi-purpose", 43.11, 11.60, "1.0M TEU · Bab el-Mandeb & Ethiopia Hub", 5.0, "Strategic Horn of Africa Chokepoint Port", "IMF PortWatch"),
        ("Port of Lagos (Apapa / Lekki)", "Nigeria", "Africa", "Multi-purpose", 3.38, 6.44, "1.7M TEU · West Africa Deep-Water Hub", 5.2, "#1 West African Economic Gateway", "Nigerian Ports Authority"),

        # North America
        ("Port of Los Angeles", "United States", "North America", "Container", -118.26, 33.74, "8.6M TEU/yr", 11.5, "#1 US Container Port (San Pedro Bay)", "Port of LA · Lloyd's List 2024"),
        ("Port of Long Beach", "United States", "North America", "Container", -118.21, 33.75, "8.0M TEU/yr", 10.8, "#2 US Container Port (16.6M TEU w/ LA)", "Port of Long Beach · Lloyd's List 2024"),
        ("Port of New York & New Jersey", "United States", "North America", "Container", -74.14, 40.68, "7.8M TEU/yr", 10.5, "#1 US East Coast Container Gateway", "PANYNJ · Lloyd's List 2024"),
        ("Port of Savannah", "United States", "North America", "Container", -81.14, 32.13, "4.9M TEU/yr", 7.8, "Fastest-Growing US East Coast Container Hub", "GPA · Lloyd's List 2024"),
        ("Port of Houston", "United States", "North America", "Energy & LNG", -95.02, 29.73, "3.8M TEU · 309M tons/yr", 13.5, "#1 US Foreign Tonnage · Petrochemical & Crude Hub", "Port Houston · USACE"),
        ("Sabine Pass & Corpus Christi LNG/Crude", "United States", "North America", "Energy & LNG", -93.87, 29.74, "~30M tons LNG · ~2.4 mb/d crude", 13.0, "#1 US LNG & Crude Export Corridor", "US EIA · FERC"),
        ("Port of Virginia (Norfolk)", "United States", "North America", "Container", -76.33, 36.93, "3.3M TEU · Deepest US East Coast Harbor", 5.8, "Major US East Coast Deep-Water & Coal Port", "Port of Virginia"),
        ("Port of Charleston", "United States", "North America", "Container", -79.92, 32.80, "2.5M TEU/yr", 5.0, "Deepest SE US Container Harbor (52 ft)", "SC Ports"),
        ("Port of Oakland", "United States", "North America", "Container", -122.31, 37.80, "2.1M TEU/yr", 4.8, "Northern California Ag & Tech Export Hub", "Port of Oakland"),
        ("Northwest Seaport Alliance (Seattle/Tacoma)", "United States", "North America", "Container", -122.37, 47.58, "3.0M TEU/yr", 5.5, "Pacific Northwest Trans-Pacific Gateway", "NWSA"),
        ("Port of Vancouver", "Canada", "North America", "Multi-purpose", -123.09, 49.29, "3.1M TEU · 150M tons/yr", 7.8, "#1 Canadian Port · Grain, Potash & Coal", "Port of Vancouver"),
        ("Port of Montreal", "Canada", "North America", "Container", -73.54, 45.52, "1.5M TEU/yr", 4.5, "St. Lawrence Seaway North Atlantic Hub", "Port of Montreal"),
        ("Port of Manzanillo", "Mexico", "North America", "Container", -104.30, 19.06, "3.7M TEU/yr", 6.0, "#1 Mexican Container Port (Pacific)", "Lloyd's List 2024"),
        ("Port of Veracruz", "Mexico", "North America", "Multi-purpose", -96.13, 19.21, "1.2M TEU · Gulf Auto & Grain Hub", 4.6, "Historic Mexican Gulf Maritime Gateway", "ASIPONA"),

        # Latin America & Caribbean
        ("Port of Colón / Manzanillo (MIT)", "Panama", "Latin America", "Container", -79.88, 9.37, "4.9M TEU/yr", 7.8, "#1 Latin American Container Hub (Atlantic Panama)", "Lloyd's List 2024"),
        ("Port of Balboa", "Panama", "Latin America", "Container", -79.57, 8.95, "3.4M TEU/yr", 6.2, "Pacific Panama Canal Transshipment Hub", "Panama Maritime Authority"),
        ("Port of Santos", "Brazil", "Latin America", "Multi-purpose", -46.31, -23.96, "4.8M TEU · 173M tons/yr", 9.2, "#1 South American Port · Soy, Sugar & Coffee", "Santos Port Authority · Lloyd's List 2024"),
        ("Port of Tubarão / Ponta da Madeira", "Brazil", "Latin America", "Bulk", -40.24, -20.29, "~190M+ tons/yr iron ore", 9.5, "World's Largest Iron Ore Export Complex (Vale)", "Vale · UNCTAD"),
        ("Port of Cartagena", "Colombia", "Latin America", "Container", -75.53, 10.40, "3.3M TEU/yr", 5.8, "Premier Caribbean Transshipment Hub", "Lloyd's List 2024"),
        ("Port of Callao (Lima)", "Peru", "Latin America", "Multi-purpose", -77.15, -12.05, "2.8M TEU · Copper & Minerals", 5.6, "#1 Pacific South America Hub (plus Chancay mega-port)", "APN Peru"),
        ("Port of San Antonio / Valparaíso", "Chile", "Latin America", "Multi-purpose", -71.62, -33.59, "2.5M TEU · Copper & Lithium", 5.4, "Primary Chilean Pacific Export Gateway", "DIRECTEMAR"),
        ("Port of Buenos Aires", "Argentina", "Latin America", "Multi-purpose", -58.36, -34.59, "1.4M TEU · Río de la Plata Grain Hub", 4.8, "Argentina's Principal Maritime Gateway", "UNCTAD"),

        # Oceania
        ("Port Hedland", "Australia", "Oceania", "Bulk", 118.57, -20.31, "566M tons/yr iron ore", 16.5, "World's Largest Bulk Export Port (Pilbara Iron Ore)", "Pilbara Ports Authority 2024"),
        ("Port of Dampier / Gladstone", "Australia", "Oceania", "Energy & LNG", 116.71, -20.66, "170M+ tons · LNG & Iron Ore", 9.5, "Major Australian LNG & Bulk Export Hub", "Pilbara Ports Authority"),
        ("Port of Newcastle", "Australia", "Oceania", "Bulk", 151.79, -32.92, "165M tons/yr thermal coal", 8.5, "World's Largest Coal Export Port", "Port of Newcastle"),
        ("Port of Melbourne", "Australia", "Oceania", "Container", 144.91, -37.84, "3.2M TEU/yr", 5.8, "#1 Australian Container Port", "Port of Melbourne"),
        ("Port Botany (Sydney)", "Australia", "Oceania", "Container", 151.22, -33.97, "2.8M TEU/yr", 5.2, "#2 Australian Container Gateway", "NSW Ports"),
        ("Port of Tauranga / Auckland", "New Zealand", "Oceania", "Multi-purpose", 176.18, -37.66, "1.2M TEU · 25M tons/yr", 4.6, "#1 New Zealand Export & Container Hub", "Port of Tauranga"),
    ]

    features = [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": {
                "name": name,
                "country": country,
                "region": region,
                "type": ptype,
                "throughput": throughput,
                "scale": round(scale, 1),
                "rank": rank,
                "citation": citation,
            },
        }
        for name, country, region, ptype, lon, lat, throughput, scale, rank, citation in ports
    ]
    write_geojson(OUT / "major-ports.geojson", features)


def slerp_leg(p1: tuple[float, float], p2: tuple[float, float], max_deg: float = 4.0) -> list[list[float]]:
    """Interpolate a single maritime leg cleanly along a great circle, keeping endpoints exact."""
    deg = math.pi / 180.0
    lon1, lat1 = p1
    lon2, lat2 = p2

    def to_vec(lo: float, la: float) -> tuple[float, float, float]:
        return (
            math.cos(la * deg) * math.cos(lo * deg),
            math.cos(la * deg) * math.sin(lo * deg),
            math.sin(la * deg),
        )

    v1, v2 = to_vec(lon1, lat1), to_vec(lon2, lat2)
    dot = max(-1.0, min(1.0, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]))
    omega = math.acos(dot)
    ang_deg = omega / deg
    steps = max(1, int(math.ceil(ang_deg / max_deg)))
    sin_o = math.sin(omega)

    pts: list[list[float]] = []
    for i in range(steps + 1):
        t = i / steps
        if sin_o < 1e-6:
            x, y, z = v1
        else:
            a = math.sin((1 - t) * omega) / sin_o
            b = math.sin(t * omega) / sin_o
            x = a * v1[0] + b * v2[0]
            y = a * v1[1] + b * v2[1]
            z = a * v1[2] + b * v2[2]
        la = math.asin(max(-1.0, min(1.0, z))) / deg
        lo = math.atan2(y, x) / deg
        pts.append([round(lo, 3), round(la, 3)])
    return pts


def route_to_antimeridian_segments(waypoints: list[tuple[float, float]]) -> list[list[list[float]]]:
    """Build densified great-circle segments split cleanly at the +/-180 antimeridian."""
    raw: list[list[float]] = []
    for idx in range(len(waypoints) - 1):
        leg = slerp_leg(waypoints[idx], waypoints[idx + 1], max_deg=4.0)
        if idx > 0 and raw:
            leg = leg[1:]
        raw.extend(leg)

    segments: list[list[list[float]]] = [[]]
    for pt in raw:
        if segments[-1]:
            prev_lon, prev_lat = segments[-1][-1]
            cur_lon, cur_lat = pt
            if abs(cur_lon - prev_lon) > 180.0:
                # Interpolate latitude right at the antimeridian crossing
                if prev_lon > 0 and cur_lon < 0:
                    d1 = 180.0 - prev_lon
                    d2 = cur_lon + 180.0
                    frac = d1 / (d1 + d2) if (d1 + d2) > 0 else 0.5
                    cross_lat = round(prev_lat + frac * (cur_lat - prev_lat), 3)
                    segments[-1].append([180.0, cross_lat])
                    segments.append([[-180.0, cross_lat]])
                else:
                    d1 = prev_lon + 180.0
                    d2 = 180.0 - cur_lon
                    frac = d1 / (d1 + d2) if (d1 + d2) > 0 else 0.5
                    cross_lat = round(prev_lat + frac * (cur_lat - prev_lat), 3)
                    segments[-1].append([-180.0, cross_lat])
                    segments.append([[180.0, cross_lat]])
        segments[-1].append(pt)
    return [s for s in segments if len(s) >= 2]


def build_shipping_lanes() -> None:
    print("5. Global Ocean Shipping Corridors (Ocean-Routed Through Chokepoints)...")
    # Curated illustrative corridors through named chokepoints — not AIS tracks, measured
    # cargo flows, or navigational routes. Waypoints stay in open ocean / straits (no land cuts).
    corridors = [
        {
            "name": "Asia–Europe Mainline (Malacca → Suez → Rotterdam)",
            "tier": "Primary Trunk",
            "volume": "~24M+ TEU/yr · world's highest-value container artery",
            "chokepoints": "Taiwan Strait · Strait of Malacca · Bab el-Mandeb · Suez Canal · Strait of Gibraltar · English Channel",
            "notes": "Connects Shanghai, Shenzhen, Singapore & Colombo through the Red Sea and Mediterranean to Rotterdam & Hamburg.",
            "waypoints": [
                (121.85, 31.23),  # Shanghai
                (122.40, 29.85),  # offshore Ningbo
                (120.70, 26.20),  # East China Sea
                (119.45, 24.15),  # Taiwan Strait
                (116.80, 22.10),  # South China Sea
                (114.20, 22.15),  # Hong Kong / Shenzhen approach
                (111.50, 16.50),  # South China Sea
                (109.80, 11.20),  # offshore Vietnam
                (105.60, 5.20),   # South China Sea south
                (104.35, 1.35),   # Singapore Strait east
                (103.82, 1.21),   # Singapore
                (103.30, 1.24),   # Phillips Channel
                (101.85, 2.15),   # Strait of Malacca south
                (100.35, 3.60),   # Strait of Malacca mid
                (98.70, 5.45),    # Strait of Malacca north
                (95.20, 6.20),    # Aceh / Andaman exit
                (86.50, 5.90),    # Bay of Bengal south
                (80.60, 5.65),    # south of Sri Lanka (Dondra Head)
                (79.50, 6.90),    # Colombo approach
                (75.50, 8.20),    # Laccadive Sea
                (64.00, 11.50),   # Arabian Sea
                (52.50, 12.65),   # Gulf of Aden east (north of Socotra)
                (45.50, 12.35),   # Gulf of Aden
                (43.33, 12.58),   # Bab el-Mandeb
                (41.80, 14.80),   # Southern Red Sea
                (39.40, 19.20),   # Central Red Sea
                (36.70, 24.00),   # Northern Red Sea
                (34.25, 27.60),   # Strait of Gubal
                (32.58, 29.90),   # Gulf of Suez / Suez south
                (32.34, 30.59),   # Suez Canal
                (32.35, 31.35),   # Port Said
                (28.50, 33.40),   # Eastern Med
                (23.50, 35.10),   # South of Crete
                (17.50, 36.10),   # Ionian Sea
                (12.20, 37.35),   # Strait of Sicily
                (6.50, 37.65),    # Western Med
                (0.50, 37.00),    # Alboran approach
                (-3.50, 36.10),   # Alboran Sea
                (-5.60, 35.97),   # Strait of Gibraltar
                (-7.60, 36.25),   # Gulf of Cadiz
                (-9.55, 37.00),   # Cape St. Vincent
                (-9.95, 39.80),   # Offshore Portugal
                (-9.60, 43.30),   # Cape Finisterre
                (-6.50, 47.40),   # Western Approaches
                (-5.40, 49.40),   # Ushant / Channel entry
                (-1.80, 50.15),   # Central English Channel
                (1.55, 51.05),    # Dover Strait
                (3.30, 51.90),    # North Sea approach
                (4.08, 51.95),    # Rotterdam
                (5.20, 53.75),    # Frisian Islands offshore
                (8.35, 54.05),    # German Bight / Elbe
                (9.93, 53.53),    # Hamburg
            ],
        },
        {
            "name": "East Asia Coastal Trunk (Tokyo → Busan → Shanghai)",
            "tier": "Primary Trunk",
            "volume": "~35M+ TEU/yr intra-East Asia feeder & mainline network",
            "chokepoints": "Korea Strait (Tsushima) · East China Sea",
            "notes": "Links Japan's Tokyo Bay industrial corridor through Busan's transshipment hub into Shanghai & Qingdao.",
            "waypoints": [
                (139.78, 35.61),  # Tokyo
                (139.75, 34.80),  # Uraga Channel
                (136.50, 33.30),  # South of Honshu (Kii)
                (132.50, 32.20),  # South of Shikoku
                (130.60, 31.05),  # Osumi Strait (south of Kyushu)
                (129.40, 32.50),  # Goto Islands
                (129.35, 34.55),  # Korea Strait
                (129.06, 35.10),  # Busan
                (127.00, 34.05),  # South of Korea
                (125.50, 33.60),  # Jeju Strait
                (123.50, 32.20),  # East China Sea
                (121.85, 31.23),  # Shanghai
            ],
        },
        {
            "name": "North China Sea Feeder (Shanghai → Qingdao → Tianjin)",
            "tier": "Primary Trunk",
            "volume": "~25M+ TEU/yr Yellow Sea & Bohai corridor",
            "chokepoints": "Bohai Strait · Yellow Sea",
            "notes": "Connects Shanghai to Qingdao and Tianjin, serving Northern China's manufacturing and energy basins.",
            "waypoints": [
                (121.85, 31.23),  # Shanghai
                (122.45, 33.60),  # Yellow Sea
                (121.10, 35.60),  # Qingdao approach
                (120.32, 36.06),  # Qingdao
                (122.90, 37.30),  # East of Shandong Peninsula
                (121.40, 38.25),  # Bohai Strait
                (119.30, 38.80),  # Bohai Sea
                (117.75, 38.99),  # Tianjin
            ],
        },
        {
            "name": "Trans-Pacific Mainline (East Asia → Los Angeles / Long Beach)",
            "tier": "Primary Trunk",
            "volume": "~22M+ TEU/yr · world's largest trans-oceanic container lane",
            "chokepoints": "East China Sea · Osumi / Luzon approaches",
            "notes": "Great-circle North Pacific corridor connecting Shanghai, Busan & Tokyo to San Pedro Bay (LA/Long Beach).",
            "waypoints": [
                (121.85, 31.23),  # Shanghai
                (125.00, 30.80),  # East China Sea
                (130.60, 30.80),  # South of Kyushu
                (138.00, 33.50),  # Kuroshio Current
                (142.50, 36.00),  # East of Honshu
                (155.00, 41.00),  # Western North Pacific
                (172.00, 44.50),  # Central North Pacific
                (-168.00, 45.20), # Antimeridian crossing -> Aleutian South
                (-148.00, 43.00), # Eastern North Pacific
                (-130.00, 38.50), # California approach
                (-122.50, 35.50), # Offshore Central CA
                (-118.26, 33.74), # Los Angeles / Long Beach
            ],
        },
        {
            "name": "Trans-Pacific Panama Express (Asia → Panama Canal → US East Coast)",
            "tier": "Primary Trunk",
            "volume": "~40% of US East Coast container imports from East Asia",
            "chokepoints": "Luzon Strait · Panama Canal · Windward Passage",
            "notes": "Neopanamax container & LNG corridor crossing the Pacific via Balboa/Panama Canal to Savannah and New York/NJ.",
            "waypoints": [
                (114.20, 22.15),  # Hong Kong / Shenzhen
                (118.50, 21.10),  # South China Sea north
                (121.40, 20.55),  # Luzon Strait (Bashi Channel)
                (132.00, 21.50),  # Philippine Sea
                (152.00, 24.50),  # Central Pacific
                (176.00, 25.50),  # Approaching antimeridian
                (-160.00, 24.20), # North of Hawaii
                (-132.00, 21.00), # Eastern Pacific
                (-110.00, 17.50), # Offshore Baja/Mexico
                (-95.00, 13.50),  # Offshore Central America
                (-84.00, 8.20),   # Offshore Costa Rica
                (-80.20, 7.20),   # Gulf of Panama approach
                (-79.57, 8.95),   # Balboa
                (-79.92, 9.08),   # Panama Canal
                (-79.88, 9.45),   # Colón / Atlantic exit
                (-78.20, 13.50),  # Western Caribbean
                (-75.20, 17.50),  # South of Jamaica/Haiti
                (-73.95, 20.10),  # Windward Passage
                (-74.60, 23.00),  # Crooked Island Passage (Bahamas)
                (-77.50, 27.50),  # Offshore Bahamas
                (-80.30, 31.80),  # Savannah approach
                (-81.14, 32.13),  # Savannah
                (-78.20, 33.40),  # Offshore Carolinas
                (-74.80, 35.80),  # Offshore Cape Hatteras
                (-73.70, 40.35),  # New York Bight
                (-74.14, 40.68),  # New York / New Jersey
            ],
        },
        {
            "name": "Trans-Atlantic Mainline (Northern Europe ↔ US East Coast)",
            "tier": "Primary Trunk",
            "volume": "~8M+ TEU/yr transatlantic industrial & consumer bridge",
            "chokepoints": "English Channel (Dover Strait)",
            "notes": "Connects Rotterdam, Antwerp-Bruges, Felixstowe & Le Havre across the North Atlantic to New York/NJ & Savannah.",
            "waypoints": [
                (4.08, 51.95),    # Rotterdam
                (1.55, 51.05),    # Dover Strait
                (-1.80, 50.15),   # English Channel
                (-5.60, 49.55),   # Land's End / Celtic Sea
                (-14.00, 49.80),  # Eastern North Atlantic
                (-28.00, 49.00),  # Mid-Atlantic Ridge
                (-44.00, 45.80),  # South of Grand Banks
                (-58.00, 42.80),  # Offshore Nova Scotia
                (-68.50, 40.50),  # South of Georges Bank
                (-73.70, 40.35),  # NY Bight
                (-74.14, 40.68),  # New York / NJ
            ],
        },
        {
            "name": "Mediterranean → North America Trunk (Piraeus → Gibraltar → NY)",
            "tier": "Primary Trunk",
            "volume": "~4M+ TEU/yr Mediterranean–North Atlantic corridor",
            "chokepoints": "Strait of Gibraltar",
            "notes": "Direct Atlantic bridge from Piraeus, Genoa, Valencia and Algeciras/Tanger-Med to New York/NJ.",
            "waypoints": [
                (23.62, 37.94),   # Piraeus
                (22.40, 36.20),   # South of Peloponnese
                (16.20, 37.50),   # Ionian / Calabria
                (12.20, 37.45),   # Strait of Sicily
                (5.00, 38.20),    # Balearic Sea
                (-0.32, 39.44),   # Valencia
                (-0.20, 37.20),   # Offshore Murcia
                (-4.00, 36.05),   # Alboran Sea
                (-5.60, 35.97),   # Strait of Gibraltar
                (-11.00, 36.20),  # Atlantic exit
                (-25.00, 37.20),  # Azores south
                (-45.00, 38.20),  # Mid-Atlantic
                (-64.00, 39.20),  # Western Atlantic
                (-73.70, 40.35),  # NY Bight
                (-74.14, 40.68),  # New York / NJ
            ],
        },
        {
            "name": "North Sea & Baltic Feeder (Rotterdam → Oslo/Gothenburg → Danish Straits → Gdansk)",
            "tier": "Primary Trunk",
            "volume": "~160–180 ships/day through Danish Straits",
            "chokepoints": "Danish Straits (Great Belt & Kattegat)",
            "notes": "Connects Rotterdam & Hamburg to Nordic hubs (Oslo/Gothenburg) and Baltic deep-water terminals (Gdansk/Klaipeda).",
            "waypoints": [
                (4.08, 51.95),    # Rotterdam
                (4.60, 54.00),    # North Sea
                (7.20, 57.10),    # Skagerrak west
                (10.65, 57.95),   # Skagen / Skagerrak
                (11.65, 57.70),   # Gothenburg approach
                (11.30, 56.35),   # Kattegat
                (10.95, 55.35),   # Great Belt (Danish Straits)
                (10.90, 54.65),   # Langeland Belt
                (12.15, 54.45),   # Kadet Trench
                (14.80, 54.85),   # Bornholm Basin
                (17.50, 54.95),   # Southern Baltic
                (18.70, 54.40),   # Gdansk
            ],
        },
        {
            "name": "Skagerrak Branch (Skagen → Oslo)",
            "tier": "Primary Trunk",
            "volume": "Norway's primary container & Ro-Ro gateway",
            "chokepoints": "Skagerrak · Oslofjord",
            "notes": "Connects the North Sea trunk into Oslo Harbor via the Oslofjord.",
            "waypoints": [
                (10.65, 57.95),   # Skagen
                (10.60, 59.00),   # Outer Oslofjord
                (10.62, 59.65),   # Drøbak Sound
                (10.74, 59.89),   # Oslo
            ],
        },
        {
            "name": "South America East Coast → Europe Trunk (Santos → Rotterdam)",
            "tier": "Primary Trunk",
            "volume": "Major South American soy, coffee, sugar & container artery",
            "chokepoints": "English Channel · Gibraltar approaches",
            "notes": "Connects Buenos Aires & Santos up the Atlantic coast past Cape Verde and Iberia to Rotterdam.",
            "waypoints": [
                (-58.36, -34.59), # Buenos Aires
                (-54.50, -35.40), # Río de la Plata exit
                (-49.50, -30.50), # Offshore southern Brazil
                (-46.31, -23.96), # Santos
                (-40.50, -22.50), # Cape Frio offshore
                (-34.20, -10.00), # Offshore Recife
                (-32.00, -4.00),  # Northeast Brazil cape
                (-26.50, 8.00),   # Equatorial Atlantic
                (-21.00, 17.50),  # Offshore Cape Verde / Mauritania
                (-16.50, 28.00),  # Canary Islands
                (-10.80, 36.80),  # Offshore Iberia
                (-9.95, 39.80),   # Offshore Portugal
                (-9.60, 43.30),   # Cape Finisterre
                (-5.40, 49.40),   # English Channel entry
                (1.55, 51.05),    # Dover Strait
                (4.08, 51.95),    # Rotterdam
            ],
        },
        {
            "name": "South America Pacific Corridor (San Antonio → Callao → Panama)",
            "tier": "Primary Trunk",
            "volume": "Andean copper, lithium, fruit & container export trunk",
            "chokepoints": "Panama Canal",
            "notes": "Connects Chile's San Antonio/Valparaíso and Peru's Callao northward to Balboa and the Panama Canal.",
            "waypoints": [
                (-71.62, -33.59), # San Antonio
                (-72.80, -26.00), # Offshore Atacama
                (-74.80, -18.00), # Offshore Southern Peru
                (-77.15, -12.05), # Callao
                (-81.60, -5.00),  # Offshore Piura / Punta Pariñas
                (-81.20, 1.50),   # Offshore Ecuador
                (-79.80, 6.80),   # Gulf of Panama
                (-79.57, 8.95),   # Balboa
            ],
        },
        {
            "name": "East Asia → Australia Container Trunk (Singapore → Sydney / Melbourne)",
            "tier": "Primary Trunk",
            "volume": "Primary Oceania–Asia container & manufactured goods corridor",
            "chokepoints": "Lombok Strait · Torres/Tasman approaches",
            "notes": "Connects Singapore through the Java Sea and Lombok Strait around Australia to Sydney and Melbourne.",
            "waypoints": [
                (103.82, 1.21),   # Singapore
                (106.50, -1.80),  # Bangka / Karimata
                (108.50, -5.40),  # Java Sea west
                (115.65, -7.20),  # Java Sea east
                (115.72, -8.65),  # Lombok Strait
                (114.20, -13.50), # Eastern Indian Ocean
                (112.50, -24.00), # Offshore Western Australia
                (114.20, -34.50), # Cape Leeuwin
                (128.00, -35.80), # Great Australian Bight
                (141.00, -39.20), # Bass Strait west
                (144.91, -37.84), # Melbourne
                (148.50, -38.80), # Bass Strait east
                (151.22, -33.97), # Sydney (Port Botany)
            ],
        },

        # ENERGY CORRIDORS
        {
            "name": "Persian Gulf → East Asia Crude & LNG Artery (Hormuz → Malacca)",
            "tier": "Energy Corridor",
            "volume": "~16+ mb/d oil & ~60M+ tons/yr Qatari LNG to Asia",
            "chokepoints": "Strait of Hormuz · Strait of Malacca · South China Sea",
            "notes": "World's most critical energy lifeline supplying China, India, Japan and South Korea from Ras Tanura & Ras Laffan.",
            "waypoints": [
                (50.16, 26.64),   # Ras Tanura
                (52.20, 26.05),   # Central Persian Gulf (past Ras Laffan)
                (55.20, 26.25),   # Approaching Hormuz
                (56.45, 26.58),   # Strait of Hormuz
                (57.50, 25.00),   # Gulf of Oman
                (61.50, 22.80),   # Northern Arabian Sea
                (69.50, 16.50),   # Offshore Western India
                (75.80, 8.20),    # Cape Comorin offshore
                (80.60, 5.55),    # South of Sri Lanka
                (89.00, 5.80),    # Bay of Bengal
                (95.20, 6.20),    # Northern Sumatra
                (98.70, 5.45),    # Strait of Malacca
                (101.20, 2.55),   # Strait of Malacca mid
                (103.82, 1.21),   # Singapore
                (107.00, 5.80),   # South China Sea
                (113.50, 15.00),  # South China Sea central
                (119.45, 24.15),  # Taiwan Strait
                (123.00, 30.50),  # East China Sea
                (129.40, 34.45),  # Korea Strait
                (136.50, 33.30),  # Japan Pacific coast
                (139.78, 35.61),  # Tokyo Bay LNG terminals
            ],
        },
        {
            "name": "Persian Gulf → Europe Energy Corridor (Hormuz → Suez → Med)",
            "tier": "Energy Corridor",
            "volume": "~3–4 mb/d Middle East crude & Qatari LNG to Europe",
            "chokepoints": "Strait of Hormuz · Bab el-Mandeb · Suez Canal",
            "notes": "Connects Persian Gulf oil and Qatari LNG around the Arabian Peninsula through Bab el-Mandeb and Suez to Mediterranean refineries.",
            "waypoints": [
                (56.45, 26.58),   # Strait of Hormuz
                (58.80, 23.60),   # Gulf of Oman
                (60.10, 21.80),   # Ras al Hadd
                (56.20, 17.50),   # Offshore Oman (past Salalah)
                (51.80, 13.80),   # Gulf of Aden east
                (45.50, 12.35),   # Gulf of Aden
                (43.33, 12.58),   # Bab el-Mandeb
                (41.80, 14.80),   # Red Sea south
                (36.70, 24.00),   # Red Sea north
                (32.34, 30.59),   # Suez Canal
                (32.35, 31.35),   # Port Said
                (23.50, 35.10),   # South of Crete
                (16.00, 37.50),   # Ionian Sea
                (15.65, 38.25),   # Strait of Messina
                (11.50, 41.20),   # Tyrrhenian Sea
                (8.90, 44.40),    # Genoa
                (4.88, 43.42),    # Marseille-Fos
            ],
        },
        {
            "name": "US Gulf Coast LNG & Crude → Europe (Florida Straits → Rotterdam)",
            "tier": "Energy Corridor",
            "volume": "~11 Bcf/d US LNG & ~4 mb/d crude/refined exports",
            "chokepoints": "Florida Straits · English Channel",
            "notes": "Became Europe's #1 LNG lifeline after 2022, sailing from Sabine Pass, Houston & Corpus Christi via the Florida Straits.",
            "waypoints": [
                (-95.02, 29.73),  # Houston
                (-93.80, 29.20),  # Sabine Pass offshore
                (-89.50, 27.50),  # Central Gulf of Mexico
                (-84.50, 24.70),  # Dry Tortugas south
                (-80.85, 24.30),  # Florida Straits
                (-79.60, 26.80),  # Gulf Stream northbound
                (-75.20, 33.50),  # Offshore Carolinas
                (-65.00, 39.50),  # Western North Atlantic
                (-44.00, 45.20),  # Central North Atlantic
                (-22.00, 48.80),  # Eastern North Atlantic
                (-5.40, 49.40),   # English Channel entry
                (1.55, 51.05),    # Dover Strait
                (4.08, 51.95),    # Rotterdam Gate LNG
            ],
        },
        {
            "name": "Black Sea Grain & Caspian Crude Corridor (Turkish Straits → Med)",
            "tier": "Energy Corridor",
            "volume": "~3.4 mb/d Kazakh/Black Sea crude & global grain exports",
            "chokepoints": "Turkish Straits (Bosporus & Dardanelles)",
            "notes": "Carries CPC pipeline crude from Novorossiysk and grain from Constanta/Black Sea through the 700 m Bosporus into the Mediterranean.",
            "waypoints": [
                (37.80, 44.72),   # Novorossiysk
                (33.50, 43.40),   # Central Black Sea
                (29.80, 41.80),   # Bosporus north approach
                (29.08, 41.18),   # Bosporus Strait
                (28.30, 40.75),   # Sea of Marmara
                (26.40, 40.15),   # Dardanelles
                (25.20, 38.90),   # Central Aegean Sea
                (23.80, 36.20),   # Kythira Strait
                (19.50, 35.80),   # Ionian Sea (joins Med trunk)
            ],
        },
        {
            "name": "Australia Pilbara Iron Ore & LNG → China (Port Hedland → Lombok → Qingdao)",
            "tier": "Energy Corridor",
            "volume": "566M+ tons/yr iron ore & Australian LNG to East Asia",
            "chokepoints": "Lombok Strait · Makassar Strait · Luzon Strait",
            "notes": "Massive Capesize bulk & LNG artery linking Western Australia's Pilbara coast through deep Indonesian straits to China's steel mills.",
            "waypoints": [
                (118.57, -20.31), # Port Hedland
                (117.20, -14.50), # Timor / Indian Ocean
                (115.72, -8.65),  # Lombok Strait
                (117.50, -4.50),  # Makassar Strait south
                (118.40, -0.50),  # Makassar Strait north
                (121.00, 3.50),   # Celebes Sea
                (125.50, 6.20),   # South of Mindanao
                (127.50, 12.50),  # Philippine Sea
                (124.50, 21.00),  # East of Luzon Strait
                (123.80, 28.50),  # East China Sea
                (121.80, 34.50),  # Yellow Sea
                (120.32, 36.06),  # Qingdao
            ],
        },
        {
            "name": "West Africa Crude → Asia Energy Lane (Cape of Good Hope)",
            "tier": "Energy Corridor",
            "volume": "~2.5+ mb/d Nigerian & Angolan crude bound for India & China",
            "chokepoints": "Cape of Good Hope · Sunda / Malacca",
            "notes": "VLCC oil corridor sailing south from the Gulf of Guinea around South Africa and across the Indian Ocean to Asia.",
            "waypoints": [
                (3.38, 6.44),     # Lagos / Gulf of Guinea
                (5.00, 1.00),     # Gulf of Guinea south
                (8.50, -10.00),   # Offshore Angola
                (11.50, -23.00),  # Offshore Namibia
                (16.50, -33.50),  # Cape approach
                (18.45, -34.55),  # Cape of Good Hope
                (26.00, -35.80),  # Agulhas Bank
                (44.00, -30.50),  # South of Madagascar
                (65.00, -20.00),  # Central Indian Ocean
                (86.00, -10.50),  # Eastern Indian Ocean
                (103.50, -7.20),  # Sunda approach
                (105.75, -6.05),  # Sunda Strait
                (106.80, -3.50),  # Java Sea -> Singapore/China
            ],
        },

        # REROUTE / ALTERNATE CORRIDORS
        {
            "name": "Cape of Good Hope Suez Bypass (Asia ↔ Europe Reroute)",
            "tier": "Reroute / Alternate",
            "volume": "+85% traffic surge in 2024–25 during Red Sea crisis (+3,500 nm / 10–14 days)",
            "chokepoints": "Strait of Malacca · Cape of Good Hope · English Channel",
            "notes": "Primary container & LNG diversion avoiding Bab el-Mandeb & Suez by rounding Southern Africa.",
            "waypoints": [
                (95.20, 6.20),    # Aceh / Malacca west exit
                (82.00, -3.50),   # Equatorial Indian Ocean
                (67.00, -14.50),  # Central Indian Ocean
                (54.00, -24.50),  # South of Réunion / Mauritius
                (42.00, -29.80),  # South of Madagascar
                (28.00, -35.20),  # Offshore Eastern Cape
                (18.45, -34.55),  # Cape of Good Hope
                (13.00, -26.00),  # Benguela Current
                (4.00, -12.00),   # South Atlantic
                (-9.00, 2.00),    # Offshore West Africa
                (-18.20, 14.50),  # Offshore Dakar
                (-16.50, 28.00),  # Canary Islands
                (-10.80, 36.80),  # Cape St. Vincent offshore
                (-9.60, 43.30),   # Cape Finisterre
                (-5.40, 49.40),   # English Channel entry
                (1.55, 51.05),    # Dover Strait
                (4.08, 51.95),    # Rotterdam
            ],
        },
        {
            "name": "Cape Horn Deep-Water Bypass (Atlantic ↔ Pacific)",
            "tier": "Reroute / Alternate",
            "volume": "Bypass for post-Neopanamax bulkers & Panama drought diversions",
            "chokepoints": "Cape Horn / Drake Passage",
            "notes": "Open-ocean southern tip bypass linking the South Atlantic and South Pacific when vessels exceed Panama Canal limits.",
            "waypoints": [
                (-54.50, -35.40), # Río de la Plata offshore
                (-58.50, -43.00), # Argentine Sea
                (-63.50, -52.00), # East of Falklands / Tierra del Fuego
                (-65.20, -55.40), # Le Maire / Staten Island offshore
                (-67.25, -56.10), # Cape Horn
                (-72.50, -55.80), # Drake Passage west
                (-77.00, -49.00), # Southern Chilean offshore
                (-75.20, -40.00), # South Pacific
                (-71.62, -33.59), # San Antonio / Valparaíso
            ],
        },
        {
            "name": "Northern Sea Route (Seasonal Arctic Corridor)",
            "tier": "Reroute / Alternate",
            "volume": "~36M tons/yr (Yamal LNG & Arctic minerals) · ~35–40% shorter vs Suez",
            "chokepoints": "Kara Gate · Vilkitsky Strait · Bering Strait",
            "notes": "High-latitude ice-class corridor along Russia's Siberian coast linking Northern Europe to East Asia during ice-free windows.",
            "waypoints": [
                (4.08, 51.95),    # Rotterdam
                (3.50, 58.00),    # North Sea
                (6.00, 64.50),    # Norwegian Sea
                (16.00, 70.50),   # North of Norway
                (31.00, 71.20),   # Barents Sea
                (57.50, 70.50),   # Kara Gate
                (70.00, 73.50),   # Kara Sea (Yamal LNG offshore)
                (85.00, 76.00),   # Eastern Kara Sea
                (104.50, 77.95),  # Vilkitsky Strait
                (125.00, 76.50),  # Laptev Sea
                (148.00, 75.50),  # New Siberian Islands north
                (170.00, 71.50),  # East Siberian Sea
                (-175.00, 69.00), # Chukchi Sea (crosses antimeridian)
                (-168.80, 65.80), # Bering Strait
                (-173.00, 59.50), # Bering Sea
                (172.00, 52.50),  # Aleutian / Kamchatka approach
                (156.00, 46.50),  # Kuril Islands offshore
                (144.00, 38.50),  # Offshore Tohoku
                (139.78, 35.61),  # Tokyo Bay
            ],
        },
        {
            "name": "Lombok–Makassar Deep-Water Malacca Bypass (VLCC)",
            "tier": "Reroute / Alternate",
            "volume": "Ultra-large crude carriers (>25 m draft) unable to transit Malacca",
            "chokepoints": "Lombok Strait · Makassar Strait · Luzon Strait",
            "notes": "Deep (>250 m) Indonesian archipelagic bypass adding ~3.5 days vs Malacca for fully laden VLCCs & Capesize ships.",
            "waypoints": [
                (80.60, 5.55),    # South of Sri Lanka
                (92.00, -2.50),   # Indian Ocean west of Sumatra
                (102.00, -8.00),  # South of Sumatra
                (110.50, -9.50),  # South of Java
                (115.72, -8.65),  # Lombok Strait
                (118.40, -0.50),  # Makassar Strait
                (123.00, 4.50),   # Celebes Sea
                (126.50, 12.00),  # Philippine Sea
                (122.50, 21.00),  # Luzon Strait east
            ],
        },
    ]

    features: list[dict] = []
    for c in corridors:
        segs = route_to_antimeridian_segments(c["waypoints"])
        geom = (
            {"type": "LineString", "coordinates": segs[0]}
            if len(segs) == 1
            else {"type": "MultiLineString", "coordinates": segs}
        )
        features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "name": c["name"],
                "tier": c["tier"],
                "volume": c["volume"],
                "chokepoints": c["chokepoints"],
                "notes": c["notes"],
            },
        })

    write_geojson(OUT / "shipping-lanes.geojson", features)


if __name__ == "__main__":
    build_internet_ixps()
    build_root_dns()
    build_maritime_chokepoints()
    build_major_ports()
    build_shipping_lanes()
    print("\nAll Group 4 datasets built successfully!")
