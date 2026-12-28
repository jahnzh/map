"""Build the five Beneath Kaifeng scenes' shared evidence. Python 3.10+, stdlib.

Retrieved 2026-12-28. Public domain USGS Landsat, SRTM & GMTED, NOAA
ETOPO1 via Mapzen, Natural Earth and 1900 China Inland Mission cartography.
URLs below. See kaifeng-maps/README.md for credits, registration and limits.
Run from repository root. No tile requests or image decoding at playback.
"""
import base64
import csv
import hashlib
import json
import math
import struct
import urllib.request
import zipfile
import zlib
from collections import deque
from pathlib import Path

BASE = Path(__file__).resolve().parent
INPUT = BASE / "kaifeng-maps"
CACHE = BASE / "raw/kaifeng-maps"
OUT = BASE.parent / "src/specials/beneath-kaifeng/maps/atlas.json"
URLS = {
    "inland.jpg": "https://upload.wikimedia.org/wikipedia/commons/6/60/Map_of_China_prepared_for_the_China_Inland_Mission_LOC_2006459040.jpg",
    **{f"{date}.png": f"https://eros.usgs.gov/sites/eros.usgs.gov/files/2021-12/{date}_ThreeGorgesIntro.png"
       for date in ("19930924", "20130915")},
    **{name: f"https://naturalearth.s3.amazonaws.com/{s}_physical/ne_{s}_rivers_lake_centerlines.zip"
       for s, name in [("10m", "ne_10m_rivers_lake_centerlines.zip"), ("110m", "small.zip")]},
}


def inputs():
    CACHE.mkdir(parents=True, exist_ok=True)
    for line in (INPUT / "checksums.txt").read_text().splitlines():
        digest, name = line.split()
        path = CACHE / name
        url = URLS.get(name, "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + name.replace("-", "/"))
        if not path.exists():
            with urllib.request.urlopen(url, timeout=60) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Source changed: {url}")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected data in {path}")


