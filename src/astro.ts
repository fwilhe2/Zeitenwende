// Sun and Moon positions, low precision but plenty for clock-time questions.
// Sun: NOAA's solar calculator formulas (Meeus ch. 25, ~0.01°; equation of time ~ seconds).
// Moon: the largest terms of Meeus table 47.A (~0.1°; rise/set within a few minutes).
// Angles in degrees unless a name says otherwise; time as Unix milliseconds (UTC).

const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD);
const cos = (d: number) => Math.cos(d * RAD);
const asin = (x: number) => Math.asin(Math.max(-1, Math.min(1, x))) / RAD;
const atan2 = (y: number, x: number) => Math.atan2(y, x) / RAD;

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** Wrap to [-180, 180). */
export function wrap180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}
function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function julianDay(ms: number): number {
  return ms / DAY + 2440587.5;
}
function centuries(ms: number): number {
  return (julianDay(ms) - 2451545.0) / 36525;
}

function obliquity(T: number): number {
  const omega = 125.04 - 1934.136 * T;
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  return eps0 + 0.00256 * cos(omega);
}

export interface SunState {
  /** Declination = latitude of the subsolar point. */
  declination: number;
  /** Equation of time in minutes: apparent minus mean solar time (+16 early Nov, −14 mid Feb). */
  eotMinutes: number;
  /** Longitude of the subsolar point (where it is apparent solar noon now). */
  subsolarLon: number;
  /** Apparent ecliptic longitude. */
  eclipticLon: number;
}

export function sun(ms: number): SunState {
  const T = centuries(ms);
  const L0 = wrap360(280.46646 + T * (36000.76983 + 0.0003032 * T));
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sin(2 * M) * (0.019993 - 0.000101 * T) + sin(3 * M) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * sin(omega);
  const eps = obliquity(T);
  const declination = asin(sin(eps) * sin(lambda));
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eotRad = y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD);
  const eotMinutes = (4 * eotRad) / RAD;
  // Apparent solar time at longitude λ = UTC + 4 min/° · λ + EoT; it is 12:00 at the subsolar point.
  const utcMinutes = (((ms % DAY) + DAY) % DAY) / MINUTE;
  const subsolarLon = wrap180((720 - utcMinutes - eotMinutes) / 4);
  return { declination, eotMinutes, subsolarLon, eclipticLon: wrap360(lambda) };
}

/** Greenwich mean sidereal time in degrees. */
function gmst(ms: number): number {
  const jd = julianDay(ms);
  const T = (jd - 2451545.0) / 36525;
  return wrap360(280.46061837 + 360.98564736629 * (jd - 2451545.0) + T * T * (0.000387933 - T / 38710000));
}

export interface MoonState {
  eclipticLon: number;
  eclipticLat: number;
  distanceKm: number;
  declination: number;
  /** Longitude of the sublunar point. */
  sublunarLon: number;
  /** Illuminated fraction 0..1. */
  illumination: number;
  /** True from new moon to full moon. */
  waxing: boolean;
  /** Horizontal parallax in degrees (~0.95°). */
  parallax: number;
}

