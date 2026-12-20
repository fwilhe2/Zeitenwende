# Zeitenwende — plan (3D globe: clock time vs. sun time)

## Status (2026-12-20)

A first prototype exists, covering M0–M5 in rough form: data pipeline, globe, overlays, inspector, compare chart,
presets, what-ifs, moon, URL state, screenshots. See README.md. Changes from the plan below:
- Full `timezones-with-oceans` dataset (444 zones), not `-now`: "now" merges Madrid, Warsaw and Berlin into one zone, and then
  per-country what-ifs would be impossible.
- NASA Visible Earth is offline, so Blue Marble comes from the Internet Archive's copies (checksums pinned). Black Marble comes from NASA directly.
- Borders are only drawn where two land zones meet. Ocean-zone edges follow territorial waters and looked like a second coastline.
- Rise/set times use sampling plus bisection instead of the NOAA closed form, which handles polar day and night with the same code.
- Camera: own controls (src/controls.ts): grab-the-ground dragging, zoom to the pointer, inertia, pinch, double-click, tilt near the ground (right-drag).
- Known gaps: the zone map is ~5 km/pixel,
  so towns on a border river can fall on the wrong side (places can carry an explicit tz); `Asia/Urumqi` follows tzdata's
  UTC+6, not official Beijing time.

## 0. Decisions (from the Q&A, 2026-12-20)

- **"Real" time = actual (apparent) solar noon**: the moment the sun is highest. The UI also shows the split into
  longitude (city-specific, 4 min per degree) and equation of time (the same for every city on a given day).
- **Data licensing**: ODbL (share-alike) is acceptable. Every source must really be redistributable, and its license and attribution are kept (see §4a).
- **Zoom**: country/city level is enough, so no streaming tiles and no terrain.
- **Audience**: personal use, built as a clean open-source repo (README, licenses, reproducible data build).
- **myengine reuse**: not a goal, so we use the browser stack.
- **DST**: modeled per date. A "what if" toggle covers no DST and any zone override (e.g. Spain on UTC).
- **Historical zone changes**: out of scope.
- **Platform**: browser, three.js + Vite + TypeScript, run locally (`npm run dev`).
- **Never deployed or hosted.** No GitHub Pages, no hosted demo: only the code is published (a German Impressum would be needed for a hosted site).
  CI may build and test, but never deploys.
- **Bodies**: Earth, Sun and Moon. The focus is always Earth. The Moon is a supporting layer (§2, item 8).


## 1. What the tool must make obvious

Three separate effects people mix up:

| Effect | Driven by | Example |
|---|---|---|
| **Solar noon offset** ("how wrong is my clock") | longitude vs. the zone's offset (and DST) | Clock minus mean solar time = `zone_offset − lon/15 h`. Görlitz (15.0°E) ≈ 0 min in CET; Aachen (6.1°E) ≈ +36 min; Madrid (−3.7°E) ≈ +75 min, in summer +135 min. |
| **Day length** | latitude × solar declination (season) | Warsaw 52°N vs. Madrid 40°N: about 7.7 h vs. 9.3 h on 21 Dec, about 16.8 h vs. 15.1 h on 21 Jun. |
| **Equation of time** (apparent vs. mean sun) | Earth's eccentric orbit and axial tilt | ±16 min over the year, the same for everyone. It explains why the earliest sunset isn't on the solstice. |

Sunrise = solar noon − half the day length. So **Spain vs. Poland is not just longitude**:
in December the latitude effect partly cancels the longitude effect (Warsaw's sunrise is only about 50 min earlier than Madrid's),
and in June the two add up (about 2.5 h earlier). The visualization has to show these two parts separately, or it will mislead.
(These are approximate figures for the plan. The implementation checks the math against NOAA.)

## 2. Features (v1)

1. **Globe** with a Google-Earth-like camera (drag the globe under the cursor, zoom toward the cursor, tilt near the ground).
2. **Sun**: sun direction from the date and time (UTC), a lit day side, a **terminator** with civil, nautical and astronomical twilight bands, and city lights on the night side.
3. **Time controls**: date over the year (slider and presets: solstices, equinoxes, DST switch dates), time of day, play/speed, a "now" button.
4. **Timezone overlay** (switchable):
   - zone borders (lines),
   - a **"clock minus sun" heatmap**, computed per fragment as `offset(zone, date) − lon/15`, on a diverging scale (blue: the sun is early on the clock, red: the sun is late),
   - the "ideal" meridians every 15° and the moving **subsolar meridian** (where it is solar noon right now).
5. **Cities**: pins; click for clock time, mean solar time, apparent solar time, sunrise, sunset, solar noon and day length for the selected date.
6. **Compare panel**: 2–4 cities, with sunrise/sunset (clock time) plotted over the whole year, so the DST jumps and the latitude "bowtie" are visible. Presets: *Vigo vs. Białystok*, *Madrid vs. Warsaw*, *Aachen vs. Görlitz*, *Kashgar vs. Shanghai* (one zone, about 3 h of solar difference).
7. Shareable state in the URL hash (camera, date, time, selected cities).
8. **Moon (secondary)**: sublunar point and the Moon's direction, phase, moonrise/moonset for the selected city,
   moonlight lighting the night side by phase. The Sun and Moon are drawn as direction markers, not to scale or distance.
   The Moon math is a low-precision series from Meeus ch. 47 / Schlyter (~1 arcmin, enough here), written by us.

