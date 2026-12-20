// Builds everything in public/data from the sources pinned in tools/sources.json.
//
//   npm run data            download (cached in .cache/), verify checksums, build
//   npm run data -- --pin   record the checksums of what was downloaded (new or changed sources)
//
// Outputs:
//   public/data/zones/zone-ids.png   equirectangular zone ids (R = low byte, G = high byte), committed, ODbL
//   public/data/zones/zones.json     id -> IANA tzid, committed, ODbL
//   public/data/zones/borders.json   simplified borders between land zones (with the zones on both sides), committed, ODbL
//   public/data/places/places.json   Natural Earth populated places, committed, public domain
//   public/data/textures/*.jpg       NASA images, copied as they are, not committed (public domain)
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rasterizePolygon, simplify, type Polygon } from "./lib/geo.ts";
import { encodePngRgb } from "./lib/png.ts";
import { listZip, readZipEntry } from "./lib/zip.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cacheDir = join(root, ".cache");
const outDir = join(root, "public", "data");
const manifestPath = join(root, "tools", "sources.json");

interface Source {
  id: string;
  file: string;
  url: string;
  title: string;
  homepage: string;
  license: string;
  attribution: string;
  original?: string;
  sha256: string | null;
}

export const ZONE_WIDTH = 8192;
export const ZONE_HEIGHT = 4096;
/** Border simplification tolerance in degrees (~2 km); borders are for zooms down to a country. */
const BORDER_TOLERANCE = 0.02;

