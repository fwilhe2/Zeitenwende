import assert from "node:assert/strict";
import { test } from "node:test";
import { rasterizePolygon, simplify } from "./geo.ts";

test("rasterize fills a square and leaves its hole", () => {
  const w = 360, h = 180; // one pixel per degree
  const ids = new Uint16Array(w * h);
  const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  rasterizePolygon([square, hole], 7, ids, w, h);
  const at = (lon: number, lat: number) => ids[Math.floor(90 - lat) * w + Math.floor(lon + 180)];
  assert.equal(at(0.5, 0.5), 7);
  assert.equal(at(9.5, 9.5), 7);
  assert.equal(at(5, 5), 0); // hole
  assert.equal(at(-0.5, 5), 0);
  assert.equal(at(10.5, 5), 0);
  let n = 0;
  for (const v of ids) if (v === 7) n++;
  assert.equal(n, 100 - 4);
});

test("adjacent polygons share their edge without gaps or overlap", () => {
  const w = 360, h = 180;
  const ids = new Uint16Array(w * h);
  rasterizePolygon([[[0, 0], [5, 0], [5.3, 10], [0, 10]]], 1, ids, w, h);
  rasterizePolygon([[[5, 0], [10, 0], [10, 10], [5.3, 10]]], 2, ids, w, h);
  let ones = 0, twos = 0;
  for (const v of ids) { if (v === 1) ones++; if (v === 2) twos++; }
  assert.equal(ones + twos, 100);
});

test("simplify keeps ends and drops collinear points", () => {
  const line = [[0, 0], [1, 0.001], [2, 0], [3, 5], [4, 0]];
  assert.deepEqual(simplify(line, 0.01), [[0, 0], [2, 0], [3, 5], [4, 0]]);
});
