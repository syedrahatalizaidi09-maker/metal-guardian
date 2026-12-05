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
