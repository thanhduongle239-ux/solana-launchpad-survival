# Solana Launchpad Survival Study

**Of every token launched on Solana's launchpads, how many still have real liquidity after 7 and 30 days — and which launchpad's tokens survive best?**

A live dashboard built on the [CoinGecko Onchain API](https://docs.coingecko.com/). Built for the [Superteam Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/) (Analytics, Data & Media track), December 2026.

**Live demo:** https://thanhduongle239-ux.github.io/solana-launchpad-survival/

## The headline (real numbers, 7 Dec 2026)

> **100% of the pump.fun pools still trading are less than a day old — and 0% of them already hold $0.**
> Moonshot is the outlier: its active pools average **10 days** old, none sit at $0, and its median liquidity is **$5,017** — versus $1,387 on pump.fun.

Across all 1,082 sampled pools, the median age is 13 hours and 30% already hold $0 liquidity. Meteora DBC is the harshest: all of its active pools are under a day old and 87.5% hold $0 (Bags.fm is nearly as harsh: 75% at $0).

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

## Demo video

The 2-minute-34-second demo is a narrated screen walkthrough of the live dashboard above (headline → persistence chart → comparison table → survivor leaderboard → Just-launched feed → methodology). It is recorded, not mocked up: `node scripts/record-demo.mjs` drives the real dashboard in headless Chromium (Playwright video capture), narration is `video/narration.txt` (English, TTS), and `video/demo.mp4` is the mixed result. Upload `video/demo.mp4` to Loom or YouTube for the submission link.

## Refresh the data

```bash
# Keyless — free CoinGecko Onchain API tier (GeckoTerminal), no key needed.
node scripts/fetch-data.mjs

# With an Analyst key — live pools via the Pro megafilter endpoint.
# The complimentary hackathon key was claimed 7 Dec 2026 (access ends
# 31 Dec 2026). Verified 7 Dec 2026: megafilter ignores creation-date
# filters, so the keyed snapshot is a persistence profile of live pools,
# not a cohort census — the dashboard says so plainly.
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
| `GET /onchain/pools/megafilter` (Pro, Analyst key) | Live pools per launchpad. Documented to filter by creation-date window, but **verified 7 Dec 2026 to ignore those filters** (both `pool_created_at_gt/lt` and `gte/lte` tested) — so it returns live pools, not a cohort census |

Data is attributed wherever it is shown ("Data by CoinGecko API"), following the [CoinGecko attribution guide](https://brand.coingecko.com/).

## How Solana is used

The entire study is Solana onchain data: every pool, price, and liquidity figure is a Solana DEX pool (pump.fun, Raydium LaunchLab, Moonshot, Boop.fun, Meteora DBC, Heaven, Moonit, Bags.fm) read through the CoinGecko Onchain API. There is no wallet connection and no transaction — the product is read-only analytics on Solana onchain activity, which is the meaningful Solana integration for this track. No wallet is faked.

## Methodology — read this before quoting a number

- **Survival is defined as** a pool (or token) still holding at least $1,000 — and, separately, at least $10,000 — of liquidity (`reserve_in_usd`) at the age shown.
- **Age** is the pool's creation time (`pool_created_at`) measured against the fetch time.
- **Launchpad** is the DEX the pool was found on.
- **Total liquidity** for a token sums `reserve_in_usd` across every pool for that token.
- **Price since launch** uses the token's oldest pool's daily OHLCV candles: first close to latest close. It is shown only when at least 2 daily candles exist (a pool younger than a day has a single partial candle, so no change can be measured).
- **What this snapshot is — and is not (7 Dec 2026, Analyst key).** The snapshot is 1,082 live pools across 7 launchpads, returned by the CoinGecko Onchain Pro megafilter endpoint. It is a **persistence profile**, not a census: on 7 Dec 2026 we verified that the megafilter ignores creation-date filters — requests for pools created in the 7-day window (29 Nov–1 Dec) and the 30-day window (6–8 Nov), using both `pool_created_at_gt/lt` and `gte/lte`, both returned pools created minutes ago instead. So no true 7/30-day survival curve can be computed from this endpoint, and this dashboard does not claim one. What it shows honestly is how old the pools still trading on each launchpad are, and how much liquidity they hold. (The original 6 Dec 2026 snapshot was a keyless free-tier sample of 1,112 pools with the same honest framing; the keyed refresh keeps the framing because the endpoint limitation turned out to apply to the keyed path too.)
- **Display names.** Token names are shown with Unicode bidi/control characters stripped, and names containing slurs or hate terms are excluded from display. The raw pool data in `data/pools.json` is unaltered.
- **What would make it a census.** A source that can actually enumerate every pool launched in a date window. The megafilter cannot do that (see above), so this study reports the persistence profile and says so — a survival rate computed from live pools would be biased and would be wrong.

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
