#!/usr/bin/env python3
"""
Pipeline for the `coffee-origins` view: "Coffee Origins: the Belt, the Fields and the Mills".

Five layers, coarse to fine, in five files under public/data/:

  1. coffee-origins-belt.json      CROPGRIDS coffee hectares summed to 0.1-degree cells
  2. coffee-origins-fields.json    hectares of mapped coffee fields per 0.01-degree cell
                                   (OpenStreetMap plots in Brazil, SDPT patches in Honduras)
  3. coffee-origins-plots.geojson  field outlines: OpenStreetMap plots outside Brazil, Hawaii's survey
  4. coffee-origins-places.geojson estates, mills, washing stations, processing sites, cooperatives
  5. coffee-origins-counts.json    farm counts per Brazilian município (2017) and Peruvian district (2012)

Run from the repository root. Everything needs only the standard library except three steps:
the belt reads a NetCDF raster, the fields and plots intersect polygons, and the places step reads the
Rwanda data from a Stata file. Those import rasterio, geopandas, shapely, pyproj or pandas inside the
function that needs them. The command used for the committed files:

  uv run --no-project --with rasterio==1.5.2 --with geopandas==1.2.1 \
      python pipelines/build_coffee_origins.py all

(that resolved shapely 2.2.0, pandas 3.1.2, numpy 2.5.5, pyproj 3.8.0 under Python 3.12). Single steps:

  python3 pipelines/build_coffee_origins.py pull       # every pull, each reusing its raw file
  python3 pipelines/build_coffee_origins.py vendor     # the two farm-count tables in pipelines/coffee-origins/
  python3 pipelines/build_coffee_origins.py counts     # coffee-origins-counts.json from the two tables
  uv run ... build_coffee_origins.py belt fields plots places

Raw files live in pipelines/raw/coffee-origins/ (on this machine a link to
/mnt/usb_4t_1/map/raw/coffee-origins/). Each pull below reuses its raw file when present and otherwise
makes the request written in its function. The GeoNames dump is never fetched: GeoNames' download host
says `Disallow: /` in robots.txt, so the dump has to be placed by hand (see `geonames_extract`).

Sources (licence read at each source; retrieval dates are when the raw file was made)
--------------------------------------------------------------------------------------
CROPGRIDS v1.08, coffee (Tang, F.H.M., Nguyen, T.H., Conchedda, G. et al. 2024, "CROPGRIDS: a global
  geo-referenced dataset of 173 crops", Scientific Data 11, 413), Figshare doi:10.6084/m9.figshare.22491997
  (https://figshare.com/articles/dataset/CROPGRIDS/22491997), file CROPGRIDSv1.08_NC_maps.zip (id 44950942,
  806,855,203 bytes, md5 2773d0b1f83518cf7a4e271a73e62a57), member CROPGRIDSv1.08_coffee.nc, variable
  `harvarea` (harvested hectares per 0.05-degree cell, about 2020). Licence: CC BY 4.0 (Figshare record
  licence field). Retrieved 2026-12-02.
OpenStreetMap, through the QLever SPARQL endpoint https://qlever.dev/api/osm-planet (osm2rdf). Licence: ODbL 1.0,
  "© OpenStreetMap contributors" (https://www.openstreetmap.org/copyright). Retrieved 2026-12-03. Coffee-tagged
  elements: trees=coffea_plants, trees=coffee_trees, crop=coffee, genus=Coffea, produce=coffee and
  industrial=coffee (product=coffee is left out: it tags roasters and shops). Named estates and mills come
  from a regular expression over every `name` in the planet. Each element's country is the ISO3166-1:alpha2
  of the OpenStreetMap country relation that intersects it (QLever's precomputed ogc:sfIntersects), and the
  Brazilian state the ISO3166-2 of the state relation: both come from OpenStreetMap, no boundary file is read.
Spatial Database of Planted Trees v1.0 (Harris, N.L., Goldman, E.D. & Gibbes, S. 2019, World Resources
  Institute), Honduras coffee class, copy hosted by WWF:
  https://services1.arcgis.com/RTK5Unh1Z71JKIiR/arcgis/rest/services/Forest_plantations/FeatureServer/14
  (ArcGIS item 7b4b472f42e240078b7d3e51f64eb608). Licence: CC BY 4.0, the licence field of the Global Forest
  Watch record of the dataset (https://data-api.globalforestwatch.org/dataset/gfw_planted_forests); WRI's v1.0
  page says "License: Creative Commons"; the WWF item carries only the citation. The Honduras polygons come from
  the Instituto de Conservación Forestal map of 2013 (field `source`). Retrieved 2026-12-02.
Hawaii Statewide Agricultural Land Use Baseline 2020 (Perroy, R. & Collier, E. 2021, University of Hawaii at
  Hilo, for the Hawaii Department of Agriculture), layer
  https://geodata.hawaii.gov/arcgis/rest/services/LandUseLandCover/MapServer/19, rows with crops_2020='Coffee'.
  Licence: State of Hawaii Terms of Use, "The contents of this web page are public domain". Retrieved 2026-12-02.
GeoNames, allCountries.zip from https://download.geonames.org/export/dump/ (copy made 2026-12-02 by map-scout;
  not fetched by this pipeline). Licence: CC BY 4.0 ("This work is licensed under a Creative Commons
  Attribution 4.0 License", readme.txt of the dump). Used for coffee-named estates (class S) and for the
  centroids of Brazil's municípios (ADM2, keyed by the 7-digit IBGE code) and Peru's districts (ADM3, keyed by
  the ubigeo).
Macchiavello, R. & Morjaria, A. 2020, replication data for "Competition and Relational Contracts in the Rwanda
  Coffee Chain", Harvard Dataverse doi:10.7910/DVN/IGJFVP, file replication.zip (id 4263165, md5
  db811b4625d3c8b35d078ef6f80f9aae), table Data/all_mills.dta: 213 washing stations of the 2012 census, no
  names. Licence: CC0 1.0 (Dataverse licence field). Retrieved 2026-12-02.
INEGI, Directorio Estadístico Nacional de Unidades Económicas (DENUE), sectors 31-33,
  https://www.inegi.org.mx/contenidos/masiva/denue/denue_00_31-33_csv.zip (61,903,954 bytes, Last-Modified
  2026-11-25), class 311921 "Beneficio del café". Licence: INEGI Términos de Libre Uso de la Información
  (https://www.inegi.org.mx/inegi/terminos.html). Retrieved 2026-12-02. Only the establishment name, class,
  municipality, state and DENUE ID are kept: no phone, email, website, address or legal name. Dropped: rows
  whose name names another kind of premises (DENUE_PREMISES_RX: pastry shop, parking, offices, cafeteria,
  retail outlet, head office) and rows more than 100 km from the nearest belt cell.
IBGE, Censo Agropecuário 2017, SIDRA table 6955, https://apisidra.ibge.gov.br/values/t/6955/... (calls in
  `pull_sidra`). Variables 9504 (establishments with 50 or more trees) and 10079 (area existing on the
  reference date, ha), products 111647 (café arábica) and 111648 (café canephora). Licence (the line shipped in
  coffee-origins-counts.json): "reuse with the source cited, per an IBGE statement of 2009; IBGE's own terms
  page could not be read when this file was built (HTTP 403)". The 2009 statement is IBGE Atendimento's: "os
  conteúdos inseridos no nosso Portal, são de domínio público ... condicionada à citação da fonte", quoted at
  https://lists.openstreetmap.org/pipermail/talk-br/2013-July/003687.html. Retrieved 2026-12-02.
INEI, IV Censo Nacional Agropecuario 2012, open microdata,
  https://www.inei.gob.pe/media/DATOS_ABIERTOS/CENAGRO/DATA_NEW/2012.zip (762,514,301 bytes), crop module
  REC02, crop code 1203 (café). Licence: Open Data Commons Attribution License (dataset page on
  https://www.datosabiertos.gob.pe). Retrieved 2026-12-02.
Wikidata, through https://qlever.dev/api/wikidata. Licence: CC0 1.0. Retrieved 2026-12-03. Items that are an
  instance of (a subclass of) coffee plantation (Q2051209), or a plantation, farm, fazenda or hacienda whose
  product (P1056) is coffee (Q8486), plus the estates map-scout reviewed by hand (pipelines/coffee-origins/
  wikidata_estates.csv), each with a coordinate (P625).
Fundación Circuito del Café and Esri Panamá, "Fincas de café",
  https://services5.arcgis.com/aqOddbAz6HewRw8I/arcgis/rest/services/Fincas_de_café_Actualizada/FeatureServer/0
  (ArcGIS item 5073d0fa1a554c4cb61190f11c656016), rows whose Categoria includes "Finca de Café". Licence (item
  licenseInfo): "La información aquí contenida es de carácter público ... Si esta información es utilizada para
  su reproducción, modificación, distribución o generación de productos derivados, es obligación del usuario
  reconocer la autoría de los datos y citar adecuadamente las fuentes correspondientes." Retrieved 2026-12-02.
  Only the farm name, district (Area) and the farm's page on circuitodelcafe.com are kept.

Output files and their fields
-----------------------------
Every row and feature carries a source key, so the OpenStreetMap-derived parts (ODbL, share-alike) can be
separated from the rest in each file. Source keys: osm, cropgrids, sdpt, hawaii, geonames, rwanda, denue,
wikidata, panama, ibge, inei.

coffee-origins-belt.json
  {"meta": {...}, "rows": [[lon, lat, ha, s], ...]}
  lon, lat: centre of a 0.1-degree cell; ha: CROPGRIDS harvested hectares summed over its four 0.05-degree
  cells, rounded; s: index into meta.sources (always 0, cropgrids). Cells under 25 ha are left out.
  Rows rather than GeoJSON: 33,000 rows are 0.7 MB as arrays and 3.3 MB as GeoJSON points, and the view needs
  both a heatmap (points) and square cells (polygons) from the same rows, so it builds both itself.
coffee-origins-fields.json
  {"meta": {...}, "rows": [[lon, lat, ha, s], ...]}
  lon, lat: centre of a 0.01-degree cell; ha: hectares of mapped coffee inside the cell, from an exact
  intersection of the dissolved polygons with the cell (areas in EPSG:6933); s: index into meta.sources
  (0 osm = OpenStreetMap plots in Brazil, ODbL; 1 sdpt = SDPT patches in Honduras, CC BY 4.0). Cells under
  1 ha are left out.
coffee-origins-plots.geojson
  Polygon/MultiPolygon features. Properties: s (osm | hawaii), id (OpenStreetMap element "way/123" or
  "relation/123"; Hawaii objectid), ha (area, EPSG:6933, 0.1 ha), cc (ISO country from OpenStreetMap; "US" for
  Hawaii), tag (the coffee tag of an OpenStreetMap plot), n (the OpenStreetMap name when it passes `clean_osm_name`, the gate the places use, and the plot lies within 30°N-30°S; otherwise none),
  isl (Hawaii island). Outlines are simplified at 0.00003 degrees (about 3 m) and rounded to 5 decimals; ha is
  the area before simplification. US OpenStreetMap plots that overlap Hawaii's survey are dropped.
coffee-origins-places.geojson
  Point features. Properties: s (source key), k (group: farm | mill | processing | coop), t (the type as the
  source supports it, e.g. "washing station (2012 census)", "coffee processing site"), n (name, when the
  source gives one and it survives the name rules), cc (ISO 3166-1 alpha-2), u (link to the source record),
  ref (the record's id in its source), m (municipality or district), a1 (state), y (first year of operation,
  Rwanda), own (cooperative | private, Rwanda), tag (the OpenStreetMap tags that selected it, or "name"),
  x (OpenStreetMap only: how many elements with the same name within 1 km this one point stands for).
  OpenStreetMap labels (t): washing station, wet mill, mill (beneficio), coffee mill or factory, cooperative or
  growers' association, farm or estate (a farm word in the name or a farm tag), named coffee plot (a coffee plot
  or field someone named, with no farm tag of its own; kind farm), coffee processing site (industrial=coffee),
  industrial site with a coffee name (kind processing). The rules are in `not_a_place`, `classify`, OWNER_RX,
  GENERIC_WORDS and `merge_osm`; every row they drop, merge or relabel is written to
  raw/places_second_pass.tsv, and every kept name-search row or named plot to raw/places_review.tsv.
coffee-origins-counts.json
  {"meta": {...}, "fields": [...], "rows": [[lon, lat, count, ha, code, name, parent, s, ara, can, gn], ...]}
  lon, lat: GeoNames centroid; count: Brazil, establishments with 50 or more coffee trees summed over the two
  species (a farm with both counts twice), Peru, census farm units with coffee; ha: Brazil, area existing
  with 50+ trees summed over the two species, null where IBGE withheld either value ("X"), Peru, planted
  coffee area; code: IBGE 7-digit code or ubigeo; name, parent: GeoNames name and the state (Brazil) or
  department code (Peru); s: 0 ibge, 1 inei; ara, can: Brazil's per-species establishment counts (null for
  Peru); gn: GeoNames id of the centroid.
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
RAW = ROOT / "pipelines" / "raw" / "coffee-origins"
VENDOR = ROOT / "pipelines" / "coffee-origins"

UA = "map-pipeline/1.0"
QLEVER_OSM = "https://qlever.dev/api/osm-planet"
QLEVER_WD = "https://qlever.dev/api/wikidata"
OSM = "https://www.openstreetmap.org/"

SOURCES: dict[str, dict[str, str]] = {
    "cropgrids": {
        "label": "CROPGRIDS v1.08 (Tang et al. 2024)",
        "licence": "CC BY 4.0",
        "url": "https://doi.org/10.6084/m9.figshare.22491997",
    },
    "osm": {
        "label": "© OpenStreetMap contributors",
        "licence": "ODbL 1.0",
        "url": "https://www.openstreetmap.org/copyright",
    },
    "sdpt": {
        "label": "Spatial Database of Planted Trees v1.0 (Harris, Goldman & Gibbes 2019, WRI), Honduras from ICF 2013",
        "licence": "CC BY 4.0",
        "url": "https://www.wri.org/research/spatial-database-planted-trees-sdpt-version-10",
    },
    "hawaii": {
        "label": "State of Hawaii, Statewide Agricultural Land Use Baseline 2020 (Perroy & Collier 2021)",
        "licence": "public domain (State of Hawaii Terms of Use)",
        "url": "https://geodata.hawaii.gov/arcgis/rest/services/LandUseLandCover/MapServer/19",
    },
    "geonames": {"label": "GeoNames", "licence": "CC BY 4.0", "url": "https://www.geonames.org/"},
    "rwanda": {
        "label": "Macchiavello & Morjaria, Rwanda coffee chain replication data (2012 census)",
        "licence": "CC0 1.0",
        "url": "https://doi.org/10.7910/DVN/IGJFVP",
    },
    "denue": {
        "label": "INEGI, DENUE (class 311921, Beneficio del café)",
        "licence": "INEGI Términos de Libre Uso",
        "url": "https://www.inegi.org.mx/app/mapa/denue/",
    },
    "wikidata": {"label": "Wikidata", "licence": "CC0 1.0", "url": "https://www.wikidata.org/"},
    "panama": {
        "label": "Fundación Circuito del Café and Esri Panamá, Fincas de café",
        "licence": "public, reuse with credit (item licence)",
        "url": "https://www.arcgis.com/home/item.html?id=5073d0fa1a554c4cb61190f11c656016",
    },
    "ibge": {
        "label": "IBGE, Censo Agropecuário 2017 (SIDRA table 6955)",
        "licence": "reuse with the source cited, per an IBGE statement of 2009; IBGE's own terms page could not be read when this file was built (HTTP 403)",
        "url": "https://sidra.ibge.gov.br/tabela/6955",
    },
    "inei": {
        "label": "INEI, IV Censo Nacional Agropecuario 2012",
        "licence": "Open Data Commons Attribution",
        "url": "https://www.inei.gob.pe/media/DATOS_ABIERTOS/CENAGRO/DATA_NEW/2012.zip",
    },
}


# ── helpers (fetch and write copied from build_group6.py, User-Agent per the job rules) ──────────────────


def fetch_json(url: str, timeout: int = 60) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download(url: str, path: Path, timeout: int = 600) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    tmp = path.with_suffix(path.suffix + ".part")
    with urllib.request.urlopen(req, timeout=timeout) as resp, open(tmp, "wb") as fh:
        while chunk := resp.read(1 << 20):
            fh.write(chunk)
    tmp.rename(path)
    print(f"  ↓ {path.relative_to(ROOT)} ({path.stat().st_size:,} bytes)")


def strip_strings(o: Any) -> Any:
    """Every string in an output file, links included, loses leading and trailing whitespace."""
    if isinstance(o, str):
        return o.strip()
    if isinstance(o, list):
        return [strip_strings(v) for v in o]
    if isinstance(o, dict):
        return {k: strip_strings(v) for k, v in o.items()}
    return o


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = strip_strings({"type": "FeatureCollection", "features": features})
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    payload = strip_strings(payload)
    path.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False), encoding="utf-8")
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {path.stat().st_size / 1024:.1f} KB)")


def raw(*parts: str) -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    p = RAW.joinpath(*parts)
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def sparql_tsv(endpoint: str, query: str, path: Path, timeout: int = 900) -> Path:
    """POST a SPARQL query to QLever and keep the TSV answer; reuse the file when present."""
    if path.exists() and path.stat().st_size > 0:
        return path
    data = urllib.parse.urlencode({"query": query}).encode("utf-8")
    req = urllib.request.Request(
        endpoint, data=data, headers={"User-Agent": UA, "Accept": "text/tab-separated-values"}
    )
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read()
    except urllib.error.HTTPError as err:
        raise SystemExit(f"QLever HTTP {err.code} for {path.name}: {err.read()[:300]!r}")
    if body.lstrip().startswith(b"{"):
        raise SystemExit(f"QLever error for {path.name}: {body[:400]!r}")
    path.write_bytes(body)
    print(f"  ↓ {path.relative_to(ROOT)} ({len(body):,} bytes, {time.time() - t0:.0f} s)")
    time.sleep(2)
    return path


def tsv_value(cell: str) -> str:
    """Strip QLever TSV term syntax: <iri>, "literal"@lang, "literal"^^<type>."""
    cell = cell.strip()
    if cell.startswith("<") and cell.endswith(">"):
        return cell[1:-1]
    if cell.startswith('"'):
        end = cell.rfind('"')
        s = cell[1:end] if end > 0 else cell[1:]
        return s.replace("\\t", "\t").replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")
    return cell


def read_tsv(path: Path) -> list[list[str]]:
    csv.field_size_limit(1 << 30)
    with open(path, encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh, delimiter="\t", quotechar=None))
    return [[tsv_value(c) for c in r] for r in rows[1:]]


def osm_ref(iri: str) -> str:
    return iri.replace(OSM, "")


def values_block(var: str, iris: list[str]) -> str:
    return "VALUES ?%s { %s }" % (var, " ".join(f"<{i}>" for i in iris))


# ── pulls ────────────────────────────────────────────────────────────────────────────────────────────────

OSM_TAGS = [
    ("trees", "coffea_plants"),
    ("trees", "coffee_trees"),
    ("crop", "coffee"),
    ("genus", "Coffea"),
    ("produce", "coffee"),
    ("industrial", "coffee"),
]
PLOT_TAGS = {"trees=coffea_plants", "trees=coffee_trees", "crop=coffee", "genus=Coffea", "produce=coffee"}

# Names that say "this is where coffee is grown or processed", in the languages of the coffee belt.
NAME_RX = (
    r"washing station|coffee wash|\bCWS\b|wet[ -]?mill|pulpery|station de lavage|d[ée]pulpage|despulpad"
    r"|coffee (factory|mill|estate|plantation|farm|co-?operative|growers|society|union|curing|hulling|processing|works)"
    r"|usine [àa] caf|beneficio|cafetal|cafezal|kahawa|kebun kopi|perkebunan kopi|pabrik kopi"
    r"|(finca|hacienda|fazenda|s[ií]tio|ch[aá]cara|granja|plantation) .*caf[eé]"
    r"|(nông trường|đồn điền|nhà máy|trang trại|vườn) cà phê|咖啡(庄园|种植|加工|基地|农场|厂|合作社)|ไร่กาแฟ"
    r"|kaffee(plantage|farm)|cooperativa .*caf[eé]|caficultor|cafeicultor"
)


def _union(var: str) -> str:
    return " UNION ".join(
        '{ ?%s osmkey:%s "%s" . BIND("%s=%s" AS ?tag) }' % (var, k, v, k, v) for k, v in OSM_TAGS
    )


def _union_plain(var: str) -> str:
    """The same union without the tag column: the containment joins run out of memory with it."""
    return " UNION ".join('{ ?%s osmkey:%s "%s" }' % (var, k, v) for k, v in OSM_TAGS)


PFX = (
    "PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>\n"
    "PREFIX geo: <http://www.opengis.net/ont/geosparql#>\n"
    "PREFIX ogc: <http://www.opengis.net/rdf#>\n"
)


def pull_osm() -> None:
    """QLever: every coffee-tagged element with its geometry, its country and (Brazil) state, the count
    check, and the elements found by name with all their tags."""
    sparql_tsv(
        QLEVER_OSM,
        PFX + "SELECT ?tag (COUNT(DISTINCT ?x) AS ?n) WHERE { %s } GROUP BY ?tag ORDER BY DESC(?n)" % _union("x"),
        raw("osm", "osm_coffee_count.tsv"),
    )
    sparql_tsv(
        QLEVER_OSM,
        PFX
        + "SELECT ?x ?tag ?name ?landuse ?wkt WHERE { %s ?x geo:hasGeometry/geo:asWKT ?wkt . "
        "OPTIONAL { ?x osmkey:name ?name } OPTIONAL { ?x osmkey:landuse ?landuse } }" % _union("x"),
        raw("osm", "osm_coffee_elements.tsv"),
    )
    # Country of each element from OpenStreetMap's own relations. One join of all 60,000 elements with every
    # country relation runs out of memory on QLever, so: membership of Brazil and of Espírito Santo by
    # one relation each, then the country of the remaining few thousand elements by their ids.
    for name, area in (("BR", '?a <https://www.openstreetmap.org/wiki/Key:ISO3166-1:alpha2> "BR"'),
                       ("BR-ES", '?a <https://www.openstreetmap.org/wiki/Key:ISO3166-2> "BR-ES"'),
                       ("BR-MG", '?a <https://www.openstreetmap.org/wiki/Key:ISO3166-2> "BR-MG"')):
        sparql_tsv(
            QLEVER_OSM,
            PFX + "SELECT DISTINCT ?x WHERE { %s %s ; ogc:sfIntersects ?x . }" % (_union_plain("x"), area),
            raw("osm", f"osm_coffee_in_{name}.tsv"),
        )
    in_br = {r[0] for r in read_tsv(raw("osm", "osm_coffee_in_BR.tsv"))}
    rest = sorted({r[0] for r in read_tsv(raw("osm", "osm_coffee_elements.tsv"))} - in_br)
    for n in range(0, len(rest), 1500):
        sparql_tsv(
            QLEVER_OSM,
            PFX
            + "SELECT DISTINCT ?x ?cc WHERE { %s ?area <https://www.openstreetmap.org/wiki/Key:ISO3166-1:alpha2> ?cc ; "
            "ogc:sfIntersects ?x . }" % values_block("x", rest[n : n + 1500]),
            raw("osm", f"osm_coffee_country_{n // 1500:02d}.tsv"),
        )
    named = sparql_tsv(
        QLEVER_OSM,
        PFX + 'SELECT DISTINCT ?x ?name WHERE { ?x osmkey:name ?name . FILTER(REGEX(?name, "%s", "i")) }'
        % NAME_RX.replace("\\", "\\\\"),
        raw("osm", "osm_named.tsv"),
    )
    ids = sorted({r[0] for r in read_tsv(named)})
    # tags, geometry and country of the named elements, by their ids
    chunks = [ids[i : i + 1500] for i in range(0, len(ids), 1500)]
    for n, chunk in enumerate(chunks):
        sparql_tsv(
            QLEVER_OSM,
            "SELECT ?x ?k ?v WHERE { %s ?x ?k ?v . FILTER(STRSTARTS(STR(?k), \"https://www.openstreetmap.org/wiki/Key:\")) }"
            % values_block("x", chunk),
            raw("osm", f"osm_named_tags_{n:02d}.tsv"),
        )
        sparql_tsv(
            QLEVER_OSM,
            PFX + "SELECT ?x ?wkt WHERE { %s ?x geo:hasGeometry/geo:asWKT ?wkt }" % values_block("x", chunk),
            raw("osm", f"osm_named_wkt_{n:02d}.tsv"),
        )
        sparql_tsv(
            QLEVER_OSM,
            PFX
            + "SELECT DISTINCT ?x ?cc WHERE { %s ?area <https://www.openstreetmap.org/wiki/Key:ISO3166-1:alpha2> ?cc ; "
            "ogc:sfIntersects ?x . }" % values_block("x", chunk),
            raw("osm", f"osm_named_country_{n:02d}.tsv"),
        )
    # all tags of the coffee-tagged elements that are not plots (industrial sites, nodes), for the places
    elems = load_osm_elements()
    nonplot = sorted(i for i, e in elems.items() if not e["plot"])
    for n in range(0, len(nonplot), 1500):
        sparql_tsv(
            QLEVER_OSM,
            "SELECT ?x ?k ?v WHERE { %s ?x ?k ?v . FILTER(STRSTARTS(STR(?k), \"https://www.openstreetmap.org/wiki/Key:\")) }"
            % values_block("x", nonplot[n : n + 1500]),
            raw("osm", f"osm_coffee_tags_{n // 1500:02d}.tsv"),
        )
    # all tags of the named plots: a named plot is a farm point only when it carries a farm tag of its own
    named_plots = sorted(i for i, e in elems.items() if e["plot"] and e["name"])
    for n in range(0, len(named_plots), 50):  # one query for all 247 answers HTTP 500; 50 at a time works
        sparql_tsv(
            QLEVER_OSM,
            "SELECT ?x ?k ?v WHERE { %s ?x ?k ?v . FILTER(STRSTARTS(STR(?k), \"https://www.openstreetmap.org/wiki/Key:\")) }"
            % values_block("x", named_plots[n : n + 50]),
            raw("osm", f"osm_coffee_tags_named_plots_{n // 50:02d}.tsv"),
        )


def pull_wikidata() -> None:
    sparql_tsv(
        QLEVER_WD,
        """PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item ?how (SAMPLE(?lbl) AS ?label) (SAMPLE(?coord) AS ?wkt) (SAMPLE(?iso) AS ?cc)
       (GROUP_CONCAT(DISTINCT ?tl; separator="|") AS ?types) WHERE {
  { ?item wdt:P31 ?t0 . ?t0 wdt:P279* wd:Q2051209 . BIND("instance of coffee plantation" AS ?how) }
  UNION { ?item wdt:P1056 wd:Q8486 . BIND("product: coffee" AS ?how) }
  ?item wdt:P625 ?coord .
  OPTIONAL { ?item rdfs:label ?lbl . FILTER(LANG(?lbl) = "en") }
  OPTIONAL { ?item wdt:P17/wdt:P297 ?iso }
  OPTIONAL { ?item wdt:P31 ?t2 . ?t2 rdfs:label ?tl . FILTER(LANG(?tl) = "en") }
} GROUP BY ?item ?how""",
        raw("wikidata", "wd_coffee_items.tsv"),
    )
    qids = [r["qid"] for r in read_vendor("wikidata_estates.csv")]
    sparql_tsv(
        QLEVER_WD,
        """PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item (SAMPLE(?lbl) AS ?label) (SAMPLE(?anyl) AS ?label2) (SAMPLE(?coord) AS ?wkt) (SAMPLE(?iso) AS ?cc) WHERE {
  %s
  ?item wdt:P625 ?coord .
  OPTIONAL { ?item rdfs:label ?lbl . FILTER(LANG(?lbl) = "en") }
  OPTIONAL { ?item rdfs:label ?anyl }
  OPTIONAL { ?item wdt:P17/wdt:P297 ?iso }
} GROUP BY ?item"""
        % "VALUES ?item { %s }" % " ".join(f"wd:{q}" for q in qids),
        raw("wikidata", "wd_reviewed_items.tsv"),
    )


def arcgis_layer(layer: str, where: str, path: Path) -> Path:
    """Page an ArcGIS REST layer into one GeoJSON file, by object-id ranges, one request a second."""
    if path.exists() and path.stat().st_size > 0:
        return path
    meta = fetch_json(f"{layer}?f=json")
    path.with_name(path.name + ".layer.json").write_text(json.dumps(meta))
    q = urllib.parse.urlencode({"where": where, "returnIdsOnly": "true", "f": "json"})
    ids_doc = fetch_json(f"{layer}/query?{q}")
    oid, ids = ids_doc["objectIdFieldName"], sorted(ids_doc.get("objectIds") or [])
    step = min(int(meta.get("maxRecordCount") or 1000), 1000)
    feats: list[dict[str, Any]] = []
    for i in range(0, len(ids), step):
        chunk = ids[i : i + step]
        q = urllib.parse.urlencode(
            {
                "where": f"{oid}>={chunk[0]} AND {oid}<={chunk[-1]} AND ({where})",
                "outFields": "*",
                "outSR": 4326,
                "returnGeometry": "true",
                "f": "geojson",
            }
        )
        feats += fetch_json(f"{layer}/query?{q}", timeout=180)["features"]
        time.sleep(1.05)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    print(f"  ↓ {path.relative_to(ROOT)} ({len(feats):,} features)")
    return path


SDPT_LAYER = "https://services1.arcgis.com/RTK5Unh1Z71JKIiR/arcgis/rest/services/Forest_plantations/FeatureServer/14"
HAWAII_LAYER = "https://geodata.hawaii.gov/arcgis/rest/services/LandUseLandCover/MapServer/19"
PANAMA_LAYER = (
    "https://services5.arcgis.com/aqOddbAz6HewRw8I/arcgis/rest/services/Fincas_de_caf%C3%A9_Actualizada/FeatureServer/0"
)


def pull_arcgis() -> None:
    arcgis_layer(SDPT_LAYER, "common_name like '%offee%'", raw("sdpt", "hnd_coffee.geojson"))
    arcgis_layer(HAWAII_LAYER, "crops_2020='Coffee'", raw("hawaii", "alub2020_coffee.geojson"))
    p = raw("panama", "page_0000000.json")
    if not p.exists():
        q = urllib.parse.urlencode({"where": "1=1", "outFields": "*", "outSR": 4326, "f": "json"})
        p.write_text(json.dumps(fetch_json(f"{PANAMA_LAYER}/query?{q}")))
        print(f"  ↓ {p.relative_to(ROOT)}")


SIDRA = (
    "https://apisidra.ibge.gov.br/values/t/6955/n6/all/v/9504,9506,10078,10079,10081/p/2017"
    "/c829/46302/c227/{product}/c218/46502/c12517/113601"
)
SIDRA_PRODUCTS = {"111647": "arabica", "111648": "canephora"}


def pull_sidra() -> None:
    for product in SIDRA_PRODUCTS:
        p = raw("sidra", f"censo2017_6955_n6_{product}.json")
        if not p.exists():
            download(SIDRA.format(product=product), p)
            time.sleep(2)


CROPGRIDS_ZIP = "https://ndownloader.figshare.com/files/44950942"
CROPGRIDS_MEMBER = "CROPGRIDSv1.08_NC_maps/CROPGRIDSv1.08_coffee.nc"
RWANDA_ZIP = "https://dataverse.harvard.edu/api/access/datafile/4263165"
DENUE_ZIP = "https://www.inegi.org.mx/contenidos/masiva/denue/denue_00_31-33_csv.zip"
INEI_ZIP = "https://www.inei.gob.pe/media/DATOS_ABIERTOS/CENAGRO/DATA_NEW/2012.zip"


def pull_files() -> None:
    nc = raw("cropgrids", "CROPGRIDSv1.08_coffee.nc")
    if not nc.exists():
        z = raw("cropgrids", "CROPGRIDSv1.08_NC_maps.zip")
        if not z.exists():
            download(CROPGRIDS_ZIP, z)  # a single 807 MB archive: Figshare offers no per-file access
        with zipfile.ZipFile(z) as zf:
            nc.write_bytes(zf.read(CROPGRIDS_MEMBER))
    for url, p in (
        (RWANDA_ZIP, raw("rwanda", "file_4263165")),
        (DENUE_ZIP, raw("denue", "denue_00_31-33_csv.zip")),
        (INEI_ZIP, raw("inei", "cenagro2012.zip")),
    ):
        if not p.exists():
            download(url, p)


def pull() -> None:
    pull_files()
    pull_arcgis()
    pull_sidra()
    pull_wikidata()
    pull_osm()


# ── OpenStreetMap: elements, plots, names ───────────────────────────────────────────────────────────────


def load_osm_elements() -> dict[str, dict[str, Any]]:
    elems: dict[str, dict[str, Any]] = {}
    for x, tag, name, landuse, wkt in read_tsv(raw("osm", "osm_coffee_elements.tsv")):
        e = elems.setdefault(x, {"tags": set(), "name": None, "landuse": None, "wkt": wkt})
        e["tags"].add(tag)
        if name:
            e["name"] = name
        if landuse:
            e["landuse"] = landuse
    for e in elems.values():
        poly = e["wkt"].startswith(("POLYGON", "MULTIPOLYGON"))
        e["plot"] = poly and bool(e["tags"] & PLOT_TAGS)
    cc = defaultdict(set)
    for p in sorted(RAW.joinpath("osm").glob("osm_coffee_country_*.tsv")):
        for x, c in read_tsv(p):
            cc[x].add(c)
    in_br = {r[0] for r in read_tsv(raw("osm", "osm_coffee_in_BR.tsv"))}
    in_es = {r[0] for r in read_tsv(raw("osm", "osm_coffee_in_BR-ES.tsv"))}
    in_mg = {r[0] for r in read_tsv(raw("osm", "osm_coffee_in_BR-MG.tsv"))}
    for x, e in elems.items():
        e["cc"] = ["BR"] if x in in_br else sorted(cc.get(x, ()))
        e["br_state"] = ["BR-ES"] if x in in_es else ["BR-MG"] if x in in_mg else []
    return elems


def load_tags(pattern: str) -> dict[str, dict[str, str]]:
    tags: dict[str, dict[str, str]] = defaultdict(dict)
    for p in sorted(RAW.joinpath("osm").glob(pattern)):
        for x, k, v in read_tsv(p):
            tags[x][k.replace("https://www.openstreetmap.org/wiki/Key:", "")] = v
    return tags


def one_country(ccs: list[str]) -> str:
    """An element on a border intersects two country relations; keep the first in a stable order, which
    only matters for a handful of elements."""
    return ccs[0] if ccs else ""


# Name rules. Each returns why a name is dropped, so the report can count what each rule did.
NUMERIC = re.compile(r"^[\W\d_]+$")
COMMON_NOUNS = {
    "cafe", "café", "coffee", "cafetal", "cafezal", "cafeal", "cafeeiro", "cafetales", "cafezais", "kahawa",
    "kopi", "coffea", "plantation", "plantacion", "plantación", "plantação", "plantacao", "lavoura",
    "lavoura de cafe", "lavoura de café", "plantio de cafe", "plantio de café", "cultivo de cafe", "cultivo de café",
    "plantacion de cafe", "plantación de café", "plantação de café", "coffee plantation", "coffee farm",
    "coffee field", "coffee garden", "coffee plot", "coffee trees", "finca", "fazenda", "sitio", "sítio",
    "hacienda", "chacra", "parcela", "lote", "roça", "roca", "roça de café", "cafe plantation", "plantas de cafe",
    "cafetal abandonado", "cafe robusta", "café robusta", "cafe arabica", "café arábica", "café conilon",
    "cafe conilon", "conilon", "arabica", "robusta", "kebun kopi", "kebun", "ladang", "cà phê", "vườn cà phê",
    "咖啡", "咖啡园", "farm", "estate", "field", "orchard", "huerta", "pomar", "cafe y platano", "café y plátano",
    "cafeeiros", "cafezais", "pivo", "pivô", "pivô central", "ကော်ဖီခင်း", "ကော်ဖီ", "ကော်ဖီခြံ", "mazao", "shamba",
}
OTHER_TRADE = re.compile(
    r"lecher[ií]a|dairy|queser[ií]a|panader[ií]a|bakery|restaurant|hotel|hostal|hostel|tienda|ferreter[ií]a"
    r"|farmacia|pharmacy|carnicer[ií]a|supermercado|escuela|school|colegio|iglesia|igreja|church|hospital"
    r"|cl[ií]nica|lavado de (autos|carros)|car ?wash|gasolinera|posto de gasolina|barber|salon|motel"
    r"|residencia|residencial|condom[ií]nio|edificio|edif[ií]cio|urbanizaci[oó]n|colonia|barrio|conjunto|torre"
    r"|\bparque\b|\bpark\b|liceo|academy|academia|universi|barracks|cuartel|trevo",
    re.I,
)


def name_rule(name: str | None) -> tuple[str | None, str | None]:
    """Return (clean name or None, rule that fired or None). 'trade' means the row itself goes."""
    if not name:
        return None, None
    n = " ".join(name.split())
    if NUMERIC.match(n):
        return None, "number"
    base = unicodedata.normalize("NFC", n).lower().strip(" .-")
    if base in COMMON_NOUNS:
        return None, "common noun"
    if OTHER_TRADE.search(n):
        return None, "trade"
    return n, None


BAD_KEYS = ("shop", "cuisine", "highway", "waterway", "railway", "place", "boundary", "admin_level",
            "public_transport", "aeroway", "route", "healthcare")
BAD_AMENITY = {"cafe", "restaurant", "bar", "fast_food", "pub", "ice_cream", "food_court", "biergarten",
               "school", "bank", "clinic", "hospital", "fuel", "police", "townhall", "community_centre",
               "place_of_worship", "college", "university", "bus_station", "parking", "pharmacy", "post_office",
               "library", "doctors", "dentist", "atm", "kindergarten", "car_wash", "shower", "water_point",
               "drinking_water", "toilets", "social_facility", "marketplace", "vending_machine"}
LODGING = {"hotel", "hostel", "motel", "apartment", "chalet", "guest_house", "camp_site", "resort", "attraction",
           "viewpoint", "information", "picnic_site"}
NATURAL_BAD = {"water", "stream", "spring", "peak", "valley", "hill", "ridge", "wetland", "bay", "cape", "beach"}
ROAST = re.compile(r"roast|r[oö]st|torref|torr[eé]fa|espresso|caffè|capsul|coffee shop|coffee house|cafeter[ií]a", re.I)
NEG_WASH = re.compile(r"hand ?-?wash|car ?-?wash|dog|\bpet\b|vehicle|truck|bike|motorcycle|laundr|wheel|boot"
                      r"|animal|sheep|cattle|livestock|bus ?wash|lavado de (carros|autos)", re.I)
BENEFICIO_SOCIAL = re.compile(r"beneficios|social|seguro|bienestar|previsi|benefic[eê]ncia|beneficente", re.I)
COFFEE_WORD = re.compile(r"caf[eé]|cafi|cafet|coffee|kahawa|kopi|cà phê|咖啡|กาแฟ|kaffee", re.I)
# A name found by search must say plainly that coffee is grown or processed there; the generic words
# (cafetal, cafezal, kahawa, beneficio) are also street, town and neighbourhood names, so they count only
# on an element that carries a farm or works tag.
EXPLICIT_NAME = re.compile(
    r"washing station|coffee wash|\bCWS\b|wet[ -]?mill|pulpery|station de lavage|d[ée]pulpage|despulpad"
    r"|coffee (factory|mill|estate|plantation|farm|co-?operative|growers|society|union|curing|hulling|processing|works)"
    r"|usine [àa] caf|beneficio (de )?caf|beneficiadora de caf|kebun kopi|perkebunan kopi|pabrik kopi"
    r"|(finca|hacienda|fazenda|s[ií]tio|ch[aá]cara|granja|plantation) .*caf[eé]"
    r"|(nông trường|đồn điền|nhà máy|trang trại|vườn) cà phê|咖啡(庄园|种植|加工|基地|农场|厂|合作社)|ไร่กาแฟ"
    r"|kaffee(plantage|farm)|cooperativa .*caf|caficultor|cafeicultor",
    re.I,
)


def production_tag(tags: dict[str, str]) -> bool:
    return (
        tags.get("landuse") in ("farmland", "farmyard", "orchard", "plantation", "industrial")
        or "industrial" in tags
        or tags.get("man_made") == "works"
        or tags.get("building") in ("industrial", "warehouse", "farm_auxiliary", "barn", "farm", "shed", "factory")
        or "craft" in tags
        or tags.get("office") in ("cooperative", "company", "association")
        or tags.get("place") in ("farm",)
        or any(k in tags for k in ("crop", "produce", "trees", "genus"))
    )

MILL_RX = re.compile(
    r"washing station|coffee wash|\bCWS\b|\bwet[ -]?mill|pulpery|station de lavage|d[ée]pulpage|despulpad|beneficio"
    r"|coffee (factory|mill|curing|hulling|processing|works)|curing works|usine [àa] caf|pabrik kopi|nhà máy cà phê"
    r"|咖啡(加工|厂)|trilla|secadora|beneficiamento",
    re.I,
)
WASH_RX = re.compile(r"washing station|coffee wash|\bCWS\b|station de lavage", re.I)
# Second pass. A cooperative needs a word that says so: "caficultor" (coffee grower) alone is a monument's or a
# statue's name as often as a cooperative's.
COOP_RX = re.compile(
    r"cooperativ|co-operativ|\bcoop\b|\bcoop\.|associat|asociaci|associa[cç][aã]o|\bunion\b|\buni[oó]n\b"
    r"|\bsociety\b|koperasi|合作社",
    re.I,
)
FARM_RX = re.compile(
    r"\bfinca\b|fazenda|hacienda|\bestates?\b|plantation|plantaci[oó]n|planta[cç][aã]o|\bfarms?\b|kebun kopi"
    r"|perkebunan|\bgranja\b|s[ií]tio\b|ch[aá]cara|\bhabitation\b|ไร่|农场|庄园|种植|shamba|kaffeeplantage"
    r"|kaffeefarm|nông trường|đồn điền|trang trại",
    re.I,
)
# Names and tags that say the element is something other than a farm, mill or cooperative.
NOT_A_PLACE_RX = re.compile(
    r"monument|memorial|estatua|statue|escultura|sculpture|\bmural\b|mirador|viewpoint|view from|exhibition"
    r"|exhibici[oó]n|museum|\bmuseo\b|\bhut\b|caba[ñn]a|choza|กระท่อม|\boffices?\b|\boficinas?\b|\btaxis?\b"
    r"|\bsacco\b|multiservicio|\bcond\.|condom[ií]ni|\bresort\b|\binn\b|\blodge\b|campsite|camping",
    re.I,
)
OTHER_PRODUCT_RX = re.compile(
    r"\bma(ize|[ií]z)\b|cassava|sorghum|poultry|av[ií]cola|tabaco|tobacco|frijol|nitrato|\bcobre\b|copper"
    r"|\bmineral|a[cç]a[ií]|\basa[ií]\b|material de arrastre",
    re.I,
)
LODGING_TAGS = {"hotel", "guest_house", "camp_site", "caravan_site", "hostel", "motel", "chalet", "apartment",
                "alpine_hut", "resort"}
NOT_A_PLACE_TOURISM = {"artwork", "viewpoint", "wilderness_hut", "museum", "information", "picnic_site", "gallery"}
NOT_A_PLACE_AMENITY = BAD_AMENITY | {"sacco", "childcare", "hunting_stand", "shelter", "public_building",
                                     "money_transfer", "bureau_de_change"}
NOT_A_PLACE_INDUSTRIAL = {"mineral_processing", "oil_mill", "slaughterhouse", "mine", "quarry"}
# "Beneficio" alone (no coffee word, no coffee tag) means a coffee mill in Mexico, Central America and
# Colombia; in Chile, Peru, Ecuador and Bolivia it is just as often mineral processing.
BENEFICIO_COUNTRIES = {"MX", "GT", "SV", "HN", "NI", "CR", "PA", "CO"}
# An owner clause on a farm: "Finca cafetera de <first name> <surname>", "Fli. <surname>", "Don <name>".
OWNER_RX = re.compile(
    r"(?i:\b(?:finca|fazenda|hacienda|granja|s[ií]tio|ch[aá]cara|cafetal|caf[eé]|farm|estate)\b).*?"
    r"\b(?i:de|do|da)\s+(?!(?i:la|el|los|las|caf[eé]|santa|san|s[aã]o|nuestra|nossa|norte|sur|sul|leste|oeste|este|vale|valle|monte|alto|alta|r[ií]o|serra|sierra|cerro|campo|lago|planalto)\b)"
    r"[A-ZÁÉÍÓÚÑÂÊÔÃÕÇ][\w'áéíóúñâêôãõç]+\.?\s+[A-ZÁÉÍÓÚÑÂÊÔÃÕÇ]"
    r"|\b(?i:fli|flia|familia|fam[ií]lia)\.?\s+[A-ZÁÉÍÓÚÑ]"
    r"|\b(?:Don|Doña|Dona|Pastor|Sr|Sra|Mr|Mrs)\.?\s+[A-ZÁÉÍÓÚÑ]"
)
# Words that say only "coffee", "farm", "mill", "cooperative" or "plot". A name made of nothing else (and
# numbers) is a description, not a name: it is dropped as a name.
GENERIC_WORDS = set("""
cafe cafes coffee coffees kopi kahawa cafetal cafetales cafezal cafezais cafeeiro cafeeiros cafeeira cafetera
cafetero cafeteros cafetalera cafetalero cafetaleras cafetaleros cafeiere caficultor caficultores cafeicultor
cafeicultores arabica robusta conilon coffea cafeto caf finca fincas fazenda hacienda farm farms estate estates
plantation plantations plantacion plantacao sitio chacra granja kebun perkebunan beneficio microbeneficio micro
planta plantas centro central centre center area despulpadora factory factoria mill processing process plant
works curing cooperativa cooperative coop productores produtores de del la el los las the of and y e do da dos
das en a au et rural general sede ground ancienne old canteiros parcela parcelas lote lotes potrero medio bosque
dan cengkeh kakao cacao construccion field fields orchard garden plot plots campo roca lavoura colombia brasil
brazil peru ecuador honduras guatemala mexico kenya ethiopia uganda tanzania rwanda india indonesia vietnam
""".split())
COFFEE_TAG_KEYS = ("crop", "produce", "trees", "genus", "industrial", "product")


def plain(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s.lower()) if not unicodedata.combining(c))


def generic_name(name: str) -> bool:
    """True when the name holds only GENERIC_WORDS and planting years ("Cafe 2009"); other numbers count
    as a name ("Beneficio El 77")."""
    return not [t for t in re.findall(r"[^\W_]+", plain(name))
                if t not in GENERIC_WORDS and not re.fullmatch(r"(19|20)\d\d", t)]


def name_key(name: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", plain(name)))


def has_coffee_tag(tags: dict[str, str]) -> bool:
    return any(COFFEE_WORD.search(tags.get(k, "")) or "coffea" in tags.get(k, "").lower() for k in COFFEE_TAG_KEYS)


def farm_tag(tags: dict[str, str]) -> bool:
    return (tags.get("place") == "farm" or tags.get("landuse") == "farmyard" or tags.get("tourism") == "farm"
            or tags.get("building") in ("farm", "farmhouse") or tags.get("historic") == "farm")


def field_tag(tags: dict[str, str]) -> bool:
    return (tags.get("landuse") in ("farmland", "orchard", "plantation", "vineyard", "forest", "meadow")
            or tags.get("natural") == "wood" or any(k in tags for k in ("crop", "produce", "trees", "genus")))


def industrial_tag(tags: dict[str, str]) -> bool:
    return (tags.get("landuse") == "industrial" or "industrial" in tags or tags.get("man_made") == "works"
            or tags.get("building") in ("industrial", "warehouse", "factory"))


def not_a_place(name: str, tags: dict[str, str]) -> str | None:
    """Why the element is not a farm, mill or cooperative, or None. Second pass, from the review of a1de416."""
    h = tags.get("historic")
    if h and h != "farm":
        return f"memorial, monument or ruin (historic={h})"
    t = tags.get("tourism")
    if t in NOT_A_PLACE_TOURISM:
        return f"tourism={t}"
    if t in LODGING_TAGS and not MILL_RX.search(name):
        return f"lodging on or near a farm (tourism={t})"
    a = tags.get("amenity")
    if a in NOT_A_PLACE_AMENITY:
        return f"amenity={a}"
    if tags.get("leisure") in ("park", "sports_centre", "playground", "pitch", "stadium"):
        return f"leisure={tags['leisure']}"
    if "shop" in tags or tags.get("landuse") == "retail":
        return "shop (shop=* or landuse=retail)"
    if tags.get("craft") and tags["craft"] != "coffee":
        return f"craft of another trade (craft={tags['craft']})"
    if tags.get("building") in ("hut", "cabin"):
        return f"hut (building={tags['building']})"
    if tags.get("landuse") == "residential" or tags.get("residential") == "condominium":
        return "housing (landuse=residential)"
    if tags.get("industrial") in NOT_A_PLACE_INDUSTRIAL:
        return f"another industry (industrial={tags['industrial']})"
    if OTHER_PRODUCT_RX.search(" ".join((name, tags.get("description", ""), tags.get("product", "")))):
        return "another product (maize, tobacco, beans, minerals, açaí, poultry)"
    if NOT_A_PLACE_RX.search(name):
        return "the name says it is a monument, viewpoint, hut, office, lodging, taxi rank or housing"
    return None


def classify(name: str, tags: dict[str, str], coffee_tagged: bool) -> tuple[str, str] | None:
    """Kind and label from the words of the name or the tags, or None when neither says what the place is."""
    coffee = coffee_tagged or has_coffee_tag(tags) or bool(COFFEE_WORD.search(name))
    if MILL_RX.search(name):
        if WASH_RX.search(name):
            return "mill", "washing station"
        if re.search(r"\bwet[ -]?mill|pulp|d[ée]pulp|despulp", name, re.I):
            return "mill", "wet mill"
        if re.search(r"beneficio", name, re.I):
            return "mill", "mill (beneficio)"
        return "mill", "coffee mill or factory"
    if COOP_RX.search(name) and coffee:
        return "coop", "cooperative or growers' association"
    if FARM_RX.search(name) or farm_tag(tags):
        return "farm", "farm or estate"
    if field_tag(tags):
        return "farm", "named coffee plot"
    if industrial_tag(tags):
        return "processing", "industrial site with a coffee name"
    return None


def clean_osm_name(raw_name: str | None, tags: dict[str, str]) -> tuple[str | None, str | None]:
    """The one gate for an OpenStreetMap name, used for the points (places) and the outlines (plots).

    Returns (name to ship or None, rule or None). Rules: "trade" (the name is another trade's), "not a place:
    <why>" (`not_a_place` on the name and tags), "single tree", "owner clause" (OWNER_RX), "generic words",
    and the first-pass "number" and "common noun". A points file drops the whole row for the first three; an
    outline keeps its shape and ships no name for any of them."""
    if not raw_name:
        return None, None
    if tags.get("natural") in ("tree", "shrub"):
        return None, "single tree"
    name, rule = name_rule(raw_name)
    if rule == "trade":
        return None, "trade"
    why = not_a_place(raw_name, tags)
    if why:
        return None, f"not a place: {why}"
    if rule:
        return None, rule
    if OWNER_RX.search(name):
        return None, "owner clause"
    if generic_name(name):
        return None, "generic words"
    return name, None


def osm_places(log: Counter, drops: list[tuple[str, ...]]) -> list[dict[str, Any]]:
    """Points for OpenStreetMap estates, mills, washing stations, processing sites and cooperatives.

    Each candidate keeps its tags and geometry until the end, where rows with the same name within 1 km become
    one point. Every rule that drops, merges or relabels a row adds it to `drops`, for raw/places_second_pass.tsv."""
    elems = load_osm_elements()
    ctags = load_tags("osm_coffee_tags_*.tsv")  # includes osm_coffee_tags_named_plots_*.tsv
    cands: list[dict[str, Any]] = []
    seen: set[str] = set()

    def drop(rule: str, x: str, name: str | None, cc: str) -> None:
        log[f"osm dropped: {rule}"] += 1
        drops.append((rule, osm_ref(x), name or "", cc))

    def keep(x: str, name: str | None, orig: str | None, kind: str, label: str, tags: dict[str, str], wkt: str,
             ccs: list[str], how: str, plot: bool) -> None:
        pt = wkt_point(wkt)
        cc = one_country(ccs)
        if pt is None:
            log["osm: no geometry"] += 1
            return
        if abs(pt[1]) > 30:
            drop("outside 30°N-30°S (roasters in Europe, mis-tags)", x, orig, cc)
            return
        cands.append({"x": x, "n": name, "orig": orig, "k": kind, "t": label, "tags": tags, "wkt": wkt, "pt": pt,
                      "cc": cc, "how": how, "plot": plot})

    # 1. coffee-tagged elements: industrial sites, named plots, named points
    for x, e in elems.items():
        tags = ctags.get(x, {})
        sel = ";".join(sorted(e["tags"]))
        cc = one_country(e["cc"])
        seen.add(x)
        if not e["name"]:
            if "industrial=coffee" in e["tags"]:
                keep(x, None, None, "processing", "coffee processing site", tags, e["wkt"], e["cc"], sel, False)
            elif e["plot"]:
                log["osm: unnamed plot (area only, no point)"] += 1
            else:
                log["osm: unnamed coffee-tagged point or line dropped"] += 1
            continue
        pt = wkt_point(e["wkt"])
        if pt is None or abs(pt[1]) > 30:
            log["osm: outside 30°N-30°S or no geometry (roasters in Europe, mis-tags)"] += 1
            continue
        name, rule = clean_osm_name(e["name"], tags)
        if rule == "single tree":
            drop("a single coffee tree or shrub (natural=tree), not a farm", x, e["name"], cc)
            continue
        if rule == "trade":
            drop("name of another trade", x, e["name"], cc)
            continue
        if rule and rule.startswith("not a place: "):
            drop(rule.removeprefix("not a place: "), x, e["name"], cc)
            continue
        if rule == "owner clause":
            log["osm name withheld: owner clause"] += 1
            drops.append(("owner clause in the name: name withheld" + (", plot kept as an area only" if e["plot"] else ""), osm_ref(x), "(withheld)", cc))
        elif rule == "generic words":
            log["osm name dropped: generic words only"] += 1
            drops.append(("generic words only: name dropped" + (", plot kept as an area only" if e["plot"] else ""), osm_ref(x), e["name"], cc))
        elif rule:
            log[f"osm name rule '{rule}' (coffee-tagged)"] += 1  # first-pass rule: counted, not listed
        if "industrial=coffee" in e["tags"]:
            c = classify(name or "", tags, True) if name else None
            kind, label = c if c and c[0] == "mill" else ("processing", "coffee processing site")
            keep(x, name, e["name"], kind, label, tags, e["wkt"], e["cc"], sel, False)
            continue
        if not name:
            if e["plot"]:
                log["osm: unnamed plot (area only, no point)"] += 1
            else:
                log["osm: unnamed coffee-tagged point or line dropped"] += 1
            continue
        if e["plot"]:
            # a plot someone named: a farm point only with a farm tag of its own; the kind stays farm for the select
            # (a plot whose name says mill or cooperative takes that kind from its name)
            c = classify(name, tags, True)
            if c and c[0] in ("mill", "coop"):
                kind, label = c
            else:
                kind, label = "farm", "farm or estate" if farm_tag(tags) else "named coffee plot"
            keep(x, name, e["name"], kind, label, tags, e["wkt"], e["cc"], sel, True)
        else:
            c = classify(name, tags, True)
            kind, label = c if c else ("farm", "named place with a coffee tag")
            keep(x, name, e["name"], kind, label, tags, e["wkt"], e["cc"], sel, False)

    # 2. elements found by name
    ntags = load_tags("osm_named_tags_*.tsv")
    nwkt: dict[str, str] = {}
    for p in sorted(RAW.joinpath("osm").glob("osm_named_wkt_*.tsv")):
        for x, w in read_tsv(p):
            nwkt.setdefault(x, w)
    ncc = defaultdict(set)
    for p in sorted(RAW.joinpath("osm").glob("osm_named_country_*.tsv")):
        for x, c in read_tsv(p):
            ncc[x].add(c)
    for x, tags in ntags.items():
        if x in seen:
            continue  # already handled as a coffee-tagged element
        nm = tags.get("name", "")
        ccs = sorted(ncc.get(x, ()))
        cc = one_country(ccs)
        why = None
        if tags.get("product") == "coffee" and not any(tags.get(k) == "coffee" for k in ("crop", "produce", "industrial")):
            why = "product=coffee"
        elif any(k in tags for k in BAD_KEYS) or tags.get("natural") in NATURAL_BAD:
            why = "road, water, place or shop"
        elif tags.get("amenity") in BAD_AMENITY:
            why = "amenity " + tags["amenity"]
        elif ROAST.search(nm) or ROAST.search(tags.get("operator", "")) or re.search(r"white coffee", nm, re.I):
            why = "roaster or café"
        elif NEG_WASH.search(nm):
            why = "washing of something else"
        elif BENEFICIO_SOCIAL.search(nm):
            why = "beneficio in the social-benefit sense"
        elif not EXPLICIT_NAME.search(nm) and not production_tag(tags):
            why = "generic word (cafetal, kahawa, beneficio) without a farm or works tag"
        if why:
            log[f"osm name search dropped: {why}"] += 1  # first-pass rules: counted, not listed row by row
            continue
        pt = wkt_point(nwkt.get(x, ""))
        if pt is None or abs(pt[1]) > 30:
            log["osm: outside 30°N-30°S or no geometry (roasters in Europe, mis-tags)"] += 1
            continue
        name, rule = name_rule(nm)
        if rule == "trade":
            drop("name of another trade", x, nm, cc)
            continue
        if rule:
            log[f"osm name rule '{rule}' (name search)"] += 1
            continue
        why = not_a_place(nm, tags)
        if why:
            drop(why, x, nm, cc)
            continue
        if re.search(r"\bCWS\b", nm) and not COFFEE_WORD.search(nm):
            drop("CWS without a coffee word (Church World Service and others)", x, nm, cc)
            continue
        if (re.search(r"beneficio", nm, re.I) and not COFFEE_WORD.search(nm) and not has_coffee_tag(tags)
                and cc not in BENEFICIO_COUNTRIES):
            drop("beneficio with no coffee word or tag outside Mexico, Central America and Colombia", x, nm, cc)
            continue
        c = classify(nm, tags, False)
        if c is None:
            drop("the name says coffee but neither name nor tags say what kind of place", x, nm, cc)
            continue
        kind, label = c
        if kind == "farm" and OWNER_RX.search(nm):
            drop("owner clause in a farm name (a person's name)", x, "(withheld)", cc)
            continue
        name, rule = clean_osm_name(nm, tags)
        if rule == "owner clause":  # a business name that is not a farm's: the row stays, the name does not
            log["osm name withheld: owner clause (name search, not a farm)"] += 1
            drops.append(("owner clause in the name: name withheld, point kept", osm_ref(x), "(withheld)", cc))
        elif rule and rule != "generic words":
            raise AssertionError(f"{x}: {rule} should have been caught above")
        if generic_name(nm):
            area = nwkt.get(x, "").startswith(("POLYGON", "MULTIPOLYGON")) and field_tag(tags)
            if area:
                drop("generic words only, on a field: no point", x, nm, cc)
                continue
            log["osm name dropped: generic words only (name search)"] += 1
            drops.append(("generic words only: name dropped, point kept", osm_ref(x), nm, cc))
            name = None
        if x not in nwkt:
            log["osm: no geometry"] += 1
            continue
        keep(x, name, nm, kind, label, tags, nwkt[x], ccs, "name", False)

    # 3. merges: the same name within 1 km is one place; named plots that adjoin are one place
    return merge_osm(cands, log, drops)


def _km(a: list[float], b: list[float]) -> float:
    dy = (a[1] - b[1]) * 111.2
    dx = (a[0] - b[0]) * 111.2 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, dy)


def merge_osm(cands: list[dict[str, Any]], log: Counter, drops: list[tuple[str, ...]]) -> list[dict[str, Any]]:
    parent = list(range(len(cands)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int, why: str) -> None:
        a, b = find(i), find(j)
        if a != b:
            parent[max(a, b)] = min(a, b)
            reasons[min(a, b)].add(why)

    reasons: dict[int, set[str]] = defaultdict(set)
    by_name: dict[str, list[int]] = defaultdict(list)
    for i, c in enumerate(cands):
        if c["orig"]:
            by_name[name_key(c["orig"])].append(i)
    for idx in by_name.values():
        for a in range(len(idx)):
            for b in range(a + 1, len(idx)):
                if _km(cands[idx[a]]["pt"], cands[idx[b]]["pt"]) <= 1.0:
                    union(idx[a], idx[b], "same name within 1 km")
    groups: dict[int, list[int]] = defaultdict(list)
    for i in range(len(cands)):
        groups[find(i)].append(i)
    feats = []
    for root, members in groups.items():
        members.sort(key=lambda i: (cands[i]["k"] != "mill", cands[i]["x"]))
        c = cands[members[0]]
        p = {"s": "osm", "k": c["k"], "t": c["t"], "cc": c["cc"], "u": OSM + osm_ref(c["x"]), "ref": osm_ref(c["x"]),
             "tag": c["how"]}
        names = []
        for i in members:
            if cands[i]["n"] and cands[i]["n"] not in names:
                names.append(cands[i]["n"])
        if names:
            p["n"] = " · ".join(names[:6]) + (f" and {len(names) - 6} more" if len(names) > 6 else "")
        if len(members) > 1:
            p["x"] = len(members)
            log["osm merged: elements folded into another point"] += len(members) - 1
            drops.append((" and ".join(sorted(reasons[root])) + f": {len(members)} elements, one point",
                          ", ".join(osm_ref(cands[i]["x"]) for i in members), p.get("n", ""), c["cc"]))
        p["review"] = c["how"] == "name" or any(cands[i]["plot"] for i in members) or c["t"].startswith("named")
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": c["pt"]}, "properties": p})
    return feats


def wkt_point(wkt: str) -> list[float] | None:
    """A point for an element: the node itself, else the centre of the bounding box of the first ring
    when that centre falls inside it, else the ring's first vertex. Stdlib only, good enough for a marker."""
    nums = re.findall(r"-?\d+(?:\.\d+)?(?:[eE]-?\d+)?\s+-?\d+(?:\.\d+)?(?:[eE]-?\d+)?", wkt)
    if not nums:
        return None
    pts = [tuple(map(float, n.split())) for n in nums]
    if wkt.startswith("POINT"):
        return [round(pts[0][0], 5), round(pts[0][1], 5)]
    ring_txt = re.search(r"\(\(?\(?([^()]+)\)", wkt)
    ring = [tuple(map(float, n.split())) for n in re.findall(r"-?[\d.eE-]+\s+-?[\d.eE-]+", ring_txt.group(1))] if ring_txt else pts
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    if wkt.startswith(("POLYGON", "MULTIPOLYGON")) and not inside(cx, cy, ring):
        cx, cy = ring[0]
    return [round(cx, 5), round(cy, 5)]


def inside(x: float, y: float, ring: list[tuple[float, float]]) -> bool:
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-300) + xi:
            c = not c
        j = i
    return c


