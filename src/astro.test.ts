import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY, HOUR, MINUTE, moon, sun, sunDay } from "./astro.ts";

const near = (actual: number, expected: number, tol: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} not within ${tol} of ${expected}`);
/** Clock time "HH:MM" at a fixed offset (hours) on a UTC date, as ms. */
const clock = (y: number, m: number, d: number, hhmm: string, offsetH: number) => {
  const [h, mi] = hhmm.split(":").map(Number) as [number, number];
  return Date.UTC(y, m - 1, d, h, mi) - offsetH * HOUR;
};

test("equation of time at its extremes and zeros", () => {
  near(sun(Date.UTC(2026, 10, 3, 12)).eotMinutes, 16.4, 0.3, "3 Nov");
  near(sun(Date.UTC(2026, 1, 11, 12)).eotMinutes, -14.2, 0.3, "11 Feb");
  near(sun(Date.UTC(2026, 3, 15, 12)).eotMinutes, 0, 0.5, "15 Apr");
  near(sun(Date.UTC(2026, 11, 25, 12)).eotMinutes, 0, 0.6, "25 Dec");
});

test("declination at the solstices", () => {
  near(sun(Date.UTC(2026, 5, 21, 8, 24)).declination, 23.44, 0.01, "June");
  near(sun(Date.UTC(2026, 11, 21, 20, 50)).declination, -23.44, 0.01, "December");
});

test("subsolar point is at 0° near 12:00 UTC when EoT is ~0", () => {
  const s = sun(Date.UTC(2026, 3, 15, 12));
  near(s.subsolarLon, 0, 0.2, "lon");
});

test("sunrise and sunset against published tables (±2 min)", () => {
  const cases: [string, number, number, [number, number, number], number, string, string][] = [
    ["Berlin June", 52.52, 13.405, [2026, 6, 21], 2, "04:43", "21:33"],
    ["Madrid June", 40.4168, -3.7038, [2026, 6, 21], 2, "06:45", "21:48"],
    ["Madrid December", 40.4168, -3.7038, [2026, 12, 21], 1, "08:33", "17:51"],
    ["Warsaw December", 52.2297, 21.0122, [2026, 12, 21], 1, "07:43", "15:25"],
  ];
  for (const [name, lat, lon, [y, m, d], off, rise, set] of cases) {
    const day = sunDay(lat, lon, Date.UTC(y, m - 1, d) - off * HOUR);
    near(day.rise!, clock(y, m, d, rise, off), 2 * MINUTE, `${name} rise`);
    near(day.set!, clock(y, m, d, set, off), 2 * MINUTE, `${name} set`);
  }
});

test("polar night and day", () => {
  const tromso = (m: number, d: number) => sunDay(69.65, 18.96, Date.UTC(2026, m - 1, d) - HOUR);
  assert.equal(tromso(12, 21).polar, "night");
  assert.equal(tromso(6, 21).polar, "day");
  near(tromso(6, 21).dayLengthHours, 24, 1e-6, "24 h of sun");
});

test("solar noon of Görlitz (15°E) in CET is 12:00 minus the equation of time", () => {
  const start = Date.UTC(2026, 10, 3) - HOUR;
  const day = sunDay(51.15, 15.0, start);
  const eot = sun(day.noon).eotMinutes;
  near(day.noon, start + 12 * HOUR - eot * MINUTE, 5000, "noon");
  assert.ok(day.noon - start < DAY);
});

test("moon against Meeus example 47.a (1992-04-12 0h)", () => {
  const m = moon(Date.UTC(1992, 3, 12));
  near(m.eclipticLon, 133.162655, 0.15, "longitude");
  near(m.eclipticLat, -3.229126, 0.05, "latitude");
  near(m.distanceKm, 368409.7, 300, "distance");
});

test("moon phase: full moon of 2026-12-24 and new moon of 2026-12-09", () => {
  // Assumed dates: verified by the illumination extremes below.
  const full = moon(Date.UTC(2026, 11, 24, 1)).illumination;
  const fresh = moon(Date.UTC(2026, 11, 9, 0)).illumination;
  assert.ok(full > 0.98, `full ${full}`);
  assert.ok(fresh < 0.02, `new ${fresh}`);
});

test("terminator longitudes: the sun is on the horizon there, and they move west 15° an hour", async () => {
  const { terminatorLongitudes, sunAltitude, SUN_HORIZON, sun } = await import("./astro.ts");
  const t = Date.UTC(2026, 11, 21, 15, 30);
  const s = sun(t);
  const lines = terminatorLongitudes(47, s.declination, s.subsolarLon)!;
  near(sunAltitude(47, lines.set, t), SUN_HORIZON, 1e-6, "on the sunset line");
  near(sunAltitude(47, lines.rise, t), SUN_HORIZON, 1e-6, "on the sunrise line");
  // At 15:30 UTC in December the sun sets over Switzerland and southern Germany (~8–12°E at 47°N).
  assert.ok(lines.set > 7 && lines.set < 13, `sunset line at ${lines.set}`);
  // After the sunset line passes, places east of it are in the dark: an hour later it is ~15° further west.
  const later = sun(t + HOUR);
  const next = terminatorLongitudes(47, later.declination, later.subsolarLon)!;
  near(lines.set - next.set, 15, 0.1, "moves 15° west per hour");
  assert.equal(terminatorLongitudes(80, s.declination, s.subsolarLon), null, "polar night at 80°N in December");
});
