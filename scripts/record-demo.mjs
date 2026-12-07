// record-demo.mjs — record the demo-video walkthrough of the live dashboard.
// Drives the dashboard in headless Chromium with Playwright video recording,
// scrolling slowly through each section in the order of the narration script.
// Usage: node scripts/record-demo.mjs   (expects the site served on :8123)
// Output: video/demo-raw.webm (1280x720), convert with ffmpeg to mp4.
import { chromium } from "playwright";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const URL = "http://localhost:8123/index.html";
const VIDEO_DIR = join(ROOT, "video");
mkdirSync(VIDEO_DIR, { recursive: true });

const proxyServer = process.env.HTTPS_PROXY || process.env.https_proxy || "";
const browser = await chromium.launch({
  ...(proxyServer ? { proxy: { server: proxyServer, bypass: "localhost,127.0.0.1" } } : {}),
});

const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();

await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForFunction(() => {
  const h = document.querySelector("#headlineText");
  return h && !h.textContent.includes("Loading");
}, { timeout: 30000 });
await page.waitForTimeout(4000);

const sleep = (ms) => page.waitForTimeout(ms);
async function scrollTo(selector, holdMs) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, selector);
  await sleep(1200); // let the smooth scroll finish
  await sleep(holdMs);
}

// Narration order: headline (hook + problem) -> chart (findings) ->
// compare table -> leaderboard -> just-launched feed -> methodology (honest limit) -> top (close)
await sleep(22000); // headline hold: hook + problem + method
await scrollTo("#chart", 26000); // persistence profile chart
await scrollTo("#compareTable", 20000); // launchpad comparison table
await scrollTo("#leaderTable", 22000); // survivor leaderboard
await scrollTo("#freshList", 12000); // just-launched live feed
await scrollTo("#methodText", 16000); // methodology / honest limitation
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
await sleep(5000); // closing shot on the title + headline

const videoPath = await page.video().path();
await context.close();
await browser.close();
console.log("raw video saved:", videoPath);
