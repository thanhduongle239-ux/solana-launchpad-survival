// survivors.mjs — build the Survivor Leaderboard from pools aged 7+ days.
// The first enrichment pass ranked by pool liquidity, which surfaces mostly
// brand-new pools. A survivor leaderboard must be old AND liquid, so this
// pass takes pools aged >= 7 days, enriches them with total token liquidity
// (all pools for the token — a graduate's liquidity lives in its Raydium
// pool, not the bonding curve) and price change since launch from daily
// OHLCV, and ranks by total liquidity.
// Usage: node scripts/survivors.mjs   (rewrites data/snapshot.json leaders)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const GT = "https://api.geckoterminal.com/api/v2";
const NETWORK = "solana";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanName(s) {
  return String(s || "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "").trim();
}
function bare(id) { return String(id || "").replace(/^solana_/, ""); }

// Display filter: never show a token name containing a slur or hate term.
// Checked on the cleaned name, word by word. A blocked candidate is logged
// by token address only — the blocked name itself is never printed or stored
// in the leaderboard. Raw data in data/pools.json is untouched.
const BLOCKED_TERMS = new Set([
  "nigger", "nigga", "faggot", "faggots", "fagot",
  "kike", "kikes", "chink", "chinks", "spic", "spics",
  "wetback", "raghead", "coon", "coons", "darky", "gook", "gooks",
  "towelhead", "dyke", "tranny",
]);
function isBlockedName(name) {
  const words = String(name || "").toLowerCase().replace(/[^a-z]+/g, " ").split(" ").filter(Boolean);
  return words.some((w) => BLOCKED_TERMS.has(w) || w.startsWith("nigg"));
}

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
const pools = JSON.parse(readFileSync(join(ROOT, "data", "pools.json"), "utf8")).pools;
const now = Date.parse(snapshot.generatedAt);

function ageDays(p) {
  if (!p.poolCreatedAt) return null;
  const t = Date.parse(p.poolCreatedAt);
  return Number.isFinite(t) ? (now - t) / 86400000 : null;
}

// Pools aged >= 7 days, best pool liquidity first, top 25 candidates.
const candidates = pools
  .map((p) => ({ ...p, age: ageDays(p) }))
  .filter((p) => p.age !== null && p.age >= 7 && p.baseTokenAddress)
  .sort((a, b) => b.reserveUsd - a.reserveUsd)
  .slice(0, 25);

console.log(`candidates aged >=7d: ${candidates.length}`);
const seenTokens = new Set();
const leaders = [];
for (const p of candidates) {
  if (seenTokens.has(p.baseTokenAddress)) continue;
  seenTokens.add(p.baseTokenAddress);
  const cleaned = cleanName(p.name);
  if (isBlockedName(cleaned)) {
    console.log(`skip blocked name (token ${p.baseTokenAddress.slice(0, 6)}…, ${p.launchpadLabel}, ${p.age.toFixed(0)}d) — excluded from display, raw data untouched`);
    continue;
  }
  console.log(`enrich ${cleaned} (${p.launchpadLabel}, ${p.age.toFixed(0)}d, pool $${Math.round(p.reserveUsd).toLocaleString()})...`);
  try {
    const tj = await getJSON(`${GT}/networks/${NETWORK}/tokens/${p.baseTokenAddress}/pools?page=1`);
    const tpools = tj.data || [];
    let totalLiq = 0;
    let earliest = null;
    for (const tp of tpools) {
      const a = tp.attributes || {};
      totalLiq += parseFloat(a.reserve_in_usd) || 0;
      const created = a.pool_created_at || "";
      if (!earliest || (created && created < earliest.created)) {
        earliest = { address: bare(tp.id), created };
      }
    }
    await sleep(1200);
    let priceChangeSinceLaunchPct = null;
    let ohlcvDays = 0;
    if (earliest?.address) {
      const ohlcv = await getJSON(
        `${GT}/networks/${NETWORK}/pools/${earliest.address}/ohlcv/day?aggregate=1&limit=30`
      );
      const list = ohlcv?.data?.attributes?.ohlcv_list || [];
      ohlcvDays = list.length;
      if (list.length >= 2) {
        const first = list[0][4];
        const last = list[list.length - 1][4];
        if (first > 0) priceChangeSinceLaunchPct = ((last - first) / first) * 100;
      }
      await sleep(1200);
    }
    leaders.push({
      name: cleanName(p.name),
      baseTokenAddress: p.baseTokenAddress,
      launchpad: p.launchpad,
      launchpadLabel: p.launchpadLabel,
      poolAddress: p.address,
      poolCreatedAt: p.poolCreatedAt,
      ageDays: p.age,
      poolLiquidityUsd: p.reserveUsd,
      totalLiquidityUsd: totalLiq,
      priceChangeSinceLaunchPct,
      ohlcvDays,
      fdvUsd: p.fdvUsd,
      volumeH24Usd: p.volumeH24Usd,
    });
  } catch (e) {
    console.log(`  failed: ${e.message}`);
  }
  if (leaders.length >= 15) break;
}

leaders.sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd);
snapshot.leaders = leaders;
writeFileSync(join(ROOT, "data", "snapshot.json"), JSON.stringify(snapshot, null, 2));
console.log("\n--- SURVIVOR LEADERBOARD (age >= 7d, by total liquidity) ---");
for (const t of leaders) {
  console.log(
    `${t.name.slice(0, 28).padEnd(28)} | ${t.launchpadLabel.padEnd(18)} | age ${t.ageDays.toFixed(0)}d | total $${Math.round(t.totalLiquidityUsd).toLocaleString().padStart(12)} | chg ${t.priceChangeSinceLaunchPct === null ? "—" : t.priceChangeSinceLaunchPct.toFixed(0) + "%"}`
  );
}
console.log("Rewrote data/snapshot.json leaders");