Worked example of what the inspector shows (mean solar noon in CET winter, before the ±16 min equation of time):
Berlin 13.4°E → 12:06, Hamburg 10.0°E → 12:20, Amsterdam 4.9°E → 12:40, Aachen 6.1°E → 12:36, Görlitz 15.0°E → 12:00.
On 3 Nov the sun is about 16 min early for everyone (Berlin ≈ 11:50). In mid-February it is about 14 min late (Berlin ≈ 12:20). In summer, add 1 h for DST.

Not in v1: streaming map tiles, terrain, street-level zoom, historical timezone changes.

## 3. Technology decision

### Recommendation: plain three.js + hand-written code, static site (Vite), no globe framework

Reasons:
- This is mostly **UI, text and charts** (sliders, panels, year plots, labels) around a fairly simple 3D scene: one sphere, two textures and one custom shader. The DOM is good at that; Bevy UI is not.
- The 3D part needs **one custom fragment shader** (day/night, twilight, zone heatmap). In three.js that's a `ShaderMaterial`, about 150 lines.
- Timezone rules come **free from the browser**: `Intl.DateTimeFormat(..., {timeZone})` (or `Temporal` where available) uses the browser's IANA tzdata. That means no tz library and no tzdata to ship or update.
- At Earth scale, f32 precision is about 0.5 m at the surface. That's plenty for a country/city zoom, so we don't need myengine's floating-origin machinery.

Dependencies, all checked:
| Dependency | License | Verdict |
|---|---|---|
| `three` | MIT, no runtime deps | **use**. Pin a version: three breaks its API in minor releases. |
| `vite` | MIT | dev-only build tool, **use** (or none: ES modules + importmap work without a bundler) |
| solar math (NOAA algorithm) | — | **write it ourselves** (~100 lines, tested against the NOAA calculator). `suncalc` (BSD-2) is fine but hasn't been released since ~2015, has no equation-of-time output and no twilight-angle API matching ours. |
| tz offsets | — | **browser `Intl`**, no `luxon`/`moment-timezone`/`date-fns-tz` |
| charts | — | **hand-drawn SVG** (one chart type). d3 would bring a dozen modules for that one chart. |
| globe camera | — | write it ourselves, or **vendor** `GlobeControls` from NASA-AMMOS `3DTilesRendererJS` (Apache-2.0). Don't depend on the whole package. |

### Considered and rejected (as foundations)

