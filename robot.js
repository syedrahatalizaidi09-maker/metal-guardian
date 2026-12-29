/* Metal Guardian Pro V5 — Indicator library.
   Every function returns full-length arrays aligned to the input (NaN where not yet defined),
   so the engine can score any historical bar (used for live self-backtesting). */
(function (root) {
  'use strict';
  const N = NaN;
  const isNum = x => typeof x === 'number' && Number.isFinite(x);
  const arr = (n, v = N) => new Array(n).fill(v);

  function sma(src, n) {
    const out = arr(src.length); let sum = 0, cnt = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (!isNum(v)) { sum = 0; cnt = 0; continue; }
      sum += v; cnt++;
      if (cnt > n) { sum -= src[i - n]; cnt = n; }
      if (cnt === n) out[i] = sum / n;
    }
    return out;
  }
  function ema(src, n) {
    const out = arr(src.length), k = 2 / (n + 1); let prev = N, seed = 0, cnt = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]; if (!isNum(v)) continue;
      if (!isNum(prev)) { seed += v; cnt++; if (cnt === n) { prev = seed / n; out[i] = prev; } continue; }
      prev = prev + (v - prev) * k; out[i] = prev;
    }
    return out;
  }
  function rma(src, n) { // Wilder smoothing
    const out = arr(src.length); let prev = N, seed = 0, cnt = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]; if (!isNum(v)) continue;
      if (!isNum(prev)) { seed += v; cnt++; if (cnt === n) { prev = seed / n; out[i] = prev; } continue; }
      prev = (prev * (n - 1) + v) / n; out[i] = prev;
    }
    return out;
  }
  function wma(src, n) {
    const out = arr(src.length), den = n * (n + 1) / 2;
    for (let i = n - 1; i < src.length; i++) {
      let s = 0, ok = true;
      for (let j = 0; j < n; j++) { const v = src[i - j]; if (!isNum(v)) { ok = false; break; } s += v * (n - j); }
      if (ok) out[i] = s / den;
    }
    return out;
  }
  function hma(src, n) {
    const a = wma(src, Math.max(1, Math.round(n / 2))), b = wma(src, n);
    return wma(a.map((v, i) => 2 * v - b[i]), Math.max(1, Math.round(Math.sqrt(n))));
  }
  function stdev(src, n) {
    const out = arr(src.length);
    for (let i = n - 1; i < src.length; i++) {
      let s = 0, s2 = 0, ok = true;
      for (let j = i - n + 1; j <= i; j++) { const v = src[j]; if (!isNum(v)) { ok = false; break; } s += v; s2 += v * v; }
      if (ok) { const m = s / n; out[i] = Math.sqrt(Math.max(0, s2 / n - m * m)); }
    }
    return out;
  }
  function highest(src, n) { const out = arr(src.length); for (let i = n - 1; i < src.length; i++) { let m = -Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.max(m, src[j]); out[i] = m; } return out; }
  function lowest(src, n) { const out = arr(src.length); for (let i = n - 1; i < src.length; i++) { let m = Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.min(m, src[j]); out[i] = m; } return out; }
  function trueRange(h, l, c) { return h.map((hi, i) => i === 0 ? hi - l[i] : Math.max(hi - l[i], Math.abs(hi - c[i - 1]), Math.abs(l[i] - c[i - 1]))); }
  function atr(h, l, c, n = 14) { return rma(trueRange(h, l, c), n); }

  function rsi(c, n = 14) {
    const g = arr(c.length, 0), d = arr(c.length, 0);
    for (let i = 1; i < c.length; i++) { const ch = c[i] - c[i - 1]; g[i] = Math.max(ch, 0); d[i] = Math.max(-ch, 0); }
    g[0] = N; d[0] = N;
    const ag = rma(g, n), ad = rma(d, n);
    return ag.map((v, i) => !isNum(v) ? N : ad[i] === 0 ? 100 : 100 - 100 / (1 + v / ad[i]));
  }
  function macd(c, f = 12, s = 26, sig = 9) {
    const ef = ema(c, f), es = ema(c, s), m = ef.map((v, i) => v - es[i]);
    const signal = ema(m, sig); return { macd: m, signal, hist: m.map((v, i) => v - signal[i]) };
  }
  function stoch(h, l, c, k = 14, d = 3) {
    const hh = highest(h, k), ll = lowest(l, k);
    const kk = c.map((v, i) => hh[i] - ll[i] === 0 ? 50 : 100 * (v - ll[i]) / (hh[i] - ll[i]));
    const ks = sma(kk, d); return { k: ks, d: sma(ks, d) };
  }
  function stochRsi(c, n = 14, k = 3, d = 3) {
    const r = rsi(c, n), hh = highest(r, n), ll = lowest(r, n);
    const raw = r.map((v, i) => !isNum(hh[i]) ? N : hh[i] - ll[i] === 0 ? 50 : 100 * (v - ll[i]) / (hh[i] - ll[i]));
    const kk = sma(raw, k); return { k: kk, d: sma(kk, d) };
  }
  function adx(h, l, c, n = 14) {
    const len = c.length, pdm = arr(len, 0), mdm = arr(len, 0);
    for (let i = 1; i < len; i++) {
      const up = h[i] - h[i - 1], dn = l[i - 1] - l[i];
      pdm[i] = up > dn && up > 0 ? up : 0; mdm[i] = dn > up && dn > 0 ? dn : 0;
    }
    pdm[0] = N; mdm[0] = N;
    const tr = trueRange(h, l, c); tr[0] = N;
    const str = rma(tr, n), sp = rma(pdm, n), sm = rma(mdm, n);
    const plusDI = sp.map((v, i) => 100 * v / str[i]), minusDI = sm.map((v, i) => 100 * v / str[i]);
    const dx = plusDI.map((p, i) => { const s = p + minusDI[i]; return s === 0 ? 0 : 100 * Math.abs(p - minusDI[i]) / s; });
    return { plusDI, minusDI, adx: rma(dx, n) };
  }
  function bollinger(c, n = 20, k = 2) {
    const mid = sma(c, n), sd = stdev(c, n);
    const upper = mid.map((m, i) => m + k * sd[i]), lower = mid.map((m, i) => m - k * sd[i]);
    return { mid, upper, lower, width: mid.map((m, i) => (upper[i] - lower[i]) / m), pctB: c.map((v, i) => (v - lower[i]) / (upper[i] - lower[i])) };
  }
  function keltner(h, l, c, n = 20, mult = 1.5) {
    const mid = ema(c, n), a = atr(h, l, c, n);
    return { mid, upper: mid.map((m, i) => m + mult * a[i]), lower: mid.map((m, i) => m - mult * a[i]) };
  }
  function linregSeries(src, n) { // value of regression line at last point + slope
    const val = arr(src.length), slope = arr(src.length), r2 = arr(src.length);
    const sx = n * (n - 1) / 2, sxx = (n - 1) * n * (2 * n - 1) / 6;
    for (let i = n - 1; i < src.length; i++) {
      let sy = 0, sxy = 0, syy = 0, ok = true;
      for (let j = 0; j < n; j++) { const y = src[i - n + 1 + j]; if (!isNum(y)) { ok = false; break; } sy += y; sxy += j * y; syy += y * y; }
      if (!ok) continue;
      const den = n * sxx - sx * sx, b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
      slope[i] = b; val[i] = a + b * (n - 1);
      const ssTot = syy - sy * sy / n, ssRes = ssTot - b * (sxy - sx * sy / n);
      r2[i] = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;
    }
    return { val, slope, r2 };
  }
  function squeeze(h, l, c, n = 20) { // TTM / LazyBear squeeze momentum
    const bb = bollinger(c, n, 2), kc = keltner(h, l, c, n, 1.5);
    const on = c.map((_, i) => isNum(bb.upper[i]) && isNum(kc.upper[i]) ? (bb.upper[i] < kc.upper[i] && bb.lower[i] > kc.lower[i]) : null);
    const hh = highest(h, n), ll = lowest(l, n), m = sma(c, n);
    const base = c.map((v, i) => v - ((hh[i] + ll[i]) / 2 + m[i]) / 2);
    return { on, mom: linregSeries(base, n).val };
  }
  function supertrend(h, l, c, n = 10, mult = 3) {
    const a = atr(h, l, c, n), len = c.length, line = arr(len), dir = arr(len, 0);
    let fu = N, fl = N, d = 1;
    for (let i = 0; i < len; i++) {
      if (!isNum(a[i])) continue;
      const hl2 = (h[i] + l[i]) / 2, bu = hl2 + mult * a[i], bl = hl2 - mult * a[i];
      const pc = i > 0 ? c[i - 1] : c[i];
      fu = !isNum(fu) || bu < fu || pc > fu ? bu : fu;
      fl = !isNum(fl) || bl > fl || pc < fl ? bl : fl;
      if (d === 1 && c[i] < fl) d = -1; else if (d === -1 && c[i] > fu) d = 1;
      dir[i] = d; line[i] = d === 1 ? fl : fu;
    }
    return { line, dir };
  }
  function ichimoku(h, l, t = 9, k = 26, s = 52) {
    const mid = (n) => { const hh = highest(h, n), ll = lowest(l, n); return hh.map((v, i) => (v + ll[i]) / 2); };
    const tenkan = mid(t), kijun = mid(k), sb = mid(s), sa = tenkan.map((v, i) => (v + kijun[i]) / 2);
    // cloud for bar i is spans computed k bars earlier
    const len = h.length, spanA = arr(len), spanB = arr(len);
    for (let i = k; i < len; i++) { spanA[i] = sa[i - k]; spanB[i] = sb[i - k]; }
    return { tenkan, kijun, spanA, spanB };
  }
  function cci(h, l, c, n = 20) {
    const tp = c.map((v, i) => (h[i] + l[i] + v) / 3), m = sma(tp, n), out = arr(c.length);
    for (let i = n - 1; i < c.length; i++) { let md = 0; for (let j = i - n + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]); md /= n; out[i] = md === 0 ? 0 : (tp[i] - m[i]) / (0.015 * md); }
    return out;
  }
  function williamsR(h, l, c, n = 14) { const hh = highest(h, n), ll = lowest(l, n); return c.map((v, i) => hh[i] - ll[i] === 0 ? -50 : -100 * (hh[i] - v) / (hh[i] - ll[i])); }
  function roc(c, n = 10) { return c.map((v, i) => i >= n ? 100 * (v - c[i - n]) / c[i - n] : N); }
  function waveTrend(h, l, c, n1 = 10, n2 = 21) {
    const ap = c.map((v, i) => (h[i] + l[i] + v) / 3), esa = ema(ap, n1);
    const d = ema(ap.map((v, i) => Math.abs(v - esa[i])), n1);
    const ci = ap.map((v, i) => d[i] === 0 ? 0 : (v - esa[i]) / (0.015 * d[i]));
    const wt1 = ema(ci, n2); return { wt1, wt2: sma(wt1, 4) };
  }
  function obv(c, v) { const out = arr(c.length); let s = 0; for (let i = 0; i < c.length; i++) { if (i > 0) s += c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0; out[i] = s; } return out; }
  function mfi(h, l, c, v, n = 14) {
    const tp = c.map((x, i) => (h[i] + l[i] + x) / 3), out = arr(c.length);
    for (let i = n; i < c.length; i++) { let p = 0, q = 0; for (let j = i - n + 1; j <= i; j++) { const f = tp[j] * v[j]; if (tp[j] > tp[j - 1]) p += f; else if (tp[j] < tp[j - 1]) q += f; } out[i] = q === 0 ? 100 : 100 - 100 / (1 + p / q); }
    return out;
  }
  function cmf(h, l, c, v, n = 20) {
    const mfv = c.map((x, i) => h[i] === l[i] ? 0 : ((x - l[i]) - (h[i] - x)) / (h[i] - l[i]) * v[i]);
    const a = sma(mfv, n), b = sma(v, n); return a.map((x, i) => b[i] ? x / b[i] : 0);
  }
  function vwapDaily(bars) { // anchored to each UTC day, with 1σ/2σ bands
    const len = bars.length, vw = arr(len), up1 = arr(len), lo1 = arr(len), up2 = arr(len), lo2 = arr(len);
    let day = -1, pv = 0, vv = 0, p2v = 0;
    for (let i = 0; i < len; i++) {
      const b = bars[i], d = Math.floor(b.t / 86400000);
      if (d !== day) { day = d; pv = 0; vv = 0; p2v = 0; }
      const tp = (b.h + b.l + b.c) / 3, vol = b.v > 0 ? b.v : 1;
      pv += tp * vol; vv += vol; p2v += tp * tp * vol;
      const m = pv / vv, sd = Math.sqrt(Math.max(0, p2v / vv - m * m));
      vw[i] = m; up1[i] = m + sd; lo1[i] = m - sd; up2[i] = m + 2 * sd; lo2[i] = m - 2 * sd;
    }
    return { vwap: vw, up1, lo1, up2, lo2 };
  }
  function choppiness(h, l, c, n = 14) {
    const tr = trueRange(h, l, c), hh = highest(h, n), ll = lowest(l, n), out = arr(c.length);
    for (let i = n; i < c.length; i++) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += tr[j]; const r = hh[i] - ll[i]; out[i] = r > 0 ? 100 * Math.log10(s / r) / Math.log10(n) : 50; }
    return out;
  }
  function efficiencyRatio(c, n = 10) {
    return c.map((v, i) => { if (i < n) return N; let p = 0; for (let j = i - n + 1; j <= i; j++) p += Math.abs(c[j] - c[j - 1]); return p === 0 ? 0 : Math.abs(v - c[i - n]) / p; });
  }
  function donchian(h, l, n = 20) { return { upper: highest(h, n), lower: lowest(l, n) }; }

  /* ---- Structure ---- */
  function swings(h, l, left = 3, right = 3) {
    const out = [];
    for (let i = left; i < h.length - right; i++) {
      let isH = true, isL = true;
      for (let j = i - left; j <= i + right; j++) { if (j === i) continue; if (h[j] >= h[i]) isH = false; if (l[j] <= l[i]) isL = false; }
      if (isH) out.push({ i, type: 'H', price: h[i] });
      if (isL) out.push({ i, type: 'L', price: l[i] });
    }
    return out;
  }
  /* Market structure with BOS (continuation) and CHoCH (change of character) by close beyond last swing */
  function marketStructure(bars, sw) {
    let trend = 0, lastH = null, lastL = null; const events = [];
    const highs = sw.filter(s => s.type === 'H'), lows = sw.filter(s => s.type === 'L');
    let hi = 0, li = 0;
    for (let i = 0; i < bars.length; i++) {
      // pivots become known `right` bars later; swings list already confirmed — admit when index passed
      while (hi < highs.length && highs[hi].i + 3 <= i) { lastH = highs[hi]; hi++; }
      while (li < lows.length && lows[li].i + 3 <= i) { lastL = lows[li]; li++; }
      const c = bars[i].c;
      if (lastH && c > lastH.price && !lastH.broken) { lastH.broken = true; events.push({ i, kind: trend === -1 ? 'CHoCH' : 'BOS', dir: 1, level: lastH.price }); trend = 1; }
      if (lastL && c < lastL.price && !lastL.broken) { lastL.broken = true; events.push({ i, kind: trend === 1 ? 'CHoCH' : 'BOS', dir: -1, level: lastL.price }); trend = -1; }
    }
    // swing sequence label
    const lh = highs.slice(-2), ll = lows.slice(-2); let seq = 'mixed';
    if (lh.length === 2 && ll.length === 2) {
      if (lh[1].price > lh[0].price && ll[1].price > ll[0].price) seq = 'HH/HL';
      else if (lh[1].price < lh[0].price && ll[1].price < ll[0].price) seq = 'LH/LL';
    }
    return { trend, events, seq };
  }
  function fairValueGaps(bars, maxAge = 120) {
    const out = [], start = Math.max(2, bars.length - maxAge);
    for (let i = start; i < bars.length; i++) {
      const a = bars[i - 2], c = bars[i];
      if (c.l > a.h) out.push({ i, dir: 1, top: c.l, bottom: a.h });
      if (c.h < a.l) out.push({ i, dir: -1, top: a.l, bottom: c.h });
    }
    // drop filled gaps
    return out.filter(g => { for (let j = g.i + 1; j < bars.length; j++) { if (g.dir === 1 && bars[j].l <= g.bottom) return false; if (g.dir === -1 && bars[j].h >= g.top) return false; } return true; });
  }
  function volumeProfile(bars, bins = 48) {
    if (!bars.length) return null;
    const lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h)); if (hi <= lo) return null;
    const step = (hi - lo) / bins, vol = arr(bins, 0);
    for (const b of bars) {
      const v = b.v > 0 ? b.v : 1, a = Math.max(0, Math.floor((b.l - lo) / step)), z = Math.min(bins - 1, Math.floor((b.h - lo) / step));
      for (let k = a; k <= z; k++) vol[k] += v / (z - a + 1);
    }
    let poc = 0; for (let k = 1; k < bins; k++) if (vol[k] > vol[poc]) poc = k;
    const total = vol.reduce((s, x) => s + x, 0); let inside = vol[poc], lo_i = poc, hi_i = poc;
    while (inside < 0.7 * total && (lo_i > 0 || hi_i < bins - 1)) {
      const dn = lo_i > 0 ? vol[lo_i - 1] : -1, up = hi_i < bins - 1 ? vol[hi_i + 1] : -1;
      if (up >= dn) { hi_i++; inside += vol[hi_i]; } else { lo_i--; inside += vol[lo_i]; }
    }
    const mid = k => lo + (k + 0.5) * step;
    return { poc: mid(poc), vah: lo + (hi_i + 1) * step, val: lo + lo_i * step, bins: vol.map((v, k) => ({ price: mid(k), v })) };
  }
  /* Regular divergence between price swings and an oscillator */
  function divergence(bars, osc, sw, lookback = 60) {
    const n = bars.length, recentH = sw.filter(s => s.type === 'H' && s.i > n - lookback).slice(-2), recentL = sw.filter(s => s.type === 'L' && s.i > n - lookback).slice(-2);
    let bear = false, bull = false;
    if (recentH.length === 2 && isNum(osc[recentH[0].i]) && isNum(osc[recentH[1].i]) && recentH[1].price > recentH[0].price && osc[recentH[1].i] < osc[recentH[0].i]) bear = recentH[1].i;
    if (recentL.length === 2 && isNum(osc[recentL[0].i]) && isNum(osc[recentL[1].i]) && recentL[1].price < recentL[0].price && osc[recentL[1].i] > osc[recentL[0].i]) bull = recentL[1].i;
    return { bull, bear };
  }
  function pivotsClassic(prev) { // from previous day bar {h,l,c}
    const P = (prev.h + prev.l + prev.c) / 3, r = prev.h - prev.l;
    return { P, R1: 2 * P - prev.l, S1: 2 * P - prev.h, R2: P + r, S2: P - r, R3: prev.h + 2 * (P - prev.l), S3: prev.l - 2 * (prev.h - P) };
  }
  /* Aggregate bars to a larger timeframe (ms) — aligned to UTC boundaries */
  function aggregate(bars, ms) {
    const out = []; let cur = null;
    for (const b of bars) {
      const k = Math.floor(b.t / ms) * ms;
      if (!cur || cur.t !== k) { if (cur) out.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0, tb: b.tb || 0, hasFlow: !!b.hasFlow, n: 1 }; }
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; cur.tb += b.tb || 0; cur.n++; }
    }
    if (cur) out.push(cur); return out;
  }

  root.MGI = { isNum, sma, ema, rma, wma, hma, stdev, highest, lowest, trueRange, atr, rsi, macd, stoch, stochRsi, adx, bollinger, keltner, linregSeries, squeeze, supertrend, ichimoku, cci, williamsR, roc, waveTrend, obv, mfi, cmf, vwapDaily, choppiness, efficiencyRatio, donchian, swings, marketStructure, fairValueGaps, volumeProfile, divergence, pivotsClassic, aggregate };
})(typeof window !== 'undefined' ? window : globalThis);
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
/* Metal Guardian Pro V5 — Live news & economic-event intelligence.
   Sources: GDELT DOC 2.0 (keyless, global news, ~15 min indexing lag), Finnhub forex/general news (optional free key),
   economic calendars (financecalendar.com, ForexFactory weekly JSON, Finnhub) with manual event entry as fallback.
   Headlines are scored with a gold/silver-specific macro lexicon → news bias in [-1, 1]. */