export function moon(ms: number): MoonState {
  const T = centuries(ms);
  const Lp = 218.3164477 + 481267.88123421 * T;
  const D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T;
  const Mp = 134.9633964 + 477198.8675055 * T;
  const F = 93.272095 + 483202.0175233 * T;
  const lon = Lp
    + 6.288774 * sin(Mp) + 1.274027 * sin(2 * D - Mp) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * Mp)
    - 0.185116 * sin(M) - 0.114332 * sin(2 * F) + 0.058793 * sin(2 * D - 2 * Mp) + 0.057066 * sin(2 * D - M - Mp)
    + 0.053322 * sin(2 * D + Mp) + 0.045758 * sin(2 * D - M) - 0.040923 * sin(M - Mp) - 0.03472 * sin(D)
    - 0.030383 * sin(M + Mp) + 0.015327 * sin(2 * D - 2 * F) - 0.012528 * sin(Mp + 2 * F) + 0.01098 * sin(Mp - 2 * F)
    + 0.010675 * sin(4 * D - Mp) + 0.010034 * sin(3 * Mp) + 0.008548 * sin(4 * D - 2 * Mp);
  const lat = 5.128122 * sin(F) + 0.280602 * sin(Mp + F) + 0.277693 * sin(Mp - F) + 0.173237 * sin(2 * D - F)
    + 0.055413 * sin(2 * D - Mp + F) + 0.046271 * sin(2 * D - Mp - F) + 0.032573 * sin(2 * D + F)
    + 0.017198 * sin(2 * Mp + F) + 0.009266 * sin(2 * D + Mp - F) + 0.008822 * sin(2 * Mp - F);
  const distanceKm = 385000.56 - 20905.355 * cos(Mp) - 3699.111 * cos(2 * D - Mp) - 2955.968 * cos(2 * D)
    - 569.925 * cos(2 * Mp) + 48.888 * cos(M) - 3.149 * cos(2 * F) + 246.158 * cos(2 * D - 2 * Mp)
    - 152.138 * cos(2 * D - M - Mp) - 170.733 * cos(2 * D + Mp) - 204.586 * cos(2 * D - M);
  const eps = obliquity(T);
  const ra = atan2(sin(lon) * cos(eps) - Math.tan(lat * RAD) * sin(eps), cos(lon));
  const declination = asin(sin(lat) * cos(eps) + cos(lat) * sin(eps) * sin(lon));
  const sublunarLon = wrap180(ra - gmst(ms));
  const s = sun(ms);
  const elongation = Math.acos(cos(lat) * cos(lon - s.eclipticLon)) / RAD;
  const illumination = (1 - Math.cos(elongation * RAD)) / 2; // phase angle ≈ 180° − elongation
  return {
    eclipticLon: wrap360(lon), eclipticLat: lat, distanceKm, declination, sublunarLon, illumination,
    waxing: wrap360(lon - s.eclipticLon) < 180,
    parallax: asin(6378.14 / distanceKm),
  };
}

/** Altitude above the horizon of a body whose sub-point is (subLat, subLon), seen from (lat, lon). Geocentric. */
export function altitude(lat: number, lon: number, subLat: number, subLon: number): number {
  return asin(sin(lat) * sin(subLat) + cos(lat) * cos(subLat) * cos(lon - subLon));
}

export function sunAltitude(lat: number, lon: number, ms: number): number {
  const s = sun(ms);
  return altitude(lat, lon, s.declination, s.subsolarLon);
}

/** Moon's altitude corrected for parallax (topocentric), as an observer sees it. */
export function moonAltitude(lat: number, lon: number, ms: number): number {
  const m = moon(ms);
  const h = altitude(lat, lon, m.declination, m.sublunarLon);
  return h - m.parallax * cos(h);
}

/** Standard altitudes of the upper limb at rise/set, refraction included. */
export const SUN_HORIZON = -0.833;
/** For the Moon's topocentric centre (parallax already applied): −34′ refraction − ~15.5′ semidiameter. */
export const MOON_HORIZON = -0.833;
export const CIVIL = -6;
export const NAUTICAL = -12;
export const ASTRONOMICAL = -18;

export interface Crossing { ms: number; rising: boolean }

/**
 * All crossings of `alt(t) = h0` in [start, end): sampled every 10 minutes, refined by bisection
 * to ~1 s. Works everywhere, polar days included (no crossings then).
 */
export function crossings(alt: (ms: number) => number, h0: number, start: number, end: number): Crossing[] {
  const step = 10 * MINUTE;
  const out: Crossing[] = [];
  let t0 = start;
  let a0 = alt(t0) - h0;
  for (let t1 = start + step; t0 < end; t1 += step) {
    const a1 = alt(t1) - h0;
    if ((a0 < 0) !== (a1 < 0)) {
      let lo = t0, hi = t1, alo = a0;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        const am = alt(mid) - h0;
        if ((am < 0) === (alo < 0)) { lo = mid; alo = am; } else hi = mid;
      }
      const t = (lo + hi) / 2;
      if (t >= start && t < end) out.push({ ms: t, rising: a1 > a0 });
    }
    t0 = t1;
    a0 = a1;
  }
  return out;
}

