// Year chart: sunrise, solar noon and sunset on the local clock, for each compared place.
import { DAY, HOUR, MINUTE, sunDay } from "./astro.ts";

export interface YearSeries {
  name: string;
  color: string;
  /** Per day of the year, clock hours (0..24) or null when the event does not happen. */
  rise: (number | null)[];
  set: (number | null)[];
  noon: (number | null)[];
}

/** Clock hours of an instant, on a clock whose offset (minutes) at that instant is `offsetAt(ms)`. */
function clockHours(ms: number, offsetAt: (ms: number) => number): number {
  const local = ms + offsetAt(ms) * MINUTE;
  return (((local % DAY) + DAY) % DAY) / HOUR;
}

export function yearSeries(name: string, color: string, lat: number, lon: number, year: number, offsetAt: (ms: number) => number): YearSeries {
  const days = daysInYear(year);
  const rise: (number | null)[] = [], set: (number | null)[] = [], noon: (number | null)[] = [];
  for (let d = 0; d < days; d++) {
    const midnightUtc = Date.UTC(year, 0, 1 + d);
    const start = midnightUtc - offsetAt(midnightUtc + 12 * HOUR) * MINUTE;
    const s = sunDay(lat, lon, start);
    rise.push(s.rise === null ? null : clockHours(s.rise, offsetAt));
    set.push(s.set === null ? null : clockHours(s.set, offsetAt));
    noon.push(clockHours(s.noon, offsetAt));
  }
  return { name, color, rise, set, noon };
}

export function daysInYear(year: number): number {
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY;
}

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

export function renderYearChart(series: YearSeries[], year: number, currentDay: number, onPick: (day: number) => void): SVGSVGElement {
  const W = 560, H = 250, L = 34, R = 8, T = 10, B = 22;
  const days = daysInYear(year);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.classList.add("year-chart");
  const x = (d: number) => L + (d / (days - 1)) * (W - L - R);
  const y = (h: number) => T + (1 - h / 24) * (H - T - B);
  const el = (name: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text) e.textContent = text;
    svg.appendChild(e);
    return e;
  };
  for (let h = 0; h <= 24; h += 3) {
    el("line", { x1: L, x2: W - R, y1: y(h), y2: y(h), class: h === 12 ? "grid noon" : "grid" });
    el("text", { x: L - 5, y: y(h) + 3.5, class: "tick", "text-anchor": "end" }, `${String(h).padStart(2, "0")}:00`);
  }
  for (let m = 0; m < 12; m++) {
    const d = (Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / DAY;
    el("line", { x1: x(d), x2: x(d), y1: T, y2: H - B, class: "grid" });
    el("text", { x: x(d + 14), y: H - 7, class: "tick", "text-anchor": "middle" }, MONTHS[m]!);
  }
  const path = (vals: (number | null)[]) => {
    let dStr = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      // Break the line where the value wraps around midnight.
      const prev = i > 0 ? vals[i - 1] : null;
      if (pen && prev !== null && prev !== undefined && Math.abs(v - prev) > 12) pen = false;
      dStr += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return dStr;
  };
  for (const s of series) {
    el("path", { d: path(s.noon), stroke: s.color, class: "series noon" });
    el("path", { d: path(s.rise), stroke: s.color, class: "series" });
    el("path", { d: path(s.set), stroke: s.color, class: "series" });
  }
  el("line", { x1: x(currentDay), x2: x(currentDay), y1: T, y2: H - B, class: "today" });
  const hit = el("rect", { x: L, y: T, width: W - L - R, height: H - T - B, class: "hit" });
  hit.addEventListener("click", (ev) => {
    const r = svg.getBoundingClientRect();
    const px = (((ev as MouseEvent).clientX - r.left) / r.width) * W;
    onPick(Math.max(0, Math.min(days - 1, Math.round(((px - L) / (W - L - R)) * (days - 1)))));
  });
  return svg;
}