(function (root) {
  'use strict';
  const getJSON = (...a) => root.MGD.getJSON(...a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const PROXIES = [u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u), u => 'https://corsproxy.io/?url=' + encodeURIComponent(u), u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u)];
  async function getText(url, ms = 15000) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); } finally { clearTimeout(tm); }
  }
  /* Try direct first (fastest); if the site blocks browser access (CORS) or rate-limits, retry through public read-only proxies. */
  async function fetchAny(url, asJson = true, valid = () => true) {
    const errs = [];
    for (const mk of [u => u, ...PROXIES]) {
      try { const t = await getText(mk(url)); const v = asJson ? JSON.parse(t) : t; if (!valid(v)) throw new Error('invalid/empty response'); return v; } catch (e) { errs.push(e.message); }
    }
    throw new Error(errs[0] || 'unreachable');
  }
  function cacheGet(k, maxAge) { try { const c = JSON.parse(localStorage.getItem('mg5_c_' + k) || 'null'); return c && Date.now() - c.t < maxAge ? c.v : null; } catch { return null; } }
  function cacheSet(k, v) { try { localStorage.setItem('mg5_c_' + k, JSON.stringify({ t: Date.now(), v })); } catch { } }

  /* Lexicon: positive = typically bullish for gold/silver, negative = bearish. Weights reflect usual macro channel strength. */
  const LEX = [
    [/rate cuts?|cuts? (interest )?rates?|dovish|easing cycle|pivot to cuts/i, 1.0], [/rate hikes?|hikes? (interest )?rates?|hawkish|higher for longer|tighten/i, -1.0],
    [/dollar (falls?|slips?|weakens?|slides?|drops?|tumbles?)|weaker dollar|dollar weakness/i, 0.8], [/dollar (rises?|gains?|strengthens?|rallies|jumps?|climbs?)|stronger dollar|dollar strength/i, -0.8],
    [/yields? (fall|drop|slip|ease|decline|tumble)/i, 0.7], [/yields? (rise|climb|jump|surge|spike)/i, -0.7],
    [/safe[- ]haven|flight to safety|risk[- ]off/i, 0.8], [/risk[- ]on|risk appetite/i, -0.4],
    [/\bwars?\b|missile|airstrike|invasion|attack|escalat|military strike|conflict/i, 0.7], [/ceasefire|peace (deal|talks|agreement)|de-?escalat/i, -0.6],
    [/sanctions?|tariffs?|trade war/i, 0.4], [/recession|slowdown|contraction|layoffs|jobless claims (rise|jump)/i, 0.5],
    [/bank (failure|collapse|run)|financial crisis|default|debt ceiling/i, 0.8], [/central banks? (buy|buying|purchases?|add)|gold reserves/i, 0.7],
    [/(cpi|inflation|pce).{0,30}(hotter|higher than|beats?|accelerat|jumps?)|(hotter|higher)[- ]than[- ]expected (cpi|inflation|pce)/i, -0.5], [/(cpi|inflation|pce).{0,30}(cool|lower than|slows?|eases?|misses?)/i, 0.6],
    [/(payrolls?|nfp|jobs report|employment).{0,30}(beats?|strong|surge|jumps?|higher than)/i, -0.6], [/(payrolls?|nfp|jobs report|employment).{0,30}(miss|weak|slow|falls?|lower than)/i, 0.6],
    [/(gold|silver|bullion).{0,25}(rall|soar|surge|record|jumps?|climbs?|gains?|rises?)/i, 0.35], [/(gold|silver|bullion).{0,25}(falls?|drops?|slides?|tumbles?|slumps?|declines?|loses)/i, -0.35],
    [/etf (inflows?|buying)/i, 0.4], [/etf (outflows?|selling)/i, -0.4],
    // V20: 10 Dec "Fed raises rates, signals further hikes" was scored 'unclear'
    [/raises? (interest )?rates?|rate (rise|increase)s?|(signals?|sees|plans?|projects?|eyes)\b.{0,25}\bhikes?\b|more hikes|further hikes/i, -0.9], [/lowers? (interest )?rates?|(signals?|sees|plans?|projects?)\b.{0,25}\bcuts?\b|more cuts|further cuts/i, 0.9],
    [/(gold|silver|bullion|metals?).{0,30}(extends? losses|extend(s|ed)? (its )?(decline|slide|fall)|under pressure|weighed)/i, -0.5], [/(gold|silver|bullion|metals?).{0,30}(extends? gains|extend(s|ed)? (its )?(rally|rise)|supported)/i, 0.5]
  ];
  const RELEVANT = /gold|silver|bullion|precious metal|xau|xag|federal reserve|\bfed\b|fomc|powell|inflation|cpi|pce|payroll|nfp|treasur|yield|dollar|dxy|interest rate|central bank|geopolit|\bwars?\b|missile|ceasefire|safe[- ]haven|sanction|tariff|recession|ecb|boj|pboc/i;
  const BREAKING = /\bfed\b|fomc|powell|cpi|payroll|nfp|pce|rate (cut|hike)|emergency|\bwars?\b|invasion|missile|nuclear|attack|sanction|tariff|default|bank (failure|collapse)/i;

  // V39: entertainment / local retail-price noise that matched 'war', 'attack' etc. ("Avengers: Secret Wars", "Gold rate today in <city>")
  const NOISE = /box office|movie|film|avengers|marvel|star wars|secret wars|netflix|season \d|episode|trailer|video ?game|gaming|cricket|football|\bnba\b|\bnfl\b|celebrity|recipe|gold rate today|gold price today in|24k|22k|jewell?ery (sale|design)|horoscope|lottery/i;
  // V42: questions, predictions, features and reviews are not news that moves gold now ("Which wars could break out in 2027?", "Nostradamus predicts…")
  const SPEC = /\?\s*$|^\s*(could|will|which|what|how|why|is|are|can|should)\b|predicts?|prophec|nostradamus|what (it|they|this) means?|explained|explainer|analysis:|opinion|column|in review|year in|look back|history of|lessons|from .{0,30} to .{0,30}:|have failed|has failed/i;
  // war / tariff words only count as BREAKING with an action verb (an attack, new tariffs) — not "war drives up costs"
  const ACT_WAR = /\b(attacks?|strikes?|struck|missiles?|airstrikes?|invad|invasion|troops|launch(es|ed)?|declares?|escalat|shell(ing|ed)|bomb(ing|ed|s)?|drone strike)/i;
  const ACT_TARIFF = /\b(impos|announc|slaps?|raises?|hikes?|new|threatens?|retaliat|doubles?|triples?)\w*\b.{0,25}\b(tariffs?|sanctions?)|\b(tariffs?|sanctions?)\b.{0,25}\b(imposed|announced|take effect|kick in|raised|hiked|on (china|russia|iran|eu|europe|india|mexico|canada))/i;
  const CORE_BRK = /\bfed\b|fomc|powell|cpi|payroll|nfp|pce|rate (cut|hike)|emergency|nuclear|default|bank (failure|collapse)/i;
  function scoreHeadline(title) {
    if (NOISE.test(title || '')) return { s: 0, hits: [], relevant: false, breaking: false, noise: true };
    const r0 = scoreHeadline0(title), spec = SPEC.test(title || '');
    let brk = r0.breaking && !spec && (CORE_BRK.test(title) || ACT_WAR.test(title) || ACT_TARIFF.test(title));
    return { ...r0, s: spec ? r0.s * 0.3 : r0.s, breaking: brk, spec };
  }
  function scoreHeadline0(title) {
    let s = 0, hits = []; for (const [re, w] of LEX) if (re.test(title)) { s += w; hits.push(re.source.split('|')[0].replace(/[\\()?^$]/g, '').slice(0, 22)); }
    if (/\b(not|no|denies|unlikely|rules out)\b/i.test(title) && Math.abs(s) > 0) s *= -0.5; // crude negation
    return { s: Math.max(-1, Math.min(1, s)), hits, relevant: RELEVANT.test(title), breaking: BREAKING.test(title) };
  }
  function parseGdeltDate(s) { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN; }

  async function gdelt() {
    const q = encodeURIComponent('(gold OR silver OR bullion OR "federal reserve" OR fomc OR inflation OR "treasury yields" OR "us dollar" OR tariffs OR geopolitical) sourcelang:english');
    const j = await fetchAny(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=ArtList&maxrecords=75&sort=DateDesc&timespan=12h&format=json`, true, j => Array.isArray(j.articles));
    return (j.articles || []).map(a => ({ title: a.title, url: a.url, source: a.domain, t: parseGdeltDate(a.seendate), via: 'GDELT' })).filter(a => a.title && Number.isFinite(a.t));
  }
  async function gdeltTone() {
    const q = encodeURIComponent('(gold OR bullion) sourcelang:english');
    const j = await fetchAny(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=TimelineTone&timespan=24h&format=json`, true, j => Array.isArray(j.timeline));
    const d = j.timeline && j.timeline[0] && j.timeline[0].data || []; return d.map(x => ({ t: parseGdeltDate(x.date), v: +x.value })).filter(x => Number.isFinite(x.t));
  }
  async function googleNews() {
    const q = encodeURIComponent('(gold price OR silver price OR "federal reserve" OR "us dollar" OR inflation OR "treasury yields") when:1d');
    const xml = await fetchAny(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, false, t => /<item[\s>]/.test(t));
    const doc = new DOMParser().parseFromString(xml, 'text/xml'); const items = [...doc.querySelectorAll('item')];
    if (!items.length) throw new Error('no items');
    return items.slice(0, 60).map(it => { const src = it.querySelector('source'); let title = (it.querySelector('title') || {}).textContent || ''; const s = src ? src.textContent : ''; if (s && title.endsWith(' - ' + s)) title = title.slice(0, -(s.length + 3)); return { title, url: (it.querySelector('link') || {}).textContent, source: s || 'Google News', t: Date.parse((it.querySelector('pubDate') || {}).textContent || ''), via: 'Google News' }; }).filter(a => a.title && Number.isFinite(a.t));
  }
  async function finnhub(key) {
    const [a, b] = await Promise.allSettled(['forex', 'general'].map(c => getJSON(`https://finnhub.io/api/v1/news?category=${c}&token=${encodeURIComponent(key)}`)));
    return [a, b].filter(r => r.status === 'fulfilled' && Array.isArray(r.value)).flatMap(r => r.value).map(n => ({ title: n.headline, url: n.url, source: n.source, t: n.datetime * 1000, via: 'Finnhub' }));
  }

  /* ---- economic calendar ---- */
  const normImpact = x => /high|3|red/i.test(String(x)) ? 'High' : /med|2|orange/i.test(String(x)) ? 'Medium' : /low|1|yellow/i.test(String(x)) ? 'Low' : 'Unknown';
  async function calFinanceCalendar() {
    const j = await getJSON('https://www.financecalendar.com/wp-json/fc/v1/calendar?impact=high&country=US,EU,CN,GB,JP&limit=200', 10000);
    const ev = j.events || j.data || (Array.isArray(j) ? j : []);
    return ev.map(e => ({ title: e.title || e.name || e.event || e.series_name || e.series_code, country: (e.country || '').toUpperCase(), t: Date.parse(e.release_at_utc || e.datetime || e.date), impact: normImpact(e.impact || 'high'), forecast: e.consensus ?? null, actual: e.actual ?? null, previous: e.prior ?? null, via: 'financecalendar.com' })).filter(e => e.title && Number.isFinite(e.t));
  }
  async function calForexFactory() {
    let j = cacheGet('ff', 60 * 60e3);
    if (!j) { j = await fetchAny('https://nfs.faireconomy.media/ff_calendar_thisweek.json', true, x => Array.isArray(x) && x.length > 0); cacheSet('ff', j); }
    return mapFF(j);
  }
  function mapFF(j) {
    return j.map(e => ({ title: e.title, country: e.country === 'USD' ? 'US' : e.country, t: Date.parse(e.date), impact: normImpact(e.impact), forecast: e.forecast || null, previous: e.previous || null, actual: e.actual || null, via: 'ForexFactory' })).filter(e => Number.isFinite(e.t));
  }
  async function calFinnhub(key) {
    const d = new Date(), f = new Date(d - 864e5).toISOString().slice(0, 10), t = new Date(+d + 7 * 864e5).toISOString().slice(0, 10);
    const j = await getJSON(`https://finnhub.io/api/v1/calendar/economic?from=${f}&to=${t}&token=${encodeURIComponent(key)}`);
    return (j.economicCalendar || []).map(e => ({ title: e.event, country: e.country, t: Date.parse(e.time.replace(' ', 'T') + 'Z'), impact: normImpact(e.impact), forecast: e.estimate, actual: e.actual, previous: e.prev, via: 'Finnhub' })).filter(e => Number.isFinite(e.t));
  }
  /* Economic data surprise → typical gold impact.
     Stronger US growth/inflation/jobs than forecast → firmer USD & yields → bearish gold; weaker → bullish.
     Unemployment rate and jobless claims work the other way round. */
  const num = x => { if (x === null || x === undefined) return NaN; const m = String(x).replace(/,/g, '').match(/-?\d+(\.\d+)?/); if (!m) return NaN; let v = +m[0]; if (/k/i.test(x)) v *= 1e3; if (/m/i.test(x)) v *= 1e6; if (/b/i.test(x)) v *= 1e9; return v; };
  function surprise(e) {
    const a = num(e.actual), f = num(e.forecast); if (!Number.isFinite(a) || !Number.isFinite(f)) return null;
    const t = e.title || ''; let k = 0, kind = '';
    if (/unemployment rate|jobless|unemployment claims|claimant/i.test(t)) { k = 1; kind = 'labour weakness'; }
    else if (/cpi|ppi|pce|inflation|price index/i.test(t)) { k = -1; kind = 'inflation'; }
    else if (/payroll|nfp|employment change|jolts|adp/i.test(t)) { k = -1; kind = 'jobs'; }
    else if (/gdp|retail sales|ism|pmi|durable|industrial|consumer confidence|sentiment/i.test(t)) { k = -1; kind = 'growth'; }
    else if (/rate decision|interest rate|federal funds|fomc/i.test(t)) { k = -1; kind = 'policy rate'; }
    if (!k || a === f) return a === f ? { dir: 0, text: `in line with forecast (${e.actual})`, s: 0 } : null;
    const hotter = a > f, s = (hotter ? 1 : -1) * k;
    const mag = Math.min(1, Math.abs(a - f) / Math.max(Math.abs(f) * 0.15, 0.1));
    return { dir: Math.sign(s), s: Math.sign(s) * (0.5 + 0.5 * mag), text: `actual ${e.actual} vs forecast ${e.forecast} → ${hotter ? 'higher' : 'lower'} ${kind} → ${s > 0 ? 'BULLISH' : 'BEARISH'} for gold` };
  }
  function manualEvents() { try { return JSON.parse(localStorage.getItem('mg5_manual_events') || '[]').map(e => ({ ...e, via: 'Manual' })); } catch { return []; } }

  const state = { headlines: [], tone: [], calendar: [], calendarSource: null, newsSource: null, lastFetch: 0, errors: [] };

  async function refresh(keys = {}) {
    state.errors = [];
    // GDELT allows ~1 request per 5 s, so its two calls run one after the other; other sources run in parallel.
    const gdeltSeq = (async () => { let g = []; try { g = await gdelt(); } catch (e) { state.errors.push('GDELT: ' + e.message); } await sleep(5500); let tone = []; try { tone = await gdeltTone(); } catch { } return [g, tone]; })();
    let rb = null; try { rb = await root.MGM.robot(6 * 24 * 3600e3); } catch (e) { state.errors.push('Robot: ' + e.message); }
    const rbNewsOk = rb && Date.now() - rb.updated < 4 * 3600e3;
    const gnP = rbNewsOk && Array.isArray(rb.news) && rb.news.length ? Promise.resolve(rb.news.map(n => ({ ...n, via: 'Google News (robot)' })).filter(n => n.title && Number.isFinite(n.t))) : googleNews().catch(e => { state.errors.push('Google News: ' + e.message); return []; });
    const fhP = keys.finnhub ? finnhub(keys.finnhub).catch(e => { state.errors.push('Finnhub news: ' + e.message); return []; }) : Promise.resolve([]);
    const [gn, fh] = await Promise.all([gnP, fhP]);
    // publish Google/Finnhub immediately, GDELT merges when it arrives
    let g = [], tone = state.tone;
    const merge = () => {
      const seen = new Set(), all = [];
      for (const h of [...fh, ...gn, ...g].sort((a, b) => b.t - a.t)) { const k = h.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 70); if (seen.has(k)) continue; seen.add(k); all.push({ ...h, ...scoreHeadline(h.title) }); }
      state.headlines = all.filter(h => h.relevant && Date.now() - h.t < 24 * 3600e3).slice(0, 80); state.tone = tone;
      state.newsSource = [fh.length ? 'Finnhub' : null, gn.length ? 'Google News' : null, g.length ? 'GDELT' : null].filter(Boolean).join(' + ') || null;
    };
    merge();
    gdeltSeq.then(([gg, tt]) => { g = gg; tone = tt.length ? tt : tone; merge(); if (state.onUpdate) state.onUpdate(summarize()); });
    let cal = [], src = null;
    if (rb && Array.isArray(rb.calendar) && rb.calendar.length) { cal = mapFF(rb.calendar); src = 'ForexFactory (robot)'; }
    if (!cal.length) for (const [name, fn] of [['ForexFactory', calForexFactory], ['financecalendar.com', calFinanceCalendar], ...(keys.finnhub ? [['Finnhub', () => calFinnhub(keys.finnhub)]] : [])]) {
      try { const r = await fn(); if (r.length) { cal = r; src = name; break; } } catch (e) { state.errors.push(`${name} calendar: ${e.message}`); }
    }
    // remember the last good calendar on this device; reuse it when every source fails (events are known a week ahead)
    try { if (cal.length) localStorage.setItem('mg5_calLast', JSON.stringify({ t: Date.now(), src, cal })); else { const c = JSON.parse(localStorage.getItem('mg5_calLast') || 'null'); if (c && Date.now() - c.t < 6 * 24 * 3600e3) { cal = c.cal; src = c.src + ' (saved copy)'; } } } catch { }
    state.calendar = cal.concat(manualEvents()).sort((a, b) => a.t - b.t); state.calendarSource = src ? src : (manualEvents().length ? 'Manual only' : null);
    state.lastFetch = Date.now();
    return summarize();
  }

  function summarize(now = Date.now()) {
    const H = 3 * 3600e3; let ws = 0, ss = 0, pos = 0, neg = 0;
    for (const h of state.headlines) { const age = now - h.t; if (age < 0 || age > 12 * 3600e3 || h.s === 0) continue; const w = Math.pow(0.5, age / H); ws += w; ss += w * h.s; if (h.s > 0) pos += w; else neg += w; }
    const surprises = [];
    for (const e of state.calendar) { const age = now - e.t; if (age < 0 || age > 4 * 3600e3 || !/High|Medium/.test(e.impact)) continue; const sp = surprise(e); if (!sp || !sp.dir) continue; surprises.push({ ...e, sp }); const w = (e.impact === 'High' ? 4 : 2) * Math.pow(0.5, age / (1.5 * 3600e3)); ws += w; ss += w * sp.s; if (sp.s > 0) pos += w; else neg += w; }
    const bias = ws ? ss / ws : 0, agreement = ws ? Math.abs(pos - neg) / (pos + neg) : 0;
    const confidence = Math.min(1, ws / 4) * (0.4 + 0.6 * agreement);
    const relevantCal = state.calendar.filter(e => e.impact === 'High' && /US|USD|^$/.test(e.country || 'US') || e.via === 'Manual');
    const upcoming = state.calendar.filter(e => e.t > now - 2 * 3600e3 && e.t < now + 48 * 3600e3).slice(0, 12);
    let lock = { active: false };
    for (const e of relevantCal) { const dt = e.t - now; if (dt <= 15 * 60e3 && dt >= -10 * 60e3) { lock = { active: true, title: e.title, t: e.t, when: dt > 0 ? `in ${Math.ceil(dt / 60e3)} min` : `${Math.floor(-dt / 60e3)} min ago` }; break; } }
    const next = relevantCal.find(e => e.t > now) || null;
    const breaking = state.headlines.filter(h => h.breaking && now - h.t < 30 * 60e3);
    const toneNow = state.tone.length ? state.tone.slice(-4).reduce((s, x) => s + x.v, 0) / Math.min(4, state.tone.length) : null;
    return { bias, confidence, agreement, surprises, lock, next, upcoming, breaking, headlines: state.headlines.slice(0, 30), tone: state.tone, toneNow, calendarSource: state.calendarSource, newsSource: state.newsSource, errors: state.errors, lastFetch: state.lastFetch, verified: !!state.newsSource };
  }

  /* V16: what analysts / forecasters are saying about gold (Google News search, last 2 days), scored with the same lexicon + outlook words */
  const OUT_UP = /(bullish|upside|higher|rally|record high|new high|rise to|climb to|target(s)? \$?\d|buy the dip|support holds|rebound)/i, OUT_DN = /(bearish|downside|lower|correction|pullback|slump|fall to|drop to|sell-?off|pressure|headwind|losses)/i;
  async function analysts(force) {
    const c = !force && cacheGet('analysts', 2 * 3600e3); if (c) return c;
    const q = encodeURIComponent('("gold price" OR "gold prices" OR "gold outlook" OR "gold forecast" OR "XAU/USD") (analyst OR analysts OR forecast OR outlook OR strategist OR expects OR "price prediction") when:2d');
    const xml = await fetchAny(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, false, t => /<item[\s>]/.test(t));
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const items = [...doc.querySelectorAll('item')].slice(0, 30).map(it => { const src = it.querySelector('source'); let title = (it.querySelector('title') || {}).textContent || ''; const s = src ? src.textContent : ''; if (s && title.endsWith(' - ' + s)) title = title.slice(0, -(s.length + 3));
      const t = Date.parse((it.querySelector('pubDate') || {}).textContent || ''), sc = scoreHeadline(title), o = (OUT_UP.test(title) ? 0.5 : 0) - (OUT_DN.test(title) ? 0.5 : 0), v = Math.max(-1, Math.min(1, sc.s + o));
      return { title, source: s, url: (it.querySelector('link') || {}).textContent || '', t, v }; }).filter(x => x.title && Number.isFinite(x.t));
    const bull = items.filter(x => x.v > 0.2).length, bear = items.filter(x => x.v < -0.2).length, res = { t: Date.now(), items, bull, bear, neutral: items.length - bull - bear };
    cacheSet('analysts', res); return res;
  }
  root.MGN = { surprise, refresh, summarize, scoreHeadline, state, manualEvents, analysts };
})(typeof window !== 'undefined' ? window : globalThis);
/* ===== Metal Guardian robot — runs on GitHub's servers (Actions) every ~10 minutes =====
   1) Collects COMEX futures (≈ PMEX), Dollar Index, US 10Y, CFTC positioning, calendar and news → data/market.json (read by the app)
   2) Runs the same analysis engine as the app on COMEX gold & silver
   3) Sends phone alerts through ntfy (topic kept in the GitHub secret NTFY_TOPIC — V34: no longer passed, the app and watch alert themselves)
   4) V34: records what gold did after each US news release → data/news_stats.json
   Alert memory is kept in data/state.json on the website so the same alert is not sent twice. */
