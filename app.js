// app.js — Solana Launchpad Survival Study
// Loads the committed snapshot (data/snapshot.json, real CoinGecko data), renders
// the dashboard, then live-refreshes the "just launched" feed from the CoinGecko
// Onchain API free tier (api.geckoterminal.com) in the browser, cached 10 min.
// No API key is needed or used in the browser. No placeholder data anywhere.
//
// HONESTY NOTE: the free API surfaces only pools with recent trading
// activity, so a cohort survival rate computed from it would be biased
// upward and would rise with age — wrong. This dashboard therefore shows the
// PERSISTENCE PROFILE (how old the pools still trading on each launchpad are).
// The Analyst key's megafilter was supposed to unlock true survival curves,
// but it was VERIFIED 7 Dec 2026 to ignore creation-date filters, so the
// keyed snapshot is a persistence profile too — the survival-curve renderer
// below is retained for reference only and no snapshot uses it.
// Display names are filtered: bidi/control characters are stripped and any
// name containing a slur or hate term is skipped at render time (see
// isBlockedName); raw data in data/pools.json is untouched.

const GT = "https://api.geckoterminal.com/api/v2";
const SNAPSHOT_URL = "data/snapshot.json";
const LIVE_CACHE_KEY = "ltss-live-v1";
const LIVE_CACHE_MS = 10 * 60 * 1000;

const $ = (s) => document.querySelector(s);
const fmtInt = (n) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : Math.round(n).toLocaleString("en-US"));
const fmtUsd = (n) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : "$" + Math.round(n).toLocaleString("en-US"));
const fmtPct = (n, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toFixed(d) + "%");
const fmtAge = (days) => {
  if (days === null || days === undefined || !Number.isFinite(days)) return "–";
  if (days < 1) return Math.max(1, Math.round(days * 24)) + "h";
  if (days < 30) return days.toFixed(days < 10 ? 1 : 0) + "d";
  return Math.round(days / 30) + "mo";
};
const fmtTime = (iso) => {
  try { return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }); }
  catch { return iso || ""; }
};

const BUCKETS = ["0-1d", "1-7d", "7-30d", "30d+"];
const BUCKET_LABELS = { "0-1d": "under 1 day", "1-7d": "1–7 days", "7-30d": "7–30 days", "30d+": "30+ days" };
// Young = churn (red/amber), old = persisted (green).
const BUCKET_COLORS = { "0-1d": "#ff6b7a", "1-7d": "#ffb454", "7-30d": "#5eb1ff", "30d+": "#14f195" };
const CURVE_COLORS = ["#9945ff", "#14f195", "#ffb454", "#5eb1ff", "#ff6b7a", "#e879f9", "#facc15", "#34d399"];

let snapshot = null;
let threshold = 1000; // survival-curve threshold (keyed mode only)

async function loadSnapshot() {
  const res = await fetch(SNAPSHOT_URL);
  if (!res.ok) throw new Error("snapshot not found");
  return res.json();
}

