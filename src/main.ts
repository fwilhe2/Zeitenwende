import { DAY, HOUR, MINUTE, moon, moonAltitude, moonDay, sun, sunAltitude, sunDay, terminatorLongitudes, type SunDay, type MoonDay } from "./astro.ts";
import { daysInYear, renderYearChart, yearSeries, type YearSeries } from "./chart.ts";
import { latLonToVector } from "./geo.ts";
import { Globe, HOURS_OFF_COLORS, Overlay } from "./globe.ts";
import { distanceKm, findPlace, nearestPlace, parsePlaces, searchPlaces, type Place, type PlacesFile } from "./places.ts";
import { formatDuration, formatOffset, hhmm, hoursOffSun, LEGAL_TIME, localDayStart, offsetMinutes, realOffsetMinutes, realWorld, rulesFor, standardOffsetMinutes, sunZoneMinutes, timeOnClock, type Dst, type WhatIf } from "./tz.ts";
import { decodeZonePng, tzAt, type ZoneMap, type ZonesMeta } from "./zones.ts";
import sources from "../tools/sources.json";

// ---------- state ----------

interface Spot {
  name: string;
  sub: string;
  lat: number;
  lon: number;
  tz: string | null;
  note?: Place["note"];
}

const PIN_COLORS = ["#ff7a45", "#4ea8ff", "#ffd23f", "#6fd36b", "#c58cff", "#ff6fae"];
const MAX_PINS = PIN_COLORS.length;

const state = {
  time: Date.now(),
  playing: false,
  speed: "3600",
  overlay: Overlay.SolarDeviation as Overlay,
  alpha: 0.55,
  eot: true,
  borders: true,
  grid: true,
  twilight: true,
  ahead: true,
  labels: true,
  /** Day & night mode: everything else hidden; the layers to restore afterwards. */
  dayNight: null as null | { overlay: Overlay; grid: boolean; twilight: boolean; ahead: boolean; borders: boolean },
  whatIf: realWorld() as WhatIf,
  whatIfVersion: 0,
  selected: null as Spot | null,
  pins: [] as Spot[],
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const globe = new Globe($("globe"));
let zoneMap: ZoneMap | null = null;
let places: Place[] = [];

// ---------- helpers ----------

const fmtLat = (lat: number) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}`;
const fmtLon = (lon: number) => `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function spotFromPlace(p: Place): Spot {
  return {
    name: p.name,
    sub: [p.region, p.country].filter(Boolean).join(", "),
    lat: p.lat,
    lon: p.lon,
    tz: p.tz ?? (zoneMap ? tzAt(zoneMap, p.lat, p.lon) : null),
    ...(p.note ? { note: p.note } : {}),
  };
}

function spotFromPoint(lat: number, lon: number): Spot {
  const near = nearestPlace(places, lat, lon, 40);
  const tz = zoneMap ? tzAt(zoneMap, lat, lon) : null;
  return {
    name: near ? `Near ${near.name}` : `${fmtLat(lat)} ${fmtLon(lon)}`,
    sub: near ? `${Math.round(distanceKm(lat, lon, near.lat, near.lon))} km from ${near.name}, ${near.country}` : "",
    lat, lon, tz,
  };
}

function offsetOf(tz: string | null, ms: number): number {
  return tz ? offsetMinutes(tz, ms, state.whatIf) : 0;
}

function standardOf(tz: string | null, ms: number): number {
  if (!tz) return 0;
  const o = state.whatIf.overrides.get(tz);
  return o ?? standardOffsetMinutes(rulesFor(tz, state.whatIf), new Date(ms).getUTCFullYear());
}

/** Clock minus actual (or mean) solar time in minutes, and its parts. */
function deviation(spot: Spot, ms: number, eotMinutes: number) {
  const off = offsetOf(spot.tz, ms);
  const std = standardOf(spot.tz, ms);
  const longitude = std - 4 * spot.lon;
  const dst = off - std;
  const eot = state.eot ? -eotMinutes : 0;
  return { off, std, longitude, dst, eot, total: longitude + dst + eot };
}

function zoneAbbrev(tz: string, ms: number): string {
  const part = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "short" }).formatToParts(ms).find((p) => p.type === "timeZoneName");
  return part && !/^GMT[+-]/.test(part.value) ? part.value : "";
}

// ---------- zones & sky ----------

let offsetsKey = "";
function updateZoneOffsets(): void {
  if (!zoneMap) return;
  const key = `${Math.floor(state.time / (15 * MINUTE))}|${state.whatIfVersion}`;
  if (key === offsetsKey) return;
  offsetsKey = key;
  const offsets = new Float32Array(zoneMap.tzids.length + 1);
  zoneMap.tzids.forEach((tz, i) => (offsets[i + 1] = offsetMinutes(tz, state.time, state.whatIf)));
  globe.setZoneOffsets(offsets);
}

let textureMonths = "";
let dayTextures: Promise<void> = Promise.resolve();
let nightTexture: Promise<void> = Promise.resolve();
async function updateDayTextures(): Promise<void> {
  const d = new Date(state.time);
  const year = d.getUTCFullYear();
  const dayOfYear = (state.time - Date.UTC(year, 0, 1)) / DAY;
  const pos = (dayOfYear / daysInYear(year)) * 12 - 0.5; // months are centred mid-month
  const a = ((Math.floor(pos) % 12) + 12) % 12;
  const b = (a + 1) % 12;
  const mix = pos - Math.floor(pos);
  const key = `${a}|${b}`;
  const url = (m: number) => `data/textures/bluemarble-${String(m + 1).padStart(2, "0")}.jpg`;
  if (key !== textureMonths) {
    textureMonths = key;
    const [ta, tb] = await Promise.all([globe.loadTexture(url(a), 5400), globe.loadTexture(url(b), 5400)]);
    if (textureMonths !== key) return;
    globe.setDayTextures(ta, tb, mix);
    globe.keepTextures([url(a), url(b), NIGHT_URL]);
  } else {
    const [ta, tb] = await Promise.all([globe.loadTexture(url(a), 5400), globe.loadTexture(url(b), 5400)]);
    globe.setDayTextures(ta, tb, mix);
  }
}
const NIGHT_URL = "data/textures/blackmarble.jpg";

