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

test("Crimea is Ukraine: Kyiv time by default, the clocks in use on request", async () => {
  const { offsetMinutes, realWorld } = await import("./tz.ts");
  const legal = realWorld();
  const jan = Date.UTC(2026, 0, 15), jul = Date.UTC(2026, 6, 15);
  assert.equal(tzAt(map, 44.95, 34.1), "Europe/Simferopol", "Simferopol's zone");
  assert.equal(offsetMinutes("Europe/Simferopol", jan, legal), 120, "EET in winter");
  assert.equal(offsetMinutes("Europe/Simferopol", jul, legal), 180, "EEST in summer");
  assert.equal(offsetMinutes("Europe/Simferopol", jul, { ...legal, dst: "never" }), 120, "no-DST what-if uses Kyiv's standard time");
  const clocks = { ...realWorld(), legalTime: false };
  assert.equal(offsetMinutes("Europe/Simferopol", jan, clocks), 180, "clocks under occupation: Moscow time");
  assert.equal(offsetMinutes("Europe/Simferopol", jul, clocks), 180);
});

test("Crimean places are listed under Ukraine", () => {
  const places = JSON.parse(readFileSync(new URL("../public/data/places/places.json", import.meta.url), "utf8")) as { rows: string[][] };
  const crimea = places.rows.filter((r) => r[2] === "Crimea" || r[2] === "Sevastopol");
  assert.ok(crimea.length >= 5);
  for (const r of crimea) assert.equal(r[1], "Ukraine", r[0]);
  assert.ok(!places.rows.some((r) => r[0] === "Kherson" && r[2] === "Crimea"), "Kherson is not in Crimea");
});

test("border lines know the zones on both sides", () => {
  const borders = JSON.parse(readFileSync(new URL("borders.json", dir), "utf8")) as { lines: { tz: number; other: number }[] };
  const id = (tz: string) => map.tzids.indexOf(tz) + 1;
  const [crimea, kyiv] = [id("Europe/Simferopol"), id("Europe/Kyiv")];
  assert.ok(borders.lines.every((l) => l.other > 0 && l.other !== l.tz));
  assert.ok(borders.lines.some((l) => (l.tz === crimea && l.other === kyiv) || (l.tz === kyiv && l.other === crimea)), "Crimea – mainland border exists, to be hidden");
});

test("the Dortmund car park lies on 7.5°E, the edge between the sun's UTC±0 and UTC+1", async () => {
  const { parsePlaces, searchPlaces } = await import("./places.ts");
  const { hoursOffSun } = await import("./tz.ts");
  const places = parsePlaces(JSON.parse(readFileSync(new URL("../public/data/places/places.json", import.meta.url), "utf8")));
  const [p] = searchPlaces(places, "parkplatz");
  assert.ok(p?.note, "found by search, with its story");
  assert.equal(p.lon, 7.5);
  assert.ok(searchPlaces(places, "Dortmund").includes(p), "found when searching Dortmund");
  assert.equal(tzAt(map, p.lat, p.lon), "Europe/Berlin");
  // On CET exactly 30 minutes ahead of the mean sun, the band edge: it still fits, a step west it does not.
  assert.equal(hoursOffSun(60, 7.5), 0);
  assert.equal(hoursOffSun(60, 7.49), 1);
});
