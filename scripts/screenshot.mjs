// screenshot.mjs — render the dashboard in headless Chromium, report console
// errors, and take the README screenshots.
// Usage: node scripts/screenshot.mjs   (expects the site served on :8123)
import { chromium } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const URL = "http://localhost:8123/index.html";

const proxyServer = process.env.HTTPS_PROXY || process.env.https_proxy || "";
const browser = await chromium.launch({
  ...(proxyServer ? { proxy: { server: proxyServer, bypass: "localhost,127.0.0.1" } } : {}),
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
const failedReqs = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("requestfailed", (r) => failedReqs.push(r.url() + " :: " + (r.failure()?.errorText || "")));

await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
// Wait until the snapshot has rendered (headline no longer says "Loading").
await page.waitForFunction(() => {
  const h = document.querySelector("#headlineText");
  return h && !h.textContent.includes("Loading");
}, { timeout: 30000 });
// Let the live feed settle.
await page.waitForTimeout(4000);

const headline = await page.textContent("#headlineText");
const liveLabel = await page.textContent("#liveLabel");
const chartSvg = await page.$eval("#chart", (el) => el.querySelector("svg") ? "svg present" : "NO SVG");
const compareRows = await page.$$eval("#compareTable tbody tr", (rows) => rows.length);
const leaderRows = await page.$$eval("#leaderTable tbody tr", (rows) => rows.length);
const freshItems = await page.$$eval("#freshList .fresh-item", (els) => els.length);
console.log("headline:", headline);
console.log("live label:", liveLabel);
console.log("chart:", chartSvg, "| compare rows:", compareRows, "| leader rows:", leaderRows, "| fresh items:", freshItems);
console.log("console errors:", errors.length ? errors : "none");
console.log("failed requests:", failedReqs.length ? failedReqs : "none");

// Screenshots: headline+chart, table+leaderboard, methodology+live.
await page.screenshot({ path: join(ROOT, "screenshots", "01-headline.png") });
await page.evaluate(() => document.querySelector("#compareTable").scrollIntoView());
await page.waitForTimeout(600);
await page.screenshot({ path: join(ROOT, "screenshots", "02-table-leaderboard.png") });
await page.evaluate(() => document.querySelector(".method").scrollIntoView());
await page.waitForTimeout(600);
await page.screenshot({ path: join(ROOT, "screenshots", "03-methodology-live.png") });
console.log("screenshots saved");
await browser.close();