# ── GeoNames ────────────────────────────────────────────────────────────────────────────────────────────

GN_ZIP = "geonames/allCountries.zip"
GN_COFFEE = re.compile(
    r"coffee|cafetal|cafetaler|kahawa|kebun kopi|cafezal|cafeeir|caf[eé]\b.*\b(estate|plantation)|beneficio (de )?caf", re.I
)
GN_KIND = {"EST": "farm", "ESTX": "farm", "PLTN": "farm", "FRM": "farm", "FRMS": "farm", "FRMT": "farm",
           "RNCH": "farm", "HSEC": "farm", "AGRF": "farm", "MFG": "mill", "ML": "mill"}


def geonames_extract() -> dict[str, Any]:
    """One pass over allCountries.txt inside the zip: coffee-named spot features, Brazil's ADM2 and Peru's
    ADM3. Kept as a small JSON beside the dump so later steps need not read the 1.8 GB again."""
    z = RAW / GN_ZIP
    cache = RAW / "geonames" / "extract_coffee_origins.json"
    if not z.exists():
        raise SystemExit(
            f"Missing {z}. It is allCountries.zip from https://download.geonames.org/export/dump/ (CC BY 4.0). "
            "This pipeline does not fetch it: that host's robots.txt says 'Disallow: /'. Place a copy there by hand."
        )
    if cache.exists() and cache.stat().st_mtime >= z.stat().st_mtime:
        return json.loads(cache.read_text(encoding="utf-8"))
    out: dict[str, Any] = {"spots": [], "br_adm2": {}, "pe_adm3": {}}
    with zipfile.ZipFile(z) as zf, zf.open("allCountries.txt") as fh:
        for line in io.TextIOWrapper(fh, encoding="utf-8"):
            p = line.rstrip("\n").split("\t")
            if len(p) < 15:
                continue
            if p[7] == "ADM2" and p[8] == "BR" and p[11]:
                out["br_adm2"][p[11]] = [int(p[0]), p[1], float(p[5]), float(p[4]), p[10]]
            elif p[7] == "ADM3" and p[8] == "PE" and p[12]:
                out["pe_adm3"][p[12]] = [int(p[0]), p[1], float(p[5]), float(p[4]), p[10]]
            elif p[6] == "S" and p[7] in GN_KIND and GN_COFFEE.search(p[1]):
                out["spots"].append([int(p[0]), p[1], p[7], p[8], float(p[5]), float(p[4])])
    cache.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