def png(path):
    """Decode only the pinned 8-bit RGB(A), non-interlaced PNGs."""
    data = path.read_bytes()
    w, h, bits, kind, _, _, interlace = struct.unpack_from(">IIBBBBB", data, 16)
    assert bits == 8 and kind in (2, 6) and not interlace
    c = 3 if kind == 2 else 4
    blocks, i = [], 8
    while i < len(data):
        size, tag = struct.unpack_from(">I4s", data, i)
        if tag == b"IDAT":
            blocks.append(data[i+8:i+8+size])
        i += size+12
    raw = zlib.decompress(b"".join(blocks))
    rows = []
    prev = bytes(w*c)
    for j in range(h):
        offset = j*(w*c+1)
        mode = raw[offset]
        row = bytearray(raw[offset+1:offset+1+w*c])
        if mode:
            for k in range(len(row)):
                left = row[k-c] if k >= c else 0
                up = prev[k]
                if mode == 4:
                    ul = prev[k-c] if k >= c else 0
                    a, b, d = abs(up-ul), abs(left-ul), abs(left+up-2*ul)
                    pred = left if a <= b and a <= d else up if b <= d else ul
                else:
                    pred = (0, left, up, (left+up)//2)[mode]
                row[k] = (row[k]+pred) & 255
        rows.append(row)
        prev = row
    return rows


def grid(w, h, values):
    return dict(w=w, h=h, data=base64.b64encode(struct.pack(f"<{w*h}h", *values)).decode())


def relief(z, west, north, step, w, h):
    tiles = {}
    values = []
    for j in range(h):
        lat = math.radians(north-step*j)
        y = int((1-math.asinh(math.tan(lat))/math.pi)*128*2**z)
        for i in range(w):
            x = int((west+step*i+180)/360*256*2**z) % (256*2**z)
            key = (x//256, y//256)
            if key not in tiles:
                tiles[key] = png(CACHE / f"{z}-{key[0]}-{key[1]}.png")
            row = tiles[key][y%256]
            k = 3*(x%256)
            values.append(row[k]*256+row[k+1]-32768)
    return dict(west=west, north=north, step=step, **grid(w, h, values))


def water(date):
    """8-connected blue pixels seeded within the main channel on both sides."""
    pixels = set()
    for y, row in enumerate(png(CACHE / f"{date}.png")):
        for x in range(1000):
            r, g, b = row[4*x:4*x+3]
            if (b > g+10 and r < 75 and g < 146) if date == "19930924" else (max(r, g) < 32 and b > 32):
                pixels.add((x, y))
    q = deque([(300, 230), (533, 340)])
    keep = set()
    while q:
        p = x, y = q.popleft()
        if p in pixels:
            pixels.remove(p)
            keep.add(p)
            q.extend((i, j) for i in range(x-1, x+2) for j in range(y-1, y+2))
    return bytes(int((x, y) in keep) for y in range(100, 400) for x in range(200, 700))


def reservoir():
    tiles = {(x, y): png(CACHE / f"11-{1654+x}-{838+y}.png") for x in range(3) for y in range(2)}
    values = []
    for y in range(100, 400, 2):
        for x in range(200, 700, 2):
            i = round(-161.7+1.026*x-.003604*y)
            j = round(41.42+1.026*y+.003604*x)
            row = tiles[i//256, j//256][j%256]
            k = 3*(i%256)
            values.append(row[k]*256+row[k+1]-32768)
    masks = [water(d) for d in ("19930924", "20130915")]
    bits = bytes(sum((a | b << 1) << (2*t) for t, (a, b) in enumerate(zip(masks[0][i:i+4], masks[1][i:i+4])))
                 for i in range(0, len(masks[0]), 4))
    return dict(**grid(250, 150, values), counts=list(map(sum, masks)), masks=base64.b64encode(bits).decode())


def lines(name):
    """ESRI 2D PolyLine, record order pinned by checksums."""
    with zipfile.ZipFile(CACHE / name) as f:
        data = f.read(next(n for n in f.namelist() if n.endswith(".shp")))
    i = 100
    out = []
    while i < len(data):
        size = struct.unpack_from(">i", data, i+4)[0]*2
        i += 8
        if struct.unpack_from("<i", data, i)[0] == 3:
            n, m = struct.unpack_from("<ii", data, i+36)
            start = struct.unpack_from(f"<{n}i", data, i+44)+(m,)
            pts = struct.iter_unpack("<dd", data[i+44+4*n:i+size])
            points = [[round(x, 4), round(y, 4)] for x, y in pts]
            out.append([points[a:b] for a, b in zip(start, start[1:])])
        else:
            out.append([])
        i += size
    return out


def historical():
    # Coordinates on the 1:3 crop. Correct for the mounting strips.
    def geo(p):
        x, y = map(int, p.split(":"))
        u = x + 21 if x < 221 else x - 20 if x > 723 else x
        if x < -280:
            u += 20
        v = y - (6 if y > 293 else 0) - (10 if y > 1049 else 0)
        lat = 40-(v-35+(u-430)*.026)/140.25
        lon = 117+(u-431-.028*v)/(109+.009*v)
        return [round(lon, 3), round(lat, 3)]
    with (INPUT / "routes.csv").open() as f:
        return {r["id"]: [geo(p) for p in r["points"].split()] for r in csv.DictReader(f)}


def build_atlas():
    inputs()
    rivers = lines("ne_10m_rivers_lake_centerlines.zip")
    def collect(*ids):
        return [part for i in ids for part in rivers[i]]
    yellow = collect(695, 696, 720)
    yangtze = collect(756, 758, 760, 763, 745)
    yangtze.append([yangtze[-1][-1]] + lines("small.zip")[8][-1][-4:])
    atlas = dict(world=relief(2, -180, 85, 1, 361, 171),
                 asia=relief(5, 87, 53, .08, 651, 401),
                 plain=relief(7, 110, 40.9, .025, 521, 441),
                 reservoir=reservoir(), yellow=yellow, yangtze=yangtze,
                 tributaries=[collect(57, 260), collect(453, 551, 552, 614)],
                 routes=historical())
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(atlas, separators=(",", ":"))+"\n")
    print(OUT, OUT.stat().st_size, "bytes. Water pixels", atlas["reservoir"]["counts"])


if __name__ == "__main__":
    build_atlas()