/** Imagery is downloaded by `npm run data`, not committed: say so on screen when it is missing. */
function imageryMissing(e: unknown): void {
  const el = $("notice");
  if (!el.hidden) return;
  console.warn("Earth imagery", e);
  el.innerHTML = `<b>No Earth imagery.</b> The NASA images are not in the repository: run <code>npm run data</code> once, then reload. (${escapeHtml(String(e))})`;
  el.hidden = false;
}

function updateSky(): void {
  const s = sun(state.time);
  const m = moon(state.time);
  globe.setSky({ lat: s.declination, lon: s.subsolarLon, eotMinutes: s.eotMinutes }, { lat: m.declination, lon: m.sublunarLon, illumination: m.illumination });
}

// ---------- time ----------

function setTime(ms: number, fromSlider = false): void {
  state.time = ms;
  updateSky();
  updateZoneOffsets();
  dayTextures = updateDayTextures().catch(imageryMissing);
  if (!fromSlider) syncTimeInputs();
  renderClock();
  labelsDirty = true;
  scheduleUi();
  scheduleHash();
}

function syncTimeInputs(): void {
  const d = new Date(state.time);
  const year = d.getUTCFullYear();
  $<HTMLInputElement>("date").value = d.toISOString().slice(0, 10);
  const day = $<HTMLInputElement>("day");
  day.max = String(daysInYear(year) - 1);
  day.value = String(Math.floor((state.time - Date.UTC(year, 0, 1)) / DAY));
  $<HTMLInputElement>("time").value = String(Math.floor((((state.time % DAY) + DAY) % DAY) / MINUTE));
  const local = $<HTMLInputElement>("local-time");
  if (document.activeElement !== local) local.value = hhmm(state.time, localClockOffset());
  const s = state.selected;
  $("local-zone").textContent = s ? `${s.name} (${formatOffset(localClockOffset())})` : "UTC";
}

/** Offset of the clock the time field edits: the selected place's, or UTC. */
function localClockOffset(): number {
  return state.selected ? offsetOf(state.selected.tz, state.time) : 0;
}

function renderClock(): void {
  const utc = hhmm(state.time, 0);
  const d = new Date(state.time);
  const date = d.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
  // The place first: its width changes only with the selection, the date part has a fixed width (no jitter).
  const s = state.selected;
  const place = s ? `<span>${escapeHtml(s.name)}</span> <b>${hhmm(state.time, offsetOf(s.tz, state.time))}</b> · ` : "";
  $("clock").innerHTML = `${place}<span class="when"><b>${date}</b> · UTC ${utc}</span>`;
}

let lastFrame = performance.now();
let dayAccumulator = 0;
function tick(now: number): void {
  const dt = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;
  if (state.playing) {
    if (state.speed === "day" || state.speed === "week") {
      dayAccumulator += dt * (state.speed === "day" ? 1 : 7);
      const whole = Math.floor(dayAccumulator);
      if (whole > 0) {
        dayAccumulator -= whole;
        setTime(state.time + whole * DAY);
      }
    } else {
      setTime(state.time + dt * 1000 * Number(state.speed));
    }
  }
  if (globe.frame() || labelsDirty) updateLabels();
  requestAnimationFrame(tick);
}

// ---------- inspector ----------

const dayCache = new Map<string, { sun: SunDay; moon: MoonDay }>();
function dayEvents(spot: Spot, dayStart: number) {
  const key = `${spot.lat},${spot.lon},${dayStart}`;
  let v = dayCache.get(key);
  if (!v) {
    if (dayCache.size > 200) dayCache.clear();
    v = { sun: sunDay(spot.lat, spot.lon, dayStart), moon: moonDay(spot.lat, spot.lon, dayStart) };
    dayCache.set(key, v);
  }
  return v;
}

/** Which zone the sun gives this place, and how far its clock is off it in standard and in summer time. */
function zoneFit(s: Spot): string {
  const year = new Date(state.time).getUTCFullYear();
  const at = (dst: Dst) => offsetMinutes(s.tz!, Date.UTC(year, 0, 15), { ...state.whatIf, dst });
  const std = at("never"), summer = at("always");
  const chip = (off: number) => {
    const k = hoursOffSun(off, s.lon);
    const color = HOURS_OFF_COLORS.find(([b]) => k <= b)?.[1] ?? HOURS_OFF_COLORS.at(-1)![1];
    const ahead = off - 4 * s.lon;
    return `<span class="chip" style="background:${color}">${k === 0 ? "fits" : `${k > 0 ? "+" : "−"}${Math.abs(k)} h`}</span> <span class="sub">${formatDuration(Math.abs(ahead), false)} ${ahead >= 0 ? "ahead" : "behind"}</span>`;
  };
  const row = (name: string, off: number) => `<tr><td>${name} ${formatOffset(off)}</td><td>${chip(off)}</td></tr>`;
  return `<h2>Zone against the sun</h2>
    <p class="note" style="margin-top:0">By the sun, ${fmtLon(s.lon)} belongs in <b>${formatOffset(sunZoneMinutes(s.lon))}</b> (nearest 15° meridian).</p>
    <table class="fit">${summer === std ? row("All year", std) : row("Standard time", std) + row("Summer time", summer)}</table>`;
}