# ── places ──────────────────────────────────────────────────────────────────────────────────────────────


def read_vendor(name: str) -> list[dict[str, str]]:
    with open(VENDOR / name, encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def pt_feature(lon: float, lat: float, props: dict[str, Any]) -> dict[str, Any]:
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
            "properties": {k: v for k, v in props.items() if v not in (None, "")}}


def geonames_places(log: Counter) -> list[dict[str, Any]]:
    feats = []
    for gid, name, code, cc, lon, lat in geonames_extract()["spots"]:
        if abs(lat) > 30:
            log["geonames: outside 30°N-30°S"] += 1
            continue
        k = GN_KIND[code]
        if k == "mill" and not re.search(r"factory|mill|beneficio|pulp|curing|works", name, re.I):
            log["geonames: MFG/ML without a mill word"] += 1
            continue
        t = {"farm": "estate or farm (GeoNames " + code + ")", "mill": "coffee factory or mill (GeoNames " + code + ")"}[k]
        feats.append(pt_feature(lon, lat, {"s": "geonames", "k": k, "t": t, "n": name, "cc": cc,
                                           "u": f"https://www.geonames.org/{gid}", "ref": str(gid)}))
    return feats


def rwanda_places() -> list[dict[str, Any]]:
    import pandas as pd  # the replication table is a Stata file

    with zipfile.ZipFile(raw("rwanda", "file_4263165")) as zf:
        d = pd.read_stata(io.BytesIO(zf.read("replication/Data/all_mills.dta")), convert_categoricals=False)
    feats = []
    for r in d.itertuples():
        feats.append(pt_feature(float(r.mill_x), float(r.mill_y), {
            "s": "rwanda", "k": "mill", "t": "washing station (2012 census)", "cc": "RW",
            "u": "https://doi.org/10.7910/DVN/IGJFVP", "ref": f"millid {int(r.millid)}",
            "y": int(r.year), "own": "cooperative" if int(r.milltype) == 1 else "private",
        }))
    return feats


