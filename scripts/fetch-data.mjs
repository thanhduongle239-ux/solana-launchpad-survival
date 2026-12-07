// fetch-data.mjs — Solana Launchpad Survival Study
// Fetches REAL pool data from the CoinGecko Onchain API and computes survival stats.
//
// TWO MODES:
//  1. KEYLESS (default, no key needed): uses the CoinGecko Onchain API free tier
//     (api.geckoterminal.com, no key, CORS-enabled). Samples pools per launchpad
//     via the DEX pools endpoint (10 pages x 20 pools per DEX). This is a SAMPLE
//     of pools with recent trading activity — the API only surfaces pools it
//     ranks, it cannot enumerate every launch. The snapshot records the sample
//     size and the methodology note in the dashboard says so plainly.
//  2. KEYED (COINGECKO_API_KEY set, Analyst plan): uses the Pro Onchain API
//     (pro-api.coingecko.com) megafilter endpoint, which returns live pools per
//     launchpad. VERIFIED 7 Dec 2026: megafilter IGNORES creation-date filters
//     (pool_created_at_gt/lt and gte/lte both tested — both returned pools
//     created minutes ago instead of the requested windows), so it CANNOT
//     produce a true 7/30-day launch census. The keyed snapshot is therefore
//     also a persistence profile of live pools, not a census. The dashboard
//     says so plainly. Run: COINGECKO_API_KEY=xxx node scripts/fetch-data.mjs
//
// Usage:
//   node scripts/fetch-data.mjs            (keyless, writes data/snapshot.json + data/pools.json)
//   COINGECKO_API_KEY=xxx node scripts/fetch-data.mjs   (keyed megafilter, live pools)
//   node scripts/fetch-data.mjs --keyless  (force keyless even if a key is set)
//
// Never commit a real key. The key is read from the environment only.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DATA_DIR = join(ROOT, "data");
mkdirSync(DATA_DIR, { recursive: true });

const GT = "https://api.geckoterminal.com/api/v2";
const PRO = "https://pro-api.coingecko.com/api/v3/onchain";
const NETWORK = "solana";

// Launchpads on Solana (GeckoTerminal DEX ids). The dashboard groups by these.
const LAUNCHPADS = [
  { dex: "pump-fun", label: "pump.fun" },
  { dex: "raydium-launchlab", label: "Raydium LaunchLab" },
  { dex: "moonshot", label: "Moonshot" },
  { dex: "boop-fun", label: "Boop.fun" },
  { dex: "meteora-dbc", label: "Meteora DBC" },
  { dex: "heaven", label: "Heaven" },
  { dex: "moonit", label: "Moonit" },
  { dex: "bags-fm", label: "Bags.fm" },
];

const API_KEY = process.env.COINGECKO_API_KEY || "";
const FORCE_KEYLESS = process.argv.includes("--keyless");
const KEYED = Boolean(API_KEY) && !FORCE_KEYLESS;

