// Renders the screenshots and animated GIFs in docs/media/ that the README shows.
//
//   npm run media             (needs `npm run data` first, and ffmpeg on the PATH)
//
// Starts its own Vite server and drives the app in Playwright's Chromium with software WebGL
// (CHROME=/path/to/chrome to choose another). Animations are rendered frame by frame at set
// times, so they come out smooth however slow the renderer is. Fails if the page logs an error.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const outDir = join(root, "docs/media");
if (!existsSync(join(root, "public/data/textures/blackmarble.jpg"))) {
  console.error('No Earth imagery: run "npm run data" first.');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const server = await createServer({ root, server: { port: 0 }, logLevel: "error" });
await server.listen();
const base = server.resolvedUrls!.local[0]!;
const executablePath = process.env["CHROME"] ?? join(homedir(), ".cache/ms-playwright/chromium-1259/chrome-linux64/chrome");
const browser = await chromium.launch({ executablePath, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const errors: string[] = [];

type App = { setTime(ms: number): void; texturesReady(): Promise<unknown> };

async function open(hash: string, width: number, height: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${base}#${hash}`);
  await page.waitForFunction(() => !document.getElementById("clock")?.textContent?.includes("Loading"), null, { timeout: 60_000 });
  await settle(page);
  return page;
}

/** Set the time, wait for its textures and two rendered frames. */
async function at(page: Page, iso: string | number): Promise<void> {
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  await page.evaluate(async (t) => {
    const app = (window as unknown as { app: App }).app;
    app.setTime(t);
    await app.texturesReady();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, t);
}

/** Fold the layers panel away, so animations show more of the globe. */
async function foldLayers(page: Page): Promise<void> {
  await page.evaluate(() => { (document.getElementById("layers") as HTMLDetailsElement).open = false; });
}

async function settle(page: Page, ms = 3000): Promise<void> {
  await page.evaluate(() => (window as unknown as { app: App }).app.texturesReady());
  await page.waitForTimeout(ms);
}

async function still(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  report(`${name}.png`);
}

/** Render one frame per time and encode them as a GIF with a palette made from all frames. */
async function gif(page: Page, name: string, times: number[], fps: number, width: number): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "zeitenwende-frames-"));
  try {
    for (const [i, t] of times.entries()) {
      await at(page, t);
      await page.screenshot({ path: join(dir, `${String(i).padStart(4, "0")}.png`) });
    }
    const filter = `scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", join(dir, "%04d.png"), "-vf", filter, join(outDir, `${name}.gif`)]);
    report(`${name}.gif`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function report(file: string): void {
  console.log(`${file}  ${(statSync(join(outDir, file)).size / 1e6).toFixed(1)} MB`);
}

const MIN = 60_000;
const range = (from: string, step: number, count: number) => Array.from({ length: count }, (_, i) => Date.parse(from) + i * step);

// Screenshots.
{
  const page = await open("t=2026-12-21T09:30Z&cam=45,10,2.2", 1400, 860);
  await still(page, "overview");

  await page.getByRole("button", { name: "Spain ↔ Poland" }).click();
  await at(page, "2026-06-21T03:30Z");
  await settle(page);
  await still(page, "spain-poland");

  await page.getByRole("button", { name: "Germany" }).click();
  await at(page, "2026-03-20T06:00Z");
  await settle(page);
  await still(page, "germany");

  await page.getByRole("button", { name: "China, one zone" }).click();
  await page.check('input[name="overlay"][value="2"]');
  await at(page, "2026-12-21T01:00Z");
  await settle(page);
  await still(page, "china-utc-offsets");
  await page.close();
}

// Sunrise over Spain and Poland on the June solstice: the same clock, hours apart.
{
  const page = await open("t=2026-06-21T02:00Z&cam=45,10,2.2", 1400, 860);
  await page.getByRole("button", { name: "Spain ↔ Poland" }).click();
  await settle(page);
  await page.click("#insp-close"); // the compare table says it all
  await page.getByRole("button", { name: "Day & night" }).click();
  await foldLayers(page);
  await settle(page, 1000);
  await gif(page, "sunrise-spain-poland", range("2026-06-21T01:30Z", 5 * MIN, 60), 12, 800);
  await page.close();
}

// A day on the whole Earth in Day & night mode.
{
  const page = await open("t=2026-06-21T00:00Z&cam=25,0,2.6&mode=daynight", 1000, 760);
  await foldLayers(page);
  await gif(page, "day", range("2026-06-21T00:00Z", 30 * MIN, 48), 12, 640);
  await page.close();
}

// A year at 05:00 UTC over Europe, every two weeks: the sunrise line swings with the seasons.
{
  const page = await open("t=2026-01-01T05:00Z&cam=48,12,1.5&ov=0", 1400, 860);
  for (const id of ["#grid", "#ahead", "#borders"]) await page.uncheck(id);
  await foldLayers(page);
  await gif(page, "year", range("2026-01-01T05:00Z", 14 * 24 * 60 * MIN, 27), 6, 800);
  await page.close();
}

await browser.close();
await server.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