# Second pass: a DENUE row whose name names another kind of premises, or that lies far from any coffee.
DENUE_PREMISES_RX = re.compile(
    r"pasteler|estacionamiento|oficinas?\b|cafeter[ií]a|expendio|^venta de|\bmatriz\b|restaurante?|tienda"
    r"|abarrote|farmacia|panader|hotel",
    re.I,
)
DENUE_MAX_KM_FROM_BELT = 100


def belt_distance():
    """Distance in km from a point to the nearest shipped belt cell (CROPGRIDS, 0.1 degree, 25 ha or more)."""
    belt = json.loads((OUT / "coffee-origins-belt.json").read_text(encoding="utf-8"))["rows"]
    cells: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)
    for lon, lat, _ha, _s in belt:
        cells[(math.floor(lon), math.floor(lat))].append((lon, lat))

    def dist(lon: float, lat: float) -> float:
        best = math.inf
        for dx in (-2, -1, 0, 1, 2):
            for dy in (-2, -1, 0, 1, 2):
                for c in cells.get((math.floor(lon) + dx, math.floor(lat) + dy), ()):
                    best = min(best, _km([lon, lat], list(c)))
        return best  # inf: no cell within about 2 degrees

    return dist


def denue_places(log: Counter, drops: list[tuple[str, ...]]) -> list[dict[str, Any]]:
    dist = belt_distance()
    feats = []
    with zipfile.ZipFile(raw("denue", "denue_00_31-33_csv.zip")) as zf:
        member = next(n for n in zf.namelist() if n.startswith("conjunto_de_datos/") and n.endswith(".csv"))
        with zf.open(member) as fh:
            for row in csv.DictReader(io.TextIOWrapper(fh, encoding="latin-1")):
                if row["CODIGO_ACT"] != "311921":
                    continue
                name = " ".join(row["NOM_ESTAB"].split())
                lon, lat = float(row["LONGITUD"]), float(row["LATITUD"])
                place = f"{row['MUNICIPIO'].strip().title()}, {row['ENTIDAD'].strip().title()}"
                if DENUE_PREMISES_RX.search(name):
                    log["denue dropped: the name names another kind of premises"] += 1
                    shown = "(withheld: a person's name)" if re.search(r"(?i:oficinas? administrativas?) [A-ZÁÉÍÓÚÑ]+ [A-ZÁÉÍÓÚÑ]+$", name) and "GRUPO" not in name else name
                    drops.append(("DENUE: the name names another kind of premises", row["ID"], f"{shown} ({place})", "MX"))
                    continue
                d = dist(lon, lat)
                if d > DENUE_MAX_KM_FROM_BELT:
                    log[f"denue dropped: more than {DENUE_MAX_KM_FROM_BELT} km from the nearest belt cell"] += 1
                    drops.append((f"DENUE: more than {DENUE_MAX_KM_FROM_BELT} km from the nearest belt cell "
                                  f"({'over 200' if d == math.inf else round(d)} km)", row["ID"], f"{name} ({place})", "MX"))
                    continue
                feats.append(pt_feature(lon, lat, {
                    "s": "denue", "k": "mill", "t": "coffee mill (DENUE: Beneficio del café)", "n": name or None,
                    "cc": "MX", "m": row["MUNICIPIO"].strip().title(), "a1": row["ENTIDAD"].strip().title(),
                    "ref": row["ID"], "u": f"https://www.inegi.org.mx/app/mapa/denue/default.aspx?idee={row['ID']}",
                }))
    return feats


