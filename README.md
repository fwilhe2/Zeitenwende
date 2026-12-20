# Zeitenwende 🌍

A 3D globe that shows how far clock time is from sun time, anywhere, on any date.
("Zeitenwende": a turning point in time, here literally the turning of the clock against the sun.)

Spain and Poland share one time zone, but on 21 December the sun is highest at 13:12 on Madrid's
clocks and at 11:34 on Warsaw's. Görlitz sits on 15°E, the meridian of Central European Time,
so its clock matches the sun. Aachen, 9° further west, sees solar noon 36 minutes later. This app makes
those differences visible and explains each one.

It runs locally in the browser. It is not hosted anywhere.

![Sunrise on 21 June: Vigo, Madrid, Warsaw and Białystok all read the same clock time, but the sun reaches Poland more than two hours earlier](docs/media/sunrise-spain-poland.gif)

*Sunrise on the June solstice in Day & night mode. All four places show the same clock time, but the sun rises at 04:00 in Białystok and at 06:58 in Vigo.*

| A day | A year at 05:00 UTC |
| --- | --- |
| ![The day and night halves of the Earth turning through 21 June](docs/media/day.gif) | ![Europe at 05:00 UTC every two weeks through 2026: the sunrise line swings with the seasons, snow comes and goes](docs/media/year.gif) |

![Spain and Poland compared: the clock runs 2 h 37 min ahead of the sun in Vigo, 29 minutes in Białystok](docs/media/spain-poland.png)

<details>
<summary>More screenshots</summary>

**Germany, March equinox**: one zone, yet solar noon is 12:07 in Görlitz and 12:43 in Aachen.

![Germany with Aachen, Hamburg, Berlin, Görlitz and Amsterdam compared](docs/media/germany.png)

**China, one zone across 60° of longitude**, with the UTC offsets overlay.

![China in the UTC offsets overlay, Kashgar, Lhasa and Shanghai compared](docs/media/china-utc-offsets.png)

**The default view**: clock minus sun. Red means the clock runs ahead of the sun.

![The globe over Europe with the clock-minus-sun overlay](docs/media/overview.png)

</details>