- **globe.gl / three-globe** (MIT, by vasturiano): nice demos, including a day/night shader example. But
  three-globe pulls in `d3-array, d3-color, d3-geo, d3-interpolate, d3-scale, d3-scale-chromatic, h3-js, kapsule,
  tinycolor2, three-slippy-map-globe, three-conic-polygon-geometry, three-geojson-geometry, frame-ticker, data-bind-mapper,
  index-array-by, accessor-fn, @tweenjs/tween.js`. `h3-js` (Uber's hex grid, compiled to JS) is dead weight for us.
  It is built around its own `kapsule` component pattern, maintained mostly by one person, and its polygon
  layer tessellates GeoJSON into meshes. With ~400 detailed zone polygons that is heavy, and we would still need
  our own shader for the heatmap. **Use it as a reference, not a base.**
- **CesiumJS** (Apache-2.0): the most "Google Earth" option, with real sun lighting from its clock, a timeline widget and GeoJSON.
  But it's multi-MB, and its defaults call **Cesium ion** (a commercial service with a token): you have to remove the base layer,
  geocoder and terrain to stay offline. Custom per-fragment globe shading is awkward (`globe.material` is limited), and it brings its own
  widget/CSS world. Worth it only if we later want terrain or streamed imagery at street level.
- **MapLibre GL JS v5 globe** (BSD-3): great crisp vector basemap and labels at every zoom. But it has no
  sun lighting and needs a tile source (self-hosting or a third-party service like OpenFreeMap: an external runtime
  dependency). Day/night would be a custom layer anyway.
- **Bevy (myengine/tranquility)**: reuse is low. tranquility is a first-person *walker* engine (flat or round chunked
  terrain, a walker, vehicles). A globe viewed from orbit shares almost nothing with it, apart from the atmosphere/sun setup.
  Costs: about 25 min for a cold build on this laptop, a WebGPU-only web build (still uneven across Linux browsers), and Bevy UI for
  sliders, panels and charts is a lot of work. On the plus side: one language, native app, and a very nice atmosphere.
  **Only pick this if the point is to grow myengine.**
- **Rust tz crates** (`chrono-tz`, `tzf-rs`): fine (MIT, ODbL data in tzf), but only needed on the Bevy path.

## 4. Data (licenses checked)

| Data | Source | License | Note |
|---|---|---|---|
| Zone polygons (IANA ids) | `evansiroky/timezone-boundary-builder`, `timezones-now` (merges zones that have been identical since now → fewer zones) **with oceans** | **ODbL 1.0** (from OSM) | **Not permissive.** Attribution required. Our derived raster/borders are a "derivative database" and must stay ODbL. Keep data and code licensed separately (code MIT/Apache). |
| *Alternative* zone polygons | Natural Earth `ne_10m_time_zones` | public domain | Only offsets, no IANA ids, so **no DST rules**. 2009-era and outdated in places. Rejected unless public-domain-only is a hard rule. |
| Day texture | NASA Blue Marble Next Generation (monthly, so it also shows snow per season) | public domain | 21600×10800 ≈ 1.85 km/px; downsampled to 8k/16k for web |
| Night texture | NASA Black Marble 2016 | public domain | |
| Borders/coastlines, cities | Natural Earth (admin-0 lines, populated places) | public domain | cities: NE has ~7k places with population. GeoNames (CC-BY 4.0) only if NE isn't dense enough. |

### Pipeline (build time, one script, Node/TypeScript, no GDAL or other native tools)
1. Download TBB `timezones-now.geojson` (with oceans) and the NE and NASA files.
2. Our own scanline rasterizer (~100 lines): zone polygons → equirectangular **uint16 zone-id texture** (8192×4096, nearest).
   Write `zones.json` (index → IANA name, e.g. `Europe/Madrid`).
3. Our own Douglas–Peucker simplifies the zone borders → lines for drawing.
4. Textures: use NASA's own ready-made 5400×2700 JPEGs as they are (no image library needed). Bigger ones later if needed.

### At runtime
- When the date changes: for each of ~400 zones, `Intl` gives the UTC offset at that instant → write a 1D float texture.
- Fragment shader: `id = texelFetch(zoneTex, uv)`, `off = texelFetch(offsetTex, id)`, `dev = off − lon/15`, then color by `dev`.
  This also gets DST right per zone and per date with no extra work.
- Sun direction: subsolar point from the NOAA formulas (declination + equation of time) → light vector.

## 4a. Redistribution checklist (enforced, not best effort)

- `DATA-LICENSES.md` lists each dataset: source URL, version/release tag, download date, SHA-256, license, required
  attribution text, and what we derived from it.
- `licenses/` holds the full license texts we depend on: ODbL 1.0 (+ DbCL 1.0 for contents), the TBB code license (MIT),
  the three.js MIT license. They are also served by the app (an "About / licenses" panel).
- **ODbL obligations** for the zone data (from OpenStreetMap via timezone-boundary-builder):
  - The derived files (zone-id raster, `zones.json`, simplified border lines) are a *derivative database*. They are released
    under ODbL, committed as plain files in `public/data/`, and fully reproducible by `tools/build-data`. Both of those count as offering them.
  - The rendered globe is a *produced work*: a visible attribution "Time zone boundaries © OpenStreetMap contributors,
    timezone-boundary-builder, ODbL", with links, always on screen (corner) and in the README. This applies to anyone who runs or hosts the app.
  - The code stays MIT (or MIT/Apache-2.0). The ODbL does not reach the code. Data files live in `data/` with their own LICENSE.
- **NASA** (Blue Marble NG, Black Marble): US-government works, public domain. Credit is requested, and we give it.
  We don't use the NASA insignia or logo. The exact product pages are recorded in DATA-LICENSES.md.
- **Natural Earth**: public domain. Credit is given anyway.
- **IANA tz names/rules**: public domain. They come from the browser at runtime; nothing is shipped.
- CI check: the build fails if a file in `public/data/` has no entry in DATA-LICENSES.md.
- Raw downloads are not committed (cached in `.cache/`, gitignored). `tools/build-data` downloads them, checks them against pinned checksums, and regenerates the outputs.
  Derived outputs (a few MB) **are** committed, so a clone runs without the download.

## 5. Milestones

- **M0 – data**: pipeline script, licenses and attribution file (`DATA-LICENSES.md`), zone-id texture + zones.json.
- **M1 – globe**: sphere, Blue/Black Marble, camera, sun from date/time, terminator + twilight, time controls.
- **M2 – zones**: border lines, deviation heatmap, DST from `Intl`, 15° meridians, subsolar meridian, legend.
- **M3 – cities**: pins and labels (fewer when zoomed out), inspector panel with clock/mean/apparent solar time, sunrise/sunset.
- **M4 – compare**: year chart for 2–4 cities, presets (Spain/Poland, Aachen/Görlitz, Kashgar/Shanghai), URL state.
- **M5 – moon**: Moon position, phase, rise/set, moonlit night side.
- **M6 – polish**: performance on the small Radeon, screenshot tests, README with pictures. No deploy.

### Checks
- Solar math unit tests against NOAA calculator values for ~10 cities and dates (within 1 min).
- Zone lookup tests: sample points (Madrid, Warsaw, Kashgar, Arizona vs. Navajo Nation, Lord Howe at +10:30/+11) → the expected IANA id and offset.
- Visual: headless screenshots (Playwright) at the preset views.
