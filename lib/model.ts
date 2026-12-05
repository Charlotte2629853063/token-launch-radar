// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures, calibrated on the snapshot's own
// live-token protocols instead of one house multiple for every category:
//
//   sample     = live-token protocols (mcap > 0), deduplicated by CoinGecko id (largest TVL kept)
//   r          = mcap_usd / tvl_usd, winsorized to [0.001, 2.0]
//   prior      = exp(mean(log r)) over the whole sample (the market's own anchor)
//   multiple_c = exp((n_c x mean(log r_c) + K x log(prior)) / (n_c + K)), K = 4
//                a category with few launched peers shrinks toward the prior; a category with
//                none uses the prior and says so (multiple_source: 'prior')
//   growth     = clamp(change_7d, -20, 20) per cent; growthMult = 1 + growth / 200 (+-10% cap)
//   implied    = max(1, round(tvl_usd x multiple_c x growthMult))
//   interval   = the category's p25/p75 of r, shrunk toward the sample's p25/p75 the same way
//
// The calibration is recomputed from the snapshot at run time, so every multiple on the board can be
// re-derived from the sealed input alone. No protocol name is ever special-cased: the same function
// scores every row, and the dashboard's sandbox exposes the prior and K.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  // base_multiple is the calibration prior's starting value; buildBoard recomputes the prior from
  // the snapshot's live-token sample and reports the value it used in radar.calibration.prior.
  base_multiple: 0.175,
  growth_weight: 0.5,
  growth_floor: -20,
  growth_cap: 20,
  maturity_floor: 1.0,
  maturity_range: 0,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2-calibrated';

/** Shrinkage strength: a category's own sample counts against this many prior observations. */
export const SHRINK_K = 4;

/** Winsorization bounds for mcap/TVL ratios before any averaging. */
export const RATIO_FLOOR = 0.001;
export const RATIO_CAP = 2.0;

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  /** The calibrated mcap/TVL multiple this row was scored with. */
  category_multiple: number;
  /** How many launched peers in its category the multiple rests on. */
  multiple_n: number;
  /** 'category' when the category has launched peers, 'prior' when it has none. */
  multiple_source: 'category' | 'prior';
  /** Implied value at the category's shrunk p25 / p75 ratio: the honest uncertainty band. */
  implied_low_usd: number;
  implied_high_usd: number;
  /** 'watchlist' for the snapshot's floor set, 'early' for the below-floor radar rows. */
  tier: 'watchlist' | 'early';
}

/** One category's calibration: its launched-peer count, shrunk multiple and ratio quartiles. */
export interface CategoryCalibration {
  n: number;
  multiple: number;
  p25: number;
  p75: number;
}

/** The whole calibration, recomputed from the snapshot: everything the methodology page shows. */
export interface Calibration {
  prior: number;
  shrink_k: number;
  ratio_floor: number;
  ratio_cap: number;
  sample_n: number;
  overall_p25: number;
  overall_p75: number;
  categories: Record<string, CategoryCalibration>;
  validation: {
    /** Leave-one-out: each launched protocol predicted from a calibration fitted without it. */
    loo_median_abs_log_error: number;
    loo_within_2x_share: number;
    /** The same errors for the house model's single 0.25 multiple, on the same sample. */
    house_median_abs_log_error: number;
    house_within_2x_share: number;
    n: number;
  };
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  calibration: Calibration;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A quantile of a sorted array, linearly interpolated. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Shrink a category statistic toward the prior in log space: n real observations against K prior ones. */
function shrink(statistic: number, n: number, prior: number): number {
  return Math.exp((n * Math.log(statistic) + SHRINK_K * Math.log(prior)) / (n + SHRINK_K));
}

/**
 * Calibrate category multiples from the snapshot's own live-token protocols: mcap/TVL ratios,
 * deduplicated by CoinGecko id (the largest-TVL entry per token, so versioned pools of one token
 * count once), winsorized, then shrunk toward the whole sample's geometric mean.
 */
export function calibrate(snapshot: Snapshot): Calibration {
  const byToken = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.gecko_id ?? p.slug;
    const kept = byToken.get(key);
    if (kept === undefined || p.tvl_usd > kept.tvl_usd) byToken.set(key, p);
  }
  const sample = [...byToken.values()];
  const ratios = sample.map((p) => Math.min(RATIO_CAP, Math.max(RATIO_FLOOR, p.mcap_usd! / p.tvl_usd)));
  const sortedAll = [...ratios].sort((a, b) => a - b);
  const prior = ratios.length > 0
    ? Math.exp(ratios.reduce((s, r) => s + Math.log(r), 0) / ratios.length)
    : MODEL.base_multiple;
  const overallP25 = ratios.length > 0 ? quantile(sortedAll, 0.25) : prior;
  const overallP75 = ratios.length > 0 ? quantile(sortedAll, 0.75) : prior;

