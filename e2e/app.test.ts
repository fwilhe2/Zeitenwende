// End-to-end tests: start Vite, drive the app in Chromium with software WebGL.
//   npm run test:e2e        (CHROME=/path/to/chrome to choose the browser)
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

before(async () => {
  server = await createServer({ root: new URL("..", import.meta.url).pathname, server: { port: 0 }, logLevel: "error" });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const executablePath = process.env["CHROME"] ?? join(homedir(), ".cache/ms-playwright/chromium-1259/chrome-linux64/chrome");
  browser = await chromium.launch({ executablePath, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}#t=2026-12-21T11:00Z&cam=50,10,2.0`);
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
  const pos = await labelPos("Paris");
  await page.mouse.click(pos.x, pos.y);
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#inspector .title").textContent(), "Paris");
});

test("no errors in the console", () => {
  assert.deepEqual(errors, []);
});
