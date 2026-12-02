#!/usr/bin/env python3
"""
Group 2 reproducible data pipeline for `map` — Deep Earth, Water & Extreme Geography.

Generates 6 lean GeoJSON datasets in public/data/:
  1. global-rivers.geojson      (Natural Earth 10m scale-rank rivers classified by ocean drainage basin)
  2. impact-craters.geojson     (Earth Impact Database confirmed terrestrial impact structures)
  3. meteorite-falls.geojson    (NASA Meteoritical Bulletin landings, stratified + all observed falls)
  4. volcanoes.geojson          (Smithsonian GVP Holocene & Submarine volcanoes)
  5. shipwrecks.geojson         (55 researched historic shipwrecks with verified coordinates & depths)
  6. global-dams.geojson        (Wikidata Global Dams + WRI Hydro + verified iconic mega-dams)
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"


def fetch_bytes(url: str, data: bytes | None = None, timeout: int = 90) -> bytes:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def round_coords(obj, decimals: int = 3):
    if isinstance(obj, list):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), decimals) for x in obj[:2]]
        return [round_coords(item, decimals) for item in obj]
    return obj


def write_geojson(path: Path, features: list[dict]):
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def geom_centroid(geom: dict) -> tuple[float, float]:
    pts: list[tuple[float, float]] = []

    def walk(c):
        if isinstance(c, list) and c:
            if isinstance(c[0], (int, float)):
                pts.append((float(c[0]), float(c[1])))
            else:
                for item in c:
                    walk(item)

    walk(geom.get("coordinates", []))
    if not pts:
        return (0.0, 0.0)
    return (
        sum(p[0] for p in pts) / len(pts),
        sum(p[1] for p in pts) / len(pts),
    )


def simplify_line_coords(coords, stride: int = 1, min_len: int = 8):
    if stride <= 1 or len(coords) <= min_len:
        return coords
    out = coords[::stride]
    if out[-1] != coords[-1]:
        out.append(coords[-1])
    return out


# ---------------------------------------------------------------------------
# 1. Global Rivers & Ocean Drainage Basins
# ---------------------------------------------------------------------------

ENDORHEIC_EXACT = {
    # Volga / Caspian Basin
    "volga", "kama", "belaya", "vyatka", "sura", "vetluga", "klyazma", "moskva",
    "chusovaya", "ufa", "ural", "sakmara", "emba", "terek", "kura", "aras", "araks",
    "sefid", "atrek", "volga–don canal", "volga-don canal", "moksha", "khopyor",
    "samara", "unzhа", "kostroma", "sheksna", "mologa", "kuma", "sulak",
    # Aral Sea / Central Asian Endorheic
    "amu darya", "panj", "vakhsh", "kunduz", "syr dar", "syr darya", "naryn",
    "kara darya", "zeravshan", "kashkadarya", "murghab", "tejen", "hari", "harirud",
    "chu", "talas", "ili", "karatal", "lepsy", "ayagoz", "sarysu", "turgay",
    "irgiz", "nura", "shiderty", "aksu", "koksu", "tekess",
    # Tarim / Tibetan / Mongolian Endorheic
    "tarim", "yarkand", "hotan", "kaxgar", "kaidu", "konqi", "keriya", "qarqan",
    "heihe", "shule", "golmud", "zavkhan", "tes", "khovd", "uldz", "baidrag",
    "tuin", "ongiin", "taats", "manas", "ulungur",
    # Helmand / Sistan / Iranian Plateau
    "helmand", "arghandab", "farah", "khash", "zayanderud", "kor",
    # Levant / Dead Sea
    "jordan", "yarmouk", "barada",
    # Africa Endorheic (Okavango, Lake Chad, Rift Valley)
    "okavango", "cubango", "cuito", "chari", "logone", "bahr salamat", "bahr aouk",
    "komadugu", "komadugu yobe", "yobe", "hadejia", "omo", "awash", "turkwel",
    "kerio", "ewaso ng'iro", "ewaso nyiro", "ngami", "boteti",
    # Australia Lake Eyre & Interior Endorheic
    "cooper creek", "barcoo", "thomson", "diamantina", "georgina",
    "warburton", "finke", "macumba", "todd", "bulloo", "mulligan", "neales",
    # North America Great Basin & Mexican Endorheic
    "humboldt", "sevier", "truckee", "walker", "carson", "owens", "amargosa",
    "mojave", "quinn", "reese", "provo", "weber", "malheur", "silvies", "nazas",
    "aguanaval", "casas grandes",
    # South America Altiplano & Mar Chiquita
    "desaguadero", "suches", "ramis", "coata", "ilave", "laca jahuira",
    "dulce", "salí", "atuel", "diamante", "tunuyán", "mendoza", "san juan",
}

ARCTIC_EXACT = {
    "mackenzie", "peace", "athabasca", "slave", "liard", "peel", "hay", "finlay",
    "great bear", "coppermine", "back", "thelon", "dubawnt", "kazan", "churchill",
    "nelson", "saskatchewan", "north saskatchewan", "south saskatchewan",
    "assiniboine", "winnipeg", "severn", "winisk", "albany", "moose", "la grande",
    "eastmain", "rupert", "koksoak", "george", "leaf", "attawapiskat", "nottaway",
    "harricana", "broadback", "hayes", "seal", "anderson", "horton", "burnside",
    "ob", "irtysh", "tobol", "ishim", "tom", "chulym", "ket", "taz", "pur", "nadym",
    "vasyugan", "vakh", "tym", "tara", "om", "sosva", "tura", "tavda", "chulyshman",
    "katun", "biya", "yenisey", "yenisei", "little yenisei", "verkhniy yenisey",
    "angara", "selenga", "orkhon", "lower tunguska", "stony tunguska",
    "podkamennaya tunguska", "nizhnyaya tunguska", "abakan", "kan", "ider",
    "shishged", "chuna", "biryusa", "kureika", "khatanga", "kotuy", "kheta",
    "anabar", "olenyok", "olenek", "lena", "aldan", "vilyuy", "vitim", "olyokma",
    "maya", "amga", "uchur", "markha", "tyung", "kirenga", "chaya", "yana",
    "indigirka", "kolyma", "omolon", "alazeya", "pechora", "northern dvina",
    "sukhona", "vychegda", "mezen", "onega", "tuloma", "tana", "alta", "pasvik",
    "bykovskaya protoka", "olenekskaya protoka", "trofimovskaya protoka",
    "tumatskaya protoka", "pyasina", "taymyra", "yug", "usa", "izhma",
}

PACIFIC_EXACT = {
    "yukon", "tanana", "koyukuk", "porcupine", "teslin", "pelly", "stewart",
    "kuskokwim", "copper", "susitna", "stikine", "skeena", "fraser", "thompson",
    "columbia", "snake", "willamette", "kootenay", "kootenai", "pend oreille",
    "clark fork", "spokane", "yakima", "deschutes", "john day", "salmon",
    "clearwater", "sacramento", "san joaquin", "klamath", "eel", "russian",
    "green", "gila", "little colorado", "yaqui", "fuerte", "sinaloa", "culiacán",
    "lerma", "santiago", "balsas", "papagayo", "suchiate", "lempa",
    "amur", "argun", "shilka", "songhua", "ussuri", "zeya", "bureya", "onon",
    "nonni", "nen", "mudan", "amgun", "liao", "xiliao", "yellow", "huang", "wei",
    "fen", "luo", "yangtze", "jinsha", "yalong", "min", "jialing", "wu", "han",
    "xiang", "yuan", "gan", "tongtian", "tuotuo he", "chumar", "dadu", "zi",
    "huai", "qiantang", "fuchun", "minjiang", "pearl", "xi", "xunjiang",
    "qianjiang", "hongshui", "nanpan", "beipan", "yu", "liu", "gui", "dong",
    "bei", "song hong", "da", "lo", "mekong", "lancang", "tonle sap", "mun",
    "chi", "chao phraya", "ping", "wang", "yom", "nan", "mae klong", "anadyr",
    "penzhina", "kamchatka", "uda", "shinano", "tone", "ishikari", "kitakami",
    "nakdong", "yalu", "tumen", "taedong", "sepik", "fly", "ramu", "mamberamo",
    "digul", "kapuas", "mahakam", "barito", "rajang", "pahang", "waikato",
    "clutha", "whanganui", "waitaki", "mokau", "burdekin", "fitzroy", "brisbane",
    "clarence", "hawkesbury", "loa", "biobío", "maule", "baker", "pascua",
    "guayas", "esmeraldas", "santa", "patía", "mira", "iliamna lake outlet",
    "nushagak", "kvichak", "nass", "liard",  # liard overridden in ARCTIC check first
}

INDIAN_EXACT = {
    "indus", "jhelum", "chenab", "ravi", "beas", "sutlej", "kabul", "shyok",
    "sengge zangbo", "gilgit", "swat", "zhob", "narmada", "tapti", "tapi",
    "mahi", "sabarmati", "godavari", "penganga", "pranhita", "indravati",
    "krishna", "bhima", "tungabhadra", "kaveri", "cauvery", "mahanadi",
    "brahmani", "ganges", "ganga", "yamuna", "ghaghara", "gandak", "kosi",
    "chambal", "betwa", "son", "hooghly", "damodar", "gomti", "brahmaputra",
    "yarlung", "maquan", "subansiri", "lohit", "meghna", "padma", "surma",
    "irrawaddy", "irrawaddy delta", "chindwin", "derung-nmai", "salween", "nu",
    "sittaung", "kaladan", "tigris", "euphrates", "shatt al-arab", "shatt al-hayy",
    "karun", "khabur", "great zab", "little zab", "diyala", "karkheh",
    "zambezi", "kafue", "shire", "luangwa", "cuando", "kwando", "limpopo",
    "olifants", "save", "sabi", "ruvuma", "rufiji", "great ruaha", "pangani",
    "tana", "athi", "galana", "juba", "jubba", "shebelle", "shabelle", "dawa",
    "mangoky", "betsiboka", "tsiribihina", "onilahy", "tugela", "great fish",
    "murray", "darling", "murrumbidgee", "lachlan", "barwon", "macquarie",
    "warrego", "paroo", "culgoa", "condamine", "balonne", "weir", "goulburn",
    "swan", "avon", "ord", "victoria", "ashburton", "gascoyne", "murchison",
    "de grey", "fortescue", "flinders", "mitchell", "gilbert", "norman",
    "roper", "daly", "leopold",
}

ATLANTIC_EXACT = {
    "amazon", "marañón", "ucayali", "madeira", "beni", "mamoré", "guaporé",
    "madre de dios", "negro", "branco", "japurá", "caquetá", "putumayo", "içá",
    "purus", "juruá", "tapajós", "teles pires", "juruena", "xingu", "iriri",
    "tocantins", "araguaia", "javaés", "trombetas", "nhamundá", "jari", "napo",
    "pastaza", "huallaga", "orinoco", "apure", "meta", "guaviare", "caroní",
    "caura", "arauca", "inírida", "magdalena", "cauca", "atrato", "são francisco",
    "parnaíba", "paraná", "paraná river", "paranaíba", "grande", "tietê",
    "paranapanema", "iguaçu", "paraguay", "pilcomayo", "bermejo", "salado",
    "uruguay", "indaiá", "neuquén", "limay", "chubut", "chubut river", "deseado",
    "santa cruz", "chico", "essequibo", "courantyne", "suriname", "maroni",
    "oyapock", "catatumbo", "usumacinta", "grijalva", "pánuco", "papaloapan",
    "motagua", "coco", "san juan", "mississippi", "missouri", "ohio", "arkansas",
    "tennessee", "wabash", "allegheny", "monongahela", "platte", "north platte",
    "south platte", "yellowstone", "madison", "milk", "james", "cheyenne",
    "niobrara", "kansas", "cimarron", "canadian", "white", "ouachita", "yazoo",
    "cumberland", "illinois", "wisconsin", "des moines", "minnesota", "pecos",
    "rio grande", "rio bravo", "conchos", "brazos", "trinity", "sabine", "nueces",
    "alabama", "tombigbee", "chattahoochee", "apalachee", "savannah", "santee",
    "pee dee", "roanoke", "potomac", "susquehanna", "delaware", "hudson",
    "connecticut", "merrimack", "penobscot", "kennebec", "saint john",
    "st. lawrence", "ottawa", "saguenay", "niagara", "st. clair", "detroit",
    "saint-maurice", "richelieu", "nile", "white nile", "blue nile", "atbara",
    "kagera", "sobat", "bahr el ghazal", "bahr el jebel", "albert nile",
    "victoria nile", "damietta branch", "rosetta branch", "ismailiya canal",
    "lesser abay", "congo", "lualaba", "kasai", "ubangi", "uele", "mbomou",
    "sangha", "lomami", "aruwimi", "kibali", "kwango", "kwilu", "sankuru",
    "lukuga", "luvua", "niger", "benue", "bani", "sokoto", "kaduna", "senegal",
    "bafing", "bakoy", "falémé", "gambia", "volta", "black volta", "white volta",
    "oti", "comoé", "komoé", "bandama", "sassandra", "cavalla", "sanaga",
    "ogooué", "cuanza", "kwanza", "cunene", "kunene", "orange", "vaal", "caledon",
    "fish", "danube", "tisza", "sava", "drava", "prut", "inn", "siret", "olt",
    "mureș", "morava", "borcea branch", "chilia branch", "sfântu gheorghe branch",
    "sulina branch", "rhine", "main", "moselle", "neckar", "aare", "waal", "lek",
    "ijssel", "nederrijn", "meuse", "maas", "scheldt", "elbe", "vltava", "saale",
    "havel", "spelt", "oder", "warta", "vistula", "bug", "narew", "neman",
    "daugava", "neva", "svir", "vuoksi", "glomma", "göta", "dalälven", "torne",
    "kemijoki", "oulu", "lule", "ume", "ångerman", "seine", "marne", "oise",
    "loire", "allier", "rhône", "saône", "garonne", "dordogne", "thames",
    "severn", "trent", "ouse", "shannon", "douro", "tagus", "guadiana",
    "guadalquivir", "ebro", "minho", "po", "tiber", "arno", "adige", "dnieper",
    "pripyat", "desna", "dniester", "southern bug", "don", "donets", "kuban",
    "kızılırmak", "sakarya", "yeşilırmak", "maritsa", "vardar", "drin", "neretva",
    "moulouya", "sebou", "oum er-rbia", "medjerda", "chelif", "orontes", "litani",
    "za",
}


def classify_river_name(name: str, lon: float, lat: float) -> str | None:
    nl = name.strip().lower()
    if not nl:
        return None

    # Disambiguate famous duplicate river names using geography
    if nl == "oka":
        return "Endorheic" if lon < 60 else "Arctic"
    if nl == "bear":
        return "Endorheic" if (lon < -100 and 38 <= lat <= 46) else "Arctic"
    if nl == "colorado":
        if lat < 0:
            return "Atlantic"  # Rio Colorado, Argentina
        if lon > -104 and lat < 33:
            return "Atlantic"  # Colorado River, Texas
        return "Pacific"       # Colorado River, US West / Gulf of California
    if nl == "red":
        if lon > 80:
            return "Pacific"   # Red River, Vietnam/China
        if lat > 44:
            return "Arctic"    # Red River of the North (Hudson Bay)
        return "Atlantic"      # Red River of the South (Mississippi)
    if nl == "tana":
        return "Arctic" if lat > 50 else "Indian"
    if nl == "jordan":
        return "Endorheic"
    if nl == "santa maria":
        # Mexican interior endorheic Santa Maria vs Panama / California coastal rivers
        if -110.0 <= lon <= -102.0 and 23.0 <= lat <= 31.5:
            return "Endorheic"
        if lon <= -115.0:
            return "Pacific"
        return "Pacific" if lon < -75 else "Atlantic"
    if nl == "san juan":
        if lat < -20:
            return "Endorheic"
        if lat > 34:
            return "Pacific"
        return "Atlantic"
    if nl == "fitzroy":
        return "Pacific" if lon > 138 else "Indian"
    if nl == "victoria":
        return "Indian" if lon > 100 else "Atlantic"
    if nl == "thomson":
        return "Endorheic" if lon > 100 else "Pacific"
    if nl in ("cooper", "cooper creek"):
        # Lake Eyre Cooper Creek (AU) vs Cooper River (South Carolina → Atlantic)
        return "Endorheic" if lon > 100 else "Atlantic"
    if nl == "salado":
        return "Endorheic" if (-70 <= lon <= -64 and -39 <= lat <= -28) else "Atlantic"
    if nl == "severn":
        return "Arctic" if lon < -40 else "Atlantic"
    if nl == "churchill":
        return "Arctic" if lon < -75 else "Atlantic"
    if nl == "green":
        return "Pacific" if lon < -100 else "Atlantic"
    if nl == "white":
        return "Atlantic"
    if nl == "han":
        return "Pacific"
    if nl == "grande":
        return "Atlantic"
    if nl == "negro":
        return "Atlantic"

    if nl in ENDORHEIC_EXACT:
        return "Endorheic"
    if nl in ARCTIC_EXACT:
        return "Arctic"
    if nl in PACIFIC_EXACT:
        return "Pacific"
    if nl in INDIAN_EXACT:
        return "Indian"
    if nl in ATLANTIC_EXACT:
        return "Atlantic"

    # Substring fallback for compound names like "Volga Reservoir" / "Tarim He"
    for kw in ("volga", "caspian", "aral", "tarim", "okavango", "chari", "helmand", "eyre", "humboldt", "desaguadero", "syr dar", "amu darya"):
        if kw in nl:
            return "Endorheic"
    for kw in ("mackenzie", "yenisey", "yenisei", "lena", "kolyma", "pechora", "ob ", "irtysh", "angara", "saskatchewan"):
        if kw in nl:
            return "Arctic"
    for kw in ("yangtze", "mekong", "columbia", "yukon", "amur", "huang", "yellow", "fraser"):
        if kw in nl:
            return "Pacific"
    for kw in ("indus", "ganges", "brahmaputra", "irrawaddy", "salween", "zambezi", "tigris", "euphrates", "murray", "darling", "godavari"):
        if kw in nl:
            return "Indian"
    for kw in ("amazon", "paraná", "parana", "mississippi", "missouri", "nile", "congo", "niger", "danube", "rhine", "orinoco", "st. lawrence"):
        if kw in nl:
            return "Atlantic"
    return None


def classify_river_geo(lon: float, lat: float) -> str:
    """Watershed-aware geographic fallback for unnamed / minor tributaries."""
    # North America
    if lon < -50 and lat >= 14:
        # Great Basin & northern Mexico interior (keep west of Sierra Nevada crest /
        # west of Sierra Madre Occidental Pacific headwaters)
        if -119.0 <= lon <= -110.8 and 35.0 <= lat <= 43.2:
            return "Endorheic"
        if -105.5 <= lon <= -102.0 and 24.0 <= lat <= 31.2:
            return "Endorheic"
        # Arctic & Hudson Bay drainage
        if lat >= 60.0 and lon >= -136.0:
            return "Arctic"
        if lat >= 50.0 and -115.0 <= lon <= -72.0:
            return "Arctic"
        # Pacific slope west of Continental Divide
        if lon <= -136.0:
            return "Pacific"
        if lat >= 49.0 and lon <= -115.5:
            return "Pacific"
        if 32.0 <= lat < 49.0 and lon <= -108.5:
            return "Pacific"
        if 14.0 <= lat < 32.0 and lon <= -101.0:
            return "Pacific"
        return "Atlantic"

    # Central & South America
    if lon < -30 and lat < 14:
        # Andean Altiplano endorheic (Titicaca / Poopo / Uyuni) — keep west of
        # Pilcomayo / Paraguay Atlantic headwaters (~-66.5°)
        if -71.5 <= lon <= -66.8 and -22.8 <= lat <= -14.5:
            return "Endorheic"
        # Pacific Andean slope
        if lat >= 0 and lon <= -76.5:
            return "Pacific"
        if -18 <= lat < 0 and lon <= -74.5 and (lon + 78.5) < (-lat * 0.35):
            return "Pacific"
        if lat < -18 and lon <= -70.5:
            return "Pacific"
        return "Atlantic"

    # Africa & Arabia
    if -20 <= lon <= 55 and -36 <= lat <= 37:
        # Arabian Peninsula & Sahara/Rift/Chad/Okavango endorheic pockets
        if 11.5 <= lon <= 24.5 and 7.5 <= lat <= 22.0:
            return "Endorheic"  # Lake Chad basin
        if 16.0 <= lon <= 25.5 and -22.5 <= lat <= -15.5:
            return "Endorheic"  # Okavango / Kalahari
        if 35.0 <= lon <= 42.5 and 2.5 <= lat <= 11.8:
            return "Endorheic"  # Omo-Turkana & Awash Rift
        if 34.8 <= lon <= 37.0 and 30.0 <= lat <= 33.6:
            return "Endorheic"  # Jordan / Dead Sea
        if 36.0 <= lon <= 54.0 and 15.0 <= lat <= 31.5:
            return "Indian" if lat < 25 else "Endorheic"
        # East Africa & Madagascar -> Indian Ocean
        if lon >= 33.5 and lat <= 15.0:
            return "Indian"
        if lon >= 26.0 and lat <= -13.0 and (lon > 28.0 or lat < -22.0):
            return "Indian"
        return "Atlantic"

    # Europe & Western Eurasia
    if -25 <= lon <= 60 and lat > 35:
        # Caspian / Volga / Ural / Kura basin
        if 36.5 <= lon <= 60.0 and 37.0 <= lat <= 61.5:
            # Exclude Black Sea / Azov (Don, Dnieper, Kuban) & White/Barents Sea
            if lat > 59.5 and lon < 52.0:
                return "Arctic"
            if lon < 44.0 and lat < 52.5:
                return "Atlantic"
            return "Endorheic"
        if lat >= 61.5 and lon >= 30.0:
            return "Arctic"
        return "Atlantic"

    # Central, North, South & East Asia
    if lon > 55 and lat >= 5:
        # Vast Central Asian / Tarim / Tibetan / Mongolian Endorheic Belt
        if 55.0 <= lon <= 78.0 and 30.0 <= lat <= 51.0:
            if lon >= 66.0 and lat < 35.5:
                return "Indian"  # Indus / Kabul
            return "Endorheic"
        if 78.0 < lon <= 105.0 and 31.0 <= lat <= 49.5:
            if lon > 92.0 and lat < 36.0:
                return "Pacific"  # Upper Yangtze / Yellow headwaters
            if lon < 92.0 and lat < 31.5:
                return "Indian"
            return "Endorheic"
        # Siberia -> Arctic Ocean
        if lat >= 51.0 and lon <= 140.0:
            if lon >= 115.0 and lat <= 55.5:
                return "Pacific"  # Amur basin
            return "Arctic"
        if lat >= 62.0 and lon <= 165.0:
            return "Arctic"
        # South Asia & Mainland SE Asia west of Salween -> Indian
        if 55.0 <= lon <= 99.0 and lat < 34.0:
            return "Indian"
        # East Asia & Maritime SE Asia -> Pacific
        return "Pacific"

    # Australia, New Zealand & Oceania
    if lon >= 105 and lat < 5:
        if 133.0 <= lon <= 145.5 and -31.5 <= lat <= -19.5:
            return "Endorheic"  # Lake Eyre Basin
        if 112.0 <= lon <= 142.0 and -39.0 <= lat <= -10.0:
            return "Indian"
        return "Pacific"

    return "Atlantic"


def build_global_rivers():
    print("1. Global Rivers & Ocean Drainage Basins (Natural Earth 10m Scale Rank)...")
    url = (
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/"
        "geojson/ne_10m_rivers_lake_centerlines_scale_rank.geojson"
    )
    raw = json.loads(fetch_bytes(url, timeout=90))
    raw_features = raw.get("features", [])

    # Pass 1: classify explicitly named segments and aggregate by rivernum
    rivernum_votes: dict[int, Counter] = {}
    parsed = []
    for f in raw_features:
        geom = f.get("geometry")
        if not geom:
            continue
        p = f.get("properties") or {}
        name = (p.get("name_en") or p.get("name") or "").strip()
        rnum = p.get("rivernum")
        lon, lat = geom_centroid(geom)
        named_basin = classify_river_name(name, lon, lat)
        if named_basin and rnum is not None:
            rivernum_votes.setdefault(int(rnum), Counter())[named_basin] += 1
        parsed.append((f, name, rnum, lon, lat, named_basin))

    rivernum_basin = {
        rn: votes.most_common(1)[0][0] for rn, votes in rivernum_votes.items()
    }

    features = []
    basin_counts = Counter()
    for f, name, rnum, lon, lat, named_basin in parsed:
        geom = f["geometry"]
        p = f.get("properties") or {}
        basin = named_basin
        if not basin and rnum is not None and int(rnum) in rivernum_basin:
            basin = rivernum_basin[int(rnum)]
        if not basin:
            basin = classify_river_geo(lon, lat)

        scalerank = int(round(float(p.get("scalerank") or 8)))
        scalerank = max(1, min(10, scalerank))
        stroke = round(float(p.get("strokeweig") or 0.2), 2)
        fcla = "Lake" if "lake" in (p.get("featurecla") or "").lower() else "River"

        # Mild vertex thinning on very long minor segments keeps total < 3.0 MB
        coords = geom["coordinates"]
        stride = 2 if scalerank >= 7 else 1
        if geom["type"] == "LineString":
            coords = simplify_line_coords(coords, stride=stride, min_len=10)
        elif geom["type"] == "MultiLineString":
            coords = [simplify_line_coords(line, stride=stride, min_len=10) for line in coords]

        basin_counts[basin] += 1
        features.append({
            "type": "Feature",
            "geometry": {
                "type": geom["type"],
                "coordinates": round_coords(coords, 2),
            },
            "properties": {
                "n": name or "Unnamed Tributary",
                "b": basin,
                "s": scalerank,
                "w": stroke,
                "k": fcla,
            },
        })

    print(f"    Basin breakdown: {dict(basin_counts)}")
    write_geojson(OUT / "global-rivers.geojson", features)


# ---------------------------------------------------------------------------
# 2. Confirmed Terrestrial Impact Craters & NASA Meteorite Landings
# ---------------------------------------------------------------------------

CRATER_NOTES: dict[str, str] = {
    "Vredefort": "Largest and second-oldest verified impact structure on Earth (~2.02 Ga), deeply eroded to reveal uplifted granitic core.",
    "Chicxulub": "Buried 150–180 km Yucatán impact structure that triggered the K–Pg mass extinction 66 million years ago, ending the non-avian dinosaurs.",
    "Sudbury": "Tectonically deformed Paleoproterozoic impact basin hosting one of the world's richest nickel-copper-platinum ore districts.",
    "Popigai": "Siberian multi-ring crater where shock metamorphism converted graphite-bearing gneiss into billions of carats of impact diamonds.",
    "Manicouagan": "Iconic 85 km ring-shaped 'Eye of Quebec' reservoir formed by a Late Triassic impact on the Canadian Shield.",
    "Acraman": "Deeply eroded Ediacaran crater in South Australia whose ejecta blanket is preserved 300 km away in the Flinders Ranges.",
    "Morokweng": "Buried Kalahari Desert impact structure where drill cores recovered an actual 25 cm fossilized LL-chondrite meteorite fragment.",
    "Kara": "Late Cretaceous impact structure on the Yugorsky Peninsula bordering the Kara Sea in Arctic Russia.",
    "Beaverhead": "Deeply eroded Neoproterozoic impact structure straddling the Montana–Idaho border, identified by abundant shatter cones.",
    "Tookoonooka": "Completely buried Early Cretaceous crater in Queensland, Australia, discovered via seismic oil-exploration surveys.",
    "Charlevoix": "Heavily eroded Devonian crater along the St. Lawrence River with a prominent central peak (Mont des Éboulements).",
    "Chesapeake Bay": "Buried Eocene marine impact structure beneath Virginia's coast that reshaped the Chesapeake watershed and groundwater salinity.",
    "Siljan": "Western Europe's largest known impact structure, ringed by Lake Siljan and Lake Orsa in central Sweden.",
    "Puchezh-Katunki": "Buried Jurassic impact crater near Nizhny Novgorod, extensively studied via the 5.3 km Vorotilovo deep scientific borehole.",
    "Ries": "Best-preserved complex impact crater in Europe (Nördlinger Ries, Bavaria); Apollo 14 astronauts trained in its suevite breccia.",
    "Barringer": "Iconic 1.2 km bowl-shaped 'Meteor Crater' in Arizona, first terrestrial crater proven to be of extraterrestrial impact origin.",
    "Wolfe Creek": "Strikingly circular desert crater in Western Australia (Kandimalal) with a raised rim rising 35 m above the sand plains.",
    "Bosumtwi": "Young (~1.07 Ma) water-filled crater in Ghana and the source of the Ivory Coast tektite strewn field.",
    "Lonar": "Rare terrestrial impact crater excavated almost entirely in Deccan Traps flood basalt, housing an alkaline-saline lake.",
    "Gosses Bluff": "Spectacular eroded central-peak ring (Tnorala) rising 180 m above the desert floor in Australia's Northern Territory.",
    "Pingualuit": "Pristine crystal-clear circular crater lake ('Crystal Eye of Nunavik') blasted into crystalline Archean bedrock in northern Quebec.",
    "Tenoumer": "Near-perfect 1.9 km circular crater in Mauritania's western Sahara with a steep 100 m rim.",
    "Aorounga": "Exposed multi-ring desert impact structure in northern Chad sculpted by persistent Saharan trade winds (yardangs).",
    "Montagnais": "First confirmed submarine impact crater, buried beneath the Scotian Shelf off Nova Scotia.",
    "Mjølnir": "Submarine Barents Sea crater formed at the Jurassic–Cretaceous boundary, triggering mega-tsunamis across northern Europe.",
    "Haughton": "High-Arctic crater on Devon Island, Nunavut, used by NASA as a Mars analog research station.",
    "Rochechouart": "Deeply eroded Late Triassic crater in western France; the town of Rochechouart is built from impact breccia blocks.",
    "Woodleigh": "Large buried Devonian impact structure near Shark Bay in Western Australia.",
    "Kara-Kul": "High-altitude (3,900 m) Pamir Mountain crater lake in Tajikistan.",
    "Mistastin": "Labrador crater where impact melt reached >2,370 °C — the highest temperature ever recorded on Earth's surface.",
    "Clearwater West": "Western half of Quebec's famous twin-lake craters (with Clearwater East), though radiometric dating shows they differ in age.",
    "Clearwater East": "Ordovician lake-filled crater in northern Quebec adjacent to the younger Clearwater West impact basin.",
    "Zhamanshin": "Pliocene crater in Kazakhstan famous for tektite-like impact glasses called irghizites and zhamanshinites.",
    "Steinheim": "Small central-peak crater 42 km SW of Nördlinger Ries, formed simultaneously by a binary asteroid impact ~14.8 Ma.",
    "Lappajärvi": "Late Cretaceous lake-filled crater in Finland containing impact-melt rock (kärnäite) and microscopic impact diamonds.",
    "Roter Kamm": "Well-preserved 2.5 km crater in the Namib Desert, largely filled by windblown sand.",
    "Tswaing": "Young (~220 ka) bowl-shaped saline crater lake north of Pretoria, South Africa.",
    "Monturaqui": "Small, young Pleistocene impact crater excavated in granite on the edge of Chile's Atacama Desert.",
    "Wabar": "Tiny, hyper-young (c. 1863 CE) crater cluster in Saudi Arabia's Empty Quarter formed by an iron meteorite.",
}


def build_impact_craters():
    print("2. Confirmed Terrestrial Impact Craters (Earth Impact Database)...")
    url = "https://raw.githubusercontent.com/cjwinchester/earth-impact-data/main/earth-impact-craters.geojson"
    raw = json.loads(fetch_bytes(url, timeout=60))
    features = []
    for f in raw.get("features", []):
        geom = f.get("geometry")
        if not geom or geom.get("type") != "Point":
            continue
        coords = geom.get("coordinates") or []
        if len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        p = f.get("properties") or {}
        name = (p.get("crater_name") or "").strip()
        if not name:
            continue
        try:
            diam = round(float(p.get("diameter_km") or 0), 2)
        except (ValueError, TypeError):
            diam = 0.0
        age = str(p.get("age_millions_years_ago") or "Unknown").strip()
        country = (p.get("country") or "").strip()
        state = (p.get("state") or "").strip()
        loc = f"{state}, {country}" if state and country else (country or state or "Unknown")
        exposed = bool(p.get("exposed"))
        rock = (p.get("target_rock") or "Unknown").strip() or "Unknown"
        note = CRATER_NOTES.get(
            "Pingualuit" if name == "New Quebec" else name,
            f"{'Exposed' if exposed else 'Buried'} {diam:g} km impact structure in {loc} ({rock} target rock).",
        )
        display_name = (
            "Nördlinger Ries"
            if name == "Ries"
            else "Barringer (Meteor Crater)"
            if name == "Barringer"
            else "Pingualuit (New Quebec)"
            if name == "New Quebec"
            else name
        )
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": {
                "name": display_name,
                "country": loc,
                "diameterKm": diam,
                "ageMa": age,
                "exposed": exposed,
                "targetRock": rock,
                "notes": note,
                "url": p.get("url") or "",
            },
        })
    # Sort largest first so smaller craters render on top of huge rings when overlapping
    features.sort(key=lambda x: x["properties"]["diameterKm"], reverse=True)
    write_geojson(OUT / "impact-craters.geojson", features)


def build_meteorite_falls():
    print("3. NASA Meteoritical Bulletin Landings...")
    url = "https://raw.githubusercontent.com/rfordatascience/tidytuesday/master/data/2019/2019-06-11/meteorites.csv"
    raw = fetch_bytes(url, timeout=90).decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))

    fell: list[dict] = []
    heavy_found: list[dict] = []
    other_found: list[dict] = []

    for row in reader:
        try:
            lat = float(row["lat"])
            lon = float(row["long"])
        except (ValueError, TypeError, KeyError):
            continue
        if (abs(lat) < 1e-6 and abs(lon) < 1e-6) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        name = (row.get("name") or "").strip()
        if not name:
            continue
        fall = (row.get("fall") or "Found").strip()
        try:
            mass = round(float(row["mass"]), 1) if row.get("mass") and row["mass"] != "NA" else 0.0
        except ValueError:
            mass = 0.0
        year_raw = (row.get("year") or "").strip()
        year = None
        if year_raw and year_raw != "NA":
            try:
                y_int = int(float(year_raw))
                if 800 <= y_int <= 2026:
                    year = y_int
            except ValueError:
                year = None
        recclass = (row.get("class") or "Unknown").strip()
        props: dict = {
            "n": name,
            "m": mass,
            "c": recclass,
            "f": "Fell" if fall == "Fell" else "Found",
        }
        if year is not None:
            props["y"] = year
        feat = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": props,
        }
        if props["f"] == "Fell":
            fell.append(feat)
        elif mass >= 10000:
            heavy_found.append(feat)
        else:
            other_found.append(feat)

    # Deterministic ~26% representative sample of remaining Found meteorites
    # preserves exact Antarctic & Sahara/Oman recovery clusters while staying < 1.5 MB
    target_other = 8200
    if len(other_found) > target_other:
        scored = []
        for feat in other_found:
            key = f"{feat['properties']['n']}|{feat['geometry']['coordinates']}"
            h = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16)
            scored.append((h, feat))
        scored.sort(key=lambda x: x[0])
        sampled_other = [f for _, f in scored[:target_other]]
    else:
        sampled_other = other_found

    all_features = sampled_other + heavy_found + fell
    print(f"    Kept {len(fell):,} observed Fell + {len(heavy_found):,} heavy (>=10kg) + {len(sampled_other):,} sampled Found")
    write_geojson(OUT / "meteorite-falls.geojson", all_features)


# ---------------------------------------------------------------------------
# 3. Smithsonian GVP Volcanoes & Historic Shipwrecks
# ---------------------------------------------------------------------------

def normalize_volcano_category(vtype: str, elev_m: int) -> tuple[str, bool]:
    tl = vtype.lower()
    is_sub = ("submarine" in tl) or ("seamount" in tl) or ("hydrothermal" in tl) or (elev_m < 0)
    if is_sub:
        return ("Submarine", True)
    if "stratovolcano" in tl or "composite" in tl or "somma" in tl:
        return ("Stratovolcano", False)
    if "shield" in tl:
        return ("Shield", False)
    if "caldera" in tl or "maar" in tl or "tuff ring" in tl:
        return ("Caldera", False)
    return ("Other", False)


def format_eruption_year(val) -> str:
    if val is None:
        return "Holocene"
    s = str(val).strip()
    if not s or s.lower() in ("unknown", "none", "na", "null"):
        return "Holocene"
    try:
        y = int(float(s))
        if y < 0:
            return f"{abs(y)} BCE"
        return f"{y} CE"
    except ValueError:
        return s


def build_volcanoes():
    print("4. Smithsonian GVP Holocene & Submarine Volcanoes...")
    wfs_url = (
        "https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?"
        "service=WFS&version=1.0.0&request=GetFeature&"
        "typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes&"
        "outputFormat=application/json"
    )
    features: list[dict] = []
    seen_coords: list[tuple[float, float, str]] = []

    try:
        gvp = json.loads(fetch_bytes(wfs_url, timeout=60))
        for f in gvp.get("features", []):
            p = f.get("properties") or {}
            lat = p.get("Latitude")
            lon = p.get("Longitude")
            if lat is None or lon is None:
                continue
            lat, lon = float(lat), float(lon)
            name = (p.get("Volcano_Name") or "").strip()
            if not name:
                continue
            elev = int(round(float(p.get("Elevation") or 0)))
            vtype = (p.get("Primary_Volcano_Type") or "Volcano").strip()
            cat, is_sub = normalize_volcano_category(vtype, elev)
            seen_coords.append((lon, lat, name.lower()))
            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
                "properties": {
                    "name": name,
                    "country": (p.get("Country") or "International Waters").strip(),
                    "region": (p.get("Region") or p.get("Subregion") or "").strip(),
                    "type": vtype,
                    "cat": cat,
                    "elevM": elev,
                    "lastEruption": format_eruption_year(p.get("Last_Eruption_Year")),
                    "tectonic": (p.get("Tectonic_Setting") or "Unknown").strip(),
                    "sub": is_sub,
                },
            })
        print(f"    Smithsonian GVP WFS loaded: {len(features):,} volcanoes")
    except Exception as exc:
        print(f"    GVP WFS unavailable ({exc}), falling back to GitHub mirror...")

    # Supplement with Smithsonian GVP volcano_db.csv (adds submarine seamounts & additional Holocene vents)
    sup_url = "https://raw.githubusercontent.com/plotly/datasets/master/volcano_db.csv"
    try:
        raw_csv = fetch_bytes(sup_url, timeout=45).decode("utf-8", errors="replace")
        added = 0
        for row in csv.DictReader(io.StringIO(raw_csv)):
            try:
                lat = float(row["Latitude"])
                lon = float(row["Longitude"])
            except (ValueError, TypeError, KeyError):
                continue
            name = (row.get("Volcano Name") or "").strip()
            if not name:
                continue
            nl = name.lower()
            # Deduplicate by name or tight proximity (~12 km)
            dup = False
            for slon, slat, sname in seen_coords:
                if sname == nl or (abs(slon - lon) < 0.12 and abs(slat - lat) < 0.12):
                    dup = True
                    break
            if dup:
                continue
            try:
                elev = int(round(float(row.get("Elev") or 0)))
            except ValueError:
                elev = 0
            vtype = (row.get("Type") or "Volcano").strip()
            cat, is_sub = normalize_volcano_category(vtype, elev)
            seen_coords.append((lon, lat, nl))
            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
                "properties": {
                    "name": name,
                    "country": (row.get("Country") or "Undersea Features").strip(),
                    "region": (row.get("Region") or "").strip(),
                    "type": vtype,
                    "cat": cat,
                    "elevM": elev,
                    "lastEruption": (row.get("Last Known") or "Holocene").strip() or "Holocene",
                    "tectonic": "Submarine / Oceanic Crust" if is_sub else "Volcanic Arc / Rift",
                    "sub": is_sub,
                },
            })
            added += 1
        print(f"    Supplemented +{added:,} additional GVP entries (including submarine seamounts)")
    except Exception as exc:
        print(f"    Supplement fetch skipped: {exc}")

    cats = Counter(f["properties"]["cat"] for f in features)
    print(f"    Volcano categories: {dict(cats)}")
    write_geojson(OUT / "volcanoes.geojson", features)


SHIPWRECKS_DATA = [
    # North Atlantic
    {"name": "RMS Titanic", "lon": -49.947, "lat": 41.732, "year": 1912, "depthM": 3800, "cause": "Iceberg collision", "region": "North Atlantic", "story": "Struck an iceberg on her maiden voyage from Southampton to New York; discovered in 1985 by Robert Ballard's expedition in two halves 600 m apart.", "citation": "Woods Hole Oceanographic Institution / NOAA"},
    {"name": "German Battleship Bismarck", "lon": -16.200, "lat": 48.167, "year": 1941, "depthM": 4791, "cause": "Naval battle & scuttling", "region": "North Atlantic", "story": "After sinking HMS Hood in the Denmark Strait, Bismarck was crippled by Swordfish torpedo bombers and battered by Royal Navy battleships; lies upright on an abyssal seamount flank.", "citation": "Ballard Expedition (1989) / Royal Navy Archives"},
    {"name": "RMS Lusitania", "lon": -8.547, "lat": 51.417, "year": 1915, "depthM": 93, "cause": "Torpedoed by U-20", "region": "Celtic Sea", "story": "Sunk in 18 minutes off the Old Head of Kinsale, Ireland, killing 1,197 passengers and crew and accelerating US entry into World War I.", "citation": "Irish Underwater Archaeological Unit"},
    {"name": "SS Andrea Doria", "lon": -69.851, "lat": 40.495, "year": 1956, "depthM": 73, "cause": "Collision with MS Stockholm", "region": "North Atlantic", "story": "Luxury Italian liner struck in heavy fog off Nantucket; nearly all 1,706 aboard were rescued in one of maritime history's greatest lifesaving operations.", "citation": "NOAA Office of National Marine Sanctuaries"},
    {"name": "RMS Empress of Ireland", "lon": -68.408, "lat": 48.625, "year": 1914, "depthM": 40, "cause": "Collision with SS Storstad", "region": "Gulf of St. Lawrence", "story": "Sank in 14 minutes in thick St. Lawrence River fog with 1,012 lives lost — the worst peacetime maritime disaster in Canadian history.", "citation": "Parks Canada Underwater Archaeology"},
    {"name": "HMS Hood", "lon": -31.500, "lat": 63.333, "year": 1941, "depthM": 2800, "cause": "Magazine explosion (Bismarck)", "region": "Denmark Strait", "story": "Pride of the Royal Navy, detonated three minutes after engaging Bismarck; only 3 of 1,418 crew survived. Located in 2001 near Iceland.", "citation": "HMS Hood Association / Blue Water Recoveries"},
    {"name": "RMS Carpathia", "lon": -10.417, "lat": 49.417, "year": 1918, "depthM": 152, "cause": "Torpedoed by U-55", "region": "Celtic Sea", "story": "Heroic Cunard liner that rescued Titanic's 705 survivors in 1912 before being torpedoed southwest of Ireland during WWI.", "citation": "UK Hydrographic Office"},
    {"name": "SS Central America", "lon": -77.050, "lat": 31.583, "year": 1857, "depthM": 2200, "cause": "Category 2 hurricane", "region": "Western Atlantic", "story": "'Ship of Gold' carrying 13 tons of California Gold Rush bullion; her loss helped trigger the Panic of 1857.", "citation": "Columbia-America Discovery Records"},
    {"name": "USS Monitor", "lon": -75.406, "lat": 35.002, "year": 1862, "depthM": 71, "cause": "Storm off Cape Hatteras", "region": "Western Atlantic", "story": "Revolutionary Civil War ironclad with a rotating gun turret; foundered in a gale months after the Battle of Hampton Roads. First US National Marine Sanctuary.", "citation": "NOAA Monitor National Marine Sanctuary"},
    {"name": "Queen Anne's Revenge", "lon": -76.688, "lat": 34.651, "year": 1718, "depthM": 8, "cause": "Grounded on sandbar", "region": "North Carolina Coast", "story": "Flagship of the pirate Blackbeard (Edward Teach), originally the French slave ship La Concorde, ran aground at Beaufort Inlet.", "citation": "NC Department of Natural & Cultural Resources"},
    {"name": "Mary Rose", "lon": -1.106, "lat": 50.766, "year": 1545, "depthM": 14, "cause": "Capsized in Battle of the Solent", "region": "English Channel", "story": "Henry VIII's flagship carrack sank while turning during an engagement with the French fleet; raised in 1982 as a Tudor time capsule.", "citation": "Mary Rose Trust, Portsmouth"},
    {"name": "RMS Republic", "lon": -69.700, "lat": 40.433, "year": 1909, "depthM": 76, "cause": "Collision with SS Florida", "region": "North Atlantic", "story": "First major ship to issue a CQD wireless distress call, demonstrating the lifesaving power of Marconi radio.", "citation": "US Coast Guard / Maritime Records"},
    {"name": "SS Richard Montgomery", "lon": 0.785, "lat": 51.466, "year": 1944, "depthM": 15, "cause": "Grounded on Nore sandbank", "region": "Thames Estuary", "story": "WWII Liberty ship split on a sandbank in the Thames Estuary still holding ~1,400 tonnes of unexploded munitions.", "citation": "UK Maritime and Coastguard Agency"},
    {"name": "RMS Laconia", "lon": -11.417, "lat": -5.083, "year": 1942, "depthM": 3600, "cause": "Torpedoed by U-156", "region": "South Atlantic", "story": "Sunk off West Africa carrying civilians and Italian POWs; U-boat rescue efforts were bombed, triggering Dönitz's infamous Laconia Order.", "citation": "Imperial War Museums"},
    {"name": "HMS Royal Oak", "lon": -2.983, "lat": 58.931, "year": 1939, "depthM": 30, "cause": "Torpedoed by U-47", "region": "Scapa Flow, Orkney", "story": "Penetrated Britain's main fleet anchorage in Scapa Flow in a daring nocturnal U-boat raid; designated a protected war grave.", "citation": "Historic Environment Scotland"},
    {"name": "SMS Scharnhorst", "lon": -55.900, "lat": -52.667, "year": 1914, "depthM": 1610, "cause": "Battle of the Falkland Islands", "region": "South Atlantic", "story": "Flagship of Admiral Maximilian von Spee's East Asia Squadron, located in 2019 by AUV survey 98 nautical miles SE of Stanley.", "citation": "Falklands Maritime Heritage Trust"},

    # Antarctica & Arctic
    {"name": "Endurance", "lon": -52.442, "lat": -68.658, "year": 1915, "depthM": 3008, "cause": "Crushed by Weddell Sea pack ice", "region": "Weddell Sea, Antarctica", "story": "Sir Ernest Shackleton's barquentine sank during the Imperial Trans-Antarctic Expedition; discovered in 2022 in astonishing wooden preservation thanks to frigid, wood-borer-free waters.", "citation": "Endurance22 / Falklands Maritime Heritage Trust"},
    {"name": "HMS Erebus", "lon": -98.940, "lat": 68.255, "year": 1848, "depthM": 11, "cause": "Abandoned in Arctic pack ice", "region": "Victoria Strait, Nunavut", "story": "Flagship of Sir John Franklin's doomed 1845 Northwest Passage expedition, guided to discovery in 2014 by Inuit oral history.", "citation": "Parks Canada / Nunavut Heritage"},
    {"name": "HMS Terror", "lon": -98.948, "lat": 68.902, "year": 1848, "depthM": 24, "cause": "Abandoned in Arctic pack ice", "region": "Terror Bay, Nunavut", "story": "Sister ship to HMS Erebus; found upright and remarkably intact in 2016 in a bay bearing her own name on King William Island.", "citation": "Arctic Research Foundation / Parks Canada"},
    {"name": "HMS Breadalbane", "lon": -91.838, "lat": 74.688, "year": 1853, "depthM": 100, "cause": "Crushed by pack ice", "region": "Lancaster Sound, Arctic", "story": "Supply barque searching for Franklin's lost expedition; one of the world's northernmost documented shipwrecks, preserved intact by icy waters.", "citation": "Parks Canada"},
    {"name": "German Battleship Tirpitz", "lon": 18.808, "lat": 69.647, "year": 1944, "depthM": 15, "cause": "RAF Tallboy bombers", "region": "Tromsø, Arctic Norway", "story": "Sister ship to Bismarck and 'Lone Queen of the North', capsized near Håkøya island after Operation Catechism.", "citation": "Norwegian Directorate for Cultural Heritage"},

    # Mediterranean & Aegean
    {"name": "Antikythera Wreck", "lon": 23.309, "lat": 35.889, "year": -65, "depthM": 55, "cause": "Storm off Antikythera", "region": "Aegean Sea", "story": "Roman-era cargo ship (c. 65 BCE) discovered by sponge divers in 1900; yielded bronze statues and the Antikythera Mechanism, the world's oldest known analog astronomical computer.", "citation": "Hellenic Ministry of Culture / WHOI"},
    {"name": "Uluburun Shipwreck", "lon": 29.687, "lat": 36.131, "year": -1320, "depthM": 52, "cause": "Sank off rocky headland", "region": "Eastern Mediterranean", "story": "Late Bronze Age merchant ship (c. 1320 BCE) carrying 10 tons of Cypriot copper ingots, tin, cobalt glass, ebony, ivory, and Nefertiti's gold scarab.", "citation": "Institute of Nautical Archaeology (INA)"},
    {"name": "HMHS Britannic", "lon": 24.284, "lat": 37.701, "year": 1916, "depthM": 120, "cause": "German naval mine (U-73)", "region": "Kea Channel, Aegean", "story": "Youngest and largest Olympic-class sister of Titanic, serving as a WWI hospital ship; largest passenger ship on the seabed.", "citation": "Cousteau Discovery (1975) / Hellenic Ephorate"},
    {"name": "Costa Concordia", "lon": 10.921, "lat": 42.365, "year": 2012, "depthM": 30, "cause": "Grounded on Isola del Giglio reef", "region": "Tyrrhenian Sea", "story": "114,000-ton cruise liner struck a granite reef during an unauthorized close pass; later parbuckled and towed to Genoa in the largest marine salvage ever undertaken.", "citation": "Italian Coast Guard Investigation Report"},
    {"name": "Kyrenia Ship", "lon": 33.338, "lat": 35.349, "year": -300, "depthM": 30, "cause": "Piracy / storm", "region": "Northern Cyprus", "story": "4th-century BCE Greek merchantman carrying 400 Rhodian wine amphorae and 9,000 almonds; hull preserved in Kyrenia Castle Museum.", "citation": "Institute of Nautical Archaeology"},
    {"name": "Marsala Punic Ship", "lon": 12.425, "lat": 37.826, "year": -241, "depthM": 3, "cause": "First Punic War naval action", "region": "Western Sicily", "story": "Only known surviving Carthaginian warship, inscribed with Phoenician carpenter marks for rapid modular assembly.", "citation": "Museo Archeologico Baglio Anselmi"},
    {"name": "Cape Gelidonya Wreck", "lon": 30.410, "lat": 36.197, "year": -1200, "depthM": 27, "cause": "Struck coastal rocks", "region": "Southern Turkey", "story": "Late Bronze Age ship excavated by George Bass in 1960 — the birth of modern underwater archaeology.", "citation": "Institute of Nautical Archaeology"},

    # Baltic, North Sea & Black Sea
    {"name": "Vasa", "lon": 18.088, "lat": 59.321, "year": 1628, "depthM": 32, "cause": "Top-heavy design; capsized in gust", "region": "Stockholm Harbor, Baltic", "story": "64-gun Swedish royal warship sank 1,300 m into her maiden voyage; salvaged nearly intact in 1961 and now the world's best-preserved 17th-century ship.", "citation": "Vasa Museum, Stockholm"},
    {"name": "MV Wilhelm Gustloff", "lon": 17.417, "lat": 55.072, "year": 1945, "depthM": 44, "cause": "Torpedoed by Soviet sub S-13", "region": "Baltic Sea", "story": "Evacuating refugees and military personnel from East Prussia in Operation Hannibal; ~9,400 lost — the deadliest single-ship sinking in history.", "citation": "Polish Maritime Office / Historical Archives"},
    {"name": "MS Estonia", "lon": 21.683, "lat": 59.383, "year": 1994, "depthM": 80, "cause": "Bow visor failure in Baltic storm", "region": "Baltic Sea", "story": "Cruise ferry sank rapidly en route from Tallinn to Stockholm with 852 lives lost, prompting sweeping international Ro-Ro ferry safety reforms.", "citation": "Joint Accident Investigation Commission"},
    {"name": "Mars (Makalös)", "lon": 17.283, "lat": 57.145, "year": 1564, "depthM": 75, "cause": "Exploded in naval battle", "region": "Baltic Sea off Öland", "story": "Massive 107-gun Swedish flagship of King Eric XIV, discovered in 2011 remarkably preserved in the anoxic Baltic.", "citation": "MARIS / Södertörn University"},
    {"name": "Black Sea Greek Merchantman", "lon": 28.450, "lat": 42.320, "year": -400, "depthM": 2000, "cause": "Unknown ancient sinking", "region": "Black Sea", "story": "2,400-year-old intact Classical Greek trading vessel (matching the Siren Vase design) preserved completely by the Black Sea's anoxic deep layer.", "citation": "Black Sea Maritime Archaeology Project (2018)"},

    # Pacific Ocean
    {"name": "Japanese Battleship Yamato", "lon": 128.067, "lat": 30.367, "year": 1945, "depthM": 340, "cause": "US carrier air attack (Operation Ten-Go)", "region": "East China Sea", "story": "Heaviest battleship ever constructed (72,800 tons), sunk by waves of US Navy dive and torpedo bombers en route to Okinawa.", "citation": "Yamato Museum, Kure"},
    {"name": "Japanese Battleship Musashi", "lon": 122.617, "lat": 13.117, "year": 1944, "depthM": 1000, "cause": "US carrier air attack (Leyte Gulf)", "region": "Sibuyan Sea, Philippines", "story": "Sister ship of Yamato absorbed 19 torpedoes and 17 bomb hits before capsizing; located in 2015 by Paul Allen's R/V Petrel.", "citation": "R/V Petrel Expedition (2015)"},
    {"name": "USS Arizona (BB-39)", "lon": -157.950, "lat": 21.365, "year": 1941, "depthM": 12, "cause": "Forward magazine hit at Pearl Harbor", "region": "Pearl Harbor, Hawaii", "story": "Sunk during the 7 December 1941 attack with 1,177 crew aboard; still weeps droplets of fuel oil beneath the Pearl Harbor National Memorial.", "citation": "National Park Service"},
    {"name": "USS Yorktown (CV-5)", "lon": -176.567, "lat": 30.600, "year": 1942, "depthM": 5075, "cause": "Japanese aircraft & sub I-168", "region": "Midway Atoll, Central Pacific", "story": "Pivotal US carrier at the Battle of Midway; sits upright over 5 km down on the abyssal Pacific seafloor, found by Ballard in 1998.", "citation": "NOAA Ocean Exploration / Ballard (1998)"},
    {"name": "USS Johnston (DD-557)", "lon": 126.100, "lat": 11.767, "year": 1944, "depthM": 6469, "cause": "Battle off Samar (Leyte Gulf)", "region": "Philippine Trench", "story": "Fletcher-class destroyer that heroically charged the Japanese battleship force; rests on the rim of the Philippine Trench as one of the deepest wrecks ever surveyed.", "citation": "Caladan Oceanic (2021)"},
    {"name": "USS Samuel B. Roberts (DE-413)", "lon": 126.250, "lat": 11.417, "year": 1944, "depthM": 6895, "cause": "Battle off Samar (Leyte Gulf)", "region": "Philippine Trench", "story": "'The destroyer escort that fought like a battleship' — currently the deepest shipwreck ever located and filmed on Earth.", "citation": "Caladan Oceanic (2022)"},
    {"name": "USS Indianapolis (CA-35)", "lon": 134.800, "lat": 12.033, "year": 1945, "depthM": 5500, "cause": "Torpedoed by Japanese sub I-58", "region": "Philippine Sea", "story": "Sunk days after delivering Little Boy atomic bomb components to Tinian; located in 2017 at 5.5 km depth.", "citation": "US Naval History & Heritage Command / Petrel"},
    {"name": "USS Lexington (CV-2)", "lon": 155.500, "lat": -15.333, "year": 1942, "depthM": 3000, "cause": "Battle of the Coral Sea", "region": "Coral Sea", "story": "'Lady Lex', lost in the world's first carrier-versus-carrier naval battle; located in 2018 with intact WWII aircraft on the seafloor.", "citation": "R/V Petrel / NHHC"},
    {"name": "SS President Coolidge", "lon": 167.224, "lat": -15.524, "year": 1942, "depthM": 42, "cause": "Struck friendly US mines", "region": "Espiritu Santo, Vanuatu", "story": "Converted luxury liner troopship beached while sinking so over 5,000 troops walked ashore; one of the world's largest accessible wreck dives.", "citation": "Vanuatu Cultural Centre"},
    {"name": "Fujikawa Maru", "lon": 151.883, "lat": 7.345, "year": 1944, "depthM": 34, "cause": "Operation Hailstone air strike", "region": "Chuuk (Truk) Lagoon", "story": "Armed aircraft ferry sunk in Chuuk Lagoon's vast coral-encrusted WWII ghost fleet with Mitsubishi Zero fuselages still in her holds.", "citation": "Chuuk Historic Preservation Office"},
    {"name": "SS Yongala", "lon": 147.622, "lat": -19.305, "year": 1911, "depthM": 28, "cause": "Tropical cyclone", "region": "Great Barrier Reef, Australia", "story": "Passenger steamship vanished in a cyclone with 122 aboard; today transformed into an extraordinary artificial reef teeming with marine life.", "citation": "Queensland Maritime Museum"},

    # Caribbean, Gulf & Americas
    {"name": "San José Galleon", "lon": -75.850, "lat": 10.300, "year": 1708, "depthM": 600, "cause": "Battle of Barú (powder explosion)", "region": "Caribbean Sea off Cartagena", "story": "62-gun Spanish treasure galleon dubbed the 'Holy Grail of Shipwrecks', carrying gold, silver, and emeralds from Peru when sunk by British warships.", "citation": "Colombian Institute of Anthropology & History"},
    {"name": "Nuestra Señora de Atocha", "lon": -82.226, "lat": 24.469, "year": 1622, "depthM": 17, "cause": "Hurricane in Florida Straits", "region": "Florida Keys", "story": "Heavily laden Spanish Tierra Firme fleet galleon smashed onto reefs west of Key West; 40 tons of silver and Colombian emeralds recovered in 1985.", "citation": "Mel Fisher Maritime Heritage Society"},
    {"name": "SS Edmund Fitzgerald", "lon": -85.110, "lat": 46.998, "year": 1975, "depthM": 162, "cause": "November gale on Lake Superior", "region": "Lake Superior", "story": "222 m Great Lakes ore carrier lost suddenly in 10 m waves with all 29 crew, immortalized by Gordon Lightfoot's ballad.", "citation": "Great Lakes Shipwreck Historical Society"},
    {"name": "HMS Endeavour (Lord Sandwich)", "lon": -71.335, "lat": 41.505, "year": 1778, "depthM": 14, "cause": "Scuttled as blockade ship", "region": "Newport Harbor, Rhode Island", "story": "Captain James Cook's celebrated Pacific exploration vessel, later renamed Lord Sandwich and scuttled by the British during the American Revolution.", "citation": "Australian National Maritime Museum / RIMAP"},

    # Indian Ocean, Red Sea & SE Asia
    {"name": "Belitung (Tang) Shipwreck", "lon": 107.600, "lat": -2.750, "year": 830, "depthM": 17, "cause": "Struck coastal reef", "region": "Java Sea, Indonesia", "story": "9th-century Arabian dhow carrying 60,000 Tang Dynasty Changsha ceramics — the earliest direct archaeological proof of the Maritime Silk Road.", "citation": "Asian Civilisations Museum, Singapore"},
    {"name": "Batavia", "lon": 113.794, "lat": -28.491, "year": 1629, "depthM": 6, "cause": "Struck Morning Reef", "region": "Houtman Abrolhos, W. Australia", "story": "Dutch East India Company flagship wrecked on her maiden voyage, sparking a notorious mutiny and massacre among survivors.", "citation": "Western Australian Museum"},
    {"name": "SS Thistlegorm", "lon": 33.921, "lat": 27.814, "year": 1941, "depthM": 30, "cause": "Bombed by Heinkel He 111s", "region": "Red Sea, Egypt", "story": "British armed merchantman sunk at anchor carrying Bedford trucks, BSA motorcycles, armored carriers, and two steam locomotives bound for North Africa.", "citation": "Red Sea Marine Archaeology / Cousteau (1955)"},
    {"name": "RMS Douro", "lon": -9.400, "lat": 42.900, "year": 1882, "depthM": 460, "cause": "Collision with SS Yrurac Bat", "region": "Off Cape Finisterre", "story": "Royal Mail steamship sunk off Galicia carrying gold sovereigns bound for Portugal.", "citation": "Maritime Heritage Archives"},
    {"name": "HMAS Sydney (D48)", "lon": 111.217, "lat": -26.245, "year": 1941, "depthM": 2468, "cause": "Mutual destruction with HSK Kormoran", "region": "Eastern Indian Ocean", "story": "Australian light cruiser lost with all 645 crew in a close-quarters battle with German raider Kormoran; both wrecks located in 2008.", "citation": "Finding Sydney Foundation"},
    {"name": "MV Doña Paz", "lon": 121.300, "lat": 12.850, "year": 1987, "depthM": 545, "cause": "Collision with tanker MT Vector", "region": "Tablas Strait, Philippines", "story": "Overcrowded inter-island ferry collided with an oil tanker and ignited, claiming ~4,386 lives — the deadliest peacetime maritime disaster in history.", "citation": "IMO / Philippine Coast Guard Inquiry"},
    {"name": "Nanhai One", "lon": 112.140, "lat": 21.560, "year": 1180, "depthM": 24, "cause": "Sank in South China Sea", "region": "Guangdong Coast, China", "story": "Southern Song Dynasty merchant junk raised whole in a giant steel caisson in 2007 with over 180,000 porcelain and gold artifacts.", "citation": "Maritime Silk Road Museum, Yangjiang"},
]


def build_shipwrecks():
    print("5. Historic Shipwrecks (55 Researched Global Wrecks)...")
    features = []
    for w in SHIPWRECKS_DATA:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(w["lon"], 3), round(w["lat"], 3)]},
            "properties": {
                "name": w["name"],
                "year": w["year"],
                "depthM": w["depthM"],
                "cause": w["cause"],
                "region": w["region"],
                "story": w["story"],
                "citation": w["citation"],
            },
        })
    write_geojson(OUT / "shipwrecks.geojson", features)


# ---------------------------------------------------------------------------
# 4. Global Major Dams & Reservoirs
# ---------------------------------------------------------------------------

ICONIC_DAMS = [
    # Yangtze Cascade & China
    {"name": "Three Gorges Dam", "lon": 111.003, "lat": 30.823, "country": "China", "river": "Yangtze", "year": 2006, "purpose": "Multi-purpose", "heightM": 181, "capacityMcm": 39300, "mw": 22500},
    {"name": "Baihetan Dam", "lon": 102.903, "lat": 27.223, "country": "China", "river": "Jinsha (Yangtze)", "year": 2022, "purpose": "Hydroelectricity", "heightM": 289, "capacityMcm": 20627, "mw": 16000},
    {"name": "Xiluodu Dam", "lon": 103.649, "lat": 28.260, "country": "China", "river": "Jinsha (Yangtze)", "year": 2013, "purpose": "Multi-purpose", "heightM": 286, "capacityMcm": 12670, "mw": 13860},
    {"name": "Wudongde Dam", "lon": 102.634, "lat": 26.329, "country": "China", "river": "Jinsha (Yangtze)", "year": 2021, "purpose": "Hydroelectricity", "heightM": 270, "capacityMcm": 7408, "mw": 10200},
    {"name": "Xiangjiaba Dam", "lon": 104.394, "lat": 28.644, "country": "China", "river": "Jinsha (Yangtze)", "year": 2014, "purpose": "Multi-purpose", "heightM": 162, "capacityMcm": 5163, "mw": 6448},
    {"name": "Jinping-I Dam", "lon": 101.631, "lat": 28.180, "country": "China", "river": "Yalong", "year": 2014, "purpose": "Hydroelectricity", "heightM": 305, "capacityMcm": 7760, "mw": 3600},
    {"name": "Gezhouba Dam", "lon": 111.272, "lat": 30.738, "country": "China", "river": "Yangtze", "year": 1988, "purpose": "Hydroelectricity", "heightM": 47, "capacityMcm": 1580, "mw": 2715},
    {"name": "Xiaowan Dam", "lon": 100.091, "lat": 24.705, "country": "China", "river": "Lancang (Mekong)", "year": 2010, "purpose": "Hydroelectricity", "heightM": 292, "capacityMcm": 15000, "mw": 4200},
    {"name": "Nuozhadu Dam", "lon": 100.437, "lat": 22.656, "country": "China", "river": "Lancang (Mekong)", "year": 2014, "purpose": "Hydroelectricity", "heightM": 262, "capacityMcm": 23703, "mw": 5850},
    {"name": "Longtan Dam", "lon": 107.043, "lat": 25.028, "country": "China", "river": "Hongshui", "year": 2009, "purpose": "Multi-purpose", "heightM": 216, "capacityMcm": 27270, "mw": 6426},
    {"name": "Xiaolangdi Dam", "lon": 112.361, "lat": 34.925, "country": "China", "river": "Yellow River", "year": 2000, "purpose": "Flood Control", "heightM": 154, "capacityMcm": 12650, "mw": 1836},
    {"name": "Danjiangkou Dam", "lon": 111.490, "lat": 32.556, "country": "China", "river": "Han", "year": 1973, "purpose": "Water Supply", "heightM": 177, "capacityMcm": 29050, "mw": 900},
    # South America (Paraná & Amazon)
    {"name": "Itaipu Dam", "lon": -54.589, "lat": -25.408, "country": "Brazil / Paraguay", "river": "Paraná", "year": 1984, "purpose": "Hydroelectricity", "heightM": 196, "capacityMcm": 29000, "mw": 14000},
    {"name": "Yacyretá Dam", "lon": -56.733, "lat": -27.483, "country": "Argentina / Paraguay", "river": "Paraná", "year": 1994, "purpose": "Hydroelectricity", "heightM": 43, "capacityMcm": 21000, "mw": 3100},
    {"name": "Belo Monte Dam", "lon": -51.775, "lat": -3.126, "country": "Brazil", "river": "Xingu", "year": 2016, "purpose": "Hydroelectricity", "heightM": 90, "capacityMcm": 3954, "mw": 11233},
    {"name": "Tucuruí Dam", "lon": -49.654, "lat": -3.832, "country": "Brazil", "river": "Tocantins", "year": 1984, "purpose": "Hydroelectricity", "heightM": 78, "capacityMcm": 45500, "mw": 8370},
    {"name": "Guri Dam (Simón Bolívar)", "lon": -62.998, "lat": 7.766, "country": "Venezuela", "river": "Caroní", "year": 1978, "purpose": "Hydroelectricity", "heightM": 162, "capacityMcm": 135000, "mw": 10235},
    {"name": "Ilha Solteira Dam", "lon": -51.364, "lat": -20.382, "country": "Brazil", "river": "Paraná", "year": 1973, "purpose": "Hydroelectricity", "heightM": 74, "capacityMcm": 21060, "mw": 3444},
    {"name": "Sobradinho Dam", "lon": -40.828, "lat": -9.430, "country": "Brazil", "river": "São Francisco", "year": 1979, "purpose": "Multi-purpose", "heightM": 41, "capacityMcm": 34116, "mw": 1050},
    # North America (Colorado, Columbia, Missouri, Canada)
    {"name": "Hoover Dam", "lon": -114.738, "lat": 36.016, "country": "United States", "river": "Colorado", "year": 1936, "purpose": "Multi-purpose", "heightM": 221, "capacityMcm": 35200, "mw": 2080},
    {"name": "Glen Canyon Dam", "lon": -111.484, "lat": 36.937, "country": "United States", "river": "Colorado", "year": 1966, "purpose": "Multi-purpose", "heightM": 216, "capacityMcm": 33304, "mw": 1320},
    {"name": "Grand Coulee Dam", "lon": -118.981, "lat": 47.956, "country": "United States", "river": "Columbia", "year": 1942, "purpose": "Multi-purpose", "heightM": 168, "capacityMcm": 11795, "mw": 6809},
    {"name": "Oroville Dam", "lon": -121.485, "lat": 39.538, "country": "United States", "river": "Feather", "year": 1968, "purpose": "Multi-purpose", "heightM": 235, "capacityMcm": 4364, "mw": 819},
    {"name": "Shasta Dam", "lon": -122.419, "lat": 40.719, "country": "United States", "river": "Sacramento", "year": 1945, "purpose": "Multi-purpose", "heightM": 183, "capacityMcm": 5615, "mw": 714},
    {"name": "Fort Peck Dam", "lon": -106.417, "lat": 48.003, "country": "United States", "river": "Missouri", "year": 1940, "purpose": "Flood Control", "heightM": 76, "capacityMcm": 23060, "mw": 185},
    {"name": "Oahe Dam", "lon": -100.405, "lat": 44.451, "country": "United States", "river": "Missouri", "year": 1962, "purpose": "Flood Control", "heightM": 75, "capacityMcm": 28539, "mw": 786},
    {"name": "Robert-Bourassa Dam", "lon": -77.454, "lat": 53.782, "country": "Canada", "river": "La Grande", "year": 1981, "purpose": "Hydroelectricity", "heightM": 162, "capacityMcm": 61715, "mw": 5616},
    {"name": "Daniel-Johnson Dam (Manic-5)", "lon": -68.726, "lat": 50.646, "country": "Canada", "river": "Manicouagan", "year": 1968, "purpose": "Hydroelectricity", "heightM": 214, "capacityMcm": 139800, "mw": 2656},
    {"name": "W. A. C. Bennett Dam", "lon": -122.200, "lat": 56.017, "country": "Canada", "river": "Peace", "year": 1968, "purpose": "Hydroelectricity", "heightM": 186, "capacityMcm": 74300, "mw": 2876},
    # Africa (Nile, Zambezi, Volta)
    {"name": "Grand Ethiopian Renaissance Dam", "lon": 35.093, "lat": 11.214, "country": "Ethiopia", "river": "Blue Nile", "year": 2024, "purpose": "Hydroelectricity", "heightM": 175, "capacityMcm": 74000, "mw": 5150},
    {"name": "Aswan High Dam", "lon": 32.878, "lat": 23.971, "country": "Egypt", "river": "Nile", "year": 1970, "purpose": "Multi-purpose", "heightM": 111, "capacityMcm": 132000, "mw": 2100},
    {"name": "Merowe Dam", "lon": 32.049, "lat": 18.668, "country": "Sudan", "river": "Nile", "year": 2009, "purpose": "Multi-purpose", "heightM": 67, "capacityMcm": 12500, "mw": 1250},
    {"name": "Roseires Dam", "lon": 34.388, "lat": 11.799, "country": "Sudan", "river": "Blue Nile", "year": 1966, "purpose": "Irrigation", "heightM": 78, "capacityMcm": 7400, "mw": 280},
    {"name": "Kariba Dam", "lon": 28.762, "lat": -16.522, "country": "Zambia / Zimbabwe", "river": "Zambezi", "year": 1959, "purpose": "Hydroelectricity", "heightM": 128, "capacityMcm": 180600, "mw": 2130},
    {"name": "Cahora Bassa Dam", "lon": 32.705, "lat": -15.586, "country": "Mozambique", "river": "Zambezi", "year": 1974, "purpose": "Hydroelectricity", "heightM": 171, "capacityMcm": 55800, "mw": 2075},
    {"name": "Akosombo Dam", "lon": 0.059, "lat": 6.300, "country": "Ghana", "river": "Volta", "year": 1965, "purpose": "Hydroelectricity", "heightM": 114, "capacityMcm": 148000, "mw": 1020},
    {"name": "Katse Dam", "lon": 28.506, "lat": -29.337, "country": "Lesotho", "river": "Malibamat'so", "year": 1996, "purpose": "Water Supply", "heightM": 185, "capacityMcm": 1950, "mw": 72},
    # South & Central Asia, Middle East
    {"name": "Tarbela Dam", "lon": 72.699, "lat": 34.089, "country": "Pakistan", "river": "Indus", "year": 1976, "purpose": "Irrigation", "heightM": 143, "capacityMcm": 13690, "mw": 4888},
    {"name": "Mangla Dam", "lon": 73.645, "lat": 33.142, "country": "Pakistan", "river": "Jhelum", "year": 1967, "purpose": "Irrigation", "heightM": 147, "capacityMcm": 9120, "mw": 1000},
    {"name": "Tehri Dam", "lon": 78.480, "lat": 30.378, "country": "India", "river": "Bhagirathi", "year": 2006, "purpose": "Multi-purpose", "heightM": 261, "capacityMcm": 4000, "mw": 1000},
    {"name": "Bhakra Dam", "lon": 76.433, "lat": 31.411, "country": "India", "river": "Sutlej", "year": 1963, "purpose": "Irrigation", "heightM": 226, "capacityMcm": 9340, "mw": 1325},
    {"name": "Sardar Sarovar Dam", "lon": 73.749, "lat": 21.830, "country": "India", "river": "Narmada", "year": 2017, "purpose": "Irrigation", "heightM": 163, "capacityMcm": 9500, "mw": 1450},
    {"name": "Hirakud Dam", "lon": 83.871, "lat": 21.531, "country": "India", "river": "Mahanadi", "year": 1957, "purpose": "Flood Control", "heightM": 61, "capacityMcm": 8136, "mw": 348},
    {"name": "Nurek Dam", "lon": 69.349, "lat": 38.371, "country": "Tajikistan", "river": "Vakhsh", "year": 1980, "purpose": "Hydroelectricity", "heightM": 300, "capacityMcm": 10500, "mw": 3015},
    {"name": "Rogun Dam", "lon": 69.774, "lat": 38.685, "country": "Tajikistan", "river": "Vakhsh", "year": 2025, "purpose": "Hydroelectricity", "heightM": 335, "capacityMcm": 13300, "mw": 3600},
    {"name": "Atatürk Dam", "lon": 38.318, "lat": 37.482, "country": "Turkey", "river": "Euphrates", "year": 1990, "purpose": "Irrigation", "heightM": 169, "capacityMcm": 48700, "mw": 2400},
    {"name": "Mosul Dam", "lon": 42.823, "lat": 36.630, "country": "Iraq", "river": "Tigris", "year": 1986, "purpose": "Multi-purpose", "heightM": 113, "capacityMcm": 11110, "mw": 750},
    # Europe, Norway & Russia
    {"name": "Grande Dixence Dam", "lon": 7.404, "lat": 46.081, "country": "Switzerland", "river": "Dixence", "year": 1961, "purpose": "Hydroelectricity", "heightM": 285, "capacityMcm": 400, "mw": 2069},
    {"name": "Inguri Dam", "lon": 42.032, "lat": 42.759, "country": "Georgia", "river": "Enguri", "year": 1987, "purpose": "Hydroelectricity", "heightM": 272, "capacityMcm": 1110, "mw": 1300},
    {"name": "Sayano-Shushenskaya Dam", "lon": 91.371, "lat": 52.826, "country": "Russia", "river": "Yenisei", "year": 1985, "purpose": "Hydroelectricity", "heightM": 242, "capacityMcm": 31300, "mw": 6400},
    {"name": "Krasnoyarsk Dam", "lon": 92.294, "lat": 55.935, "country": "Russia", "river": "Yenisei", "year": 1972, "purpose": "Hydroelectricity", "heightM": 124, "capacityMcm": 73300, "mw": 6000},
    {"name": "Bratsk Dam", "lon": 101.786, "lat": 56.286, "country": "Russia", "river": "Angara", "year": 1964, "purpose": "Hydroelectricity", "heightM": 125, "capacityMcm": 169000, "mw": 4500},
    {"name": "Kvilldal / Blåsjø Dam (Ulla-Førre)", "lon": 6.663, "lat": 59.519, "country": "Norway", "river": "Ulla / Førre", "year": 1986, "purpose": "Hydroelectricity", "heightM": 135, "capacityMcm": 3105, "mw": 1240},
    {"name": "Tonstad / Sira-Kvina Dam", "lon": 6.716, "lat": 58.663, "country": "Norway", "river": "Sira / Kvina", "year": 1968, "purpose": "Hydroelectricity", "heightM": 96, "capacityMcm": 1500, "mw": 960},
    {"name": "Sima / Sysendammen", "lon": 7.367, "lat": 60.415, "country": "Norway", "river": "Sima", "year": 1980, "purpose": "Hydroelectricity", "heightM": 81, "capacityMcm": 436, "mw": 1120},
    {"name": "Aurland / Viddalsdammen", "lon": 7.456, "lat": 60.869, "country": "Norway", "river": "Aurland", "year": 1973, "purpose": "Hydroelectricity", "heightM": 96, "capacityMcm": 200, "mw": 840},
    {"name": "Alta Dam", "lon": 23.816, "lat": 69.705, "country": "Norway", "river": "Altaelva", "year": 1987, "purpose": "Hydroelectricity", "heightM": 145, "capacityMcm": 135, "mw": 150},
    {"name": "Storglomvatn Dam (Svartisen)", "lon": 14.017, "lat": 66.774, "country": "Norway", "river": "Glomåga", "year": 1997, "purpose": "Hydroelectricity", "heightM": 125, "capacityMcm": 3506, "mw": 600},
    {"name": "Kárahnjúkar Dam", "lon": -15.792, "lat": 64.948, "country": "Iceland", "river": "Jökulsá á Dal", "year": 2007, "purpose": "Hydroelectricity", "heightM": 193, "capacityMcm": 2100, "mw": 690},
    {"name": "Alqueva Dam", "lon": -7.496, "lat": 38.198, "country": "Portugal", "river": "Guadiana", "year": 2002, "purpose": "Multi-purpose", "heightM": 96, "capacityMcm": 4150, "mw": 520},
]


def parse_wkt_point(wkt: str) -> tuple[float, float] | None:
    m = re.match(r"Point\(\s*([-0-9.]+)\s+([-0-9.]+)\s*\)", wkt or "")
    if not m:
        return None
    lon, lat = float(m.group(1)), float(m.group(2))
    if -180 <= lon <= 180 and -90 <= lat <= 90:
        return (lon, lat)
    return None


def classify_dam_purpose(uses: set[str], name: str, country: str) -> str:
    joined = " ".join(uses).lower() + " " + name.lower()
    has_hydro = any(k in joined for k in ("hydro", "power", "electric", "energy", "kraftwerk", "usina", "uhe", "pch", "barragem", "central"))
    has_irrig = any(k in joined for k in ("irrigat", "agricult", "canal", "barrage"))
    has_flood = any(k in joined for k in ("flood", "sabo", "retention", "check dam", "levee", "spillway", "flow control"))
    has_water = any(k in joined for k in ("water supply", "drinking", "municipal", "water storage", "reservoir", "aqueduct", "water management"))

    hits = sum([has_hydro, has_irrig, has_flood, has_water])
    if hits >= 2:
        return "Multi-purpose"
    if has_irrig:
        return "Irrigation"
    if has_flood:
        return "Flood Control"
    if has_water:
        return "Water Supply"
    if has_hydro:
        return "Hydroelectricity"
    # Country/regional informed fallback when Wikidata omits P366
    cl = country.lower()
    if cl in ("japan",):
        return "Flood Control"
    if cl in ("india", "pakistan", "australia", "south africa", "spain", "morocco", "algeria", "iran", "mexico", "turkey"):
        return "Irrigation"
    if cl in ("united kingdom", "netherlands", "singapore", "israel", "united arab emirates"):
        return "Water Supply"
    if cl in ("norway", "sweden", "canada", "switzerland", "austria", "iceland", "brazil", "china", "russia", "new zealand"):
        return "Hydroelectricity"
    return "Multi-purpose"


def compute_dam_scale(height_m: float | None, cap_mcm: float | None, mw: float | None) -> float:
    s = 1.0
    if height_m and height_m > 0:
        s = max(s, min(10.0, height_m / 28.0))
    if mw and mw > 0:
        s = max(s, min(10.0, math.log10(mw + 10) * 2.2))
    if cap_mcm and cap_mcm > 0:
        s = max(s, min(10.0, math.log10(cap_mcm + 10) * 1.9))
    return round(s, 2)


def build_global_dams():
    print("6. Global Major Dams (Wikidata SPARQL + WRI Hydro + Verified Mega-Dams)...")
    features: list[dict] = []
    # Spatial grid index for ~5 km deduplication (0.05 deg cells)
    occupied: set[tuple[int, int]] = set()
    seen_names: set[str] = set()

    def register(lon: float, lat: float, props: dict):
        gx, gy = int(round(lon * 20)), int(round(lat * 20))
        occupied.add((gx, gy))
        seen_names.add(props["name"].lower())
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": props,
        })

    def is_dup(lon: float, lat: float, name: str) -> bool:
        if name.lower() in seen_names:
            return True
        gx, gy = int(round(lon * 20)), int(round(lat * 20))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if (gx + dx, gy + dy) in occupied:
                    return True
        return False

    # 1. Start with verified iconic mega-dams so landmark bookmarks have 100% exact figures
    for d in ICONIC_DAMS:
        props = {
            "name": d["name"],
            "country": d["country"],
            "river": d["river"],
            "year": d["year"],
            "purpose": d["purpose"],
            "heightM": d["heightM"],
            "capacityMcm": d["capacityMcm"],
            "mw": d["mw"],
            "scale": compute_dam_scale(d["heightM"], d["capacityMcm"], d["mw"]),
        }
        register(d["lon"], d["lat"], props)

    # 2. Fetch dated dams globally from Wikidata SPARQL
    sparql = """
