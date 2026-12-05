const fs = require('fs');
function loadEngine(path) { delete globalThis.MGE; delete globalThis.MGI; const src = fs.readFileSync(path, 'utf8'); new Function(src).call(globalThis); return { E: globalThis.MGE, I: globalThis.MGI }; }
function toBars(rows) { return rows.map(([t, o, h, l, c, v]) => { const rng = h - l, pos = rng > 0 ? (c - l) / rng : 0.5, vv = v || 1; return { t, o, h, l, c, v: vv, tb: vv * (0.15 + 0.7 * pos), hasFlow: true, closed: true }; }); }
function agg(bars, ms, upto) { // aggregate bars with t < upto into tf buckets; last bucket may be partial
  const out = []; let cur = null;
  for (const b of bars) { if (b.t >= upto) break; const k = Math.floor(b.t / ms) * ms;
    if (!cur || cur.t !== k) { if (cur) out.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, tb: b.tb, hasFlow: true, closed: true }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; cur.tb += b.tb; } }
  if (cur) { cur.closed = cur.t + ms <= upto; out.push(cur); } return out;
}
function lastIdx(bars, t) { let lo = 0, hi = bars.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].t < t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
/* Walk forward from time t0 using bars (1m or 5m). Returns outcome for a plan. */
function judge(p, bars, t0, opt) {
  const dir = p.side === 'BUY' ? 1 : -1, i0 = lastIdx(bars, t0) + 1; let entered = false, ent = null, tEnt = null, mfe = 0, mae = 0, risk = null;
  const trigMax = t0 + opt.trigMs, openMax = opt.openMs;
  for (let i = i0; i < bars.length; i++) { const b = bars[i];
    if (!entered) { if (b.t > trigMax) return { status: 'expired' };
      if (opt.immediate || (dir > 0 ? b.h >= p.entry : b.l <= p.entry)) { entered = true; ent = opt.immediate ? p.price : p.entry; tEnt = b.t; risk = Math.abs(ent - p.stop); if (opt.immediate) { /* fill at signal price, judge from this bar */ } } else continue; }
    const fav = dir > 0 ? b.h - ent : ent - b.l, adv = dir > 0 ? ent - b.l : b.h - ent; mfe = Math.max(mfe, fav / risk); mae = Math.max(mae, adv / risk);
    const hitSL = dir > 0 ? b.l <= p.stop : b.h >= p.stop, hit1 = dir > 0 ? b.h >= p.t1 : b.l <= p.t1, hit2 = p.t2 && (dir > 0 ? b.h >= p.t2 : b.l <= p.t2);
    if (hitSL) return { status: 'loss', R: -1, mins: (b.t - tEnt) / 60e3, mfe, mae, ent, hit2: false };
    if (hit1) { // continue to see if T2 reached before stop (moving SL to entry)
      let t2 = false; for (let j = i; j < bars.length && bars[j].t - b.t < openMax; j++) { const c = bars[j]; if (p.t2 && (dir > 0 ? c.h >= p.t2 : c.l <= p.t2)) { t2 = true; break; } if (j > i && (dir > 0 ? c.l <= ent : c.h >= ent)) break; }
      return { status: 'win', R: Math.abs(p.t1 - ent) / risk, mins: (b.t - tEnt) / 60e3, mfe, mae, ent, hit2: t2 }; }
    if (b.t - tEnt > openMax) { const R = (b.c - ent) * dir / risk; return { status: 'timeout', R, mins: (b.t - tEnt) / 60e3, mfe, mae, ent }; }
  }
  return { status: entered ? 'open' : 'pending' };
}
module.exports = { loadEngine, toBars, agg, lastIdx, judge };
