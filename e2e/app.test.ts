// End-to-end tests: start Vite, drive the app in Chromium with software WebGL, or in Firefox.
//   npm run test:e2e            (CHROME=/path/to/chrome to choose the browser)
//   npm run test:e2e:firefox    (FIREFOX=/path/to/firefox to choose the browser)
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, firefox, type Browser, type Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

before(async () => {
  server = await createServer({ root: new URL("..", import.meta.url).pathname, server: { port: 0 }, logLevel: "error" });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  browser = process.env["BROWSER"] === "firefox"
    ? await firefox.launch({ executablePath: process.env["FIREFOX"] ?? join(homedir(), ".cache/ms-playwright/firefox-1586/firefox/firefox") })
    : await chromium.launch({
      executablePath: process.env["CHROME"] ?? join(homedir(), ".cache/ms-playwright/chromium-1259/chrome-linux64/chrome"),
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}#t=2026-12-21T11:00Z&cam=50,10,1`);
  await page.waitForFunction(() => !document.getElementById("clock")?.textContent?.includes("Loading"), null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
});

after(async () => {
  await browser?.close();
  await server?.close();
});

/** Screen position of a visible label by its text. */
async function labelPos(name: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(".label", { hasText: name }).first().boundingBox();
  assert.ok(box, `label ${name} visible`);
  return { x: box.x + box.width / 2, y: box.y + box.height - 3 };
}

/** Wait until a flick has spun out (fast browsers turn a quick drag into one). */
const resting = () => page.waitForFunction(() => !(window as unknown as { app: { globe: { controls: { spinning: boolean } } } }).app.globe.controls.spinning);

const camera = () => page.evaluate(() => {
  const p = (window as unknown as { app: { globe: { camera: { position: { x: number; y: number; z: number } } } } }).app.globe.camera.position;
  return [p.x, p.y, p.z];
});

test("dragging across the globe and over labels selects no text and moves the camera", async () => {
  const before = await camera();
  const start = await labelPos("Berlin");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(start.x - i * 30, start.y + i * 12);
  await page.mouse.up();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.getSelection()?.toString() ?? ""), "");
  const after = await camera();
  assert.ok(Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!, after[2]! - before[2]!) > 0.05, "camera moved");
});

test("clicking a label selects that place", async () => {
  await resting();
  const pos = await labelPos("Paris");
  await page.mouse.click(pos.x, pos.y);
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#inspector .title").textContent(), "Paris");
});

type Pick = { lat: number; lon: number } | null;
const pick = (x: number, y: number) => page.evaluate(([px, py]) =>
  (window as unknown as { app: { globe: { pick(x: number, y: number): Pick } } }).app.globe.pick(px!, py!), [x, y]);
const near = (a: Pick, b: Pick, tolDeg: number) => !!a && !!b && Math.abs(a.lat - b.lat) < tolDeg && Math.abs(a.lon - b.lon) < tolDeg;

