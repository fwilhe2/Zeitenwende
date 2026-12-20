// Drives the running app (npm run dev) through its main interactions and saves screenshots.
//
//   node tools/shots.ts [outDir] [baseUrl]
//
// Uses Playwright's Chromium (CHROME=/path/to/chrome to choose another) with software WebGL,
// so it runs without a GPU. Fails if the page logs an error.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

const outDir = process.argv[2] ?? "shots";
const base = process.argv[3] ?? "http://localhost:5173/";
mkdirSync(outDir, { recursive: true });

const executablePath = process.env["CHROME"] ?? join(homedir(), ".cache/ms-playwright/chromium-1259/chrome-linux64/chrome");
const browser = await chromium.launch({ executablePath, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors: string[] = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

async function settle(p: Page, ms = 1500): Promise<void> {
  await p.waitForTimeout(ms);
}
async function shot(name: string): Promise<void> {
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  console.log(`${name}.png`);
}

await page.goto(`${base}#t=2026-12-21T09:30Z&cam=45,10,2.2`);
await page.waitForFunction(() => !document.getElementById("clock")?.textContent?.includes("Loading"), null, { timeout: 60_000 });
await settle(page, 4000);
await shot("01-start");

await page.getByRole("button", { name: "Spain ↔ Poland" }).click();
await settle(page, 2500);
await shot("02-spain-poland");

await page.fill("#search", "Hamburg");
await page.keyboard.press("Enter");
await settle(page, 2000);
await shot("03-search-hamburg");

await page.getByRole("button", { name: "Germany" }).click();
await settle(page, 2500);
await page.getByRole("button", { name: "Jun solstice" }).click();
await settle(page);
await shot("04-germany-june");

// Click the middle of the globe: selects a point.
await page.getByRole("button", { name: "China, one zone" }).click();
await settle(page, 2500);
await page.mouse.click(750, 470);
await settle(page);
await shot("05-china-click");

await page.check('input[name="overlay"][value="2"]');
await page.selectOption("#dst", "never");
await settle(page);
await shot("06-offsets-nodst");

await page.selectOption("#dst", "real");
await page.check('input[name="overlay"][value="1"]');
await page.getByRole("button", { name: "Argentina" }).click();
await settle(page, 2500);
await page.keyboard.press("Space");
await settle(page, 2000);
await page.keyboard.press("Space");
await shot("07-argentina-played");

await page.click("#about");
await settle(page, 500);
await shot("08-about");

await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