function renderInspector(): void {
  const el = $("inspector");
  const s = state.selected;
  if (!s) { el.hidden = true; return; }
  el.hidden = false;
  const t = state.time;
  const sn = sun(t);
  const dev = deviation(s, t, sn.eotMinutes);
  const clock = (ms: number | null) => (ms === null ? "—" : hhmm(ms, offsetOf(s.tz, ms)));
  const meanSolar = hhmm(t, 4 * s.lon);
  const actualSolar = hhmm(t, 4 * s.lon + sn.eotMinutes);
  const start = localDayStart(t, (ms) => offsetOf(s.tz, ms));
  const ev = dayEvents(s, start);
  const m = moon(t);
  const ahead = dev.total >= 0;
  const solarNoonClock = clock(ev.sun.noon);
  const ref = dev.std / 4; // meridian of the zone's standard time
  const delta = s.lon - ref;
  const sunAlt = sunAltitude(s.lat, s.lon, t);
  const moonAlt = moonAltitude(s.lat, s.lon, t);
  // The real clock's name ("CEST") only while the what-ifs leave that clock as it is.
  const abbr = s.tz && dev.off === realOffsetMinutes(rulesFor(s.tz, state.whatIf), t) && !state.whatIf.overrides.has(s.tz)
    ? zoneAbbrev(rulesFor(s.tz, state.whatIf), t) : "";
  const legal = s.tz ? LEGAL_TIME[s.tz] : undefined;
  const overridden = s.tz ? state.whatIf.overrides.has(s.tz) : false;
  const isPinned = state.pins.some((p) => p.lat === s.lat && p.lon === s.lon);
  const dayLen = ev.sun.polar === "day" ? "24 h (polar day)" : ev.sun.polar === "night" ? "0 h (polar night)" : formatDuration(ev.sun.dayLengthHours * 60, false);

  el.innerHTML = `
    <button class="close link" id="insp-close">close</button>
    <div class="title">${escapeHtml(s.name)}</div>
    <div class="sub">${escapeHtml(s.sub)}${s.sub ? " · " : ""}${fmtLat(s.lat)} ${fmtLon(s.lon)}</div>
    <div class="sub">${s.tz ? `${escapeHtml(s.tz)} · ${formatOffset(dev.off)}${abbr ? ` (${abbr})` : ""}${dev.dst ? " · daylight saving" : ""}${overridden ? " · <b>what-if</b>" : ""}` : "no zone"}</div>
    ${s.note ? `<p class="note story">${escapeHtml(s.note.text)} <a href="${escapeHtml(s.note.link.href)}" target="_blank" rel="noopener">${escapeHtml(s.note.link.label)}</a></p>` : ""}
    <table style="margin-top:8px">
      <tr><td>Clock</td><td class="big">${hhmm(t, dev.off)}</td></tr>
      <tr><td>Actual solar time <span class="sub">(sundial)</span></td><td>${actualSolar}</td></tr>
      <tr><td>Mean solar time <span class="sub">(longitude only)</span></td><td>${meanSolar}</td></tr>
    </table>
    <div class="verdict">The clock is <b>${formatDuration(Math.abs(dev.total), false)} ${ahead ? "ahead of" : "behind"}</b> the ${state.eot ? "actual" : "mean"} sun:
      the sun is highest at <b>${solarNoonClock}</b> on the clock${state.eot ? "" : " (actual sun)"}.</div>
    <table class="why">
      <tr><td>Zone meridian ${fmtLon(ref)}, this place ${Math.abs(delta).toFixed(1)}° ${delta < 0 ? "west" : "east"} of it (4 min per degree)</td><td>${formatDuration(dev.longitude)}</td></tr>
      <tr><td>Daylight saving time</td><td>${formatDuration(dev.dst)}</td></tr>
      ${state.eot ? `<tr><td>Equation of time today (sun ${formatDuration(Math.abs(sn.eotMinutes), false)} ${sn.eotMinutes >= 0 ? "early" : "late"})</td><td>${formatDuration(dev.eot)}</td></tr>` : ""}
      <tr class="total"><td>Clock minus sun</td><td>${formatDuration(dev.total)}</td></tr>
    </table>
    ${s.tz ? zoneFit(s) : ""}
    <h2>This day, on the local clock</h2>
    <table>
      <tr><td>Sunrise</td><td>${clock(ev.sun.rise)}</td></tr>
      <tr><td>Solar noon</td><td>${solarNoonClock} <span class="sub">(${ev.sun.noonAltitude.toFixed(1)}° high)</span></td></tr>
      <tr><td>Sunset</td><td>${clock(ev.sun.set)}</td></tr>
      <tr><td>Day length</td><td>${dayLen}</td></tr>
      <tr><td>Civil twilight</td><td>${clock(ev.sun.civilDawn)} – ${clock(ev.sun.civilDusk)}</td></tr>
      <tr><td>Sun now</td><td>${sunAlt.toFixed(1)}° ${sunAlt > -0.833 ? "above" : "below"} horizon</td></tr>
      <tr><td>Moonrise · moonset</td><td>${clock(ev.moon.rise)} · ${clock(ev.moon.set)}</td></tr>
      <tr><td>Moon now</td><td>${Math.round(m.illumination * 100)}% lit, ${m.waxing ? "waxing" : "waning"}, ${moonAlt.toFixed(0)}°</td></tr>
    </table>
    <div class="actions">
      <button id="insp-pin" ${isPinned || state.pins.length >= MAX_PINS ? "disabled" : ""}>${isPinned ? "Pinned" : "Pin to compare"}</button>
      <button id="insp-fly">Fly here</button>
    </div>
    ${s.tz ? `<p class="note">What if ${escapeHtml(s.tz)} used <select id="insp-override">${overrideOptions(s.tz)}</select></p>` : ""}
    ${legal ? `<p class="note">${escapeHtml(legal.note)} Shown: ${state.whatIf.legalTime ? "Ukraine's legal time" : "the clocks in use (Moscow time)"}; switch under Layers.</p>` : ""}
    ${s.tz === "Asia/Urumqi" ? `<p class="note">Xinjiang: the tz database follows the local "Xinjiang time" (UTC+6); official clocks show Beijing time (UTC+8). Use the what-if to compare.</p>` : ""}
  `;
  $("insp-close").onclick = () => select(null);
  $("insp-fly").onclick = () => globe.flyTo(s.lat, s.lon, Math.min(globe.controls.view.range, 0.8));
  const pin = $<HTMLButtonElement>("insp-pin");
  pin.onclick = () => addPin(s);
  const ov = document.getElementById("insp-override") as HTMLSelectElement | null;
  if (ov && s.tz) {
    const tz = s.tz;
    ov.onchange = () => setOverride(tz, ov.value === "" ? null : Number(ov.value));
  }
}

