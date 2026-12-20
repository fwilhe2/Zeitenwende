import assert from "node:assert/strict";
import { test } from "node:test";
import { hoursOffSun, offsetMinutes, realWorld, sunZoneMinutes, summerOffsetMinutes } from "./tz.ts";

const jan = Date.UTC(2026, 0, 15, 12);
const jul = Date.UTC(2026, 6, 15, 12);

test("the sun's zone is the nearest 15° meridian", () => {
  assert.equal(sunZoneMinutes(4.9), 0, "Amsterdam");
  assert.equal(sunZoneMinutes(13.4), 60, "Berlin");
  assert.equal(sunZoneMinutes(-3.7), 0, "Madrid");
  assert.equal(sunZoneMinutes(-8.7), -60, "Vigo");
  assert.equal(sunZoneMinutes(121.5), 480, "Shanghai");
  assert.equal(sunZoneMinutes(76), 300, "Kashgar");
});

test("hours off the sun, rounded: within 30 minutes counts as right", () => {
  assert.equal(hoursOffSun(60, 13.4), 0, "Berlin on CET: 6 min");
  assert.equal(hoursOffSun(120, 13.4), 1, "Berlin on CEST");
  assert.equal(hoursOffSun(60, 4.9), 1, "Amsterdam on CET: 40 min");
  assert.equal(hoursOffSun(120, 4.9), 2, "Amsterdam on CEST: 1 h 40 min");
  assert.equal(hoursOffSun(120, -8.7), 3, "Vigo on CEST: 2 h 35 min");
  assert.equal(hoursOffSun(480, 76), 3, "Kashgar on Beijing time");
  assert.equal(hoursOffSun(-180, -58.4), 1, "Buenos Aires on UTC−3");
  assert.equal(hoursOffSun(0, 7), 0, "−0 is 0");
  assert.equal(hoursOffSun(60, 7.5), 0, "exactly 30 min ahead still fits");
  assert.equal(hoursOffSun(0, 7.5), 0, "exactly 30 min behind still fits");
  assert.equal(hoursOffSun(150, 0), 2, "2 h 30 min ahead rounds down to 2 h");
  assert.equal(hoursOffSun(-600, -150), 0);
  assert.equal(hoursOffSun(-600, -140), -1, "40 min behind");
  assert.equal(hoursOffSun(-720, -150), -2, "behind the sun is negative");
});

test("daylight saving time: as legislated, never, or all year", () => {
  const w = (dst: "real" | "never" | "always") => ({ ...realWorld(), dst });
  for (const [t, real] of [[jan, 60], [jul, 120]] as const) {
    assert.equal(offsetMinutes("Europe/Amsterdam", t, w("real")), real);
    assert.equal(offsetMinutes("Europe/Amsterdam", t, w("never")), 60);
    assert.equal(offsetMinutes("Europe/Amsterdam", t, w("always")), 120);
  }
  // Southern hemisphere: summer time in January.
  assert.equal(summerOffsetMinutes("America/Santiago", 2026), -180);
  assert.equal(offsetMinutes("America/Santiago", jul, w("always")), -180);
  // No DST at all: every choice is the same.
  for (const d of ["real", "never", "always"] as const) assert.equal(offsetMinutes("Asia/Shanghai", jul, w(d)), 480);
});
