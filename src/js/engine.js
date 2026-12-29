/* Metal Guardian Pro V5 — Analysis engine.
   Multi-timeframe confluence (30+ indicators), S/R zone clustering, probabilistic projection,
   momentum-shift detection, order-flow interpretation, news fusion and a live self-backtest. */
(function (root) {
  'use strict';
  const I = root.MGI, isNum = I.isNum;
  const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));
  const TF_MS = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3, '1d': 86400e3 };
  const TF_WEIGHT = { '5m': 0.15, '15m': 0.30, '1h': 0.35, '4h': 0.20 };
  const SYMBOL_CFG = {
    XAU: { name: 'Gold', dp: 2, round: [10, 50], minTick: 0.01 },
    XAG: { name: 'Silver', dp: 3, round: [0.25, 1], minTick: 0.001 }
  };

  /* ---------- per-timeframe computation ---------- */
  function computeTF(bars, tf) {
    const o = bars.map(b => b.o), h = bars.map(b => b.h), l = bars.map(b => b.l), c = bars.map(b => b.c), v = bars.map(b => b.v || 0);
    const hasVol = v.filter(x => x > 0).length > bars.length * 0.8;
    const hasFlow = hasVol && bars.filter(b => b.hasFlow).length > bars.length * 0.8;
    const delta = bars.map(b => b.hasFlow ? 2 * b.tb - b.v : 0);
    let run = 0; const cvd = delta.map(d => (run += d));
    const sw = I.swings(h, l, 3, 3);
    const S = {
      tf, bars, o, h, l, c, v, hasVol, hasFlow, delta, cvd, sw,
      ema9: I.ema(c, 9), ema21: I.ema(c, 21), ema50: I.ema(c, 50), ema200: I.ema(c, 200), hma: I.hma(c, 55),
      atr: I.atr(h, l, c, 14), rsi: I.rsi(c, 14), macd: I.macd(c), stochRsi: I.stochRsi(c), adx: I.adx(h, l, c, 14),
      bb: I.bollinger(c, 20, 2), sq: I.squeeze(h, l, c, 20), st: I.supertrend(h, l, c, 10, 3), ichi: I.ichimoku(h, l),
      cci: I.cci(h, l, c, 20), wr: I.williamsR(h, l, c, 14), roc: I.roc(c, 10), wt: I.waveTrend(h, l, c), lr: I.linregSeries(c, 20),
      chop: I.choppiness(h, l, c, 14), er: I.efficiencyRatio(c, 10), don: I.donchian(h, l, 20),
      obv: hasVol ? I.obv(c, v) : null, mfi: hasVol ? I.mfi(h, l, c, v, 14) : null, cmf: hasVol ? I.cmf(h, l, c, v, 20) : null,
      volSma: I.sma(v, 20), vwap: I.vwapDaily(bars), ms: null
    };
    S.ms = structureSeries(bars, sw);
    S.obvSlope = S.obv ? I.linregSeries(S.obv, 14).slope : null;
    S.cvdSlope = hasFlow ? I.linregSeries(cvd, 14).slope : null;
    S.bbwRank = rankSeries(S.bb.width, 120);
    S.last = lastClosed(bars);
    return S;
  }
  function lastClosed(bars) { const n = bars.length; return n && bars[n - 1].closed === false ? n - 2 : n - 1; }
  function rankSeries(src, n) { return src.map((x, i) => { if (!isNum(x) || i < n) return NaN; let c = 0; for (let j = i - n + 1; j <= i; j++) if (src[j] <= x) c++; return c / n; }); }
  function structureSeries(bars, sw) {
    const ms = I.marketStructure(bars, sw.map(s => ({ ...s })));
    const trend = new Array(bars.length).fill(0); let t = 0, k = 0;
    for (let i = 0; i < bars.length; i++) { while (k < ms.events.length && ms.events[k].i <= i) { t = ms.events[k].dir; k++; } trend[i] = t; }
    return { ...ms, trendArr: trend };
  }
  function swingSeqAt(S, i) {
    const known = S.sw.filter(s => s.i + 3 <= i); const H = known.filter(s => s.type === 'H').slice(-2), L = known.filter(s => s.type === 'L').slice(-2);
    if (H.length < 2 || L.length < 2) return 0;
    if (H[1].price > H[0].price && L[1].price > L[0].price) return 1;
    if (H[1].price < H[0].price && L[1].price < L[0].price) return -1;
    return 0;
  }
  function regimeAt(S, i) {
    const adx = S.adx.adx[i], chop = S.chop[i], er = S.er[i];
    if (!isNum(adx)) return 'UNKNOWN';
    if (adx >= 25 && (er >= 0.3 || chop < 45)) return 'TREND';
    if (adx < 20 && chop > 58) return 'RANGE';
    if (S.sq.on[i] === true) return 'COMPRESSION';
    return 'TRANSITION';
  }

  /* ---------- indicator votes at bar i ---------- */
  function scoreAt(S, i, withVotes = false) {
    const c = S.c[i], a = S.atr[i]; if (!isNum(a) || a <= 0) return null;
    const regime = regimeAt(S, i), range = regime === 'RANGE';
    const votes = []; const add = (cat, name, v, w = 1, text = '') => { if (isNum(v)) votes.push({ cat, name, v: clamp(v), w, text }); };
    // TREND
    const e9 = S.ema9[i], e21 = S.ema21[i], e50 = S.ema50[i], e200 = S.ema200[i];
    if (isNum(e50)) add('trend', 'EMA 9/21/50 stack', c > e21 && e21 > e50 ? 1 : c < e21 && e21 < e50 ? -1 : (c > e50 ? 0.35 : -0.35), 1.2, `9 ${fx(e9)} · 21 ${fx(e21)} · 50 ${fx(e50)}`);
    if (isNum(e200)) add('trend', 'EMA 200 filter', clamp((c - e200) / (2 * a)), 0.8, `EMA200 ${fx(e200)}`);
    if (S.st.dir[i]) add('trend', 'Supertrend (10,3)', S.st.dir[i], 1.2, `line ${fx(S.st.line[i])}`);
    const sa = S.ichi.spanA[i], sb = S.ichi.spanB[i];
    if (isNum(sa) && isNum(sb)) { const top = Math.max(sa, sb), bot = Math.min(sa, sb); add('trend', 'Ichimoku cloud', (c > top ? 0.7 : c < bot ? -0.7 : 0) + (S.ichi.tenkan[i] > S.ichi.kijun[i] ? 0.3 : -0.3), 1, `cloud ${fx(bot)}–${fx(top)}`); }
    if (isNum(S.hma[i]) && isNum(S.hma[i - 3])) add('trend', 'Hull MA 55 slope', clamp((S.hma[i] - S.hma[i - 3]) / (0.3 * a)), 0.8);
    const dip = S.adx.plusDI[i], dim = S.adx.minusDI[i], adx = S.adx.adx[i];
    if (isNum(adx)) add('trend', 'ADX / DMI', clamp((dip - dim) / Math.max(1, dip + dim) * 2.5) * Math.min(1, adx / 25), 1, `ADX ${fx(adx, 1)} · +DI ${fx(dip, 1)} −DI ${fx(dim, 1)}`);
    if (isNum(S.lr.slope[i])) add('trend', 'Linear regression 20', clamp(S.lr.slope[i] * 20 / (2 * a)) * (0.5 + 0.5 * S.lr.r2[i]), 0.8, `R² ${fx(S.lr.r2[i], 2)}`);
    // MOMENTUM (mean-reverting interpretation in ranges)
    const r = S.rsi[i];
    if (isNum(r)) add('momentum', 'RSI 14', range ? (r > 70 ? -0.8 : r < 30 ? 0.8 : (r - 50) / 40) : clamp((r - 50) / 20) * (r > 80 || r < 20 ? 0.5 : 1), 1, fx(r, 1));
    const hist = S.macd.hist[i], hp = S.macd.hist[i - 1];
    if (isNum(hist) && isNum(hp)) add('momentum', 'MACD 12/26/9', clamp(hist / (0.15 * a)) * 0.7 + Math.sign(hist - hp) * 0.3, 1.1, `hist ${fx(hist, 3)}`);
    const sk = S.stochRsi.k[i], sd = S.stochRsi.d[i];
    if (isNum(sk) && isNum(sd)) add('momentum', 'Stoch RSI', (sk > sd ? 0.5 : -0.5) + (range ? (sk > 85 ? -0.5 : sk < 15 ? 0.5 : 0) : (sk - 50) / 100), 0.7, `K ${fx(sk, 0)} D ${fx(sd, 0)}`);
    const w1 = S.wt.wt1[i], w2 = S.wt.wt2[i];
    if (isNum(w1) && isNum(w2)) add('momentum', 'WaveTrend', (w1 > w2 ? 0.6 : -0.6) + (w1 > 60 ? -0.3 : w1 < -60 ? 0.3 : clamp(w1 / 120)), 0.9, `${fx(w1, 1)} / ${fx(w2, 1)}`);
    if (isNum(S.cci[i])) add('momentum', 'CCI 20', range ? -clamp(S.cci[i] / 200) : clamp(S.cci[i] / 150), 0.6, fx(S.cci[i], 0));
    if (isNum(S.wr[i])) add('momentum', 'Williams %R', range ? -clamp((S.wr[i] + 50) / 40) : clamp((S.wr[i] + 50) / 40), 0.5, fx(S.wr[i], 0));
    const sm = S.sq.mom[i], smp = S.sq.mom[i - 1];
    if (isNum(sm) && isNum(smp)) add('momentum', 'Squeeze momentum', clamp(sm / (0.5 * a)) * 0.6 + Math.sign(sm - smp) * 0.4, 0.9, S.sq.on[i] ? 'squeeze ON' : 'released');
    if (isNum(S.roc[i])) add('momentum', 'ROC 10', clamp(S.roc[i] / (100 * 1.5 * a / c)), 0.5);
    // VOLUME / FLOW
    if (S.hasVol) {
      if (S.hasFlow && isNum(S.cvdSlope[i])) add('volume', 'CVD (taker delta)', clamp(S.cvdSlope[i] / Math.max(1e-9, S.volSma[i] * 0.25)), 1.3, `slope ${fx(S.cvdSlope[i], 1)}/bar`);
      if (S.obvSlope && isNum(S.obvSlope[i])) add('volume', 'OBV trend', clamp(S.obvSlope[i] / Math.max(1e-9, S.volSma[i] * 0.3)), 0.7);
      if (S.mfi && isNum(S.mfi[i])) add('volume', 'MFI 14', range ? (S.mfi[i] > 80 ? -0.7 : S.mfi[i] < 20 ? 0.7 : (S.mfi[i] - 50) / 50) : clamp((S.mfi[i] - 50) / 25), 0.8, fx(S.mfi[i], 0));
      if (S.cmf && isNum(S.cmf[i])) add('volume', 'Chaikin money flow', clamp(S.cmf[i] * 5), 0.8, fx(S.cmf[i], 3));
    }
    const vw = S.vwap.vwap[i], up1 = S.vwap.up1[i];
    if (isNum(vw) && up1 > vw) add('volume', 'VWAP (daily)', clamp((c - vw) / (up1 - vw)), 1, `VWAP ${fx(vw)}`);
    // STRUCTURE
    add('structure', 'BOS / CHoCH', S.ms.trendArr[i], 1.2);
    add('structure', 'Swing sequence', swingSeqAt(S, i) * 0.8, 1);
    const du = S.don.upper[i], dl = S.don.lower[i];
    if (isNum(du) && du > dl) add('structure', 'Donchian position', clamp((c - (du + dl) / 2) / ((du - dl) / 2)), 0.6);

    const cats = {}; for (const cat of ['trend', 'momentum', 'volume', 'structure']) { const vs = votes.filter(x => x.cat === cat); const w = vs.reduce((s, x) => s + x.w, 0); cats[cat] = w ? vs.reduce((s, x) => s + x.v * x.w, 0) / w : null; }
    const cw = range ? { trend: 0.2, momentum: 0.35, volume: 0.25, structure: 0.2 } : { trend: 0.35, momentum: 0.25, volume: 0.2, structure: 0.2 };
    let tot = 0, ws = 0; for (const k in cw) if (cats[k] !== null) { tot += cats[k] * cw[k]; ws += cw[k]; }
    const score = ws ? tot / ws : 0;
    const agree = votes.length ? votes.filter(x => Math.sign(x.v) === Math.sign(score) && Math.abs(x.v) > 0.1).length / votes.length : 0;
    return { score, cats, regime, agree, votes: withVotes ? votes : undefined, nVotes: votes.length };
  }

  /* ---------- support / resistance zones ---------- */
  function buildZones(ctx) {
    const { tfs, price, sym, book } = ctx, cfg = SYMBOL_CFG[sym];
    const a1h = tfs['1h'] ? tfs['1h'].atr[tfs['1h'].last] : NaN, a15 = tfs['15m'] ? tfs['15m'].atr[tfs['15m'].last] : NaN;
    const tol = isNum(a1h) ? 0.3 * a1h : isNum(a15) ? 0.6 * a15 : price * 0.0015;
    const cand = []; const add = (p, w, src) => { if (isNum(p) && p > 0 && Math.abs(p - price) / price < 0.06) cand.push({ p, w, src }); };
    for (const [tf, w] of [['15m', 1], ['1h', 2], ['4h', 3]]) {
      const S = tfs[tf]; if (!S) continue;
      for (const s of S.sw.slice(-40)) {
        let touches = 0; for (let j = Math.max(0, S.bars.length - 200); j < S.bars.length; j++) if (Math.abs(S.h[j] - s.price) < tol * 0.6 || Math.abs(S.l[j] - s.price) < tol * 0.6) touches++;
        add(s.price, w * (1 + Math.min(touches, 6) * 0.15), `${tf} swing ${s.type === 'H' ? 'high' : 'low'}`);
      }
      for (const g of I.fairValueGaps(S.bars, 80).slice(-6)) { add(g.top, w * 0.6, `${tf} FVG`); add(g.bottom, w * 0.6, `${tf} FVG`); }
    }
    const H = tfs['1h'];
    if (H) {
      const days = I.aggregate(H.bars, TF_MS['1d']); const today = Math.floor(Date.now() / 864e5) * 864e5;
      const done = days.filter(d => d.t < today);
      if (done.length) {
        const pd = done[done.length - 1], pv = I.pivotsClassic(pd);
        add(pd.h, 3, 'Prev day high'); add(pd.l, 3, 'Prev day low');
        for (const k of ['P', 'R1', 'R2', 'S1', 'S2']) add(pv[k], k === 'P' ? 2 : 1.6, `Daily pivot ${k}`);
        const wk = done.slice(-5); if (wk.length >= 3) { add(Math.max(...wk.map(d => d.h)), 3, '5-day high'); add(Math.min(...wk.map(d => d.l)), 3, '5-day low'); }
      }
      const vp = I.volumeProfile(H.bars.slice(-120), 60);
      if (vp) { add(vp.poc, 2.5, 'Volume POC (5d)'); add(vp.vah, 1.8, 'Value area high'); add(vp.val, 1.8, 'Value area low'); ctx.vp = vp; }
    }
    const M = tfs['15m'];
    if (M) { const i = M.last; add(M.vwap.vwap[i], 1.5, 'Daily VWAP'); add(M.vwap.up2[i], 1.2, 'VWAP +2σ'); add(M.vwap.lo2[i], 1.2, 'VWAP −2σ'); }
    for (const step of cfg.round) { const base = Math.floor(price / step) * step; for (let k = -3; k <= 4; k++) add(base + k * step, step === cfg.round[1] ? 1.6 : 0.6, `Round ${fx(base + k * step, cfg.dp)}`); }
    if (book && book.walls) for (const w of book.walls) add(w.price, 1.5 + Math.min(2, w.mult / 3), `Order-book ${w.side} wall`);
    cand.sort((x, y) => x.p - y.p);
    const zones = [];
    for (const c of cand) {
      const z = zones[zones.length - 1];
      if (z && c.p - z.hi <= tol) { z.items.push(c); z.hi = Math.max(z.hi, c.p); }
      else zones.push({ lo: c.p, hi: c.p, items: [c] });
    }
    const out = zones.map(z => {
      const w = z.items.reduce((s, x) => s + x.w, 0), mid = z.items.reduce((s, x) => s + x.p * x.w, 0) / w;
      const src = [...new Set(z.items.map(x => x.src.replace(/^Round .*/, 'Round number')))];
      return { mid, lo: Math.min(z.lo, mid - tol * 0.25), hi: Math.max(z.hi, mid + tol * 0.25), strength: w, sources: src };
    }).filter(z => z.strength >= 2.2);
    out.forEach(z => { z.stars = z.strength < 3.5 ? 1 : z.strength < 6 ? 2 : z.strength < 9 ? 3 : z.strength < 13 ? 4 : 5; });
    const support = out.filter(z => z.hi < price).sort((a, b) => b.mid - a.mid).slice(0, 4);
    const resistance = out.filter(z => z.lo > price).sort((a, b) => a.mid - b.mid).slice(0, 4);
    const inside = out.find(z => z.lo <= price && z.hi >= price) || null;
    return { support, resistance, inside, tol };
  }

  /* ---------- probability model ---------- */
  const Phi = x => 0.5 * (1 + erf(x / Math.SQRT2));
  function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
  function touchProb(dist, mu, sig, T) { // P(max X_t >= dist) for X = mu t + sig W, dist > 0 (log space)
    if (dist <= 0) return 1; const s = sig * Math.sqrt(T); if (s <= 0) return 0;
    const ex = 2 * mu * dist / (sig * sig); const p = Phi((mu * T - dist) / s) + (ex > 50 ? 0 : Math.exp(ex) * Phi((-dist - mu * T) / s));
    return clamp(p, 0, 1);
  }
  function etaMinutes(dist, mu, sig) { for (let t = 1; t <= 600; t += (t < 60 ? 1 : 5)) if (touchProb(dist, mu, sig, t) >= 0.5) return t; return null; }
  function firstHitUp(r, s, mu, sig) { // log distances r>0 (up), s>0 (down); P(hit +r before −s)
    if (Math.abs(mu) < 1e-12) return s / (r + s); const k = 2 * mu / (sig * sig);
    const num = 1 - Math.exp(k * s), den = Math.exp(-k * r) - Math.exp(k * s); const p = num / den; return isNum(p) ? clamp(p, 0, 1) : (mu > 0 ? 1 : 0);
  }
  function volatility(S5) { // EWMA of 5m log returns → per-minute sigma
    const c = S5.c, n = c.length; let v = NaN, lam = 0.96;
    for (let i = Math.max(1, n - 300); i < n; i++) { const r = Math.log(c[i] / c[i - 1]); if (!isNum(r)) continue; v = isNum(v) ? lam * v + (1 - lam) * r * r : r * r; }
    return Math.sqrt(v / 5);
  }

  /* ---------- trade odds: probability that target is hit before stop (drifted Brownian two-barrier) ---------- */
  function sideOdds(dir, entry, stop, target, mu, sig) {
    if (![entry, stop, target].every(isNum) || entry <= 0) return null;
    const up = dir > 0 ? target : stop, dn = dir > 0 ? stop : target;
    const r = Math.log(up / entry), s = Math.log(entry / dn); if (!(r > 0 && s > 0)) return null;
    const pUp = firstHitUp(r, s, mu, sig), pWin = dir > 0 ? pUp : 1 - pUp;
    const rr = Math.abs(target - entry) / Math.abs(entry - stop);
    return { dir, entry, stop, target, pWin, rr, ev: pWin * rr - (1 - pWin) };
  }
  function tradeOdds(price, zones, a, mu, sig) {
    // Stop: just beyond the nearest opposing zone, kept between 1.0 and 2.0 ATR(15m) (else a 1.5 ATR volatility stop).
    // Target: first zone giving at least 1.2 R, else 2 R.
    const pick = dir => {
      const near = dir > 0 ? zones.support[0] : zones.resistance[0], ahead = dir > 0 ? zones.resistance : zones.support;
      let d = near ? Math.abs(price - (dir > 0 ? near.lo - 0.3 * a : near.hi + 0.3 * a)) : 1.5 * a;
      if (d < a) d = a; if (d > 2 * a) d = 1.5 * a;
      const z = ahead.find(z => Math.abs((dir > 0 ? z.lo : z.hi) - price) >= 1.2 * d);
      const target = z ? (dir > 0 ? z.lo : z.hi) : price + dir * 2 * d;
      return sideOdds(dir, price, price - dir * d, target, mu, sig);
    };
    const buy = pick(1), sell = pick(-1);
    let verdict = 'NO EDGE';
    if (buy && sell) { const best = buy.ev >= sell.ev ? buy : sell; if (best.ev >= 0.08 && best.pWin >= 0.38) verdict = best.dir > 0 ? 'BUY' : 'SELL'; }
    return { buy, sell, verdict };
  }

  /* ---------- self-backtest (15m component, walk-forward on loaded history) ---------- */
  function selfTest(S, fwdBars = 4) {
    const pairs = [], n = S.last; const start = Math.max(210, n - 450);
    for (let i = start; i <= n - fwdBars; i++) { const s = scoreAt(S, i); if (!s) continue; pairs.push([s.score, Math.log(S.c[i + fwdBars] / S.c[i])]); }
    if (pairs.length < 60) return { n: pairs.length, ok: false };
    const sig = pairs.filter(p => Math.abs(p[0]) >= 0.25), hits = sig.filter(p => Math.sign(p[0]) === Math.sign(p[1])).length;
    const sxy = pairs.reduce((s, p) => s + p[0] * p[1], 0), sxx = pairs.reduce((s, p) => s + p[0] * p[0], 0);
    const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length, my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
    let cov = 0, vx = 0, vy = 0; for (const [x, y] of pairs) { cov += (x - mx) * (y - my); vx += (x - mx) ** 2; vy += (y - my) ** 2; }
    return { ok: true, n: pairs.length, signals: sig.length, hitRate: sig.length ? hits / sig.length : null, ic: vx && vy ? cov / Math.sqrt(vx * vy) : 0, beta: sxx ? sxy / sxx : 0, horizonMin: fwdBars * 15 };
  }

  /* ---------- flow interpretation ---------- */
  function flowRead(ctx) {
    const S = ctx.tfs['5m'], out = { available: false };
    if (S && S.hasFlow) {
      const n = S.last, k = Math.min(24, n); let d = 0, v = 0; for (let i = n - k + 1; i <= n; i++) { d += S.delta[i]; v += S.v[i]; }
      out.available = true; out.deltaRatio = v ? d / v : 0; out.buyPct = v ? 50 * (1 + d / v) : 50;
      const rv = S.v[n] / S.volSma[n]; out.rvol = isNum(rv) ? rv : null;
      const pc = S.c[n] - S.c[n - k + 1]; out.cvdDiv = v && Math.abs(d / v) >= 0.06 && Math.sign(pc) !== Math.sign(d) && Math.abs(pc) > 0.3 * S.atr[n] ? /* V34: a tiny net delta is noise, not divergence */ (pc > 0 ? 'bearish' : 'bullish') : null;
    }
    if (ctx.book) { out.bookImb = ctx.book.imbalance; out.bookBid = ctx.book.bidVol; out.bookAsk = ctx.book.askVol; }
    if (ctx.oi && ctx.oi.length > 6) {
      const a = ctx.oi[ctx.oi.length - 7], b = ctx.oi[ctx.oi.length - 1]; const oiCh = (b.oi - a.oi) / a.oi; const pCh = S ? (S.c[S.last] - S.c[Math.max(0, S.last - 6)]) : 0;
      out.oiChangePct = oiCh * 100;
      out.oiRead = oiCh > 0.002 ? (pCh > 0 ? 'New longs entering (bullish conviction)' : 'New shorts entering (bearish conviction)') : oiCh < -0.002 ? (pCh > 0 ? 'Short covering rally (weaker, may fade)' : 'Long liquidation (selling exhaustion possible)') : 'Open interest flat';
    }
    if (ctx.takerRatio) out.takerRatio = ctx.takerRatio;
    let sc = 0, w = 0; if (out.available) { sc += clamp(out.deltaRatio * 4) * 2; w += 2; } if (isNum(out.bookImb)) { sc += clamp(out.bookImb * 2) * 1; w += 1; }
    out.score = w ? sc / w : null; out.control = out.score === null ? 'Not verified' : out.score > 0.2 ? 'Buyers in control' : out.score < -0.2 ? 'Sellers in control' : 'Balanced / contested';
    return out;
  }

  /* ---------- event detection ---------- */
  function detectEvents(ctx, prevSnaps) {
    const ev = []; const push = (type, dir, sev, tf, text, t) => ev.push({ key: `${type}:${tf}:${t}`, type, dir, sev, tf, text, t });
    for (const tf of ['5m', '15m', '1h']) {
      const S = ctx.tfs[tf]; if (!S) continue; const i = S.last, t = S.bars[i].t, p = i - 1;
      if (S.st.dir[i] && S.st.dir[p] && S.st.dir[i] !== S.st.dir[p]) push('SUPERTREND_FLIP', S.st.dir[i], tf === '5m' ? 1 : 2, tf, `Supertrend flipped ${S.st.dir[i] > 0 ? 'BULLISH' : 'BEARISH'} on ${tf}`, t);
      const h0 = S.macd.hist[i], h1 = S.macd.hist[p]; if (isNum(h0) && isNum(h1) && Math.sign(h0) !== Math.sign(h1)) push('MACD_CROSS', Math.sign(h0), tf === '5m' ? 1 : 2, tf, `MACD momentum crossed ${h0 > 0 ? 'UP' : 'DOWN'} on ${tf}`, t);
      if (S.ema9[i] > S.ema21[i] !== S.ema9[p] > S.ema21[p]) push('EMA_CROSS', S.ema9[i] > S.ema21[i] ? 1 : -1, 1, tf, `EMA 9/21 ${S.ema9[i] > S.ema21[i] ? 'golden' : 'death'} cross on ${tf}`, t);
      if (S.sq.on[p] === true && S.sq.on[i] === false) push('SQUEEZE_FIRE', Math.sign(S.sq.mom[i]), 3, tf, `Volatility squeeze FIRED ${S.sq.mom[i] > 0 ? 'upward' : 'downward'} on ${tf} — expansion likely`, t);
      for (const e of S.ms.events.filter(e => e.i === i)) push(e.kind, e.dir, e.kind === 'CHoCH' ? 3 : 2, tf, `${e.kind === 'CHoCH' ? 'CHANGE OF CHARACTER' : 'Break of structure'} ${e.dir > 0 ? 'UP' : 'DOWN'} through ${fx(e.level, SYMBOL_CFG[ctx.sym].dp)} (${tf})`, t);
      if (S.hasVol && S.v[i] > 2.5 * S.volSma[i]) push('VOLUME_SPIKE', Math.sign(S.c[i] - S.o[i]), 2, tf, `Volume spike ${fx(S.v[i] / S.volSma[i], 1)}× average on ${tf} (${S.c[i] >= S.o[i] ? 'buy' : 'sell'} candle)`, t);
      const range = S.h[i] - S.l[i]; if (range > 2.2 * S.atr[p]) push('RANGE_EXPANSION', Math.sign(S.c[i] - S.o[i]), 2, tf, `Wide-range candle ${fx(range / S.atr[p], 1)}× ATR on ${tf}`, t);
      if (tf !== '5m') {
        const dv = I.divergence(S.bars.slice(0, i + 1), S.rsi, S.sw.filter(s => s.i + 3 <= i), 60);
        if (dv.bear !== false && i - dv.bear <= 6) push('RSI_DIV', -1, 2, tf, `Bearish RSI divergence on ${tf}`, S.bars[dv.bear].t);
        if (dv.bull !== false && i - dv.bull <= 6) push('RSI_DIV', 1, 2, tf, `Bullish RSI divergence on ${tf}`, S.bars[dv.bull].t);
      }
    }
    const M = ctx.tfs['15m'];
    if (M && ctx.zones) {
      const i = M.last, c = M.c[i], pc = M.c[i - 1], t = M.bars[i].t;
      for (const z of ctx.zones.resistance.concat(ctx.zones.support, ctx.zones.inside ? [ctx.zones.inside] : [])) {
        if (pc <= z.hi && c > z.hi + 0.1 * M.atr[i]) push('ZONE_BREAK', 1, z.stars >= 3 ? 3 : 2, '15m', `Closed ABOVE ${z.stars}★ zone ${fx(z.lo, 2)}–${fx(z.hi, 2)} (breakout)`, t);
        if (pc >= z.lo && c < z.lo - 0.1 * M.atr[i]) push('ZONE_BREAK', -1, z.stars >= 3 ? 3 : 2, '15m', `Closed BELOW ${z.stars}★ zone ${fx(z.lo, 2)}–${fx(z.hi, 2)} (breakdown)`, t);
      }
    }
    if (ctx.macro && ctx.macro.dxy && Math.abs(ctx.macro.dxy.z1) >= 2.2 && !ctx.macro.dxy.stale) push('DOLLAR_MOVE', -Math.sign(ctx.macro.dxy.z1), 2, 'MACRO', `US Dollar ${ctx.macro.dxy.z1 > 0 ? 'SPIKING' : 'DROPPING'} (${ctx.macro.dxy.ch1Pct > 0 ? '+' : ''}${fx(ctx.macro.dxy.ch1Pct, 2)}% in 1h) → ${ctx.macro.dxy.z1 > 0 ? 'headwind' : 'tailwind'} for metals`, Math.floor(Date.now() / 900e3) * 900e3);
    if (ctx.flow && ctx.flow.cvdDiv) push('CVD_DIV', ctx.flow.cvdDiv === 'bullish' ? 1 : -1, 2, '5m', `Order-flow divergence: price vs CVD → ${ctx.flow.cvdDiv}`, Math.floor(Date.now() / 300e3) * 300e3);
    const old = prevSnaps.find(s => Date.now() - s.time >= 10 * 60e3 && Date.now() - s.time <= 25 * 60e3);
    if (old && Math.sign(old.composite) !== Math.sign(ctx.composite) && Math.abs(ctx.composite - old.composite) >= 0.3)
      push('MOMENTUM_SHIFT', Math.sign(ctx.composite), 3, 'MTF', `MOMENTUM SHIFT: composite moved ${fx(old.composite * 100, 0)} → ${fx(ctx.composite * 100, 0)} in ${Math.round((Date.now() - old.time) / 60e3)} min`, Math.floor(Date.now() / 300e3) * 300e3);
    return ev;
  }

  const BT_CACHE = {};
  /* ---------- main analysis ---------- */
  function analyze(input, prevSnaps = []) {
    const { sym, bars, price, book, oi, takerRatio, news, spotRef, marketOpen, source, macro } = input;
    const cfg = SYMBOL_CFG[sym], tfs = {}, quality = {};
    for (const tf of ['1m', '5m', '15m', '1h', '4h']) {
      const b = bars[tf]; quality[tf] = { count: b ? b.length : 0, ok: !!b && b.length >= (tf === '4h' ? 100 : 200) };
      if (b && b.length >= 60) tfs[tf] = computeTF(b, tf);
    }
    const ctx = { sym, tfs, price, book, oi, takerRatio, macro };
    const per = {}; let comp = 0, wsum = 0;
    for (const tf of Object.keys(TF_WEIGHT)) { const S = tfs[tf]; if (!S || !quality[tf].ok) continue; const s = scoreAt(S, S.last, true); if (!s) continue; per[tf] = s; comp += s.score * TF_WEIGHT[tf]; wsum += TF_WEIGHT[tf]; }
    const technical = wsum ? comp / wsum : 0;
    const micro = tfs['1m'] ? scoreAt(tfs['1m'], tfs['1m'].last) : null;
    const flow = flowRead(ctx); ctx.flow = flow;
    // fusion: technical 80%, order flow 10%, news 10% (news weight scales with its confidence)
    let composite = technical * 0.75, fw = 0.75;
    if (flow.score !== null) { composite += flow.score * 0.1; fw += 0.1; }
    const nb = news && isNum(news.bias) ? news.bias * (news.confidence || 0) : null;
    if (nb !== null) { composite += nb * 0.1; fw += 0.1; }
    if (macro && isNum(macro.score)) { composite += macro.score * 0.1; fw += 0.1; }
    if (macro && macro.cotScore) { composite += macro.cotScore * 0.05; fw += 0.05; }
    composite /= fw; ctx.composite = composite;
    const tfSigns = Object.values(per).map(s => Math.sign(s.score)); const alignment = tfSigns.length ? Math.abs(tfSigns.reduce((a, b) => a + b, 0)) / tfSigns.length : 0;
    const avgAgree = Object.values(per).reduce((s, x) => s + x.agree, 0) / Math.max(1, Object.keys(per).length);
    const dataQ = (quality['15m'].ok ? 0.35 : 0) + (quality['1h'].ok ? 0.35 : 0) + (quality['5m'].ok ? 0.15 : 0) + (quality['4h'].ok ? 0.15 : 0);
    let confidence = clamp((0.45 * alignment + 0.35 * avgAgree + 0.2 * Math.min(1, Math.abs(composite) * 2.5)) * dataQ, 0, 1);
    if (marketOpen === false) confidence *= 0.6;
    const regime = per['1h'] ? per['1h'].regime : per['15m'] ? per['15m'].regime : 'UNKNOWN';
    const zones = tfs['1h'] || tfs['15m'] ? buildZones(ctx) : { support: [], resistance: [], inside: null, tol: 0 }; ctx.zones = zones;
    // probability projection
    let proj = null, bt = null;
    if (tfs['5m'] && tfs['15m']) {
      const key15 = sym + ':' + tfs['15m'].bars[tfs['15m'].last].t;
      bt = BT_CACHE[key15] || (BT_CACHE[key15] = selfTest(tfs['15m']));
      const sig = volatility(tfs['5m']); // per minute, log
      // data-driven drift: beta from self-test when the edge is real, else conservative default
      const h60 = sig * Math.sqrt(60);
      const calibrated = bt.ok && bt.ic > 0.03 && bt.hitRate > 0.52;
      let mu60 = calibrated ? bt.beta * (60 / bt.horizonMin) * composite : 0.2 * composite * h60;
      mu60 = clamp(mu60, -0.5 * h60, 0.5 * h60); const mu = mu60 / 60;
      const horizons = [15, 30, 60, 240].map(T => { const ctr = price * Math.exp(mu * T), s = sig * Math.sqrt(T); return { T, center: ctr, lo68: ctr * Math.exp(-s), hi68: ctr * Math.exp(s), lo90: ctr * Math.exp(-1.645 * s), hi90: ctr * Math.exp(1.645 * s), pUp: Phi(mu * T / s) }; });
      const lvl = (z, dir) => { const d = Math.abs(Math.log((dir > 0 ? z.lo : z.hi) / price)), m = dir > 0 ? mu : -mu; return { ...z, dir, p15: touchProb(d, m, sig, 15), p60: touchProb(d, m, sig, 60), p240: touchProb(d, m, sig, 240), eta: etaMinutes(d, m, sig) }; };
      const targetsUp = zones.resistance.map(z => lvl(z, 1)), targetsDn = zones.support.map(z => lvl(z, -1));
      let race = null;
      if (targetsUp[0] && targetsDn[0]) { const r = Math.log(targetsUp[0].lo / price), s = Math.log(price / targetsDn[0].hi); if (r > 0 && s > 0) race = { up: targetsUp[0], dn: targetsDn[0], pUpFirst: firstHitUp(r, s, mu, sig) }; }
      proj = { sigmaMin: sig, mu, horizons, targetsUp, targetsDn, race, driftSource: calibrated ? 'self-calibrated' : 'conservative default' };
    }
    const events = detectEvents(ctx, prevSnaps);
    const a15 = tfs['15m'] ? tfs['15m'].atr[tfs['15m'].last] : NaN;
    const odds = proj && isNum(a15) ? tradeOdds(price, zones, a15, proj.mu, proj.sigmaMin) : null;
    const plan = buildPlan({ sym, price, composite, confidence, alignment, per, regime, zones, tfs, quality, news, marketOpen, proj, flow, macro });
    if (proj && plan.entry) { const o = sideOdds(plan.side === 'BUY' ? 1 : -1, plan.entry, plan.stop, plan.t1, proj.mu, proj.sigmaMin); if (o) { plan.pWin = o.pWin; plan.ev = o.ev; } }
    return { sym, name: cfg.name, dp: cfg.dp, price, source, time: Date.now(), odds, macro, quality, per, micro, technical, composite, confidence, alignment, regime, zones, proj, backtest: bt, flow, events, plan, spotRef, marketOpen, tfs, vp: ctx.vp || null };
  }

  function buildPlan(x) {
    const { price, composite, confidence, regime, zones, tfs, quality, news, marketOpen, proj, sym } = x, dp = SYMBOL_CFG[sym].dp;
    const M = tfs['15m']; const a = M ? M.atr[M.last] : NaN; const reasons = [];
    const res = { state: 'WAIT', side: null, headline: 'WAIT — no qualified setup', reasons, entry: null, stop: null, t1: null, t2: null, rr: null, trigger: null };
    if (!quality['15m'].ok || !quality['1h'].ok || !isNum(a)) { reasons.push('Insufficient verified candle history (15m and 1h needed).'); return res; }
    if (news && news.lock && news.lock.active) { res.state = 'NEWS LOCK'; res.headline = `NEWS LOCK — ${news.lock.title}`; reasons.push(`High-impact event ${news.lock.when}. Spreads widen and stops slip; no new positions.`); return res; }
    if (marketOpen === false) reasons.push('Spot metals market is closed/thin — 24/7 perpetual prices can gap at the open.');
    const side = composite >= 0.22 ? 'BUY' : composite <= -0.22 ? 'SELL' : null;
    if (!side) { reasons.push(`Composite ${fx(composite * 100, 0)} is inside the neutral band (±22). Indicators disagree.`); if (regime === 'RANGE') reasons.push('Range regime: fade the edges only after rejection candles.'); return res; }
    if (confidence < 0.5) { reasons.push(`Confidence ${fx(confidence * 100, 0)}% below 50% threshold — timeframes not aligned.`); res.headline = `${side === 'BUY' ? 'Bullish' : 'Bearish'} lean — not confirmed`; res.side = side; return res; }
    { // V6 strict filters: trade only WITH the higher-timeframe trend and never into a strong macro headwind
      const d0 = side === 'BUY' ? 1 : -1, per = x.per || {}, against = ['15m', '1h', '4h'].filter(tf => per[tf] && Math.sign(per[tf].score) !== d0);
      if (against.length) { reasons.push(`${against.join(' + ')} trend points the other way — counter-trend trades failed most often, so no signal.`); res.headline = `${side === 'BUY' ? 'Bullish' : 'Bearish'} lean — higher timeframes disagree`; res.side = side; return res; }
      if (isNum(x.alignment) && x.alignment < 0.75) { reasons.push(`Only ${fx(x.alignment * 100, 0)}% timeframe alignment (need 75%).`); res.headline = `${side} lean — not aligned`; res.side = side; return res; }
      if (x.macro && x.macro.verified !== false && isNum(x.macro.score) && Math.sign(x.macro.score) === -d0 && Math.abs(x.macro.score) > 0.35) { reasons.push(`Strong macro headwind: ${x.macro.read}.`); res.headline = `${side} lean — macro (dollar/yields) against it`; res.side = side; return res; }
    }
    const dir = side === 'BUY' ? 1 : -1, near = dir > 0 ? zones.support[0] : zones.resistance[0], opp = dir > 0 ? zones.resistance : zones.support;
    let entry, stop, trigger;
    if (near && Math.abs(price - (dir > 0 ? near.hi : near.lo)) <= 0.6 * a) { // pullback setup at zone
      entry = price; stop = dir > 0 ? near.lo - 0.5 * a : near.hi + 0.5 * a; trigger = `${dir > 0 ? 'Bullish' : 'Bearish'} 5m close rejecting ${fx(near.lo, dp)}–${fx(near.hi, dp)}`;
    } else if (opp[0]) { // breakout continuation
      entry = dir > 0 ? opp[0].hi + 0.1 * a : opp[0].lo - 0.1 * a; stop = dir > 0 ? Math.max(entry - 1.5 * a, (near ? near.lo : entry - 2 * a)) : Math.min(entry + 1.5 * a, (near ? near.hi : entry + 2 * a));
      trigger = `15m close ${dir > 0 ? 'above' : 'below'} ${fx(entry, dp)} (break of ${opp[0].stars}★ zone)`;
    } else { entry = price; stop = price - dir * 1.5 * a; trigger = 'Momentum continuation — no nearby zone'; }
    const tgt = (dir > 0 ? zones.resistance : zones.support).filter(z => dir > 0 ? z.lo > entry + 0.3 * a : z.hi < entry - 0.3 * a);
    const t1 = tgt[0] ? (dir > 0 ? tgt[0].lo : tgt[0].hi) : entry + dir * 2 * a;
    const t2 = tgt[1] ? (dir > 0 ? tgt[1].lo : tgt[1].hi) : t1 + dir * 1.5 * a;
    const rr = Math.abs(t1 - entry) / Math.abs(entry - stop);
    Object.assign(res, { side, entry, stop, t1, t2, rr, trigger });
    if (rr < 1.3) { res.state = 'WAIT'; res.headline = `${side} bias, but reward:risk ${fx(rr, 2)} is poor`; reasons.push('Next opposing zone is too close to the entry. Wait for a cleaner level.'); return res; }
    const soon = news && news.next ? (news.next.t - Date.now()) / 60e3 : null;
    if (soon !== null && soon > 0 && soon <= 30) { res.state = 'NEWS SOON'; res.headline = `${side} setup — but ${news.next.title} in ${Math.ceil(soon)} min`; reasons.push('Wait for the release and the first 5–10 minutes of reaction; then re-check this plan.'); return res; }
    res.state = `WATCH ${side}`; res.headline = `WATCH ${side} — conditional setup`;
    if (soon !== null && soon > 30 && soon <= 120) reasons.push(`${news.next.title} in ${Math.round(soon)} min — consider smaller size or partial profits before it.`);
    reasons.push(`Composite ${fx(composite * 100, 0)}, confidence ${fx(confidence * 100, 0)}%, regime ${regime}.`);
    if (x.macro && isNum(x.macro.score) && Math.sign(x.macro.score) === -dir && Math.abs(x.macro.score) > 0.25) reasons.push(`Caution: ${x.macro.read} — against this ${side}.`);
    if (proj) { const tp = (dir > 0 ? proj.targetsUp : proj.targetsDn)[0]; if (tp) reasons.push(`Model: ${fx(tp.p60 * 100, 0)}% chance to touch ${fx(dir > 0 ? tp.lo : tp.hi, dp)} within 1h${tp.eta ? `, median ETA ~${tp.eta} min` : ''}.`); }
    return res;
  }
  function fx(x, d = 2) { return isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—'; }


  /* ---------- trading sessions (local market hours, DST-aware) ---------- */
  const SESSIONS = [
    { key: 'syd', name: 'Sydney', tz: 'Australia/Sydney', open: 7, close: 16 },
    { key: 'asia', name: 'Tokyo (Asian)', tz: 'Asia/Tokyo', open: 9, close: 18 },
    { key: 'ldn', name: 'London', tz: 'Europe/London', open: 8, close: 17 },
    { key: 'ny', name: 'New York', tz: 'America/New_York', open: 8, close: 17 }];
  function localClock(tz, now) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', weekday: 'short', hour12: false }).formatToParts(new Date(now));
    return { h: (+p.find(x => x.type === 'hour').value % 24) + (+p.find(x => x.type === 'minute').value) / 60, wd: p.find(x => x.type === 'weekday').value };
  }
  function sessions(now = Date.now()) {
    const pk = localClock('Asia/Karachi', now).h;
    const list = SESSIONS.map(s => {
      const t = localClock(s.tz, now), off = ((t.h - pk) % 24 + 36) % 24 - 12;
      const weekend = t.wd === 'Sat' || t.wd === 'Sun', open = !weekend && t.h >= s.open && t.h < s.close;
      const pkOpen = ((s.open - off) % 24 + 24) % 24, pkClose = ((s.close - off) % 24 + 24) % 24;
      const minsToClose = open ? Math.round((s.close - t.h) * 60) : null;
      let minsToOpen = null; if (!open) { let d = s.open - t.h; if (d <= 0) d += 24; minsToOpen = Math.round(d * 60); }
      return { ...s, open, pkOpen, pkClose, minsToClose, minsToOpen };
    });
    const on = list.filter(x => x.open), ldn = on.some(x => x.key === 'ldn'), ny = on.some(x => x.key === 'ny');
    let activity, level;
    if (ldn && ny) { activity = 'London + New York overlap — highest volume & volatility'; level = 3; }
    else if (ny) { activity = 'New York session — high activity'; level = 2; }
    else if (ldn) { activity = 'London session — high activity'; level = 2; }
    else if (on.length) { activity = 'Asian / Pacific session — quieter, smaller moves'; level = 1; }
    else { activity = 'Between sessions — thin market'; level = 0; }
    const next = list.filter(x => !x.open).sort((a, b) => a.minsToOpen - b.minsToOpen)[0] || null;
    return { list, on: on.map(x => x.name), activity, level, next };
  }

  /* ---------- SCALP analyzer: 1m / 3m / 5m, micro levels, 2–30 minute trades ---------- */
  const SCALP_W = { '1m': 0.3, '3m': 0.35, '5m': 0.35 }, SCALP_ROUND = { XAU: 5, XAG: 0.05 };
  function vol1m(S) { const c = S.c, n = c.length; let v = NaN; for (let i = Math.max(1, n - 240); i < n; i++) { const r = Math.log(c[i] / c[i - 1]); if (!isNum(r)) continue; v = isNum(v) ? 0.94 * v + 0.06 * r * r : r * r; } return Math.sqrt(v); }
  function scalpZones(tfs, price, sym, a, book) {
    const tol = 0.25 * a, cand = [], add = (p, w, src) => { if (isNum(p) && Math.abs(p - price) / price < 0.012) cand.push({ p, w, src }); };
    for (const [tf, w] of [['1m', 1], ['3m', 1.5], ['5m', 2]]) { const S = tfs[tf]; if (!S) continue; for (const x of S.sw.slice(-30)) add(x.price, w, `${tf} swing ${x.type === 'H' ? 'high' : 'low'}`); }
    const M = tfs['1m'], i = M.last; add(M.vwap.vwap[i], 2, 'VWAP'); add(M.vwap.up1[i], 1, 'VWAP +1σ'); add(M.vwap.lo1[i], 1, 'VWAP −1σ');
    const F = tfs['5m']; if (F) { const b = F.bars.slice(-13, -1); if (b.length) { add(Math.max(...b.map(x => x.h)), 1.5, '1h high'); add(Math.min(...b.map(x => x.l)), 1.5, '1h low'); } const day = Math.floor(Date.now() / 864e5) * 864e5, td = F.bars.filter(x => x.t >= day); if (td.length > 3) { add(Math.max(...td.map(x => x.h)), 1.8, "Today's high"); add(Math.min(...td.map(x => x.l)), 1.8, "Today's low"); } }
    const st = SCALP_ROUND[sym], base = Math.floor(price / st) * st; for (let k = -4; k <= 5; k++) add(base + k * st, 0.8, 'Round number');
    if (book && book.walls) for (const w of book.walls) add(w.price, 1.5 + Math.min(2, w.mult / 3), `Order-book ${w.side} wall`);
    cand.sort((x, y) => x.p - y.p); const zs = [];
    for (const c of cand) { const z = zs[zs.length - 1]; if (z && c.p - z.hi <= tol) { z.items.push(c); z.hi = Math.max(z.hi, c.p); } else zs.push({ lo: c.p, hi: c.p, items: [c] }); }
    const out = zs.map(z => { const w = z.items.reduce((s, x) => s + x.w, 0), mid = z.items.reduce((s, x) => s + x.p * x.w, 0) / w; return { mid, lo: z.lo, hi: z.hi, strength: w, stars: w < 2.5 ? 1 : w < 4 ? 2 : w < 6 ? 3 : w < 8 ? 4 : 5, sources: [...new Set(z.items.map(x => x.src))] }; }).filter(z => z.strength >= 1.8);
    return { support: out.filter(z => z.hi < price).sort((a, b) => b.mid - a.mid).slice(0, 4), resistance: out.filter(z => z.lo > price).sort((a, b) => a.mid - b.mid).slice(0, 4) };
  }
  function analyzeScalp(input) {
    const { sym, bars, price, book, news, marketOpen } = input, cfg = SYMBOL_CFG[sym], tfs = {};
    for (const tf of ['1m', '3m', '5m']) if (bars[tf] && bars[tf].length >= 120) tfs[tf] = computeTF(bars[tf], tf);
    if (!tfs['1m'] || !tfs['5m']) return { ok: false, reason: 'Scalp mode needs 1m and 5m candles from Binance (not available from this data source).' };
    const per = {}; let tot = 0, ws = 0;
    for (const tf in SCALP_W) { const S = tfs[tf]; if (!S) continue; const sc = scoreAt(S, S.last, true); if (!sc) continue; per[tf] = sc; tot += sc.score * SCALP_W[tf]; ws += SCALP_W[tf]; }
    const tech = ws ? tot / ws : 0, M = tfs['1m'];
    const flowWin = k => { let d = 0, v = 0; for (let i = M.last - k + 1; i <= M.last; i++) { d += M.delta[i]; v += M.v[i]; } return v ? d / v : 0; };
    const f5 = M.hasFlow ? flowWin(5) : 0, f15 = M.hasFlow ? flowWin(15) : 0;
    const flow = { available: M.hasFlow, buy5: 50 * (1 + f5), buy15: 50 * (1 + f15), book: book ? book.imbalance : null, rvol: M.v[M.last] / M.volSma[M.last] };
    const flowScore = M.hasFlow ? clamp(f15 * 4) * 0.6 + clamp(f5 * 4) * 0.4 : 0;
    const composite = M.hasFlow ? tech * 0.75 + flowScore * 0.2 + (book ? clamp(book.imbalance * 2) * 0.05 : 0) : tech;
    const signs = Object.values(per).map(x => Math.sign(x.score)), alignment = signs.length ? Math.abs(signs.reduce((a, b) => a + b, 0)) / signs.length : 0;
    const agree = Object.values(per).reduce((s, x) => s + x.agree, 0) / Math.max(1, Object.keys(per).length);
    const session = sessions();
    let confidence = clamp(0.5 * alignment + 0.3 * agree + 0.2 * Math.min(1, Math.abs(composite) * 2.5), 0, 1);
    if (session.level <= 1) confidence *= 0.8; if (marketOpen === false) confidence *= 0.6;
    const a = tfs['3m'] ? tfs['3m'].atr[tfs['3m'].last] : tfs['5m'].atr[tfs['5m'].last] * 0.75;
    const zones = scalpZones(tfs, price, sym, a, book), sig = vol1m(M);
    const mu = clamp(0.25 * composite * sig * Math.sqrt(15), -0.5 * sig * Math.sqrt(15), 0.5 * sig * Math.sqrt(15)) / 15;
    const reasons = [], plan = { state: 'WAIT', side: null, reasons, headline: 'WAIT — no scalp setup' };
    const res = { ok: true, sym, dp: cfg.dp, price, composite, confidence, alignment, per, flow, zones, session, atr: a, sigma: sig, plan, tfs, time: Date.now() };
    const soon = news && news.next ? (news.next.t - Date.now()) / 60e3 : null;
    if (news && news.lock && news.lock.active) { plan.state = 'NEWS LOCK'; plan.headline = `NEWS LOCK — ${news.lock.title}`; reasons.push('No scalps around high-impact news: spreads widen and stops slip.'); return res; }
    if (soon !== null && soon > 0 && soon <= 20) { plan.state = 'NEWS SOON'; plan.headline = `${news.next.title} in ${Math.ceil(soon)} min — no new scalps`; reasons.push('Wait for the release and the first 5–10 minutes.'); return res; }
    const side = composite >= 0.25 ? 'BUY' : composite <= -0.25 ? 'SELL' : null;
    if (!side) { reasons.push(`Scalp score ${fx(composite * 100, 0)} is inside the neutral band (±25): 1m/3m/5m disagree.`); return res; }
    const dir = side === 'BUY' ? 1 : -1, near = dir > 0 ? zones.support[0] : zones.resistance[0], opp = dir > 0 ? zones.resistance : zones.support;
    let entry, stop, trigger;
    if (near && Math.abs(price - (dir > 0 ? near.hi : near.lo)) <= 0.5 * a) { entry = price; stop = dir > 0 ? near.lo - 0.3 * a : near.hi + 0.3 * a; trigger = `Now — price at ${dir > 0 ? 'support' : 'resistance'} ${fx(near.lo, cfg.dp)}–${fx(near.hi, cfg.dp)}; confirm with a ${dir > 0 ? 'green' : 'red'} 1m candle`; }
    else if (opp[0] && Math.abs((dir > 0 ? opp[0].hi : opp[0].lo) - price) <= 1.2 * a) { entry = dir > 0 ? opp[0].hi + 0.1 * a : opp[0].lo - 0.1 * a; stop = entry - dir * 1.2 * a; trigger = `1m close ${dir > 0 ? 'above' : 'below'} ${fx(entry, cfg.dp)} (micro breakout)`; }
    else { entry = price; stop = price - dir * 1.2 * a; trigger = 'Momentum entry now — no nearby micro level'; }
    let d = Math.abs(entry - stop); if (d < 0.8 * a) d = 0.8 * a; if (d > 1.8 * a) d = 1.8 * a; stop = entry - dir * d;
    const tz = opp.filter(z => (dir > 0 ? z.lo - entry : entry - z.hi) >= 1.3 * d);
    const t1 = tz[0] ? (dir > 0 ? tz[0].lo : tz[0].hi) : entry + dir * 1.8 * d, t2 = tz[1] ? (dir > 0 ? tz[1].lo : tz[1].hi) : t1 + dir * d;
    const o = sideOdds(dir, entry, stop, t1, mu, sig); if (!o) { reasons.push('Could not price this scalp.'); return res; }
    const eta = etaMinutes(Math.abs(Math.log(t1 / entry)), dir * mu, sig), timeStop = Math.max(5, Math.min(45, Math.round((eta || 30) * 1.5)));
    const flowAgree = !M.hasFlow || (dir > 0 ? flow.buy15 >= 53 : flow.buy15 <= 47);
    /* V6 strict filters */
    const blocks = [];
    for (const tf of ['3m', '5m']) if (per[tf] && Math.sign(per[tf].score) !== dir) blocks.push(`${tf} points the other way`);
    if (bars['15m'] && bars['15m'].length >= 120) { try { const T15 = computeTF(bars['15m'], '15m'), s15 = scoreAt(T15, T15.last, false); if (s15 && Math.sign(s15.score) === -dir && Math.abs(s15.score) > 0.12) blocks.push(`15m trend is ${dir > 0 ? 'down' : 'up'} (${fx(s15.score * 100, 0)}) — scalping against it`); res.trend15 = s15 ? s15.score : null; } catch (e) { } }
    { const k = Math.max(0, M.last - 5), run = (M.c[M.last] - M.c[k]) * dir; if (run > 1.5 * a) blocks.push(`price already ran ${fx(run / a, 1)}× ATR in 5 min — late entry / chasing`); }
    if (session.level < 2) blocks.push(`${session.activity} — scalps only in London/New York`);
    if (marketOpen === false) blocks.push('spot market closed');
    Object.assign(plan, { side, entry, stop, t1, t2, rr: o.rr, pWin: o.pWin, ev: o.ev, eta, timeStop, trigger });
    reasons.push(`Scalp score ${fx(composite * 100, 0)}, confidence ${fx(confidence * 100, 0)}%, ${fx(o.pWin * 100, 0)}% target-before-stop (break-even ${fx(100 / (1 + o.rr), 0)}%).`);
    reasons.push(`Expected to reach T1 in ~${eta || '30+'} min. Time-stop: exit if not at target within ${timeStop} min.`);
    if (!flowAgree) reasons.push(`Order flow disagrees: only ${fx(flow.buy15, 0)}% buyers in last 15 min.`);
    for (const b of blocks) reasons.push('Blocked: ' + b + '.');
    if (confidence < 0.55) reasons.push(`Confidence ${fx(confidence * 100, 0)}% below 55%.`);
    if (confidence < 0.55 || o.ev < 0.18 || !flowAgree || blocks.length) { plan.state = 'WAIT'; plan.headline = `${side} lean — scalp not qualified${blocks.length ? ` (${blocks[0]})` : o.ev < 0.18 ? ` (edge ${fx(o.ev, 2)}R)` : ''}`; return res; }
    plan.state = `SCALP ${side}`; plan.headline = `SCALP ${side} — ${fx(o.pWin * 100, 0)}% success, edge +${fx(o.ev, 2)}R`;
    return res;
  }


  /* ---------- QUALITY SIGNALS (V8) — tested on real COMEX data (Dec 2026) ----------
     Setup: 1-hour HAMMER at the 24-hour low (BUY) / SHOOTING STAR at the 24-hour high (SELL), then the NEXT 1-hour candle must close
     in the trade direction (confirmation). Entry = close of the confirming candle. Stop = target = 1.5 × ATR(1h) of the pattern candle.
     Gold, 6 months: 32 trades, 62% hit target first, +0.26R average after spread (both halves of the period positive).
     Silver with the same rules: 26 trades, 50%, −0.05R → silver is shown for information only (no popup).
     Without the confirmation candle gold was 51 trades / 59% / +0.15R. Trend, dollar, session and round-number filters did not improve it. */
  /* V15 (9 Dec 2026) re-test with the app engine replayed on 6 months of COMEX 1h candles: the old TP1 (1R = 1.5 ATR ≈ $27) needed ~5–9 h and hit 58–62%.
     A nearer TP1 at 0.75R (≈ $20) hits 71–72% with a median of 3–4 h and the same average R; TP2 = 1.5R; hold max 12 h. Pattern & confirmed use this; 'failed' keeps 1R. */
  const Q_STATS = { // measured on 6 months of real COMEX 1-hour candles, spread included, stop = 1.5 ATR
    PIN: {
      /* V25 CORRECTION: re-test on Binance 1-minute data, 10 months (Feb–Dec 2026), entry at next open, SL beyond wick: 172 trades, TP 0.75R 51% (−0.14R), TP 1.5R 37% (−0.14R), all three thirds negative.
         The old 71–72% (6 months COMEX 1h bars) does not hold → below MIN_POP, ⭐ LONG is info only. 'failed' stage not re-tested → set neutral. */
      XAU: { pattern: { n: 172, win: 0.51, avgR: -0.14, medH: 4 }, confirmed: { n: 172, win: 0.51, avgR: -0.14, medH: 3 }, failed: { n: 0, win: 0.5, avgR: 0 }, failedHold: { n: 19, win: 0.42, avgR: -0.13 }, period: '10 mahine (1-minute re-test)' },
      XAG: { pattern: { n: 56, win: 0.55, avgR: 0.04 }, confirmed: { n: 26, win: 0.50, avgR: -0.05 }, failed: { n: 30, win: 0.67, avgR: 0.25 }, failedHold: { n: 30, win: 0.43, avgR: -0.23 }, period: '6 months' }
    }
  };
  function qEma(a, n) { const k = 2 / (n + 1), o = new Array(a.length); let p = a[0]; for (let i = 0; i < a.length; i++) { p = i ? p + (a[i] - p) * k : a[0]; o[i] = p; } return o; }
  function qPrep(bars1h, now) {
    const B = (bars1h || []).filter(b => b.t + 3600e3 <= now && isNum(b.c)); if (B.length < 230) return null;
    const O = B.map(b => b.o), H = B.map(b => b.h), L = B.map(b => b.l), C = B.map(b => b.c);
    const tr = C.map((c, k) => k ? Math.max(H[k] - L[k], Math.abs(H[k] - C[k - 1]), Math.abs(L[k] - C[k - 1])) : H[k] - L[k]);
    return { B, O, H, L, C, A: qEma(tr, 27), e50: qEma(C, 50), e200: qEma(C, 200), t50: qEma(C, 200), t200: qEma(C, 800), n: B.length };
  }
  function qPin(P, j) { // pattern check on closed 1h candle j → {d, wickX, level}
    const { O, H, L, C, A } = P, o = O[j], h = H[j], l = L[j], c = C[j], a = A[j], body = Math.abs(c - o), rng = h - l + 1e-9, lo = Math.min(o, c), hi = Math.max(o, c);
    const low24 = Math.min(...L.slice(j - 24, j)), high24 = Math.max(...H.slice(j - 24, j));
    if (lo - l >= 2 * body && h - hi <= 0.3 * rng && rng > 0.8 * a && Math.abs(l - low24) <= 0.5 * a) return { d: 1, wickX: (lo - l) / Math.max(body, 1e-9), level: low24, ext: l, a };
    if (h - hi >= 2 * body && lo - l <= 0.3 * rng && rng > 0.8 * a && Math.abs(h - high24) <= 0.5 * a) return { d: -1, wickX: (h - hi) / Math.max(body, 1e-9), level: high24, ext: h, a };
    return null;
  }
  function qualitySignals(inp) {
    const sym = inp.sym, now = inp.now || Date.now(), P = qPrep(inp.bars1h, now), step = sym === 'XAU' ? 50 : 0.5;
    const res = { ok: false, sym, signals: [], watch: null, failed: null, ctx: {}, stats: Q_STATS };
    if (!P) { res.reason = 'needs 230 closed 1-hour candles'; return res; }
    const { B, C, A, H, L, n } = P, i = n - 1; res.ok = true; res.barT = B[i].t; res.atr = A[i];
    const trend4 = P.t50[i] > P.t200[i] ? 1 : -1; res.ctx.trend4 = trend4;
    // dollar context
    const dx = (inp.dxy || []).filter(x => isNum(x.c)).sort((x, y) => x.t - y.t);
    if (dx.length > 100) {
      const at = t => { let r = null; for (let k = dx.length - 1; k >= 0; k--) if (dx[k].t <= t) { r = dx[k]; break; } return r && t - r.t < 90 * 60e3 ? r.c : null; };
      const t0 = dx[dx.length - 1].t, x0 = at(t0), x4 = at(t0 - 4 * 3600e3), x24 = at(t0 - 24 * 3600e3), ch = [];
      for (let t = dx[0].t + 4 * 3600e3; t <= t0; t += 3600e3) { const u = at(t), v = at(t - 4 * 3600e3); if (u && v) ch.push(u / v - 1); }
      if (x0 && x4 && ch.length > 20) { const m = ch.reduce((s, x) => s + x, 0) / ch.length, sd = Math.sqrt(ch.reduce((s, x) => s + (x - m) ** 2, 0) / ch.length); res.ctx.dxy4h = (x0 / x4 - 1) * 100; res.ctx.dxyZ = sd ? (x0 / x4 - 1) / sd : 0; }
      if (x0 && x24) res.ctx.dxy24h = (x0 / x24 - 1) * 100;
    }
    const checks = (pin, confirmed, confText) => {
      const d = pin.d, ss = sessions(now), near = Math.abs(pin.ext - Math.round(pin.ext / step) * step) <= 0.5 * pin.a;
      const dz = res.ctx.dxyZ, dxAgainst = isNum(dz) && Math.abs(dz) >= 1 && (dz > 0) === (d > 0);
      return [
        { k: 'pattern', req: true, ok: true, t: `${d > 0 ? 'Hammer' : 'Shooting star'}: wick ${fx(pin.wickX, 1)}× the body — sellers/buyers were rejected` },
        { k: 'level', req: true, ok: true, t: `At the 24-hour ${d > 0 ? 'low' : 'high'} ${fx(pin.level, sym === 'XAG' ? 3 : 2)} (where stop and take-profit orders sit)` },
        { k: 'confirm', req: true, ok: confirmed, pending: confirmed === null, t: confText },
        { k: 'trend', req: false, ok: trend4 === d, t: `Bigger trend (≈4h): ${trend4 > 0 ? 'UP' : 'DOWN'}${trend4 === d ? ' — same direction' : ' — this is a counter-trend bounce (still valid in the test)'}` },
        { k: 'dollar', req: false, ok: isNum(dz) ? !dxAgainst : false, t: isNum(dz) ? `Dollar last 4h ${res.ctx.dxy4h >= 0 ? '+' : ''}${fx(res.ctx.dxy4h, 2)}% — ${dxAgainst ? 'moving AGAINST this trade' : Math.abs(dz) >= 1 ? 'supports this trade' : 'calm'}` : 'Dollar data not loaded' },
        { k: 'session', req: false, ok: ss.level >= 2, t: `Session: ${ss.activity}` },
        { k: 'round', req: false, ok: near, t: near ? `Near round number ${fx(Math.round(pin.ext / step) * step, sym === 'XAG' ? 1 : 0)}` : 'Not at a round number' }
      ];
    };
    const ST = Q_STATS.PIN[sym], mkS = (k) => ({ ...ST[k], period: ST.period, stage: k });
    // STAGE 2/3 — the pattern was on the previous candle: the candle that just closed CONFIRMS or FAILS it (same signal key)
    const pp = qPin(P, i - 1);
    if (pp) {
      const d = pp.d, ok = (C[i] - C[i - 1]) * d > 0, a = pp.a, e = C[i];
      const confText = ok ? `Next 1h candle closed ${d > 0 ? 'higher' : 'lower'} (${fx(C[i - 1])} → ${fx(C[i])}) — CONFIRMED` : `Next 1h candle closed ${d > 0 ? 'lower' : 'higher'} (${fx(C[i - 1])} → ${fx(C[i])}) — confirmation failed → price pulled back (better entry)`;
      res.signals.push({ id: 'PIN', key: `${sym}:${B[i - 1].t}`, stage: ok ? 'CONFIRMED' : 'FAILED', sym, side: d > 0 ? 'BUY' : 'SELL', dir: d, name: d > 0 ? 'Hammer at 24-hour low' : 'Shooting star at 24-hour high', pinT: B[i - 1].t, barT: B[i].t,
        entry: e, stop: e - d * 1.5 * a, t1: e + d * (ok ? 1.125 : 1.5) * a, t2: e + d * (ok ? 2.25 : 2.5) * a, rr: ok ? 0.75 : 1, atr: a, holdH: ok ? 12 : 24, validUntil: B[i].t + 3600e3 + 2 * 3600e3, validMove: 0.5 * a,
        checks: checks(pp, ok, confText), stats: mkS(ok ? 'confirmed' : 'failed') });
    }
    // STAGE 1 — pattern on the candle that just closed: signal now, confirmation pending
    const pn = qPin(P, i);
    if (pn) {
      const d = pn.d, a = pn.a, e = C[i];
      res.signals.push({ id: 'PIN', key: `${sym}:${B[i].t}`, stage: 'PATTERN', sym, side: d > 0 ? 'BUY' : 'SELL', dir: d, name: d > 0 ? 'Hammer at 24-hour low' : 'Shooting star at 24-hour high', pinT: B[i].t, barT: B[i].t, confirmAt: B[i].t + 2 * 3600e3,
        entry: e, stop: e - d * 1.5 * a, t1: e + d * 1.125 * a, t2: e + d * 2.25 * a, rr: 0.75, atr: a, holdH: 12, validUntil: B[i].t + 2 * 3600e3, validMove: 0.5 * a,
        checks: checks(pn, null, `Confirmation pending — next 1h candle (closes ${new Date(B[i].t + 2 * 3600e3).toISOString().slice(11, 16)} UTC) must close ${d > 0 ? 'higher' : 'lower'}`), stats: mkS('pattern') });
      res.watch = res.signals[res.signals.length - 1];
    }
    res.ctx.pinCheck = pn ? 'Pattern on the last 1h candle — confirmation pending' : pp ? 'Previous pattern ' + ((C[i] - C[i - 1]) * pp.d > 0 ? 'confirmed' : 'failed') : 'No pattern at a 24h level on the last 1h candle';
    return res;
  }
  /* Day plan: levels, bias and the overnight move from 1-hour candles (times in PKT = UTC+5) */
  function dayPlan(inp) {
    const sym = inp.sym, now = inp.now || Date.now(), P = qPrep(inp.bars1h, now); if (!P) return null;
    const { B, H, L, C, A, n } = P, PK = 5 * 3600e3, dayStart = Math.floor((now + PK) / 864e5) * 864e5 - PK, i = n - 1, step = sym === 'XAU' ? 50 : 0.5;
    const ofDay = (s, e) => { const idx = B.map((b, k) => b.t >= s && b.t < e ? k : -1).filter(k => k >= 0); return idx.length ? { h: Math.max(...idx.map(k => H[k])), l: Math.min(...idx.map(k => L[k])) } : null; };
    let yd = ofDay(dayStart - 864e5, dayStart); if (!yd) yd = ofDay(dayStart - 3 * 864e5, dayStart); // weekend fallback
    const td = ofDay(dayStart, now), h24 = Math.max(...H.slice(i - 23, i + 1)), l24 = Math.min(...L.slice(i - 23, i + 1)), px = isNum(inp.price) ? inp.price : C[i];
    const rounds = []; const base = Math.floor(px / step) * step; for (let k = -2; k <= 3; k++) rounds.push(base + k * step);
    const asiaOpen = dayStart + 5 * 3600e3 - 3600e3; // ~04:00 PKT
    let k0 = B.findIndex(b => b.t >= asiaOpen); const ovn = k0 >= 0 ? px - B[k0].o : null;
    const trend4 = P.t50[i] > P.t200[i] ? 1 : -1, trend1 = P.e50[i] > P.e200[i] ? 1 : -1, wk = C[i] - C[Math.max(0, i - 120)];
    const dxy24 = inp.dxy24; let bias = 0, why = [];
    why.push(`≈4h trend ${trend4 > 0 ? 'UP' : 'DOWN'} (EMA200 vs EMA800 on 1h)`); why.push(`1h trend ${trend1 > 0 ? 'UP' : 'DOWN'}`); why.push(`Last 5 days ${wk >= 0 ? '+' : ''}${fx(wk, sym === 'XAG' ? 2 : 1)}`);
    if (isNum(dxy24)) why.push(`Dollar 24h ${dxy24 >= 0 ? '+' : ''}${fx(dxy24, 2)}% (${dxy24 > 0.15 ? 'stronger → headwind for gold' : dxy24 < -0.15 ? 'weaker → tailwind for gold' : 'flat'})`);
    const votes = trend4 + trend1 + Math.sign(wk) + (isNum(dxy24) ? (dxy24 > 0.15 ? -1 : dxy24 < -0.15 ? 1 : 0) : 0);
    bias = votes >= 3 ? 1 : votes <= -3 ? -1 : 0;
    return { sym, at: now, price: px, atr1h: A[i], bias, biasWhy: why, yHigh: yd && yd.h, yLow: yd && yd.l, tHigh: td && td.h, tLow: td && td.l, h24, l24, rounds, overnight: ovn };
  }

  /* ================= V11: MARKET NARRATOR — level map, market state, scenarios, trend-zone scalps =================
     Zone scalp tested on 49 days of real COMEX 5-minute data (spread $0.60 incl.): rejection candle at a volume-profile level
     (POH/POL/POC/VAH/VAL of the previous day) IN the direction of the bigger trend → 90 trades (~1.8/day):
     $10 target hit first 51% · $15 target 44% (+0.14R avg, both halves positive) · $20 target 36%.
     The same rejection AGAINST the trend lost (−0.14R) and breakouts through levels lost (−0.08 to −0.33R) → shown as information only. */
  /* V11.2: final numbers measured with the app's own engine, 30-min repeat gap per level (51 weekdays): 71 trades, +$10 first 55%, +$15 first 45% (+0.17R).
     V11.1 re-test (4 Dec): splitting by how far the wick went THROUGH the level.
     Gold, with trend, wick ≤ $1 beyond the level (no 'sweep'): 71 trades, +$10 first 55% (+0.14R), +$15 first 48% (+0.22R), both halves positive.
     Gold, deep sweep (> $1 through the level): 31 trades, 42% / 35%, negative → information only.
     Silver (same rules, scaled): 83 trades, 46% / 37%, negative in every variant tested → information only. */
  /* V14 re-test (8 Dec 2026, latest 49 weekdays of COMEX 5-min, spread $0.60): with-trend clean rejections = 64 trades, 48% @+$10, 44% @+$15 (+0.18R).
     Skipping LATE entries (close already > $25 beyond the 2-hour low/high in the trade direction, e.g. BUY at the top of a rally) → 60 trades, 52% @+$10, 47% @+$15, +0.26R; the 4 skipped all lost.
     Management: at +$8 move stop to entry+$0.5 → full-stop losses fall from 56% to 44% with the same average R. */
  const Z_STATS = { withTrend: { n: 60, t10: 0.52, t15: 0.47, avgR10: 0.12, avgR15: 0.26, fullLoss: 0.44, period: '49 weekdays (Oct–Dec 2026)' }, late: { n: 4, t15: 0, avgR15: -1.08 }, sweep: { n: 31, t10: 0.42, t15: 0.35, avgR15: -0.08 }, silver: { n: 83, t10: 0.46, t15: 0.37, avgR15: -0.05 }, against: { n: 95, t15: 0.35, avgR15: -0.14 }, period: '49 days' };
  const PKO = 5 * 3600e3, pkDay = t => Math.floor((t + PKO) / 864e5);
  function volumeProfile(bars, step) {
    const bins = new Map(); let tot = 0;
    for (const b of bars) { const k = Math.round(b.c / step) * step, v = b.v || 1; bins.set(k, (bins.get(k) || 0) + v); tot += v; }
    const ks = [...bins.keys()].sort((a, b) => a - b), vs = ks.map(k => bins.get(k)); if (!ks.length) return null;
    let i = vs.indexOf(Math.max(...vs)), a = i, b = i, sum = vs[i];
    while (sum < 0.7 * tot && (a > 0 || b < ks.length - 1)) { if (b < ks.length - 1 && (a === 0 || vs[b + 1] >= vs[a - 1])) sum += vs[++b]; else sum += vs[--a]; }
    return { poc: ks[i], vah: ks[b], val: ks[a] };
  }
  function levelMap(inp) {
    const sym = inp.sym, now = inp.now || Date.now(), b5 = (inp.bars5 || []).filter(b => b.t + 300e3 <= now), step = sym === 'XAU' ? 1 : 0.02, rn = sym === 'XAU' ? 50 : 0.5;
    const today = pkDay(now); let prev = null;
    for (let d = today - 1; d >= today - 4 && !prev; d--) { const xs = b5.filter(b => pkDay(b.t) === d); if (xs.length > 100) prev = xs; }
    if (!prev) return null;
    const H = Math.max(...prev.map(b => b.h)), L = Math.min(...prev.map(b => b.l)), Cc = prev[prev.length - 1].c, P = (H + L + Cc) / 3, vp = volumeProfile(prev, step);
    const td = b5.filter(b => pkDay(b.t) === today), tvp = td.length > 24 ? volumeProfile(td, step) : null;
    const lv = [
      { n: 'POH (yesterday high)', k: 'POH', p: H, vp: true }, { n: 'POL (yesterday low)', k: 'POL', p: L, vp: true },
      { n: 'POC (yesterday most traded)', k: 'POC', p: vp.poc, vp: true }, { n: 'VAH (value area high)', k: 'VAH', p: vp.vah, vp: true }, { n: 'VAL (value area low)', k: 'VAL', p: vp.val, vp: true },
      { n: 'Pivot', k: 'P', p: P }, { n: 'R1', k: 'R1', p: 2 * P - L }, { n: 'S1', k: 'S1', p: 2 * P - H }, { n: 'R2', k: 'R2', p: P + (H - L) }, { n: 'S2', k: 'S2', p: P - (H - L) },
      { n: 'R3', k: 'R3', p: H + 2 * (P - L) }, { n: 'S3', k: 'S3', p: L - 2 * (H - P) }, { n: 'R4', k: 'R4', p: H + 3 * (P - L) }, { n: 'S4', k: 'S4', p: L - 3 * (H - P) }
    ];
    if (tvp) lv.push({ n: "Today's POC (developing)", k: 'tPOC', p: tvp.poc });
    const px = isNum(inp.price) ? inp.price : b5[b5.length - 1].c; for (let k = -2; k <= 2; k++) lv.push({ n: 'Round number', k: 'RN', p: Math.round(px / rn) * rn + k * rn });
    lv.sort((a, b) => a.p - b.p);
    return { sym, levels: lv, prevH: H, prevL: L, prevC: Cc, P, poc: vp.poc, vah: vp.vah, val: vp.val, todayH: td.length ? Math.max(...td.map(b => b.h)) : null, todayL: td.length ? Math.min(...td.map(b => b.l)) : null };
  }
  function atrOf(B, n = 14) { if (!B || B.length < n + 2) return null; let a = 0; for (let i = B.length - n; i < B.length; i++) a += Math.max(B[i].h - B[i].l, Math.abs(B[i].h - B[i - 1].c), Math.abs(B[i].l - B[i - 1].c)); return a / n; }
  function marketState(inp) {
    const now = inp.now || Date.now(), sym = inp.sym, dp = sym === 'XAG' ? 3 : 2;
    const B5 = (inp.bars5 || []).filter(b => b.t + 300e3 <= now), B15 = (inp.bars15 || []).filter(b => b.t + 900e3 <= now), B1 = (inp.bars1h || []).filter(b => b.t + 3600e3 <= now);
    if (B5.length < 30 || B15.length < 30 || B1.length < 90) return null;
    const px = isNum(inp.price) ? inp.price : B5[B5.length - 1].c, a5 = atrOf(B5), a15 = atrOf(B15), a1 = atrOf(B1);
    const c1 = B1.map(b => b.c), e20 = qEma(c1, 20), e80 = qEma(c1, 80), tr = e20[e20.length - 1] > e80[e80.length - 1] ? 1 : -1;
    const slope = (e20[e20.length - 1] - e20[e20.length - 6]) / a1;
    const look = B15.slice(-17, -1), rH = Math.max(...look.map(b => b.h)), rL = Math.min(...look.map(b => b.l)), last15 = B15[B15.length - 1];
    const width = rH - rL, ranging = width < 2.2 * a1;
    let breakout = null; if (last15.c > rH + 0.2 * a15) breakout = { dir: 1, level: rH }; else if (last15.c < rL - 0.2 * a15) breakout = { dir: -1, level: rL };
    const d15 = px - B5[Math.max(0, B5.length - 3)].o, d60 = px - B5[Math.max(0, B5.length - 12)].o;
    const burst = Math.abs(d15) > 1.6 * a15 ? Math.sign(d15) : Math.abs(d60) > 1.8 * a1 ? Math.sign(d60) : 0;
    let regime, txt;
    if (breakout) { regime = breakout.dir > 0 ? 'BREAKOUT_UP' : 'BREAKOUT_DOWN'; txt = `BREAKOUT ${breakout.dir > 0 ? 'UP' : 'DOWN'} — 15m candle closed ${breakout.dir > 0 ? 'above' : 'below'} the 4-hour range ${breakout.dir > 0 ? 'high' : 'low'} ${fx(breakout.level, dp)}`; }
    else if (burst) { regime = burst > 0 ? 'TEZI' : 'MANDI'; txt = `${burst > 0 ? 'TEZI (strong buying)' : 'MANDI (strong selling)'} — ${d15 >= 0 ? '+' : ''}${fx(d15, dp)} in 15 min, ${d60 >= 0 ? '+' : ''}${fx(d60, dp)} in 1 hour`; }
    else if (ranging) { regime = 'RANGE'; txt = `CONSOLIDATION — sideways between ${fx(rL, dp)} and ${fx(rH, dp)} for 4 hours (width ${fx(width, dp)})`; }
    else { regime = tr > 0 ? 'TREND_UP' : 'TREND_DOWN'; txt = `TRENDING ${tr > 0 ? 'UP' : 'DOWN'} — price ${tr > 0 ? 'above' : 'below'} the 1h averages${Math.abs(slope) > 0.3 ? ', moving steadily' : ', slowly'}`; }
    return { sym, at: now, price: px, trend: tr, slope, regime, txt, rangeH: rH, rangeL: rL, ranging, breakout, burst, d15, d60, atr5: a5, atr15: a15, atr1h: a1,
      exp1h: { lo: px - a1, hi: px + a1 }, exp4h: { lo: px - 2 * a1, hi: px + 2 * a1 } };
  }
  function clusterLevels(lv, tol) { const out = []; for (const l of lv) { const c = out[out.length - 1]; if (c && l.p - c.hi <= tol) { c.hi = l.p; c.names.push(l.k); c.vp = c.vp || l.vp; } else out.push({ lo: l.p, hi: l.p, names: [l.k], vp: !!l.vp }); } return out.map(c => ({ ...c, mid: (c.lo + c.hi) / 2 })); }
  function scenarios(map, ms, sym) {
    if (!map || !ms) return null; const px = ms.price, dp = sym === 'XAG' ? 3 : 2, tol = sym === 'XAU' ? 4 : 0.06, gap = sym === 'XAU' ? 8 : 0.12, buf = sym === 'XAU' ? 4 : 0.06;
    const cl = clusterLevels(map.levels.filter(l => l.k !== 'RN' || true), tol);
    const above = cl.filter(c => c.lo > px + 1e-9 && c.lo - px >= 0).sort((a, b) => a.lo - b.lo), below = cl.filter(c => c.hi < px).sort((a, b) => b.hi - a.hi);
    const R = above[0], R2 = above.find(c => c.lo - (R ? R.hi : px) >= gap), S = below[0], S2 = below.find(c => (S ? S.lo : px) - c.hi >= gap);
    const z = c => `${fx(c.lo, dp)}${c.hi - c.lo > 0.01 ? '–' + fx(c.hi, dp) : ''} (${c.names.join('/')})`, out = [];
    if (R) {
      out.push({ side: 'SELL', type: 'rejection', zone: R, text: `SELL if a strong rejection candle forms at ${z(R)}`, sl: R.hi + buf, t1: S ? S.hi : px - 10, t2: S2 ? S2.hi : null, prefer: ms.trend < 0 });
      out.push({ side: 'BUY', type: 'breakout', zone: R, text: `BUY only if a 15m candle closes ABOVE ${fx(R.hi, dp)} with momentum`, sl: R.lo - buf, t1: R2 ? R2.lo : R.hi + 10, t2: R2 && above[above.indexOf(R2) + 1] ? above[above.indexOf(R2) + 1].lo : null, prefer: ms.trend > 0 });
    }
    if (S) {
      out.push({ side: 'BUY', type: 'rejection', zone: S, text: `BUY if a strong bullish rejection candle forms at ${z(S)}`, sl: S.lo - buf, t1: R ? R.lo : px + 10, t2: R2 ? R2.lo : null, prefer: ms.trend > 0 });
      out.push({ side: 'SELL', type: 'breakdown', zone: S, text: `SELL only if a 15m candle closes BELOW ${fx(S.lo, dp)} with momentum`, sl: S.hi + buf, t1: S2 ? S2.hi : S.lo - 10, t2: S2 && below[below.indexOf(S2) + 1] ? below[below.indexOf(S2) + 1].hi : null, prefer: ms.trend < 0 });
    }
    return { R, S, R2, S2, list: out, between: R && S ? `Price ${fx(px, dp)} is between support ${z(S)} and resistance ${z(R)}` : '' };
  }
  function zoneScalp(inp) { // last CLOSED 5m candle: rejection at a volume-profile level
    const now = inp.now || Date.now(), sym = inp.sym, map = inp.map, ms = inp.ms; if (!map || !ms) return null;
    const B5 = (inp.bars5 || []).filter(b => b.t + 300e3 <= now); if (B5.length < 5) return null;
    const b = B5[B5.length - 1], rng = b.h - b.l + 1e-9, k = sym === 'XAU' ? 1 : 0.012, dp = sym === 'XAG' ? 3 : 2;
    const touch = 1 * k, deep = 6 * k, close = 2 * k, slMin = 8 * k, slMax = 14 * k;
    for (const l of map.levels.filter(x => x.vp)) {
      const x = l.p; let d = 0, sl = 0;
      if (b.l <= x + touch && b.l >= x - deep && b.c >= x + close && b.c > b.o && (Math.min(b.o, b.c) - b.l) >= 0.4 * rng) { d = 1; sl = b.c - Math.min(b.l, x) + 2 * k; }
      else if (b.h >= x - touch && b.h <= x + deep && b.c <= x - close && b.c < b.o && (b.h - Math.max(b.o, b.c)) >= 0.4 * rng) { d = -1; sl = Math.max(b.h, x) - b.c + 2 * k; }
      if (!d) continue; sl = Math.max(sl, slMin); if (sl > slMax) continue;
      const pen = d > 0 ? x - b.l : b.h - x, sweep = pen > 1 * k, withT = ms.trend === d, e = b.c, nxt = d > 0 ? map.levels.filter(y => y.p > e + 10 * k).sort((p, q) => p.p - q.p)[0] : map.levels.filter(y => y.p < e - 10 * k).sort((p, q) => q.p - p.p)[0];
      const win = B5.slice(-25), extFrom = d > 0 ? Math.min(...win.map(q => q.l)) : Math.max(...win.map(q => q.h)), ext = (b.c - extFrom) * d, late = ext > 25 * k;
      const tested = withT && !sweep && !late && sym === 'XAU';
      return { id: 'ZONE', key: `${sym}:Z:${b.t}`, sym, side: d > 0 ? 'BUY' : 'SELL', dir: d, level: l, withTrend: withT, sweep, pen, late, ext, tested, barT: b.t, entry: e, stop: e - d * sl, sl,
        t1: e + d * 10 * k, t2: e + d * 15 * k, t3: e + d * 20 * k, next: nxt || null, validUntil: b.t + 300e3 + 15 * 60e3, validMove: 3 * k, zoneLo: d > 0 ? e - 1.5 * k : e - 0.5 * k, zoneHi: d > 0 ? e + 0.5 * k : e + 1.5 * k, be: 8 * k,
        why: [`5-min candle ${d > 0 ? 'rejected the low' : 'rejected the high'} at ${l.n} ${fx(x, dp)} — long ${d > 0 ? 'lower' : 'upper'} wick, closed ${d > 0 ? 'up' : 'down'}`,
          `Bigger trend (1h EMA20 vs EMA80): ${ms.trend > 0 ? 'UP' : 'DOWN'} → ${withT ? 'trade is WITH the trend' : 'trade is AGAINST the trend (tested: loses — information only)'}`,
          `Wick ${pen > 0 ? fx(pen, dp) + ' level ke paar gayi' : 'level tak'} → ${sweep ? 'deep SWEEP (tested weaker: 42%)' : 'clean rejection (tested best)'}`,
          late ? `LATE: price pehle hi 2 ghante ke ${d > 0 ? 'low' : 'high'} se ${fx(ext, dp)} ${d > 0 ? 'upar' : 'neeche'} hai (> $25) — rally ke aakhir mein entry (test: 4/4 loss)` : `Entry late nahi: 2 ghante ke ${d > 0 ? 'low' : 'high'} se sirf ${fx(ext, dp)}`,
          `Market now: ${ms.txt}`], stats: sym === 'XAG' ? Z_STATS.silver : !withT ? Z_STATS.against : sweep ? Z_STATS.sweep : late ? Z_STATS.late : Z_STATS.withTrend };
    }
    return null;
  }

  /* V14 BIG MOVE (gold only). Test: latest 49 weekdays COMEX 5-min, spread $0.60, entries/exits checked candle by candle (stop first if both in one candle).
     Trigger: a CLOSED 5-min candle ends >= $15 away from the close 15 minutes earlier (a fast impulse).
     Do NOT chase. Limit order at a 50% pullback of the impulse, stop at the 80% pullback (min $4), target = same distance (1R), order valid 30 min, close after 4 h.
     Result: 75 trades, 73% hit target first, +0.38R after spread; both halves of the period alike (+0.37 / +0.39R). 1–2 per day.
     Split by the 1h trend (EMA20 vs EMA80): with the trend 36 trades 83% (+0.58R), against it 39 trades 64% (+0.20R) — both positive, with-trend clearly better.
     Chasing the move at market lost in every variant tested; a 45% pullback was weaker (62%). */
  /* V21 CANCEL RULE (11 Dec, both sources: COMEX 61 days + Binance XAUUSDT 76 days): if a CLOSED 5-min candle ends beyond the impulse extreme
     BEFORE the limit fills, cancel the order (the move ran on; a later deep fill was the weak part). Result per source: COMEX 63 trades 74.6% (+0.41R),
     Binance 66 trades 72.7% (+0.38R), both halves positive. With the 1h trend 81.5% / 69.4%, against it 69.4% / 76.7% → both sides >= 70% combined.
     Re-anchoring the limit to the new extreme was worse (64%); a 'continuation' entry instead of the pullback was break-even (51–55%). */
  /* V22 CORRECTION (11 Dec): all earlier big-move stats (V14–V21, 71–78%) were inflated. ~60% of the 'wins' hit TP inside the SAME 5-min candle that filled
     the limit — on 5-min bars the order (TP before or after the fill) is unknown, and the bar usually printed the TP side BEFORE coming down to the fill.
     Re-test on Binance XAUUSDT 1-MINUTE bars (79 days, TP not counted inside the fill minute): 69 trades 55% (+0.02R) = break-even.
     With the 1h trend 51%, against 59%. Other retrace/stop/TP variants also ~break-even. So: big move is NOT a tested edge; shown as info only. */
  const BIG_STATS = { withTrend: { n: 37, win: 0.51, avgR: -0.05 }, against: { n: 32, win: 0.59, avgR: 0.11 }, n: 69, win: 0.55, avgR: 0.02, period: 'Binance 1-minute data 79 din (re-test 11 Dec, sahi tareeqe se)', trigger: 15, retr: 0.5, stopAt: 0.8, waitMin: 30, holdH: 4 };
  function bigCancel(z, bars5, now) { // true when a closed 5m candle after the signal candle closed beyond the impulse extreme
    return (bars5 || []).some(b => b.t > z.barT && b.t + 300e3 <= (now || Date.now()) && (b.c - z.ext) * z.dir > 0); }
  function bigMove(inp) {
    const now = inp.now || Date.now(), sym = inp.sym; if (sym !== 'XAU') return null;
    const B5 = (inp.bars5 || []).filter(b => b.t + 300e3 <= now); if (B5.length < 6) return null;
    const b = B5[B5.length - 1]; if (now - (b.t + 300e3) > 5 * 60e3) return null;
    const i0 = B5.findIndex(x => x.t === b.t - 15 * 60e3); if (i0 < 0) return null;
    const mv = b.c - B5[i0].c; if (Math.abs(mv) < BIG_STATS.trigger) return null;
    const d = Math.sign(mv), win = B5.slice(i0), start = d > 0 ? Math.min(...win.map(x => x.l)) : Math.max(...win.map(x => x.h)), ext = d > 0 ? b.h : b.l, size = Math.abs(ext - start);
    const entry = ext - d * BIG_STATS.retr * size, sl = Math.max((BIG_STATS.stopAt - BIG_STATS.retr) * size, 4), stop = entry - d * sl, tp = entry + d * sl;
    return { key: `${sym}:BIG:${b.t}`, sym, dir: d, side: d > 0 ? 'BUY' : 'SELL', move: mv, start, ext, size, entry, stop, sl, tp, barT: b.t,
      zoneLo: entry - 1, zoneHi: entry + 1, validUntil: b.t + 300e3 + BIG_STATS.waitMin * 60e3, holdUntil: null, stats: BIG_STATS };
  }

  /* V23 🟣 SCALP15 (gold, NY only). Test (11 Dec): Binance XAUUSDT, 15-min candles, every trade resolved on 1-MINUTE bars, entry = next open, spread $0.60.
     Rule: 1h trend (EMA80 vs EMA320 on 15m = EMA20/80 on 1h) UP, EMA9 > EMA21, the closed 15m candle touched EMA21 and closed above EMA9 → BUY (mirror for SELL).
     Only 08:00–16:00 New York time on weekdays (≈18:00–02:00 PKT in winter). SL $10, TP $15, max 3 h.
     9 months: Feb–Sep (not used to find it) 256 trades 48% +0.08R; Sep–Dec 78 trades 49% +0.14R. COMEX Sep–Dec (other feed) 60 trades +0.19R. Other sessions ≈ 0.
     THIN edge (≈ +$0.7–1.4 per trade per oz) — shown in its own colour as 'test mode', never as a 70% signal. Untested 15m alternatives (broker-style level rejection, engulfing, breakout, RSI2) lost. */
  /* V24 REGIME FILTER (ADX14 on 15m, framework 'market regime'): same 300 days, 1m-resolved. NY no filter 330 tr 47% +0.09R; NY ADX>25 87 tr 53% +0.25R
     (thirds +0.09/+0.27/+0.36); outside NY ADX>30 143 tr 50% +0.16R (+0.13/+0.23/+0.08); ADX<20 ≈ 0. Edge rises steadily with ADX (15→20→25→28),
     so it is not one lucky threshold. Rule: NY ADX>25, other sessions ADX>30. Slow market (low ADX) = NO scalp. Other framework engines tested the same way
     (M15 BOS, CHoCH, break-and-retest after BOS/CHoCH/range break, PDH/PDL sweep + M5 MSS, H4 alignment) were ≤ +0.05R or negative → info only. */
  /* V42 re-test (Binance 1m, 22 Feb – 28 Dec 2026, entry next 1m open, stop-first, $0.60): old rule 147 tr 48% +0.12R.
     NEW slope filter — the 1h trend line (EMA80 on 15m) must still be moving the trade's way (now vs 4 candles ago): removes the
     trades taken while the trend was rolling over. Robust for slope windows 2/4/8/16 and for both halves (train Feb–Jul / test Aug–Dec).
     Tier 1 (ADX > 25 NY / > 30 other) + slope: 131 tr 52% +0.21R (this JS engine, 500-bar window: 133 tr 52% +0.20R) (thirds +0.12/+0.14/+0.37; train +0.13, test +0.33), median 38 min.
     Tier 2 'halka' (ADX 20–25 NY / 25–30 other) + slope: 114 tr 49% +0.11R (JS engine 116 tr 47% +0.09R; thirds −0.28/+0.20/+0.34) → soft alert only, labelled.
     Same rule on 10/20/30-min candles failed out of sample → not used. */
  const SC_STATS = { n: 133, win: 0.52, avgR: 0.20, sl: 10, tp: 15, tp2: 30, tp2Win: 0.36, holdMin: 180, hold2Min: 360, ny: { n: 87, win: 0.53, avgR: 0.25 }, other: { n: 143, win: 0.50, avgR: 0.16 }, t2: { n: 116, win: 0.47, avgR: 0.09 }, period: 'Binance 10 mahine (Feb–Dec 2026), 1-minute se check, ADX + trend-slope filter' };
  const SC_STATS_OLD = { n: 232, win: 0.50, avgR: 0.17, sl: 10, tp: 15, tp2: 30, tp2Win: 0.36, holdMin: 180, hold2Min: 360, ny: { n: 87, win: 0.53, avgR: 0.25 }, other: { n: 143, win: 0.50, avgR: 0.16 }, period: 'Binance 10 mahine (Feb–Dec 2026), 1-minute se check, ADX filter' };
  let etFmt = null;
  function etParts(t) { try { etFmt = etFmt || new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23', weekday: 'short' }); const p = etFmt.formatToParts(new Date(t)); return { h: +p.find(x => x.type === 'hour').value, wd: p.find(x => x.type === 'weekday').value }; } catch { const d = new Date(t - 5 * 3600e3); return { h: d.getUTCHours(), wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] }; } }
  function scNyOpen(t) { const p = etParts(t); return p.h >= 8 && p.h < 16 && p.wd !== 'Sat' && p.wd !== 'Sun'; }
  function emaArr(x, k) { const a = 2 / (k + 1), o = [x[0]]; for (let i = 1; i < x.length; i++) o.push(o[i - 1] + (x[i] - o[i - 1]) * a); return o; }
  function adxArr(B, k) { const n = B.length, o = new Array(n).fill(0); if (n < k * 3) return o; let tr = 0, pd = 0, nd = 0, ax = 0; const a = 1 / k;
    for (let i = 1; i < n; i++) { const b = B[i], p = B[i - 1], up = b.h - p.h, dn = p.l - b.l, t = Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c));
      const pdm = up > dn && up > 0 ? up : 0, ndm = dn > up && dn > 0 ? dn : 0; tr += (t - tr) * a; pd += (pdm - pd) * a; nd += (ndm - nd) * a;
      const pdi = 100 * pd / (tr || 1e-9), ndi = 100 * nd / (tr || 1e-9), dx = 100 * Math.abs(pdi - ndi) / ((pdi + ndi) || 1e-9); ax += (dx - ax) * a; o[i] = ax; } return o; }
  function scalp15(inp) {
    const now = inp.now || Date.now(), sym = inp.sym; if (sym !== 'XAU') return null;
    const B = (inp.bars15 || []).filter(b => b.t + 900e3 <= now); if (B.length < 330) return null;
    const i = B.length - 1, b = B[i]; if (now - (b.t + 900e3) > 4 * 60e3) return null;
    const c = B.map(x => x.c), e80 = emaArr(c, 80), e320 = emaArr(c, 320), e9 = emaArr(c, 9), e21 = emaArr(c, 21), trd = Math.sign(e80[i] - e320[i]);
    const d = trd > 0 && e9[i] > e21[i] && b.l <= e21[i] && b.c > e9[i] ? 1 : trd < 0 && e9[i] < e21[i] && b.h >= e21[i] && b.c < e9[i] ? -1 : 0;
    const ny = scNyOpen(b.t), S = SC_STATS, adx = adxArr(B, 14)[i], adxMin = ny ? 25 : 30, strong = adx > adxMin, adxLo = adxMin - 5;
    const slope = e80[i] - e80[i - 4], slopeOk = d !== 0 && Math.sign(slope) === d; // V42: trend line still moving our way
    const tier = !d || !slopeOk ? 0 : strong ? 1 : adx > adxLo ? 2 : 0;
    return { key: `${sym}:SC:${b.t}`, sym, dir: d, side: d > 0 ? 'BUY' : d < 0 ? 'SELL' : null, ny, trend: trd, e9: e9[i], e21: e21[i], barT: b.t, entry: b.c, stop: b.c - d * S.sl, tp: b.c + d * S.tp,
      validUntil: b.t + 900e3 + 5 * 60e3, validMove: 2, holdMin: S.holdMin, stats: S, adx, adxMin, adxLo, strong, slope, slopeOk, tier, signal: tier > 0 };
  }
  /* V44 MARKET MODE — tested on Binance 15m/1m, 22 Feb – 28 Dec 2026 (weekdays).
     Big moves are NOT predicted by a squeeze: a tight 4h range is followed by a SMALL next 2h (P(big) 0–8%), wide → 40%. Gold's
     volatility clusters and follows the clock (NY 08–10 = 75% big-move rate). Model: median next-2h range by (ATR16 quintile × NY hour),
     fitted Feb–Jul, checked Aug–Dec: MAE $8.3 vs $10.9 flat, corr 0.51. Predicted ≥ $35 → 56% big move (next 2h range > $33);
     $25–35 → 35%; $15–25 → 10%; < $15 → 3%. Direction is NOT forecast.
     BREAKOUTS (15m close outside the last 4h range, n 1215): only 36% ran +$10 before closing back inside, 58% fell back.
     No volume (< 1× normal) 71% fell back; volume ≥ 2× 46% ran / 49% fell back; after a squeeze 72% fell back. Following or fading
     breakouts as trades lost after cost (fade after squeeze 75 tr +0.2R — too few). → used as info / warnings, not signals. */
  const VM = { edges: [6.01, 7.9, 10.03, 13.66], big: 33, tab: [[18,17,16,15,13,14,18,26,29,20,9,7,11,9,9,9,9,12,16,22,21,8,4,4],[19,21,19,18,16,17,25,34,36,28,17,12,13,14,14,11,11,16,20,32,29,23,17,17],[23,24,23,20,20,21,25,34,40,35,25,19,17,17,16,15,16,26,29,41,32,21,18,18],[27,27,30,29,24,28,37,41,45,39,28,20,18,20,22,23,23,28,31,41,33,27,23,24],[49,47,51,45,44,50,57,63,66,56,38,30,30,35,40,31,31,37,57,75,57,35,30,34]],
    pBig: p => p >= 35 ? 0.56 : p >= 25 ? 0.35 : p >= 15 ? 0.10 : 0.03, bo: { all: [1215, .36, .58], novol: [286, .21, .71], mid: [384, .34, .61], vol: [545, .46, .49], squeeze: [81, .14, .72] } };
  function etHour(t) { try { return +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)); } catch { return new Date(t - 5 * 3600e3).getUTCHours(); } }
  function volMode(B15, now) { const B = (B15 || []).filter(b => b.t + 900e3 <= (now || Date.now())); if (B.length < 40) return null;
    const last = B.slice(-16), atr = last.reduce((a, b) => a + (b.h - b.l), 0) / 16, q = VM.edges.filter(e => atr > e).length, hr = etHour(now || Date.now()), pred = VM.tab[q][hr], pBig = VM.pBig(pred);
    const r4 = Math.max(...last.map(b => b.h)) - Math.min(...last.map(b => b.l)), hist = [], n = B.length; for (let i = Math.max(16, n - 1920); i < n; i++) { let hi = -1e9, lo = 1e9; for (let j = i - 15; j <= i; j++) { hi = Math.max(hi, B[j].h); lo = Math.min(lo, B[j].l); } hist.push(hi - lo); }
    const pct = hist.filter(x => x < r4).length / (hist.length || 1), mode = pred >= 35 ? 'VOLATILE' : pred >= 25 ? 'ACTIVE' : pred >= 15 ? 'NORMAL' : 'QUIET';
    return { atr, q, hr, pred, pBig, mode, r4, pct, squeeze: pct < 0.25 }; }
  function breakoutRead(B15, now) { const B = (B15 || []).filter(b => b.t + 900e3 <= (now || Date.now())); const n = B.length; if (n < 120) return null; const b = B[n - 1];
    let hi = -1e9, lo = 1e9; for (let j = n - 17; j < n - 1; j++) { hi = Math.max(hi, B[j].h); lo = Math.min(lo, B[j].l); }
    const d = b.c > hi ? 1 : b.c < lo ? -1 : 0; if (!d) return null; let pd = B[n - 2], pdir = pd ? (pd.c > Math.max(...B.slice(n - 18, n - 2).map(x => x.h)) ? 1 : pd.c < Math.min(...B.slice(n - 18, n - 2).map(x => x.l)) ? -1 : 0) : 0; if (pdir === d) return null; // first close outside only
    const vs = B.slice(n - 97, n - 1).map(x => x.v || 0).sort((a, c) => a - c), med = vs[vs.length >> 1] || 0, vr = med ? (b.v || 0) / med : null, vm = volMode(B.slice(0, n - 1), b.t);
    const k = vm && vm.squeeze ? 'squeeze' : vr === null ? 'all' : vr < 1 ? 'novol' : vr < 2 ? 'mid' : 'vol', S = VM.bo[k];
    return { key: `BO:${b.t}`, t: b.t, dir: d, level: d > 0 ? hi : lo, close: b.c, vr, kind: k, n: S[0], run: S[1], fail: S[2] }; }
  root.MGE = { volMode, breakoutRead, VM, scalp15, SC_STATS, scNyOpen, adxArr, bigMove, bigCancel, BIG_STATS, levelMap, marketState, scenarios, zoneScalp, Z_STATS, qualitySignals, dayPlan, Q_STATS, sessions, analyzeScalp, sideOdds, tradeOdds, analyze, computeTF, scoreAt, buildZones, touchProb, etaMinutes, firstHitUp, selfTest, TF_MS, SYMBOL_CFG, fx, clamp };
})(typeof window !== 'undefined' ? window : globalThis);
