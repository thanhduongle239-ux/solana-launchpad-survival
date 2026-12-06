# Solana Launchpad Survival Study

**Of every token launched on Solana's launchpads, how many still have real liquidity after 7 and 30 days — and which launchpad's tokens survive best?**

A live dashboard built on the [CoinGecko Onchain API](https://docs.coingecko.com/). Built for the [Superteam Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/) (Analytics, Data & Media track), December 2026.

**Live demo:** https://thanhduongle239-ux.github.io/solana-launchpad-survival/

## The headline (real numbers, 6 Dec 2026)

> **92.5% of the pump.fun pools still trading are less than a day old — and 26.5% of them already hold $0.**
> Moonshot is the outlier: its active pools average **9 days** old, none sit at $0, and its median liquidity is **$4,925** — versus $1,374 on pump.fun.

Across all 1,112 sampled pools, the median age is 0.8 days and 29% already hold $0 liquidity. Meteora DBC is the harshest: 99% of its active pools are under a day old and 86% hold $0.

These numbers are computed from live CoinGecko Onchain API responses — see `data/snapshot.json` and `data/pools.json`. Nothing here is invented.

## Run it

No build step, no key needed. Just serve the folder (a static server is required so the page can fetch `data/snapshot.json`):

```bash
# any static server works, e.g.:
npx serve .
# or:
python3 -m http.server 8000
```

Then open http://localhost:8000 (or the `npx serve` URL). The page shows the committed snapshot immediately, then live-refreshes the "Just launched" feed from the CoinGecko Onchain API in your browser (cached 10 minutes).

## Refresh the data

```bash
# Keyless — free CoinGecko Onchain API tier (GeckoTerminal), no key needed.
node scripts/fetch-data.mjs

# With an Analyst key — full launch cohorts via the Pro megafilter endpoint.
# Claim the complimentary hackathon key via the access form on the Superteam
# listing (by 12 Dec 2026, 23:59 UTC), then:
cp .env.example .env   # put your key in .env (never commit .env)
COINGECKO_API_KEY=your_key_here node scripts/fetch-data.mjs
```

`scripts/fetch-data.mjs` writes `data/snapshot.json` (the numbers the dashboard shows) and `data/pools.json` (the raw sampled pools, for transparency). Helper scripts:

- `scripts/recompute.mjs` — re-derives persistence stats and re-measures "price since launch" from daily OHLCV (only when ≥ 2 daily candles exist).
- `scripts/survivors.mjs` — rebuilds the Survivor Leaderboard from pools aged 7+ days, enriched with total token liquidity and price change since launch.

## How CoinGecko API is used

All data comes from the CoinGecko Onchain API. The free tier is `api.geckoterminal.com` (no key, CORS-enabled); the Pro tier is `pro-api.coingecko.com` (Analyst key, unlocks the megafilter).

| Endpoint | Used for |
|---|---|
| `GET /networks/solana/dexes/{dex}/pools` | Pools per launchpad (10 pages × 20 per DEX) — the sample the dashboard is built on |
| `GET /networks/solana/new_pools` | The live "Just launched" feed in the browser |
| `GET /networks/solana/tokens/{address}/pools` | Total liquidity per token (all pools) — a graduated token's liquidity lives in its Raydium pool, not the bonding curve |
| `GET /networks/solana/pools/{address}/ohlcv/day` | Price since launch, from the token's oldest pool's daily candles |
| `GET /onchain/pools/megafilter` (Pro, Analyst key) | Full launch cohorts by creation-date window (7-day and 30-day) — the census the free tier cannot do |

Data is attributed wherever it is shown ("Data by CoinGecko API"), following the [CoinGecko attribution guide](https://brand.coingecko.com/).

## How Solana is used

The entire study is Solana onchain data: every pool, price, and liquidity figure is a Solana DEX pool (pump.fun, Raydium LaunchLab, Moonshot, Boop.fun, Meteora DBC, Heaven, Moonit, Bags.fm) read through the CoinGecko Onchain API. There is no wallet connection and no transaction — the product is read-only analytics on Solana onchain activity, which is the meaningful Solana integration for this track. No wallet is faked.

## Methodology — read this before quoting a number

- **Survival is defined as** a pool (or token) still holding at least $1,000 — and, separately, at least $10,000 — of liquidity (`reserve_in_usd`) at the age shown.
- **Age** is the pool's creation time (`pool_created_at`) measured against the fetch time.
- **Launchpad** is the DEX the pool was found on.
- **Total liquidity** for a token sums `reserve_in_usd` across every pool for that token.
- **Price since launch** uses the token's oldest pool's daily OHLCV candles: first close to latest close. It is shown only when at least 2 daily candles exist (a pool younger than a day has a single partial candle, so no change can be measured).
- **What the keyless snapshot is — and is not.** The free API surfaces ~200 pools per launchpad (10 pages), ranked by recent activity. It cannot enumerate every launch, and dead pools stop being surfaced. A survival rate computed from that sample would be biased upward and would rise with age, which is wrong — so this dashboard does **not** present one. Instead it shows the **persistence profile**: how old the pools still trading on each launchpad are, and how much liquidity they hold. That is honest and it is the real story (pump.fun turns over within hours; Moonshot persists).
- **What makes it a census.** The Analyst key unlocks the onchain `megafilter` endpoint, which filters pools by creation-date window and returns every pool in a 7-day or 30-day cohort. Run the fetch script with `COINGECKO_API_KEY` and the snapshot (and the dashboard's survival curves) switch to full-cohort data. The code already supports it; the key is the only missing piece.

## Screenshots

![Dashboard headline and persistence profile](screenshots/01-headline.png)
![Launchpad comparison and survivor leaderboard](screenshots/02-table-leaderboard.png)
![Methodology and live launches](screenshots/03-methodology-live.png)

## Project structure

```
index.html          dashboard
app.js              rendering, charts (hand-rolled SVG), live refresh
styles.css          design
data/
  snapshot.json     computed numbers the dashboard shows (real API data)
  pools.json        raw sampled pools (transparency)
scripts/
  fetch-data.mjs    fetch + compute (keyless sample, or keyed megafilter cohorts)
  recompute.mjs     re-derive persistence stats, re-measure price since launch
  survivors.mjs     rebuild the 7d+ survivor leaderboard
.env.example        key placeholder only — never commit a real key
```

## Built during the hackathon

Fresh project, started 6 Dec 2026 for the Long Tail hackathon (1–15 Dec 2026). Not financial advice — liquidity and prices move fast; a pool alive now can be dead in an hour.
