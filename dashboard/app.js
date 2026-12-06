// Token Radar dashboard: a static page over window.RADAR (written by main.ts from the same board).
// No framework, no network. Every number on the page is either read from the data or recomputed
// from it in the open: the board table, the detail drawer's four-step derivation, the scatter's
// bands and the sandbox all derive from the published calibration, and the drawer checks its
// recomputation against board.json's implied value in plain sight.
(function () {
  'use strict';
  var DATA = (typeof window !== 'undefined' && window.RADAR) || null;
  if (!DATA) return;
  var CAL = DATA.calibration;
  var ROWS = DATA.rows;
  var LIVE = DATA.live;

  // ---------- formatting ----------
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + trim(n / 1e9) + 'B';
    if (abs >= 1e6) return '$' + trim(n / 1e6) + 'M';
    if (abs >= 1e3) return '$' + trim(n / 1e3) + 'k';
    return '$' + Math.round(n);
  }
  function trim(x) {
    var s = x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2);
    return s.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtMult(n) { return '×' + (Math.round(n * 1000) / 1000).toString(); }
  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    if (days >= 365) return (Math.round(days / 36.5) / 10) + 'y';
    return days + 'd';
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- model recomputation (mirrors lib/model.ts) ----------
  function growthMultOf(change7d) {
    var g = (typeof change7d === 'number' && isFinite(change7d)) ? change7d : 0;
    var clamped = Math.min(20, Math.max(-20, g));
    return { raw: g, clamped: clamped, mult: 1 + clamped / 200 };
  }
  function calFor(row) {
    var c = row.category ? CAL.categories[row.category] : undefined;
    if (c) return { n: c.n, multiple: c.multiple, p25: c.p25, p75: c.p75, source: 'category' };
    return { n: 0, multiple: CAL.prior, p25: CAL.overall_p25, p75: CAL.overall_p75, source: 'prior' };
  }
  function impliedOf(row) {
    var g = growthMultOf(row.change_7d);
    var c = calFor(row);
    var implied = Math.max(1, Math.round(row.tvl_usd * c.multiple * g.mult));
    // board.json's band endpoints use the growth multiplier rounded to 4 decimals
    // (radarRow reads row.model.growth_multiplier); mirror that so the page matches the board.
    var gBand = Math.round(g.mult * 1e4) / 1e4;
    var low = Math.max(1, Math.round(row.tvl_usd * c.p25 * gBand));
    var high = Math.max(implied, Math.round(row.tvl_usd * c.p75 * gBand));
    return { implied: implied, low: low, high: high, growth: g, cal: c };
  }

  // ---------- farm plans (ported verbatim from lib/model.ts so the page matches board.json) ----------
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5000000000) return 250;
    if (p.tvl_usd >= 1000000000) return 150;
    if (p.tvl_usd >= 100000000) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  var PLAYBOOKS = [
    { match: ['curator', 'allocator'], play: {
      action: function (name, capital, chain) { return 'Deposit $' + capital + ' of USDC into a ' + name + ' curated vault on ' + chain + ' and keep the vault shares in the farming wallet. Curators allocate across markets, so the deposit itself is the qualifying position.'; },
      weekly: "Check the vault's allocation page weekly and make one small top-up or rebalance deposit so the wallet stays an active allocator, not a one-time depositor.",
      risk: "Exit if the vault's underlying markets show a depeg, a paused market or a curator announcement of a wind-down; withdraw to USDC first, then decide." } },
    { match: ['rwa'], play: {
      action: function (name, capital, chain) { return 'Mint $' + capital + ' of ' + name + "'s yield-bearing asset on " + chain + " through its official mint page and hold the token. Complete any KYC step the issuer requires before minting; never use a look-alike mint page."; },
      weekly: 'Hold through at least one yield distribution cycle and record the distribution in the farm log; add a small second mint only if the first settled cleanly.',
      risk: 'Exit if the issuer pauses redemptions, the backing attestation lapses, or the token trades more than 2% below its stated NAV for a full day.' } },
    { match: ['lend', 'cdp', 'collateral'], play: {
      action: function (name, capital, chain) { return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow a small amount against it and repay within the same week. A supply-plus-borrow history usually qualifies more deeply than supply alone.'; },
      weekly: 'Alternate a small supply, a small borrow and a repay each week so the wallet shows sustained two-sided use of the market.',
      risk: "Keep the borrow under 30% of the supplied value so a price move cannot liquidate the position; exit if the market's utilization stays pinned near 100% and withdrawals stall." } },
    { match: ['dex', 'yield', 'leveraged farm', 'liquidity'], play: {
      action: function (name, capital, chain) { return 'Provide $' + capital + ' of liquidity to ' + name + "'s deepest stable or blue-chip pool on " + chain + ' and keep the LP position open. Prefer a stable pair for a first position so impermanent loss stays small.'; },
      weekly: 'Harvest or compound any pool fees weekly and make one small swap through the pool so the wallet is both a liquidity provider and a user.',
      risk: "Exit if the pool's TVL drops more than 40% in a week, the pair depegs, or the protocol announces a pool migration; migrate only through the official page." } },
    { match: ['staking', 'restak'], play: {
      action: function (name, capital, chain) { return "Stake $" + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token in the farming wallet. If the protocol offers operator or AVS selection, pick one operator and record the choice.'; },
      weekly: "Check the operator's status weekly and claim or restake any rewards through the official page; do not move the stake between operators mid-window.",
      risk: 'Exit if the operator is slashed, the receipt token depegs more than 3% from the underlying, or the withdrawal queue grows beyond the stated unbonding period.' } },
    { match: ['bridge'], play: {
      action: function (name, capital, chain) { return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds once in its app (a deposit or a swap) so the wallet is recorded as a bridge user, not only a passer-through.'; },
      weekly: "Make one small bridge transfer each week, alternating direction when the bridge supports it, and keep each transfer's receipt in the log.",
      risk: 'Never bridge more than the farming capital in one transfer; stop if the bridge pauses withdrawals or its attestation set changes without an official announcement.' } },
    { match: ['stable'], play: {
      action: function (name, capital, chain) { return 'Mint or deposit $' + capital + ' of ' + name + "'s stable asset on " + chain + ' through the official page and hold it, then use a small part in one partner pool the protocol itself lists.'; },
      weekly: 'Hold the stable balance across weekly snapshots and make one small transfer or pool deposit each week so the wallet stays visibly active.',
      risk: "Exit immediately if the stable asset trades below $0.98 for more than a day or the issuer's reserve attestation is delayed; redeem through the official page only." } },
    { match: ['perpetual', 'derivative', 'options'], play: {
      action: function (name, capital, chain) { return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' (' + chain + ') and open one small delta-neutral hedge, then close it. The goal is a recorded trading history, not directional profit.'; },
      weekly: 'Repeat one small open-and-close trade each week and keep total fees under $5 a week; never increase size to chase volume tiers.',
      risk: 'Keep margin usage under 20% so a volatile week cannot liquidate the account; withdraw if the venue pauses withdrawals or its insurance fund is drawn down.' } },
    { match: ['prediction'], play: {
      action: function (name, capital) { return 'Fund $' + capital + ' and place one small position in a liquid market on ' + name + ', choosing a market that resolves within the farming window so the wallet also records a settlement.'; },
      weekly: 'Place one small position a week in a different liquid market and claim settlements promptly; keep each position under $20.',
      risk: 'Treat every position as spent capital: never add funds to recover a losing market, and stop if the venue changes its resolution rules mid-market.' } },
    { match: ['insurance'], play: {
      action: function (name, capital, chain) { return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' for a protocol you already use, and keep the policy active for its full term.'; },
      weekly: "Check the policy's coverage status weekly; renew once if the first term expires inside the farming window.",
      risk: "Do not buy cover on a protocol you do not use just to farm; exit at term end if the underwriter pool's capital ratio falls below its stated minimum." } }
  ];
  var GENERIC_PLAYBOOK = {
    action: function (name, capital, chain) { return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + " through its official app and keep the position open. Use the product's main action once after depositing so the wallet records real use."; },
    weekly: 'Make one qualifying action each week, such as a deposit, a swap, a vote or a claim, through the official app.',
    risk: 'Exit if the protocol pauses withdrawals, its TVL drops more than 40% in a week, or its official channels announce an exploit; withdraw through the official app only.'
  };
  function playbookFor(p) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < PLAYBOOKS.length; i++) {
      var m = PLAYBOOKS[i].match;
      for (var j = 0; j < m.length; j++) if (c.indexOf(m[j]) >= 0) return PLAYBOOKS[i].play;
    }
    return GENERIC_PLAYBOOK;
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmStepsFor(row) {
    var chain = chainOf(row);
    var capital = capitalFor(row);
    var hold = holdDaysFor(row.age_days);
    var play = playbookFor(row);
    var secondChain = row.chains && row.chains.length > 1 ? row.chains[1] : null;
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Fund it from an exchange withdrawal or a bridge you already trust, and bookmark ' + row.name + "'s official app from its own site, never from a search ad.", cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: play.action(row.name, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' }
    ];
    if (secondChain !== null) {
      steps.push({ text: 'Repeat a smaller version of the position on ' + secondChain + ' (about a third of the capital) so the wallet is active on more than one of ' + row.name + "'s chains; multi-chain activity is harder to dismiss as a single snapshot.", cost: 'about $3 of gas', time: '10 minutes' });
    }
    steps.push(
      { text: play.weekly, cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot. If ' + row.name + ' publishes a points or rewards page, check it only through the official app and record what it shows; a real claim never asks you to pay a fee or share a seed phrase.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: play.risk, cost: 'about $3 of gas to exit', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position, prove the activity, or unwind it in the right order.', cost: 'nothing but the log', time: '5 minutes' }
    );
    return steps.map(stepText);
  }

  // ---------- sandbox: invert the published shrinkage, re-apply with new prior / K ----------
  function unshrink(published, n, anchor, K) {
    return Math.exp(((n + K) * Math.log(published) - K * Math.log(anchor)) / n);
  }
  function sandboxRecompute(prior, K) {
    var K0 = CAL.shrink_k, P0 = CAL.prior;
    var cats = {};
    Object.keys(CAL.categories).forEach(function (name) {
      var c = CAL.categories[name];
      var geo = unshrink(c.multiple, c.n, P0, K0);
      var raw25 = unshrink(c.p25, c.n, CAL.overall_p25, K0);
      var raw75 = unshrink(c.p75, c.n, CAL.overall_p75, K0);
      cats[name] = {
        n: c.n,
        multiple: Math.exp((c.n * Math.log(geo) + K * Math.log(prior)) / (c.n + K)),
        p25: Math.exp((c.n * Math.log(raw25) + K * Math.log(CAL.overall_p25)) / (c.n + K)),
        p75: Math.exp((c.n * Math.log(raw75) + K * Math.log(CAL.overall_p75)) / (c.n + K))
      };
    });
    var scored = ROWS.map(function (row) {
      var c = row.category && cats[row.category] ? cats[row.category]
        : { n: 0, multiple: prior, p25: CAL.overall_p25, p75: CAL.overall_p75 };
      var g = growthMultOf(row.change_7d).mult;
      var implied = Math.max(1, Math.round(row.tvl_usd * c.multiple * g));
      return { slug: row.slug, name: row.name, category: row.category, oldRank: row.rank, implied: implied, multiple: c.multiple };
    });
    scored.sort(function (a, b) { return b.implied - a.implied || (a.slug < b.slug ? -1 : 1); });
    scored.forEach(function (s, i) { s.newRank = i + 1; });
    return scored;
  }

  // ---------- state + hash ----------
  var state = { view: 'board', q: '', category: 'all', tier: 'all', src: 'all', sort: 'rank', dir: 1, selected: null, liveSort: 'mcap_usd', liveDir: -1, prior: CAL.prior, K: CAL.shrink_k };
  function readHash() {
    if (typeof window === 'undefined' || !window.location) return;
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = decodeURIComponent(kv[0] || ''), v = decodeURIComponent(kv.slice(1).join('=') || '');
      if (k === 'q') state.q = v;
      else if (k === 'cat') state.category = v;
      else if (k === 'tier') state.tier = v;
      else if (k === 'src') state.src = v;
      else if (k === 'sort') state.sort = v;
      else if (k === 'dir') state.dir = v === '-1' ? -1 : 1;
      else if (k === 'sel') state.selected = v || null;
      else if (k === 'view' && (v === 'board' || v === 'live' || v === 'methodology')) state.view = v;
    });
  }
  function writeHash() {
    if (typeof window === 'undefined' || !window.location || !window.history) return;
    var parts = [];
    if (state.view !== 'board') parts.push('view=' + state.view);
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') parts.push('cat=' + encodeURIComponent(state.category));
    if (state.tier !== 'all') parts.push('tier=' + state.tier);
    if (state.src !== 'all') parts.push('src=' + state.src);
    if (state.sort !== 'rank') parts.push('sort=' + state.sort);
    if (state.dir !== 1) parts.push('dir=' + state.dir);
    if (state.selected) parts.push('sel=' + encodeURIComponent(state.selected));
    var h = parts.length ? '#' + parts.join('&') : '#';
    if (window.location.hash !== h) window.history.replaceState(null, '', h);
  }

  // ---------- derived helpers ----------
  function priorRowCount() { return ROWS.filter(function (r) { return r.multiple_source === 'prior'; }).length; }
  function watchlistCovered() { return ROWS.filter(function (r) { return r.tier === 'watchlist'; }).length; }
  function bandWidth(row) { return row.implied_low_usd > 0 ? row.implied_high_usd / row.implied_low_usd : 0; }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return ROWS.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.src !== 'all' && r.multiple_source !== state.src) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  var SORT_KEYS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl_usd: function (r) { return r.tvl_usd; },
    change_7d: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    age_days: function (r) { return r.age_days === null ? -Infinity : r.age_days; },
    category_multiple: function (r) { return r.category_multiple; },
    multiple_n: function (r) { return r.multiple_n; },
    implied_value_usd: function (r) { return r.implied_value_usd; },
    band: function (r) { return bandWidth(r); }
  };
  function sortedRows(list) {
    var key = SORT_KEYS[state.sort] || SORT_KEYS.rank;
    return list.slice().sort(function (a, b) {
      var va = key(a), vb = key(b);
      if (va < vb) return -state.dir;
      if (va > vb) return state.dir;
      return a.rank - b.rank;
    });
  }
  // Log scale for the band bars: one shared domain so bars are comparable across rows.
  var LOG_MIN = Math.log10(Math.min.apply(null, ROWS.map(function (r) { return Math.max(1, r.implied_low_usd); })));
  var LOG_MAX = Math.log10(Math.max.apply(null, ROWS.map(function (r) { return r.implied_high_usd; })));
  function logPct(v) {
    var p = (Math.log10(Math.max(1, v)) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 100;
    return Math.max(0, Math.min(100, p));
  }
  function bandBar(row) {
    var l = logPct(row.implied_low_usd), h = logPct(row.implied_high_usd), m = logPct(row.implied_value_usd);
    return '<span class="bandbar" role="img" aria-label="implied ' + esc(fmtUsd(row.implied_value_usd)) +
      ', p25 to p75 band ' + esc(fmtUsd(row.implied_low_usd)) + ' to ' + esc(fmtUsd(row.implied_high_usd)) + '">' +
      '<span class="bandbar-track"></span>' +
      '<span class="bandbar-range" style="left:' + l.toFixed(1) + '%;width:' + Math.max(1.5, h - l).toFixed(1) + '%"></span>' +
      '<span class="bandbar-dot" style="left:' + m.toFixed(1) + '%"></span></span>';
  }
  function badge(text, cls) { return '<span class="badge ' + cls + '">' + esc(text) + '</span>'; }

  // ---------- header + overview ----------
  function headerHtml() {
    return '<header class="top">' +
      '<div class="brand"><span class="mark" aria-hidden="true"></span>' +
      '<div><p class="brand-name">TOKEN RADAR</p><h1>Pre-token protocols, ranked by implied value</h1></div></div>' +
      '<div class="top-meta"><span>Snapshot ' + esc(DATA.as_of) + '</span><span>Model ' + esc(DATA.model_version) + '</span><span>Source: ' + esc(DATA.source) + '</span></div>' +
      '</header>' +
      '<nav class="views" aria-label="Views">' +
      ['board', 'live', 'methodology'].map(function (v) {
        var label = v === 'board' ? 'Board' : v === 'live' ? 'Live token' : 'Methodology';
        return '<button type="button" class="view-btn" data-action="view" data-view="' + v + '" aria-pressed="' + (state.view === v) + '">' + label + '</button>';
      }).join('') +
      '</nav>';
  }
  function overviewHtml() {
    var cells = [
      ['Watchlist covered', watchlistCovered() + ' / ' + DATA.watchlist_size],
      ['Board rows', String(DATA.board_size)],
      ['Early radar rows', String(DATA.early_size)],
      ['Prior-source rows', String(priorRowCount())],
      ['Calibration sample', 'n = ' + CAL.sample_n],
      ['Prior (mcap/TVL)', String(CAL.prior)],
      ['Model', DATA.model_version],
      ['Data as of', DATA.as_of]
    ];
    return '<section class="overview" aria-label="Board overview">' + cells.map(function (c) {
      return '<div class="ov-cell"><span class="ov-label">' + esc(c[0]) + '</span><span class="ov-value num">' + esc(c[1]) + '</span></div>';
    }).join('') + '</section>' +
    '<p class="lede-note">Implied value = TVL × category multiple × growth adjustment. The multiple is calibrated on the snapshot\'s own launched protocols (mcap/TVL, n = ' + CAL.sample_n + '), shrunk toward the market prior; every row carries its p25–p75 band and sample size. mcap/TVL is not a token-price forecast. <button type="button" class="linklike" data-action="goto-method" data-anchor="m-overview">How to read this board</button></p>';
  }

  // ---------- board ----------
  function controlsHtml() {
    var cats = Array.from(new Set(ROWS.map(function (r) { return r.category || 'Other'; }))).sort();
    function sel(id, label, value, options) {
      return '<label class="ctl"><span>' + label + '</span><select id="' + id + '" data-filter="' + id + '">' +
        options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
        '</select></label>';
    }
    return '<div class="controls" role="search">' +
      '<label class="ctl grow"><span>Search</span><input id="q" type="search" value="' + esc(state.q) + '" placeholder="Name, category, chain…" autocomplete="off"></label>' +
      sel('category', 'Category', state.category, [['all', 'All categories']].concat(cats.map(function (c) { return [c, c]; }))) +
      sel('tier', 'Tier', state.tier, [['all', 'All tiers'], ['watchlist', 'Watchlist'], ['early', 'Early']]) +
      sel('src', 'Multiple source', state.src, [['all', 'Any source'], ['category', 'Category sample'], ['prior', 'Prior (n = 0)']]) +
      '</div>';
  }
  function sortBtn(key, label, anchor) {
    var active = state.sort === key;
    var arrow = active ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
    var link = anchor ? ' <button type="button" class="th-link" data-action="goto-method" data-anchor="' + anchor + '" aria-label="What ' + esc(label) + ' means">?</button>' : '';
    return '<button type="button" class="th-sort" data-action="sort" data-key="' + key + '" aria-label="Sort by ' + esc(label) + '">' + esc(label) + arrow + '</button>' + link;
  }
  function boardTableHtml() {
    var list = sortedRows(filteredRows());
    var head = '<thead><tr>' +
      '<th scope="col">' + sortBtn('rank', '#') + '</th>' +
      '<th scope="col">' + sortBtn('name', 'Protocol') + '</th>' +
      '<th scope="col">Tier</th>' +
      '<th scope="col" class="r">' + sortBtn('tvl_usd', 'TVL') + '</th>' +
      '<th scope="col" class="r">' + sortBtn('change_7d', '7d', 'm-growth') + '</th>' +
      '<th scope="col" class="r">' + sortBtn('age_days', 'Age') + '</th>' +
      '<th scope="col" class="r">' + sortBtn('category_multiple', 'Multiple', 'm-multiple') + '</th>' +
      '<th scope="col" class="r">' + sortBtn('multiple_n', 'n', 'm-multiple') + '</th>' +
      '<th scope="col">Source</th>' +
      '<th scope="col" class="r">' + sortBtn('implied_value_usd', 'Implied', 'm-overview') + '</th>' +
      '<th scope="col">' + sortBtn('band', 'p25–p75 band', 'm-band') + '</th>' +
      '</tr></thead>';
    if (list.length === 0) {
      return '<div class="empty"><p>No protocols match these filters.</p><button type="button" class="button" data-action="clear">Clear filters</button></div>';
    }
    var body = list.map(function (r) {
      var neg = r.change_7d !== null && r.change_7d < 0;
      return '<tr tabindex="0" data-action="open" data-slug="' + esc(r.slug) + '" aria-label="Details for ' + esc(r.name) + '">' +
        '<td class="num dim">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span><span class="psub">' + esc(r.category || 'Other') + (r.chains && r.chains.length ? ' · ' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') : '') + '</span></td>' +
        '<td>' + badge(r.tier, r.tier === 'watchlist' ? 'b-watch' : 'b-early') + '</td>' +
        '<td class="num r">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num r ' + (neg ? 'neg' : 'pos') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num r dim">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num r">' + fmtMult(r.category_multiple) + '</td>' +
        '<td class="num r dim">' + r.multiple_n + '</td>' +
        '<td>' + badge(r.multiple_source === 'prior' ? 'prior' : 'category', r.multiple_source === 'prior' ? 'b-prior' : 'b-cat') + '</td>' +
        '<td class="num r strong">' + fmtUsd(r.implied_value_usd) + '</td>' +
        '<td class="bandcell">' + bandBar(r) + '<span class="bandtxt num">' + fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) + ' <span class="dim">(×' + trim(bandWidth(r)) + ')</span></span></td>' +
        '</tr>';
    }).join('');
    return '<p class="count" aria-live="polite">' + list.length + ' of ' + ROWS.length + ' protocols · click a row for the full derivation</p>' +
      '<div class="tablewrap"><table class="board">' + head + '<tbody>' + body + '</tbody></table></div>';
  }

  // ---------- scatter ----------
  function scatterHtml() {
    var W = 760, H = 430, L = 64, R = 16, T = 14, B = 44;
    var xs = ROWS.map(function (r) { return Math.log10(Math.max(1, r.tvl_usd)); });
    var ys = ROWS.map(function (r) { return Math.log10(Math.max(1, r.implied_high_usd)); });
    var yl = ROWS.map(function (r) { return Math.log10(Math.max(1, r.implied_low_usd)); });
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, yl)), y1 = Math.ceil(Math.max.apply(null, ys));
    function X(v) { return L + (Math.log10(Math.max(1, v)) - x0) / (x1 - x0) * (W - L - R); }
    function Y(v) { return H - B - (Math.log10(Math.max(1, v)) - y0) / (y1 - y0) * (H - T - B); }
    function tickLabel(p) { return p >= 9 ? '$' + Math.pow(10, p - 9) + 'B' : p >= 6 ? '$' + Math.pow(10, p - 6) + 'M' : '$' + Math.pow(10, p - 3) + 'k'; }
    var grid = '';
    for (var gx = x0; gx <= x1; gx++) {
      var px = X(Math.pow(10, gx));
      grid += '<line x1="' + px.toFixed(1) + '" y1="' + T + '" x2="' + px.toFixed(1) + '" y2="' + (H - B) + '" class="grid"/><text x="' + px.toFixed(1) + '" y="' + (H - B + 16) + '" class="tick" text-anchor="middle">' + tickLabel(gx) + '</text>';
    }
    for (var gy = y0; gy <= y1; gy++) {
      var py = Y(Math.pow(10, gy));
      grid += '<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (W - R) + '" y2="' + py.toFixed(1) + '" class="grid"/><text x="' + (L - 6) + '" y="' + (py + 3).toFixed(1) + '" class="tick" text-anchor="end">' + tickLabel(gy) + '</text>';
    }
    var pts = ROWS.map(function (r) {
      var cx = X(r.tvl_usd), cy = Y(r.implied_value_usd), yt = Y(r.implied_high_usd), yb = Y(r.implied_low_usd);
      var prior = r.multiple_source === 'prior';
      var shape = prior
        ? '<rect x="' + (cx - 3.4).toFixed(1) + '" y="' + (cy - 3.4).toFixed(1) + '" width="6.8" height="6.8" transform="rotate(45 ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ')" class="pt prior"/>'
        : '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.2" class="pt ' + r.tier + '"/>';
      return '<g class="ptg" data-action="open" data-slug="' + esc(r.slug) + '" tabindex="0" role="button" aria-label="' + esc(r.name) + ', implied ' + esc(fmtUsd(r.implied_value_usd)) + '">' +
        '<line x1="' + cx.toFixed(1) + '" y1="' + yt.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y2="' + yb.toFixed(1) + '" class="err"/>' + shape +
        '<title>' + esc(r.name) + ' · TVL ' + esc(fmtUsd(r.tvl_usd)) + ' · implied ' + esc(fmtUsd(r.implied_value_usd)) + ' (' + esc(fmtUsd(r.implied_low_usd)) + '–' + esc(fmtUsd(r.implied_high_usd)) + ')</title></g>';
    }).join('');
    return '<section class="panel" aria-labelledby="scatter-h"><h2 id="scatter-h">TVL × implied value</h2>' +
      '<p class="sub">Both axes log scale. Each point is one protocol; the vertical line is its p25–p75 band. Wide bands are a sample fact, not a rendering choice — most categories rest on few launched peers. Filled dots: watchlist; hollow: early radar; diamonds: prior-source rows (no launched peers in category). Click a point for its derivation.</p>' +
      '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter plot of TVL against implied value with p25 to p75 bands">' + grid +
      '<text x="' + (W / 2) + '" y="' + (H - 6) + '" class="axis" text-anchor="middle">TVL (log)</text>' +
      '<text x="14" y="' + (H / 2) + '" class="axis" text-anchor="middle" transform="rotate(-90 14 ' + (H / 2) + ')">Implied value (log)</text>' +
      pts + '</svg></section>';
  }

  // ---------- category heatmap ----------
  function heatColor(v, min, max, hue) {
    var t = max > min ? (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min)) : 0.5;
    t = Math.max(0, Math.min(1, t));
    return 'background:hsla(' + hue + ',65%,' + (16 + t * 30).toFixed(0) + '%,' + (0.25 + t * 0.65).toFixed(2) + ')';
  }
  function heatmapHtml() {
    var counts = {};
    ROWS.forEach(function (r) { var c = r.category || 'Other'; counts[c] = (counts[c] || 0) + 1; });
    var names = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); });
    var mults = names.map(function (n) { return (CAL.categories[n] || { multiple: CAL.prior }).multiple; });
    var widths = names.map(function (n) { var c = CAL.categories[n]; return c ? c.p75 / c.p25 : CAL.overall_p75 / CAL.overall_p25; });
    var mMin = Math.min.apply(null, mults), mMax = Math.max.apply(null, mults);
    var wMin = Math.min.apply(null, widths), wMax = Math.max.apply(null, widths);
    var rows = names.map(function (n) {
      var c = CAL.categories[n];
      var mult = c ? c.multiple : CAL.prior;
      var nn = c ? c.n : 0;
      var width = c ? c.p75 / c.p25 : CAL.overall_p75 / CAL.overall_p25;
      return '<tr tabindex="0" data-action="heat-cat" data-cat="' + esc(n) + '" aria-label="Filter board to ' + esc(n) + '">' +
        '<td>' + esc(n) + (c ? '' : ' ' + badge('prior', 'b-prior')) + '</td>' +
        '<td class="num r heat" style="' + heatColor(mult, mMin, mMax, 150) + '">' + fmtMult(mult) + '</td>' +
        '<td class="num r">' + nn + '</td>' +
        '<td class="num r heat" style="' + heatColor(width, wMin, wMax, 42) + '">×' + trim(width) + '</td>' +
        '<td class="num r">' + counts[n] + '</td></tr>';
    }).join('');
    return '<section class="panel" aria-labelledby="heat-h"><h2 id="heat-h">Category calibration</h2>' +
      '<p class="sub">One row per board category. Multiple is the shrunk mcap/TVL the board scores with; width is p75/p25 of the category\'s launched peers. Categories with n = 0 fall back to the market prior. Click a row to filter the board.</p>' +
      '<div class="tablewrap"><table class="heat-table"><thead><tr><th scope="col">Category</th><th scope="col" class="r">Multiple</th><th scope="col" class="r">n</th><th scope="col" class="r">Band width</th><th scope="col" class="r">Board rows</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
  }

  // ---------- sandbox ----------
  function sandboxResultsHtml() {
    var scored = sandboxRecompute(state.prior, state.K);
    var top = scored.slice(0, 20);
    var rows = top.map(function (s) {
      var delta = s.oldRank - s.newRank;
      var d = delta > 0 ? '<span class="pos">▲' + delta + '</span>' : delta < 0 ? '<span class="neg">▼' + (-delta) + '</span>' : '<span class="dim">—</span>';
      return '<tr><td class="num dim">' + s.newRank + '</td><td>' + esc(s.name) + '</td><td class="dim">' + esc(s.category || 'Other') + '</td><td class="num r">' + fmtMult(s.multiple) + '</td><td class="num r strong">' + fmtUsd(s.implied) + '</td><td class="num r dim">#' + s.oldRank + '</td><td class="num r">' + d + '</td></tr>';
    }).join('');
    return '<div class="tablewrap"><table class="sandbox-table"><thead><tr><th scope="col">#</th><th scope="col">Protocol</th><th scope="col">Category</th><th scope="col" class="r">Multiple</th><th scope="col" class="r">Implied</th><th scope="col" class="r">Board rank</th><th scope="col" class="r">Move</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function sandboxHtml() {
    return '<section class="panel" aria-labelledby="sandbox-h"><h2 id="sandbox-h">Model sandbox</h2>' +
      '<p class="sub"><strong>Exploration tool — it does not change the submitted board.</strong> The sliders re-derive every category multiple from the published calibration: each category\'s geometric mean and raw quantiles are recovered by inverting the log-space shrinkage, then re-shrunk with your prior and K. Growth adjustments stay as submitted.</p>' +
      '<div class="sliders">' +
      '<label class="slider"><span>Prior <span class="dim">(market anchor multiple; submitted: ' + CAL.prior + ')</span></span>' +
      '<input type="range" id="sb-prior" min="0.02" max="0.6" step="0.001" value="' + state.prior + '" aria-label="Prior multiple">' +
      '<span class="num sb-val" id="sb-prior-val">' + state.prior.toFixed(3) + '</span></label>' +
      '<label class="slider"><span>Shrinkage K <span class="dim">(prior observations each category counts against; submitted: ' + CAL.shrink_k + ')</span></span>' +
      '<input type="range" id="sb-k" min="0" max="20" step="0.5" value="' + state.K + '" aria-label="Shrinkage K">' +
      '<span class="num sb-val" id="sb-k-val">' + state.K + '</span></label>' +
      '<button type="button" class="button" data-action="sb-reset">Reset to submitted values</button>' +
      '</div>' +
      '<div id="sb-results">' + sandboxResultsHtml() + '</div></section>';
  }

  // ---------- methodology ----------
  function methodologyHtml() {
    var v = CAL.validation;
    var catNames = Object.keys(CAL.categories).sort(function (a, b) { return CAL.categories[b].n - CAL.categories[a].n || (a < b ? -1 : 1); });
    var distRows = catNames.map(function (n) {
      var c = CAL.categories[n];
      return '<tr><td>' + esc(n) + '</td><td class="num r">' + c.n + '</td><td class="num r">' + fmtMult(c.multiple) + '</td><td class="num r">' + fmtMult(c.p25) + '</td><td class="num r">' + fmtMult(c.p75) + '</td><td class="num r">×' + trim(c.p75 / c.p25) + '</td></tr>';
    }).join('');
    function pct(x) { return (x * 100).toFixed(1) + '%'; }
    return '<section class="panel method" aria-labelledby="method-h"><h2 id="method-h">Methodology</h2>' +
      '<p class="sub">Data as of <strong>' + esc(DATA.as_of) + '</strong> (snapshot source: ' + esc(DATA.source) + '). Model <strong>' + esc(DATA.model_version) + '</strong>. mcap/TVL is a valuation ratio observed on already-launched protocols — it is <strong>not a token-price forecast</strong>, and nothing on this page estimates a launch probability: the snapshot carries no launch-outcome labels to fit one from.</p>' +

      '<h3 id="m-overview">The formula</h3>' +
      '<p class="formula num">implied = TVL × category multiple × growth adjustment</p>' +
      '<p>Every board row is scored by this one function of the snapshot figures. No protocol name is special-cased and no row is hand-picked. The board covers all ' + DATA.watchlist_size + ' watchlist protocols plus ' + DATA.early_size + ' early-radar rows (pre-token protocols below the watchlist TVL floor, by TVL).</p>' +

      '<h3 id="m-multiple">Category multiples and the prior</h3>' +
      '<p>The calibration sample is the snapshot\'s own launched protocols: those with a market cap, deduplicated by CoinGecko id (largest-TVL entry kept, so versioned pools of one token count once), <strong>n = ' + CAL.sample_n + '</strong>. Each ratio r = mcap/TVL is winsorized to [' + CAL.ratio_floor + ', ' + CAL.ratio_cap + ']. The <strong>prior</strong> is the sample\'s geometric mean, <strong>' + CAL.prior + '</strong>. A category\'s multiple is its own geometric mean shrunk toward the prior in log space with strength <strong>K = ' + CAL.shrink_k + '</strong>: a category with few launched peers mostly inherits the prior, and the shrinkage weight is n/(n+K). A category with no launched peers uses the prior outright and is labelled <em>prior</em> (n = 0) — ' + priorRowCount() + ' board rows carry that label. The <strong>n</strong> column is the category\'s sample size: read a multiple with n = 1 as one observation wearing a prior\'s clothes.</p>' +

      '<h3 id="m-band">The p25–p75 band</h3>' +
      '<p>Each row\'s band runs from TVL × p25 × growth to TVL × p75 × growth, where p25/p75 are the category\'s ratio quartiles shrunk toward the whole sample\'s quartiles (' + fmtMult(CAL.overall_p25) + ' / ' + fmtMult(CAL.overall_p75) + ') the same way. The band is wide because launched ratios are dispersed — that dispersion is the honest headline, and the board\'s log-scale bars keep it visible instead of letting a point estimate pretend to precision.</p>' +

      '<h3 id="m-growth">Growth adjustment</h3>' +
      '<p>The 7-day TVL change is clamped to ±20% and halved, so the adjustment ranges over ±10%: growth multiplier = 1 + clamp(change_7d, −20, 20) / 200. It nudges ranking toward protocols currently gathering TVL; it cannot rescue a weak multiple.</p>' +

      '<h3 id="m-distribution">Calibration distribution</h3>' +
      '<div class="tablewrap"><table class="method-table"><thead><tr><th scope="col">Category</th><th scope="col" class="r">n</th><th scope="col" class="r">Multiple</th><th scope="col" class="r">p25</th><th scope="col" class="r">p75</th><th scope="col" class="r">Width</th></tr></thead><tbody>' +
      '<tr class="prior-row"><td>Whole sample (prior)</td><td class="num r">' + CAL.sample_n + '</td><td class="num r">' + fmtMult(CAL.prior) + '</td><td class="num r">' + fmtMult(CAL.overall_p25) + '</td><td class="num r">' + fmtMult(CAL.overall_p75) + '</td><td class="num r">×' + trim(CAL.overall_p75 / CAL.overall_p25) + '</td></tr>' +
      distRows + '</tbody></table></div>' +

      '<h3 id="m-validation">Leave-one-out validation, stated plainly</h3>' +
      '<p>Each launched protocol\'s ratio was predicted from a calibration refit without it (prior and category both refit), and scored against its raw ratio. The house baseline — one 0.25 multiple for every category — was scored on the same protocols.</p>' +
      '<div class="tablewrap"><table class="method-table"><thead><tr><th scope="col">Model</th><th scope="col" class="r">Median |log error|</th><th scope="col" class="r">Within 2×</th><th scope="col" class="r">n</th></tr></thead><tbody>' +
      '<tr><td>Category multiples (this board)</td><td class="num r">' + v.loo_median_abs_log_error.toFixed(3) + '</td><td class="num r">' + pct(v.loo_within_2x_share) + '</td><td class="num r">' + v.n + '</td></tr>' +
      '<tr><td>House single multiple (0.25)</td><td class="num r">' + v.house_median_abs_log_error.toFixed(3) + '</td><td class="num r">' + pct(v.house_within_2x_share) + '</td><td class="num r">' + v.n + '</td></tr>' +
      '</tbody></table></div>' +
      '<p><strong>Category multiples correct systematic category bias and ranking; they are not single-point precision.</strong> The typical error is about ×' + Math.exp(v.loo_median_abs_log_error).toFixed(1) + ' either way, and the calibrated model lands within 2× slightly <em>less</em> often than the house multiple. What the multiples buy is direction: a category whose launched peers trade at 0.07× TVL no longer gets scored at 0.25×. Treat every implied value as the middle of its band, and the band as the message.</p>' +

      '<h3 id="m-limits">Limits</h3>' +
      '<ul class="limits">' +
      '<li>One snapshot (' + esc(DATA.as_of) + '): TVL, growth and ratios move; the board does not.</li>' +
      '<li>Survivorship: the calibration sample only contains protocols that already launched and kept a market cap.</li>' +
      '<li>Small categories: shrinkage limits the damage, but n = 1 multiples are mostly prior.</li>' +
      '<li>Farm plans are positioning playbooks derived from each protocol\'s own record (category, chains, TVL, age). They never claim a points program exists; every claim routes through the protocol\'s official page.</li>' +
      '</ul></section>';
  }

  // ---------- live token view ----------
  function liveRatio(r) { return r.tvl_usd > 0 && r.mcap_usd ? r.mcap_usd / r.tvl_usd : null; }
  function liveHtml() {
    var rows = LIVE.slice();
    var key = state.liveSort;
    rows.sort(function (a, b) {
      var va = key === 'r' ? (liveRatio(a) || 0) : key === 'name' ? a.name.toLowerCase() : a[key];
      var vb = key === 'r' ? (liveRatio(b) || 0) : key === 'name' ? b.name.toLowerCase() : b[key];
      if (va < vb) return -state.liveDir;
      if (va > vb) return state.liveDir;
      return 0;
    });
    function lbtn(k, label) {
      var arrow = state.liveSort === k ? (state.liveDir === 1 ? ' ↑' : ' ↓') : '';
      return '<button type="button" class="th-sort" data-action="live-sort" data-key="' + k + '" aria-label="Sort by ' + esc(label) + '">' + esc(label) + arrow + '</button>';
    }
    var body = rows.map(function (r) {
      var ratio = liveRatio(r);
      var neg = r.change_7d !== null && r.change_7d < 0;
      return '<tr><td><span class="pname">' + esc(r.name) + '</span><span class="psub">' + esc(r.category || 'Other') + (r.chains && r.chains.length ? ' · ' + esc(r.chains.slice(0, 3).join(', ')) : '') + '</span></td>' +
        '<td class="num r">' + fmtUsd(r.tvl_usd) + '</td><td class="num r">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td class="num r strong">' + (ratio === null ? '—' : fmtMult(ratio)) + '</td>' +
        '<td class="num r ' + (neg ? 'neg' : 'pos') + '">' + fmtPct(r.change_7d) + '</td></tr>';
    }).join('');
    // Histogram of r over the 24 shown, log bins.
    var edges = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100, 300, 1000];
    var counts = edges.map(function () { return 0; });
    var under = 0, over = 0;
    LIVE.forEach(function (r) {
      var ratio = liveRatio(r);
      if (ratio === null) return;
      if (ratio < edges[0]) { under++; return; }
      if (ratio >= edges[edges.length - 1]) { over++; return; }
      for (var i = 0; i < edges.length - 1; i++) if (ratio >= edges[i] && ratio < edges[i + 1]) { counts[i]++; break; }
    });
    var maxC = Math.max(1, Math.max.apply(null, counts.concat([under, over])));
    function bar(label, c) {
      return '<div class="hist-row"><span class="hist-label num">' + label + '</span><span class="hist-track"><span class="hist-fill" style="width:' + (c / maxC * 100).toFixed(1) + '%"></span></span><span class="hist-count num">' + c + '</span></div>';
    }
    var hist = bar('&lt;0.01', under) + edges.slice(0, -1).map(function (e, i) { return bar(e + '–' + edges[i + 1], counts[i]); }).join('') + bar('≥1000', over);
    var topCats = Object.keys(CAL.categories).sort(function (a, b) { return CAL.categories[b].n - CAL.categories[a].n; }).slice(0, 10);
    var catRows = topCats.map(function (n) {
      var c = CAL.categories[n];
      return '<tr><td>' + esc(n) + '</td><td class="num r">' + c.n + '</td><td class="num r">' + fmtMult(c.multiple) + '</td><td class="num r">' + fmtMult(c.p25) + ' – ' + fmtMult(c.p75) + '</td></tr>';
    }).join('');
    return '<section class="panel" aria-labelledby="live-h"><h2 id="live-h">Live token</h2>' +
      '<p class="sub">The market\'s own values for launched protocols — shown apart from the ranked board, never mixed into it. This view shows the top ' + LIVE.length + ' by market cap; the calibration sample behind the board is n = ' + CAL.sample_n + ' (deduplicated by token). The full calibration summary is in <button type="button" class="linklike" data-action="goto-method" data-anchor="m-distribution">Methodology</button>; the 128 sample rows themselves are not reproduced here.</p>' +
      '<div class="live-grid"><div class="tablewrap"><table class="live-table"><thead><tr><th scope="col">' + lbtn('name', 'Protocol') + '</th><th scope="col" class="r">' + lbtn('tvl_usd', 'TVL') + '</th><th scope="col" class="r">' + lbtn('mcap_usd', 'Mcap') + '</th><th scope="col" class="r">' + lbtn('r', 'r = mcap/TVL') + '</th><th scope="col" class="r">' + lbtn('change_7d', '7d') + '</th></tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div><h3>r distribution (the ' + LIVE.length + ' shown)</h3><div class="hist" role="img" aria-label="Histogram of mcap to TVL ratios for the ' + LIVE.length + ' live protocols shown">' + hist + '</div>' +
      '<h3>Largest calibration categories</h3><div class="tablewrap"><table class="method-table"><thead><tr><th scope="col">Category</th><th scope="col" class="r">n</th><th scope="col" class="r">Multiple</th><th scope="col" class="r">p25 – p75</th></tr></thead><tbody>' + catRows + '</tbody></table></div></div></div></section>';
  }

  // ---------- detail drawer ----------
  function detailHtml(row) {
    var calc = impliedOf(row);
    var c = calc.cal, g = calc.growth;
    var match = calc.implied === row.implied_value_usd;
    var bandMatch = calc.low === row.implied_low_usd && calc.high === row.implied_high_usd;
    var steps = farmStepsFor(row);
    function stepRow(num, title, value, note) {
      return '<li class="dstep"><span class="dstep-n num">' + num + '</span><div><p class="dstep-t">' + title + ' <span class="num strong">' + value + '</span></p><p class="dstep-note">' + note + '</p></div></li>';
    }
    return '<div class="detail-head"><div><h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">#' + row.rank + ' · ' + esc(row.category || 'Other') + ' · ' + badge(row.tier, row.tier === 'watchlist' ? 'b-watch' : 'b-early') + ' ' + badge(row.multiple_source === 'prior' ? 'prior source' : 'category source', row.multiple_source === 'prior' ? 'b-prior' : 'b-cat') + '</p></div>' +
      '<button type="button" class="close" data-action="close" aria-label="Close details">Close</button></div>' +
      '<p class="dmeta num">TVL ' + fmtFull(row.tvl_usd) + ' · 7d ' + fmtPct(row.change_7d) + ' · listed ' + esc(row.listed_at || '—') + ' · age ' + fmtAge(row.age_days) + ' · chains: ' + esc((row.chains || []).join(', ') || '—') + '</p>' +
      '<section class="detail-section" aria-labelledby="deriv-h"><h3 id="deriv-h">Derivation</h3><ol class="dsteps">' +
      stepRow('1', 'TVL (snapshot ' + DATA.as_of + ')', fmtFull(row.tvl_usd), 'Source: snapshot protocol record.') +
      stepRow('2', '× Category multiple', fmtMult(c.multiple), c.source === 'prior'
        ? 'No launched peers in this category (n = 0): the market prior ' + CAL.prior + ' applies, with the whole sample\'s band ' + fmtMult(c.p25) + ' – ' + fmtMult(c.p75) + '.'
        : 'Category ' + esc(row.category || '') + ': n = ' + c.n + ' launched peers, shrunk toward the prior ' + CAL.prior + ' with K = ' + CAL.shrink_k + '. Category band ' + fmtMult(c.p25) + ' – ' + fmtMult(c.p75) + ' (p25–p75).') +
      stepRow('3', '× Growth adjustment', '×' + g.mult.toFixed(3), '7d change ' + fmtPct(g.raw) + (g.raw !== g.clamped ? ', clamped to ' + fmtPct(g.clamped) : '') + ', halved: 1 + ' + g.clamped.toFixed(1) + '/200.') +
      stepRow('4', '= Implied value', fmtFull(calc.implied), 'Band endpoints: TVL × p25 × growth = ' + fmtFull(calc.low) + '; TVL × p75 × growth = ' + fmtFull(calc.high) + ' (×' + trim(calc.high / calc.low) + ' wide).') +
      '</ol>' +
      '<p class="check ' + (match && bandMatch ? 'ok' : 'warn') + '">' + (match && bandMatch
        ? 'Page recomputation matches board.json exactly (' + fmtFull(row.implied_value_usd) + ', band ' + fmtFull(row.implied_low_usd) + ' – ' + fmtFull(row.implied_high_usd) + ').'
        : 'Page recomputation: ' + fmtFull(calc.implied) + ' (band ' + fmtFull(calc.low) + ' – ' + fmtFull(calc.high) + '); board.json carries ' + fmtFull(row.implied_value_usd) + ' (band ' + fmtFull(row.implied_low_usd) + ' – ' + fmtFull(row.implied_high_usd) + ').') +
      ' An estimate with a wide band, not a price.</p></section>' +
      '<section class="detail-section" aria-labelledby="farm-h"><h3 id="farm-h">Farm plan</h3>' +
      '<p class="sub">A positioning playbook from this protocol\'s own record (category, chains, TVL, age) — the same steps board.json carries. It never claims a points program exists; every claim routes through the official page.</p>' +
      '<ol class="steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></section>';
  }

  // ---------- render + events ----------
  var app = null, dialog = null;
  function viewHtml() {
    if (state.view === 'live') return liveHtml();
    if (state.view === 'methodology') return methodologyHtml();
    return overviewHtml() + controlsHtml() + boardTableHtml() + scatterHtml() + heatmapHtml() + sandboxHtml();
  }
  function render() {
    if (!app) return;
    app.innerHTML = '<div class="shell">' + headerHtml() + '<div id="view">' + viewHtml() + '</div>' +
      '<footer class="foot"><p>Token Radar · model ' + esc(DATA.model_version) + ' · snapshot ' + esc(DATA.as_of) + ' · implied values are estimates with bands, not prices. Every figure on this page recomputes from the snapshot in the open.</p></footer></div>';
    if (dialog && !dialog.isConnected) app.appendChild(dialog);
    app.setAttribute('aria-busy', 'false');
    writeHash();
  }
  function openDetail(slug) {
    var row = ROWS.filter(function (r) { return r.slug === slug; })[0];
    if (!row || !dialog) return;
    state.selected = slug;
    dialog.innerHTML = detailHtml(row);
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
    writeHash();
  }
  function gotoMethod(anchor) {
    state.view = 'methodology';
    render();
    var t = document.getElementById(anchor);
    if (t) t.scrollIntoView({ block: 'start' });
  }
  function init() {
    app = document.getElementById('board');
    if (!app) return;
    dialog = document.createElement('dialog');
    dialog.className = 'detail';
    dialog.id = 'detail';
    dialog.setAttribute('aria-labelledby', 'detail-title');
    dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
    readHash();
    render();
    if (state.selected) openDetail(state.selected);

    app.addEventListener('click', function (e) {
      var t = e.target.closest('[data-action]');
      if (!t) return;
      var action = t.getAttribute('data-action');
      if (action === 'view') { state.view = t.getAttribute('data-view'); render(); }
      else if (action === 'sort') {
        var k = t.getAttribute('data-key');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'rank' || k === 'name' ? 1 : -1; }
        render();
      } else if (action === 'live-sort') {
        var lk = t.getAttribute('data-key');
        if (state.liveSort === lk) state.liveDir = -state.liveDir; else { state.liveSort = lk; state.liveDir = lk === 'name' ? 1 : -1; }
        render();
      } else if (action === 'open') openDetail(t.getAttribute('data-slug'));
      else if (action === 'close') dialog.close();
      else if (action === 'clear') { state.q = ''; state.category = 'all'; state.tier = 'all'; state.src = 'all'; render(); }
      else if (action === 'heat-cat') {
        state.category = t.getAttribute('data-cat');
        render();
        var b = document.getElementById('board');
        if (b) b.scrollIntoView({ block: 'start' });
      } else if (action === 'goto-method') gotoMethod(t.getAttribute('data-anchor'));
      else if (action === 'sb-reset') { state.prior = CAL.prior; state.K = CAL.shrink_k; render(); }
    });
    app.addEventListener('keydown', function (e) {
      var t = e.target.closest ? e.target.closest('[data-action="open"], [data-action="heat-cat"]') : null;
      if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }
    });
    app.addEventListener('input', function (e) {
      if (e.target.id === 'q') { state.q = e.target.value; render(); restoreFocus('q'); }
      else if (e.target.id === 'sb-prior') { state.prior = parseFloat(e.target.value); renderSandboxOnly(); }
      else if (e.target.id === 'sb-k') { state.K = parseFloat(e.target.value); renderSandboxOnly(); }
    });
    app.addEventListener('change', function (e) {
      var f = e.target.getAttribute && e.target.getAttribute('data-filter');
      if (f === 'category') { state.category = e.target.value; render(); }
      else if (f === 'tier') { state.tier = e.target.value; render(); }
      else if (f === 'src') { state.src = e.target.value; render(); }
    });
    window.addEventListener('hashchange', function () { readHash(); render(); if (state.selected) openDetail(state.selected); });
  }
  function restoreFocus(id) {
    var elx = document.getElementById(id);
    if (elx) { elx.focus(); var v = elx.value; elx.setSelectionRange(v.length, v.length); }
  }
  function renderSandboxOnly() {
    // Update only the results block and value labels; replacing the slider mid-drag would break it.
    var res = document.getElementById('sb-results');
    if (!res) { render(); return; }
    res.innerHTML = sandboxResultsHtml();
    var pv = document.getElementById('sb-prior-val');
    if (pv) pv.textContent = state.prior.toFixed(3);
    var kv = document.getElementById('sb-k-val');
    if (kv) kv.textContent = state.K;
  }

  // Pure helpers exposed for verification harnesses; harmless in the page.
  if (typeof window !== 'undefined') {
    window.__radar = { impliedOf: impliedOf, farmStepsFor: farmStepsFor, sandboxRecompute: sandboxRecompute, calFor: calFor, growthMultOf: growthMultOf, bandWidth: bandWidth, viewHtml: viewHtml, detailHtml: detailHtml, state: state };
  }
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('board')) init();
})();