const fs = require('fs');
const I = globalThis.MGI, E = globalThis.MGE;
const TOPIC = (process.env.NTFY_TOPIC || '').trim(), SITE = (process.env.SITE_URL || '').replace(/\/?$/, '/');
const OFFSET = { XAU: +process.env.PMEX_OFFSET || 0, XAG: +process.env.PMEX_OFFSET_SILVER || 0 };
const UA = { 'User-Agent': 'Mozilla/5.0 (MetalGuardian robot)', Accept: '*/*' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* ---- V13 signal log: every signal + its result, saved on the 'signal-log' branch (logbr/) for review ---- */
const LOGF = 'logbr/signals.json';
let SLOG = { signals: [], lastScan: {} };
try { SLOG = JSON.parse(fs.readFileSync(LOGF, 'utf8')); SLOG.signals = SLOG.signals || []; SLOG.lastScan = SLOG.lastScan || {}; } catch { }
function logSignal(rec) { if (SLOG.signals.some(x => x.id === rec.id)) return false; SLOG.signals.push({ status: 'pending', immediate: true, source: 'robot', ...rec }); return true; }
/* Same judging rules as the app (track.js): 5m candles after the signal, SL before TP if both in one candle. */
function judge(list, sym, bars5) {
  const done = new Set(['win', 'loss', 'open-timeout', 'expired']);
  for (const r of list) {
    if (r.sym !== sym || done.has(r.status)) continue;
    const zone = /zone/.test(r.kind), big = r.kind === 'robot-big', trigMax = zone || big ? 30 * 60e3 : 4 * 3600e3, openMax = zone ? 3 * 3600e3 : big ? 4 * 3600e3 : 24 * 3600e3;
    const after = bars5.filter(b => b.t >= r.t - 1000 && b.closed !== false); if (!after.length) continue;
    const buy = r.side === 'BUY', dir = buy ? 1 : -1;
    r.status = 'pending'; r.best = 0; r.worst = 0; delete r.trigT;
    for (const b of after) {
      if (r.status === 'pending' && big && r.ext != null && b.t > r.barT && b.t > r.t - 1000 && (b.c - r.ext) * dir > 0 && !(buy ? b.l <= r.entry : b.h >= r.entry)) { r.status = 'expired'; r.cancel = 'new extreme'; r.endT = b.t; break; }
      if (r.status === 'pending') { const hit = r.immediate || (buy ? b.h >= r.entry : b.l <= r.entry); if (hit) { r.status = 'triggered'; r.trigT = Math.max(b.t, r.t); } else if (b.t - r.t > trigMax) { r.status = 'expired'; r.endT = b.t; break; } else continue; }
      r.best = Math.max(r.best, ((buy ? b.h : b.l) - r.entry) * dir); r.worst = Math.max(r.worst, (r.entry - (buy ? b.l : b.h)) * dir);
      if (r.t2 && (buy ? b.h >= r.t2 : b.l <= r.t2)) r.hitT2 = true;
      const sl = buy ? b.l <= r.stop : b.h >= r.stop, tp = buy ? b.h >= r.t1 : b.l <= r.t1;
      if (sl) { r.status = 'loss'; r.endT = b.t; r.R = -1; r.sameBar = !!tp; break; }
      if (tp) { r.status = 'win'; r.endT = b.t; r.R = r.rr; break; }
      if (b.t - (r.trigT || r.t) > openMax) { r.status = 'open-timeout'; r.endT = b.t; r.exit = b.c; r.R = (b.c - r.entry) * dir / Math.abs(r.entry - r.stop); break; }
    }
    if (r.endT) r.mins = Math.round((r.endT - (r.trigT || r.t)) / 60e3);
    r.best = +r.best.toFixed(3); r.worst = +r.worst.toFixed(3);
  }
}
function sessNow(t) { try { return E.sessions(t).list.filter(x => x.open).map(x => x.key).join('+') || 'off'; } catch { return null; } }
async function get(url, type = 'json', tries = 3) {
  let err; for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error('HTTP ' + r.status); return type === 'json' ? await r.json() : await r.text(); }
    catch (e) { err = e; await sleep(1500 * (k + 1)); }
  } throw err;
}
const pkt = t => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(t));
const f = (x, d = 2) => Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
function spotMarketOpen(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(d);
  const wd = p.find(x => x.type === 'weekday').value, h = +p.find(x => x.type === 'hour').value % 24;
  if (wd === 'Sat') return false; if (wd === 'Sun') return h >= 18; if (wd === 'Fri') return h < 17; return h !== 17;
}
async function yahooBars(sym, interval, range) {
  let j; try { j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}&includePrePost=true`); }
  catch { j = await get(`https://query2.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}&includePrePost=true`); }
  const r = j.chart.result[0], q = r.indicators.quote[0], ms = interval === '5m' ? 300e3 : 3600e3, now = Date.now();
  return r.timestamp.map((t, i) => ({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0, tb: 0, hasFlow: false, closed: t * 1000 + ms <= now }))
    .filter(b => [b.o, b.h, b.l, b.c].every(Number.isFinite));
}
function macroFrom(series) {
  const st = a => { if (!a || a.length < 60) return null; const last = a[a.length - 1], back = n => a[Math.max(0, a.length - 1 - n)][1];
    return { last: last[1], stale: Date.now() - last[0] > 30 * 60e3, ch1: last[1] - back(12), ch4: last[1] - back(48), ch1Pct: (last[1] - back(12)) / back(12) * 100, ch4Pct: (last[1] - back(48)) / back(48) * 100 }; };
  const dxy = st(series.dxy), tnx = st(series.tnx), cl = x => Math.max(-1, Math.min(1, x)), parts = [];
  if (dxy && !dxy.stale) parts.push([-cl(dxy.ch4Pct / 0.3) * 0.6 - cl(dxy.ch1Pct / 0.12) * 0.4, 0.6]);
  if (tnx && !tnx.stale) parts.push([-cl(tnx.ch4 * 100 / 6) * 0.6 - cl(tnx.ch1 * 100 / 2.5) * 0.4, 0.4]);
  const score = parts.length ? parts.reduce((s, p) => s + p[0] * p[1], 0) / parts.reduce((s, p) => s + p[1], 0) : null;
  return { score, dxy, tnx, read: score === null ? 'n/a' : score > 0.25 ? 'Dollar/yields falling → TAILWIND' : score < -0.25 ? 'Dollar/yields rising → HEADWIND' : 'Dollar/yields steady', cotScore: 0 };
}
function newsFrom(calendar) {
  const now = Date.now(), ev = calendar.map(e => ({ title: e.title, country: e.country === 'USD' ? 'US' : e.country, t: Date.parse(e.date), impact: /high/i.test(e.impact) ? 'High' : /med/i.test(e.impact) ? 'Medium' : 'Low', forecast: e.forecast, previous: e.previous, actual: e.actual })).filter(e => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  const us = ev.filter(e => e.impact === 'High' && e.country === 'US');
  let lock = { active: false }; for (const e of us) { const dt = e.t - now; if (dt <= 15 * 60e3 && dt >= -10 * 60e3) { lock = { active: true, title: e.title, when: dt > 0 ? `in ${Math.ceil(dt / 60e3)} min` : `${Math.floor(-dt / 60e3)} min ago` }; break; } }
  return { bias: 0, confidence: 0, lock, next: us.find(e => e.t > now) || null, events: ev };
}
async function ntfy(title, message, priority = 3, tags = []) {
  if (!TOPIC) { console.log('[no NTFY_TOPIC] would send:', title, '|', message); return; }
  try { const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: TOPIC, title, message, priority, tags, click: SITE || undefined }) }); console.log('ntfy', r.status, title); }
  catch (e) { console.log('ntfy failed', e.message); }
}

