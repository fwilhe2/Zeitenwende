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
  /** A story about the place, shown in the inspector, with where it comes from. */
  note?: { text: string; link: { href: string; label: string } };
}

const EXTRAS: Place[] = [
  { name: "Aachen", country: "Germany", region: "North Rhine-Westphalia", lat: 50.7753, lon: 6.0839, population: 249_000, tz: "Europe/Berlin" },
  { name: "Görlitz", country: "Germany", region: "Saxony", lat: 51.1528, lon: 14.9872, population: 56_000, tz: "Europe/Berlin" },
  { name: "Frankfurt (Oder)", country: "Germany", region: "Brandenburg", lat: 52.3471, lon: 14.5506, population: 57_000, tz: "Europe/Berlin" },
  { name: "Saarbrücken", country: "Germany", region: "Saarland", lat: 49.2402, lon: 6.9969, population: 180_000, tz: "Europe/Berlin" },
  { name: "A Coruña", country: "Spain", region: "Galicia", lat: 43.3623, lon: -8.4115, population: 247_000, tz: "Europe/Madrid" },
  {
    // A supermarket car park in Körne (Im Defdahl), which 7.5°E crosses: OpenStreetMap ways 33882174 and 38548220.
    name: "Parkplatz 7.5°E (Dortmund)", country: "Germany", region: "Dortmund-Körne, North Rhine-Westphalia",
    lat: 51.5077, lon: 7.5, population: 0, tz: "Europe/Berlin",
    note: {
      text: "Arjen Lubach's joke: if zones followed the sun, the 7.5°E line between UTC±0 and UTC+1 would cut Dortmund in two, "
        + "and even a car park. Pay for an hour, move your car a little to the west, and you have another hour. "
        + "This car park lies on that line (the one on TV may be another). Across its 70 m the sun's time changes by a quarter of a second, "
        + "and the clock on CET runs exactly 30 minutes ahead of the mean sun: the edge between two bands of Hours off the sun.",
      link: { href: "https://www.youtube.com/watch?v=PCA_VyXCPok", label: "Zondag met Lubach: Wintertijd (VPRO, 2018)" },
    },
  },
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