  const byCategory = new Map<string, number[]>();
  sample.forEach((p, i) => {
    const cat = p.category ?? 'Uncategorized';
    const list = byCategory.get(cat) ?? [];
    list.push(ratios[i]!);
    byCategory.set(cat, list);
  });

  const categories: Record<string, CategoryCalibration> = {};
  for (const [cat, list] of byCategory) {
    const sorted = [...list].sort((a, b) => a - b);
    const geoMean = Math.exp(list.reduce((s, r) => s + Math.log(r), 0) / list.length);
    categories[cat] = {
      n: list.length,
      multiple: round4(shrink(geoMean, list.length, prior)),
      p25: round4(shrink(quantile(sorted, 0.25), list.length, overallP25)),
      p75: round4(shrink(quantile(sorted, 0.75), list.length, overallP75)),
    };
  }

  // Leave-one-out validation on the launched sample: predict each protocol's ratio from a
  // calibration fitted without it (prior and category both refit), and score the house model's
  // single 0.25 multiple on the same protocols. Errors are measured against the raw ratios, not
  // the winsorized ones the fit uses, so clipping cannot flatter the score. The methodology page
  // shows both models' numbers: category multiples mainly correct systematic category bias and
  // ranking, while individual ratios stay dispersed, which is why every row carries a band.
  const looErrors: number[] = [];
  const houseErrors: number[] = [];
  sample.forEach((p, i) => {
    const raw = p.mcap_usd! / p.tvl_usd;
    const rest = ratios.filter((_, j) => j !== i);
    const looPrior = Math.exp(rest.reduce((s, r) => s + Math.log(r), 0) / rest.length);
    const peers = sample
      .map((q, j) => ({ q, r: ratios[j]! }))
      .filter(({ q }, j) => j !== i && (q.category ?? 'Uncategorized') === (p.category ?? 'Uncategorized'))
      .map(({ r }) => r);
    const predicted = peers.length > 0
      ? shrink(Math.exp(peers.reduce((s, r) => s + Math.log(r), 0) / peers.length), peers.length, looPrior)
      : looPrior;
    looErrors.push(Math.abs(Math.log(predicted / raw)));
    houseErrors.push(Math.abs(Math.log(0.25 / raw)));
  });
  const medianOf = (xs: number[]): number => quantile([...xs].sort((a, b) => a - b), 0.5);
  const within2x = (xs: number[]): number => xs.filter((e) => e <= Math.log(2)).length / Math.max(1, xs.length);

  return {
    prior: round4(prior),
    shrink_k: SHRINK_K,
    ratio_floor: RATIO_FLOOR,
    ratio_cap: RATIO_CAP,
    sample_n: sample.length,
    overall_p25: round4(overallP25),
    overall_p75: round4(overallP75),
    categories,
    validation: {
      loo_median_abs_log_error: round4(medianOf(looErrors)),
      loo_within_2x_share: round4(within2x(looErrors)),
      house_median_abs_log_error: round4(medianOf(houseErrors)),
      house_within_2x_share: round4(within2x(houseErrors)),
      n: sample.length,
    },
  };
}

/** The calibration one protocol is scored with: its category's, or the prior when it has no peers. */
export function calibrationFor(protocol: SnapshotProtocol, cal: Calibration): CategoryCalibration & { source: 'category' | 'prior' } {
  const found = protocol.category !== null ? cal.categories[protocol.category] : undefined;
  if (found !== undefined) return { ...found, source: 'category' };
  return { n: 0, multiple: cal.prior, p25: cal.overall_p25, p75: cal.overall_p75, source: 'prior' };
}

