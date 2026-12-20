# Data sources and licenses

The code is MIT-licensed (`LICENSE`). The data is not part of that license: each source keeps its own,
listed here. Exact download URLs and SHA-256 checksums are pinned in `tools/sources.json`;
`npm run data` downloads them (cached in `.cache/`, not committed), checks them and rebuilds everything below.

| Output (served from `public/`) | Committed | Built from | License | Attribution |
|---|---|---|---|---|
| `data/zones/zone-ids.png`, `data/zones/zones.json`, `data/zones/borders.json` | yes | timezone-boundary-builder 2026f, `timezones-with-oceans.geojson.zip` | **ODbL 1.0** (contents: DbCL 1.0), share-alike | "Time zone boundaries: timezone-boundary-builder (Evan Siroky), data © OpenStreetMap contributors, ODbL 1.0" |
| `data/places/places.json` | yes | Natural Earth 1:10m Populated Places (simple), v5.1.2 | public domain | "Places: Natural Earth" (not required, given anyway) |
| `data/textures/bluemarble-01.jpg` … `-12.jpg` | no (downloaded) | NASA Blue Marble Next Generation w/ Topography and Bathymetry, 2004 monthly, 5400×2700 | public domain (NASA) | "NASA Earth Observatory, Blue Marble Next Generation (Reto Stöckli)" (requested by NASA) |
| `data/textures/blackmarble.jpg` | no (downloaded) | NASA Earth at Night / Black Marble 2016, color, 13500×6750 | public domain (NASA) | "NASA Earth Observatory, Black Marble 2016" (requested by NASA) |
| `licenses/ODbL-1.0.txt`, `licenses/DbCL-1.0.txt` | yes | SPDX license list, Open Data Commons | license texts | — |
| `licenses/three.js-MIT.txt` | yes | `node_modules/three/LICENSE` | MIT | — |

Not shipped at all: time zone *rules*. They come from the IANA tz database built into the browser (`Intl`),
which is public domain.

## Notes per source

### timezone-boundary-builder (ODbL)

- Source: <https://github.com/evansiroky/timezone-boundary-builder>, release `2026f`. Its code is MIT; its output data is ODbL
  because it is derived from OpenStreetMap.
- What we derive: a zone-id raster (8192×4096, equirectangular), the list of tzids, and simplified borders between land zones.
  These are a *derivative database* and are therefore released under the ODbL too, see `public/data/zones/LICENSE.md`.
  They are offered as plain files in this repository and can be regenerated with `npm run data`.
- The rendered globe is a *produced work*: the app always shows the attribution in the corner, with links to OpenStreetMap's
  copyright page and the ODbL, and lists it in "About & licenses". Anyone who runs or hosts this app keeps that notice.

### Crimea and the tz database

The tz database's zone `Europe/Simferopol` follows the clocks in use, which run on Moscow time since the Russian occupation in
2014; the tz database records clock practice and takes no position on borders. Crimea is Ukraine, and by Ukrainian law it keeps
Kyiv time: the app shows that by default (`LEGAL_TIME` in `src/tz.ts`) and does not draw the Crimea – mainland zone border.
The clocks in use can be shown instead (Layers → Crimea) for comparing them with the sun.

### Natural Earth (public domain)

- <https://www.naturalearthdata.com/about/terms-of-use/>: "All versions of Natural Earth raster + vector map data found on this
  website are in the public domain." Pinned to tag `v5.1.2` of <https://github.com/nvkelso/natural-earth-vector>.
- Corrections made in `tools/build-data.ts`: Natural Earth 5.1.2 lists Crimea (Sevastopol, Simferopol, Kerch, …) under Russia,
  its de facto view; here **Crimea is Ukraine**, so those places are listed under Ukraine. Kherson is listed in region "Crimea";
  it is in Kherson Oblast.
- `src/places.ts` adds five towns Natural Earth leaves out (Aachen, Görlitz, …). Their coordinates are facts, not licensed data.

### NASA imagery (public domain)

- NASA images are generally not subject to copyright in the United States (<https://www.nasa.gov/nasa-brand-center/images-and-media/>).
  NASA asks for credit, which the app gives. No NASA logo or insignia is used, and nothing suggests NASA endorses this project.
- Blue Marble: NASA's Visible Earth site has been offline since 2025 (it redirects to science.nasa.gov, which no longer serves these files).
  We download the Internet Archive's copies of the original files (`archive.org/details/VE-IMG-7100` … `7111`, mirrored from
  Visible Earth with its titles and descriptions). Checksums are pinned.
- Black Marble 2016 is downloaded from NASA directly (`assets.science.nasa.gov`, linked from
  <https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/>).

### Places added by hand (`src/places.ts`)

A few towns Natural Earth lacks, placed from their public coordinates, and one point taken from OpenStreetMap: the car park in
Dortmund-Körne that 7.5°E crosses (ways 33882174 and 38548220, © OpenStreetMap contributors, ODbL). A single coordinate is not a
substantial part of the database; it is credited anyway, and the app's attribution line already names OpenStreetMap.

## Screenshots and animations in `docs/media/`

Rendered by `npm run media` from the app and the data above, for the README:
`media/overview.png`, `media/spain-poland.png`, `media/germany.png`, `media/china-utc-offsets.png`,
`media/sunrise-spain-poland.gif`, `media/day.gif`, `media/year.gif`.

- They are *produced works* of the time zone database (ODbL 4.3): each picture shows the app's attribution line
  ("Time zones: timezone-boundary-builder, © OpenStreetMap contributors, ODbL"), and this notice repeats it:
  **Contains information from timezone-boundary-builder, © OpenStreetMap contributors, available under the
  [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).** A produced work does not itself fall under the ODbL.
- Earth imagery in them: NASA Blue Marble and Black Marble (public domain, credit: NASA). Place names: Natural Earth (public domain).
- The pictures themselves: MIT, like the code.

## Adding data

Add the source to `tools/sources.json` (run `npm run data -- --pin` once to record its checksum), process it in
`tools/build-data.ts`, and add a row to the table above. `npm test` fails if a file under `public/data/` or `public/licenses/`
is not named here.
