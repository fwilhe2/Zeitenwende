// Every data file the app serves must be accounted for in DATA-LICENSES.md.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const root = new URL("..", import.meta.url).pathname;
const doc = readFileSync(join(root, "DATA-LICENSES.md"), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

/** A file is listed if its path appears, or (for numbered series) its pattern "bluemarble-01.jpg … -12.jpg". */
function listed(path: string): boolean {
  if (doc.includes(path)) return true;
  const series = /^(.*-)(\d\d)(\.\w+)$/.exec(path);
  return series !== null && doc.includes(`${series[1]}01${series[3]}`) && doc.includes(`-12${series[3]}`);
}

test("every served data and license file is named in DATA-LICENSES.md", () => {
  const pub = join(root, "public");
  const missing = [...files(join(pub, "data")), ...files(join(pub, "licenses"))]
    .map((p) => relative(pub, p))
    .filter((p) => !p.endsWith("LICENSE.md") && !listed(p));
  assert.deepEqual(missing, []);
});

test("every picture in docs/media is named in DATA-LICENSES.md", () => {
  const missing = files(join(root, "docs", "media")).map((p) => relative(join(root, "docs"), p)).filter((p) => !doc.includes(p));
  assert.deepEqual(missing, []);
});

test("every pinned source has a checksum", () => {
  const sources = JSON.parse(readFileSync(join(root, "tools", "sources.json"), "utf8")) as { id: string; sha256: string | null }[];
  for (const s of sources) assert.match(s.sha256 ?? "", /^[0-9a-f]{64}$/, s.id);
});