function launchpadsSorted() {
  return Object.values(snapshot.launchpads || {}).sort((a, b) => b.count - a.count);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Display filter (mirrors scripts/survivors.mjs): strip bidi/control
// characters and skip any name containing a slur or hate term. The raw data
// is never altered — the name is only withheld from the page.
const BLOCKED_TERMS = new Set([
  "nigger", "nigga", "faggot", "faggots", "fagot",
  "kike", "kikes", "chink", "chinks", "spic", "spics",
  "wetback", "raghead", "coon", "coons", "darky", "gook", "gooks",
  "towelhead", "dyke", "tranny",
]);
function displayName(s) {
  return String(s || "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "").trim();
}
function isBlockedName(name) {
  const words = String(name || "").toLowerCase().replace(/[^a-z]+/g, " ").split(" ").filter(Boolean);
  return words.some((w) => BLOCKED_TERMS.has(w) || w.startsWith("nigg"));
}

function renderHeadline() {
  const lps = launchpadsSorted();
  const overall = snapshot.overall || {};
  const pers = snapshot.persistence || {};
  const pump = (snapshot.launchpads || {})["pump-fun"];
  const moon = (snapshot.launchpads || {})["moonshot"];
  let head = "No survival data yet.";
  let sub = "";
  if (pump && moon) {
    const pumpYoung = (pump.ageDistribution || []).find((b) => b.bucket === "0-1d");
    const pumpDead = pump.pctZeroLiquidity;
    head = `${fmtPct(pumpYoung?.pct, 0)} of the pump.fun pools still trading are less than a day old — and ${fmtPct(pumpDead, 0)} of them already hold $0.`;
    sub = `Moonshot is the outlier: its active pools average ${fmtAge(moon.medianAgeDays)} old, none sit at $0, and its median liquidity is ${fmtUsd(moon.medianLiquidityUsd)} — versus ${fmtUsd(pump.medianLiquidityUsd)} on pump.fun. ` +
      `Across all ${fmtInt(overall.count)} sampled pools, the median age is ${fmtAge(pers.medianAgeDays)} and ${fmtPct(pers.pctZeroLiquidity, 0)} already hold $0. These are real pools from the CoinGecko Onchain API — not a model, not a guess.`;
  } else if (overall.count) {
    head = `${fmtInt(overall.count)} Solana launchpad pools sampled — median age ${fmtAge(pers.medianAgeDays)}, median liquidity ${fmtUsd(overall.medianLiquidityUsd)}.`;
    sub = "See the persistence profile below for the per-launchpad breakdown.";
  }
  $("#headlineText").textContent = head;
  $("#headlineSub").textContent = sub;

  const cards = [
    { v: fmtInt(overall.count), l: "pools sampled (all launchpads)" },
    { v: fmtAge(pers.medianAgeDays), l: "median age of pools still trading" },
    { v: fmtPct((pers.ageDistribution || []).find((b) => b.bucket === "0-1d")?.pct, 0), l: "of the active set is under a day old", cls: "red" },
    { v: fmtPct(pers.pctZeroLiquidity, 0), l: "of sampled pools already hold $0", cls: "red" },
    { v: moon ? fmtAge(moon.medianAgeDays) : "–", l: "median age on Moonshot (the outlier)", cls: "green" },
  ];
  $("#statRow").innerHTML = cards.map((c) =>
    `<div class="stat"><div class="v ${c.cls || ""}">${c.v}</div><div class="l">${c.l}</div></div>`
  ).join("");
}

function renderCompare() {
  const tb = document.querySelector("#compareTable tbody");
  tb.innerHTML = launchpadsSorted().map((lp) => {
    const chg = lp.medianPriceChangeH24Pct;
    const chgHtml = chg === null || chg === undefined
      ? "–"
      : `<span class="${chg >= 0 ? "pos" : "neg"}">${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%</span>`;
    return `<tr>
      <td><span class="pill">${escapeHtml(lp.label)}</span></td>
      <td class="num">${fmtInt(lp.count)}</td>
      <td class="num">${fmtUsd(lp.medianLiquidityUsd)}</td>
      <td class="num">${fmtPct(lp.pctAbove1k)}</td>
      <td class="num">${fmtPct(lp.pctAbove10k)}</td>
      <td class="num">${lp.medianAgeDays ? fmtAge(lp.medianAgeDays) : "–"}</td>
      <td class="num">${fmtPct(lp.pctZeroLiquidity)}</td>
      <td class="num">${chgHtml}</td>
    </tr>`;
  }).join("");
}

function renderLeaders() {
  const tb = document.querySelector("#leaderTable tbody");
  const leaders = (snapshot.leaders || [])
    .filter((t) => !isBlockedName(displayName(t.name)))
    .slice(0, 15);
  tb.innerHTML = leaders.map((t, i) => {
    const chg = t.priceChangeSinceLaunchPct;
    const chgHtml = chg === null || chg === undefined
      ? "–"
      : `<span class="${chg >= 0 ? "pos" : "neg"}">${chg >= 0 ? "+" : ""}${chg.toFixed(0)}%</span>`;
    const shortAddr = t.baseTokenAddress ? t.baseTokenAddress.slice(0, 4) + "…" + t.baseTokenAddress.slice(-4) : "";
    return `<tr>
      <td class="num">${i + 1}</td>
      <td><strong>${escapeHtml(displayName(t.name) || "Unknown")}</strong><br><span class="muted small">${shortAddr}</span></td>
      <td><span class="pill">${escapeHtml(t.launchpadLabel || t.launchpad || "")}</span></td>
      <td class="num">${fmtAge(t.ageDays)}</td>
      <td class="num"><strong>${fmtUsd(t.totalLiquidityUsd)}</strong><br><span class="muted small">pool ${fmtUsd(t.poolLiquidityUsd)}</span></td>
      <td class="num">${chgHtml}</td>
      <td class="num">${fmtUsd(t.volumeH24Usd)}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="7" class="muted">No leaders in this snapshot.</td></tr>`;
}

// --- Chart: persistence profile (keyless) or true survival curves (keyed) ---
function renderChart() {
  const box = $("#chart");
  const legend = $("#chartLegend");
  const note = $("#chartNote");
  const toggle = $("#chartToggle");
  if (snapshot.mode === "keyed-cohorts") {
    if (toggle) toggle.style.display = "flex";
    renderSurvivalCurve(box, legend, note);
  } else {
    if (toggle) toggle.style.display = "none";
    renderPersistenceBars(box, legend, note);
  }
}

function renderPersistenceBars(box, legend, note) {
  const lps = launchpadsSorted().filter((lp) => lp.count >= 5);
  if (!lps.length) { box.innerHTML = `<p class="muted">Not enough data to draw the profile yet.</p>`; legend.innerHTML = ""; return; }
  const W = 960, rowH = 44, labelW = 170, barX = labelW + 10, barW = W - barX - 70, barH = 22;
  const H = lps.length * rowH + 34;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Persistence profile by launchpad">`;
  lps.forEach((lp, ri) => {
    const y = 14 + ri * rowH;
    svg += `<text x="0" y="${y + 15}" fill="#e8ecf3" font-size="13.5" font-weight="600">${escapeHtml(lp.label)}</text>`;
    svg += `<text x="0" y="${y + 31}" fill="#6b7a93" font-size="11.5">n=${fmtInt(lp.count)} · median ${fmtAge(lp.medianAgeDays)}</text>`;
    let x = barX;
    (lp.ageDistribution || []).forEach((b) => {
      const pct = b.pct || 0;
      const w = (pct / 100) * barW;
      if (w <= 0.5) return;
      svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${barH}" fill="${BUCKET_COLORS[b.bucket]}" rx="3"/>`;
      if (w >= 44) {
        svg += `<text x="${(x + w / 2).toFixed(1)}" y="${y + 15}" fill="#0b0e14" font-size="12" font-weight="700" text-anchor="middle">${pct.toFixed(0)}%</text>`;
      }
      x += w;
    });
    // right-edge total: share older than 7 days
    const old = (lp.ageDistribution || []).filter((b) => b.bucket === "7-30d" || b.bucket === "30d+")
      .reduce((s, b) => s + (b.pct || 0), 0);
    svg += `<text x="${barX + barW + 8}" y="${y + 15}" fill="#93a0b8" font-size="12">${old.toFixed(0)}% 7d+</text>`;
  });
  svg += `</svg>`;
  box.innerHTML = svg;
  legend.innerHTML = BUCKETS.map((b) =>
    `<span><i style="background:${BUCKET_COLORS[b]}"></i>${BUCKET_LABELS[b]}</span>`
  ).join("") + `<span class="muted">Right number = share of the launchpad's active pools older than 7 days.</span>`;
  const keyed = snapshot.mode && String(snapshot.mode).startsWith("keyed");
  note.textContent = keyed
    ? `Each bar is 100% of that launchpad's pools still trading (live pools returned by the CoinGecko Pro megafilter, snapshot ${new Date(snapshot.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}). ` +
      `A bar that is almost all red turns its tokens over within a day; a bar with a long green tail has tokens that keep trading. ` +
      `This is a persistence profile, not a cohort survival rate — verified 7 Dec 2026, the megafilter ignores creation-date filters, so it cannot enumerate a true 7/30-day launch census (see methodology).`
    : `Each bar is 100% of that launchpad's pools still trading (the sample the free API surfaces). ` +
      `A bar that is almost all red turns its tokens over within a day; a bar with a long green tail has tokens that keep trading. ` +
      `This is a persistence profile, not a cohort survival rate — the free API cannot enumerate every launch, so the definitive survival curves need the Analyst key's megafilter (see methodology).`;
}

function renderSurvivalCurve(box, legend, note) {
  // Retained for reference only. The megafilter was verified 7 Dec 2026 to
  // ignore creation-date filters, so no snapshot uses mode "keyed-cohorts"
  // and this renderer is not reached. It is kept so the intent stays visible.
  // Keyed census mode: byAge buckets ARE the true cohort survival rates.
  const key = threshold === 1000 ? "pctAbove1k" : "pctAbove10k";
  const lps = launchpadsSorted()
    .filter((lp) => (lp.byAge || []).filter((b) => b.count >= 3 && b[key] !== null).length >= 2)
    .slice(0, 6);
  if (!lps.length) { box.innerHTML = `<p class="muted">Not enough bucketed cohort data to draw a curve yet.</p>`; legend.innerHTML = ""; return; }
  const W = 960, H = 340, PL = 46, PR = 16, PT = 16, PB = 40;
  const iw = W - PL - PR, ih = H - PT - PB;
  const x = (i) => PL + (i / (BUCKETS.length - 1)) * iw;
  const y = (v) => PT + (1 - v / 100) * ih;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Survival curve">`;
  for (const gv of [0, 25, 50, 75, 100]) {
    svg += `<line x1="${PL}" y1="${y(gv)}" x2="${W - PR}" y2="${y(gv)}" stroke="#232b3d" stroke-width="1"/>`;
    svg += `<text x="${PL - 8}" y="${y(gv) + 4}" fill="#6b7a93" font-size="12" text-anchor="end">${gv}%</text>`;
  }
  BUCKETS.forEach((b, i) => {
    svg += `<text x="${x(i)}" y="${H - 12}" fill="#93a0b8" font-size="12.5" text-anchor="middle">${BUCKET_LABELS[b]} old</text>`;
  });
  lps.forEach((lp, li) => {
    const color = CURVE_COLORS[li % CURVE_COLORS.length];
    const pts = BUCKETS.map((b, i) => {
      const row = (lp.byAge || []).find((r) => r.bucket === b);
      return row && row.count >= 3 && row[key] !== null ? { i, v: row[key] } : null;
    }).filter(Boolean);
    if (pts.length < 2) return;
    const d = pts.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach((p) => {
      svg += `<circle cx="${x(p.i)}" cy="${y(p.v)}" r="4.5" fill="${color}" stroke="#0b0e14" stroke-width="1.5"/>`;
      svg += `<text x="${x(p.i)}" y="${y(p.v) - 10}" fill="${color}" font-size="12" font-weight="700" text-anchor="middle">${p.v.toFixed(0)}%</text>`;
    });
  });
  svg += `</svg>`;
  box.innerHTML = svg;
  legend.innerHTML = lps.map((lp, li) =>
    `<span><i style="background:${CURVE_COLORS[li % CURVE_COLORS.length]}"></i>${escapeHtml(lp.label)} (n=${fmtInt(lp.count)})</span>`
  ).join("");
  note.textContent =
    `Full-cohort survival curve (megafilter census): share of every pool launched in each age window still holding ` +
    `${threshold === 1000 ? "$1,000" : "$10,000"}+ liquidity. Only buckets with at least 3 pools are plotted.`;
}

function renderMethod() {
  $("#methodMode").textContent = snapshot.methodology || "";
  $("#generatedAt").textContent = snapshot.generatedAt
    ? "Snapshot: " + fmtTime(snapshot.generatedAt) + " · mode: " + (snapshot.mode || "")
    : "";
}

// --- Live refresh: newest pools, straight from the API in the browser ---
async function liveRefresh() {
  const cached = (() => {
    try {
      const c = JSON.parse(localStorage.getItem(LIVE_CACHE_KEY) || "null");
      if (c && Date.now() - c.at < LIVE_CACHE_MS) return c.data;
    } catch { /* ignore */ }
    return null;
  })();
  if (cached) { renderFresh(cached, "live"); return; }
  try {
    const res = await fetch(`${GT}/networks/solana/new_pools?page=1`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    const items = (json.data || []).slice(0, 12).map((p) => {
      const a = p.attributes || {};
      return {
        name: a.name || "Unknown",
        created: a.pool_created_at,
        liq: parseFloat(a.reserve_in_usd) || 0,
        price: parseFloat(a.base_token_price_usd) || 0,
      };
    });
    try { localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify({ at: Date.now(), data: items })); } catch { /* ignore */ }
    renderFresh(items, "live");
  } catch (e) {
    $("#freshNote").textContent = "Live refresh failed (" + e.message + ") — showing the snapshot's fresh launches below, which are still real data from the last fetch.";
  }
}

function renderFresh(items, source) {
  $("#liveLabel").textContent = source === "live" ? "Live · CoinGecko Onchain API" : "Snapshot · CoinGecko Onchain API";
  const shown = (items || []).filter((t) => !isBlockedName(displayName(t.name)));
  if (!shown.length) { $("#freshList").innerHTML = `<p class="muted">No fresh pools returned.</p>`; return; }
  $("#freshList").innerHTML = shown.map((t) => {
    const ageMin = t.created ? Math.max(0, Math.round((Date.now() - Date.parse(t.created)) / 60000)) : null;
    return `<div class="fresh-item">
      <div class="n">${escapeHtml(displayName(t.name))}</div>
      <div class="m">launched ${ageMin === null ? "?" : ageMin + " min ago"} · liquidity ${fmtUsd(t.liq)}${t.price ? " · price $" + t.price.toPrecision(3) : ""}</div>
    </div>`;
  }).join("");
  $("#freshNote").textContent = source === "live"
    ? "Fetched live just now; cached for 10 minutes in your browser so the page stays inside the free API rate limit."
    : "From the committed snapshot (last fetch). The page tries to refresh this live when it loads.";
}

const btn1k = document.getElementById("btn1k");
const btn10k = document.getElementById("btn10k");
if (btn1k && btn10k) {
  btn1k.addEventListener("click", () => {
    threshold = 1000;
    btn1k.classList.add("active");
    btn10k.classList.remove("active");
    renderChart();
  });
  btn10k.addEventListener("click", () => {
    threshold = 10000;
    btn10k.classList.add("active");
    btn1k.classList.remove("active");
    renderChart();
  });
}

(async function init() {
  try {
    snapshot = await loadSnapshot();
    renderHeadline();
    renderCompare();
    renderLeaders();
    renderChart();
    renderMethod();
    // Show the snapshot's fresh launches immediately (real data), then try live.
    renderFresh((snapshot.freshLaunches || []).slice(0, 12).map((p) => ({
      name: p.name, created: p.poolCreatedAt, liq: p.reserveUsd, price: p.basePriceUsd,
    })), "snapshot");
  } catch (e) {
    $("#headlineText").textContent = "Could not load the data snapshot (" + e.message + ").";
    $("#liveLabel").textContent = "Snapshot missing — trying live API only";
  }
  liveRefresh();
})();
