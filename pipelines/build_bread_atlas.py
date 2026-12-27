"""Offline Bread Atlas. Sources checked 2026-12-27. URLs expanded per row below.

Wikipedia contributors, https://en.wikipedia.org/wiki/{article} supplies bread,
region, name, process, description and bakery identity. Wikibooks contributors,
https://en.wikibooks.org/wiki/Cookbook:{recipe} supplies only formula weights
(Baguette combines 59.25 + 296.25 g). Adapted facts and original notes, CC BY-SA
4.0 https://creativecommons.org/licenses/by-sa/4.0/ under Wikimedia terms
https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en . Article links
credit contributors through history. No media. Bakery links in bakeries.csv are
independent cross-checks only, no site content licensed or redistributed:
https://www.poilane.com/products/miche-poilane-r
https://stviateurbagel.com/pages/our-story
https://boudinbakery.com/our-story/our-bread/

Editorial city proxies within the documented geography, never claims of origin
or street addresses. Natural Earth 1:10m populated places simple, public domain
https://www.naturalearthdata.com/about/terms-of-use/ . City, adm0_a3, longitude,
latitude from https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson
SHA256 fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f
rounded to three decimals. No network fetch needed to replay CSVs.
"""
from __future__ import annotations

import csv
import json
import re
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / "pipelines/bread-atlas"
OUTPUT = ROOT / "public/data/bread-atlas.geojson"
SLUG = re.compile("[a-z0-9]+(-[a-z0-9]+)*")


def read_table(name):
    records = {}
    with (INPUT / f"{name}.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            key = row.pop("id")
            if key in records or not SLUG.fullmatch(key) or None in row or None in row.values():
                raise ValueError(f"Invalid or duplicate row in {name}: {key}")
            records[key] = row
    return records


def features():
    bakeries = read_table("bakeries")
    recipes = read_table("recipes")
    names = {}
    for key, row in read_table("breads").items():
        food, name = row["foodId"], row["foodName"]
        if not SLUG.fullmatch(food) or not name or names.setdefault(food, name) != name:
            raise ValueError(key)
        date.fromisoformat(row["checked"])
        x, y = float(row.pop("lng")), float(row.pop("lat"))
        if not (-180 <= x <= 180 and -90 <= y <= 90 and row["note"] and row["article"]):
            raise ValueError(key)
        article = row.pop("article")
        row["sourceUrl"] = "https://en.wikipedia.org/wiki/" + quote(article)
        row["citation"] = "Wikipedia contributors · " + article.replace("_", " ") + " · " + row["sourceUrl"]
        row["precision"] = "Regional example · representative city"
        row["coordinateUrl"] = "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/"
        if key in bakeries:
            venue = bakeries.pop(key)
            if not venue["bakery"] or not venue["evidenceUrl"].startswith("https://"):
                raise ValueError(key)
            row.update(venue)
            row["precision"] = "Bakery · city only"
        if key in recipes:
            recipe = recipes.pop(key)
            water, flour = float(recipe["waterG"]), float(recipe["flourG"])
            if not (water > 0 and flour > 0 and recipe["recipe"]):
                raise ValueError(key)
            row.update(recipe)
            row["recipeUrl"] = "https://en.wikibooks.org/wiki/Cookbook:" + quote(recipe["recipe"])
            row["hydration"] = round(water * 100 / flour, 1)
        yield {"type": "Feature", "id": key, "geometry": {"type": "Point", "coordinates": [x, y]},
               "properties": {"id": key, **{k: v for k, v in row.items() if v}}}
    if bakeries or recipes:
        raise ValueError("Unmatched bakery or recipe")


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def build_bread_atlas():
    write_geojson(OUTPUT, list(features()))


if __name__ == "__main__":
    build_bread_atlas()