export interface SunDay {
  /** Apparent solar noon (sun highest), UTC ms. */
  noon: number;
  /** Sun altitude at noon. */
  noonAltitude: number;
  rise: number | null;
  set: number | null;
  civilDawn: number | null;
  civilDusk: number | null;
  /** Hours of sun above the horizon within the day. */
  dayLengthHours: number;
  polar: "day" | "night" | null;
}

/** Sun events within [dayStart, dayStart + 24 h), e.g. one local calendar day. */
export function sunDay(lat: number, lon: number, dayStart: number): SunDay {
  const end = dayStart + DAY;
  const alt = (t: number) => sunAltitude(lat, lon, t);
  // Solar noon: the subsolar point crosses our meridian; iterate twice for the drift of EoT.
  let noon = dayStart + 12 * HOUR;
  for (let i = 0; i < 3; i++) {
    const s = sun(noon);
    noon += (wrap180(s.subsolarLon - lon) / 360) * DAY;
  }
  // Pull the noon into this day if it fell just outside (zones far from their meridian).
  if (noon < dayStart) noon += DAY;
  if (noon >= end) noon -= DAY;
  const c = crossings(alt, SUN_HORIZON, dayStart, end);
  const tw = crossings(alt, CIVIL, dayStart, end);
  const rise = c.find((x) => x.rising)?.ms ?? null;
  const set = c.find((x) => !x.rising)?.ms ?? null;
  // Day length: time above the horizon within the day.
  let above = 0;
  let prev = dayStart;
  let up = alt(dayStart) > SUN_HORIZON;
  for (const x of c) {
    if (up) above += x.ms - prev;
    prev = x.ms;
    up = x.rising;
  }
  if (up) above += end - prev;
  const noonAltitude = alt(noon);
  return {
    noon, noonAltitude, rise, set,
    civilDawn: tw.find((x) => x.rising)?.ms ?? null,
    civilDusk: tw.find((x) => !x.rising)?.ms ?? null,
    dayLengthHours: above / HOUR,
    polar: c.length === 0 ? (noonAltitude > SUN_HORIZON ? "day" : "night") : null,
  };
}

export interface MoonDay { rise: number | null; set: number | null }

export function moonDay(lat: number, lon: number, dayStart: number): MoonDay {
  const c = crossings((t) => moonAltitude(lat, lon, t), MOON_HORIZON, dayStart, dayStart + DAY);
  return { rise: c.find((x) => x.rising)?.ms ?? null, set: c.find((x) => !x.rising)?.ms ?? null };
}

/** Unit vector toward a sub-point, in the globe's frame (see geo.ts: y north, lon 0 at +x, lon 90°E at −z). */
export function subpointVector(lat: number, lon: number): [number, number, number] {
  return [cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon)];
}

/**
 * Longitudes where the sun stands at altitude `h0` along latitude `lat`, for a sun with the given
 * declination and subsolar longitude: `rise` is the sunrise line (west of the subsolar point, its
 * morning side), `set` the sunset line. Null where that latitude has polar day or night.
 * The lines move west by 15° per hour, like the subsolar point.
 */
export function terminatorLongitudes(lat: number, declination: number, subsolarLon: number, h0 = SUN_HORIZON): { rise: number; set: number } | null {
  const cosH = (sin(h0) - sin(lat) * sin(declination)) / (cos(lat) * cos(declination));
  if (Math.abs(cosH) > 1) return null;
  const H = Math.acos(cosH) / RAD;
  return { rise: wrap180(subsolarLon - H), set: wrap180(subsolarLon + H) };
}