Pictures: time zones from timezone-boundary-builder, © OpenStreetMap contributors, ODbL; imagery NASA; places Natural Earth.
See [DATA-LICENSES.md](DATA-LICENSES.md#screenshots-and-animations-in-docsmedia).

## What it shows

- **The globe**: NASA's Blue Marble for the season (monthly images, blended), city lights at night, the
  terminator, and lines for sunrise/sunset and civil, nautical and astronomical twilight, all for the chosen instant.
  Dashed lines show where the sunrise/sunset line will be 1, 2 and 3 hours later, labelled where they cross the latitude in view.
- **Day & night** (button at the top): just light and dark. Overlay and lines are hidden, and the globe shows day, civil,
  nautical and astronomical twilight, and night as clear steps of brightness, plus a marker where the sun is overhead.
  Press it again to get your layers back.
- **Clock minus sun** (default overlay): for every point on land, how far the local clock runs ahead of
  (red) or behind (blue) the actual sun, with contours every 30 minutes. Zones come from OpenStreetMap
  via timezone-boundary-builder. Offsets, including daylight saving time on the chosen date, come from your
  browser's tz database.
- **Hours off the sun** overlay: is a place in the right zone? Clear steps: green where the clock is within 30 minutes of
  the mean sun, then +1 h, +2 h, +3 h ahead (yellow to red) or behind (blue). The Netherlands, at 5°E, belongs in UTC±0 by the sun:
  on CET it is 1 h off, on summer time (CEST) 2 h. Switch daylight saving time under What if to compare. The inspector says which
  zone the sun gives a place and how far its clock is off in standard and in summer time.
- **UTC offsets** overlay: the zone patchwork itself.
- **Lines**: the ideal 15° zone meridians, the meridian where it is solar noon right now (yellow) and
  midnight (blue), equator, tropics, polar circles.
- **Inspector** (click anywhere or search a place): clock time, actual and mean solar time, and *why*
  they differ, split into distance from the zone's meridian (4 min per degree), daylight saving time, and
  the equation of time (the sun runs up to 16 min early or 14 min late over the year, the same for everyone).
  Also sunrise, solar noon, sunset, day length, twilight, moonrise/moonset and moon phase.
- **Compare** (pin up to six places): a table, plus a chart of sunrise, solar noon and sunset over the whole
  year on each place's clock. Presets: Spain ↔ Poland, Germany, China (one zone, 60° wide), Argentina.
- **Crimea is Ukraine**: it is shown on Ukraine's legal time (Kyiv), and its places are listed under Ukraine. The tz database's
  Europe/Simferopol records the Moscow time that clocks there have run on since the 2014 occupation; that can be shown instead (Layers).
- **What if**: daylight saving time as legislated, never, or all year (permanent summer time, as debated in the EU),
  or any zone on another offset (e.g. Spain on UTC).
- **Time**: date and time sliders, play at real time up to a week per second ("same time" modes step whole days,
  so the terminator turns with the seasons instead of spinning). Keys: space plays/pauses, ←/→ steps 15 min, with Shift one day.
- **Moving around**: drag the globe and the place you grabbed stays under the pointer (north stays up), flick it to let it spin
  out, scroll to zoom toward the pointer, double-click to zoom in on a place, pinch on touch screens. Close to the ground,
  right-drag (or Ctrl/Shift+drag) up to tilt the view toward the horizon.
- The URL keeps the view, time, selection, pins and what-ifs, so a link reproduces the view.

## Run

Needs Node 22.18 or newer (TypeScript runs directly in Node).

```sh
npm install
npm run data      # once: downloads ~100 MB of sources into .cache/, checks them, builds public/data
npm run dev       # http://localhost:5173
```

The zone and place data are committed, so the app starts without `npm run data`, but it has no
Earth imagery until that has run (the NASA images are downloaded, not committed).

```sh
npm test          # astronomy against published tables, zone lookups, offsets, camera math, license coverage
npm run test:e2e  # starts Vite, drives the app in Chromium (software WebGL): dragging, zooming, clicking
npm run test:e2e:firefox  # the same in Firefox
npm run typecheck
npm run build     # static files in dist/, for any local file server
npm run shots     # with `npm run dev` running: clicks through the app and saves screenshots to shots/
npm run media     # renders the README's pictures into docs/media/ (needs npm run data and ffmpeg)
```

## How it works

- `src/astro.ts`: Sun (NOAA/Meeus: declination, equation of time, subsolar point) and Moon (main terms of
  Meeus ch. 47). Rise/set times by sampling altitude every 10 minutes and bisecting, which also handles polar day and night.
  Tested against published sunrise tables (±2 min) and Meeus' worked example.
- `src/tz.ts`: UTC offsets from `Intl.DateTimeFormat` (the browser's IANA tz database) plus what-if overrides.
- `tools/build-data.ts`: rasterises timezone-boundary-builder's polygons into an 8192×4096 zone-id PNG
  (16-bit ids in R and G), keeps borders where two land zones meet, and compacts Natural Earth's places.
  Plain TypeScript with no native tools, including its own zip reader, PNG encoder and scanline rasteriser.
- `src/controls.ts`: the view is a point on the ground, a range and a tilt (the camera sits south of the point, looking north).
  A drag turns the whole rig about the Earth's centre by the rotation that brings the grabbed point back under the pointer (iterated,
  since keeping north ahead removes the roll). Zooming changes the range and then does the same for the point under the pointer.
- `src/globe.ts`: three.js. One fragment shader looks up the zone id per pixel, then the zone's current offset
  in a small table, and computes `offset − longitude/15 − equation of time`. Day/night, twilight lines and the
  grid are drawn in the same shader. Renders only when something changes.
- Dependencies: `three` at runtime. Development: TypeScript, Vite, Node types, `playwright-core` (tests and screenshots), and ffmpeg (a system tool, only for `npm run media`).

## There is no "winter time"

People talk about "winter time" and "summer time" (Winterzeit and Sommerzeit, wintertijd and zomertijd) as if they were two equal
settings of the clock. They are not. In Central Europe there is one time, **CET (UTC+1)**, and one deviation from it, **CEST (UTC+2)**.

- **The law says so.** In Germany, § 4 of the Einheiten- und Zeitgesetz makes Central European Time the legal time. Summer time is the legal
  time only "for the period of its introduction". § 5 allows the government to introduce it, for a period between 1 March and 31 October,
  and the Sommerzeitverordnung has done so since 2002, "for an indefinite period". The law knows Central European Time and Central
  European Summer Time, and the EU directive (2000/84/EC) regulates only the "summer-time period".
- **The names say so.** The tz database calls it CET and CEST: the S is for summer. There is no CEWT.
- **The sun says so.** CET is the mean solar time of 15°E, a real meridian through Görlitz. CEST is the sun time of 30°E, the meridian of
  St. Petersburg, Kyiv and Istanbul. Neither fits Amsterdam or Madrid, but CET fits the middle of the zone, from 7.5°E to 22.5°E,
  while CEST fits only its eastern edge (Białystok, 23°E, is 29 minutes off on CEST).
- **The calendar hides it.** The deviation is the clock most of the year: in 2026, summer time runs from 29 March to 25 October, 210 of
  365 days (57.5 %). So "normal" feels like the exception, and that is how permanent summer time comes to sound like keeping things as they are.

"Winter time" is standard time, the clock without the extra hour, and calling it "normal time" (normale tijd, Normalzeit) keeps that
clear. "Choosing between summer and winter time" really means choosing whether to keep the deviation. In this app:
*Daylight saving* under What if, set to *never* or *all year*, with *Hours off the sun* to see the difference.

## Show notes

**[Zondag met Lubach: "Wintertijd"](https://www.youtube.com/watch?v=PCA_VyXCPok)** (VPRO, October 2018, Dutch, 16 min):
when the EU wanted to stop changing the clocks, Arjen Lubach explained why permanent summer time would be a bad idea for the
Netherlands. Much of it can be checked in this app:

- **Every town its own noon.** Before the railways, Zwolle's clocks ran about 5 minutes ahead of Amsterdam's. By longitude it is 4.8 minutes:
  search both and compare their mean solar time.
- **The Netherlands once had a sun-fitting zone.** "Amsterdam Time", UTC+0:19:32, became the law nationwide in 1909, rounded to
  UTC+0:20 in 1937. The German occupation brought Berlin time in 1940, and the clocks stayed on summer time through the winters until
  November 1942.
- **40 minutes off, or 1 h 40.** Amsterdam's clock runs 40 minutes ahead of its sun on CET, and 1 h 40 min on CEST. At 12:00 CEST the sun
  is highest over St. Petersburg and Istanbul. Turn on *Hours off the sun* and switch *Daylight saving* under What if.
- **Sunrise at ten to ten.** With summer time all year, the sun would rise in Amsterdam at 09:48 on 21 December (08:48 on CET).
- **The Dortmund Parkplatz.** If zones followed the sun, the 7.5°E line would split Dortmund between UTC±0 and UTC+1, and even a car park.
  Pay for an hour, move your car a few metres west, and you have another hour. Search "Parkplatz": a car park in Dortmund-Körne that
  the line crosses (not necessarily the one shown on TV). Across its 70 m the sun's time changes by a quarter of a second.
- **Who answered the EU.** Of the 4.6 million replies to the EU's 2018 consultation, about two thirds came from Germany.
- **Why it matters.** The body clock runs a little longer than 24 hours and is reset by morning light, which a later sunrise takes away.

## Licenses

Code: MIT (`LICENSE`). Data: see [DATA-LICENSES.md](DATA-LICENSES.md). In short:

- Time zone boundaries: timezone-boundary-builder (Evan Siroky), data © OpenStreetMap contributors, **ODbL 1.0**. The derived files in
  `public/data/zones/` are ODbL too (share-alike), see `public/data/zones/LICENSE.md`.
- Earth imagery: NASA Blue Marble Next Generation (Reto Stöckli) and Black Marble 2016, public domain.
- Places: Natural Earth, public domain.