function overrideOptions(tz: string): string {
  const current = state.whatIf.overrides.get(tz);
  let html = `<option value="">its real rules</option>`;
  for (let m = -12 * 60; m <= 14 * 60; m += 30) {
    html += `<option value="${m}" ${current === m ? "selected" : ""}>${formatOffset(m)}</option>`;
  }
  return html;
}

function setOverride(tz: string, minutes: number | null): void {
  if (minutes === null) state.whatIf.overrides.delete(tz);
  else state.whatIf.overrides.set(tz, minutes);
  whatIfChanged();
}

function whatIfChanged(): void {
  state.whatIfVersion++;
  seriesCache.clear();
  updateZoneOffsets();
  renderOverrides();
  scheduleUi();
  scheduleHash();
}

function renderOverrides(): void {
  const el = $("overrides");
  if (state.whatIf.overrides.size === 0) {
    el.innerHTML = "Select a place to give its zone another offset.";
    return;
  }
  el.innerHTML = "";
  for (const [tz, m] of state.whatIf.overrides) {
    const row = document.createElement("div");
    row.className = "ov";
    row.innerHTML = `<span>${escapeHtml(tz)} → ${formatOffset(m)}</span>`;
    const b = document.createElement("button");
    b.className = "link";
    b.textContent = "reset";
    b.onclick = () => setOverride(tz, null);
    row.appendChild(b);
    el.appendChild(row);
  }
}

// ---------- compare ----------

const seriesCache = new Map<string, YearSeries>();
function seriesFor(p: Spot, color: string, year: number): YearSeries {
  const key = `${p.lat},${p.lon},${p.tz},${year},${color}`;
  let s = seriesCache.get(key);
  if (!s) {
    s = yearSeries(p.name, color, p.lat, p.lon, year, (ms) => offsetOf(p.tz, ms));
    seriesCache.set(key, s);
  }
  return s;
}

function renderCompare(): void {
  const el = $("compare");
  if (state.pins.length === 0) { el.hidden = true; return; }
  el.hidden = false;
  const t = state.time;
  const sn = sun(t);
  const rows = state.pins.map((p, i) => {
    const off = offsetOf(p.tz, t);
    const ev = dayEvents(p, localDayStart(t, (ms) => offsetOf(p.tz, ms)));
    const c = (ms: number | null) => (ms === null ? "—" : hhmm(ms, offsetOf(p.tz, ms)));
    const dev = deviation(p, t, sn.eotMinutes);
    const len = ev.sun.polar === "day" ? "24 h" : ev.sun.polar === "night" ? "0 h" : formatDuration(ev.sun.dayLengthHours * 60, false);
    return `<tr><td><span class="swatch" style="background:${PIN_COLORS[i]}"></span>${escapeHtml(p.name)}</td>
      <td>${hhmm(t, off)}</td><td>${formatDuration(dev.total)}</td><td>${c(ev.sun.rise)}</td><td>${c(ev.sun.noon)}</td><td>${c(ev.sun.set)}</td><td>${len}</td>
      <td><button class="link" data-unpin="${i}" title="Remove">×</button></td></tr>`;
  });
  $("compare-table").innerHTML = `<tr><th>Place</th><th>Clock</th><th>Clock − sun</th><th>Sunrise</th><th>Noon</th><th>Sunset</th><th>Day</th><th></th></tr>${rows.join("")}`;
  for (const b of $("compare-table").querySelectorAll<HTMLButtonElement>("[data-unpin]")) {
    b.onclick = () => { state.pins.splice(Number(b.dataset["unpin"]), 1); pinsChanged(); };
  }
  const year = new Date(t).getUTCFullYear();
  const series = state.pins.map((p, i) => seriesFor(p, PIN_COLORS[i]!, year));
  const currentDay = Math.floor((t - Date.UTC(year, 0, 1)) / DAY);
  const chart = $("chart");
  chart.replaceChildren(renderYearChart(series, year, currentDay, (day) => {
    const timeOfDay = ((t % DAY) + DAY) % DAY;
    setTime(Date.UTC(year, 0, 1) + day * DAY + timeOfDay);
  }));
}

function addPin(s: Spot): void {
  if (state.pins.length >= MAX_PINS || state.pins.some((p) => p.lat === s.lat && p.lon === s.lon)) return;
  state.pins.push(s);
  pinsChanged();
}

function pinsChanged(): void {
  labelsDirty = true;
  scheduleUi();
  scheduleHash();
}

// ---------- selection ----------

function select(s: Spot | null, fly = false): void {
  state.selected = s;
  globe.setMarker(s ? s.lat : null, s?.lon ?? 0);
  const id = s && zoneMap && s.tz ? zoneMap.tzids.indexOf(s.tz) + 1 : 0;
  globe.setSelectedZone(id);
  if (s && fly) globe.flyTo(s.lat, s.lon, Math.min(globe.controls.view.range, 1.2));
  labelsDirty = true;
  renderClock();
  syncTimeInputs();
  scheduleUi();
  scheduleHash();
}

