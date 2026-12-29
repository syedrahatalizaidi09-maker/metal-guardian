/* Metal Guardian Pro V5 — Live signal track record.
   Every qualified plan (WATCH BUY/SELL) is recorded with its predicted success %, then judged on later 5m candles:
   triggered? → target 1 or stop first? (same candle touching both counts as a LOSS, conservatively).
   Stored only on this device. */
(function (root) {
  'use strict';
  const KEY = 'mg5_track';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const save = a => { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-1500))); } catch { } };

  function record(an, source, kind = 'swing') {
    const p = an && an.plan; if (!p || !p.entry || !/^(WATCH|SCALP) (BUY|SELL)$/.test(p.state) || !Number.isFinite(p.pWin)) return null;
    const S = an.tfs && an.tfs['15m'], a = kind === 'scalp' ? an.atr : (S ? S.atr[S.last] : 0), list = load();
    const win = kind === 'scalp' ? 20 * 60e3 : 60 * 60e3;
    const dup = list.find(x => (x.kind || 'swing') === kind && x.sym === an.sym && x.side === p.side && Date.now() - x.t < win && Math.abs(x.entry - p.entry) < a);
    if (dup) return null;
    const rec = { id: Date.now() + Math.random().toString(36).slice(2, 6), sym: an.sym, side: p.side, t: Date.now(), price: an.price, entry: p.entry, stop: p.stop, t1: p.t1, rr: p.rr, pWin: p.pWin, comp: an.composite, conf: an.confidence, source, kind, timeStop: p.timeStop || null, immediate: Math.abs(p.entry - an.price) < 0.15 * a, status: 'pending' };
    list.push(rec); save(list); return rec;
  }
  /* Judge open records of one symbol using its 5m bars (must cover the time since the signal).
     V13: also records best/worst move from entry ($), minutes to result and whether TP2 was reached
     (so the Signal report can show *why* a signal failed). */
  function evaluate(sym, bars5, kind = 'swing') {
    if (!bars5 || bars5.length < 10) return 0; const list = load(); let changed = 0;
    const bms = bars5[bars5.length - 1].t - bars5[bars5.length - 2].t, trigMax = kind === 'sc15' ? 5 * 60e3 : kind === 'scalp' || kind === 'zone' || kind === 'zone-info' || kind === 'big' ? 30 * 60e3 : 4 * 3600e3, openMax = kind === 'scalp' ? 2 * 3600e3 : kind === 'sc15' ? 3 * 3600e3 : kind === 'zone' || kind === 'zone-info' ? 3 * 3600e3 : kind === 'big' ? 4 * 3600e3 : 24 * 3600e3;
    for (const r of list) {
      if ((r.kind || 'swing') !== kind || r.sym !== sym || !(r.status === 'pending' || r.status === 'triggered')) continue;
      const after = bars5.filter(b => b.t >= r.t - 1000 && b.closed !== false); // only candles that START after the signal
      if (!after.length) continue; // no closed candle yet (V13 fix: this line was hidden inside the comment above → crash)
      if (after[0].t > r.t + 2 * bms) continue; // data gap — cannot judge fairly yet
      const buy = r.side === 'BUY', dir = buy ? 1 : -1, was = r.status + '|' + r.best + '|' + r.worst;
      for (const b of after) {
        if (r.status === 'pending') {
          const hit = r.immediate || (r.entry > r.price ? b.h >= r.entry : b.l <= r.entry); // V42: price must travel TO the entry (old code had the sides swapped → instant fake fills)
          if (hit) { r.status = 'triggered'; r.trigT = Math.max(b.t, r.t);
            if (!r.immediate) { // V27 (V22 rule): LIMIT filled in this candle → only the stop can count here, never the target
              if (buy ? b.l <= r.stop : b.h >= r.stop) { r.status = 'loss'; r.endT = b.t; r.R = -1; break; }
              continue; } }
          else if (b.t - r.t > trigMax) { r.status = 'expired'; r.endT = b.t; break; } else continue;
        }
        const fav = ((buy ? b.h : b.l) - r.entry) * dir, adv = (r.entry - (buy ? b.l : b.h)) * dir;
        r.best = Math.max(r.best || 0, fav); r.worst = Math.max(r.worst || 0, adv);
        if (r.t2 && (buy ? b.h >= r.t2 : b.l <= r.t2)) r.hitT2 = true;
        const sl = buy ? b.l <= r.stop : b.h >= r.stop, tp = buy ? b.h >= r.t1 : b.l <= r.t1;
        if (sl) { r.status = 'loss'; r.endT = b.t; r.R = -1; r.sameBar = !!tp; break; }
        if (tp) { r.status = 'win'; r.endT = b.t; r.R = r.rr; break; }
        if (b.t - (r.trigT || r.t) > openMax) { r.status = 'open-timeout'; r.endT = b.t; r.exit = b.c; r.R = (b.c - r.entry) * dir / Math.abs(r.entry - r.stop); break; }
      }
      if (r.endT) r.mins = Math.round((r.endT - (r.trigT || r.t)) / 60e3);
      if (was !== r.status + '|' + r.best + '|' + r.worst) changed++;
    }
    if (changed) save(list); // V13: no write when nothing changed (saves phone storage + cloud sync)
    return changed;
  }
  /* V13: one rule everywhere — a time-out counts by its R (profit → win, loss → loss). */
  const isDone = r => r.status === 'win' || r.status === 'loss' || r.status === 'open-timeout';
  const isWin = r => r.status === 'win' || (r.status === 'open-timeout' && r.R > 0);
  function stats(kind) {
    const list = load().filter(r => !kind || (r.kind || 'swing') === kind), done = list.filter(isDone);
    const wins = done.filter(isWin).length, netR = done.reduce((s, r) => s + (r.R || 0), 0);
    const pred = done.length ? done.reduce((s, r) => s + r.pWin, 0) / done.length : null;
    return { total: list.length, pending: list.filter(r => r.status === 'pending' || r.status === 'triggered').length, expired: list.filter(r => r.status === 'expired').length, done: done.length, wins, losses: done.length - wins, winRate: done.length ? wins / done.length : null, predicted: pred, netR, avgR: done.length ? netR / done.length : null, list };
  }
  /* V7: add a ready-made record (quality signals) */
  function add(rec) { const list = load(); if (list.some(x => x.id === rec.id)) return null; list.push({ status: 'pending', immediate: true, ...rec }); save(list); return rec; }
  function list(kind, setup) { return load().filter(r => (!kind || (r.kind || 'swing') === kind) && (!setup || r.setup === setup)); }
  function statsOf(arr) { const done = arr.filter(isDone); const wins = done.filter(isWin).length; const netR = done.reduce((s, r) => s + (Number.isFinite(r.R) ? r.R : 0), 0); return { total: arr.length, open: arr.filter(r => r.status === 'pending' || r.status === 'triggered').length, done: done.length, wins, losses: done.length - wins, winRate: done.length ? wins / done.length : null, netR }; }
  function clear() { save([]); }
  root.MGT = { record, evaluate, stats, clear, add, list, statsOf, isDone, isWin, KEY };
})(typeof window !== 'undefined' ? window : globalThis);
