/* ===== Metal Guardian robot — runs on GitHub's servers (Actions) every ~10 minutes =====
   1) Collects COMEX futures (≈ PMEX), Dollar Index, US 10Y, CFTC positioning, calendar and news → data/market.json (read by the app)
   2) Runs the same analysis engine as the app on COMEX gold & silver
   3) Sends phone alerts through ntfy (topic kept in the GitHub secret NTFY_TOPIC)
   Alert memory is kept in data/state.json on the website so the same alert is not sent twice. */
const fs = require('fs');
const I = globalThis.MGI, E = globalThis.MGE;
const TOPIC = (process.env.NTFY_TOPIC || '').trim(), SITE = (process.env.SITE_URL || '').replace(/\/?$/, '/');
const OFFSET = { XAU: +process.env.PMEX_OFFSET || 0, XAG: +process.env.PMEX_OFFSET_SILVER || 0 };
const UA = { 'User-Agent': 'Mozilla/5.0 (MetalGuardian robot)', Accept: '*/*' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  if (!state.hello) { state.hello = true; alerts.push({ title: 'Metal Guardian robot connected', msg: `Robot chal raha hai. Har ~10 min Gold/Silver check hoga. ${pkt(now)} PKT`, pr: 3, tags: ['white_check_mark'] }); }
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
  for (const [sym, ysym, nm] of [['XAU', 'GC%3DF', 'GOLD'], ['XAG', 'SI%3DF', 'SILVER']]) {
    try {
      const b5 = await yahooBars(ysym, '5m', '5d'), b60 = await yahooBars(ysym, '60m', '60d'), off = OFFSET[sym];
      const sh = arr => arr.map(b => ({ ...b, o: b.o + off, h: b.h + off, l: b.l + off, c: b.c + off }));
      const bars = { '5m': sh(b5), '15m': I.aggregate(sh(b5), 900e3).map(b => ({ ...b, closed: b.t + 900e3 <= now })), '1h': sh(b60), '4h': I.aggregate(sh(b60), 14400e3).map(b => ({ ...b, closed: b.t + 14400e3 <= now })) };
      const price = bars['5m'][bars['5m'].length - 1].c, dp = sym === 'XAG' ? 3 : 2;
      const an = E.analyze({ sym, bars, price, news, macro, marketOpen: open, source: 'COMEX futures (Yahoo)' }, []);
      results[sym] = { price, state: an.plan.state, composite: an.composite, confidence: an.confidence };
      console.log(sym, f(price, dp), an.plan.state, 'comp', f(an.composite * 100, 0), 'conf', f(an.confidence * 100, 0));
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
          send(`q:${s.key}:${s.stage}`, 1440, `★ ${s.side} ${nm} — ${stage} · ${f(stt.win * 100, 0)}%`, `${s.name}\nEntry ~${f(e, dp)} · SL ${f(sl, dp)} · TP1 ${f(tp, dp)} (book 50%) · TP2 ${f(tp2, dp)}\n${s.stage === 'PATTERN' ? `Confirmation at ${pkt(s.confirmAt)} PKT` : `Valid till ${pkt(s.validUntil)} PKT`} · hold max 24h\n${s.checks.map(c => (c.req ? (c.ok === true ? '✅ ' : c.pending ? '⏳ ' : '↩ ') : c.ok ? '➕ ' : '➖ ') + c.t).join('\n')}${warn.length ? '\n' + warn.join('\n') : ''}\nTested this stage: ${stt.n} trades, ${f(stt.win * 100, 0)}% (${stt.period}). Guarantee nahi.\nCOMEX price (≈PMEX${off ? ', offset applied' : ''}) · ${pkt(now)} PKT`, 5, [d > 0 ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend']);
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
  console.log('done. alerts:', alerts.length, 'errors:', out.errors);
})().catch(e => { console.error('robot failed', e); process.exitCode = 0; });
