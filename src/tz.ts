// UTC offsets from the runtime's own IANA tz database (Intl), plus "what if" overrides.
import { DAY, MINUTE } from "./astro.ts";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" });
    formatters.set(tz, f);
  }
  return f;
}

/** Real UTC offset in minutes of `tz` at instant `ms` (DST included), e.g. 60 for CET. */
export function realOffsetMinutes(tz: string, ms: number): number {
  const name = formatter(tz).formatToParts(ms).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d\d):(\d\d)/.exec(name);
  if (!m) return 0; // "GMT"
  const v = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === "-" ? -v : v;
}

const standardCache = new Map<string, number>();

/** Standard (non-DST) offset in a year: the smaller of mid-January and mid-July. */
export function standardOffsetMinutes(tz: string, year: number): number {
  const key = `${tz}|${year}`;
  let v = standardCache.get(key);
  if (v === undefined) {
    v = Math.min(realOffsetMinutes(tz, Date.UTC(year, 0, 15)), realOffsetMinutes(tz, Date.UTC(year, 6, 15)));
    standardCache.set(key, v);
  }
  return v;
}

export interface WhatIf {
  /** Ignore daylight saving time everywhere. */
  noDst: boolean;
  /** Fixed offset in minutes for a zone, replacing its real rules. */
  overrides: Map<string, number>;
  /** Use the legal time of the country a territory belongs to where it differs from the clocks in use (see LEGAL_TIME). */
  legalTime: boolean;
}

export const realWorld = (): WhatIf => ({ noDst: false, overrides: new Map(), legalTime: true });

/**
 * Territories whose clocks, as the tz database records them, differ from the legal time of the
 * country they belong to. Crimea is Ukraine: by Ukrainian law it keeps Kyiv time (EET/EEST). Since
 * the Russian occupation in 2014 the clocks there run on Moscow time, which is what the tz
 * database's Europe/Simferopol records; it describes clock practice and takes no side on borders.
 */
export const LEGAL_TIME: Record<string, { rules: string; note: string }> = {
  "Europe/Simferopol": {
    rules: "Europe/Kyiv",
    note: "Crimea is Ukraine and keeps Kyiv time by Ukrainian law. Since the Russian occupation in 2014, clocks there run on Moscow time (UTC+3, no daylight saving time).",
  },
};

/** The zone whose rules give `tz`'s time under these what-ifs. */
export function rulesFor(tz: string, whatIf: WhatIf): string {
  return whatIf.legalTime ? (LEGAL_TIME[tz]?.rules ?? tz) : tz;
}

export function offsetMinutes(tz: string, ms: number, whatIf: WhatIf): number {
  const o = whatIf.overrides.get(tz);
  if (o !== undefined) return o;
  const rules = rulesFor(tz, whatIf);
  if (whatIf.noDst) return standardOffsetMinutes(rules, new Date(ms).getUTCFullYear());
  return realOffsetMinutes(rules, ms);
}

/** "HH:MM" of an instant on a clock running at `offsetMin` from UTC. */
export function hhmm(ms: number, offsetMin: number): string {
  const d = new Date(ms + offsetMin * MINUTE);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** "UTC+1", "UTC−3:30". */
export function formatOffset(min: number): string {
  if (min === 0) return "UTC±0";
  const sign = min < 0 ? "−" : "+";
  const a = Math.abs(min);
  const h = Math.floor(a / 60), m = Math.round(a % 60);
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

/** "+1 h 15 min", "−38 min" for a signed number of minutes. */
export function formatDuration(min: number, signed = true): string {
  const sign = min < 0 ? "−" : signed ? "+" : "";
  const a = Math.round(Math.abs(min));
  const h = Math.floor(a / 60), m = a % 60;
  if (h === 0) return `${sign}${m} min`;
  return `${sign}${h} h${m ? ` ${m} min` : ""}`;
}

/**
 * The UTC instant at which the local calendar day containing `ms` starts, for a clock
 * at the zone's offset (taken at that day's noon, so DST switch days are off by up to an hour at night only).
 */
export function localDayStart(ms: number, offsetAt: (ms: number) => number): number {
  const off = offsetAt(ms);
  const local = ms + off * MINUTE;
  const midnightLocal = Math.floor(local / DAY) * DAY;
  const noonOff = offsetAt(midnightLocal + DAY / 2 - off * MINUTE);
  return midnightLocal - noonOff * MINUTE;
}

/** Move to `hh:mm` on the local clock, same local date. */
export function timeOnClock(ms: number, offsetMin: number, hhmmValue: string): number {
  const [h, m] = hhmmValue.split(":").map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return ms;
  const local = ms + offsetMin * MINUTE;
  const minutesNow = Math.floor((((local % DAY) + DAY) % DAY) / MINUTE);
  return ms + (h * 60 + m - minutesNow) * MINUTE - (((local % MINUTE) + MINUTE) % MINUTE);
}