(async () => {
  const now = Date.now(), out = { updated: now, series: {}, cot: {}, calendar: [], news: [], robot: { ranAt: now, alerts: [] }, errors: [] };
  let state = { sent: {}, daily: {}, hello: false };
  if (SITE) { try { const s = await get(SITE + 'data/state.json?ts=' + now, 'json', 1); if (s && s.sent) state = s; } catch { console.log('no previous state (first run)'); } }
  // ---- data collection (also used by the app) ----
  for (const [k, s] of Object.entries({ dxy: 'DX-Y.NYB', tnx: '%5ETNX', gc: 'GC%3DF', si: 'SI%3DF' })) {
    try { const b = await yahooBars(s, '5m', '5d'); out.series[k] = b.slice(-700).map(x => [x.t, +x.c.toFixed(4)]); } catch (e) { out.errors.push(`yahoo ${k}: ${e.message}`); }
  }
  for (const [sym, code] of [['XAU', '088691'], ['XAG', '084691']]) {
    try { const j = await get(`https://publicreporting.cftc.gov/resource/72hh-3qpy.json?$where=cftc_contract_market_code='${code}'&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=160`); out.cot[sym] = j.map(x => ({ d: x.report_date_as_yyyy_mm_dd.slice(0, 10), l: +x.m_money_positions_long_all, s: +x.m_money_positions_short_all, oi: +x.open_interest_all })); } catch (e) { out.errors.push(`cot ${sym}: ${e.message}`); }
  }
  for (const w of ['thisweek', 'nextweek']) { try { const j = await get(`https://nfs.faireconomy.media/ff_calendar_${w}.json`, 'json', 2); if (Array.isArray(j)) out.calendar.push(...j); } catch (e) { if (w === 'thisweek') out.errors.push(`calendar: ${e.message}`); } }
  try {
    const q = encodeURIComponent('(gold price OR silver price OR "federal reserve" OR "us dollar" OR inflation OR "treasury yields") when:1d');
    const x = await get(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, 'text');
    const tag = (s, t) => { const m = s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim() : ''; };
    for (const it of x.split('<item>').slice(1, 61)) { let title = tag(it, 'title'); const src = tag(it, 'source'); if (src && title.endsWith(' - ' + src)) title = title.slice(0, -(src.length + 3)); out.news.push({ title, url: tag(it, 'link'), source: src, t: Date.parse(tag(it, 'pubDate')) }); }
  } catch (e) { out.errors.push(`news: ${e.message}`); }

  // ---- analysis + alerts ----
  const alerts = [], send = (key, ttlMin, title, msg, pr, tags) => { if (state.sent[key] && now - state.sent[key] < ttlMin * 60e3) return; state.sent[key] = now; alerts.push({ title, msg, pr, tags }); };
  const open = spotMarketOpen(), news = newsFrom(out.calendar), macro = macroFrom(out.series);
  if (!state.hello) { state.hello = true; alerts.push({ title: 'Metal Guardian robot connected', msg: `Robot chal raha hai. Har ~10 min Gold check hoga. ${pkt(now)} PKT`, pr: 3, tags: ['white_check_mark'] }); }
  // news: upcoming high-impact US event & data surprise
  for (const e of news.events.filter(e => e.impact === 'High' && e.country === 'US')) {
    const dt = e.t - now;
    if (dt > 0 && dt <= 35 * 60e3) send(`ev:${e.title}:${e.t}`, 600, `NEWS in ${Math.ceil(dt / 60e3)} min: ${e.title}`, `Bari US khabar ${pkt(e.t)} PKT par. 15 min pehle se 10 min baad tak nayi trade na lein. Forecast ${e.forecast || '—'}, previous ${e.previous || '—'}.`, 4, ['warning']);
    if (dt <= 0 && dt > -90 * 60e3 && e.actual) {
      const a = parseFloat(String(e.actual).replace(/[^\d.-]/g, '')), fc = parseFloat(String(e.forecast).replace(/[^\d.-]/g, ''));
      if (Number.isFinite(a) && Number.isFinite(fc) && a !== fc) { const inv = /unemployment rate|claims/i.test(e.title), bull = inv ? a > fc : a < fc;
        send(`sp:${e.title}:${e.t}`, 600, `${e.title}: ${e.actual} vs ${e.forecast}`, `Report forecast se ${a > fc ? 'zyada' : 'kam'} aayi → aam taur par gold ke liye ${bull ? 'BULLISH' : 'BEARISH'}. Pehle 5–10 min ka reaction dekh kar faisla karein.`, 4, [bull ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend']); }
    }
  }
  const results = {};
  for (const [sym, ysym, nm] of [['XAU', 'GC%3DF', 'GOLD']]) { // V14: gold only
    try {
      const b5 = await yahooBars(ysym, '5m', '5d'), b60 = await yahooBars(ysym, '60m', '60d'), off = OFFSET[sym];
      const sh = arr => arr.map(b => ({ ...b, o: b.o + off, h: b.h + off, l: b.l + off, c: b.c + off }));
      const bars = { '5m': sh(b5), '15m': I.aggregate(sh(b5), 900e3).map(b => ({ ...b, closed: b.t + 900e3 <= now })), '1h': sh(b60), '4h': I.aggregate(sh(b60), 14400e3).map(b => ({ ...b, closed: b.t + 14400e3 <= now })) };
      const price = bars['5m'][bars['5m'].length - 1].c, dp = sym === 'XAG' ? 3 : 2;
      const an = E.analyze({ sym, bars, price, news, macro, marketOpen: open, source: 'COMEX futures (Yahoo)' }, []);
      results[sym] = { price, state: an.plan.state, composite: an.composite, confidence: an.confidence };
      console.log(sym, f(price, dp), an.plan.state, 'comp', f(an.composite * 100, 0), 'conf', f(an.confidence * 100, 0));
      try { // V13: replay the app's ⚡ zone-scalp rule on every 5m candle since the last robot run (max 6 h)
        const k = sym === 'XAU' ? 1 : 0.012, from = Math.max(SLOG.lastScan[sym] || 0, now - 6 * 3600e3);
        const ends = bars['5m'].map(b => b.t + 300e3).filter(T => T > from && T <= now);
        for (const T of ends) {
          const cut = (arr, ms) => arr.filter(b => b.t < T).map(b => ({ ...b, closed: b.t + ms <= T }));
          const b5 = cut(bars['5m'], 300e3), b15 = cut(bars['15m'], 900e3), b1h = cut(bars['1h'], 3600e3), px = b5[b5.length - 1].c;
          const map = E.levelMap({ sym, bars5: b5, now: T, price: px }), ms = E.marketState({ sym, bars5: b5, bars15: b15, bars1h: b1h, now: T, price: px });
          const bm = E.bigMove({ sym, bars5: b5, now: T + 1000 });
          if (bm && !SLOG.signals.some(x => x.kind === 'robot-big' && T - x.t < 30 * 60e3)) logSignal({ id: `RB:${bm.key}`, kind: 'robot-big', setup: 'BIG-PULLBACK', lvl: 'BIG', sym, side: bm.side, t: T, price: px, entry: bm.entry, stop: bm.stop, t1: bm.tp, t2: bm.tp, rr: 1, pWin: E.BIG_STATS.win, immediate: false, ext: bm.ext, dir: bm.dir, barT: bm.barT });
          const z = map && ms ? E.zoneScalp({ sym, bars5: b5, map, ms, now: T }) : null; if (!z) continue;
          const d = z.dir, e = z.entry ?? px, cool = SLOG.signals.some(x => /zone/.test(x.kind) && x.sym === sym && x.side === z.side && x.lvl === z.level.k && T - x.t < 30 * 60e3);
          if (cool) continue;
          const tested = !!z.tested, why = tested ? null : sym === 'XAG' ? 'silver: untested (negative in test)' : !z.withTrend ? 'counter-trend' : z.late ? 'late entry (> $25 from 2h extreme)' : 'deep sweep';
          logSignal({ id: `RZ:${z.key}`, kind: tested ? 'robot-zone' : 'robot-zone-info', setup: 'ZONE-' + z.level.k, lvl: z.level.k, sym, side: z.side, t: T, price: px, entry: e, stop: e - d * z.sl, t1: e + d * 10 * k, t2: e + d * 15 * k, rr: 10 * k / z.sl, pWin: tested ? E.Z_STATS.withTrend.t10 : null, why, ctx: { session: sessNow(T), regime: ms.regime, trend1h: ms.trend > 0 ? 'UP' : 'DOWN', move15: +(+ms.d15).toFixed(2), news30: null, pmexOffset: off } });
        }
        SLOG.lastScan[sym] = now;
        judge(SLOG.signals, sym, bars['5m']);
      } catch (e) { console.log('signal log error', sym, e.message); }
      if (!open) continue;
      const p = an.plan;
      if (process.env.OPP_ALERTS === 'on' && /^WATCH (BUY|SELL)$/.test(p.state) && Number.isFinite(p.pWin) && p.pWin >= 0.4 && p.ev >= 0.12) { // BUY/SELL calls OFF: 60-day replay showed no edge beyond the trend
        const a15 = an.tfs['15m'].atr[an.tfs['15m'].last], k = `opp:${sym}:${p.side}:${Math.round(p.entry / Math.max(a15, 1e-9))}`;
        send(k, 120, `${p.side === 'BUY' ? 'BUY' : 'SELL'} ${nm} setup — ${f(p.pWin * 100, 0)}% success`,
          `Entry ${f(p.entry, dp)} · SL ${f(p.stop, dp)} · TP1 ${f(p.t1, dp)} · TP2 ${f(p.t2, dp)}\nR:R ${f(p.rr, 2)} · edge +${f(p.ev, 2)}R\nTrigger: ${p.trigger}\nCOMEX price (≈PMEX${off ? ', offset applied' : ''}) · ${pkt(now)} PKT\nApp khol kar confirm karein. Ye order nahi.`, 5, [p.side === 'BUY' ? 'green_circle' : 'red_circle', 'rotating_light']);
      }
      try { // V7 quality signal (tested setup): 1h hammer / shooting star at the 24h level
        const nearNews = news.lock.active || (news.next && news.next.t - now > 0 && news.next.t - now < 30 * 60e3);
        const q = E.qualitySignals({ sym, bars1h: bars['1h'], dxy: (out.series.dxy || []).map(([t, c]) => ({ t, c })), now });
        results[sym].q = q.ctx && q.ctx.pinCheck; console.log(sym, 'quality:', results[sym].q);
        for (const s of q.signals) {
          if (now > s.validUntil) continue;
          const d = s.dir, e = price, sl = e - d * 1.5 * s.atr, tp = e + d * 1.5 * s.atr, tp2 = e + d * 2.5 * s.atr, stt = s.stats, stage = s.stage === 'PATTERN' ? '⏳ not yet confirmed' : s.stage === 'CONFIRMED' ? '✅ CONFIRMED' : '↩ pullback entry (confirmation failed)';
          const warn = [nearNews ? '⚠️ Big US news within 30 min — high risk' : '', Math.abs(price - s.entry) > s.validMove ? `⚠️ Price already moved ${f(Math.abs(price - s.entry), dp)} from the candle close` : ''].filter(Boolean);
          logSignal({ id: `RQ:${s.key}:${s.stage}`, kind: 'robot-quality', setup: 'PIN-' + s.stage, sym, side: s.side, t: now, price, entry: e, stop: sl, t1: tp, t2: tp2, rr: 1, pWin: stt.win, ctx: { session: sessNow(now), regime: an.regime, news30: nearNews ? (news.lock.title || (news.next && news.next.title)) : null, pmexOffset: off } });
          if (stt.win >= 0.50) send(`q:${s.key}:${s.stage}`, 1440, `★ ${s.side} ${nm} — ${stage} · ${f(stt.win * 100, 0)}%`, `${s.name}\nEntry ~${f(e, dp)} · SL ${f(sl, dp)} · TP1 ${f(tp, dp)} (book 50%) · TP2 ${f(tp2, dp)}\n${s.stage === 'PATTERN' ? `Confirmation at ${pkt(s.confirmAt)} PKT` : `Valid till ${pkt(s.validUntil)} PKT`} · hold max 24h\n${s.checks.map(c => (c.req ? (c.ok === true ? '✅ ' : c.pending ? '⏳ ' : '↩ ') : c.ok ? '➕ ' : '➖ ') + c.t).join('\n')}${warn.length ? '\n' + warn.join('\n') : ''}\nTested this stage: ${stt.n} trades, ${f(stt.win * 100, 0)}% (${stt.period}). Guarantee nahi.\nCOMEX price (≈PMEX${off ? ', offset applied' : ''}) · ${pkt(now)} PKT`, 5, [d > 0 ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend']);
        }
      } catch (e) { console.log('quality error', e.message); }
      for (const ev of an.events) {
        if (ev.sev < 3 || now - ev.t > 45 * 60e3) continue;
        if (!/CHoCH|SQUEEZE_FIRE|ZONE_BREAK|RANGE_EXPANSION|MOMENTUM_SHIFT|DOLLAR_MOVE/.test(ev.type)) continue;
        send(`ev:${sym}:${ev.key}`, 180, `${nm}: ${ev.type.replace(/_/g, ' ')}`, `${ev.text}\n${pkt(now)} PKT · price ${f(price, dp)}`, 4, [ev.dir > 0 ? 'arrow_up' : ev.dir < 0 ? 'arrow_down' : 'zap']);
      }
      const S15 = an.tfs['15m'], i = S15.last, rng = S15.h[i] - S15.l[i];
      if (rng > 2.5 * S15.atr[i - 1]) send(`big:${sym}:${S15.bars[i].t}`, 60, `${nm} BIG MOVE ${S15.c[i] > S15.o[i] ? 'UP' : 'DOWN'}`, `15m candle ${f(rng, dp)} (${f(rng / S15.atr[i - 1], 1)}× normal). Price ${f(price, dp)} · ${pkt(now)} PKT`, 4, ['zap']);
      results[sym].an = an;
    } catch (e) { out.errors.push(`analysis ${sym}: ${e.message}`); console.log('analysis error', sym, e.stack); }
  }
  // twice-daily summary: before London (~12:45 PKT) and before New York (~17:45 PKT)
  const pkH = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', hour12: false }).format(new Date(now)), pkM = new Date(now).getUTCMinutes(), day = new Date(now + 5 * 3600e3).toISOString().slice(0, 10);
  for (const [slot, h, label] of [['ldn', 12, 'London'], ['ny', 17, 'New York']]) {
    if (open && pkH === h && pkM >= 30 && state.daily[slot] !== day && results.XAU && results.XAU.an) {
      state.daily[slot] = day; const an = results.XAU.an, p = an.plan, h60 = an.proj ? an.proj.horizons.find(x => x.T === 60) : null;
      alerts.push({ title: `Summary before ${label} open — GOLD ${p.state}`, msg: `Price ${f(results.XAU.price)} (COMEX≈PMEX)\nComposite ${f(an.composite * 100, 0)} · confidence ${f(an.confidence * 100, 0)}% · ${an.regime}\n${p.entry && /^WATCH/.test(p.state) ? `Entry ${f(p.entry)} · SL ${f(p.stop)} · TP1 ${f(p.t1)}\n` : ''}${h60 ? `Agla 1 ghanta: ${f(h60.lo68)} – ${f(h60.hi68)}\n` : ''}Macro: ${macro.read}${news.next ? `\nAgla event: ${news.next.title} ${pkt(news.next.t)} PKT` : ''}${results.XAG ? `\nSilver: ${results.XAG.state} (${f(results.XAG.composite * 100, 0)})` : ''}`, pr: 3, tags: ['memo'] });
    }
  }
  for (const k of Object.keys(state.sent)) if (now - state.sent[k] > 3 * 864e5) delete state.sent[k];
  for (const a of alerts) await ntfy(a.title, a.msg, a.pr, a.tags);
  out.robot.alerts = alerts.map(a => a.title); out.robot.results = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { price: v.price, state: v.state, composite: v.composite }]));
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/market.json', JSON.stringify(out)); fs.writeFileSync('data/state.json', JSON.stringify(state));
  try { // V34: what gold did after every US news release → data/news_stats.json (the app's News % and "pichli N dafa" use this)
    const HF = 'logbr/news_hist.json'; let NH = { events: [], shock: [], backfill: 0 }; try { NH = { ...NH, ...JSON.parse(fs.readFileSync(HF, 'utf8')) }; } catch { }
    const g5 = await yahooBars('GC%3DF', '5m', '60d');
    const at = t => { let lo = 0, hi = g5.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (g5[m].t <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
    const move = t => { const i0 = at(t - 1); if (i0 < 0 || t - g5[i0].t > 15 * 60e3) return null; const base = g5[i0].c;
      const px = m => { const j = at(t + m * 60e3 - 1); return j >= 0 && g5[j].t >= t && g5[j].t + 300e3 <= now ? g5[j].c : null; };
      const m5 = px(5), m30 = px(30), m120 = px(120); if (m5 == null || m30 == null) return null; return { m5: +(m5 - base).toFixed(2), m30: +(m30 - base).toFixed(2), m120: m120 == null ? null : +(m120 - base).toFixed(2) }; };
    const nyT = (y, mo, d, hh, mm) => { for (const off of [4, 5]) { const t = Date.UTC(y, mo, d, hh + off, mm); const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false }).format(new Date(t)); if (p === `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` || p === `${hh}:${String(mm).padStart(2, '0')}`) return t; } return null; };
    const key = e => e.title + '|' + e.t, have = new Map(NH.events.map(e => [key(e), e]));
    for (const e of news.events.filter(e => e.country === 'US' && /High|Medium/.test(e.impact) && e.t < now - 35 * 60e3 && e.t > now - 55 * 864e5)) {
      const old = have.get(key(e)); if (old && old.m120 != null) continue; const mv = move(e.t); if (!mv) continue;
      if (old) Object.assign(old, mv, { actual: e.actual || old.actual || null }); else { const r = { title: e.title, t: e.t, impact: e.impact, forecast: e.forecast ?? null, previous: e.previous ?? null, actual: e.actual || null, ...mv }; NH.events.push(r); have.set(key(r), r); } }
    if (NH.backfill !== 1 && g5.length > 500) { // one-time backfill from the last ~60 days: weekly jobless claims (every Thursday 8:30 NY), the two FOMC decisions, and every 8:30 NY "shock" bar
      const t0 = g5[0].t + 864e5, days = []; for (let t = t0; t < now - 864e5; t += 864e5) days.push(new Date(t));
      for (const d of days) { const y = d.getUTCFullYear(), mo = d.getUTCMonth(), dd = d.getUTCDate(), wd = d.getUTCDay(); if (wd === 0 || wd === 6) continue; const t = nyT(y, mo, dd, 8, 30); if (!t) continue;
        const i = at(t); if (i < 12 || g5[i].t !== t) continue; const rng = g5[i].h - g5[i].l, med = g5.slice(i - 12, i).map(b => b.h - b.l).sort((a, b) => a - b)[6];
        if (wd === 4 && !have.has('Unemployment Claims|' + t)) { const mv = move(t); if (mv) { const r = { title: 'Unemployment Claims', t, impact: 'Medium', backfill: true, ...mv }; NH.events.push(r); have.set(key(r), r); } }
        if (med > 0 && rng >= 2.5 * med) { const mv = move(t); if (mv && !NH.shock.some(x => x.t === t)) NH.shock.push({ t, ...mv }); } }
      for (const [y, mo, dd] of [[2026, 9, 28], [2026, 11, 9]]) { const t = nyT(y, mo, dd, 14, 0); if (t && !have.has('Federal Funds Rate|' + t)) { const mv = move(t); if (mv) { const r = { title: 'Federal Funds Rate', t, impact: 'High', backfill: true, ...mv }; NH.events.push(r); have.set(key(r), r); } } }
      NH.backfill = 1; }
    NH.events = NH.events.filter(e => now - e.t < 400 * 864e5).slice(-600); NH.shock = (NH.shock || []).slice(-200);
    const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null, r1 = v => v == null ? null : +v.toFixed(1);
    const agg = xs => { const d = xs.filter(x => x.m30 < 0), u = xs.filter(x => x.m30 >= 0), ab = k => mean(xs.map(x => Math.abs(x[k])).filter(Number.isFinite)), big = xs.filter(x => Math.abs(x.m5) >= 3);
      return { n: xs.length, down: d.length, avgDn: r1(mean(d.map(x => x.m30))), avgUp: r1(mean(u.map(x => x.m30))), maxDn: d.length ? r1(Math.min(...d.map(x => x.m30))) : null, maxUp: u.length ? r1(Math.max(...u.map(x => x.m30))) : null,
        m5: r1(ab('m5')), m30: r1(ab('m30')), m120: r1(ab('m120')), revert: big.length ? +mean(big.map(x => Math.sign(x.m30) !== Math.sign(x.m5) || Math.abs(x.m30) < 0.5 * Math.abs(x.m5) ? 1 : 0)).toFixed(2) : null,
        last: xs.slice(-4).map(x => ({ t: x.t, a: x.actual || null, f: x.forecast || null, m30: x.m30 })) }; };
    const by = {}; for (const e of NH.events) (by[e.title] = by[e.title] || []).push(e);
    fs.writeFileSync('data/news_stats.json', JSON.stringify({ updated: now, src: 'COMEX gold futures (Yahoo 5-min): price 5/30/120 min after the release vs. just before', events: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, agg(v.sort((a, b) => a.t - b.t))])), generic: NH.shock.length >= 5 ? agg(NH.shock) : null }));
    if (fs.existsSync('logbr')) fs.writeFileSync(HF, JSON.stringify(NH));
    console.log('news stats:', NH.events.length, 'events,', NH.shock.length, 'shocks');
  } catch (e) { out.errors.push('news stats: ' + e.message); console.log('news stats failed', e.message); }

  try { // V36: world news by angle (Fed, US data, dollar, tariffs, China, war, politics, central banks/ETF, gold) → data/news_week.json for the Weekend Bulletin
    const tag = (s, t) => { const m = s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim() : ''; };
    const WF = 'logbr/news_week.json'; let NW = { items: [] }; try { NW = { ...NW, ...JSON.parse(fs.readFileSync(WF, 'utf8')) }; } catch { }
    const span = NW.items.length > 40 ? '2d' : '7d', SC = (globalThis.MGN && globalThis.MGN.scoreHeadline) || (() => ({ s: 0 }));
    const AN = [['fed', '("Federal Reserve" OR FOMC OR Powell OR "Fed officials" OR "rate cut" OR "rate hike")'], ['usdata', '("US inflation" OR "consumer prices" OR CPI OR PCE OR payrolls OR "jobs report" OR "US GDP" OR "retail sales" OR "jobless claims" OR "US economy")'],
      ['dollar', '("US dollar" OR "dollar index" OR "Treasury yields" OR "bond yields" OR "real yields")'], ['tariff', '(tariff OR tariffs OR "trade war" OR "trade deal" OR "trade talks")'],
      ['china', '(China OR Chinese OR PBOC OR yuan) (economy OR gold OR stimulus OR exports OR property OR "central bank")'], ['war', '(war OR missile OR airstrike OR invasion OR ceasefire OR Iran OR Israel OR Ukraine OR Gaza OR Taiwan OR "Middle East") (markets OR gold OR oil OR stocks)'],
      ['politics', '(election OR "government shutdown" OR "government collapse" OR impeachment OR coup OR "debt ceiling" OR resigns OR "no-confidence") (markets OR dollar OR gold OR stocks)'],
      ['cb', '("central bank gold" OR "gold reserves" OR "gold ETF" OR "gold demand" OR "World Gold Council" OR "gold buying" OR "gold imports")'], ['gold', '("gold price" OR "gold prices" OR bullion OR "XAU/USD" OR "gold outlook")']];
    const key = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 90), seen = new Set(NW.items.map(x => key(x.title))); let added = 0;
    for (const [a, q] of AN) {
      try { const x = await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:' + span)}&hl=en-US&gl=US&ceid=US:en`, 'text', 2);
        for (const it of x.split('<item>').slice(1, 41)) { let title = tag(it, 'title'); const src = tag(it, 'source'); if (src && title.endsWith(' - ' + src)) title = title.slice(0, -(src.length + 3)); const t = Date.parse(tag(it, 'pubDate')), k = key(title);
          if (!title || !Number.isFinite(t) || seen.has(k)) continue; seen.add(k); const sc = SC(title); NW.items.push({ t, a, title, source: src, url: tag(it, 'link'), s: +(+sc.s || 0).toFixed(2) }); added++; }
      } catch (e) { out.errors.push(`news ${a}: ${e.message}`); }
      await sleep(400);
    }
    NW.items = NW.items.filter(x => now - x.t < 21 * 864e5).sort((p, q) => q.t - p.t).slice(0, 1500); NW.updated = now;
    if (fs.existsSync('logbr')) fs.writeFileSync(WF, JSON.stringify(NW));
    fs.writeFileSync('data/news_week.json', JSON.stringify({ updated: now, src: 'Google News (robot, every ~2 h)', items: NW.items.filter(x => now - x.t < 15 * 864e5) }));
    console.log('news week:', NW.items.length, 'items, +' + added);
  } catch (e) { out.errors.push('news week: ' + e.message); console.log('news week failed', e.message); }

  try { // V13 signal log + a short readable summary for review
    if (fs.existsSync('logbr')) {
      SLOG.signals = SLOG.signals.filter(x => now - x.t < 120 * 864e5).slice(-3000); SLOG.updated = now;
      fs.writeFileSync(LOGF, JSON.stringify(SLOG));
      const isDone = r => ['win', 'loss', 'open-timeout'].includes(r.status), isWin = r => r.status === 'win' || (r.status === 'open-timeout' && r.R > 0);
      const lines = ['# Metal Guardian robot — signal log', '', `Updated ${new Date(now).toISOString()} · ${SLOG.signals.length} signals (last 120 days). Prices = COMEX + PMEX offset. Full data: signals.json`, '', '| Metal | Kind | Signals | Target | SL | Time-out | No entry | Open | Success | Net R |', '|---|---|---|---|---|---|---|---|---|---|'];
      const g = {}; for (const r of SLOG.signals) (g[r.sym + ' ' + r.kind] = g[r.sym + ' ' + r.kind] || []).push(r);
      for (const [k, a] of Object.entries(g).sort()) { const d = a.filter(isDone), w = d.filter(isWin).length, R = d.reduce((s, r) => s + (r.R || 0), 0);
        lines.push(`| ${k.split(' ')[0]} | ${k.split(' ')[1]} | ${a.length} | ${a.filter(r => r.status === 'win').length} | ${a.filter(r => r.status === 'loss').length} | ${a.filter(r => r.status === 'open-timeout').length} | ${a.filter(r => r.status === 'expired').length} | ${a.filter(r => r.status === 'pending' || r.status === 'triggered').length} | ${d.length ? Math.round(w / d.length * 100) + '%' : '—'} | ${R.toFixed(1)} |`); }
      fs.writeFileSync('logbr/README.md', lines.join('\n') + '\n');
      console.log('signal log:', SLOG.signals.length);
    }
  } catch (e) { console.log('signal log write failed', e.message); }
  console.log('done. alerts:', alerts.length, 'errors:', out.errors);
})().catch(e => { console.error('robot failed', e); process.exitCode = 0; });