/** The multipliers, the implied value and its uncertainty band one protocol gets under the calibration. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants, cal: Calibration): { implied: number; impliedLow: number; impliedHigh: number; multiple: number; multipleN: number; multipleSource: 'category' | 'prior'; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const maturityMult = 1;
  const c = calibrationFor(protocol, cal);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * c.multiple * growthMult));
  const impliedLow = Math.max(1, Math.round(protocol.tvl_usd * c.p25 * growthMult));
  const impliedHigh = Math.max(implied, Math.round(protocol.tvl_usd * c.p75 * growthMult));
  return { implied, impliedLow, impliedHigh, multiple: c.multiple, multipleN: c.n, multipleSource: c.source, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, cal: Calibration = calibrate(snapshot)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { implied, multiple, growthPct, growthMult, maturityMult, age } = impliedValue(p, snapshot.as_of, model, cal);
    return { p, implied, multiple, growthPct, growthMult, maturityMult, age };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's positioning playbook: the qualifying action, the weekly rhythm, and the exit rule. */
interface Playbook {
  action: (name: string, capital: number, chain: string) => string;
  weekly: string;
  risk: string;
}

const PLAYBOOKS: { match: string[]; play: Playbook }[] = [
  {
    match: ['curator', 'allocator'],
    play: {
      action: (name, capital, chain) => `Deposit $${capital} of USDC into a ${name} curated vault on ${chain} and keep the vault shares in the farming wallet. Curators allocate across markets, so the deposit itself is the qualifying position.`,
      weekly: `Check the vault's allocation page weekly and make one small top-up or rebalance deposit so the wallet stays an active allocator, not a one-time depositor.`,
      risk: `Exit if the vault's underlying markets show a depeg, a paused market or a curator announcement of a wind-down; withdraw to USDC first, then decide.`,
    },
  },
  {
    match: ['rwa'],
    play: {
      action: (name, capital, chain) => `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} through its official mint page and hold the token. Complete any KYC step the issuer requires before minting; never use a look-alike mint page.`,
      weekly: `Hold through at least one yield distribution cycle and record the distribution in the farm log; add a small second mint only if the first settled cleanly.`,
      risk: `Exit if the issuer pauses redemptions, the backing attestation lapses, or the token trades more than 2% below its stated NAV for a full day.`,
    },
  },
  {
    match: ['lend', 'cdp', 'collateral'],
    play: {
      action: (name, capital, chain) => `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay within the same week. A supply-plus-borrow history usually qualifies more deeply than supply alone.`,
      weekly: `Alternate a small supply, a small borrow and a repay each week so the wallet shows sustained two-sided use of the market.`,
      risk: `Keep the borrow under 30% of the supplied value so a price move cannot liquidate the position; exit if the market's utilization stays pinned near 100% and withdrawals stall.`,
    },
  },
  {
    match: ['dex', 'yield', 'leveraged farm', 'liquidity'],
    play: {
      action: (name, capital, chain) => `Provide $${capital} of liquidity to ${name}'s deepest stable or blue-chip pool on ${chain} and keep the LP position open. Prefer a stable pair for a first position so impermanent loss stays small.`,
      weekly: `Harvest or compound any pool fees weekly and make one small swap through the pool so the wallet is both a liquidity provider and a user.`,
      risk: `Exit if the pool's TVL drops more than 40% in a week, the pair depegs, or the protocol announces a pool migration; migrate only through the official page.`,
    },
  },
  {
    match: ['staking', 'restak'],
    play: {
      action: (name, capital, chain) => `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token in the farming wallet. If the protocol offers operator or AVS selection, pick one operator and record the choice.`,
      weekly: `Check the operator's status weekly and claim or restake any rewards through the official page; do not move the stake between operators mid-window.`,
      risk: `Exit if the operator is slashed, the receipt token depegs more than 3% from the underlying, or the withdrawal queue grows beyond the stated unbonding period.`,
    },
  },
  {
    match: ['bridge'],
    play: {
      action: (name, capital, chain) => `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds once in its app (a deposit or a swap) so the wallet is recorded as a bridge user, not only a passer-through.`,
      weekly: `Make one small bridge transfer each week, alternating direction when the bridge supports it, and keep each transfer's receipt in the log.`,
      risk: `Never bridge more than the farming capital in one transfer; stop if the bridge pauses withdrawals or its attestation set changes without an official announcement.`,
    },
  },
  {
    match: ['stable'],
    play: {
      action: (name, capital, chain) => `Mint or deposit $${capital} of ${name}'s stable asset on ${chain} through the official page and hold it, then use a small part in one partner pool the protocol itself lists.`,
      weekly: `Hold the stable balance across weekly snapshots and make one small transfer or pool deposit each week so the wallet stays visibly active.`,
      risk: `Exit immediately if the stable asset trades below $0.98 for more than a day or the issuer's reserve attestation is delayed; redeem through the official page only.`,
    },
  },
  {
    match: ['perpetual', 'derivative', 'options'],
    play: {
      action: (name, capital, chain) => `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small delta-neutral hedge, then close it. The goal is a recorded trading history, not directional profit.`,
      weekly: `Repeat one small open-and-close trade each week and keep total fees under $5 a week; never increase size to chase volume tiers.`,
      risk: `Keep margin usage under 20% so a volatile week cannot liquidate the account; withdraw if the venue pauses withdrawals or its insurance fund is drawn down.`,
    },
  },
  {
    match: ['prediction'],
    play: {
      action: (name, capital) => `Fund $${capital} and place one small position in a liquid market on ${name}, choosing a market that resolves within the farming window so the wallet also records a settlement.`,
      weekly: `Place one small position a week in a different liquid market and claim settlements promptly; keep each position under $20.`,
      risk: `Treat every position as spent capital: never add funds to recover a losing market, and stop if the venue changes its resolution rules mid-market.`,
    },
  },
  {
    match: ['insurance'],
    play: {
      action: (name, capital, chain) => `Buy $${capital} of cover from ${name} on ${chain} for a protocol you already use, and keep the policy active for its full term.`,
      weekly: `Check the policy's coverage status weekly; renew once if the first term expires inside the farming window.`,
      risk: `Do not buy cover on a protocol you do not use just to farm; exit at term end if the underwriter pool's capital ratio falls below its stated minimum.`,
    },
  },
];

