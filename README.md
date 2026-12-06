# token launch radar

![make.fun](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/Charlotte2629853063/token-launch-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/Charlotte2629853063/token-launch-radar/reward.svg)

A pre-token protocol radar: it ranks tokenless DeFi protocols by an implied market-cap scale, calibrated on the launched protocols inside the same snapshot — with the uncertainty shown, not hidden.

Built for the [make.fun token launch radar bounty](https://make.fun/bounty/token-radar-01).

## What it does
- Builds a 200-row board (watchlist 40/40 + early 160) from the 2026-11-14 snapshot (758 protocols).
- Calibrates category multiples at runtime from the snapshot's own launched sample (n=128 after gecko_id dedup; r = mcap/TVL winsorized to [0.001, 2.0]; prior 0.1887; log-space shrinkage K=4).
- Every row shows its multiple, sample n, source (category/prior), p25–p75 uncertainty band, and tier.
- Each protocol gets a step-by-step derivation (TVL × category multiple × growth adjustment = implied) and a category-specific farm plan (10 playbooks, 6–7 steps, with capital tiers and exit conditions).

## Honest validation
Leave-one-out on the calibration sample: median absolute log error 1.582 vs the house 0.25 baseline's 1.591; within-2× hit rate 26.6% vs 30.5%. The category multiples correct systematic category bias and ranking — they do not improve single-point accuracy, and the methodology page says so. No launch probabilities are invented: the snapshot has no launch-outcome labels to fit.

## Run
`MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>` writes board.json, data.js, the dashboard, screenshots, and dossier.json. The dashboard is vanilla HTML/JS/CSS with no network requests.

## Caveats
Data as of 2026-11-14. mcap/TVL is not an issuance-price forecast; read implied together with its band and n.