def wikidata_places(log: Counter) -> list[dict[str, Any]]:
    keep_types = re.compile(r"coffee plantation|plantation|farm|fazenda|hacienda|estate", re.I)
    rows: dict[str, dict[str, Any]] = {}
    for item, how, label, wkt, cc, types in read_tsv(raw("wikidata", "wd_coffee_items.tsv")):
        if how.startswith("product") and not keep_types.search(types):
            log["wikidata: product coffee but not a plantation or farm (cafés, roasters)"] += 1
            continue
        rows[item] = {"label": label, "wkt": wkt, "cc": cc, "how": how}
    reviewed = {r["qid"]: r for r in read_vendor("wikidata_estates.csv")}
    for item, label, label2, wkt, cc in read_tsv(raw("wikidata", "wd_reviewed_items.tsv")):
        rows.setdefault(item, {"label": label or label2, "wkt": wkt, "cc": cc, "how": "reviewed by map-scout"})
    feats = []
    for item, r in sorted(rows.items()):
        qid = item.rsplit("/", 1)[-1]
        m = re.match(r"POINT\(([-\d.eE]+) ([-\d.eE]+)\)", r["wkt"])
        if not m:
            continue
        lon, lat = float(m.group(1)), float(m.group(2))
        kind = reviewed.get(qid, {}).get("kind", "farm")
        feats.append(pt_feature(lon, lat, {
            "s": "wikidata", "k": "farm", "t": "historic or working coffee estate" if kind == "estate" else "coffee farm",
            "n": r["label"] or None, "cc": r["cc"] or None, "u": f"https://www.wikidata.org/wiki/{qid}", "ref": qid,
        }))
    return feats


