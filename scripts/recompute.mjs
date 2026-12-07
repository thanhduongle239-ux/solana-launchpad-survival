// recompute.mjs — fix the snapshot's derived stats after the first keyless fetch.
//  - Sanitizes token names (strips Unicode control / format chars such as U+202E).
//  - Re-fetches daily OHLCV for each leader's oldest pool and only reports
//    "price since launch" when there are >= 2 daily candles (a pool younger
//    than a day has a single partial candle, so a change cannot be measured).
//  - Adds persistence-profile stats (age distribution, share with $0 liquidity)
//    that the dashboard uses instead of a cohort survival curve, because the
//    free API surfaces only pools with recent activity — a survival rate
//    computed from that sample would rise with age (selection bias) and be wrong.
//  - Rewrites data/snapshot.json in place.
//
// Usage: node scripts/recompute.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const GT = "https://api.geckoterminal.com/api/v2";
const NETWORK = "solana";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Strip Unicode control, format and private-use characters (incl. U+202E RTL
// override, which some token names use to spoof display order).
function cleanName(s) {
  return String(s || "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "").trim();
}
function bare(id) { return String(id || "").replace(/^solana_/, ""); }

async function getJSON(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) { await sleep(5000 * attempt); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
    return res.json();
  }
  throw new Error("gave up on " + url);
}

const snapshot = JSON.parse(readFileSync(join(ROOT, "data", "snapshot.json"), "utf8"));
const poolsData = JSON.parse(readFileSync(join(ROOT, "data", "pools.json"), "utf8"));
const pools = poolsData.pools;
const now = Date.parse(snapshot.generatedAt);

function ageDays(p) {
  if (!p.poolCreatedAt) return null;
  const t = Date.parse(p.poolCreatedAt);
  return Number.isFinite(t) ? (now - t) / 86400000 : null;
}
function median(v) {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const BUCKETS = [
  { key: "0-1d", min: 0, max: 1 },
  { key: "1-7d", min: 1, max: 7 },
  { key: "7-30d", min: 7, max: 30 },
  { key: "30d+", min: 30, max: Infinity },
];

// --- persistence profile per launchpad (honest keyless view) ---
const byLaunchpad = {};
for (const [dex, lp] of Object.entries(snapshot.launchpads)) {
  const list = pools.filter((p) => p.launchpad === dex);
  const ages = list.map(ageDays).filter((a) => a !== null);
  const ageDist = BUCKETS.map((b) => {
    const n = ages.filter((a) => a >= b.min && a < b.max).length;
    return { bucket: b.key, count: n, pct: ages.length ? (n / ages.length) * 100 : null };
  });
  byLaunchpad[dex] = {
    ...lp,
    ageDistribution: ageDist,
    medianAgeDays: median(ages),
    pctZeroLiquidity:
      list.length ? (list.filter((p) => p.reserveUsd <= 0).length / list.length) * 100 : null,
    maxAgeDays: ages.length ? Math.max(...ages) : null,
  };
}
snapshot.launchpads = byLaunchpad;

// Pooled persistence: what share of the ACTIVE set is in each age bucket.
const allAges = pools.map(ageDays).filter((a) => a !== null);
snapshot.persistence = {
  note: "Age profile of the pools the free API surfaces (pools with recent trading activity). A launchpad whose active set is almost all under a day old turns its tokens over within hours; a spread across ages means tokens keep trading.",
  ageDistribution: BUCKETS.map((b) => {
    const n = allAges.filter((a) => a >= b.min && a < b.max).length;
    return { bucket: b.key, count: n, pct: allAges.length ? (n / allAges.length) * 100 : null };
  }),
  medianAgeDays: median(allAges),
  pctZeroLiquidity:
    pools.length ? (pools.filter((p) => p.reserveUsd <= 0).length / pools.length) * 100 : null,
};

// --- fix leaders: clean names, re-measure price since launch (>=2 candles) ---
const leaders = snapshot.leaders || [];
for (const t of leaders) {
  t.name = cleanName(t.name);
  // Find the token's oldest pool from our sample (best available launch pool).
  const tokenPools = pools.filter((p) => p.baseTokenAddress === t.baseTokenAddress);
  const oldest = tokenPools
    .filter((p) => p.poolCreatedAt)
    .sort((a, b) => Date.parse(a.poolCreatedAt) - Date.parse(b.poolCreatedAt))[0];
  t.priceChangeSinceLaunchPct = null;
  t.ohlcvDays = 0;
  if (oldest?.address) {
    try {
      const ohlcv = await getJSON(
        `${GT}/networks/${NETWORK}/pools/${oldest.address}/ohlcv/day?aggregate=1&limit=30`
      );
      const list = ohlcv?.data?.attributes?.ohlcv_list || [];
      t.ohlcvDays = list.length;
      if (list.length >= 2) {
        const first = list[0][4];
        const last = list[list.length - 1][4];
        if (first > 0) t.priceChangeSinceLaunchPct = ((last - first) / first) * 100;
      }
    } catch (e) {
      console.log(`OHLCV failed for ${t.name}: ${e.message}`);
    }
    await sleep(1200);
  }
  console.log(`leader ${t.name} age ${t.ageDays?.toFixed(1)}d liq $${Math.round(t.totalLiquidityUsd).toLocaleString()} candles ${t.ohlcvDays} chg ${t.priceChangeSinceLaunchPct === null ? "—" : t.priceChangeSinceLaunchPct.toFixed(0) + "%"}`);
}
snapshot.leaders = leaders;

// Clean fresh-launch names too.
for (const f of snapshot.freshLaunches || []) f.name = cleanName(f.name);

snapshot.methodology = String(snapshot.mode || "").startsWith("keyed")
  ? "Keyed snapshot: live pools returned by the CoinGecko Onchain Pro megafilter endpoint. This is a persistence profile, NOT a full launch census. Verified 7 Dec 2026: the megafilter endpoint ignores creation-date filters — requests for pools created in the 7-day and 30-day windows (both pool_created_at_gt/lt and gte/lte) returned pools created minutes ago instead. So no true 7/30-day survival curve can be computed from this endpoint, and this dashboard does not claim one. What the snapshot DOES show honestly is the persistence profile: how old the pools still trading on each launchpad are, and how much liquidity they hold. Display names are filtered: Unicode bidi/control characters are stripped and names containing slurs or hate terms are excluded from display; the raw pool data in data/pools.json is unaltered."
  : "Sample, not a census: the free CoinGecko Onchain API surfaces ~200 pools per launchpad (10 pages), ranked by recent activity — it cannot enumerate every launch, and dead pools stop being surfaced. So a survival rate computed from this sample would be biased upward and would rise with age, which is wrong. What this snapshot DOES show honestly is the persistence profile: how old the pools still trading on each launchpad are, and how much liquidity they hold. The full cohort survival study (every pool launched 7 and 30 days ago, per launchpad) needs the Analyst key's megafilter endpoint; run this script with COINGECKO_API_KEY to replace this snapshot with cohort data.";

writeFileSync(join(ROOT, "data", "snapshot.json"), JSON.stringify(snapshot, null, 2));
console.log("Rewrote data/snapshot.json");