async function fetchCached(src: Source): Promise<Buffer> {
  const path = join(cacheDir, src.file);
  if (!existsSync(path)) {
    console.log(`download ${src.url}`);
    const res = await fetch(src.url, { redirect: "follow" });
    if (!res.ok) throw new Error(`${src.url}: HTTP ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(path);
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

type Geometry =
  | { type: "Polygon"; coordinates: Polygon }
  | { type: "MultiPolygon"; coordinates: Polygon[] };
interface Feature { properties: { tzid: string }; geometry: Geometry }

function polygonsOf(g: Geometry): Polygon[] {
  return g.type === "Polygon" ? [g.coordinates] : g.coordinates;
}

function buildZones(zip: Buffer, src: Source): void {
  console.log(`zip entries: ${listZip(zip).join(", ")}`);
  const json = readZipEntry(zip, ".json");
  console.log(`geojson: ${(json.length / 1e6).toFixed(0)} MB`);
  const features = (JSON.parse(json.toString("utf8")) as { features: Feature[] }).features;

  // Ids are 1-based in sorted tzid order; 0 means "no zone" (should not occur with oceans).
  const tzids = features.map((f) => f.properties.tzid).sort();
  if (new Set(tzids).size !== tzids.length) throw new Error("duplicate tzid in source");
  if (tzids.length > 0xffff) throw new Error("too many zones for 16-bit ids");
  const idOf = new Map(tzids.map((tz, i) => [tz, i + 1]));

  const ids = new Uint16Array(ZONE_WIDTH * ZONE_HEIGHT);
  for (const f of features) {
    const id = idOf.get(f.properties.tzid)!;
    for (const poly of polygonsOf(f.geometry)) rasterizePolygon(poly, id, ids, ZONE_WIDTH, ZONE_HEIGHT);
  }
  const lines = landBorders(features, idOf, ids, tzids);
  let empty = 0;
  for (const v of ids) if (v === 0) empty++;
  console.log(`zones: ${tzids.length}, unassigned pixels: ${empty} of ${ids.length}`);

  const rgb = new Uint8Array(ids.length * 3);
  for (let i = 0; i < ids.length; i++) {
    rgb[i * 3] = ids[i]! & 0xff;
    rgb[i * 3 + 1] = ids[i]! >> 8;
  }
  const zonesDir = join(outDir, "zones");
  mkdirSync(zonesDir, { recursive: true });
  const png = encodePngRgb(ZONE_WIDTH, ZONE_HEIGHT, rgb);
  writeFileSync(join(zonesDir, "zone-ids.png"), png);
  const meta = {
    license: "ODbL-1.0",
    attribution: src.attribution,
    source: src.url,
    width: ZONE_WIDTH,
    height: ZONE_HEIGHT,
    encoding: "id = R + 256 * G; 0 = none; tzids[id - 1]",
    tzids,
  };
  writeFileSync(join(zonesDir, "zones.json"), JSON.stringify(meta, null, 1) + "\n");
  const borders = { license: "ODbL-1.0", attribution: src.attribution, tolerance: BORDER_TOLERANCE, lines };
  writeFileSync(join(zonesDir, "borders.json"), JSON.stringify(borders));
  const points = lines.reduce((n, l) => n + l.coords.length / 2, 0);
  console.log(`zone-ids.png ${(png.length / 1e6).toFixed(1)} MB, borders: ${lines.length} polylines, ${points} points`);
}

interface PlaceFeature {
  properties: { name: string; adm0name: string; adm1name: string | null; latitude: number; longitude: number; pop_max: number; scalerank: number };
}

/**
 * Corrections to Natural Earth's country of a place, by its first-level region. Natural Earth
 * 5.1.2 lists Crimea under Russia (its de facto view); in this project Crimea is Ukraine.
 * Documented in DATA-LICENSES.md.
 */
const COUNTRY_BY_REGION: Record<string, { from: string; to: string }> = {
  Crimea: { from: "Russia", to: "Ukraine" },
  Sevastopol: { from: "Russia", to: "Ukraine" },
};

/** Plain errors in Natural Earth 5.1.2: region of a place, by "name|country". */
const REGION_FIXES: Record<string, string> = {
  "Kherson|Ukraine": "Kherson", // the city is in Kherson Oblast, not Crimea
};

function region(p: PlaceFeature["properties"]): string {
  return REGION_FIXES[`${p.name}|${p.adm0name}`] ?? p.adm1name ?? "";
}

function country(p: PlaceFeature["properties"]): string {
  const fix = p.adm1name ? COUNTRY_BY_REGION[p.adm1name] : undefined;
  return fix && p.adm0name === fix.from ? fix.to : p.adm0name;
}

/** A compact place list: [name, country, region, lat, lon, population, scalerank], largest first. */
function buildPlaces(buf: Buffer, src: Source): void {
  const features = (JSON.parse(buf.toString("utf8")) as { features: PlaceFeature[] }).features;
  const rows = features
    .map(({ properties: p }) => [p.name, country(p), region(p), round4(p.latitude), round4(p.longitude), p.pop_max, p.scalerank] as const)
    .sort((a, b) => b[5] - a[5]);
  const dir = join(outDir, "places");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "places.json"), JSON.stringify({
    license: src.license, attribution: src.attribution, source: src.url,
    fields: ["name", "country", "region", "lat", "lon", "population", "scalerank"], rows,
  }));
  console.log(`places: ${rows.length}`);
}

function round4(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}

/**
 * Zone borders worth drawing: where two land zones meet. Each simplified ring segment is kept
 * only if the zone map just to either side of its midpoint holds two different land zones; the
 * edges against ocean zones (Etc/GMT±n) follow territorial waters, not anything one can see.
 * Each border comes from both neighbours' rings, so only the side with the smaller id keeps it.
 * Output: open polylines [lon, lat, lon, lat, …] in hundredths of a degree.
 */
function landBorders(features: Feature[], idOf: Map<string, number>, ids: Uint16Array, tzids: string[]): { tz: number; other: number; coords: number[] }[] {
  const isLand = (id: number) => id > 0 && !tzids[id - 1]!.startsWith("Etc/");
  const at = (lon: number, lat: number) => {
    const x = Math.min(ZONE_WIDTH - 1, Math.max(0, Math.floor(((lon + 180) / 360) * ZONE_WIDTH)));
    const y = Math.min(ZONE_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * ZONE_HEIGHT)));
    return ids[y * ZONE_WIDTH + x]!;
  };
  const probe = (2 * 360) / ZONE_WIDTH; // two pixels
  const out: { tz: number; other: number; coords: number[] }[] = [];
  for (const f of features) {
    const id = idOf.get(f.properties.tzid)!;
    if (!isLand(id)) continue;
    for (const poly of polygonsOf(f.geometry)) {
      for (const ring of poly) {
        const simple = simplify(ring, BORDER_TOLERANCE);
        let current: number[] = [];
        let currentOther = 0;
        const flush = () => {
          if (current.length >= 4) out.push({ tz: id, other: currentOther, coords: current });
          current = [];
        };
        for (let i = 0; i + 1 < simple.length; i++) {
          const [ax, ay] = simple[i] as [number, number];
          const [bx, by] = simple[i + 1] as [number, number];
          const mx = (ax + bx) / 2, my = (ay + by) / 2;
          const len = Math.hypot(bx - ax, by - ay) || 1;
          const nx = (-(by - ay) / len) * probe, ny = ((bx - ax) / len) * probe;
          const left = at(mx + nx, my + ny), right = at(mx - nx, my - ny);
          const other = left === id ? right : right === id ? left : left;
          const keep = isLand(left) && isLand(right) && left !== right && (left === id || right === id) && id < other;
          if (keep && other !== currentOther) flush(); // one line per pair of zones
          if (keep) {
            currentOther = other;
            if (current.length === 0) current.push(round2(ax), round2(ay));
            current.push(round2(bx), round2(by));
          } else flush();
        }
        flush();
      }
    }
  }
  return out;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

async function main(): Promise<void> {
  const pin = process.argv.includes("--pin");
  const sources = JSON.parse(readFileSync(manifestPath, "utf8")) as Source[];
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(join(outDir, "textures"), { recursive: true });

  let changed = false;
  for (const src of sources) {
    const buf = await fetchCached(src);
    const hash = sha256(buf);
    if (src.sha256 !== hash) {
      if (!pin) {
        throw new Error(`${src.id}: checksum ${hash} does not match pinned ${src.sha256}` +
          ` (delete .cache/${src.file} to download again, or run with --pin after checking the new file)`);
      }
      console.log(`pin ${src.id} ${hash}`);
      src.sha256 = hash;
      changed = true;
    }
    if (src.id === "tbb") buildZones(buf, src);
    else if (src.id === "ne-places") buildPlaces(buf, src);
    else copyFileSync(join(cacheDir, src.file), join(outDir, "textures", textureName(src)));
  }
  if (changed) writeFileSync(manifestPath, JSON.stringify(sources, null, 2) + "\n");
}

function textureName(src: Source): string {
  return `${src.id}.jpg`;
}

await main();
