import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { realOffsetMinutes, standardOffsetMinutes } from "./tz.ts";
import { decodeZonePng, tzAt, type ZoneMap, type ZonesMeta } from "./zones.ts";

const dir = new URL("../public/data/zones/", import.meta.url);
const meta = JSON.parse(readFileSync(new URL("zones.json", dir), "utf8")) as ZonesMeta;
const decoded = await decodeZonePng(new Uint8Array(readFileSync(new URL("zone-ids.png", dir))));
const map: ZoneMap = { ...decoded, tzids: meta.tzids };

test("zone map decodes to the size in zones.json", () => {
  assert.equal(map.width, meta.width);
  assert.equal(map.height, meta.height);
});

test("cities fall in their zones", () => {
  const cases: [string, number, number, string][] = [
    ["Madrid", 40.4168, -3.7038, "Europe/Madrid"],
    ["Vigo", 42.2328, -8.7226, "Europe/Madrid"],
    ["Warsaw", 52.2297, 21.0122, "Europe/Warsaw"],
    ["Berlin", 52.52, 13.405, "Europe/Berlin"],
    // Görlitz lies on the Neisse, the border; a pixel is ~3 km, so test a point inside the town.
    ["Görlitz", 51.15, 14.96, "Europe/Berlin"],
    ["Amsterdam", 52.3676, 4.9041, "Europe/Amsterdam"],
    ["Phoenix", 33.4484, -112.074, "America/Phoenix"],
    ["Kashgar", 39.4704, 75.9898, "Asia/Urumqi"],
    ["Shanghai", 31.2304, 121.4737, "Asia/Shanghai"],
    ["Lord Howe Island", -31.5553, 159.0821, "Australia/Lord_Howe"],
    ["mid-Pacific", 0, -170, "Etc/GMT+11"],
  ];
  for (const [name, lat, lon, tz] of cases) assert.equal(tzAt(map, lat, lon), tz, name);
});

test("every zone is known to this runtime's Intl", () => {
  for (const tz of map.tzids) realOffsetMinutes(tz, Date.UTC(2026, 0, 1));
});

test("offsets with DST", () => {
  assert.equal(realOffsetMinutes("Europe/Madrid", Date.UTC(2026, 11, 21)), 60);
  assert.equal(realOffsetMinutes("Europe/Madrid", Date.UTC(2026, 5, 21)), 120);
  assert.equal(realOffsetMinutes("America/Phoenix", Date.UTC(2026, 5, 21)), -420);
  assert.equal(realOffsetMinutes("Australia/Lord_Howe", Date.UTC(2026, 0, 1)), 660);
  assert.equal(realOffsetMinutes("Australia/Lord_Howe", Date.UTC(2026, 6, 1)), 630);
  assert.equal(realOffsetMinutes("Etc/GMT+11", Date.UTC(2026, 6, 1)), -660);
  assert.equal(standardOffsetMinutes("Europe/Madrid", 2026), 60);
  assert.equal(standardOffsetMinutes("Australia/Sydney", 2026), 600);
});

test("setting a time on a local clock keeps the local date", async () => {
  const { timeOnClock, hhmm } = await import("./tz.ts");
  const t = Date.UTC(2026, 11, 21, 23, 30, 15); // 00:30:15 on the 22nd in Berlin (UTC+1)
  const set = timeOnClock(t, 60, "18:00");
  assert.equal(hhmm(set, 60), "18:00");
  assert.equal(new Date(set + 60 * 60_000).getUTCDate(), 22, "still the 22nd in Berlin");
  assert.equal(new Date(set).getUTCSeconds(), 0);
  assert.equal(timeOnClock(t, 60, ""), t, "empty input changes nothing");
  assert.equal(hhmm(timeOnClock(t, -180, "06:45"), -180), "06:45");
});