// Free-tier politeness: ~1 call / 1.2s. Pro tier is faster.
const DELAY_MS = KEYED ? 150 : 1200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url, headers = {}) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { headers });
    if (res.status === 429) {
      const wait = 5000 * attempt;
      console.log(`  429 rate-limited, waiting ${wait / 1000}s (attempt ${attempt})`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${url}`);
    }
    return res.json();
  }
  throw new Error(`gave up after 429s on ${url}`);
}

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function bareAddress(poolId) {
  return String(poolId || "").replace(/^solana_/, "");
}

function poolRecord(p, launchpad) {
  const a = p.attributes || {};
  const rel = p.relationships || {};
  const baseId = rel.base_token?.data?.id || "";
  const quoteId = rel.quote_token?.data?.id || "";
  return {
    id: p.id,
    address: bareAddress(p.id),
    launchpad: launchpad.dex,
    launchpadLabel: launchpad.label,
    name: a.name || "",
    baseTokenAddress: bareAddress(baseId),
    quoteTokenAddress: bareAddress(quoteId),
    poolCreatedAt: a.pool_created_at || null,
    reserveUsd: num(a.reserve_in_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    volumeH24Usd: num(a.volume_usd?.h24),
    priceChangeH24Pct: num(a.price_change_percentage?.h24),
    basePriceUsd: num(a.base_token_price_usd),
  };
}

// ---------------------------------------------------------------------------
// KEYLESS: sample pools per launchpad from the free Onchain API (GeckoTerminal)
// ---------------------------------------------------------------------------
async function fetchDexPoolsKeyless(launchpad) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const url = `${GT}/networks/${NETWORK}/dexes/${launchpad.dex}/pools?page=${page}`;
    const json = await getJSON(url);
    const pools = json.data || [];
    if (pools.length === 0) break;
    for (const p of pools) out.push(poolRecord(p, launchpad));
    await sleep(DELAY_MS);
  }
  return out;
}

async function fetchNewPoolsKeyless() {
  const json = await getJSON(`${GT}/networks/${NETWORK}/new_pools?page=1`);
  return (json.data || []).map((p) => poolRecord(p, { dex: "new", label: "New" }));
}

// ---------------------------------------------------------------------------
// KEYED: live pools via the Pro Onchain megafilter (Analyst plan).
// Creation-date filters are REQUESTED (pool_created_at_gt/lt) but the endpoint
// was verified 7 Dec 2026 to ignore them, so this returns live pools per
// launchpad, NOT the requested cohorts. The snapshot mode is therefore
// "keyed-persistence" (persistence profile), never "keyed-cohorts".
// Docs: https://docs.coingecko.com/reference/pools-megafilter
// ---------------------------------------------------------------------------
async function fetchCohortKeyed(launchpad, fromISO, toISO) {
  const headers = { "x-cg-pro-api-key": API_KEY };
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const q = new URLSearchParams({
      networks: NETWORK,
      dexes: launchpad.dex,
      pool_created_at_gt: fromISO,
      pool_created_at_lt: toISO,
      sort: "pool_created_at_desc",
      page: String(page),
    });
    const json = await getJSON(`${PRO}/pools/megafilter?${q}`, headers);
    const pools = json.data || [];
    if (pools.length === 0) break;
    for (const p of pools) out.push(poolRecord(p, launchpad));
    await sleep(DELAY_MS);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Enrichment: total token liquidity across ALL its pools (graduation-aware)
// and price change since launch from the oldest pool's daily OHLCV.
// ---------------------------------------------------------------------------
async function enrichToken(baseTokenAddress, poolByAddress) {
  // All pools for this token, summed = real liquidity wherever it lives now.
  const json = await getJSON(
    `${GT}/networks/${NETWORK}/tokens/${baseTokenAddress}/pools?page=1`
  );
  const pools = json.data || [];
  let totalLiq = 0;
  let earliest = null;
  for (const p of pools) {
    const a = p.attributes || {};
    totalLiq += num(a.reserve_in_usd);
    const created = a.pool_created_at || "";
    if (!earliest || (created && created < earliest.created)) {
      earliest = { address: bareAddress(p.id), created };
    }
  }
  await sleep(DELAY_MS);

  // Price since launch: oldest pool's daily candles, first close -> last close.
  let priceChangeSinceLaunchPct = null;
  let launchPriceUsd = null;
  let currentPriceUsd = null;
  if (earliest?.address) {
    try {
      const ohlcv = await getJSON(
        `${GT}/networks/${NETWORK}/pools/${earliest.address}/ohlcv/day?aggregate=1&limit=30`
      );
      const list = ohlcv?.data?.attributes?.ohlcv_list || [];
      if (list.length >= 1) {
        launchPriceUsd = list[0][4]; // first candle close
        currentPriceUsd = list[list.length - 1][4]; // last candle close
        if (launchPriceUsd > 0) {
          priceChangeSinceLaunchPct =
            ((currentPriceUsd - launchPriceUsd) / launchPriceUsd) * 100;
        }
      }
    } catch (e) {
      console.log(`  OHLCV failed for ${earliest.address}: ${e.message}`);
    }
    await sleep(DELAY_MS);
  }
  return { totalLiquidityUsd: totalLiq, priceChangeSinceLaunchPct, launchPriceUsd, currentPriceUsd };
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------
function ageDays(poolCreatedAt, now) {
  if (!poolCreatedAt) return null;
  const t = Date.parse(poolCreatedAt);
  if (!Number.isFinite(t)) return null;
  return (now - t) / 86400000;
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const AGE_BUCKETS = [
  { key: "0-1d", label: "0–1 day old", min: 0, max: 1 },
  { key: "1-7d", label: "1–7 days old", min: 1, max: 7 },
  { key: "7-30d", label: "7–30 days old", min: 7, max: 30 },
  { key: "30d+", label: "30+ days old", min: 30, max: Infinity },
];

function bucketStats(pools, now) {
  return AGE_BUCKETS.map((b) => {
    const inBucket = pools.filter((p) => {
      const age = ageDays(p.poolCreatedAt, now);
      return age !== null && age >= b.min && age < b.max;
    });
    const liqs = inBucket.map((p) => p.reserveUsd);
    const pct = (threshold) =>
      inBucket.length
        ? (inBucket.filter((p) => p.reserveUsd >= threshold).length / inBucket.length) * 100
        : null;
    return {
      bucket: b.key,
      label: b.label,
      count: inBucket.length,
      medianLiquidityUsd: median(liqs),
      pctAbove1k: pct(1000),
      pctAbove10k: pct(10000),
    };
  });
}

function launchpadStats(pools, now) {
  const liqs = pools.map((p) => p.reserveUsd);
  const priceChanges = pools
    .map((p) => p.priceChangeH24Pct)
    .filter((v) => Number.isFinite(v) && v !== 0);
  const ages = pools
    .map((p) => ageDays(p.poolCreatedAt, now))
    .filter((v) => v !== null);
  return {
    count: pools.length,
    medianLiquidityUsd: median(liqs),
    medianPriceChangeH24Pct: median(priceChanges),
    medianAgeDays: median(ages),
    pctAbove1k:
      pools.length > 0
        ? (pools.filter((p) => p.reserveUsd >= 1000).length / pools.length) * 100
        : null,
    pctAbove10k:
      pools.length > 0
        ? (pools.filter((p) => p.reserveUsd >= 10000).length / pools.length) * 100
        : null,
    byAge: bucketStats(pools, now),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const now = Date.now();
  const nowISO = new Date(now).toISOString();
  console.log(`Mode: ${KEYED ? "KEYED (Pro megafilter, live pools — persistence profile)" : "KEYLESS (free-tier sample)"}`);
  console.log(`Fetched at: ${nowISO}`);

  let pools = [];
  let requestedWindows = null;

  if (KEYED) {
    // Requested windows (the endpoint ignores them — verified 7 Dec 2026):
    // pools created 7 days ago and 30 days ago, per launchpad.
    const d7from = new Date(now - 8 * 86400000).toISOString();
    const d7to = new Date(now - 6 * 86400000).toISOString();
    const d30from = new Date(now - 31 * 86400000).toISOString();
    const d30to = new Date(now - 29 * 86400000).toISOString();
    requestedWindows = { window7d: { from: d7from, to: d7to }, window30d: { from: d30from, to: d30to } };
    for (const lp of LAUNCHPADS) {
      console.log(`megafilter ${lp.label} 7d cohort...`);
      const c7 = await fetchCohortKeyed(lp, d7from, d7to);
      console.log(`  ${c7.length} pools`);
      console.log(`megafilter ${lp.label} 30d cohort...`);
      const c30 = await fetchCohortKeyed(lp, d30from, d30to);
      console.log(`  ${c30.length} pools`);
      pools.push(...c7, ...c30);
    }
  } else {
    for (const lp of LAUNCHPADS) {
      console.log(`dex pools ${lp.label}...`);
      const list = await fetchDexPoolsKeyless(lp);
      console.log(`  ${list.length} pools`);
      pools.push(...list);
    }
  }

  // Dedupe by pool id (a pool can appear on several pages).
  const seen = new Map();
  for (const p of pools) if (!seen.has(p.id)) seen.set(p.id, p);
  pools = [...seen.values()];
  console.log(`Total unique pools: ${pools.length}`);

  // New launches right now (live ticker).
  console.log("new pools...");
  const fresh = await fetchNewPoolsKeyless();
  console.log(`  ${fresh.length} pools`);

  // Per-launchpad stats.
  const byLaunchpad = {};
  for (const lp of LAUNCHPADS) {
    const list = pools.filter((p) => p.launchpad === lp.dex);
    if (list.length) byLaunchpad[lp.dex] = { label: lp.label, ...launchpadStats(list, now) };
  }
  const overall = launchpadStats(pools, now);

  // Survivor leaderboard: top pools by liquidity, enriched with total token
  // liquidity (all pools) and price change since launch (oldest pool OHLCV).
  const ranked = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd).slice(0, 40);
  const leaders = [];
  for (const p of ranked) {
    if (!p.baseTokenAddress) continue;
    console.log(`enrich ${p.name} (${p.launchpadLabel})...`);
    try {
      const e = await enrichToken(p.baseTokenAddress, pools);
      leaders.push({
        name: p.name,
        baseTokenAddress: p.baseTokenAddress,
        launchpad: p.launchpad,
        launchpadLabel: p.launchpadLabel,
        poolAddress: p.address,
        poolCreatedAt: p.poolCreatedAt,
        ageDays: ageDays(p.poolCreatedAt, now),
        poolLiquidityUsd: p.reserveUsd,
        totalLiquidityUsd: e.totalLiquidityUsd,
        priceChangeSinceLaunchPct: e.priceChangeSinceLaunchPct,
        fdvUsd: p.fdvUsd,
        volumeH24Usd: p.volumeH24Usd,
      });
    } catch (err) {
      console.log(`  enrich failed: ${err.message}`);
    }
    if (leaders.length >= 15) break;
  }
  leaders.sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd);

  const snapshot = {
    generatedAt: nowISO,
    mode: KEYED ? "keyed-persistence" : "keyless-sample",
    source: KEYED
      ? "CoinGecko Onchain API (Pro, pro-api.coingecko.com) — megafilter, live pools (creation-date filters ignored — verified 7 Dec 2026)"
      : "CoinGecko Onchain API free tier (api.geckoterminal.com) — DEX pools sample, 10 pages per launchpad",
    network: "solana",
    requestedWindows,
    cohortsHonored: false,
    methodology: KEYED
      ? "Keyed snapshot: live pools returned by the CoinGecko Onchain Pro megafilter endpoint. This is a persistence profile, NOT a full launch census. Verified 7 Dec 2026: the megafilter endpoint ignores creation-date filters — requests for pools created in the 7-day and 30-day windows (both pool_created_at_gt/lt and gte/lte) returned pools created minutes ago instead. So no true 7/30-day survival curve can be computed from this endpoint, and this dashboard does not claim one. What the snapshot DOES show honestly is the persistence profile: how old the pools still trading on each launchpad are, and how much liquidity they hold. Display names are filtered: Unicode bidi/control characters are stripped and names containing slurs or hate terms are excluded from display; the raw pool data in data/pools.json is unaltered."
      : "Sample, not a census: the free API surfaces ~200 pools per launchpad (10 pages), ranked by recent activity — it cannot enumerate every launch. Survival rates here describe THAT sample (pools with recent activity), not all launches. They overstate true population survival. The full census needs the Analyst key (megafilter); run this script with COINGECKO_API_KEY to replace this snapshot with cohort data.",
    launchpads: byLaunchpad,
    overall,
    leaders,
    freshLaunches: fresh.slice(0, 20),
    thresholds: { alive1k: 1000, alive10k: 10000 },
  };

  writeFileSync(join(DATA_DIR, "snapshot.json"), JSON.stringify(snapshot, null, 2));
  writeFileSync(
    join(DATA_DIR, "pools.json"),
    JSON.stringify({ generatedAt: nowISO, count: pools.length, pools }, null, 2)
  );
  console.log(`Wrote data/snapshot.json and data/pools.json (${pools.length} pools)`);

  // Print the headline numbers so the builder can see them immediately.
  console.log("\n--- HEADLINE ---");
  for (const [dex, s] of Object.entries(byLaunchpad)) {
    const b7 = s.byAge.find((b) => b.bucket === "7-30d");
    const b1 = s.byAge.find((b) => b.bucket === "1-7d");
    console.log(
      `${s.label}: n=${s.count} | median liq $${Math.round(s.medianLiquidityUsd || 0)} | ` +
        `>=$1k ${s.pctAbove1k?.toFixed(1)}% | >=$10k ${s.pctAbove10k?.toFixed(1)}% | ` +
        `1-7d n=${b1.count} >=$1k ${b1.pctAbove1k?.toFixed(1) ?? "–"}% | ` +
        `7-30d n=${b7.count} >=$1k ${b7.pctAbove1k?.toFixed(1) ?? "–"}% >=$10k ${b7.pctAbove10k?.toFixed(1) ?? "–"}%`
    );
  }
  console.log(`Overall: n=${overall.count} | median liq $${Math.round(overall.medianLiquidityUsd || 0)}`);
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