// ---------- labels ----------

let labelsDirty = true;
const labelPool: HTMLDivElement[] = [];
const labelPlace = new WeakMap<HTMLDivElement, Spot | Place>();

function updateLabels(): void {
  labelsDirty = false;
  const layer = $("labels");
  const out: { text: string; time: string; x: number; y: number; cls: string; target: Spot | Place | null }[] = [];
  const boxes: [number, number, number, number][] = [];
  const fits = (x: number, y: number, w: number) => {
    const b: [number, number, number, number] = [x - w / 2, y - 18, x + w / 2, y];
    for (const o of boxes) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false;
    boxes.push(b);
    return true;
  };
  const add = (name: string, lat: number, lon: number, cls: string, target: Spot | Place | null, time: string, force: boolean) => {
    const p = globe.project(lat, lon);
    if (!p) return;
    const w = (name.length + time.length) * 6.8 + 14;
    if (!fits(p.x, p.y, w) && !force) return;
    out.push({ text: name, time, x: p.x, y: p.y, cls, target });
  };
  const t = state.time;
  // Name the sunrise/sunset lines (now and, if shown, 1–3 h ahead) where they cross the latitude in view.
  if (state.twilight) {
    const lat = globe.controls.state.lat;
    for (let k = 0; k <= (state.ahead ? 3 : 0); k++) {
      const sk = sun(t + k * HOUR);
      const lines = terminatorLongitudes(lat, sk.declination, sk.subsolarLon);
      if (!lines) continue;
      const when = k === 0 ? "now" : `+${k} h`;
      add(`sunrise ${when}`, lat, lines.rise, `terminator${k ? " ahead" : ""}`, null, "", true);
      add(`sunset ${when}`, lat, lines.set, `terminator${k ? " ahead" : ""}`, null, "", true);
    }
  }
  if (state.dayNight) {
    const sn = sun(t);
    add("☀ sun overhead", sn.declination, sn.subsolarLon, "sun", null, "", true);
  }
  for (const p of state.pins) add(p.name, p.lat, p.lon, "pinned big", p, hhmm(t, offsetOf(p.tz, t)), true);
  const s = state.selected;
  if (s && !state.pins.includes(s)) add(s.name, s.lat, s.lon, "pinned big", s, hhmm(t, offsetOf(s.tz, t)), true);
  if (state.labels) {
    const alt = globe.camera.position.length() - 1;
    const minPop = alt > 2.5 ? 5e6 : alt > 1.2 ? 2e6 : alt > 0.6 ? 6e5 : alt > 0.25 ? 1.5e5 : alt > 0.12 ? 4e4 : 0;
    for (const pl of places) {
      if (pl.population < minPop || out.length > 70) break;
      if (s && s.lat === pl.lat && s.lon === pl.lon) continue;
      if (state.pins.some((q) => q.lat === pl.lat && q.lon === pl.lon)) continue;
      add(pl.name, pl.lat, pl.lon, pl.population > 5e6 ? "big" : "", pl, "", false);
    }
  }
  while (labelPool.length < out.length) {
    const d = document.createElement("div");
    d.className = "label";
    layer.appendChild(d);
    labelPool.push(d);
  }
  labelPool.forEach((d, i) => {
    const l = out[i];
    if (!l) { d.style.display = "none"; return; }
    d.style.display = "";
    d.className = `label ${l.cls}`;
    d.style.left = `${l.x}px`;
    d.style.top = `${l.y}px`;
    d.innerHTML = `${escapeHtml(l.text)}${l.time ? `<span class="t">${l.time}</span>` : ""}`;
    if (l.target) labelPlace.set(d, l.target);
    else labelPlace.delete(d);
  });
}

/** The place whose label (name or dot) is under a client-space point, topmost first. */
function labelAt(x: number, y: number): Spot | Place | null {
  for (let i = labelPool.length - 1; i >= 0; i--) {
    const d = labelPool[i]!;
    if (d.style.display === "none") continue;
    const r = d.getBoundingClientRect();
    const target = labelPlace.get(d);
    if (target && x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) return target;
  }
  return null;
}

// ---------- batching UI updates ----------

let uiScheduled = false;
let lastUi = 0;
function scheduleUi(): void {
  if (uiScheduled) return;
  uiScheduled = true;
  const wait = Math.max(0, 120 - (performance.now() - lastUi)); // ≤ 8 panel updates a second while playing
  setTimeout(() => {
    uiScheduled = false;
    lastUi = performance.now();
    renderInspector();
    renderCompare();
    labelsDirty = true;
  }, wait);
}

// ---------- URL hash ----------

let hashTimer = 0;
function scheduleHash(): void {
  clearTimeout(hashTimer);
  hashTimer = window.setTimeout(writeHash, 400);
}

function writeHash(): void {
  const v = globe.controls.state;
  const spot = (s: Spot) => `${s.name}@${s.lat.toFixed(4)},${s.lon.toFixed(4)}${s.tz ? `@${s.tz}` : ""}`;
  const q = new URLSearchParams();
  q.set("t", new Date(state.time).toISOString().slice(0, 16) + "Z");
  q.set("cam", `${v.lat.toFixed(3)},${v.lon.toFixed(3)},${v.range.toFixed(4)}${v.tilt > 0.5 ? `,${v.tilt.toFixed(0)}` : ""}`);
  if (state.selected) q.set("sel", spot(state.selected));
  if (state.pins.length) q.set("pins", state.pins.map(spot).join("|"));
  q.set("ov", String(state.overlay));
  if (state.dayNight) q.set("mode", "daynight");
  if (!state.eot) q.set("eot", "0");
  if (state.whatIf.dst !== "real") q.set("dst", state.whatIf.dst);
  if (!state.whatIf.legalTime) q.set("crimea", "clocks");
  if (state.whatIf.overrides.size) q.set("whatif", [...state.whatIf.overrides].map(([tz, m]) => `${tz}=${m}`).join("|"));
  history.replaceState(null, "", `#${q.toString()}`);
}

