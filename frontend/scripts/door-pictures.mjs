// Takes the pictures of the product on the sign-in page again, from the example company.
//   SITE=http://localhost:3000 EMAIL=... PASSWORD=... WORKSPACE="Aster Retail" node scripts/door-pictures.mjs
// Needs Playwright with Chromium and ImageMagick; neither is part of the app.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const { SITE = "http://localhost:3000", EMAIL, PASSWORD, WORKSPACE, FOCUS = "" } = process.env, dir = mkdtempSync(join(tmpdir(), "door-"));
const pages = { posture: "/posture", inventory: "/identities", graph: FOCUS ? `/graph?focus=${FOCUS}` : "/graph" };
const browser = await chromium.launch();
for (const mode of ["light", "dark"]) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 960 }, deviceScaleFactor: 2, colorScheme: mode, reducedMotion: "reduce" }), page = await context.newPage();
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", EMAIL);
  await page.fill("input[autocomplete=current-password]", PASSWORD);
  await page.keyboard.press("Enter");
  if (WORKSPACE) await page.getByRole("button", { name: WORKSPACE }).click();
  await page.waitForURL("**/home");
  await page.evaluate(() => localStorage.setItem("menu", "narrow"));
  for (const [name, path] of Object.entries(pages)) {
    await page.goto(SITE + path);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1200);
    // the date of today would soon look old
    await page.evaluate(() => { const days = /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day /; for (const e of document.querySelectorAll("header button")) if (days.test(e.textContent.trim())) e.style.display = "none"; });
    const file = join(dir, `${name}-${mode}.png`);
    await page.screenshot({ path: file });
    execFileSync("convert", [file, "-quality", "82", `public/door/${name}-${mode}.webp`]);
  }
  await context.close();
}
await browser.close();
