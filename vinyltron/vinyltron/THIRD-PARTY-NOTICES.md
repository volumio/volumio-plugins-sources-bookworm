# Third-party notices

Vinyltron's own code is released under the MIT license (see `LICENSE`). The plugin package
also contains, or installs, the works below, which have their own licenses.

## rpi-rgb-led-matrix (GPL-2.0)

The plugin package contains two prebuilt Python extension modules,
`vinyltron/matrix-build/prebuilt/rgbmatrix/core.cpython-311-arm-linux-gnueabihf.so` and
`graphics.cpython-311-arm-linux-gnueabihf.so`. They are built from the Python bindings of
Henner Zeller's **rpi-rgb-led-matrix** and contain that project's C++ library (it is linked
into them, not installed separately).

- Project: <https://github.com/hzeller/rpi-rgb-led-matrix>
- License: GNU General Public License, version 2 (upstream's `COPYING`); the text is included
  as `licenses/GPL-2.0.txt`
- Version used: commit `e947417fff9042b3ea173542be09490acab069f7`
- Corresponding source: <https://github.com/hzeller/rpi-rgb-led-matrix/tree/e947417fff9042b3ea173542be09490acab069f7>

This repository adds only the build helper that compiled the bindings: `tools/matrix-build/setup.py`
and `tools/matrix-build/rgbmatrix/shims/` (MIT). To rebuild the two modules:

1. Check out the upstream project at the commit above on a Raspberry Pi running Python 3.11
   (32-bit ARM), install a C++ compiler, `make`, the Python headers (`python3-dev`) and Cython,
   and run `make` in the checkout to build `lib/librgbmatrix`.
2. Copy `setup.py` and the `shims` folder from `tools/matrix-build/` into the upstream
   `bindings/python/` folder (the script refers to `../../lib` and `../../include`). `shims`
   goes to `bindings/python/rgbmatrix/shims/`, beside upstream's `shims/pillow.c`, which the
   helper compiles.
3. In `bindings/python/`, run `python3 setup.py build_ext --inplace`. The results are
   the two `.so` files.

The upstream license applies to those two files and to anything that is a work based on them. If
you redistribute the plugin package you must do so under terms that satisfy it; the source links
above are the corresponding source for the binaries.

## Fonts

- **Spleen 5x8** (`assets/fonts/spleen-5x8.bdf`), copyright Frederic Cambus, BSD 2-Clause
  license: `assets/fonts/Spleen-BSD-2-Clause.txt`.
- **Tiny5** (`assets/fonts/Tiny5.bdf`), copyright The Tiny5 Project Authors, SIL Open Font
  License 1.1: `assets/fonts/Tiny5-OFL.txt`.

## Python packages in the package

- **python-socketio 4.6.1** (`vendor/socketio/`) and **python-engineio 3.14.2** (`vendor/engineio/`),
  copyright Miguel Grinberg, MIT license: the `LICENSE` file in each folder. Unmodified.

## Map data

- **Natural Earth** (the coastlines, borders, lakes, rivers, urban areas and city tour
  in `assets/globe/`, version 5.1.2, built by `tools/build-globe-data.py`): public domain.
  <https://www.naturalearthdata.com/about/terms-of-use/>
- **GeoNames** (`assets/globe/towns.tsv`, the towns that photos are named after; selected and reformatted by `tools/build-town-list.py`): CC BY 4.0,
  <https://creativecommons.org/licenses/by/4.0/>. <https://www.geonames.org/>

## Place search

- Place names typed in the Photo Manager are looked up with **Open-Meteo**'s geocoding service
  (<https://open-meteo.com/en/docs/geocoding-api>), which uses GeoNames data, under the same terms
  as the weather below.

## Weather data

- Live weather comes from **Open-Meteo** (<https://open-meteo.com/>), whose data is licensed
  CC BY 4.0. Use of the free service is subject to their terms; see their site for the limits on
  commercial use.

## Software installed on the player (not part of the package)

The installer fetches these from their own sources; they are not bundled:

| Package | License |
|---|---|
| Pillow (Debian `python3-pil`) | HPND |
| requests | Apache-2.0 |
| six | MIT |
| toml | MIT |
| websocket-client (Debian `python3-websocket`) | Apache-2.0 |
| libheif-examples (`heif-convert`, from Debian backports) | MIT; the libheif library it uses is LGPL-3.0 |

## Node modules in the package

The release package includes the plugin's Node dependencies (`node_modules/`), each with its own
license: fs-extra, jsonfile, universalify, imurmurhash and multimap (MIT);
slide and write-file-atomic (ISC); graceful-fs (BlueOak-1.0.0); kew (Apache-2.0); and
**v-conf (GPL-3.0)**, Volumio's configuration library, which Volumio plugins conventionally
depend on. <https://github.com/volumio/v-conf>
