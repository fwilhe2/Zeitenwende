// The zone-id map built by tools/build-data.ts: an RGB PNG, id = R + 256·G, rows from 90°N down,
// columns from 180°W east. Decoded by hand (it only uses filter types our encoder writes, 0 and 1),
// so ids come out exact: no colour management, no canvas.

export interface ZoneMap {
  width: number;
  height: number;
  ids: Uint16Array;
  tzids: string[];
}

export interface ZonesMeta {
  width: number;
  height: number;
  tzids: string[];
  attribution: string;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function decodeZonePng(png: Uint8Array): Promise<{ width: number; height: number; ids: Uint16Array }> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let width = 0, height = 0;
  const idat: Uint8Array[] = [];
  while (p < png.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(png[p + 4]!, png[p + 5]!, png[p + 6]!, png[p + 7]!);
    const body = png.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      if (body[8] !== 8 || body[9] !== 2 || body[12] !== 0) throw new Error("zone png: expected 8-bit RGB, not interlaced");
    } else if (type === "IDAT") idat.push(body);
    p += 12 + len;
  }
  const total = idat.reduce((n, b) => n + b.length, 0);
  const joined = new Uint8Array(total);
  let o = 0;
  for (const b of idat) { joined.set(b, o); o += b.length; }
  const raw = await inflate(joined);
  const stride = width * 3;
  const ids = new Uint16Array(width * height);
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const base = y * (stride + 1);
    const filter = raw[base];
    for (let i = 0; i < stride; i++) {
      const v = raw[base + 1 + i]!;
      if (filter === 0) row[i] = v;
      else if (filter === 1) row[i] = (v + (i >= 3 ? row[i - 3]! : 0)) & 0xff;
      else throw new Error(`zone png: filter ${filter} not supported`);
    }
    for (let x = 0; x < width; x++) ids[y * width + x] = row[x * 3]! | (row[x * 3 + 1]! << 8);
  }
  return { width, height, ids };
}

export function zoneIdAt(map: ZoneMap, lat: number, lon: number): number {
  const x = Math.min(map.width - 1, Math.max(0, Math.floor(((lon + 180) / 360) * map.width)));
  const y = Math.min(map.height - 1, Math.max(0, Math.floor(((90 - lat) / 180) * map.height)));
  return map.ids[y * map.width + x]!;
}

export function tzAt(map: ZoneMap, lat: number, lon: number): string | null {
  const id = zoneIdAt(map, lat, lon);
  return id ? (map.tzids[id - 1] ?? null) : null;
}
