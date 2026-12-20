// Places to label, search and compare: Natural Earth's populated places plus a few towns
// it leaves out that the comparisons need. Coordinates of the extras are town centres.

export interface Place {
  name: string;
  country: string;
  region: string;
  lat: number;
  lon: number;
  population: number;
  /** Set where the zone map is too coarse to be sure (towns on a border river). */
  tz?: string;
}

const EXTRAS: Place[] = [
  { name: "Aachen", country: "Germany", region: "North Rhine-Westphalia", lat: 50.7753, lon: 6.0839, population: 249_000, tz: "Europe/Berlin" },
  { name: "Görlitz", country: "Germany", region: "Saxony", lat: 51.1528, lon: 14.9872, population: 56_000, tz: "Europe/Berlin" },
  { name: "Frankfurt (Oder)", country: "Germany", region: "Brandenburg", lat: 52.3471, lon: 14.5506, population: 57_000, tz: "Europe/Berlin" },
  { name: "Saarbrücken", country: "Germany", region: "Saarland", lat: 49.2402, lon: 6.9969, population: 180_000, tz: "Europe/Berlin" },
  { name: "A Coruña", country: "Spain", region: "Galicia", lat: 43.3623, lon: -8.4115, population: 247_000, tz: "Europe/Madrid" },
];

export interface PlacesFile {
  rows: [string, string, string, number, number, number, number][];
  attribution: string;
}

export function parsePlaces(file: PlacesFile): Place[] {
  const list: Place[] = file.rows.map(([name, country, region, lat, lon, population]) => ({ name, country, region, lat, lon, population }));
  const have = new Set(list.map((p) => `${p.name}|${p.country}`));
  for (const e of EXTRAS) if (!have.has(`${e.name}|${e.country}`)) list.push(e);
  return list.sort((a, b) => b.population - a.population);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function searchPlaces(places: Place[], query: string, limit = 8): Place[] {
  const q = fold(query.trim());
  if (!q) return [];
  const starts: Place[] = [], contains: Place[] = [];
  for (const p of places) {
    const n = fold(p.name);
    if (n.startsWith(q)) starts.push(p);
    else if (n.includes(q)) contains.push(p);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

export function findPlace(places: Place[], name: string, country?: string): Place | undefined {
  const n = fold(name);
  return places.find((p) => fold(p.name) === n && (!country || p.country === country));
}

/** Great-circle distance in km. */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function nearestPlace(places: Place[], lat: number, lon: number, maxKm: number): Place | undefined {
  let best: Place | undefined, bestD = maxKm;
  for (const p of places) {
    if (Math.abs(p.lat - lat) > 2) continue;
    const d = distanceKm(lat, lon, p.lat, p.lon);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}
