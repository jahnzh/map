"""Sample GEBCO_2026 ice surface (not sub-ice), retrieved 2026-12-27.
https://www.gebco.net/data-products/gridded-bathymetry-data
GEBCO Bathymetric Compilation Group 2026 (2026). The GEBCO_2026 Grid -
a continuous terrain model for oceans and land at 15 arc-second intervals.
doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa
Public domain, attribution required, adaptation and redistribution permitted.
https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use
Not for navigation. EPSG:4326, metres relative to assumed mean sea level
(EPSG:5831 in .das), with possible local datum differences in shallow water.

CEDA OPeNDAP returns a strided subset, avoiding the full 7.5 GB netCDF.
Choose the northeast of four central samples per 40x40 block. Represent each
as one 10-minute cell (centre displaced 7.5 arcseconds south and west).
No extrema preservation or averaging. Grid runs west to east, south to north.
"""
import base64
import hashlib
import json
import struct
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'pipelines/raw/drowned-world/grid.dods'
OUT = ROOT / 'public/data/drowned-world'
URL = ('https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc'
       '.dods?elevation%5B20:40:43199%5D%5B20:40:86399%5D')
WIDTH, HEIGHT = 2160, 1080


def fetch():
    if not RAW.exists():
        RAW.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(URL, timeout=240) as response:
            data = response.read()
        decode(data)
        RAW.write_bytes(data)
    return RAW.read_bytes()


def decode(data):
    # DAP2 Grid: XDR arrays have two length words, Int16 travels as Int32.
    header, body = data.split(b'Data:\n', 1)
    if b'Int16 elevation' not in header:
        raise ValueError('Unexpected grid type')
    offset = 0

    def array(count, kind):
        nonlocal offset
        if struct.unpack_from('>II', body, offset) != (count, count):
            raise ValueError('Unexpected grid shape')
        values = struct.unpack_from(f'>{count}{kind}', body, offset + 8)
        offset += 8 + count * struct.calcsize(kind)
        return values

    grid = array(WIDTH * HEIGHT, 'i')
    for n, start in ((HEIGHT, -90), (WIDTH, -180)):
        for i, coord in enumerate(array(n, 'd')):
            if abs(coord - (start + (20.5 + 40 * i) / 240)) > 1e-7:
                raise ValueError('Unexpected cell registration')
    if offset != len(body) or not -11000 < min(grid) < -9500 or not 7000 < max(grid) < 9000:
        raise ValueError('Unexpected elevation range or trailing bytes')
    return grid


def build_drowned_world():
    grid = decode(fetch())
    OUT.mkdir(parents=True, exist_ok=True)
    print(len(grid), min(grid), max(grid))
    half = len(grid) // 2
    for name, cells in [('south', grid[:half]), ('north', grid[half:])]:
        raw = struct.pack(f'<{half}h', *cells)
        payload = json.dumps(base64.b64encode(zlib.compress(raw, 9)).decode()) + '\n'
        if len(payload) > 3_000_000:
            raise ValueError('Snapshot over budget')
        (OUT / f'{name}.json').write_text(payload)
        print(name, len(payload), hashlib.sha256(raw).hexdigest())


if __name__ == '__main__':
    build_drowned_world()