let wantDayNight = false;
function readHash(): { cam?: number[] } {
  const q = new URLSearchParams(location.hash.slice(1));
  const parseSpot = (s: string): Spot | null => {
    const [name, ll, tz] = s.split("@");
    const [lat, lon] = (ll ?? "").split(",").map(Number);
    if (!name || lat === undefined || lon === undefined || Number.isNaN(lat) || Number.isNaN(lon)) return null;
    const pl = findPlace(places, name);
    if (pl && Math.abs(pl.lat - lat) < 1e-3 && Math.abs(pl.lon - lon) < 1e-3) return spotFromPlace(pl);
    return { ...spotFromPoint(lat, lon), name, tz: tz ?? (zoneMap ? tzAt(zoneMap, lat, lon) : null) };
  };
  const t = q.get("t");
  if (t && !Number.isNaN(Date.parse(t))) state.time = Date.parse(t);
  const ov = q.get("ov");
  if (ov !== null) state.overlay = Number(ov) as Overlay;
  if (q.get("eot") === "0") state.eot = false;
  const dst = q.get("dst") ?? (q.get("nodst") === "1" ? "never" : null); // nodst=1: links from before
  if (dst === "never" || dst === "always") state.whatIf.dst = dst;
  if (q.get("crimea") === "clocks") state.whatIf.legalTime = false;
  wantDayNight = q.get("mode") === "daynight";
  for (const kv of (q.get("whatif") ?? "").split("|").filter(Boolean)) {
    const [tz, m] = kv.split("=");
    if (tz && m !== undefined && !Number.isNaN(Number(m))) state.whatIf.overrides.set(tz, Number(m));
  }
  for (const s of (q.get("pins") ?? "").split("|").filter(Boolean)) {
    const p = parseSpot(s);
    if (p && state.pins.length < MAX_PINS) state.pins.push(p);
  }
  const sel = q.get("sel");
  if (sel) state.selected = parseSpot(sel);
  const cam = q.get("cam")?.split(",").map(Number);
  return cam && (cam.length === 3 || cam.length === 4) && cam.every((v) => !Number.isNaN(v)) ? { cam } : {};
}

// ---------- presets ----------

const PRESETS: { label: string; places: [string, string][]; view: [number, number, number]; time?: string }[] = [
  // view: focus lat, lon, range (Earth radii)
  { label: "Spain ↔ Poland", places: [["Vigo", "Spain"], ["Madrid", "Spain"], ["Warsaw", "Poland"], ["Białystok", "Poland"]], view: [47, 8, 1.2] },
  { label: "Germany", places: [["Aachen", "Germany"], ["Hamburg", "Germany"], ["Berlin", "Germany"], ["Görlitz", "Germany"], ["Amsterdam", "Netherlands"]], view: [51.5, 10, 0.45] },
  { label: "China, one zone", places: [["Kashgar", "China"], ["Lhasa", "China"], ["Shanghai", "China"]], view: [33, 100, 1.4] },
  { label: "Argentina", places: [["Buenos Aires", "Argentina"], ["Mendoza", "Argentina"], ["Ushuaia", "Argentina"]], view: [-38, -62, 1.2] },
];

function renderPresets(): void {
  const el = $("presets");
  for (const pr of PRESETS) {
    const b = document.createElement("button");
    b.textContent = pr.label;
    b.onclick = () => {
      state.pins = [];
      for (const [name, country] of pr.places) {
        const p = findPlace(places, name, country);
        if (p) state.pins.push(spotFromPlace(p));
        else console.warn(`preset place not found: ${name}, ${country}`);
      }
      select(state.pins[0] ?? null);
      globe.flyTo(pr.view[0], pr.view[1], pr.view[2]);
      pinsChanged();
    };
    el.appendChild(b);
  }
}

// ---------- controls ----------

function renderLegend(): void {
  const el = $("legend");
  if (state.dayNight) {
    const band = (c: string, t: string) => `<div class="band"><span style="background:${c}"></span>${t}</div>`;
    el.innerHTML = band("#d9d2b8", "Day: the sun is up") + band("#7f7c74", "Civil twilight (sun 0–6° below)")
      + band("#4b4f5e", "Nautical twilight (6–12°)") + band("#2c3142", "Astronomical twilight (12–18°)") + band("#14182a", "Night");
  } else if (state.overlay === Overlay.SolarDeviation) {
    el.innerHTML = `<div class="legend-bar" style="background:linear-gradient(90deg,#2b6bd9,#f5f2eb,#d9382b)"></div>
      <div class="legend-scale"><span>−3 h</span><span>0</span><span>+3 h</span></div>
      <div class="legend-note">Red: clock ahead of the sun (solar noon after 12:00). Blue: behind. Contours every 30 min.</div>`;
  } else if (state.overlay === Overlay.HoursOff) {
    const label = (k: number) => k === 0 ? "within 30 min: the right zone" : `${k > 0 ? "+" : "−"}${Math.abs(k)} h${k === -2 ? " or more" : k === 4 ? " or more" : ""} ${k > 0 ? "ahead of" : "behind"} the sun`;
    el.innerHTML = HOURS_OFF_COLORS.slice().reverse().map(([k, c]) => `<div class="band"><span style="background:${c}"></span>${label(k)}</div>`).join("")
      + `<div class="legend-note">The clock against the mean sun (longitude only), in whole hours. Try Daylight saving under What if.</div>`;
  } else if (state.overlay === Overlay.Offsets) {
    el.innerHTML = `<div class="legend-bar" style="background:linear-gradient(90deg,hsl(0 55% 60%),hsl(60 55% 60%),hsl(120 55% 60%),hsl(180 55% 60%),hsl(240 55% 60%),hsl(300 55% 60%))"></div>
      <div class="legend-scale"><span>UTC−12</span><span>UTC+14</span></div>
      <div class="legend-note">One colour per offset; paler: half- and quarter-hour offsets.</div>`;
  } else el.innerHTML = "";
}