def panama_places() -> list[dict[str, Any]]:
    doc = json.loads(raw("panama", "page_0000000.json").read_text(encoding="utf-8"))
    feats = []
    for f in doc["features"]:
        a = f["attributes"]
        if "Finca de Café" not in (a.get("Categoria") or ""):
            continue
        g = f["geometry"]
        feats.append(pt_feature(g["x"], g["y"], {
            "s": "panama", "k": "farm", "t": "coffee farm (Circuito del Café)", "n": (a.get("Nombre") or "").strip() or None,
            "cc": "PA", "m": (a.get("Area") or "").strip() or None, "ref": str(a["OBJECTID"]),
            "u": a.get("Mas_informacion") or SOURCES["panama"]["url"],
        }))
    return feats


def build_places() -> None:
    log: Counter = Counter()
    drops: list[tuple[str, ...]] = []
    parts = {
        "osm": osm_places(log, drops),
        "geonames": geonames_places(log),
        "rwanda": rwanda_places(),
        "denue": denue_places(log, drops),
        "wikidata": wikidata_places(log),
        "panama": panama_places(),
    }
    feats = [f for fs in parts.values() for f in fs]
    review = []
    for f in feats:
        p = f["properties"]
        if p.pop("review", False):
            review.append((p["ref"], p["k"], p["t"], p.get("n", ""), p["cc"], p["tag"]))
    for k, v in sorted(log.items()):
        print(f"    {v:6,}  {k}")
    for k, fs in parts.items():
        print(f"    {k:9} {len(fs):5,}  {dict(Counter(f['properties']['k'] for f in fs))}")
    write_geojson(OUT / "coffee-origins-places.geojson", feats)
    (RAW / "places_log.json").write_text(json.dumps(log, indent=1, ensure_ascii=False))
    # every row a second-pass rule dropped, merged or relabelled, and every kept name-search row or named plot
    with open(RAW / "places_second_pass.tsv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow(["rule", "source id", "name (place)", "country"])
        w.writerows(sorted(drops))
    with open(RAW / "places_review.tsv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow(["source id", "kind", "label", "name", "country", "selected by"])
        w.writerows(sorted(review, key=lambda r: (r[4], r[1], r[3])))
    print(f"    second pass: {len(drops)} rows listed in raw/places_second_pass.tsv; {len(review)} rows to review")


# ── farm counts: vendored tables and the circles ────────────────────────────────────────────────────────


def sidra_rows(product: str) -> dict[str, dict[str, str]]:
    doc = json.loads(raw("sidra", f"censo2017_6955_n6_{product}.json").read_text(encoding="utf-8"))
    out: dict[str, dict[str, str]] = defaultdict(dict)
    for r in doc[1:]:
        out[r["D1C"]][r["D2C"]] = r["V"]
        out[r["D1C"]]["name"] = r["D1N"]
    return out


def vendor_brazil(gn: dict[str, Any]) -> None:
    ara, can = sidra_rows("111647"), sidra_rows("111648")
    rows = []
    unmatched = []
    for code in sorted(set(ara) | set(can)):
        a, c = ara.get(code, {}), can.get(code, {})

        def num(v: str | None) -> int | None:
            return int(v) if v and v.isdigit() else None

        ea, ec = num(a.get("9504")), num(c.get("9504"))
        if not (ea or ec):
            continue  # listed with "-" or 0: no establishments of either species
        ha_a, ha_c = a.get("10079"), c.get("10079")
        withheld = "X" in (ha_a, ha_c)
        ha = None if withheld else (num(ha_a) or 0) + (num(ha_c) or 0)
        g = gn["br_adm2"].get(code)
        if not g:
            unmatched.append(code)
            continue
        name, uf = (a.get("name") or c.get("name")).rsplit(" - ", 1)
        rows.append({
            "ibge_code": code, "municipio": name, "uf": uf, "year": 2017,
            "establishments_arabica": ea or 0, "establishments_canephora": ec or 0,
            "establishments_sum": (ea or 0) + (ec or 0),
            "area_existing_ha_arabica": ha_a or "", "area_existing_ha_canephora": ha_c or "",
            "area_existing_ha_sum": "" if ha is None else ha, "area_withheld": "yes" if withheld else "no",
            "geonames_id": g[0], "lon": round(g[2], 5), "lat": round(g[3], 5),
            "source": SIDRA.format(product="111647,111648").replace("/n6/all/", f"/n6/{code}/"),
            "centroid_source": f"https://www.geonames.org/{g[0]}",
        })
    write_csv(VENDOR / "br_municipios_2017.csv", rows)
    print(f"    Brazil: {len(rows)} municípios with coffee establishments; {len(unmatched)} without a GeoNames ADM2: {unmatched[:10]}")


def inei_counts() -> dict[str, list[float]]:
    """Farm units (distinct census form NPRIN per district) with crop code 1203 (café) in module REC02,
    and the sum of coffee planted area P025, read straight from the zip."""
    agg: dict[str, list[Any]] = {}
    with zipfile.ZipFile(raw("inei", "cenagro2012.zip")) as zf:
        for member in sorted(n for n in zf.namelist() if n.endswith("/03_IVCENAGRO_REC02.csv")):
            with zf.open(member) as fh:
                for r in csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig")):
                    try:
                        if float(r["P024_03"] or 0) != 1203.0:
                            continue
                    except ValueError:
                        continue
                    ub = r["P001"] + r["P002"] + r["P003"]
                    a = agg.setdefault(ub, [set(), 0.0])
                    a[0].add(r["NPRIN"])
                    a[1] += float(r["P025"] or 0)
    return {ub: [len(s), area] for ub, (s, area) in agg.items()}


def vendor_peru(gn: dict[str, Any]) -> None:
    counts = inei_counts()
    rows, unmatched = [], []
    for ub, (ua, area) in sorted(counts.items()):
        g = gn["pe_adm3"].get(ub)
        if not g:
            unmatched.append((ub, ua))
            continue
        rows.append({
            "ubigeo": ub, "distrito": g[1], "departamento_code": ub[:2], "year": 2012, "farm_units": ua,
            "coffee_area_ha": round(area, 2), "geonames_id": g[0], "lon": round(g[2], 5), "lat": round(g[3], 5),
            "source": INEI_ZIP + " (03_IVCENAGRO_REC02.csv, P024_03=1203)",
            "centroid_source": f"https://www.geonames.org/{g[0]}",
        })
    write_csv(VENDOR / "pe_distritos_2012.csv", rows)
    print(f"    Peru: {len(counts)} districts with coffee, {sum(v[0] for v in counts.values()):,} farm units; "
          f"{len(rows)} matched, unmatched {unmatched}")


def write_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"  ✓ {path.relative_to(ROOT)} ({len(rows):,} rows)")


def vendor() -> None:
    gn = geonames_extract()
    vendor_brazil(gn)
    vendor_peru(gn)


def build_counts() -> None:
    rows = []
    for r in read_vendor("br_municipios_2017.csv"):
        ha = int(r["area_existing_ha_sum"]) if r["area_existing_ha_sum"] else None
        rows.append([float(r["lon"]), float(r["lat"]), int(r["establishments_sum"]), ha, r["ibge_code"],
                     r["municipio"], r["uf"], 0, int(r["establishments_arabica"]), int(r["establishments_canephora"]),
                     int(r["geonames_id"])])
    for r in read_vendor("pe_distritos_2012.csv"):
        rows.append([float(r["lon"]), float(r["lat"]), int(r["farm_units"]), round(float(r["coffee_area_ha"]), 1),
                     r["ubigeo"], r["distrito"], r["departamento_code"], 1, None, None, int(r["geonames_id"])])
    br = [r for r in rows if r[7] == 0]
    pe = [r for r in rows if r[7] == 1]
    meta = {
        "sources": [dict(key="ibge", **SOURCES["ibge"]), dict(key="inei", **SOURCES["inei"]),
                    dict(key="geonames", **SOURCES["geonames"])],
        "definitions": {
            "ibge": "Establishments with 50 or more coffee trees, Censo Agropecuário 2017, counted once per species "
                    "(arabica, canephora) and summed, so a farm growing both counts twice. Hectares: area existing on "
                    "the reference date, summed over the two species; withheld by IBGE (X) for some municípios.",
            "inei": "Census farm units (unidades agropecuarias) with at least one coffee crop record, IV CENAGRO 2012. "
                    "Hectares: coffee planted area summed over their parcels.",
        },
        "totals": {
            "ibge": {"rows": len(br), "count": sum(r[2] for r in br), "arabica": sum(r[8] for r in br),
                     "canephora": sum(r[9] for r in br), "withheld_ha": sum(1 for r in br if r[3] is None)},
            "inei": {"rows": len(pe), "count": sum(r[2] for r in pe), "ha": round(sum(r[3] for r in pe))},
        },
    }
    fields = ["lon", "lat", "count", "ha", "code", "name", "parent", "s", "ara", "can", "gn"]
    write_json(OUT / "coffee-origins-counts.json", {"meta": meta, "fields": fields, "rows": rows},
               f"{len(br):,} municípios + {len(pe):,} districts")


# ── grids and outlines (rasterio / geopandas) ───────────────────────────────────────────────────────────


def build_belt() -> None:
    import numpy as np
    import rasterio

    nc = raw("cropgrids", "CROPGRIDSv1.08_coffee.nc")
    with rasterio.open(f'netcdf:"{nc}":harvarea') as ds:
        a = ds.read(1).astype("float64")
        t = ds.transform
        assert all(math.isclose(u, v, abs_tol=1e-4) for u, v in ((t.a, 0.05), (t.e, -0.05), (t.c, -180), (t.f, 90))), t
    a[~np.isfinite(a) | (a < 0)] = 0.0  # ocean is -1, missing 9.97e36
    total = float(a.sum())
    lat05 = 90 - (np.arange(a.shape[0]) + 0.5) * 0.05
    lon05 = -180 + (np.arange(a.shape[1]) + 0.5) * 0.05
    rowsum, colsum = a.sum(axis=1), a.sum(axis=0)
    b = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2).sum(axis=(1, 3))
    ys, xs = np.nonzero(b >= 25)
    rows = [[round(-180 + (x + 0.5) * 0.1, 2), round(90 - (y + 0.5) * 0.1, 2), int(round(b[y, x])), 0]
            for y, x in zip(ys.tolist(), xs.tolist())]
    kept = float(b[b >= 25].sum())
    # densest quarter-degree, for the Di Linh bookmark
    q = a.reshape(a.shape[0] // 5, 5, a.shape[1] // 5, 5).sum(axis=(1, 3))
    qy, qx = np.unravel_index(int(np.argmax(q)), q.shape)
    qlat = 90 - (qy + 0.5) * 0.25
    q_cell_ha = (0.25 * 111.32 * math.cos(math.radians(qlat))) * (0.25 * 110.57) * 100
    meta = {
        "sources": [dict(key="cropgrids", **SOURCES["cropgrids"])],
        "cellDeg": 0.1, "minHa": 25, "unit": "hectares harvested, about 2020",
        "totals": {
            "ha_all_cells": round(total), "cells_0p05": int((a > 0).sum()), "rows": len(rows), "ha_rows": round(kept),
            "share_rows": round(kept / total, 4),
            "share_tropics": round(float(rowsum[np.abs(lat05) < 23.44].sum()) / total, 4),
            "share_by_longitude": {
                "west_of_30W": round(float(colsum[lon05 < -30].sum()) / total, 4),
                "30W_to_60E": round(float(colsum[(lon05 >= -30) & (lon05 < 60)].sum()) / total, 4),
                "east_of_60E": round(float(colsum[lon05 >= 60].sum()) / total, 4),
            },
            "densest_quarter_degree": {"lon": round(-180 + (qx + 0.5) * 0.25, 3), "lat": round(qlat, 3),
                                       "ha": round(float(q[qy, qx])), "share_of_cell_land_area_approx": round(float(q[qy, qx]) / q_cell_ha, 3)},
        },
    }
    write_json(OUT / "coffee-origins-belt.json", {"meta": meta, "rows": rows}, f"{len(rows):,} cells")
    print("   ", json.dumps(meta["totals"]))


def osm_plots_gdf():
    import geopandas as gpd
    from shapely import wkt as W
    from shapely.validation import make_valid

    elems = load_osm_elements()
    ptags = load_tags("osm_coffee_tags_*.tsv")  # includes the tags of every named plot
    recs = [(x, e) for x, e in elems.items() if e["plot"]]
    geoms = [make_valid(W.loads(e["wkt"])) for _, e in recs]
    gdf = gpd.GeoDataFrame({
        "id": [osm_ref(x) for x, _ in recs],
        "tag": [sorted(e["tags"] & PLOT_TAGS)[0] for _, e in recs],
        "name": [clean_osm_name(e["name"], ptags.get(x, {}))[0] for x, e in recs],
        "cc": [one_country(e["cc"]) for _, e in recs],
        "all_cc": [",".join(e["cc"]) for _, e in recs],
        "es": ["BR-ES" in e["br_state"] for _, e in recs],
        "mg": ["BR-MG" in e["br_state"] for _, e in recs],
    }, geometry=geoms, crs=4326)
    gdf = gdf[~gdf.geometry.is_empty]
    gdf["geometry"] = gdf.geometry.map(polys_only)
    gdf = gdf[gdf.geometry.notna()]
    gdf["ha"] = gdf.to_crs(6933).area / 1e4
    return gdf


def polys_only(g):
    from shapely.geometry import MultiPolygon, Polygon

    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if isinstance(p, (Polygon, MultiPolygon))]
    if not parts:
        return None
    from shapely import union_all

    return union_all(parts)