test("the grabbed place stays under the pointer while dragging", async () => {
  const from = { x: 700, y: 450 }, to = { x: 540, y: 560 };
  const grabbed = await pick(from.x, from.y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  const during = await pick(to.x, to.y);
  await page.waitForTimeout(300); // hold still, then release: no spin
  await page.mouse.up();
  assert.ok(near(grabbed, during, 0.05), `${JSON.stringify(grabbed)} vs ${JSON.stringify(during)}`);
});

test("the wheel zooms toward the pointer", async () => {
  const at = { x: 900, y: 380 };
  const before = await pick(at.x, at.y);
  const r0 = Math.hypot(...(await camera()));
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(300);
  const r1 = Math.hypot(...(await camera()));
  assert.ok(r1 < r0, "closer");
  assert.ok(near(before, await pick(at.x, at.y), 0.05), "same place under the pointer");
});

test("a flick keeps the globe turning for a moment", async () => {
  // Replayed inside the page at 60 Hz: Playwright's own moves are too slow under software WebGL
  // to look like a flick (a pause before release rightly cancels the spin).
  await page.evaluate(async () => {
    const canvas = document.querySelector("#globe canvas")!;
    const ev = (type: string, x: number) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 7, clientX: x, clientY: 450, buttons: type === "pointerup" ? 0 : 1, bubbles: true, isPrimary: true, pointerType: "mouse",
    }));
    ev("pointerdown", 600);
    for (let i = 1; i <= 5; i++) {
      await new Promise((r) => setTimeout(r, 16));
      ev("pointermove", 600 + i * 40);
    }
    ev("pointerup", 800);
  });
  // Software WebGL renders only a few frames a second here, so poll generously.
  const dist = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
  const released = await camera();
  let moved = false;
  for (let i = 0; i < 30 && !moved; i++) {
    await page.waitForTimeout(100);
    moved = dist(released, await camera()) > 1e-3;
  }
  assert.ok(moved, "still moving after release");
  // Frames are rare here, so equal positions prove nothing: ask the controls.
  let resting = false;
  for (let i = 0; i < 120 && !resting; i++) {
    await page.waitForTimeout(250);
    resting = await page.evaluate(() => !(window as unknown as { app: { globe: { controls: { spinning: boolean } } } }).app.globe.controls.spinning);
  }
  assert.ok(resting, "and comes to rest");
});