function applyOptions(): void {
  globe.setOptions({
    overlay: state.overlay, overlayAlpha: state.alpha, useEot: state.eot, grid: state.grid, twilight: state.twilight,
    borders: state.borders, ahead: state.ahead, simpleLight: state.dayNight !== null,
  });
  renderLegend();
  syncLayerInputs();
  labelsDirty = true;
}

function syncLayerInputs(): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="overlay"]')) r.checked = Number(r.value) === state.overlay;
  $<HTMLInputElement>("grid").checked = state.grid;
  $<HTMLInputElement>("twilight").checked = state.twilight;
  $<HTMLInputElement>("ahead").checked = state.ahead;
  $<HTMLInputElement>("borders").checked = state.borders;
  const b = $("daynight");
  b.setAttribute("aria-pressed", String(state.dayNight !== null));
  b.classList.toggle("on", state.dayNight !== null);
}

/** Switch the plain day & night view on or off; switching off restores the layers from before. */
function setDayNight(on: boolean): void {
  if (on === (state.dayNight !== null)) return;
  if (on) {
    state.dayNight = { overlay: state.overlay, grid: state.grid, twilight: state.twilight, ahead: state.ahead, borders: state.borders };
    Object.assign(state, { overlay: Overlay.None, grid: false, twilight: false, ahead: false, borders: false });
  } else {
    Object.assign(state, state.dayNight);
    state.dayNight = null;
  }
  applyOptions();
  scheduleHash();
}

function bindControls(): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="overlay"]')) {
    r.checked = Number(r.value) === state.overlay;
    r.onchange = () => { state.dayNight = null; state.overlay = Number(r.value) as Overlay; applyOptions(); scheduleHash(); };
  }
  const check = (id: string, get: () => boolean, set: (v: boolean) => void) => {
    const el = $<HTMLInputElement>(id);
    el.checked = get();
    el.onchange = () => { state.dayNight = null; set(el.checked); applyOptions(); scheduleUi(); scheduleHash(); };
  };
  check("eot", () => state.eot, (v) => (state.eot = v));
  check("borders", () => state.borders, (v) => (state.borders = v));
  check("grid", () => state.grid, (v) => (state.grid = v));
  check("twilight", () => state.twilight, (v) => (state.twilight = v));
  check("labels-on", () => state.labels, (v) => (state.labels = v));
  check("ahead", () => state.ahead, (v) => (state.ahead = v));
  const crimea = $<HTMLSelectElement>("crimea");
  crimea.value = state.whatIf.legalTime ? "legal" : "clocks";
  crimea.onchange = () => { state.whatIf.legalTime = crimea.value === "legal"; globe.setLegalTime(state.whatIf.legalTime); whatIfChanged(); };
  const dst = $<HTMLSelectElement>("dst");
  dst.value = state.whatIf.dst;
  dst.onchange = () => { state.whatIf.dst = dst.value as Dst; whatIfChanged(); };
  // Side panels end above the time bar, however many rows it wraps to.
  const bar = $("timebar");
  new ResizeObserver(() => document.documentElement.style.setProperty("--above-bar", `${innerHeight - bar.getBoundingClientRect().top + 8}px`)).observe(bar);
  const opacity = $<HTMLInputElement>("opacity");
  opacity.oninput = () => { state.alpha = Number(opacity.value); applyOptions(); };

  const play = $<HTMLButtonElement>("play");
  const togglePlay = () => { state.playing = !state.playing; play.textContent = state.playing ? "❚❚" : "▶"; };
  play.onclick = togglePlay;
  const speed = $<HTMLSelectElement>("speed");
  speed.onchange = () => (state.speed = speed.value);
  state.speed = speed.value;

  $<HTMLInputElement>("date").onchange = (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    const timeOfDay = ((state.time % DAY) + DAY) % DAY;
    setTime(Date.parse(`${v}T00:00:00Z`) + timeOfDay);
  };
  $<HTMLInputElement>("day").oninput = (e) => {
    const year = new Date(state.time).getUTCFullYear();
    const timeOfDay = ((state.time % DAY) + DAY) % DAY;
    setTime(Date.UTC(year, 0, 1) + Number((e.target as HTMLInputElement).value) * DAY + timeOfDay, true);
    syncTimeInputs();
  };
  $<HTMLInputElement>("time").oninput = (e) => {
    const dayStart = Math.floor(state.time / DAY) * DAY;
    setTime(dayStart + Number((e.target as HTMLInputElement).value) * MINUTE, true);
    syncTimeInputs();
  };
  $("now").onclick = () => setTime(Date.now());
  $("daynight").onclick = () => setDayNight(state.dayNight === null);
  const localTime = $<HTMLInputElement>("local-time");
  localTime.onchange = () => setTime(timeOnClock(state.time, localClockOffset(), localTime.value));
  for (const b of document.querySelectorAll<HTMLButtonElement>(".quick [data-date]")) {
    b.onclick = () => {
      const year = new Date(state.time).getUTCFullYear();
      const timeOfDay = ((state.time % DAY) + DAY) % DAY;
      setTime(Date.parse(`${year}-${b.dataset["date"]}T00:00:00Z`) + timeOfDay);
    };
  }
  $("compare-clear").onclick = () => { state.pins = []; pinsChanged(); };

  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    if (e.key === " ") { e.preventDefault(); togglePlay(); }
    else if (e.key === "ArrowRight") setTime(state.time + (e.shiftKey ? DAY : 15 * MINUTE));
    else if (e.key === "ArrowLeft") setTime(state.time - (e.shiftKey ? DAY : 15 * MINUTE));
    else if (e.key === "Escape") select(null);
  });

  // Click (not drag) on the globe selects the label there, else the point. Labels let the pointer
  // through (pointer-events: none) so that a drag starting on one still moves the globe.
  const canvas = globe.renderer.domElement;
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
    e.preventDefault(); // no text selection starting from a drag on the globe
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
    down = null;
    const label = labelAt(e.clientX, e.clientY);
    if (label) {
      select("population" in label ? spotFromPlace(label) : label);
      return;
    }
    const hit = globe.pick(e.clientX, e.clientY);
    if (hit) select(spotFromPoint(hit.lat, hit.lon));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.buttons === 0) canvas.classList.toggle("over-label", labelAt(e.clientX, e.clientY) !== null);
  });
  globe.controls.addEventListener("change", () => { labelsDirty = true; scheduleHash(); });

  // Search
  const input = $<HTMLInputElement>("search");
  const results = $<HTMLUListElement>("results");
  let found: Place[] = [];
  let active = 0;
  const show = () => {
    results.hidden = found.length === 0;
    results.innerHTML = found.map((p, i) =>
      `<li data-i="${i}" class="${i === active ? "active" : ""}">${escapeHtml(p.name)} <small>${escapeHtml([p.region, p.country].filter(Boolean).join(", "))}</small></li>`).join("");
  };
  const choose = (p: Place | undefined) => {
    if (!p) return;
    select(spotFromPlace(p), true);
    input.value = "";
    found = [];
    show();
    input.blur();
  };
  input.oninput = () => { found = searchPlaces(places, input.value); active = 0; show(); };
  input.onkeydown = (e) => {
    if (e.key === "ArrowDown") { active = Math.min(found.length - 1, active + 1); show(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); show(); e.preventDefault(); }
    else if (e.key === "Enter") choose(found[active]);
    else if (e.key === "Escape") { found = []; show(); }
  };
  results.onmousedown = (e) => {
    const li = (e.target as HTMLElement).closest("li");
    if (li) choose(found[Number(li.dataset["i"])]);
  };

  $("about").onclick = () => {
    const dlg = $<HTMLDialogElement>("about-dialog");
    dlg.innerHTML = `
      <h2>About</h2>
      <p>Zeitenwende: clock time vs. sun time on a globe. The code is MIT-licensed. Time zone rules come from your browser's own IANA tz database.</p>
      <h2>Data</h2>
      <ul>${(sources as { title: string; homepage: string; license: string; attribution: string }[])
        .filter((s, i, all) => all.findIndex((o) => o.attribution === s.attribution) === i)
        .map((s) => `<li>${escapeHtml(s.attribution)} — <a href="${s.homepage}" target="_blank" rel="noopener">source</a>, ${escapeHtml(s.license)}</li>`).join("")}</ul>
      <p>The zone map, zone list and borders in <code>data/zones/</code> are derived from timezone-boundary-builder and
        published under the <a href="licenses/ODbL-1.0.txt" target="_blank">Open Database License 1.0</a>; their contents under the
        <a href="licenses/DbCL-1.0.txt" target="_blank">Database Contents License 1.0</a>.
        They can be rebuilt with <code>npm run data</code>.</p>
      <p>Software: <a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (<a href="licenses/three.js-MIT.txt" target="_blank">MIT</a>).</p>
      <form method="dialog"><button>Close</button></form>`;
    dlg.showModal();
  };
}