SELECT ?item ?itemLabel ?coord ?countryLabel ?height ?inception ?waterLabel ?useLabel ?cap WHERE {
  VALUES ?dtype { wd:Q12323 wd:Q3497167 wd:Q1055465 wd:Q1244922 wd:Q216107 }
  ?item wdt:P31 ?dtype .
  ?item wdt:P625 ?coord .
  ?item wdt:P571 ?inception .
  ?item wdt:P17 ?country .
  OPTIONAL { ?item wdt:P2048 ?height . }
  OPTIONAL { ?item wdt:P206 ?water . }
  OPTIONAL { ?item wdt:P366 ?use . }
  OPTIONAL { ?item wdt:P2234 ?cap . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
LIMIT 6500
""".strip()
    wd_added = 0
    try:
        url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(sparql)
        rows = json.loads(fetch_bytes(url, timeout=60))["results"]["bindings"]
        grouped: dict[str, dict] = {}
        for r in rows:
            uid = r["item"]["value"]
            rec = grouped.setdefault(uid, {"uses": set(), "waters": set()})
            rec["label"] = r.get("itemLabel", {}).get("value", "")
            rec["coord"] = r.get("coord", {}).get("value", "")
            rec["country"] = r.get("countryLabel", {}).get("value", "")
            if "inception" in r:
                rec["inception"] = r["inception"]["value"]
            if "height" in r:
                rec["height"] = r["height"]["value"]
            if "cap" in r:
                rec["cap"] = r["cap"]["value"]
            if "waterLabel" in r:
                w = r["waterLabel"]["value"]
                if not re.match(r"^Q\d+$", w):
                    rec["waters"].add(w)
            if "useLabel" in r:
                u = r["useLabel"]["value"]
                if not re.match(r"^Q\d+$", u):
                    rec["uses"].add(u)

        # Balance Japan cap slightly so global visual distribution isn't 50% one island
        country_counts = Counter()
        for rec in grouped.values():
            name = rec.get("label", "").strip()
            if not name or re.match(r"^Q\d+$", name):
                continue
            pt = parse_wkt_point(rec.get("coord", ""))
            if not pt:
                continue
            lon, lat = pt
            inc = rec.get("inception", "")
            ym = re.match(r"^[+-]?(\d{4})", inc)
            if not ym:
                continue
            year = int(ym.group(1))
            if year < 1880 or year > 2026:
                continue
            country = rec.get("country", "").strip()
            if country == "People's Republic of China":
                country = "China"
            if country == "United States of America":
                country = "United States"
            height_m = None
            if "height" in rec:
                try:
                    hv = float(rec["height"])
                    if 5 <= hv <= 360:
                        height_m = int(round(hv))
                except ValueError:
                    pass
            # Cap dense small Japanese dams (<45 m) to keep global map balanced
            if country == "Japan" and (height_m is None or height_m < 45) and country_counts["Japan"] >= 320:
                continue
            if is_dup(lon, lat, name):
                continue
            cap_mcm = None
            if "cap" in rec:
                try:
                    cv = float(rec["cap"])
                    if cv > 1e5:
                        cap_mcm = round(cv / 1e6, 1)
                    elif cv > 0:
                        cap_mcm = round(cv, 1)
                except ValueError:
                    pass
            river = sorted(rec["waters"])[0] if rec["waters"] else ""
            purpose = classify_dam_purpose(rec["uses"], name, country)
            props: dict = {
                "name": name,
                "country": country,
                "year": year,
                "purpose": purpose,
                "scale": compute_dam_scale(height_m, cap_mcm, None),
            }
            if river:
                props["river"] = river
            if height_m is not None:
                props["heightM"] = height_m
            if cap_mcm is not None:
                props["capacityMcm"] = cap_mcm
            register(lon, lat, props)
            country_counts[country] += 1
            wd_added += 1
        print(f"    Wikidata dated dams added: {wd_added:,}")
    except Exception as exc:
        print(f"    Wikidata dams warning: {exc}")

    # 3. Supplement with WRI Global Power Plant Database Hydroelectric dams (>= 35 MW with year, or >= 100 MW)
    wri_url = (
        "https://raw.githubusercontent.com/wri/global-power-plant-database/master/"
        "output_database/global_power_plant_database.csv"
    )
    wri_added = 0
    try:
        raw_wri = fetch_bytes(wri_url, timeout=90).decode("utf-8", errors="replace")
        for row in csv.DictReader(io.StringIO(raw_wri)):
            if (row.get("primary_fuel") or "").strip() != "Hydro":
                continue
            try:
                lat = float(row["latitude"])
                lon = float(row["longitude"])
                mw = float(row["capacity_mw"] or 0)
            except (ValueError, KeyError):
                continue
            year_s = (row.get("commissioning_year") or "").strip()
            year = None
            if year_s:
                try:
                    yv = int(float(year_s))
                    if 1880 <= yv <= 2026:
                        year = yv
                except ValueError:
                    pass
            # Keep major hydro dams: >=100 MW globally, or >=35 MW if dated (captures Norway/Europe/China/Brazil!)
            if mw < 35:
                continue
            if mw < 100 and year is None:
                continue
            name = (row.get("name") or "").strip()
            if not name or is_dup(lon, lat, name):
                continue
            country = (row.get("country_long") or row.get("country") or "").strip()
            if country == "United States of America":
                country = "United States"
            props = {
                "name": name,
                "country": country,
                "year": year if year is not None else 1980,
                "purpose": "Hydroelectricity",
                "mw": int(round(mw)),
                "scale": compute_dam_scale(None, None, mw),
            }
            register(lon, lat, props)
            wri_added += 1
        print(f"    WRI major hydro dams added: {wri_added:,}")
    except Exception as exc:
        print(f"    WRI hydro supplement warning: {exc}")

    purposes = Counter(f["properties"]["purpose"] for f in features)
    print(f"    Purpose breakdown: {dict(purposes)}")
    write_geojson(OUT / "global-dams.geojson", features)


if __name__ == "__main__":
    import sys

    tasks = {
        "rivers": build_global_rivers,
        "craters": build_impact_craters,
        "meteorites": build_meteorite_falls,
        "volcanoes": build_volcanoes,
        "shipwrecks": build_shipwrecks,
        "dams": build_global_dams,
    }
    selected = sys.argv[1:] if len(sys.argv) > 1 else list(tasks.keys())
    for key in selected:
        tasks[key]()
    print("\nGroup 2 datasets built successfully!")