test("right-drag tilts the view when close to the ground, and the focus stays put", async () => {
  type Ctl = { controls: { state: { lat: number; lon: number; range: number; tilt: number }; set(v: { range: number }): void } };
  const state = () => page.evaluate(() => (window as unknown as { app: { globe: Ctl } }).app.globe.controls.state);
  await page.evaluate(() => (window as unknown as { app: { globe: Ctl } }).app.globe.controls.set({ range: 0.08 }));
  const before = await state();
  await page.mouse.move(700, 600);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 6; i++) await page.mouse.move(700, 600 - i * 20);
  await page.mouse.up({ button: "right" });
  const after = await state();
  assert.ok(after.tilt > 30, `tilt ${after.tilt}`);
  assert.ok(Math.abs(after.lat - before.lat) < 1e-6 && Math.abs(after.lon - before.lon) < 1e-6, `focus unchanged: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
});

test("typing a time sets it on the selected place's clock", async () => {
  await page.fill("#search", "Berlin");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  assert.match((await page.locator("#local-zone").textContent()) ?? "", /^Berlin \(UTC\+1\)$/);
  await page.fill("#local-time", "18:00");
  await page.locator("#local-time").dispatchEvent("change");
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#inspector .big").textContent(), "18:00");
  assert.match((await page.locator("#clock").textContent()) ?? "", /UTC 17:00/);
});

test("Crimea is shown as Ukraine, on Kyiv time unless the clocks under occupation are chosen", async () => {
  await page.fill("#search", "Simferopol");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const text = async () => (await page.locator("#inspector").textContent()) ?? "";
  assert.match(await text(), /Crimea, Ukraine/);
  assert.match(await text(), /Europe\/Simferopol · UTC\+2 \(EET\)/);
  assert.match(await text(), /Crimea is Ukraine/);
  await page.selectOption("#crimea", "clocks");
  await page.waitForTimeout(400);
  assert.match(await text(), /Europe\/Simferopol · UTC\+3/);
  await page.selectOption("#crimea", "legal");
});

test("Day & night hides overlay and lines, and switching it off restores them", async () => {
  const checked = (sel: string) => page.locator(sel).isChecked();
  assert.equal(await checked('input[name="overlay"][value="1"]'), true);
  await page.click("#daynight");
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute("#daynight", "aria-pressed"), "true");
  assert.equal(await checked('input[name="overlay"][value="0"]'), true);
  for (const id of ["#grid", "#twilight", "#ahead", "#borders"]) assert.equal(await checked(id), false, id);
  assert.match((await page.locator("#legend").textContent()) ?? "", /Nautical twilight/);
  await page.click("#daynight");
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute("#daynight", "aria-pressed"), "false");
  assert.equal(await checked('input[name="overlay"][value="1"]'), true);
  for (const id of ["#grid", "#twilight", "#ahead", "#borders"]) assert.equal(await checked(id), true, id);
});

test("the time bar's sliders stay put while the clock text changes", async () => {
  const boxes = async () => page.evaluate(() => ["day", "time", "local-time"].map((id) => {
    const r = document.getElementById(id)!.getBoundingClientRect();
    return [r.left, r.width].map((v) => Math.round(v * 10) / 10);
  }));
  const at = (iso: string) => page.evaluate((t) => (window as unknown as { app: { setTime(t: number): void } }).app.setTime(t), Date.parse(iso));
  await at("2026-07-18T00:59Z"); // narrow: "Sat, 18 Jul 2026 · UTC 00:59"
  const a = await boxes();
  await at("2026-09-30T23:48Z"); // wide: "Wed, 30 Sept 2026 · UTC 23:48"
  const b = await boxes();
  await at("2026-05-01T11:11Z");
  const c = await boxes();
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
});

test("Hours off the sun: the Netherlands is 1 h off in standard time and 2 h in summer time", async () => {
  await page.evaluate(() => (window as unknown as { app: { setTime(t: number): void } }).app.setTime(Date.parse("2026-07-15T10:00Z")));
  await page.fill("#search", "Amsterdam");
  await page.keyboard.press("Enter");
  await page.check('input[name="overlay"][value="3"]');
  assert.match((await page.locator("#legend").textContent()) ?? "", /\+2 h ahead of the sun/);
  const fit = page.locator("#inspector table.fit");
  assert.match((await fit.textContent()) ?? "", /Standard time UTC\+1\s*\+1 h\s*40 min ahead\s*Summer time UTC\+2\s*\+2 h\s*1 h 40 min ahead/);
  await page.waitForFunction(() => location.hash.includes("ov=3")); // the hash is written after a short pause

  // Standard time all year: the clock shows 11:00, and is not called CEST any more.
  await page.selectOption("#dst", "never");
  assert.equal(await page.locator("#inspector .big").textContent(), "11:00");
  assert.doesNotMatch((await page.locator("#inspector").textContent()) ?? "", /CEST/);
  await page.waitForFunction(() => location.hash.includes("dst=never"));
  await page.selectOption("#dst", "always");
  await page.evaluate(() => (window as unknown as { app: { setTime(t: number): void } }).app.setTime(Date.parse("2026-01-15T10:00Z")));
  assert.equal(await page.locator("#inspector .big").textContent(), "12:00", "summer time in January");
  await page.selectOption("#dst", "real");
  await page.check('input[name="overlay"][value="1"]');
});

test("the Dortmund Parkplatz on 7.5°E tells its story, with a link to the video", async () => {
  await page.fill("#search", "Parkplatz");
  await page.keyboard.press("Enter");
  const story = page.locator("#inspector .story");
  assert.match((await story.textContent()) ?? "", /Lubach.*7\.5°E/s);
  assert.equal(await story.locator("a").getAttribute("href"), "https://www.youtube.com/watch?v=PCA_VyXCPok");
});

test("missing imagery is explained on screen, not only in the console", async () => {
  const other = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  // What Vite serves for a file that is not there: its HTML page, status 200.
  await other.route("**/data/textures/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!DOCTYPE html>" }));
  await other.goto(page.url());
  const notice = other.locator("#notice");
  await notice.waitFor({ state: "visible", timeout: 60_000 });
  assert.match((await notice.textContent()) ?? "", /npm run data/);
  await other.close();
});

test("no imagery notice when the imagery is there", { skip: !existsSync(new URL("../public/data/textures/blackmarble.jpg", import.meta.url)) && "run npm run data first" }, async () => {
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("#notice").isVisible(), false);
});

test("no errors in the console", () => {
  assert.deepEqual(errors, []);
});