def grid_ha(geoms, cell: float = 0.01) -> dict[tuple[int, int], float]:
    """Exact hectares of a set of (dissolved) polygons in each cell of a regular lon/lat grid."""
    import geopandas as gpd
    import numpy as np
    import shapely

    keys, pieces = [], []
    for g in geoms:
        minx, miny, maxx, maxy = g.bounds
        ix0, ix1 = math.floor(minx / cell), math.floor(maxx / cell)
        iy0, iy1 = math.floor(miny / cell), math.floor(maxy / cell)
        if ix0 == ix1 and iy0 == iy1:
            keys.append((ix0, iy0))
            pieces.append(g)
            continue
        ix, iy = np.meshgrid(np.arange(ix0, ix1 + 1), np.arange(iy0, iy1 + 1))
        ix, iy = ix.ravel(), iy.ravel()
        boxes = shapely.box(ix * cell, iy * cell, (ix + 1) * cell, (iy + 1) * cell)
        inter = shapely.intersection(g, boxes)
        ok = ~shapely.is_empty(inter)
        keys += list(zip(ix[ok].tolist(), iy[ok].tolist()))
        pieces += list(inter[ok])
    areas = gpd.GeoSeries(pieces, crs=4326).to_crs(6933).area.to_numpy() / 1e4
    out: dict[tuple[int, int], float] = defaultdict(float)
    for k, a in zip(keys, areas):
        out[k] += float(a)
    return out


