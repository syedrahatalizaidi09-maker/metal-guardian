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