/** Zone id pairs whose shared border is not a border under legal time (Crimea – mainland Ukraine). */
function legalBorderPairs(map: ZoneMap): [number, number][] {
  const id = (tz: string) => map.tzids.indexOf(tz) + 1;
  return Object.entries(LEGAL_TIME).map(([tz, l]) => [id(tz), id(l.rules)] as [number, number]).filter(([a, b]) => a > 0 && b > 0);
}

// ---------- start ----------

async function start(): Promise<void> {
  $("clock").textContent = "Loading…";
  const [meta, png, borders, placesFile] = await Promise.all([
    fetch("data/zones/zones.json").then((r) => r.json() as Promise<ZonesMeta>),
    fetch("data/zones/zone-ids.png").then((r) => r.arrayBuffer()),
    fetch("data/zones/borders.json").then((r) => r.json() as Promise<{ lines: { tz: number; other: number; coords: number[] }[] }>),
    fetch("data/places/places.json").then((r) => r.json() as Promise<PlacesFile>),
  ]);
  const decoded = await decodeZonePng(new Uint8Array(png));
  zoneMap = { ...decoded, tzids: meta.tzids };
  places = parsePlaces(placesFile);
  globe.setZoneMap(zoneMap);
  globe.setBorders(borders.lines, legalBorderPairs(zoneMap));

  const view = readHash();
  if (view.cam) {
    const [lat = 45, lon = 10, range = 2.4, tilt = 0] = view.cam;
    globe.controls.set({ focus: latLonToVector(lat, lon), range });
    globe.controls.set({ tilt: (tilt * Math.PI) / 180 });
  }
  globe.setLegalTime(state.whatIf.legalTime);
  bindControls();
  if (wantDayNight) setDayNight(true);
  renderPresets();
  renderOverrides();
  applyOptions();
  if (state.selected) select(state.selected);
  setTime(state.time);
  requestAnimationFrame(tick);

  nightTexture = globe.loadTexture(NIGHT_URL, 8192).then((t) => globe.setNightTexture(t), imageryMissing);
}

start().catch((e: unknown) => {
  console.error(e);
  $("clock").textContent = `Failed to load: ${String(e)}. Did you run "npm run data"?`;
});

// For debugging in the console, and for tools/media.ts.
Object.assign(window, { app: { state, globe, HOUR, setTime, texturesReady: () => Promise.all([dayTextures, nightTexture]) } });
