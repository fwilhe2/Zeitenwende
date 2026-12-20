// Polygon rasterization onto an equirectangular grid, and line simplification.
// Coordinates are [lon, lat] in degrees (GeoJSON order).

export type Ring = number[][];
export type Polygon = Ring[]; // outer ring first, then holes

/**
 * Fill a polygon (even-odd over all its rings) into `ids` with value `id`.
 * Grid: `width` x `height`, row 0 at lat +90, column 0 at lon -180; a pixel is
 * inside if its centre is.
 */
export function rasterizePolygon(poly: Polygon, id: number, ids: Uint16Array, width: number, height: number): void {
  const toX = (lon: number) => ((lon + 180) / 360) * width; // pixel units, centres at i + 0.5
  const toY = (lat: number) => ((90 - lat) / 180) * height;
  // Row -> x crossings of the row's centre line.
  const rows = new Map<number, number[]>();
  for (const ring of poly) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i]!, b = ring[(i + 1) % n]!;
      const ax = toX(a[0]!), ay = toY(a[1]!), bx = toX(b[0]!), by = toY(b[1]!);
      if (ay === by) continue;
      const [y0, y1] = ay < by ? [ay, by] : [by, ay];
      // Rows whose centre y = r + 0.5 lies in [y0, y1): half-open, so shared vertices count once.
      const rFirst = Math.max(0, Math.ceil(y0 - 0.5));
      const rLast = Math.min(height - 1, Math.ceil(y1 - 0.5) - 1);
      for (let r = rFirst; r <= rLast; r++) {
        const yc = r + 0.5;
        const x = ax + ((yc - ay) / (by - ay)) * (bx - ax);
        let list = rows.get(r);
        if (!list) rows.set(r, (list = []));
        list.push(x);
      }
    }
  }
  for (const [r, xs] of rows) {
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Columns whose centre c + 0.5 lies in [xs[k], xs[k+1]).
      const c0 = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const c1 = Math.min(width - 1, Math.ceil(xs[k + 1]! - 0.5) - 1);
      if (c1 >= c0) ids.fill(id, r * width + c0, r * width + c1 + 1);
    }
  }
}

/** Douglas–Peucker on a polyline in degrees (planar; fine at the tolerances we use). */
export function simplify(points: number[][], tolerance: number): number[][] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = points[s] as [number, number];
    const [bx, by] = points[e] as [number, number];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1, maxI = -1;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = points[i] as [number, number];
      let d2: number;
      if (len2 === 0) d2 = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      }
      if (d2 > maxD) { maxD = d2; maxI = i; }
    }
    if (maxD > tol2) {
      keep[maxI] = 1;
      stack.push([s, maxI], [maxI, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