def sdpt_hnd_gdf():
    import geopandas as gpd
    from shapely.validation import make_valid

    g = gpd.read_file(raw("sdpt", "hnd_coffee.geojson"))
    g = g[g["iso"] == "HND"].copy()
    g["geometry"] = g.geometry.map(make_valid).map(polys_only)
    g = g[g.geometry.notna() & ~g.geometry.is_empty]
    g["ha"] = g.to_crs(6933).area / 1e4
    return g


def build_fields() -> None:
    import shapely

    plots = osm_plots_gdf()
    br = plots[plots["cc"] == "BR"]
    hnd = sdpt_hnd_gdf()
    out_rows: list[list[Any]] = []
    stats: dict[str, Any] = {}
    for s, (key, gdf) in enumerate((("osm", br), ("sdpt", hnd))):
        dissolved = shapely.union_all(gdf.geometry.to_numpy())
        parts = list(getattr(dissolved, "geoms", [dissolved]))
        cells = grid_ha(parts)
        kept = {k: v for k, v in cells.items() if v >= 1}
        poly_ha = float(gdf["ha"].sum())
        import geopandas as gpd

        union_ha = float(gpd.GeoSeries([dissolved], crs=4326).to_crs(6933).area.iloc[0] / 1e4)
        for (ix, iy), v in sorted(kept.items()):
            out_rows.append([round((ix + 0.5) * 0.01, 3), round((iy + 0.5) * 0.01, 3), int(round(v)), s])
        dens = max(kept.items(), key=lambda kv: kv[1])
        stats[key] = {
            "polygons": int(len(gdf)), "ha_polygons_sum": round(poly_ha), "ha_dissolved": round(union_ha),
            "ha_grid_all_cells": round(sum(cells.values())), "cells_ge_1ha": len(kept), "ha_cells_ge_1ha": round(sum(kept.values())),
            "median_polygon_ha": round(float(gdf["ha"].median()), 2),
            "densest_cell": {"lon": round((dens[0][0] + 0.5) * 0.01, 3), "lat": round((dens[0][1] + 0.5) * 0.01, 3), "ha": round(dens[1], 1)},
        }
        if key == "osm":
            stats[key]["in_BR_ES"] = int(br["es"].sum())
            stats[key]["ha_in_BR_ES"] = round(float(br.loc[br["es"], "ha"].sum()))
            stats[key]["in_BR_MG"] = int(br["mg"].sum())
            stats[key]["ha_in_BR_MG"] = round(float(br.loc[br["mg"], "ha"].sum()))
    meta = {
        "sources": [dict(key="osm", **SOURCES["osm"]), dict(key="sdpt", **SOURCES["sdpt"])],
        "cellDeg": 0.01, "minHa": 1, "unit": "hectares of mapped coffee per cell (exact intersection, EPSG:6933)",
        "totals": stats,
    }
    write_json(OUT / "coffee-origins-fields.json", {"meta": meta, "rows": out_rows}, f"{len(out_rows):,} cells")
    print("   ", json.dumps(stats))


def build_plots() -> None:
    import geopandas as gpd
    import shapely

    plots = osm_plots_gdf()
    row = plots[plots["cc"] != "BR"].copy()
    hw = gpd.read_file(raw("hawaii", "alub2020_coffee.geojson"))
    hw = hw[hw["crops_2020"] == "Coffee"].copy()
    hw["geometry"] = hw.geometry.map(lambda g: shapely.make_valid(g)).map(polys_only)
    hw["ha"] = hw.to_crs(6933).area / 1e4
    us = row[row["all_cc"].str.contains("US")]
    hits = gpd.sjoin(us[["geometry"]], hw[["geometry"]], how="inner", predicate="intersects")
    drop = set(hits.index)
    print(f"    OpenStreetMap plots in the US: {len(us)}; overlapping Hawaii's survey, dropped: {len(drop)}")
    row = row.drop(index=list(drop))

    def simplify(gs):
        g = gs.simplify(0.00003, preserve_topology=True)  # about 3 m: 90% of plots keep their area within 2%
        return gpd.GeoSeries(shapely.set_precision(g.to_numpy(), 1e-5), crs=4326)

    feats = []
    row["g2"] = simplify(row.geometry).to_numpy()
    for r in row.itertuples():
        if r.g2 is None or r.g2.is_empty:
            continue
        p = {"s": "osm", "id": r.id, "ha": round(r.ha, 1), "cc": r.cc, "tag": r.tag}
        # the name already passed clean_osm_name; like a point, it also needs to lie within 30°N-30°S
        if isinstance(r.name, str) and r.name and abs(r.g2.representative_point().y) <= 30:
            p["n"] = r.name
        feats.append({"type": "Feature", "geometry": shapely.geometry.mapping(r.g2), "properties": p})
    hw["g2"] = simplify(hw.geometry).to_numpy()
    for r in hw.itertuples():
        if r.g2 is None or r.g2.is_empty:
            continue
        feats.append({"type": "Feature", "geometry": shapely.geometry.mapping(r.g2),
                      "properties": {"s": "hawaii", "id": int(r.objectid), "ha": round(r.ha, 1), "cc": "US", "isl": r.island}})
    feats = [round_coords(f) for f in feats]
    write_geojson(OUT / "coffee-origins-plots.geojson", feats)
    print(f"    OpenStreetMap plots outside Brazil kept: {len(row)} ({row['ha'].sum():,.0f} ha, {row['cc'].nunique()} countries); "
          f"Hawaii polygons {len(hw)} ({hw['ha'].sum():,.0f} ha; islands {hw.groupby('island')['ha'].agg(['size', 'sum']).round(0).to_dict()})")
    print(f"    all OpenStreetMap plots: {len(plots)}, {plots['ha'].sum():,.0f} ha; Brazil {int((plots['cc'] == 'BR').sum())}, "
          f"Espírito Santo {int(plots['es'].sum())} ({plots.loc[plots['es'], 'ha'].sum():,.0f} ha)")


def round_coords(f: dict[str, Any]) -> dict[str, Any]:
    def r(c: Any) -> Any:
        if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
            return [round(c[0], 5), round(c[1], 5)]
        return [r(x) for x in c]

    f["geometry"] = {"type": f["geometry"]["type"], "coordinates": r(f["geometry"]["coordinates"])}
    return f


# ── figures quoted in the view, recomputed from the output files ────────────────────────────────────────


def stats() -> None:
    """Print every figure the view's text quotes, read back from public/data/ (stdlib only)."""
    belt = json.loads((OUT / "coffee-origins-belt.json").read_text(encoding="utf-8"))
    fields = json.loads((OUT / "coffee-origins-fields.json").read_text(encoding="utf-8"))
    plots = json.loads((OUT / "coffee-origins-plots.geojson").read_text(encoding="utf-8"))["features"]
    places = json.loads((OUT / "coffee-origins-places.geojson").read_text(encoding="utf-8"))["features"]
    counts = json.loads((OUT / "coffee-origins-counts.json").read_text(encoding="utf-8"))
    out: dict[str, Any] = {"belt": belt["meta"]["totals"], "fields": fields["meta"]["totals"]}
    out["fields_rows"] = dict(Counter(fields["meta"]["sources"][r[3]]["key"] for r in fields["rows"]))
    pl = Counter(f["properties"]["s"] for f in plots)
    out["plots"] = {"features": len(plots), "by_source": dict(pl),
                    "ha_osm": round(sum(f["properties"]["ha"] for f in plots if f["properties"]["s"] == "osm")),
                    "ha_hawaii": round(sum(f["properties"]["ha"] for f in plots if f["properties"]["s"] == "hawaii")),
                    "osm_countries": len({f["properties"]["cc"] for f in plots if f["properties"]["s"] == "osm"})}
    pp = [f["properties"] for f in places]
    xy = [f["geometry"]["coordinates"] for f in places]
    out["places"] = {
        "features": len(pp), "named": sum(1 for p in pp if p.get("n")), "countries": len({p.get("cc") for p in pp if p.get("cc")}),
        "by_kind": dict(Counter(p["k"] for p in pp)), "by_source": dict(Counter(p["s"] for p in pp)),
        "with_record_link": sum(1 for p in pp if p.get("u")),
    }
    et = [(p, c) for p, c in zip(pp, xy) if p["k"] == "processing" and p.get("cc") == "ET"]
    out["ethiopia_processing"] = {
        "all": len(et), "unnamed": sum(1 for p, _ in et if not p.get("n")),
        "between_5.7N_6.9N": sum(1 for p, c in et if 5.7 <= c[1] <= 6.9),
        "between_5.7N_6.9N_unnamed": sum(1 for p, c in et if 5.7 <= c[1] <= 6.9 and not p.get("n")),
    }
    rw = [c for p, c in zip(pp, xy) if p["s"] == "rwanda"]
    out["rwanda"] = {"stations": len(rw), "west_of_29.5E": sum(1 for c in rw if c[0] < 29.5),
                     "cooperative": sum(1 for p in pp if p["s"] == "rwanda" and p.get("own") == "cooperative")}
    gi = [c for p, c in zip(pp, xy) if p["s"] == "geonames" and p.get("cc") == "IN"]
    out["india_geonames"] = {"estates": len(gi), "in_13.0-13.5N_75.5-76.0E": sum(1 for c in gi if 13.0 <= c[1] < 13.5 and 75.5 <= c[0] < 76.0),
                             "in_12.0-13.5N_75.0-76.5E": sum(1 for c in gi if 12.0 <= c[1] < 13.5 and 75.0 <= c[0] < 76.5)}
    br = [r for r in counts["rows"] if r[7] == 0]
    top = max(br, key=lambda r: r[2])
    out["counts"] = {**counts["meta"]["totals"], "brazil_top": [top[5], top[6], top[2]],
                     "brazil_ES_establishments": sum(r[2] for r in br if r[6] == "ES")}
    print(json.dumps(out, indent=1, ensure_ascii=False))
    (RAW / "stats.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))


# ── main ────────────────────────────────────────────────────────────────────────────────────────────────

STEPS = {
    "pull": pull,
    "vendor": vendor,
    "counts": build_counts,
    "belt": build_belt,
    "fields": build_fields,
    "plots": build_plots,
    "places": build_places,
    "stats": stats,
}


def main() -> None:
    args = sys.argv[1:] or ["all"]
    if args == ["all"]:
        args = ["pull", "vendor", "counts", "belt", "fields", "plots", "places", "stats"]
    OUT.mkdir(parents=True, exist_ok=True)
    for a in args:
        print(f"▸ {a}")
        STEPS[a]()


if __name__ == "__main__":
    main()
