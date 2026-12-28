"""Build the Beneath Kaifeng archive from Yu (2022), retrieved 2026-12-28.
https://zenodo.org/records/7062395 (CC BY 4.0). See docs/kaifeng-story.md
for archive structure, published methods, checks and display conventions.
Run python3 pipelines/build_kaifeng_floods.py from the repository root.
"""
import csv
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

RECORD = "https://zenodo.org/api/records/7062395"
NAME = "Yellow_River_flood_hazard.zip"
CACHE = Path("pipelines/raw/kaifeng-story") / NAME
OUTPUT = Path("public/data/beneath-kaifeng/floods.json")
SHA256 = "3eac670f3f3b7d280b6375ad17a497b1193e9334b3ed26c990a5846e1305c14f"
HEADER = "Lab_number Age Age_error Age_type Reservoir_age R_error Calibration_curve Year_dated".split()


def read_archive():
    if CACHE.exists():
        raw = CACHE.read_bytes()
    else:
        with urlopen(RECORD, timeout=60) as response:
            record = json.load(response)
        if record["metadata"]["license"]["id"] != "cc-by-4.0":
            raise ValueError("Review Zenodo terms before publication")
        file, = record["files"]
        if file["key"] != NAME or file["size"] != 921299:
            raise ValueError("Unexpected Zenodo file")
        with urlopen(f"{RECORD}/files/{NAME}/content", timeout=60) as response:
            raw = response.read()
        if file["checksum"] != "md5:" + hashlib.md5(raw, usedforsecurity=False).hexdigest():
            raise ValueError("Zenodo MD5 mismatch")
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError("Archive SHA-256 differs from reviewed version")
    if not CACHE.exists():
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_bytes(raw)
    with ZipFile(io.BytesIO(raw)) as outer:
        nested = outer.read("flood_recurrence rate.zip")
    with ZipFile(io.BytesIO(nested)) as inner:
        return (inner.read("documentary_flood.txt").decode("ascii"),
                inner.read("sedimentary_flood.txt").decode("ascii"))


def transform(document, sediment):
    years = [int(line) for line in document.splitlines()]
    if (len(years) != 563 or years != sorted(set(years)) or 0 in years
            or (years[0], years[-1]) != (-602, 1982)):
        raise ValueError("Unexpected documentary series")

    rows = csv.reader(sediment.splitlines(), delimiter="\t")
    if next(rows) != HEADER:
        raise ValueError("Unexpected sediment fields")
    samples = []
    for i, row in enumerate(rows, 1):
        lab, age, error, method, reservoir, correction, curve, dated = row
        if (lab != f"Lab-{i:03d}" or reservoir != "NaN" or correction != "NaN"
                or min(int(age), int(error), int(dated)) <= 0):
            raise ValueError(f"Review sample {i}")
        if method == "OSL" and curve == "None":
            unit = f"OSL years before {dated}"
        elif method == "14C" and curve == "intcal20":
            unit = "uncalibrated ¹⁴C years BP (1950)"
        else:
            raise ValueError(f"Review dating method for {lab}")
        samples.append(dict(estimate=int(age), uncertainty=int(error), unit=unit))
    if len(samples) != 137:
        raise ValueError("Unexpected lab series")
    return {
        "years": years,
        "sedimentary": samples,
        "note": (
            "Yellow River only. The archive lists years for breaches and overtopping. "
            "Its years differ from the paper’s summer records, which exclude military cuts. "
            "Gaps do not prove safety. Separately, 137 lab ages with errors help date "
            "sediment left in still water. Some date nearby material. Radiocarbon ages "
            "need calibration. Neither series identifies individual chapter events."
        ),
        "sources": [
            dict(title="Yellow River flood hazard data", url="https://zenodo.org/records/7062395",
                 credit="Yu (2022), Jiangsu Normal University. Selected fields reformatted, lab order retained."),
            dict(title="Creative Commons Attribution 4.0", url="https://creativecommons.org/licenses/by/4.0/",
                 credit="CC BY 4.0 applies to the Zenodo dataset."),
            dict(title="Human disturbances and Yellow River flooding", url="https://doi.org/10.1126/sciadv.adf8576",
                 credit="Shi-Yong Yu et al., Science Advances (2023), Figs. 1–2, supplement pp. 2–4 and Tables S1–S8."),
        ],
    }


def build_floods():
    data = transform(*read_archive())
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                      encoding="utf-8")


if __name__ == "__main__":
    build_floods()