const GENERIC_PLAYBOOK: Playbook = {
  action: (name, capital, chain) => `Deposit $${capital} of USDC into ${name} on ${chain} through its official app and keep the position open. Use the product's main action once after depositing so the wallet records real use.`,
  weekly: `Make one qualifying action each week, such as a deposit, a swap, a vote or a claim, through the official app.`,
  risk: `Exit if the protocol pauses withdrawals, its TVL drops more than 40% in a week, or its official channels announce an exploit; withdraw through the official app only.`,
};

/** The playbook for a protocol's category. */
function playbookFor(p: SnapshotProtocol): Playbook {
  const c = (p.category ?? '').toLowerCase();
  for (const { match, play } of PLAYBOOKS) if (match.some((m) => c.includes(m))) return play;
  return GENERIC_PLAYBOOK;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is a
 * positioning playbook derived from the protocol's own record (category, chains, TVL, age): it
 * never claims a points program exists, and every step routes through the protocol's official page.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const play = playbookFor(p);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Fund it from an exchange withdrawal or a bridge you already trust, and bookmark ${p.name}'s official app from its own site, never from a search ad.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: play.action(p.name, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
  ];
  if (secondChain !== null) {
    steps.push({
      text: `Repeat a smaller version of the position on ${secondChain} (about a third of the capital) so the wallet is active on more than one of ${p.name}'s chains; multi-chain activity is harder to dismiss as a single snapshot.`,
      cost: 'about $3 of gas',
      time: '10 minutes',
    });
  }
  steps.push(
    {
      text: play.weekly,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot. If ${p.name} publishes a points or rewards page, check it only through the official app and record what it shows; a real claim never asks you to pay a fee or share a seed phrase.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: play.risk,
      cost: 'about $3 of gas to exit',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position, prove the activity, or unwind it in the right order.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow, snapshot: Snapshot, cal: Calibration): RadarRow {
  const protocol = snapshot.protocols.find((p) => p.slug === row.slug);
  const c = protocol !== undefined
    ? calibrationFor(protocol, cal)
    : { n: 0, multiple: cal.prior, p25: cal.overall_p25, p75: cal.overall_p75, source: 'prior' as const };
  const growthMult = row.model.growth_multiplier;
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: growthMult,
    maturity_multiplier: row.model.maturity_multiplier,
    category_multiple: c.multiple,
    multiple_n: c.n,
    multiple_source: c.source,
    implied_low_usd: Math.max(1, Math.round(row.tvl_usd * c.p25 * growthMult)),
    implied_high_usd: Math.max(row.implied_value_usd, Math.round(row.tvl_usd * c.p75 * growthMult)),
    tier: snapshot.watchlist.includes(row.slug) ? 'watchlist' : 'early',
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot);
  const board = buildBoard(snapshot, model, cal);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: { ...model, base_multiple: cal.prior },
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, snapshot, cal)),
    live,
    calibration: cal,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
