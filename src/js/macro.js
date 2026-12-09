/* Metal Guardian Pro V5 — Macro drivers for gold/silver.
   US Dollar Index (DXY), US 10-year Treasury yield, COMEX gold & silver futures (Yahoo Finance chart data),
   and CFTC Commitments of Traders managed-money positioning (CFTC public reporting API).
   Dollar and yields up = headwind for metals; down = tailwind. */
(function (root) {
  'use strict';
  const PROXIES = [u => u, u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u), u => 'https://corsproxy.io/?url=' + encodeURIComponent(u), u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u)];
  const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x)), isNum = x => typeof x === 'number' && Number.isFinite(x);
  async function getJ(url, valid) {
    let err;
    for (const mk of PROXIES) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 14000);
      try { const r = await fetch(mk(url), { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = JSON.parse(await r.text()); if (!valid(j)) throw new Error('invalid response'); return j; }
      catch (e) { err = e; } finally { clearTimeout(tm); }
    }
    throw err || new Error('unreachable');
  }
  const SERIES = { dxy: { sym: 'DX-Y.NYB', name: 'US Dollar Index' }, tnx: { sym: '%5ETNX', name: 'US 10Y yield' }, gc: { sym: 'GC%3DF', name: 'COMEX gold futures' }, si: { sym: 'SI%3DF', name: 'COMEX silver futures' } };
  async function yahoo(key) {
    const j = await getJ(`https://query1.finance.yahoo.com/v8/finance/chart/${SERIES[key].sym}?interval=5m&range=5d&includePrePost=true`, j => j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].timestamp);
    const r = j.chart.result[0], q = r.indicators.quote[0], out = [];
    r.timestamp.forEach((t, i) => { const c = q.close[i]; if (isNum(c)) out.push({ t: t * 1000, c }); });
    if (out.length < 30) throw new Error('too few bars'); return out;
  }
  const COT_CODE = { XAU: '088691', XAG: '084691' };
  async function cot(sym) {
    const url = `https://publicreporting.cftc.gov/resource/72hh-3qpy.json?$where=cftc_contract_market_code='${COT_CODE[sym]}'&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=160`;
    const j = await getJ(url, j => Array.isArray(j) && j.length > 10 && 'm_money_positions_long_all' in j[0]);
    const rows = j.map(x => ({ date: x.report_date_as_yyyy_mm_dd.slice(0, 10), long: +x.m_money_positions_long_all, short: +x.m_money_positions_short_all, oi: +x.open_interest_all })).filter(x => x.oi > 0).reverse();
    const nets = rows.map(r => (r.long - r.short) / r.oi), last = rows[rows.length - 1], prev = rows[rows.length - 2], cur = nets[nets.length - 1];
    const pct = nets.filter(v => v <= cur).length / nets.length;
    return { date: last.date, net: last.long - last.short, netPct: cur * 100, change: (last.long - last.short) - (prev.long - prev.short), percentile: pct, weeks: rows.length };
  }

  /* Robot data: the GitHub data robot publishes data/market.json next to the site every ~10 min (same website → never blocked). */
  let robotCache = null;
  /* Robot file: macro needs fresh data (≤ 50 min); calendar/news may be older because GitHub often runs the robot only every 1–2 h. */
  async function robot(maxAge = 50 * 60e3) {
    let j = robotCache && Date.now() - robotCache.at < 60e3 ? robotCache.j : null;
    if (!j) { const r = await fetch('data/market.json?ts=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('robot data not found'); j = await r.json(); if (!j || !j.updated) throw new Error('robot data invalid'); robotCache = { at: Date.now(), j }; }
    if (Date.now() - j.updated > maxAge) throw new Error(`robot data too old (${Math.round((Date.now() - j.updated) / 60e3)} min)`);
    return j;
  }
  function cotFrom(rows) {
    const R = rows.slice().reverse().filter(x => x.oi > 0); if (R.length < 10) return null;
    const nets = R.map(r => (r.l - r.s) / r.oi), last = R[R.length - 1], prev = R[R.length - 2], cur = nets[nets.length - 1];
    return { date: last.d, net: last.l - last.s, netPct: cur * 100, change: (last.l - last.s) - (prev.l - prev.s), percentile: nets.filter(v => v <= cur).length / nets.length, weeks: R.length };
  }
  const state = { series: {}, cot: {}, errors: [], t: 0, source: null };
  async function refresh(sym) {
    state.errors = [];
    try {
      const j = await robot(4 * 3600e3); let n = 0; // V16: robot often runs only every 1–2 h — accept up to 4 h (age is shown)
      for (const k of ['dxy', 'tnx', 'gc', 'si']) if (j.series && j.series[k] && j.series[k].length > 50) { state.series[k] = j.series[k].map(([t, c]) => ({ t, c })); n++; }
      for (const s of ['XAU', 'XAG']) if (j.cot && j.cot[s]) { const c = cotFrom(j.cot[s]); if (c) state.cot[s] = { ...c, fetched: Date.now() }; }
      if (n >= 2) { state.source = 'robot'; state.t = Date.now(); return state; }
    } catch (e) { state.errors.push('robot: ' + e.message); }
    state.source = 'relay';
    // sequential: be gentle on free proxies
    for (const k of Object.keys(SERIES)) { try { state.series[k] = await yahoo(k); } catch (e) { state.errors.push(`${SERIES[k].name}: ${e.message}`); } }
    for (const s of ['XAU', 'XAG']) { if (state.cot[s] && Date.now() - state.cot[s].fetched < 6 * 3600e3) continue; try { state.cot[s] = { ...(await cot(s)), fetched: Date.now() }; } catch (e) { state.errors.push(`COT ${s}: ${e.message}`); } }
    state.t = Date.now(); return state;
  }
  function stats(arr) {
    if (!arr || arr.length < 50) return null;
    const last = arr[arr.length - 1], age = Date.now() - last.t;
    const back = n => { const i = Math.max(0, arr.length - 1 - n); return arr[i].c; };
    const ch1 = last.c - back(12), ch4 = last.c - back(48);
    const rets = []; for (let i = arr.length - 288; i < arr.length; i++) if (i > 12) rets.push(arr[i].c - arr[i - 12].c);
    const sd = Math.sqrt(rets.reduce((s, x) => s + x * x, 0) / Math.max(1, rets.length));
    return { last: last.c, t: last.t, ageMin: Math.round(age / 60e3), stale: age > 4 * 3600e3, ch1, ch4, ch1Pct: ch1 / back(12) * 100, ch4Pct: ch4 / back(48) * 100, z1: sd ? ch1 / sd : 0 };
  }
  function correlation(a, goldBars) { // 5m returns, aligned by timestamp, last ~2 days
    if (!a || !goldBars || goldBars.length < 60) return null;
    const m = new Map(a.map(x => [Math.floor(x.t / 300e3), x.c])), pairs = [];
    for (let i = 1; i < goldBars.length; i++) { const k = Math.floor(goldBars[i].t / 300e3), k0 = Math.floor(goldBars[i - 1].t / 300e3); if (m.has(k) && m.has(k0)) pairs.push([Math.log(goldBars[i].c / goldBars[i - 1].c), Math.log(m.get(k) / m.get(k0))]); }
    const P = pairs.slice(-576); if (P.length < 40) return null;
    const mx = P.reduce((s, p) => s + p[0], 0) / P.length, my = P.reduce((s, p) => s + p[1], 0) / P.length; let c = 0, vx = 0, vy = 0;
    for (const [x, y] of P) { c += (x - mx) * (y - my); vx += (x - mx) ** 2; vy += (y - my) ** 2; }
    return vx && vy ? c / Math.sqrt(vx * vy) : null;
  }
  function summarize(sym, goldBars5m) {
    const S = state.series, dxy = stats(S.dxy), tnx = stats(S.tnx), fut = stats(sym === 'XAG' ? S.si : S.gc), c = state.cot[sym] || null;
    let score = null, parts = [];
    if (dxy && !dxy.stale) { const s = -clamp(dxy.ch4Pct / 0.3) * 0.6 - clamp(dxy.ch1Pct / 0.12) * 0.4; parts.push(['dxy', s, 0.6]); }
    if (tnx && !tnx.stale) { const bp4 = tnx.ch4 * 100, bp1 = tnx.ch1 * 100; const s = -clamp(bp4 / 6) * 0.6 - clamp(bp1 / 2.5) * 0.4; parts.push(['tnx', s, 0.4]); }
    if (parts.length) { const w = parts.reduce((s, p) => s + p[2], 0); score = parts.reduce((s, p) => s + p[1] * p[2], 0) / w; }
    let cotScore = 0, cotRead = null;
    if (c) {
      if (c.percentile >= 0.85) { cotScore = -0.5; cotRead = 'Funds very crowded LONG (top 15% of 3 yrs) — rallies may stall, sharp drops possible'; }
      else if (c.percentile <= 0.15) { cotScore = 0.5; cotRead = 'Funds very SHORT (bottom 15% of 3 yrs) — short-squeeze risk upward'; }
      else cotRead = `Fund positioning normal (${Math.round(c.percentile * 100)}th percentile of 3 yrs)`;
    }
    const corr = correlation(S.dxy, goldBars5m);
    const ageTxt = dxy ? ` (data ${dxy.ageMin} min purana)` : '', read = score === null ? 'Macro data abhi nahi mila — robot ka agla run 10–60 min mein' : (score > 0.25 ? 'Dollar/yields falling → TAILWIND for metals' : score < -0.25 ? 'Dollar/yields rising → HEADWIND for metals' : 'Dollar/yields steady → neutral') + (score === null ? '' : ageTxt);
    return { score, read, dxy, tnx, fut, futName: sym === 'XAG' ? 'COMEX silver (SI)' : 'COMEX gold (GC)', cot: c, cotScore, cotRead, corr, errors: state.errors, t: state.t, verified: score !== null };
  }
  root.MGM = { refresh, summarize, state, robot };
})(typeof window !== 'undefined' ? window : globalThis);
