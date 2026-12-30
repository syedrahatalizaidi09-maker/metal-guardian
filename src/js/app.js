/* Metal Guardian Pro V5 — application controller. No orders are ever placed. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id), E = window.MGE, D = window.MGD, N = window.MGN, M = window.MGM, T = window.MGT, fx = E.fx, isNum = window.MGI.isNum;
  const LS = { get(k, d) { try { const v = localStorage.getItem('mg5_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('mg5_' + k, JSON.stringify(v)); } catch { } } };
  /* V13: save a file on the phone. Inside the Android app the WebView cannot download blob: links,
     so the file goes through MGAndroid.saveFile (Downloads folder). Returns a short status text. */
  function saveFile(name, mime, text) {
    const A = window.MGAndroid;
    if (A && typeof A.saveFile === 'function') { try { return String(A.saveFile(name, mime, text)); } catch (e) { return 'ERR:' + e.message; } }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return 'BROWSER'; }
    catch (e) { return 'ERR:' + e.message; }
  }
  function shareFile(name, mime, text) { const A = window.MGAndroid; if (A && typeof A.shareFile === 'function') { try { return String(A.shareFile(name, mime, text)); } catch (e) { return 'ERR:' + e.message; } } return 'NOSHARE'; }
  window.MGReportIO = { saveFile: (...x) => saveFile(...x), shareFile: (...x) => shareFile(...x), saveMsg: (...x) => saveMsg(...x) };
  const canShare = () => !!(window.MGAndroid && typeof window.MGAndroid.shareFile === 'function');
  const oldApp = () => !!(window.MGAndroid && typeof window.MGAndroid.saveFile !== 'function');
  function saveMsg(r, name) {
    if (r === 'BROWSER') return `✅ ${name} download ho gayi — phone ke Downloads folder mein dekhein.`;
    if (r.startsWith('ERR')) return `❌ File save nahi hui (${r.slice(4)}). "Share" button try karein.`;
    return `✅ Saved: ${r} — Files app → Downloads mein "${name}".`;
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pkt = (t, o = {}) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true, ...o }).format(new Date(t));
  /* PMEX price mode: all analysis runs on Binance data shifted by (PMEX − Binance).
     Offset source: manual MT5 calibration (< 36 h old) → automatic COMEX-futures basis → none. */
  const activeOffset = sym => { const m = st.pmex[sym]; if (m && isNum(m.off) && Date.now() - m.t < 36 * 3600e3) return { off: m.off, src: 'manual MT5 calibration', t: m.t }; const a = st.autoOff[sym]; if (a && isNum(a.off)) return { off: a.off, src: `auto · COMEX ${sym === 'XAG' ? 'SI' : 'GC'} futures`, t: a.t }; return null; };
  function computeAutoOffset(sym, raw5) {
    const ser = M.state.series[sym === 'XAG' ? 'si' : 'gc']; if (!ser || !raw5 || raw5.length < 20) return;
    const m = new Map(raw5.map(b => [b.t, b.c])), diffs = [];
    for (let i = ser.length - 1; i >= 0 && diffs.length < 6; i--) { const k = Math.floor(ser[i].t / 300e3) * 300e3; if (m.has(k)) diffs.push({ d: ser[i].c - m.get(k), t: k }); }
    if (diffs.length < 3) return; const sorted = diffs.map(x => x.d).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
    if (Math.abs(med) / raw5[raw5.length - 1].c > 0.04) return; // sanity: >4% means wrong contract/symbol
    st.autoOff[sym] = { off: med, t: diffs[0].t };
  }
  function shifted(d, off) {
    if (!off) return d; const sb = b => ({ ...b, o: b.o + off, h: b.h + off, l: b.l + off, c: b.c + off }), bars = {};
    for (const tf in d.bars) bars[tf] = d.bars[tf].map(sb);
    const book = d.book ? { ...d.book, mid: d.book.mid + off, walls: d.book.walls.map(w => ({ ...w, price: w.price + off })) } : d.book;
    return { ...d, bars, book, price: d.price + off };
  }
  const pmOff = () => { if (st.pmMode) return null; const o = st.pmex[st.sym]; return o && isNum(o.off) ? o : null; };
  const pmTag = (v, dp) => { const o = pmOff(); return o && isNum(v) ? `<span class="pm">PMEX ≈ ${fx(v + o.off, dp)}</span>` : ''; };
  const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + 's' : s < 3600 ? Math.round(s / 60) + 'm' : (s / 3600).toFixed(1) + 'h'; };
  const TF_MS = { '1m': 60e3, '3m': 180e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3 };

  const st = {
    sym: 'XAU', tf: '15m', itf: '15m', sub: 'rsi', cone: true, planOn: true,
    prov: LS.get('prov', 'auto'), keys: { td: LS.get('tdKey', ''), fh: LS.get('fhKey', '') },
    data: null, an: null, news: null, snaps: { XAU: [], XAG: [] }, seen: new Set(LS.get('seen', [])), log: LS.get('log', []),
    sound: LS.get('sound', true), notify: false, oppMin: +LS.get('oppMin3', 0.5), popOn: LS.get('popOn3', true), qOn: LS.get('qOn', true), q: {}, dp: {}, adv: LS.get('adv', false), scGap: +LS.get('scGap', 20), myTrade: LS.get('mytrade', null), other: null, lastScalpPop: 0, tbAlarmT: null, scanBoth: LS.get('scanBoth', true), lastOpp: {}, voice: LS.get('voice', false), minSev: +LS.get('minSev', 2), stream: null, wsStatus: 'off',
    scalp: LS.get('scalp', false), sc: null, alarmT: null, wake: null, pmex: LS.get('pmex', {}), pmMode: LS.get('pmMode', true), autoOff: {}, offNow: null, trades: [], bookHist: [], spot: null, loadId: 0, loading: false, errors: [], firstRun: {}, quoteHist: [], lastAnalysis: 0, dirty: false
  };
  let audio = null;

  /* ---------------- navigation ---------------- */
  let nav = function (v) {
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'v-' + v));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    $('side').classList.remove('open'); window.scrollTo({ top: 0 }); st.view = v; document.body.dataset.view = v; renderPages();
    if (v === 'alerts') { $('alertCount').classList.remove('on'); }
    if (v === 'scalp' && st.data) { st.lastAnalysis = 0; st.dirty = true; }
  };
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => nav(b.dataset.view)));
  document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); nav(g.dataset.go); } });
  $('menuBtn').addEventListener('click', () => $('side').classList.toggle('open'));
  const toast = m => { st.toastCtx = null; const t = $('toast'); t.innerHTML = m + '<small class="tapd">👆 Tap — poori detail</small>'; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 8000); };
  function setStatus(code, txt, sub) { $('feedStatus').textContent = txt; $('sideStatus').textContent = txt; $('feedAge').textContent = sub || ''; for (const id of ['pulse', 'sideDot']) $(id).className = (id === 'pulse' ? 'pulse ' : 'dot ') + (code === 'ok' ? 'ok' : code === 'bad' ? 'bad' : ''); }

  /* ---------------- data loading ---------------- */
  async function load() {
    if (st.loading) return; st.loading = true; const id = ++st.loadId, sym = st.sym; if (!st.data) setStatus('', 'LOADING');
    const order = st.prov === 'auto' ? ['binance', 'twelve'] : [st.prov]; let data = null; const errs = [];
    for (const p of order) {
      try { data = p === 'binance' ? await D.binance.load(sym) : await D.twelve.load(sym, st.keys.td); data.provider = p; break; }
      catch (e) { errs.push(`${p === 'binance' ? 'Binance' : 'Twelve Data'}: ${e.message}`); }
    }
    if (!data) { try { const q = await D.spotQuote(sym); data = { bars: {}, price: q.price, priceTime: q.time, source: q.source, provider: 'spot' }; } catch (e) { errs.push('Spot quote: ' + e.message); } }
    st.loading = false; if (id !== st.loadId || sym !== st.sym) return;
    st.errors = errs;
    if (!data) { setStatus('bad', 'OFFLINE', 'all sources failed'); banner('bad', 'ALL DATA SOURCES FAILED — analysis blocked. ' + esc(errs.join(' · '))); return; }
    st.data = data; $('sideSource').textContent = data.source;
    if (data.provider === 'binance') ensureStream(); else closeStream();
    analyzeNow();
  }
  async function pollSpot() {
    try {
      const q = await D.spotQuote(st.sym); st.spot = q; const d = st.data; if (!d) return;
      if (d.provider !== 'binance') { // drive live price from spot quote
        d.price = q.price; d.priceTime = Date.now(); for (const tf in d.bars) touchBar(d.bars[tf], tf, Date.now(), q.price, 0, false, false);
        st.quoteHist.push({ t: Date.now(), p: q.price }); st.quoteHist = st.quoteHist.filter(x => Date.now() - x.t < 6 * 60e3); liveDetect(); st.dirty = true;
      }
    } catch (e) { }
  }
  function touchBar(bars, tf, t, p, q, buy, flow) {
    if (!bars || !bars.length) return; const ms = TF_MS[tf], k = Math.floor(t / ms) * ms, last = bars[bars.length - 1];
    if (k > last.t) { last.closed = true; bars.push({ t: k, o: p, h: p, l: p, c: p, v: q, tb: buy ? q : 0, hasFlow: flow, closed: false }); if (bars.length > 1200) bars.shift(); }
    else if (k === last.t) { last.h = Math.max(last.h, p); last.l = Math.min(last.l, p); last.c = p; last.v += q; if (buy) last.tb += q; }
  }
  function ensureStream() {
    if (st.stream && st.stream.sym === st.sym) return; closeStream(); const sym = st.sym;
    const s = D.binance.stream(sym, {
      status: x => { st.wsStatus = x; },
      trade: tr => { if (sym !== st.sym || !st.data) return; const d = st.data; d.price = tr.p; d.priceTime = Date.now(); for (const tf in d.bars) touchBar(d.bars[tf], tf, tr.t, tr.p, tr.q, tr.buy, true); st.trades.push(tr); if (st.trades.length > 6000) st.trades.splice(0, 2000); st.dirty = true; },
      price: x => { if (sym !== st.sym || !st.data) return; const d = st.data; d.price = x.p; d.priceTime = Date.now(); for (const tf in d.bars) touchBar(d.bars[tf], tf, Date.now(), x.p, 0, false, true); st.dirty = true; },
      kline: k => { if (sym !== st.sym || !st.data) return; const b = st.data.bars['1m']; if (!b) return; const i = b.findIndex(x => x.t === k.t); if (i >= 0) b[i] = k; },
      book: bk => { if (sym !== st.sym || !st.data || !bk) return; st.data.book = bk; st.bookHist.push({ t: Date.now(), imb: bk.imbalance }); st.bookHist = st.bookHist.filter(x => Date.now() - x.t < 120e3); }
    });
    s.sym = sym; st.stream = s;
  }
  function closeStream() { if (st.stream) { st.stream.close(); st.stream = null; st.wsStatus = 'off'; } }

  /* ---------------- live (tick-level) shift detection ---------------- */
  function liveDetect() {
    const an = st.an, now = Date.now(); if (!an || !an.proj) return; const sig = an.proj.sigmaMin, dp = an.dp, evs = [];
    const series = st.data.provider === 'binance' ? st.trades.map(x => ({ t: x.t, p: x.p })) : st.quoteHist;
    if (series.length > 5) {
      const pNow = series[series.length - 1].p; const past = series.find(x => x.t >= now - 62e3) || series[0];
      if (now - past.t > 30e3) { const z = Math.log(pNow / past.p) / (sig * Math.sqrt(Math.max(0.5, (now - past.t) / 60e3)));
        if (Math.abs(z) >= 3.2) evs.push({ key: `SUDDEN:${Math.floor(now / 120e3)}`, type: 'SUDDEN_MOVE', dir: Math.sign(z), sev: 3, tf: 'LIVE', t: now, text: `SUDDEN ${z > 0 ? 'SPIKE UP' : 'DROP'}: ${z > 0 ? '+' : ''}${fx(pNow - past.p, dp)} in ${Math.round((now - past.t) / 1000)}s (${fx(Math.abs(z), 1)}σ) — watch for continuation vs. reversal` }); }
    }
    if (st.data.provider === 'binance' && st.trades.length > 50 && now - st.trades[0].t > 4 * 60e3) {
      let v30 = 0, b30 = 0, vAll = 0; const from = now - 5 * 60e3;
      for (const x of st.trades) { if (x.t < from) continue; vAll += x.q; if (x.t >= now - 30e3) { v30 += x.q; if (x.buy) b30 += x.q; } }
      const avg30 = (vAll - v30) / 9, rv = avg30 > 0 ? v30 / avg30 : 0; if (rv >= 5 && rv <= 50) { const bp = b30 / v30; evs.push({ key: `VBURST:${Math.floor(now / 300e3)}`, type: 'VOLUME_BURST', dir: bp > 0.6 ? 1 : bp < 0.4 ? -1 : 0, sev: 1, tf: 'LIVE', t: now, text: `Volume burst ${fx(rv, 1)}× normal in 30s — ${fx(bp * 100, 0)}% buyers (log only)` }); }
    }
    /* V11: order-book flips removed — they were noise (167 per day, no predictive value) */
    if (evs.length) handleEvents(evs, false);
  }

  /* ---------------- analysis ---------------- */
  function analyzeNow() {
    const d = st.data; if (!d) return; st.lastAnalysis = Date.now(); st.dirty = false;
    st.news = N.summarize();
    if (d.provider === 'spot') { st.an = null; renderAll(); return; }
    let an;
    try {
      st.macro = M.summarize(st.sym, d.bars['5m']);
      computeAutoOffset(st.sym, d.bars['5m']);
      st.offNow = st.pmMode ? activeOffset(st.sym) : null;
      var sd = shifted(d, st.offNow ? st.offNow.off : 0);
      an = E.analyze({ sym: st.sym, bars: sd.bars, price: sd.price, book: sd.book, oi: d.oi, takerRatio: d.takerRatio, news: st.news, macro: st.macro, spotRef: st.spot, marketOpen: D.spotMarketOpen(), source: d.source }, st.snaps[st.sym]);
    } catch (e) { console.error(e); banner('bad', 'Analysis error: ' + esc(e.message)); return; }
    st.an = an; const snaps = st.snaps[st.sym]; snaps.push({ time: Date.now(), composite: an.composite }); while (snaps.length && Date.now() - snaps[0].time > 40 * 60e3) snaps.shift();
    const silent = !st.firstRun[st.sym]; st.firstRun[st.sym] = true;
    const fresh = an.events.filter(e => Date.now() - e.t < 2.2 * (TF_MS[e.tf] || 15 * 60e3));
    handleEvents(fresh.concat(newsEvents()), silent);
    // V15: untested composite 'swing' signals are no longer recorded or shown (live 27% win)
    if (!silent) runQuality(st.sym, sd.bars, sd.price); else setTimeout(() => runQuality(st.sym, sd.bars, sd.price), 0);
    runNarrator(st.sym, sd.bars, sd.price);
    if (st.scalp || st.view === 'scalp') {
      try { st.sc = E.analyzeScalp({ sym: st.sym, bars: sd.bars, price: sd.price, book: sd.book, news: st.news, marketOpen: D.spotMarketOpen() });
        if (st.sc.ok) { st.sc.dp = an.dp; /* V15: old 1-min scalp model not recorded/popped (live 30% win) */ } } catch (e) { console.warn(e); }
    }
    renderAll();
    // V27: untested composite popups stay off (popOn now only gates tested signals' sound, see showOpp)
  }
  function newsEvents() {
    const n = st.news, out = [], now = Date.now(); if (!n) return out;
    for (const h of n.breaking.slice(0, 5)) out.push({ h, key: 'NEWS:' + h.title.slice(0, 80), type: 'NEWS', dir: Math.sign(h.s), sev: Math.abs(h.s) >= 0.6 ? 3 : 2, tf: 'NEWS', t: h.t, text: `BREAKING: ${h.title} (${h.source}) → ${h.s > 0.15 ? 'bullish' : h.s < -0.15 ? 'bearish' : 'unclear'} for metals` });
    for (const sp of (n.surprises || [])) out.push({ key: `SURP:${sp.title}:${sp.t}`, type: 'DATA_SURPRISE', dir: sp.sp.dir, sev: 3, tf: 'NEWS', t: now, text: `${sp.title}: ${sp.sp.text}` });
    for (const e of n.upcoming.filter(e => e.impact === 'High' && /^(US|USD)$/.test(e.country || 'USD'))) { // V34: only US events move gold enough
      const dt = e.t - now;
      if (dt > 0 && dt <= 30 * 60e3) out.push({ key: `EV30:${e.title}:${e.t}`, type: 'EVENT_SOON', dir: 0, sev: 2, tf: 'NEWS', t: now, text: `${e.title} (${e.country || 'US'}) in ${Math.ceil(dt / 60e3)} min — volatility & spread risk` });
      if (dt <= 0 && dt > -20 * 60e3 && st.data && st.data.bars['1m']) { // reaction measurement
        const b = st.data.bars['1m'], pre = b.filter(x => x.t <= e.t).pop(); const a15 = st.an && st.an.tfs['15m'] ? st.an.tfs['15m'].atr[st.an.tfs['15m'].last] : NaN;
        if (pre && isNum(a15) && -dt >= 3 * 60e3) { const mv = st.data.price - pre.c, r = mv / a15; if (Math.abs(r) >= 0.8) out.push({ key: `EVR:${e.title}:${e.t}`, type: 'EVENT_REACTION', dir: Math.sign(mv), sev: Math.abs(r) >= 1.5 ? 3 : 2, tf: 'NEWS', t: now, text: `Market reacted ${mv > 0 ? '+' : ''}${fx(mv, st.an.dp)} (${fx(r, 1)}× ATR) to ${e.title}${e.actual ? ` — actual ${e.actual} vs fcst ${e.forecast ?? '—'}` : ''}` }); }
      }
    }
    return out;
  }
  function handleEvents(list, silent) {
    let added = 0;
    for (const e of list) {
      if (st.seen.has(e.key)) continue; st.seen.add(e.key); added++;
      const item = { ...e, sym: st.sym, at: Date.now(), price: st.data ? st.data.price + (st.offNow ? st.offNow.off : 0) : null }; st.log.unshift(item);
      if (!silent) fire(item);
    }
    if (added) { st.log = st.log.slice(0, 300); LS.set('log', st.log); LS.set('seen', [...st.seen].slice(-800)); renderFeed(); if (st.view !== 'alerts') { const c = $('alertCount'); c.textContent = '•'; c.classList.add('on'); } }
  }
  /* ---- V12: alerts inbox — every popup / notification is kept here so a missed one can be read later ---- */
  st.inbox = LS.get('inbox', []);
  function inboxAdd(lvl, sym, title, body) {
    st.inbox.unshift({ t: Date.now(), lvl, sym: sym || '', title: String(title || ''), body: String(body || ''), read: false });
    st.inbox = st.inbox.slice(0, 200); LS.set('inbox', st.inbox); renderInboxBadge();
  }
  function renderInboxBadge() { const n = st.inbox.filter(x => !x.read).length, b = $('inboxN'); if (b) { b.textContent = n > 99 ? '99+' : n; b.style.display = n ? '' : 'none'; } }
  const LOUD_TYPES = new Set(['NEWS', 'DATA_SURPRISE', 'EVENT_SOON', 'EVENT_REACTION', 'MARKET', 'SESSION', 'NEWS_RELEASE', 'ZONE_SCALP']);
  function fire(e) {
    if (!LOUD_TYPES.has(e.type) || e.sev < 2) return;
    if (e.type === 'EVENT_SOON' && !/\((US|USD)\)/.test(e.text)) return; // V27: only US news warns // V11: indicator events / volume / book are log-only (no popups)
    toast(`<b>${esc(e.sym)} · ${esc(e.type.replace(/_/g, ' '))}</b><br>${esc(e.text)}`); inboxAdd('soft', e.sym, `${nmOf(e.sym)}: ${e.type.replace(/_/g, ' ')}`, e.text + (e.h ? '\n' + headlineImpact(e.h).join('\n') : '')); st.toastCtx = e.h ? { news: e.h } : null;
    if (e.sev < st.minSev) return;
    if (st.sound) tone(e.dir, e.sev); if (navigator.vibrate && e.sev >= 3 && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate([120, 60, 120]);
    if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(`${e.sym === 'XAU' ? 'Gold' : 'Silver'}: ${e.type.replace(/_/g, ' ')}`, { body: e.text, icon: 'icon-192.png', tag: e.key }); } catch { } }
    if (st.voice && e.sev >= 3 && 'speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(`${e.sym === 'XAU' ? 'Gold' : 'Silver'}. ${e.text.split('—')[0]}`); u.rate = 1; speechSynthesis.speak(u); }
  }
  /* Opportunity alarm: its own loud melody (BUY rising, SELL falling), repeating until the popup is dismissed (max 3 min). */
  function melody(dir) {
    if (!audio || NAT) return; const notes = dir > 0 ? [784, 988, 1175, 1568] : dir < 0 ? [1568, 1175, 988, 784] : [988, 988, 988, 988];
    notes.forEach((f, k) => { const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + k * 0.13; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.45, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.13); });
  }
  function alarmStart(dir) { alarmStop(); $('opp').classList.add('alarm'); if (!st.sound) return; const t0 = Date.now(); melody(dir); st.alarmT = setInterval(() => { if (Date.now() - t0 > 180e3) return alarmStop(); melody(dir); if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate([300, 120, 300]); }, 3500); $('opp').classList.add('alarm'); }
  function alarmStop() { if (st.alarmT) clearInterval(st.alarmT); st.alarmT = null; $('opp').classList.remove('alarm'); try { if (window.MGAndroid && window.MGAndroid.silence) window.MGAndroid.silence(); } catch { } }
  function tone(dir, sev) {
    if (!audio || NAT) return; const seq = dir > 0 ? [523, 659] : dir < 0 ? [659, 523] : [700, 700]; const n = sev >= 3 ? 2 : 1; // soft ping (alarms are separate)
    seq.slice(0, n).forEach((f, k) => { const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + k * 0.16; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14); o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.15); });
  }

  /* ---------------- rendering ---------------- */
  const chart = new window.MGChart($('chart'), $('tip'));
  function banner(cls, html) { const b = $('banner'); b.className = 'banner ' + (cls || ''); b.innerHTML = html; }
  function renderAll() { renderHome(); renderSignals(); renderMarket(); renderQuality(); renderPlan(); renderSession(); renderScalp(); renderMacro(); renderTrack(); renderOutlook(); renderTop(); renderChart(); renderPlan(); renderProjection(); renderMTF(); renderNewsMini(); renderFeed(); renderPages(); }
  function renderMacro() {
    const m = st.macro; if (!m) return; const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    const ch = (x, unit, d) => `${x >= 0 ? '+' : ''}${fx(x, d)}${unit}`, col = (v, invert) => { const g = invert ? v < 0 : v > 0; return Math.abs(v) < 1e-9 ? '' : g ? 'good' : 'bad'; };
    let h = '';
    if (m.dxy) h += row(`US Dollar Index${m.dxy.stale ? ' <span class="warn">(market closed)</span>' : ''}`, `${fx(m.dxy.last, 2)} · <span class="${col(m.dxy.ch1Pct, true)}">1h ${ch(m.dxy.ch1Pct, '%', 2)}</span> · <span class="${col(m.dxy.ch4Pct, true)}">4h ${ch(m.dxy.ch4Pct, '%', 2)}</span>`);
    if (m.tnx) h += row(`US 10Y yield${m.tnx.stale ? ' <span class="warn">(closed)</span>' : ''}`, `${fx(m.tnx.last, 3)}% · <span class="${col(m.tnx.ch1, true)}">1h ${ch(m.tnx.ch1 * 100, ' bp', 1)}</span> · <span class="${col(m.tnx.ch4, true)}">4h ${ch(m.tnx.ch4 * 100, ' bp', 1)}</span>`);
    if (m.fut) { const basis = st.data ? m.fut.last - st.data.price : NaN; h += row(m.futName, `${fx(m.fut.last, st.sym === 'XAG' ? 3 : 2)} · vs Binance ${isNum(basis) ? (basis >= 0 ? '+' : '') + fx(basis, 2) : '—'}`); }
    if (isNum(m.corr)) h += row('Gold vs Dollar (2-day correlation)', `${fx(m.corr, 2)} ${m.corr < -0.3 ? '· moving opposite (normal)' : m.corr > 0.2 ? '· <span class="warn">moving together (unusual)</span>' : '· weak link now'}`);
    if (m.cot) h += row(`Funds positioning (CFTC, ${m.cot.date})`, `net ${m.cot.net > 0 ? 'LONG' : 'SHORT'} ${fx(Math.abs(m.cot.net), 0)} · ${fx(m.cot.netPct, 1)}% of OI · wk ${m.cot.change >= 0 ? '+' : ''}${fx(m.cot.change, 0)}`);
    $('macroBox').innerHTML = (h ? `<p class="muted">${esc(m.read)}</p>` + h : '') || `<p class="hint">Macro data abhi nahi mila — data robot ka agla run 10–60 min mein. (${esc(m.errors.slice(0, 2).join(' · '))})</p>`;
    $('macroPill').textContent = m.verified ? (m.score > 0.25 ? 'TAILWIND' : m.score < -0.25 ? 'HEADWIND' : 'NEUTRAL') : 'WAITING'; $('macroPill').className = 'pill ' + (m.score > 0.25 ? 'g' : m.score < -0.25 ? 'r' : 'a');
    $('macroNote').innerHTML = `${esc(m.read)}${m.cotRead ? ' · ' + esc(m.cotRead) : ''}. COMEX futures are usually closer to the PMEX price than Binance. Yahoo data may lag ~10–15 min.`;
  }
  function renderTrack() {
    const t = T.stats(), row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    $('trackPill').textContent = t.done ? `${fx(t.winRate * 100, 0)}% HIT · ${t.done} closed` : `${t.total} recorded`;
    $('trackBox').innerHTML = row('Signals recorded', t.total) + row('Open / waiting', t.pending) + row('Wins / losses', `<span class="good">${t.wins}</span> / <span class="bad">${t.losses}</span>`) + row('Actual hit rate', t.winRate === null ? 'needs closed trades' : fx(t.winRate * 100, 0) + '%') + row('Predicted (avg)', t.predicted === null ? '—' : fx(t.predicted * 100, 0) + '%') + row('Net result', t.done ? `<span class="${t.netR >= 0 ? 'good' : 'bad'}">${t.netR >= 0 ? '+' : ''}${fx(t.netR, 2)} R</span>` : '—');
    const dpOf = s => s === 'XAG' ? 3 : 2, lab = { win: '✅ WIN', loss: '❌ LOSS', pending: '⏳ waiting trigger', triggered: '▶ in trade', expired: '⌛ not triggered', 'open-timeout': '⌛ timeout' };
    $('trackList').innerHTML = t.list.slice().reverse().slice(0, 12).map(r => `<div><b class="${r.side === 'BUY' ? 'good' : 'bad'}">${r.sym} ${r.kind === 'scalp' ? 'SCALP ' : ''}${r.side}</b> · ${lab[r.status] || r.status} <small>${pkt(r.t, { day: '2-digit', month: 'short' })} · predicted ${fx(r.pWin * 100, 0)}%</small><br><small>entry ${fx(r.entry, dpOf(r.sym))} · SL ${fx(r.stop, dpOf(r.sym))} · T1 ${fx(r.t1, dpOf(r.sym))} · R:R ${fx(r.rr, 2)}</small></div>`).join('') || '<p class="hint">No signals yet. Each WATCH BUY/SELL plan is recorded and judged automatically on later candles (only while the app is open).</p>';
  }
  function renderOutlook() {
    const an = st.an, el = $('outlook'); if (!an || !an.odds || !an.proj) { $('olTitle').textContent = st.data && st.data.provider === 'spot' ? 'Candles unavailable — no outlook' : 'Analysing…'; return; }
    const dp = an.dp, o = an.odds, pj = an.proj, n = st.news, p = an.plan, pf = v => fx(v, dp), pmx = v => pmOff() ? ` (PMEX ${fx(v + pmOff().off, dp)})` : '';
    let title, cls = '';
    if (p.state === 'NEWS LOCK' || p.state === 'NEWS SOON') title = '⚠ ' + p.headline + ' — stay out';
    else if (/^WATCH (BUY|SELL)$/.test(p.state) && isNum(p.pWin)) { const b = p.side === 'BUY'; title = `${b ? 'BUY' : 'SELL'} setup forming · ${fx(p.pWin * 100, 0)}% success if triggered (edge ${p.ev >= 0 ? '+' : ''}${fx(p.ev, 2)}R)`; cls = b ? 'buy' : 'sell'; }
    else if (o.verdict === 'BUY') { title = `Model leans BUY · estimate ${fx(o.buy.pWin * 100, 0)}% (unproven)`; cls = 'buy'; }
    else if (o.verdict === 'SELL') { title = `Model leans SELL · estimate ${fx(o.sell.pWin * 100, 0)}% (unproven)`; cls = 'sell'; }
    else title = 'No clear edge — WAIT for a better level';
    el.className = 'panel outlook ' + cls; $('olTitle').textContent = title;
    $('olPill').textContent = p.state; $('olPill').className = 'pill ' + (p.state === 'WATCH BUY' ? 'g' : p.state === 'WATCH SELL' ? 'r' : 'a');
    const side = (id, x, lab) => { const b = $(id); if (!x) { b.innerHTML = `<span>${lab}</span><b>—</b><small>no levels</small>`; return; } b.className = 'ol-side ' + (x.dir > 0 ? 'buy' : 'sell') + (o.verdict === (x.dir > 0 ? 'BUY' : 'SELL') ? ' best' : '');
      b.innerHTML = `<span>${lab}</span><b>${fx(x.pWin * 100, 0)}%</b><small>model estimate — NOT proven (real test: 35–45%)<br>Target <b class="good">${pf(x.target)}</b>${pmx(x.target)}<br>Stop <b class="bad">${pf(x.stop)}</b>${pmx(x.stop)}<br>Reward:risk ${fx(x.rr, 2)} · break-even ${fx(100 / (1 + x.rr), 0)}%<br>Edge: <b class="${x.ev > 0.05 ? 'good' : x.ev < -0.05 ? 'bad' : ''}">${x.ev >= 0 ? '+' : ''}${fx(x.ev, 2)}R per trade</b></small>`; };
    side('olBuy', o.buy, 'IF YOU BUY NOW'); side('olSell', o.sell, 'IF YOU SELL NOW');
    const L = [], lab = T => T < 60 ? T + ' min' : T / 60 + ' hour' + (T > 60 ? 's' : '');
    for (const h of pj.horizons.filter(h => h.T !== 30)) L.push(`Next <b>${lab(h.T)}</b>: likely between <b>${pf(h.lo68)}</b> and <b>${pf(h.hi68)}</b> · ${fx(h.pUp * 100, 0)}% chance higher`);
    if (pj.race) { const up = pj.race.pUpFirst >= 0.5, z = up ? pj.race.up : pj.race.dn; L.push(`Most likely next test: <b class="${up ? 'good' : 'bad'}">${up ? '▲ resistance' : '▼ support'} ${pf(up ? z.lo : z.hi)}</b>${pmx(up ? z.lo : z.hi)} first (${fx((up ? pj.race.pUpFirst : 1 - pj.race.pUpFirst) * 100, 0)}%)${z.eta ? `, ETA ~${z.eta < 60 ? z.eta + ' min' : (z.eta / 60).toFixed(1) + ' h'}` : ''}`); }
    const u = pj.targetsUp[0], d = pj.targetsDn[0];
    if (u) L.push(`Upside levels: ${pj.targetsUp.slice(0, 3).map(z => `${pf(z.lo)} (${fx(z.p60 * 100, 0)}% in 1h)`).join(' → ')}`);
    if (d) L.push(`Downside levels: ${pj.targetsDn.slice(0, 3).map(z => `${pf(z.hi)} (${fx(z.p60 * 100, 0)}% in 1h)`).join(' → ')}`);
    const old = st.snaps[st.sym].find(x => Date.now() - x.time >= 14 * 60e3); if (old) { const dlt = an.composite - old.composite; L.push(`Momentum (15 min): ${Math.abs(dlt) < 0.08 ? 'steady' : dlt > 0 ? '<b class="good">strengthening upward</b>' : '<b class="bad">shifting downward</b>'} (${fx(old.composite * 100, 0)} → ${fx(an.composite * 100, 0)})`); }
    $('olWhere').innerHTML = `<span>WHERE IS MARKET GOING</span><ul>${L.map(x => `<li>${x}</li>`).join('')}</ul>`;
    const bt = an.backtest, ft = [];
    if (n) { ft.push(n.verified ? `News effect: <b class="${n.bias > 0.15 ? 'good' : n.bias < -0.15 ? 'bad' : ''}">${n.bias > 0.15 ? 'bullish' : n.bias < -0.15 ? 'bearish' : 'neutral'} (${n.bias > 0 ? '+' : ''}${fx(n.bias * 100, 0)})</b>` : 'News feed not connected'); if (n.surprises && n.surprises.length) ft.push(`Latest report: ${esc(n.surprises[n.surprises.length - 1].title)} — ${esc(n.surprises[n.surprises.length - 1].sp.text)}`); if (n.next) ft.push(`Next event: ${esc(n.next.title)} in ${Math.max(1, Math.round((n.next.t - Date.now()) / 60e3))} min`); }
    if (st.macro && st.macro.verified) ft.push(`Macro: <b class="${st.macro.score > 0.25 ? 'good' : st.macro.score < -0.25 ? 'bad' : ''}">${esc(st.macro.read)}</b>`);
    { const tr = T.stats(); if (tr.done) ft.push(`Live track record: ${fx(tr.winRate * 100, 0)}% hit on ${tr.done} signals (${tr.netR >= 0 ? '+' : ''}${fx(tr.netR, 1)}R)`); }
    if (bt && bt.ok) ft.push(`Engine accuracy on recent data: ${fx(bt.hitRate * 100, 0)}% (${bt.signals} signals)`);
    ft.unshift('<b class="warn">Signal test (2 Dec 2026, real COMEX data): on 60 days the BUY/SELL calls had no edge beyond the overall trend, and scalp calls hit 35–38% vs 44% claimed. Use this screen for levels, news and risk — not as a trade caller.</b>');
    ft.push('Success % = model odds of hitting target before stop at current volatility. A trade is worth taking only when success % is above its break-even % (positive edge) — not a guarantee');
    $('olFoot').innerHTML = ft.join(' · ');
  }
  function checkOpportunity(an, sym) {
    const p = an && an.plan; if (!p || !p.entry || !/^WATCH (BUY|SELL)$/.test(p.state) || !isNum(p.pWin)) return;
    if (!st.popOn || st.myTrade) return; // paused while the user's own trade is monitored
    if (p.pWin < st.oppMin || p.ev < 0.18) return;
    const S = an.tfs['15m'], a = S ? S.atr[S.last] : 0, k = sym + p.side, last = st.lastOpp[k];
    if (last && Date.now() - last.t < 30 * 60e3 && Math.abs(last.entry - p.entry) < a) return;
    st.lastOpp[k] = { t: Date.now(), entry: p.entry };
    showOpp(an, sym);
  }
  function testOpp() {
    const an = st.an; if (!an || !an.odds || !an.odds.buy) return toast('Wait for data to load, then try again');
    const b = an.odds.buy; showOpp({ dp: an.dp, price: an.price, plan: { side: 'BUY', entry: b.entry, stop: b.stop, t1: b.target, t2: b.target + (b.target - b.entry), pWin: b.pWin, ev: b.ev, rr: b.rr, trigger: 'TEST ALERT — this is NOT a trade signal', reasons: ['Testing popup, sound, vibration and notification on this device.'] } }, st.sym, true);
  }
  /* V43: every signal says WHAT kind it is (SCALP / INTRADAY / LONG), its tested chance and WHY it belongs to that kind */
  const SCI = {
    sc15: { k: '🟣 SCALP', hold: 'aam tor par ~40 min, max 3 ghante', why: ['Timeframe: 15-min candle. Target $15 aur stop $10 — gold ki 1 ghante ki aam range (~$12–15) ke andar, is liye ye SCALP hai: jaldi andar, jaldi bahar.', 'Science: 1 ghante ka trend (EMA80 > EMA320) bara rukh batata hai. Jab price us rukh mein chalte hue apni average (EMA21) tak wapas aa kar phir rukh ki taraf band hoti hai, to bare khareedar/bechne wale wahan dobara aate hain (pullback).', 'Filters: ADX = trend ki taqat (dheeme market mein test ≈ 0); trend line ka jhukao (slope) = trend abhi mura nahi. In dono ke bina ye rule ghaate mein tha.', 'Bheed (positioning): Binance par aam traders (sab accounts) aur bare traders ka long/short dekha jata hai. Jab aam bheed ulti taraf aur bare traders hamari taraf jhuke hon → 🏅 A+ (test 69 trades, 58%). Bheed ki tasdeeq na ho → sirf halka alert (~46%).'] },
    quality: { k: '⭐ LONG', hold: 'TP1 aam tor par 3–4 ghante, max 12–24 ghante', why: ['Timeframe: 1-ghante ki candle. Stop 1.5× ghante ki range (~$16–20) — itna bara stop scalp mein nahi lagta, is liye ye LONG (kai ghante) trade hai.', 'Science: 24 ghante ke high/low par stop-loss orders jama hote hain; lambi wick (pin bar) batati hai ke wahan ke orders le kar price wapas aa gayi (rejection).', 'Imandari: 10 mahine 1-minute test mein ~51% (thoda ghaata) — is liye sirf maloomat, chhota size.'] },
    big: { k: '🚀 INTRADAY (limit)', hold: '30 min – 4 ghante', why: ['Timeframe: 5-min. 15 min mein $15+ ka jhatka aaya; 50% wapsi par LIMIT entry — usi din ke andar khatam, is liye INTRADAY.', 'Science: tez jhatke ke baad aksar aadhi wapsi hoti hai (profit booking), phir rukh dobara.', 'Imandari: 1-minute re-test ~55%, faida lagbhag 0.'] },
    zone: { k: '⚡ SCALP (zone)', hold: '15–60 min', why: ['5-min rejection kal ke volume levels par.'] }
  };
  function sciHead(kind, p) { const s = SCI[kind]; if (!s) return ''; return `🎯 TP1 chance ~${fx((p.pWin || 0) * 100, 0)}% (test) · ${s.k} · ⏱ ${s.hold}`; }
  window.__mgSci = (kind, p) => ({ head: sciHead(kind, p), why: (SCI[kind] || {}).why || [] });
  function showOpp(an, sym, isTest, kind) { if (!st.leader && !isTest) return;
    if (SCI[kind] && an.plan && !an.plan._sci) { const s = SCI[kind]; an.plan = { ...an.plan, _sci: 1, reasons: [sciHead(kind, an.plan), ...s.why.map(x => '🔬 ' + x), ...(an.plan.reasons || [])] }; }
    const p = an.plan, dp = an.dp, nm = sym === 'XAU' ? 'Gold' : 'Silver', o = st.pmMode ? null : st.pmex[sym], pm = v => o ? `<span class="pm">PMEX ≈ ${fx(v + o.off, dp)}</span>` : '';
    $('opp').querySelector('.mbox').className = 'mbox ' + (p.side === 'BUY' ? 'buy' : 'sell') + (kind === 'sc15' ? ' scalp15' : ''); $('opp').className = 'modal m-' + sym + ($('opp').classList.contains('show') ? ' show' : '');
    $('oppMetal').textContent = sym === 'XAU' ? 'GOLD' : 'SILVER'; $('oppMetal').className = 'mtag m-' + sym; $('oppSide').textContent = p.side === 'BUY' ? '▲ BUY' : '▼ SELL'; $('oppSide').className = 'oppside ' + (p.side === 'BUY' ? 'buy' : 'sell');
    { const mk = st.mk[sym], d = p.side === 'BUY' ? 1 : -1; $('oppNext').innerHTML = mk ? `🕐 <b>Agla 1 ghanta:</b> ${fx(mk.ms.exp1h.lo, dp)} – ${fx(mk.ms.exp1h.hi, dp)} · rujhaan ${mk.ms.trend > 0 ? '<b class="good">UPAR</b>' : '<b class="bad">NEECHE</b>'}${mk.ms.trend === d ? ' — signal rujhaan ke saath ✅' : ' — signal rujhaan ke khilaf ⚠️'}` : ''; }
    if (/^(quality|zone|big|sc15)$/.test(kind)) { $('oppTitle').textContent = p.title; } else $('oppTitle').textContent = `${kind === 'scalp' ? '⚡ SCALP ' : ''}${p.side === 'BUY' ? '▲ BUY' : '▼ SELL'} ${nm} — ${fx(p.pWin * 100, 0)}% model estimate (unproven)`;
    if (/^(quality|zone|big|sc15)$/.test(kind)) $('oppSub').textContent = `${sigMeta(kind, p)}\n${p.trigger} · ${p.sub}${spreadNote(p.side)} · ${pkt(Date.now())} PKT`; else $('oppSub').textContent = `${p.trigger} · R:R ${fx(p.rr, 2)} · edge ${p.ev >= 0 ? '+' : ''}${fx(p.ev, 2)}R${p.timeStop ? ` · time-stop ${p.timeStop} min` : ''}${spreadNote(p.side)} · ${pkt(Date.now())} PKT`;
    { const pmx = st.pmMode && activeOffset(sym) ? 'PMEX qeemat' : 'Binance qeemat ⚠️', d = p.side === 'BUY' ? 1 : -1, dist = v => isNum(v) && isNum(p.entry) ? `${Math.abs(v - p.entry) >= 0 ? (sym === 'XAU' ? '$' + fx(Math.abs(v - p.entry), 1) : fx(Math.abs(v - p.entry) * 100, 0) + '¢') : ''}` : '';
      $('oppLv').innerHTML = `<div class="e"><small>${p.limit ? 'LIMIT entry' : 'Entry'} · ${pmx}</small><b>${fx(p.entry, dp)}</b>${p.zone ? `<em>zone ${fx(p.zone.lo, dp)}–${fx(p.zone.hi, dp)}</em>` : ''}${pm(p.entry)}</div><div class="sl"><small>Stop-loss</small><b>${fx(p.stop, dp)}</b><em>${dist(p.stop)} risk</em></div><div class="tp"><small>${isNum(p.t2) ? 'TP1 (50% band)' : 'TP (poora band)'}</small><b>${fx(p.t1, dp)}</b><em>+${dist(p.t1)}</em></div>${isNum(p.t2) ? `<div class="tp"><small>TP2 (baqi)</small><b>${fx(p.t2, dp)}</b><em>+${dist(p.t2)}</em></div>` : ''}${p.validUntil || /valid till/.test(p.sub || '') ? '' : ''}`; }
    const pr = /^(quality|zone|big|sc15)$/.test(kind) ? { ok: !!p.good, label: p.badge || 'TESTED SETUP', text: '' } : proofOf(kind === 'scalp' ? 'scalp' : 'swing'); $('oppProof').textContent = pr.label; $('oppProof').className = 'unproven' + (pr.ok ? ' ok' : '');
    $('oppWhy').innerHTML = p.reasons.map(r => `<li>${esc(r)}</li>`).join('') + (pr.ok || /^(quality|zone|big|sc15)$/.test(kind) ? '' : `<li class="warn">Not yet proven: ${esc(pr.text)}. Practise on paper or use the smallest size.</li>`);
    st.oppFull = { reasons: p.reasons, badge: p.badge, sub: p.sub }; st.oppPlan = { sym, kind: kind || 'swing', side: p.side, entry: p.entry, stop: p.stop, t1: p.t1, t2: p.t2, holdH: p.holdH, sigKey: p.sigKey, timeStop: p.timeStop || null, pWin: p.pWin, comp: an.composite, conf: an.confidence };
    $('opp').dataset.sym = sym; $('opp').classList.add('show');
    const item = { key: `OPP:${sym}:${p.side}:${Date.now()}`, type: kind === 'scalp' ? 'SCALP_OPPORTUNITY' : 'OPPORTUNITY', dir: p.side === 'BUY' ? 1 : -1, sev: 3, tf: 'PLAN', t: Date.now(), text: `${p.side} ${nm} ${fx(p.pWin * 100, 0)}% success · entry ${fx(p.entry, dp)} · SL ${fx(p.stop, dp)} · T1 ${fx(p.t1, dp)}`, sym, at: Date.now(), price: an.price, plan: { side: p.side, entry: p.entry, stop: p.stop, t1: p.t1, t2: p.t2, rr: p.rr, pWin: p.pWin, ev: p.ev, trigger: p.trigger, timeStop: p.timeStop || null, reasons: p.reasons }, comp: an.composite, conf: an.confidence, align: an.alignment, pmex: !!(st.pmMode && st.offNow) };
    if (!isTest) { st.log.unshift(item); LS.set('log', st.log.slice(0, 300)); renderFeed(); inboxAdd('loud', sym, p.title || `${p.side} ${nm}`, `${p.side} ${nm} · Entry ${fx(p.entry, dp)} · SL ${fx(p.stop, dp)} · TP1 ${fx(p.t1, dp)} · TP2 ${fx(p.t2, dp)}\n• ${(p.reasons || []).slice(0, 4).join('\n• ')}`); }
    if (!isTest && st.popOn) alarmStart(item.dir);
    if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate([300, 120, 300, 120, 300]);
    if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(/^(quality|zone|big|sc15)$/.test(kind) ? p.title : `${kind === 'scalp' ? '⚡ SCALP ' : '🚨 '}${p.side} ${nm} — model ${fx(p.pWin * 100, 0)}% (unproven)`, { body: (SCI[kind] ? sciHead(kind, p) + '\n' : '') + item.text, icon: 'icon-192.png', tag: 'opp-' + sym + (kind || ''), requireInteraction: true, renotify: true, vibrate: [300, 120, 300, 120, 300] }); } catch { } }
    if (st.voice && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(`${nm} ${p.side}. Entry ${fx(p.entry, 1)}. ${fx(p.pWin * 100, 0)} percent tested.`));
  }
  function checkScalpOpp(sc) {
    const p = sc.plan; if (!/^SCALP (BUY|SELL)$/.test(p.state) || p.pWin < st.oppMin) return;
    if (!st.popOn || st.myTrade) return;
    const now = Date.now(), k = 'sc' + sc.sym + p.side, last = st.lastOpp[k];
    if (now - st.lastScalpPop < st.scGap * 60e3) return;           // global cooldown (all scalps)
    if (last && now - last.t < Math.max(30, st.scGap) * 60e3) return; // same metal + side
    const lo = st.lastOpp['sc' + sc.sym + (p.side === 'BUY' ? 'SELL' : 'BUY')]; if (lo && now - lo.t < 45 * 60e3) return; // no flip-flopping
    st.lastOpp[k] = { t: now, entry: p.entry }; st.lastScalpPop = now; showOpp(sc, sc.sym, false, 'scalp');
  }
  const spreadNote = side => { const m = st.pmex[st.sym]; return st.pmMode && m && isNum(m.spread) && side === 'BUY' ? ` · MT5 BUY price ≈ entry + spread ${fx(m.spread, 2)}` : ''; };
  function renderSession() {
    const ss = E.sessions(), b = $('sessBadge'); if (!b) return;
    const open = D.spotMarketOpen();
    b.textContent = open ? `● ${ss.on.length ? ss.on.join(' + ') : 'No major session'}` : '● Spot market closed';
    b.className = 'sess l' + (open ? ss.level : 0); b.title = ss.activity + (ss.next ? ` · next: ${ss.next.name} in ${Math.round(ss.next.minsToOpen / 60 * 10) / 10} h` : '');
  }
  function renderScalp() {
    $('scalpBtn').textContent = st.scl && st.scl.status === 'active' ? '🟣 Scalp ●' : '🟣 Scalp'; st.scalp = false;
    if (st.view !== 'scalp' && !st.scalp) return;
    const sc = st.sc, ss = E.sessions(), fmtP = v => fx(v, st.sym === 'XAG' ? 3 : 2);
    $('scSess').innerHTML = ss.list.map(x => `<div><span>${x.open ? '🟢' : '⚪'} ${x.name}</span><b>${String(Math.floor(x.pkOpen)).padStart(2, '0')}:00–${String(Math.floor(x.pkClose)).padStart(2, '0')}:00 PKT ${x.open ? `<span class="good">· closes in ${Math.floor(x.minsToClose / 60)}h ${x.minsToClose % 60}m</span>` : `<span class="muted">· opens in ${Math.floor(x.minsToOpen / 60)}h ${x.minsToOpen % 60}m</span>`}</b></div>`).join('') + `<div><span>Now</span><b>${esc(ss.activity)}</b></div>`;
    $('scSessPill').textContent = ss.level >= 2 ? 'GOOD FOR SCALPING' : ss.level === 1 ? 'QUIET' : 'THIN'; $('scSessPill').className = 'pill ' + (ss.level >= 2 ? 'g' : 'a');
    const tr = T.stats('scalp'), row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    $('scTrackPill').textContent = tr.done ? `${fx(tr.winRate * 100, 0)}% HIT · ${tr.done} closed` : `${tr.total} recorded`;
    $('scTrack').innerHTML = row('Scalps recorded', tr.total) + row('Open / waiting', tr.pending) + row('Wins / losses', `<span class="good">${tr.wins}</span> / <span class="bad">${tr.losses}</span>`) + row('Actual hit rate', tr.winRate === null ? '—' : fx(tr.winRate * 100, 0) + '%') + row('Predicted (avg)', tr.predicted === null ? '—' : fx(tr.predicted * 100, 0) + '%') + row('Net result', tr.done ? `${tr.netR >= 0 ? '+' : ''}${fx(tr.netR, 2)} R` : '—');
    $('scTrackList').innerHTML = tr.list.slice().reverse().slice(0, 8).map(r => `<div><b class="${r.side === 'BUY' ? 'good' : 'bad'}">${r.sym} SCALP ${r.side}</b> · ${({ win: '✅ WIN', loss: '❌ LOSS', pending: '⏳ waiting', triggered: '▶ in trade', expired: '⌛ not triggered', 'open-timeout': '⌛ timeout' })[r.status] || r.status} <small>${pkt(r.t)} · predicted ${fx(r.pWin * 100, 0)}%</small><br><small>entry ${fmtP(r.entry)} · SL ${fmtP(r.stop)} · T1 ${fmtP(r.t1)}</small></div>`).join('') || '<p class="hint">No scalps recorded yet.</p>';
    if (!sc || !sc.ok) { $('scTitle').textContent = sc ? sc.reason : 'Analysing… (switch ⚡ Scalp on for live scalp alerts)'; return; }
    const p = sc.plan, dp = sc.dp || 2, b = p.side === 'BUY';
    $('scOutlook').className = 'panel outlook ' + (/^SCALP/.test(p.state) ? (b ? 'buy' : 'sell') : '');
    $('scTitle').textContent = p.headline; $('scPill').textContent = p.state; $('scPill').className = 'pill ' + (p.state === 'SCALP BUY' ? 'g' : p.state === 'SCALP SELL' ? 'r' : 'a');
    $('scPlan').className = 'ol-side ' + (p.side ? (b ? 'buy' : 'sell') : '');
    $('scPlan').innerHTML = p.entry ? `<span>SCALP PLAN · ${p.side}</span><b>${fx(p.pWin * 100, 0)}%</b><small>success (break-even ${fx(100 / (1 + p.rr), 0)}%)<br>Entry <b>${fx(p.entry, dp)}</b>${spreadNote(p.side)}<br>Stop <b class="bad">${fx(p.stop, dp)}</b> · T1 <b class="good">${fx(p.t1, dp)}</b> · T2 <b class="good">${fx(p.t2, dp)}</b><br>R:R ${fx(p.rr, 2)} · edge <b class="${p.ev > 0.05 ? 'good' : 'bad'}">${p.ev >= 0 ? '+' : ''}${fx(p.ev, 2)}R</b></small>` : '<span>SCALP PLAN</span><b>—</b><small>No plan right now</small>';
    $('scTime').innerHTML = p.entry ? `<span>TIMING</span><b>~${p.eta || '30+'} min</b><small>expected time to T1<br>Time-stop: exit after <b>${p.timeStop} min</b> if T1 not hit<br>Trigger: ${esc(p.trigger)}</small>` : `<span>TIMING</span><b>—</b><small>ATR(3m) ${fx(sc.atr, dp)} · 1-min σ ${fx(sc.sigma * sc.price, dp)}</small>`;
    $('scWhy').innerHTML = `<span>WHY</span><ul>${p.reasons.map(r => `<li>${esc(r)}</li>`).join('')}<li>${esc(sc.session.activity)}</li></ul>`;
    $('scTf').querySelector('tbody').innerHTML = ['1m', '3m', '5m'].map(tf => { const x = sc.per[tf]; return x ? `<tr><td><b>${tf}</b></td>${heat(x.cats.trend)}${heat(x.cats.momentum)}${heat(x.cats.volume)}${heat(x.cats.structure)}${heat(x.score)}</tr>` : `<tr><td>${tf}</td><td colspan="5" class="hint">no data</td></tr>`; }).join('');
    $('scAlign').textContent = `SCORE ${sc.composite > 0 ? '+' : ''}${fx(sc.composite * 100, 0)} · CONF ${fx(sc.confidence * 100, 0)}%`;
    const f = sc.flow; $('scFlow').innerHTML = f.available ? row('Buyers last 5 min', `<span class="${f.buy5 > 52 ? 'good' : f.buy5 < 48 ? 'bad' : ''}">${fx(f.buy5, 0)}%</span>`) + row('Buyers last 15 min', `<span class="${f.buy15 > 52 ? 'good' : f.buy15 < 48 ? 'bad' : ''}">${fx(f.buy15, 0)}%</span>`) + row('Order book', isNum(f.book) ? `${f.book > 0 ? '+' : ''}${fx(f.book * 100, 0)}% ${f.book > 0.15 ? '(bids heavier)' : f.book < -0.15 ? '(asks heavier)' : ''}` : '—') + row('Volume now vs normal', isNum(f.rvol) ? fx(f.rvol, 2) + '×' : '—') : '<p class="hint">Needs Binance order flow.</p>';
    const lv = (z, dir) => `<div><span class="lv ${dir > 0 ? 'good' : 'bad'}">${dir > 0 ? '▲' : '▼'} ${fx(dir > 0 ? z.lo : z.hi, dp)}</span><span class="muted">${fx(Math.abs((dir > 0 ? z.lo : z.hi) - sc.price), dp)} away</span><span>${'★'.repeat(z.stars)}</span><small>${esc(z.sources.slice(0, 3).join(' · '))}</small></div>`;
    $('scLevels').innerHTML = sc.zones.resistance.slice(0, 3).map(z => lv(z, 1)).reverse().join('') + `<div><span class="lv">● ${fx(sc.price, dp)}</span><span class="muted">now</span><span></span></div>` + sc.zones.support.slice(0, 3).map(z => lv(z, -1)).join('');
    $('scalpDot').classList.toggle('on', /^SCALP/.test(p.state)); $('scalpDot').textContent = '!';
  }
  function buildSummary() {
    const sym = st.sym, nm = nmOf(sym), dp = dpOf(sym), d = st.data, day = dayState(), P = st.dp[sym] || day.plan[sym], q = st.q[sym], ds = dayStats(), ss = E.sessions(), L = [], tr = st.myTrade;
    const px = d ? d.price + (st.offNow ? st.offNow.off : 0) : P ? P.price : null;
    const sec = (t, body) => L.push(`<h4>${t}</h4>${body}`);
    if (st.mk[sym]) sec('📡 Market abhi — kya ho raha hai, aage kya', mkSummary(sym));
    // 1. now
    sec('1 · Abhi ki haalat', `<p><b>${nm}:</b> ${fx(px, dp)} ${st.offNow ? '(PMEX)' : '(Binance)'} · ${pkt(Date.now())} PKT · ${esc(ss.activity)}</p><p>Aaj: ${ds.trades} trades, ${ds.losses} haar${ds.closed ? `, nateeja ${ds.R >= 0 ? '+' : ''}${fx(ds.R, 2)}R` : ''}.</p>`);
    // 2. big picture
    if (P) sec('2 · Bada rujhaan', `<p>${P.bias > 0 ? '<b class="good">UP — BUY signals ko tarjeeh</b>' : P.bias < 0 ? '<b class="bad">DOWN — SELL signals ko tarjeeh</b>' : '<b class="warn">MIXED — sirf ★ signal, kisi bhi taraf</b>'}</p><p class="muted">${P.biasWhy.map(esc).join(' · ')}</p>`);
    // 3. levels
    if (P) { const near = [['Kal ka high', P.yHigh], ['Kal ka low', P.yLow], ['24h high', P.h24], ['24h low', P.l24]].filter(x => isNum(x[1])).map(x => ({ n: x[0], v: x[1], dist: x[1] - px }));
      const above = near.filter(x => x.dist > 0).sort((a, b) => a.dist - b.dist)[0], below = near.filter(x => x.dist < 0).sort((a, b) => b.dist - a.dist)[0];
      sec('3 · Aham levels', `<p>${near.map(x => `${x.n} <b>${fx(x.v, dp)}</b>`).join(' · ')}</p><p>Upar sab se qareeb: <b>${above ? `${above.n} ${fx(above.v, dp)} (+${fx(above.dist, dp)})` : '—'}</b> · Neeche: <b>${below ? `${below.n} ${fx(below.v, dp)} (${fx(below.dist, dp)})` : '—'}</b></p><p class="muted">Round numbers: ${P.rounds.map(x => fx(x, sym === 'XAU' ? 0 : 1)).join(' · ')} · 1h ATR ${fx(P.atr1h, dp)}${isNum(P.overnight) ? ` · Asia open se ${P.overnight >= 0 ? '+' : ''}${fx(P.overnight, dp)}` : ''}</p>`); }
    // 4. news
    const ev = todayEvents(), nb = newsBlock(); const nx = st.news && st.news.next;
    sec('4 · News aur no-trade waqt', `${nb ? `<p><b class="bad">ABHI no-trade window: ${esc(nb)}</b></p>` : ''}<p>${ev.length ? ev.map(e => `${pkt(e.t)} ${esc(e.title)} → <b>${pkt(e.t - 30 * 60e3)}–${pkt(e.t + 30 * 60e3)} trade nahi</b>`).join('<br>') : 'Aaj koi bari US news nahi.'}</p>${nx && !ev.includes(nx) ? `<p class="muted">Agli bari news: ${esc(nx.title)} — ${pkt(nx.t)} (${new Date(nx.t + PKO).toISOString().slice(5, 10)})</p>` : ''}`);
    // 5. signal
    const sig = day.events.filter(e => e.type === 'SIGNAL' && e.sym === sym).slice(-1)[0];
    let sg; const S = E.Q_STATS.PIN[sym], map = LS.get('qsig', {}), last = Object.entries(map).filter(([k, v]) => v.sym === sym && Date.now() - v.t < 6 * 3600e3).sort((a, b) => b[1].t - a[1].t)[0];
    if (q && q.watch) sg = `<p><b class="warn">${q.watch.side} signal — abhi CONFIRM nahi hua</b> (${esc(q.watch.name)}). Is marhale par kamyabi ${rate(S.pattern)}. ${pkt(q.watch.confirmAt)} PKT ki candle ${q.watch.side === 'BUY' ? 'upar' : 'neeche'} band hui to CONFIRMED (${rate(S.confirmed)}); ulti band hui to pullback entry (${rate(S.failed)}).</p>`;
    else if (last) sg = `<p><b>${last[1].side} ${nm} — ${STAGE[last[1].stage].short}</b> (${pkt(last[1].t)}). Kamyabi: ${rate(S[last[1].stage === 'PATTERN' ? 'pattern' : last[1].stage === 'CONFIRMED' ? 'confirmed' : 'failed'])}.</p>`;
    else sg = `<p>Abhi koi signal nahi. App har ghante ki candle (${pkt(Math.ceil(Date.now() / 3600e3) * 3600e3)}) par check karegi. ${P ? `Dekhne wali jagah: 24h low ${fx(P.l24, dp)} par hammer (BUY) ya 24h high ${fx(P.h24, dp)} par shooting star (SELL).` : ''}</p>`;
    sg += `<p class="muted">${nm} ka record: pattern ${rate(S.pattern)} · confirmed ${rate(S.confirmed)} · pullback ${rate(S.failed)}</p>`;
    sec('5 · Signal', sg);
    // 6. open trade
    if (tr) { const r = tr.lastR; sec('6 · Aap ki khuli trade', `<p><b class="${tr.side === 'BUY' ? 'good' : 'bad'}">${tr.side}</b> ${nmOf(tr.sym)} @ ${fx(tr.entry, dpOf(tr.sym))} · ${isNum(r) ? `${r >= 0 ? '+' : ''}${fx(r, 2)}R` : '—'}</p><p><b>${tr.advice ? esc(tr.advice.t) : 'Monitoring…'}</b></p>`); }
    // 7. risk
    if (P) sec(tr ? '7 · Risk' : '6 · Risk', `<p>${esc(riskLine(sym, 1.5 * P.atr1h))}</p><p class="muted">Har trade par account ka ${ds.a.risk}% se zyada risk nahi · stop kabhi door nahi · TP1 par 50% book + stop entry par.</p>`);
    // next step
    const za = st.zoneAct[sym], next = tr ? 'Upar trade bar ki hidayat (👉) follow karein.' : za && za.status === 'active' ? `Active ${za.side} scalp ${pkt(za.validUntil)} tak valid — popup ki levels follow karein.` : nb ? 'News guzarne dein, phir app dobara check karegi.' : q && q.watch ? `${pkt(q.watch.confirmAt)} tak intezar karein.` : (st.mk[sym] ? `Scalp ke liye: trend ${st.mk[sym].ms.trend > 0 ? 'UP → sirf BUY, neeche wale volume level par rejection' : 'DOWN → sirf SELL, upar wale volume level par rejection'} ka intezar; breakout chase na karein.` : 'Popup ka intezar karein — chase na karein.');
    L.push(`<p class="next"><b>👉 Agla qadam:</b> ${esc(next)}</p><p class="muted">Ye andaza hai, guarantee nahi. PMEX price aur spread khud check karein.</p>`);
    return { title: `${nm} · Aaj ka khulasa · ${pkt(Date.now())}`, html: L.join('') };
  }
  async function scanOther() {
    return; // V14: gold only — silver removed
    const other = st.sym === 'XAU' ? 'XAG' : 'XAU';
    try { const d0 = await D.binance.load(other); computeAutoOffset(other, d0.bars['5m']); const oo = st.pmMode ? activeOffset(other) : null, d = shifted(d0, oo ? oo.off : 0); const an = E.analyze({ sym: other, bars: d.bars, price: d.price, book: d.book, oi: d.oi, takerRatio: d.takerRatio, news: st.news, macro: M.summarize(other, d0.bars['5m']), marketOpen: D.spotMarketOpen(), source: d.source }, st.snaps[other]);

      st.snaps[other].push({ time: Date.now(), composite: an.composite }); while (st.snaps[other].length && Date.now() - st.snaps[other][0].time > 40 * 60e3) st.snaps[other].shift();
      st.other = { sym: other, price: d.price, an, t: Date.now() }; runQuality(other, d.bars, d.price); runNarrator(other, d.bars, d.price);
      } catch (e) { }
  }
  function renderTop() {
    const d = st.data, an = st.an, n = st.news, dp = st.sym === 'XAG' ? 3 : 2; if (!d) return;
    const age = (Date.now() - d.priceTime) / 1000, stale = age > 120;
    const on = st.offNow, shownPrice = d.price + (on ? on.off : 0);
    $('price').textContent = fx(shownPrice, dp); $('priceLbl').textContent = on ? 'PMEX PRICE (est.)' : 'LIVE PRICE';
    let sub = (on ? `Binance ${fx(d.price, dp)} · ` : '') + (d.provider === 'binance' ? 'Binance perp' : d.provider === 'twelve' ? 'Twelve Data spot' : 'Spot quote only');
    const h1 = d.bars['1h']; if (h1 && h1.length > 25) { const ch = d.price - h1[h1.length - 25].c; sub += ` · 24h ${ch >= 0 ? '+' : ''}${fx(ch, dp)} (${fx(ch / h1[h1.length - 25].c * 100, 2)}%)`; }
    if (st.spot && d.provider === 'binance') sub += ` · spot ${fx(st.spot.price, dp)} (basis ${fx(d.price - st.spot.price, dp)})`;
    $('priceSub').textContent = sub;
    const po = pmOff(); $('pmexSub').textContent = on ? `${st.pmex[st.sym] && isNum(st.pmex[st.sym].spread) ? `SELL ${fx(shownPrice, dp)} · BUY ${fx(shownPrice + st.pmex[st.sym].spread, dp)} · ` : ''}Offset ${on.off >= 0 ? '+' : ''}${fx(on.off, dp)} · ${on.src}` : po ? `PMEX ≈ ${fx(d.price + po.off, dp)} (offset ${po.off >= 0 ? '+' : ''}${fx(po.off, dp)}, set ${ago(po.t)} ago)` : st.pmMode ? 'PMEX offset: waiting for COMEX data or MT5 calibration' : '';
    const live = d.provider === 'binance' && st.wsStatus === 'live', polling = d.provider === 'binance' && st.wsStatus === 'polling';
    setStatus(stale ? 'bad' : 'ok', stale ? 'STALE DATA' : live ? 'LIVE STREAM' : polling ? 'LIVE (FAST POLL)' : d.provider === 'spot' ? 'SPOT ONLY' : 'LIVE (POLLING)', `${Math.round(age)}s ago · ${st.wsStatus === 'live' ? 'WebSocket' : st.wsStatus === 'polling' ? 'REST 3s' : 'REST'}`);
    if (an) {
      const c = an.composite * 100; $('compVal').textContent = (c > 0 ? '+' : '') + fx(c, 0); $('gNeedle').style.left = (50 + c / 2) + '%';
      $('compVal').className = c > 22 ? 'good' : c < -22 ? 'bad' : '';
      $('compLabel').textContent = c > 50 ? 'Strong bullish confluence' : c > 22 ? 'Bullish bias' : c < -50 ? 'Strong bearish confluence' : c < -22 ? 'Bearish bias' : 'Neutral / mixed';
      $('conf').textContent = fx(an.confidence * 100, 0) + '%'; $('conf').className = an.confidence >= 0.55 ? 'good' : an.confidence < 0.42 ? 'warn' : '';
      $('confSub').textContent = `${Object.keys(an.per).length} TFs · alignment ${fx(an.alignment * 100, 0)}%`;
      $('regime').textContent = an.regime; $('regime').className = 'mid ' + (an.regime === 'TREND' ? 'good' : an.regime === 'RANGE' ? 'warn' : '');
      const S1 = an.tfs['1h']; $('regimeSub').textContent = S1 ? `1H ADX ${fx(S1.adx.adx[S1.last], 0)} · Chop ${fx(S1.chop[S1.last], 0)}` : '—';
      const f = an.flow; if (f.available) { $('bsBar').style.width = fx(f.buyPct, 1) + '%'; $('bsText').textContent = `${fx(f.buyPct, 0)}% buy · ${f.control}${isNum(f.bookImb) ? ` · book ${f.bookImb > 0 ? '+' : ''}${fx(f.bookImb * 100, 0)}%` : ''}`; }
      else { $('bsBar').style.width = '50%'; $('bsText').textContent = 'Needs exchange flow (Binance source)'; }
    }
    if (n && n.next) { const dt = n.next.t - Date.now(); $('nextEv').textContent = n.next.title; $('nextEvSub').textContent = `${pkt(n.next.t, { weekday: 'short' })} PKT · in ${dt < 3600e3 ? Math.ceil(dt / 60e3) + ' min' : (dt / 3600e3).toFixed(1) + ' h'}`; $('nextEv').className = 'mid ' + (dt < 3600e3 ? 'warn' : ''); }
    else { $('nextEv').textContent = n && n.calendarSource ? 'None in feed' : 'Calendar unavailable'; $('nextEvSub').textContent = n && n.calendarSource ? n.calendarSource : 'add events manually in News'; }
    // banner priority
    const open = D.spotMarketOpen();
    if (stale) banner('bad', `PRICE DATA STALE (${Math.round(age)}s) — decisions paused until the feed recovers.`);
    else if (n && n.lock.active) banner('lock', `⚠ NEWS LOCK: ${esc(n.lock.title)} ${esc(n.lock.when)} — no new entries. Spreads widen and stops can slip.`);
    else if (d.provider === 'spot') banner('bad', 'Only a live spot quote is available — candles failed (' + esc(st.errors.join(' · ')) + '). Add a Twelve Data key in Data & settings.');
    else if (!open) banner('', 'Spot gold/silver market is CLOSED (weekend/daily break). Binance perpetuals trade 24/7 on thin liquidity — expect gaps at the open.');
    else if (n && n.breaking.length && Date.now() - n.breaking[0].t < 20 * 60e3) banner('', `BREAKING: ${esc(n.breaking[0].title)} — ${n.breaking[0].s > 0.15 ? 'bullish' : n.breaking[0].s < -0.15 ? 'bearish' : 'unclear'} for metals.`);
    else if (d.provider === 'twelve') banner('', 'Twelve Data spot candles connected. Exchange volume / buyer-seller flow is not available from spot — flow-based indicators are excluded.');
    else banner('ok', `Verified candles + order flow + ${n && n.verified ? 'news' : 'no news feed'} connected. Outputs are conditional odds — confirm PMEX price and risk.`);
    $('clock').textContent = pkt(Date.now(), { second: '2-digit' }) + ' PKT'; $('foot').textContent = st.an ? 'Analysed ' + pkt(st.an.time, { second: '2-digit' }) + ' PKT' : '—';
  }
  function renderChart() {
    const an = st.an, S = an && an.tfs[st.tf];
    $('chartTitle').textContent = `${st.sym === 'XAU' ? 'Gold' : 'Silver'} · ${st.tf}`;
    $('chartEmpty').style.display = S ? 'none' : 'flex';
    if (!S) { chart.set(null); return; }
    chart.sub = st.sub; chart.set(S, an, { cone: st.cone && ['1m', '5m', '15m'].includes(st.tf), coneMin: st.tf === '1m' ? 15 : 60, plan: st.planOn });
    $('chartInfo').textContent = `${S.bars.length} bars · ${S.hasFlow ? 'with taker flow' : S.hasVol ? 'volume' : 'no volume'}`;
  }
  function renderPlan() {
    const an = st.an, p = an && an.plan; const co = $('callout');
    if (!p) { $('planHead').textContent = st.data && st.data.provider === 'spot' ? 'WAIT — candles unavailable' : 'Analysing…'; $('planTrig').textContent = '—'; return; }
    const dp = an.dp; co.className = 'callout ' + (p.state === 'WATCH BUY' ? 'buy' : p.state === 'WATCH SELL' ? 'sell' : p.state === 'NEWS LOCK' || p.state === 'NEWS SOON' ? 'lock' : '');
    $('planIco').textContent = p.state === 'WATCH BUY' ? '↗' : p.state === 'WATCH SELL' ? '↘' : p.state === 'NEWS LOCK' || p.state === 'NEWS SOON' ? '⚠' : '⏸';
    $('planHead').textContent = p.headline; $('planTrig').textContent = p.trigger || 'No trigger until conditions qualify';
    $('planPill').textContent = p.state; $('planPill').className = 'pill ' + (p.state === 'WATCH BUY' ? 'g' : p.state === 'WATCH SELL' ? 'r' : 'a');
    $('pEntry').innerHTML = fx(p.entry, dp) + pmTag(p.entry, dp); $('pStop').innerHTML = fx(p.stop, dp) + pmTag(p.stop, dp); $('pT1').innerHTML = fx(p.t1, dp) + pmTag(p.t1, dp); $('pT2').innerHTML = fx(p.t2, dp) + pmTag(p.t2, dp);
    const on2 = st.offNow; if (st.pmMode) { $('pmexInfo').textContent = on2 ? `All prices shown in PMEX terms. Offset ${on2.off >= 0 ? '+' : ''}${fx(on2.off, dp)} (${on2.src}, ${ago(on2.t)} ago). For best accuracy enter your MT5 price once a day.` : 'PMEX mode ON — waiting for COMEX data. Enter MT5 price to calibrate now.'; } else { const po = pmOff(); $('pmexInfo').textContent = po ? `Offset ${po.off >= 0 ? '+' : ''}${fx(po.off, dp)} (PMEX − Binance), set ${ago(po.t)} ago${Date.now() - po.t > 24 * 3600e3 ? ' — OLD, re-calibrate today' : ''}.` : 'Not calibrated — levels shown in Binance/spot terms only.'; }
    $('pRR').textContent = p.rr ? fx(p.rr, 2) + ' : 1' : '—'; $('pDist').textContent = p.entry ? fx(Math.abs(p.entry - p.stop), dp) + ' USD' : '—';
    $('pReasons').innerHTML = p.reasons.map(r => `<li>${esc(r)}</li>`).join('');
  }
  function renderProjection() {
    const an = st.an, pj = an && an.proj; const dp = an ? an.dp : 2;
    if (!pj) { $('projTbl').querySelector('tbody').innerHTML = '<tr><td colspan="4" class="hint">Needs 5m + 15m candles</td></tr>'; $('targets').innerHTML = ''; $('race').textContent = '—'; return; }
    $('projSrc').textContent = pj.driftSource.toUpperCase();
    const lab = T => T < 60 ? T + ' min' : T / 60 + ' h';
    $('projTbl').querySelector('tbody').innerHTML = pj.horizons.map(h => `<tr><td>${lab(h.T)}</td><td>${fx(h.lo68, dp)} – ${fx(h.hi68, dp)}</td><td>${fx(h.center, dp)}</td><td class="${h.pUp > 0.55 ? 'good' : h.pUp < 0.45 ? 'bad' : ''}">${fx(h.pUp * 100, 0)}%</td></tr>`).join('');
    const r = pj.race; $('race').innerHTML = r ? `Which level breaks first? <b class="good">${fx(r.up.lo, dp)}</b> ${fx(r.pUpFirst * 100, 0)}% vs <b class="bad">${fx(r.dn.hi, dp)}</b> ${fx(100 - r.pUpFirst * 100, 0)}%<div class="bar"><i style="width:${fx(r.pUpFirst * 100, 1)}%"></i></div><small class="muted">Nearest resistance vs nearest support, using current volatility and drift.</small>` : 'Not enough levels on both sides.';
    const row = (z, dir) => `<div><span class="lv ${dir > 0 ? 'good' : 'bad'}">${dir > 0 ? '▲' : '▼'} ${fx(dir > 0 ? z.lo : z.hi, dp)}</span><span class="pb"><span>15m <b>${fx(z.p15 * 100, 0)}%</b></span><span>1h <b>${fx(z.p60 * 100, 0)}%</b></span><span>4h <b>${fx(z.p240 * 100, 0)}%</b></span></span><span class="muted">${z.eta ? 'ETA ~' + (z.eta < 60 ? z.eta + 'm' : (z.eta / 60).toFixed(1) + 'h') : '> 10h'}</span><small>${'★'.repeat(z.stars)} ${esc(z.sources.slice(0, 4).join(' · '))} · ${fx(Math.abs((dir > 0 ? z.lo : z.hi) - an.price), dp)} away${pmOff() ? ` · <b class="warn">PMEX ≈ ${fx((dir > 0 ? z.lo : z.hi) + pmOff().off, dp)}</b>` : ''}</small></div>`;
    $('targets').innerHTML = pj.targetsUp.slice(0, 3).map(z => row(z, 1)).reverse().join('') + `<div><span class="lv">● ${fx(an.price, dp)}</span><span class="muted">current price</span><span></span></div>` + pj.targetsDn.slice(0, 3).map(z => row(z, -1)).join('');
  }
  const heat = v => { if (v === null || !isNum(v)) return '<td class="c muted">—</td>'; const a = Math.min(1, Math.abs(v)); const col = v >= 0 ? `rgba(63,207,155,${0.12 + a * 0.5})` : `rgba(239,111,130,${0.12 + a * 0.5})`; return `<td class="c" style="background:${col}">${v > 0 ? '+' : ''}${fx(v * 100, 0)}</td>`; };
  function renderMTF() {
    const an = st.an; if (!an) return;
    $('mtf').querySelector('tbody').innerHTML = ['5m', '15m', '1h', '4h'].map(tf => { const s = an.per[tf]; return s ? `<tr><td><b>${tf}</b></td>${heat(s.cats.trend)}${heat(s.cats.momentum)}${heat(s.cats.volume)}${heat(s.cats.structure)}${heat(s.score)}<td>${s.regime}</td></tr>` : `<tr><td><b>${tf}</b></td><td colspan="6" class="hint">insufficient history (${an.quality[tf].count} bars)</td></tr>`; }).join('');
    $('alignPill').textContent = `ALIGNMENT ${fx(an.alignment * 100, 0)}%`;
    $('microTxt').textContent = an.micro ? `1-minute micro-momentum: ${an.micro.score > 0 ? '+' : ''}${fx(an.micro.score * 100, 0)} (early-warning only, not in composite). Flow weight 10%, news weight 10% × news confidence.` : 'Technical 80% · order flow 10% · news 10% × confidence.';
  }
  function newsRow(h) { const c = h.s > 0.15 ? 'p' : h.s < -0.15 ? 'n' : 'z'; return `<div class="nw"><span class="sent ${c}">${h.s > 0 ? '+' : ''}${fx(h.s * 100, 0)}</span><div><a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">${esc(h.title)}</a><small>${esc(h.source || '')} · ${ago(h.t)} ago · ${esc(h.via)}${h.breaking ? ' · <b class="warn">high-impact topic</b>' : ''}</small></div></div>`; }
  function renderNewsMini() {
    const n = st.news; if (!n) return;
    $('newsPill').textContent = n.verified ? `${n.newsSource} · bias ${n.bias > 0 ? '+' : ''}${fx(n.bias * 100, 0)}` : 'NO NEWS FEED';
    $('nNeedle').style.left = (50 + n.bias * 50) + '%';
    $('newsMini').innerHTML = n.headlines.length ? n.headlines.slice(0, 8).map(newsRow).join('') : `<p class="hint">${n.lastFetch ? 'No relevant headlines in the last 12h.' : 'Loading news…'} ${esc(n.errors.join(' · '))}</p>`;
    $('newsDot').classList.toggle('on', !!(n.lock.active || n.breaking.length)); $('newsDot').textContent = '!';
  }
  function evRow(e) { const b = e.type === 'NEWS' || e.type.startsWith('EVENT') ? 'nw' : e.dir > 0 ? 'up' : e.dir < 0 ? 'dn' : ''; return `<div class="ev s${e.sev}"><span class="badge ${b}">${e.dir > 0 ? '▲' : e.dir < 0 ? '▼' : '◆'} ${esc(e.tf)}</span><div>${esc(e.text)}${e.price ? ` <span class="muted">@ ${fx(e.price, e.sym === 'XAG' ? 3 : 2)}</span>` : ''}</div><time>${esc(e.sym)} ${pkt(e.at)}</time></div>`; }
  function renderFeed() {
    const items = st.log.filter(e => e.sym === st.sym).slice(0, 25);
    $('feed').innerHTML = items.length ? items.map(evRow).join('') : '<p class="hint">No shifts detected yet. The detector watches structure breaks, squeeze releases, divergences, volume bursts, sudden moves, book flips and news.</p>';
    if (st.view === 'alerts') $('log').innerHTML = st.log.length ? st.log.map(evRow).join('') : '<p class="hint">Log is empty.</p>';
  }
  function renderPages() {
    const v = st.view, an = st.an, dp = an ? an.dp : 2;
    if (v === 'forecast' && an) {
      const zrow = z => `<div><span class="st">${'★'.repeat(z.stars)}${'☆'.repeat(5 - z.stars)}</span><b>${fx(z.lo, dp)} – ${fx(z.hi, dp)}</b><span class="muted">${fx(Math.abs(z.mid - an.price), dp)} away</span><small>${esc(z.sources.join(' · '))}</small></div>`;
      $('zonesR').innerHTML = an.zones.resistance.map(zrow).join('') || '<p class="hint">None within 6%.</p>'; $('zonesS').innerHTML = an.zones.support.map(zrow).join('') || '<p class="hint">None within 6%.</p>';
      if (an.proj) { $('projTbl2').querySelector('tbody').innerHTML = an.proj.horizons.map(h => `<tr><td>${h.T < 60 ? h.T + ' min' : h.T / 60 + ' h'}</td><td>${fx(h.lo90, dp)}</td><td>${fx(h.lo68, dp)}</td><td><b>${fx(h.center, dp)}</b></td><td>${fx(h.hi68, dp)}</td><td>${fx(h.hi90, dp)}</td><td>${fx(h.pUp * 100, 0)}%</td></tr>`).join(''); $('sigmaTxt').textContent = `Realised volatility ≈ ${fx(an.proj.sigmaMin * Math.sqrt(60) * an.price, dp)} USD per hour (1σ). Drift: ${an.proj.driftSource}.`; }
      drawVP(an);
    }
    if (v === 'indicators' && an) {
      const s = an.tfs[st.itf] && E.scoreAt(an.tfs[st.itf], an.tfs[st.itf].last, true);
      $('votes').querySelector('tbody').innerHTML = s ? s.votes.map(x => { const w = Math.abs(x.v) * 50; return `<tr><td class="muted">${x.cat}</td><td>${esc(x.name)}</td><td class="muted">${esc(x.text || '')}</td><td><div class="vbar"><i style="left:${x.v >= 0 ? 50 : 50 - w}%;width:${w}%;background:${x.v >= 0 ? 'var(--green)' : 'var(--red)'}"></i></div></td></tr>`; }).join('') + `<tr><td colspan="3"><b>Timeframe score · regime ${s.regime}</b></td><td><b class="${s.score > 0 ? 'good' : 'bad'}">${s.score > 0 ? '+' : ''}${fx(s.score * 100, 0)}</b></td></tr>` : '<tr><td colspan="4" class="hint">Insufficient bars for this timeframe.</td></tr>';
    }
    if (v === 'flow') renderFlow();
    if (v === 'news') renderNewsPage();
    if (v === 'alerts') renderFeed();
    if (v === 'accuracy') renderAccuracy();
    if (v === 'settings') renderSettings();
    if (v === 'journal') renderJournal();
  }
  function renderFlow() {
    const an = st.an, d = st.data, f = an ? an.flow : {}, dp = an ? an.dp : 2;
    const card = (t, v, s, c = '') => `<div class="stat"><span>${t}</span><strong class="mid ${c}">${v}</strong><small>${s}</small></div>`;
    $('flowStats').innerHTML = f.available ? card('AGGRESSIVE BUYERS (2h)', fx(f.buyPct, 1) + '%', 'taker buy share of volume', f.buyPct > 52 ? 'good' : f.buyPct < 48 ? 'bad' : '') + card('CONTROL', f.control, f.cvdDiv ? 'CVD divergence: ' + f.cvdDiv : 'no CVD divergence') + card('RELATIVE VOLUME', isNum(f.rvol) ? fx(f.rvol, 2) + '×' : '—', 'last 5m vs 20-bar avg', f.rvol > 2 ? 'warn' : '') + card('BOOK IMBALANCE', isNum(f.bookImb) ? (f.bookImb > 0 ? '+' : '') + fx(f.bookImb * 100, 0) + '%' : '—', 'bids vs asks within ±0.3%', f.bookImb > 0.15 ? 'good' : f.bookImb < -0.15 ? 'bad' : '') + card('OPEN INTEREST (30m)', isNum(f.oiChangePct) ? (f.oiChangePct > 0 ? '+' : '') + fx(f.oiChangePct, 2) + '%' : '—', f.oiRead || 'not available') + card('TAKER BUY/SELL RATIO', isNum(f.takerRatio) ? fx(f.takerRatio, 2) : '—', d && d.premium ? `funding ${fx(d.premium.funding * 100, 4)}%` : '—')
      : '<div class="stat" style="grid-column:1/-1"><span>ORDER FLOW</span><strong class="mid">Not available from this source</strong><small>Switch provider to Binance (Data & settings) for taker flow, depth and open interest.</small></div>';
    const bk = d && d.book;
    $('bookBox').innerHTML = bk ? `<div class="bs" style="height:14px"><i style="width:${fx(50 + bk.imbalance * 50, 1)}%"></i></div><div class="levels one"><div><span>Bid volume</span><b class="good">${fx(bk.bidVol, 2)}</b></div><div><span>Ask volume</span><b class="bad">${fx(bk.askVol, 2)}</b></div><div><span>Spread</span><b>${fx(bk.spread, dp)}</b></div>${bk.walls.map(w => `<div><span>${w.side === 'bid' ? '🟢 Bid' : '🔴 Ask'} wall</span><b>${fx(w.price + (st.offNow ? st.offNow.off : 0), dp)} · ${fx(w.qty, 1)} (${fx(w.mult, 1)}× median)</b></div>`).join('')}</div><p class="hint">Updated ${ago(bk.time)} ago. Walls can be pulled (spoofing) — treat as context, not as guaranteed support.</p>` : '<p class="hint">Order book not available.</p>';
    if (st.trades.length) { const qs = st.trades.slice(-1500).map(x => x.q).sort((a, b) => a - b), p90 = qs[Math.floor(qs.length * 0.9)] || 0; $('tape').innerHTML = st.trades.slice(-1500).filter(x => x.q >= p90).slice(-60).reverse().map(x => `<div><span class="${x.buy ? 'good' : 'bad'}">${x.buy ? 'BUY ' : 'SELL'} ${fx(x.q, 3)}</span><span>${fx(x.p + (st.offNow ? st.offNow.off : 0), dp)}</span><span class="muted">${pkt(x.t, { second: '2-digit' })}</span></div>`).join(''); }
  }
  function renderNewsPage() {
    const n = st.news; if (!n) return; const now = Date.now();
    $('calSrc').textContent = n.calendarSource || 'UNAVAILABLE';
    $('calList').innerHTML = n.upcoming.length ? n.upcoming.map(e => `<div class="${e.t < now ? 'past' : ''}"><span class="imp ${e.impact}">${e.impact}</span><div><b>${esc(e.title)}</b> <span class="muted">${esc(e.country || '')}</span><br><small class="muted">${e.forecast != null ? 'fcst ' + esc(e.forecast) : ''} ${e.previous != null ? '· prev ' + esc(e.previous) : ''} ${e.actual != null ? '· <b>actual ' + esc(e.actual) + '</b>' : ''} · ${esc(e.via)}</small></div><span>${pkt(e.t, { weekday: 'short' })}<br><small class="muted">${e.t > now ? 'in ' + ago(2 * now - e.t) : ago(e.t) + ' ago'}</small></span></div>`).join('') : `<p class="hint">No events from calendar feeds. ${esc(n.errors.filter(x => /calendar/.test(x)).join(' · '))}<br>Unknown news risk ≠ safe. Add key releases (CPI, NFP, FOMC) manually below.</p>`;
    $('newsSrc').textContent = n.newsSource || 'UNAVAILABLE'; $('newsList').innerHTML = n.headlines.map(newsRow).join('') || '<p class="hint">No relevant headlines.</p>';
    const cv = $('toneCanvas'), W = cv.parentElement.clientWidth - 32, H = 120, g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const t = n.tone; if (t.length > 2) { const mx = Math.max(1, ...t.map(x => Math.abs(x.v))); g.strokeStyle = '#2c425c'; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); t.forEach((x, i) => { const bw = W / t.length; g.fillStyle = x.v >= 0 ? 'rgba(63,207,155,.6)' : 'rgba(239,111,130,.6)'; const h = x.v / mx * (H / 2 - 6); g.fillRect(i * bw, H / 2 - Math.max(h, 0), bw - 1, Math.abs(h)); }); g.fillStyle = '#8ea2b9'; g.font = '11px Inter, Arial'; g.fillText('Average tone of gold coverage (positive = optimistic wording, not price direction)', 6, 12); }
  }
  function drawVP(an) {
    const cv = $('vpCanvas'), vp = an.vp; const W = cv.parentElement.clientWidth - 32, H = 260, g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (!vp) { $('vpTxt').textContent = 'Needs 1h candles.'; return; }
    const bins = vp.bins, mx = Math.max(...bins.map(b => b.v)), bh = H / bins.length; g.font = '10px Inter, Arial';
    bins.slice().reverse().forEach((b, k) => { const w = b.v / mx * (W - 80), inVA = b.price >= vp.val && b.price <= vp.vah; g.fillStyle = Math.abs(b.price - vp.poc) < (bins[1].price - bins[0].price) / 2 ? '#e9c27a' : inVA ? 'rgba(120,174,244,.55)' : 'rgba(120,174,244,.22)'; g.fillRect(70, k * bh, w, bh - 1); });
    const lo = bins[0].price, hi = bins[bins.length - 1].price, Y = p => (hi - p) / (hi - lo) * (H - bh) + bh / 2;
    g.fillStyle = '#8ea2b9'; for (let k = 0; k <= 5; k++) { const p = lo + (hi - lo) * k / 5; g.fillText(fx(p, an.dp), 2, Y(p) + 3); }
    g.strokeStyle = '#fff'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(70, Y(an.price)); g.lineTo(W, Y(an.price)); g.stroke(); g.setLineDash([]);
    $('vpTxt').textContent = `POC ${fx(vp.poc, an.dp)} · Value area ${fx(vp.val, an.dp)} – ${fx(vp.vah, an.dp)}. Price ${an.price > vp.vah ? 'ABOVE value (acceptance = bullish, rejection = return to POC)' : an.price < vp.val ? 'BELOW value (acceptance = bearish)' : 'INSIDE value (rotation likely)'}.`;
  }
  function renderAccuracy() {
    const an = st.an; if (!an) return; const b = an.backtest;
    const card = (t, v, s, c = '') => `<div class="stat"><span>${t}</span><strong class="mid ${c}">${v}</strong><small>${s}</small></div>`;
    $('accStats').innerHTML = b && b.ok ? card('SAMPLES', b.n, 'walk-forward 15m bars') + card('SIGNALS (|score|≥25)', b.signals, 'directional calls') + card('DIRECTION HIT-RATE', fx(b.hitRate * 100, 1) + '%', `next ${b.horizonMin} min`, b.hitRate > 0.53 ? 'good' : b.hitRate < 0.5 ? 'bad' : 'warn') + card('INFORMATION COEFF.', fx(b.ic, 3), 'score vs forward return', b.ic > 0.05 ? 'good' : b.ic < 0 ? 'bad' : 'warn') + card('DRIFT MODE', an.proj ? an.proj.driftSource : '—', 'used by projections') + card('VERDICT', b.hitRate > 0.53 && b.ic > 0.05 ? 'Edge present' : 'No reliable edge', 'on this recent history', b.hitRate > 0.53 && b.ic > 0.05 ? 'good' : 'warn') : card('SELF-TEST', 'Not enough history', 'needs ~270+ 15m bars');
    $('dq').querySelector('tbody').innerHTML = ['1m', '5m', '15m', '1h', '4h'].map(tf => { const q = an.quality[tf], S = an.tfs[tf]; return `<tr><td>${tf}</td><td>${q.count}</td><td class="${q.ok ? 'good' : 'warn'}">${q.ok ? 'VERIFIED' : q.count ? 'PARTIAL' : 'MISSING'}</td><td>${S && S.hasVol ? 'yes' : 'no'}</td><td>${S && S.hasFlow ? 'yes' : 'no'}</td></tr>`; }).join('');
    $('dqNote').textContent = `Source: ${an.source}. Errors this session: ${st.errors.join(' · ') || 'none'}.`;
  }
  function renderSettings() {
    const n = st.news || {}; const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    $('srcList').innerHTML = row('Candles', st.data ? esc(st.data.source) : '—') + row('Live stream', st.wsStatus) + row('Spot reference', st.spot ? 'gold-api.com' : '—') + row('Data robot', M.state.source === 'robot' ? '✅ connected (COMEX, DXY, calendar, news)' : 'not connected — using relays') + row('Headlines', esc(n.newsSource || 'unavailable')) + row('Calendar', esc(n.calendarSource || 'unavailable'));
  }

  /* ---------------- controls ---------------- */
  document.querySelectorAll('[data-sym]').forEach(b => b.addEventListener('click', () => { if (st.sym === b.dataset.sym) return; st.sym = b.dataset.sym; document.querySelectorAll('[data-sym]').forEach(x => x.classList.toggle('active', x === b)); st.data = null; st.an = null; st.trades = []; st.bookHist = []; st.quoteHist = []; closeStream(); chart.set(null); $('chartEmpty').style.display = 'flex'; st.loading = false; load(); pollSpot(); }));
  const segs = (id, attr, fn) => document.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => { document.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset[attr]); }));
  segs('tfSeg', 'tf', v => { st.tf = v; renderChart(); }); segs('subSeg', 'sub', v => { st.sub = v; renderChart(); }); segs('indTf', 'itf', v => { st.itf = v; renderPages(); });
  document.querySelectorAll('#optSeg button').forEach(b => b.addEventListener('click', () => { b.classList.toggle('on'); st[b.dataset.opt === 'cone' ? 'cone' : 'planOn'] = b.classList.contains('on'); renderChart(); }));
  $('refreshBtn').addEventListener('click', () => { st.loading = false; load(); refreshNews(); });
  const unlockAudio = () => { if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (audio && audio.state === 'suspended') audio.resume(); };
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  const soundLabel = () => { $('soundBtn').textContent = st.sound ? '🔊' : '🔇'; $('soundBtn').classList.toggle('on', st.sound); }; soundLabel();
  $('soundBtn').addEventListener('click', () => { st.sound = !st.sound; LS.set('sound', st.sound); soundLabel(); if (st.sound && !audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (audio && audio.state === 'suspended') audio.resume(); $('soundBtn').textContent = st.sound ? '🔊' : '🔇'; $('soundBtn').classList.toggle('on', st.sound); if (st.sound) tone(1, 2); });
  $('notifBtn').addEventListener('click', async () => { if (!('Notification' in window)) return toast('Notifications not supported in this browser'); const p = await Notification.requestPermission(); st.notify = p === 'granted'; $('notifBtn').classList.toggle('on', st.notify); toast(st.notify ? 'Notifications enabled (work while this tab stays open)' : 'Notification permission denied'); });
  $('minSev').value = st.minSev; $('minSev').addEventListener('change', e => { st.minSev = +e.target.value; LS.set('minSev', st.minSev); });
  $('voiceOn').checked = st.voice; $('voiceOn').addEventListener('change', e => { st.voice = e.target.checked; LS.set('voice', st.voice); });
  $('sumBtn').addEventListener('click', () => { const s = buildSummary(); $('sumTitle').textContent = s.title; $('sumBody').innerHTML = s.html; $('sum').classList.add('show'); });
  $('sumX').addEventListener('click', () => $('sum').classList.remove('show'));
  $('sum').addEventListener('click', e => { if (e.target.id === 'sum') $('sum').classList.remove('show'); });
  $('sumCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('sumTitle').textContent + '\n' + $('sumBody').innerText); toast('Summary copied'); } catch { toast('Copy not allowed here'); } });
  $('scalpBtn').addEventListener('click', () => openScalpWin()); // V23: opens the 🟣 Scalp window (old 1-min scalp mode retired)
  async function wakeOn() { if (NAT && NAT.keepScreen) { try { NAT.keepScreen(true); } catch { } st.wake = { release: async () => { try { NAT.keepScreen(false); } catch { } } }; $('wakeBtn').classList.add('on'); toast('☀ Screen ON rahegi — dobara dabayein to normal'); return; } try { st.wake = await navigator.wakeLock.request('screen'); st.wake.addEventListener('release', () => { if (!document.hidden) $('wakeBtn').classList.remove('on'); }); $('wakeBtn').classList.add('on'); $('wakeBtn').textContent = '☀'; } catch { toast('Screen-on not supported in this browser'); } }
  $('wakeBtn').addEventListener('click', async () => { if (st.wake) { try { await st.wake.release(); } catch { } st.wake = null; LS.set('wake', false); $('wakeBtn').classList.remove('on'); $('wakeBtn').textContent = '☀'; } else { LS.set('wake', true); wakeOn(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && LS.get('wake', false) && 'wakeLock' in navigator) wakeOn(); });
  $('oppMin').value = String(st.oppMin); $('oppMin').addEventListener('change', e => { st.oppMin = +e.target.value; LS.set('oppMin3', st.oppMin); });
  $('popOn').checked = st.popOn; $('popOn').addEventListener('change', e => { st.popOn = e.target.checked; LS.set('popOn3', st.popOn); toast(st.popOn ? 'Opportunity popups ON' : 'Opportunity popups OFF — alerts still go to the log'); });
  $('scGap').value = String(st.scGap); $('scGap').addEventListener('change', e => { st.scGap = +e.target.value; LS.set('scGap', st.scGap); });
  $('scanBoth').checked = st.scanBoth; $('scanBoth').addEventListener('change', e => { st.scanBoth = e.target.checked; LS.set('scanBoth', st.scanBoth); });
  $('testAlert').addEventListener('click', testOpp);
  $('oppX').addEventListener('click', () => { alarmStop(); $('opp').classList.remove('show'); });
  $('opp').addEventListener('click', e => { if (e.target.id === 'opp') { alarmStop(); $('opp').classList.remove('show'); } });
  $('opp').addEventListener('pointerdown', () => alarmStop(), true); // V27: any tap on the popup stops the alarm
  $('oppGo').addEventListener('click', () => { alarmStop(); const sym = $('opp').dataset.sym; $('opp').classList.remove('show'); if (sym && sym !== st.sym) { document.querySelector(`[data-sym=${sym}]`).click(); nav('overview'); } else { fillFromPlan(); nav('risk'); } });
  $('clearLog').addEventListener('click', () => { st.log = []; LS.set('log', []); renderFeed(); });
  window.addEventListener('resize', () => { renderChart(); });
  $('toRisk').addEventListener('click', () => { fillFromPlan(); nav('risk'); });

  /* settings */
  $('provSel').value = st.prov; $('tdKey').value = st.keys.td; $('fhKey').value = st.keys.fh;
  $('saveSet').addEventListener('click', () => { st.prov = $('provSel').value; st.keys.td = $('tdKey').value.trim(); st.keys.fh = $('fhKey').value.trim(); LS.set('prov', st.prov); LS.set('tdKey', st.keys.td); LS.set('fhKey', st.keys.fh); closeStream(); st.data = null; st.loading = false; load(); refreshNews(); toast('Saved. Reconnecting…'); nav('overview'); });
  $('testSet').addEventListener('click', async () => {
    const out = $('testOut'); out.textContent = 'Testing…'; const lines = [];
    const t = async (name, fn) => { const t0 = performance.now(); try { const r = await fn(); lines.push(`✔ ${name} — ${r} (${Math.round(performance.now() - t0)} ms)`); } catch (e) { lines.push(`✖ ${name} — ${e.message}`); } out.textContent = lines.join('\n'); };
    await t('Binance klines', async () => (await D.binance.klines(st.sym, '5m', 10)).length + ' bars');
    await t('Binance order book', async () => 'imbalance ' + fx((await D.binance.depth(st.sym)).imbalance * 100, 0) + '%');
    await t('gold-api spot', async () => fx((await D.spotQuote(st.sym)).price, 2));
    if ($('tdKey').value.trim()) await t('Twelve Data', async () => (await D.twelve.load(st.sym, $('tdKey').value.trim())).bars['5m'].length + ' 5m bars');
    await t('News + calendar', async () => { const s = await N.refresh({ finnhub: $('fhKey').value.trim() }); return `${s.headlines.length} headlines (${s.newsSource || 'none'}), calendar: ${s.calendarSource || 'none'}${s.errors.length ? '\n     errors: ' + s.errors.join(' | ') : ''}`; });
    await t('Macro (Yahoo DXY/US10Y/COMEX) + CFTC', async () => { const m = await M.refresh(); const k = Object.keys(m.series).filter(x => m.series[x]); return `series: ${k.join(', ') || 'none'} · COT: ${Object.keys(m.cot).join(', ') || 'none'}${m.errors.length ? '\n     errors: ' + m.errors.join(' | ') : ''}`; });
    lines.push(`PMEX offset now: ${st.offNow ? fx(st.offNow.off, 2) + ' (' + st.offNow.src + ')' : 'none'}`); out.textContent = lines.join('\n');
  });

  /* news */
  N.state.onUpdate = sum => { st.news = sum; handleEvents(newsEvents(), false); renderNewsMini(); renderTop(); renderPages(); };
  async function refreshNews() { try { st.news = await N.refresh({ finnhub: st.keys.fh }); handleEvents(newsEvents(), !st.firstRun.news); st.firstRun.news = true; renderNewsMini(); renderTop(); renderPages(); } catch (e) { console.warn(e); } }
  $('mAdd').addEventListener('click', () => { const title = $('mTitle').value.trim(), v = $('mTime').value; if (!title || !v) return toast('Enter event name and time'); const t = Date.parse(v + ':00+05:00'); const list = N.manualEvents().map(({ via, ...e }) => e); list.push({ title, t, impact: $('mImpact').value, country: 'US' }); localStorage.setItem('mg5_manual_events', JSON.stringify(list.filter(e => e.t > Date.now() - 864e5))); $('mTitle').value = ''; refreshNews(); toast('Event added — NEWS LOCK will apply around it'); });

  /* ---------------- risk calculator ---------------- */
  function fillFromPlan() { const p = st.an && st.an.plan; if (!p || !p.entry) return toast('No active plan levels to copy'); const o = pmOff(), off = o ? o.off : 0; $('rSide').value = p.side; $('entry').value = (p.entry + off).toFixed(st.an.dp); $('stop').value = (p.stop + off).toFixed(st.an.dp); $('target').value = (p.t1 + off).toFixed(st.an.dp); risk(); toast(st.offNow ? 'Copied PMEX-price levels' : o ? 'Copied levels converted to PMEX prices (calibrated offset)' : 'Copied Binance/spot levels — set PMEX calibration for contract prices'); }
  $('fillPlan').addEventListener('click', fillFromPlan);
  $('pmexSet').addEventListener('click', () => { const v = +$('pmexIn').value, ask = +$('pmexAsk').value; if (!(v > 0) || !st.data) return toast('Enter the current MT5 SELL (red) price first'); const off = v - st.data.price; if (Math.abs(off) / st.data.price > 0.05) return toast('That is more than 5% away from the live price — check the symbol (Gold vs Silver)'); if (ask && !(ask >= v && ask - v < v * 0.01)) return toast('BUY price must be a little above SELL price'); st.pmex[st.sym] = { off, t: Date.now(), spread: ask ? ask - v : null }; $('pmexAsk').value = ''; LS.set('pmex', st.pmex); $('pmexIn').value = ''; toast(`Calibrated: PMEX = Binance ${off >= 0 ? '+' : ''}${fx(off, st.sym === 'XAG' ? 3 : 2)}`); analyzeNow(); });
  $('pmexClr').addEventListener('click', () => { delete st.pmex[st.sym]; LS.set('pmex', st.pmex); analyzeNow(); });
  $('pmMode').checked = st.pmMode; $('pmMode').addEventListener('change', e => { st.pmMode = e.target.checked; LS.set('pmMode', st.pmMode); analyzeNow(); });
  function risk() {
    const v = id => +$(id).value, eq = v('equity'), pct = v('riskPct'), en = v('entry'), sl = v('stop'), tg = v('target'), ts = v('tickSize'), tv = v('tickValue'), lots = v('lots'), fees = v('fees'), slip = v('slip'), side = $('rSide').value;
    const max = eq * pct / 100; $('rMax').textContent = 'Rs. ' + fx(max);
    if (!(eq > 0) || !(pct > 0) || !(en > 0) || !(sl > 0) || !(ts > 0) || !(tv > 0) || !Number.isInteger(lots) || lots < 1 || fees < 0 || (side === 'BUY' ? sl >= en : sl <= en)) { $('rRes').textContent = '—'; $('rFlag').textContent = 'Check entry, stop side (below entry for BUY), whole lots and tick values'; for (const id of ['rLoss', 'rPct', 'rRew', 'rRR', 'rMaxLots']) $(id).textContent = '—'; return; }
    const perLot = (Math.abs(en - sl) / ts + slip) * tv, loss = perLot * lots + fees, ok = loss <= max;
    $('rRes').textContent = 'Rs. ' + fx(loss); $('rRes').className = 'bigrisk ' + (ok ? 'good' : 'bad');
    $('rFlag').textContent = ok ? 'WITHIN your risk limit (incl. slippage & fees)' : 'RISK TOO HIGH — reduce lots or skip this trade';
    $('rLoss').textContent = 'Rs. ' + fx(loss); $('rPct').textContent = fx(loss / eq * 100) + '%'; $('rMaxLots').textContent = Math.max(0, Math.floor((max - fees) / perLot));
    if (tg > 0 && (side === 'BUY' ? tg > en : tg < en)) { const rew = Math.abs(tg - en) / ts * tv * lots - fees; $('rRew').textContent = 'Rs. ' + fx(rew); $('rRR').textContent = fx(rew / loss, 2) + ' : 1'; } else { $('rRew').textContent = '—'; $('rRR').textContent = '—'; }
  }
  ['equity', 'riskPct', 'entry', 'stop', 'target', 'tickSize', 'tickValue', 'lots', 'fees', 'slip', 'rSide'].forEach(id => $(id).addEventListener('input', risk));
  $('rSide').addEventListener('change', risk);

  /* ---------------- journal ---------------- */
  const jGet = () => { try { return JSON.parse(localStorage.getItem('mg5_journal') || '[]').filter(x => x && typeof x === 'object'); } catch { return []; } };
  function renderJournal() {
    const a = jGet(), wins = a.filter(x => x.pnl > 0), losses = a.filter(x => x.pnl < 0), tot = a.reduce((s, x) => s + x.pnl, 0);
    const gw = wins.reduce((s, x) => s + x.pnl, 0), gl = -losses.reduce((s, x) => s + x.pnl, 0);
    $('jStats').innerHTML = `<div><span>Trades</span><b>${a.length}</b></div><div><span>Win rate (excl. B/E)</span><b>${wins.length + losses.length ? fx(wins.length / (wins.length + losses.length) * 100, 0) + '%' : '—'}</b></div><div><span>Net P/L</span><b class="${a.length ? (tot >= 0 ? 'good' : 'bad') : ''}">${a.length ? 'Rs. ' + fx(tot) : '—'}</b></div><div><span>Profit factor</span><b>${gl ? fx(gw / gl, 2) : '—'}</b></div><div><span>Avg win / avg loss</span><b>${wins.length && losses.length ? fx(gw / wins.length / (gl / losses.length), 2) : '—'}</b></div><div><span>Trades with engine agreement</span><b>${a.filter(x => x.engine && x.engine.agree).length}</b></div>`;
    $('jList').innerHTML = a.slice().reverse().map(i => `<div><b>${esc(i.symbol)} ${esc(i.side)} · ${esc(i.setup)}</b> <small>${esc(i.date)}</small><br><small>Entry ${fx(i.entry)} → Exit ${fx(i.exit)} · <b class="${i.pnl >= 0 ? 'good' : 'bad'}">Rs. ${fx(i.pnl)}</b>${i.engine ? ` · engine ${esc(i.engine.state)} (${i.engine.comp > 0 ? '+' : ''}${fx(i.engine.comp, 0)})` : ''}</small><br><small>${esc(i.notes)}</small></div>`).join('') || '<p class="hint">No trades logged yet.</p>';
  }
  $('jSave').addEventListener('click', () => {
    const en = +$('jEntry').value, ex = +$('jExit').value, pnl = +$('jPnl').value; if (!(en > 0) || !(ex > 0) || $('jPnl').value === '') return toast('Fill entry, exit and net P/L');
    const an = st.an, side = $('jSide').value; const engine = an ? { state: an.plan.state, comp: an.composite * 100, agree: (side === 'BUY') === (an.composite > 0) } : null;
    const a = jGet(); a.push({ symbol: $('jSym').value, side, setup: $('jSetup').value, entry: en, exit: ex, pnl, notes: $('jNotes').value.slice(0, 400), date: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }), engine });
    localStorage.setItem('mg5_journal', JSON.stringify(a.slice(-1000))); $('jNotes').value = ''; renderJournal(); toast('Saved on this device');
  });
  $('jExport').addEventListener('click', () => { const cols = ['date', 'symbol', 'side', 'entry', 'exit', 'pnl', 'setup', 'notes']; const safe = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }; const csv = [cols.join(','), ...jGet().map(r => cols.map(c => safe(r[c])).join(','))].join('\r\n'); const a = null; void a; toast(saveMsg(saveFile('MetalGuardian_Journal.csv', 'text/csv', csv), 'MetalGuardian_Journal.csv')); });

  /* ---------------- V6: proof label, "I took this trade" monitor, export ---------------- */
  function proofOf(kind) {
    const t = T.stats(kind), need = 30;
    if (t.done >= need && t.netR > 0) return { ok: true, label: `PROVEN · ${t.done} tested`, text: '' };
    return { ok: false, label: `UNPROVEN · ${t.done}/${need} tested`, text: t.done ? `live record ${fx(t.winRate * 100, 0)}% hit, ${t.netR >= 0 ? '+' : ''}${fx(t.netR, 1)}R on ${t.done} signals` : 'no closed signals yet on this device' };
  }
  const dpOf = s => s === 'XAG' ? 3 : 2, nmOf = s => s === 'XAU' ? 'Gold' : 'Silver';
  /* ---------- V8: day helpers, account & limits ---------- */
  const PKO = 5 * 3600e3, dayKey = (t = Date.now()) => new Date(t + PKO).toISOString().slice(0, 10), dayStartT = (t = Date.now()) => Math.floor((t + PKO) / 864e5) * 864e5 - PKO;
  function acct() { return { pkr: +LS.get('accPkr', 0), risk: +LS.get('riskPct', 1), fx: +LS.get('usdPkr', 280), maxT: +LS.get('maxTrades', 2), maxL: +LS.get('maxLoss', 2) }; }
  function riskLine(sym, stopDist) {
    const a = acct(), dp = dpOf(sym); if (!(stopDist > 0)) return '';
    const per = stopDist * a.fx; let t = `Risk per 1 oz: $${fx(stopDist, dp)} ≈ PKR ${Math.round(per).toLocaleString()}`;
    if (a.pkr > 0) { const rk = a.pkr * a.risk / 100; { const L = Math.floor(rk / per); t += ` · your ${a.risk}% risk = PKR ${Math.round(rk).toLocaleString()} → ${sym === 'XAU' ? (L >= 1 ? `max ${L} lot(s) GO1OZ` : `stop too wide for ${a.risk}% — 1 lot would risk ${fx(per / a.pkr * 100, 2)}%`) : `max ${fx(rk / per, 1)} oz`}`; } }
    else t += ' · set your account size in Data & settings to get the lot size';
    return t;
  }
  function dayStats() {
    const s0 = dayStartT(), all = LS.get('mytrades', []).filter(t => t.t >= s0), open = st.myTrade && st.myTrade.t >= s0 ? 1 : 0, a = acct();
    const losses = all.filter(t => isNum(t.resultR) ? t.resultR < 0 : isNum(t.pnl) && t.pnl < 0).length, wins = all.filter(t => isNum(t.resultR) ? t.resultR > 0 : isNum(t.pnl) && t.pnl > 0).length;
    const R = all.reduce((s, t) => s + (isNum(t.resultR) ? t.resultR : 0), 0);
    return { trades: all.length + open, closed: all.length, losses, wins, R, a, stop: losses >= a.maxL || all.length + open >= a.maxT };
  }
  function dayState() { let d = LS.get('day', null); if (!d || d.date !== dayKey()) d = { date: dayKey(), plan: {}, q: {}, events: [] }; return d; }
  function saveDay(d) { d.events = d.events.slice(-60); LS.set('day', d); }
  function dayEvent(type, sym, side, text, key) { const d = dayState(); if (key && d.events.some(e => e.key === key)) return false; d.events.push({ t: Date.now(), type, sym, side, text, key }); saveDay(d); renderPlan(); return true; }
  /* ---------- I took this trade (BUY or SELL) ---------- */
  function defaultLevels(sym, side, entry) { const q = st.q[sym], a = (q && q.atr) || (st.dp[sym] && st.dp[sym].atr1h) || (sym === 'XAU' ? 15 : 0.4), d = side === 'BUY' ? 1 : -1; return { stop: entry - d * 1.5 * a, t1: entry + d * 1.5 * a, t2: entry + d * 2.5 * a, a }; }
  function openTake(pre) {
    for (const id of ['tkEntry', 'tkStop', 'tkT1']) { const el = document.getElementById(id); if (el) el.classList.remove('chk'); }
    const p = pre || {}, sym = p.sym || st.sym, dp = dpOf(sym), cur = curPrice(sym), side = p.side || 'BUY';
    $('takeTitle').textContent = p.kind === 'zone' ? `${side} ${nmOf(sym)} — from ⚡ zone scalp` : p.kind === 'quality' ? `${side} ${nmOf(sym)} — from ★ signal` : `${side} ${nmOf(sym)} — my own trade`;
    $('tkSym').value = sym; $('tkSide').value = side;
    const entry = isNum(cur && cur.price) ? cur.price : isNum(p.entry) ? p.entry : null; $('tkEntry').value = isNum(entry) ? entry.toFixed(dp) : '';
    const dl = isNum(entry) ? defaultLevels(sym, side, entry) : {};
    const sp = (v, k) => isNum(v) ? v.toFixed(dp) : isNum(dl[k]) ? dl[k].toFixed(dp) : '';
    $('tkStop').value = sp(p.stop, 'stop'); $('tkT1').value = sp(p.t1, 't1'); $('tkT2').value = sp(p.t2, 't2');
    $('tkNote').innerHTML = `Prices ${st.pmMode && st.offNow ? 'in <b>PMEX terms</b> (MT5 SELL price)' : 'in <b>Binance terms</b> — turn ON PMEX price mode if you enter MT5 prices'}. Entry = current price — change it to your real fill. ${p.stop ? '' : 'Stop/targets pre-filled at 1.5 / 1.5 / 2.5 × the 1-hour ATR — edit them to your own levels.'}`;
    $('tkOz').value = ozDef(sym); $('tkShotInfo').textContent = 'Screenshot se entry, SL, TP aur PMEX ki qeemat khud bhar jayegi (AI key chahiye). Bharne ke baad numbers check kar lein.';
    $('take').dataset.kind = p.kind || 'manual'; st.takePre = p; st.tkEdited = !!p.stop; $('take').classList.add('show');
  }
  $('tkSide').addEventListener('change', () => { // switching BUY ↔ SELL flips the default stop/targets so a SELL is never rejected
    const sym = $('tkSym').value, side = $('tkSide').value, e = +$('tkEntry').value, dp = dpOf(sym); if (!(e > 0)) return;
    const dl = defaultLevels(sym, side, e); $('tkStop').value = dl.stop.toFixed(dp); $('tkT1').value = dl.t1.toFixed(dp); $('tkT2').value = dl.t2.toFixed(dp);
    $('takeTitle').textContent = `${side} ${nmOf(sym)}`; toast(`${side}: stop ${side === 'BUY' ? 'below' : 'above'} entry, targets ${side === 'BUY' ? 'above' : 'below'} — adjust if needed`);
  });
  $('takeBuy').addEventListener('click', () => openTake({ sym: st.sym, side: 'BUY', kind: 'manual' }));
  $('takeSell').addEventListener('click', () => openTake({ sym: st.sym, side: 'SELL', kind: 'manual' }));
  function curPrice(sym) {
    if (st.otherPx && st.otherPx.sym === sym && st.sym !== sym && Date.now() - st.otherPx.t < 30e3) return { price: st.otherPx.price, live: true, an: st.other && st.other.sym === sym ? st.other.an : null };
    if (st.data && st.sym === sym && st.data.provider !== 'spot') return { price: st.data.price + (st.offNow ? st.offNow.off : 0), live: true, an: st.an };
    if (st.other && st.other.sym === sym) return { price: st.other.price, live: false, an: st.other.an, age: Date.now() - st.other.t };
    return null;
  }
  $('tkX').addEventListener('click', () => $('take').classList.remove('show'));
  $('tkSave').addEventListener('click', () => { LS.set('oz_' + $('tkSym').value, +$('tkOz').value || ozDef($('tkSym').value));
    const sym = $('tkSym').value, side = $('tkSide').value, entry = +$('tkEntry').value, stop = +$('tkStop').value, t1 = +$('tkT1').value, t2 = +$('tkT2').value, dir = side === 'BUY' ? 1 : -1;
    if (!(entry > 0) || !(stop > 0)) return toast('Entry and stop-loss are required. A trade without a stop-loss cannot be monitored safely.');
    if ((entry - stop) * dir <= 0) return toast(`${side}: stop-loss must be ${dir > 0 ? 'BELOW' : 'ABOVE'} the entry.`);
    { const risk = Math.abs(entry - stop), lots = +$('tkLots').value || 1, pkr = Math.round(risk * (sym === 'XAU' ? 1 : (+$('tkOz').value || 10)) * lots * acct().fx), tr1h = st.mk[sym] && st.mk[sym].ms.trend;
      const warn = [risk > 20 ? `SL entry se $${fx(risk, 1)} door hai — ${lots} lot par nuqsan Rs ${pkr.toLocaleString()} tak. App ke signals ka SL aam tor par $4–15 hota hai.` : '', tr1h && tr1h === -dir ? `Ye ${side} 1 ghante ke trend ke KHILAF hai (test mein trend ke khilaf trades kamzor).` : ''].filter(Boolean);
      if (warn.length && !confirm('⚠️ Trade save karne se pehle:\n\n' + warn.join('\n\n') + '\n\nPhir bhi save karein?')) return; }
    if (t1 > 0 && (t1 - entry) * dir <= 0) return toast(`${side}: target 1 must be ${dir > 0 ? 'ABOVE' : 'BELOW'} the entry.`);
    if (t2 > 0 && (t2 - (t1 || entry)) * dir <= 0) return toast(`${side}: target 2 must be beyond target 1.`);
    const pre = st.takePre || {}, kind = $('take').dataset.kind, k = st.keepTrade;
    st.myTrade = { id: Date.now().toString(36), sym, side, entry, stop, origStop: stop, t1: t1 > 0 ? t1 : null, t2: t2 > 0 ? t2 : null, lots: +$('tkLots').value || 1, oz: sym === 'XAU' ? 1 : (+$('tkOz').value || ozDef(sym)), kind, holdH: kind === 'quality' ? 24 : null, timeStop: kind === 'scalp' ? pre.timeStop || 30 : kind === 'zone' ? 90 : null, t: Date.now(), pmex: !!(st.pmMode && st.offNow),
      signal: pre.side ? { side: pre.side, entry: pre.entry, stop: pre.stop, t1: pre.t1, pWin: pre.pWin } : null, sigKey: pre.sigKey || null, fired: {}, peakR: 0, worstR: 0, notes: [] };
    if (k) { const tr = st.myTrade; tr.id = k.id; tr.t = k.t; tr.notes = k.notes; tr.peakR = k.peakR; tr.worstR = k.worstR; tr.signal = k.signal; tr.kind = k.kind; tr.holdH = k.holdH; tr.origStop = k.origStop || k.stop; tr.fired = { ...k.fired }; tr.sigKey = k.sigKey; tr.sigFailed = k.sigFailed; st.keepTrade = null; tradeNote('EDIT', `Edited: SL ${fx(stop, dpOf(sym))}${t1 ? ', TP1 ' + fx(t1, dpOf(sym)) : ''}${t2 ? ', TP2 ' + fx(t2, dpOf(sym)) : ''}`); }
    LS.set('mytrade', st.myTrade); $('take').classList.remove('show'); alarmStop(); $('opp').classList.remove('show');
    if (sym !== st.sym) { const b = document.querySelector(`[data-sym=${sym}]`); if (b) b.click(); }
    if (!k) { tradeNote('START', `Monitoring started: ${side} ${nmOf(sym)} @ ${fx(entry, dpOf(sym))}, SL ${fx(stop, dpOf(sym))}${t1 > 0 ? `, TP1 ${fx(t1, dpOf(sym))}` : ''}${t2 > 0 ? `, TP2 ${fx(t2, dpOf(sym))}` : ''}`); dayEvent('TRADE', sym, side, `You took ${side} ${nmOf(sym)} @ ${fx(entry, dpOf(sym))}`); }
    toast(`✅ ${side} trade monitoring ON. New popups are paused until you close it.`); renderTradeBar(); renderPlan();
  });
  function tradeNote(code, text, why) { const tr = st.myTrade; if (!tr) return; tr.notes.push({ t: Date.now(), code, text, why: why || [] }); if (tr.notes.length > 80) tr.notes.shift(); LS.set('mytrade', tr); }
  /* Why is the market moving against the trade? Concrete opposing evidence from the latest analysis. */
  function explainAgainst(tr, an) {
    const dir = tr.side === 'BUY' ? 1 : -1, out = [];
    if (!an) return ['Live analysis for this metal is not loaded yet.'];
    if (isNum(an.composite) && an.composite * dir < -0.1) out.push(`Overall analysis turned ${dir > 0 ? 'bearish' : 'bullish'} (score ${an.composite > 0 ? '+' : ''}${fx(an.composite * 100, 0)}).`);
    const votes = [];
    for (const tf of ['5m', '15m', '1h']) { const s = an.per && an.per[tf]; if (!s || !s.votes) continue; for (const v of s.votes) if (Math.sign(v.v) === -dir && Math.abs(v.v) >= 0.5) votes.push({ tf, v }); }
    votes.sort((a, b) => Math.abs(b.v.v) * b.v.w - Math.abs(a.v.v) * a.v.w);
    const seen = new Set(); for (const x of votes) { if (seen.has(x.v.name) || out.length >= 4) continue; seen.add(x.v.name); out.push(`${x.tf}: ${x.v.name} is ${dir > 0 ? 'bearish' : 'bullish'}${x.v.text ? ` (${x.v.text})` : ''}.`); }
    const f = an.flow; if (f && f.available && isNum(f.buyPct) && (dir > 0 ? f.buyPct < 47 : f.buyPct > 53)) out.push(`Order flow: ${dir > 0 ? 'sellers' : 'buyers'} in control (${fx(dir > 0 ? 100 - f.buyPct : f.buyPct, 0)}% of volume, last 2h).`);
    const q = st.q[tr.sym], c = q && q.ctx; if (c && isNum(c.dxy4h) && Math.abs(c.dxyZ) >= 1 && (c.dxyZ > 0) === (dir > 0)) out.push(`Dollar moved ${c.dxy4h >= 0 ? '+' : ''}${fx(c.dxy4h, 2)}% in 4h — against this ${tr.side}.`);
    const recent = (an.events || []).filter(e => e.dir === -dir && Date.now() - e.t < 45 * 60e3).slice(-2); for (const e of recent) out.push(`Recent: ${e.text}.`);
    const n = st.news; if (n && n.next && n.next.t - Date.now() > 0 && n.next.t - Date.now() < 45 * 60e3) out.push(`${n.next.title} in ${Math.ceil((n.next.t - Date.now()) / 60e3)} min — sharp move / spread widening likely.`);
    if (!out.length) out.push('No strong opposing signal — normal noise against the entry so far. Respect the stop-loss.');
    return out;
  }
  function tradeAlert(level, title, body, why) {
    const tr = st.myTrade; tradeNote(level, title + ' — ' + body, why);
    const item = { key: `MYTRADE:${tr.id}:${level}:${Date.now()}`, type: 'MY_TRADE', dir: level === 'good' ? 1 : -1, sev: 3, tf: 'TRADE', t: Date.now(), at: Date.now(), sym: tr.sym, text: `${title} — ${body}`, why, price: (curPrice(tr.sym) || {}).price };
    st.log.unshift(item); LS.set('log', st.log.slice(0, 300)); renderFeed();
    st.tbWhy = { title, body, why, level, t: Date.now() }; inboxAdd('loud', tr.sym, `${level === 'good' ? '✅' : '⚠️'} ${nmOf(tr.sym)} ${tr.side} trade: ${title}`, body + (why && why.length ? '\n• ' + why.slice(0, 4).join('\n• ') : ''));
    toast(`<b>${esc(title)}</b><br>${esc(body)}`);
    tbAlarm(level === 'good' ? 1 : -1, level === 'bad' ? 120e3 : 20e3); $('tbar').classList.add('blink'); st.tbBlink = true;
    if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate([400, 150, 400, 150, 400]);
    if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(`${level === 'good' ? '✅' : '⚠️'} ${nmOf(tr.sym)} ${tr.side}: ${title}`, { body: body + (why && why.length ? '\n' + why.slice(0, 3).join('\n') : ''), icon: 'icon-192.png', tag: 'mytrade', requireInteraction: true, renotify: true }); } catch { } }
    if (st.voice && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(`${nmOf(tr.sym)} trade. ${title}`));
    renderTradeBar();
  }
  function tbAlarm(dir, ms) { tbAlarmStop(); if (!st.sound) return; const t0 = Date.now(); melody(dir); st.tbAlarmT = setInterval(() => { if (Date.now() - t0 > ms) return tbAlarmStop(); melody(dir); }, 3500); }
  function tbAlarmStop() { if (st.tbAlarmT) clearInterval(st.tbAlarmT); st.tbAlarmT = null; }
  $('tbar').addEventListener('click', e => { if (!e.target.closest('button')) tbAlarmStop(); });
  /* What should I do NOW with my open trade? One clear instruction, re-evaluated every 2 s. */
  function advise(tr, px, r, an) {
    const d = tr.side === 'BUY' ? 1 : -1, dp = dpOf(tr.sym), hrs = (Date.now() - tr.t) / 3600e3, n = st.news, F = tr.fired;
    const mNews = n && n.next && n.next.t > Date.now() ? (n.next.t - Date.now()) / 60e3 : null, q = st.q[tr.sym];
    if ((px - (tr.effStop ?? tr.stop)) * d <= 0) return { code: 'CLOSE_SL', lv: 'bad', t: `CLOSE — stop ${fx(tr.effStop ?? tr.stop, dp)} hit. Exit now; do not move the stop.` };
    if (tr.extOffer) return { code: 'EXTEND', lv: 'good', t: `HOLD — naya TP ${fx(tr.extOffer.t2, dp)} (stop ${fx(tr.extOffer.stop, dp)}). "Apply new TP" dabayein, ya profit le kar band karein.` };
    if (tr.t2 && (px - tr.t2) * d >= 0) return { code: 'CLOSE_T2', lv: 'good', t: `CLOSE the rest — TP2 ${fx(tr.t2, dp)} reached. Trade complete.` };
    if (F.t1) return { code: 'RUNNER', lv: 'good', t: `TP1 done → keep 50% running, stop at entry ${fx(tr.entry, dp)}${tr.t2 ? `, aim TP2 ${fx(tr.t2, dp)} (${fx(Math.abs(tr.t2 - px), dp)} away)` : ''}.` };
    if (tr.holdH && hrs >= tr.holdH) return { code: 'TIME', lv: 'warn', t: `CLOSE — ${tr.holdH} h time limit reached (${r >= 0 ? '+' : ''}${fx(r, 2)}R). The tested setup does not hold longer.` };
    if (isNum(mNews) && mNews <= 30 && r >= 0.5) return { code: 'NEWS_BOOK', lv: 'warn', t: `BOOK 50% now — ${n.next.title} in ${Math.round(mNews)} min and you are +${fx(r, 2)}R. Move stop to entry.` };
    if (isNum(mNews) && mNews <= 20 && r < 0) return { code: 'NEWS_RISK', lv: 'bad', t: `REDUCE / CLOSE — ${n.next.title} in ${Math.round(mNews)} min while the trade is ${fx(r, 2)}R. News spikes often jump the stop.` };
    const opp = q && ((q.watch && q.watch.dir === -d) || (q.signals || []).some(s => s.dir === -d));
    if (opp) return { code: 'OPPOSITE', lv: 'bad', t: `OPPOSITE pattern on the 1-hour chart — close${r > 0 ? ' and keep the profit' : ''} or tighten the stop.` };
    if (tr.sigFailed && !F.t1 && r < 0.5) return { code: 'FAILED_HOLD', lv: 'warn', t: `CONFIRMATION FAILED — tested success for this trade is now ${rate(E.Q_STATS.PIN[tr.sym].failedHold)}. Close early or keep the original stop; never add more.` };
    if (r >= 1 && !F.be) return { code: 'MOVE_BE', lv: 'good', t: `MOVE STOP to entry ${fx(tr.entry, dp)} now (+${fx(r, 2)}R) — this trade can no longer lose.` };
    if (r <= -0.6 && an && an.composite * d <= -0.3) return { code: 'CUT', lv: 'bad', t: `CONSIDER CUTTING EARLY — ${fx(r, 2)}R and the analysis has turned against you. A smaller loss now beats the full stop.` };
    return { code: 'HOLD', lv: '', t: `HOLD — plan intact. Stop ${fx(tr.effStop ?? tr.stop, dp)}${F.be ? ' (moved to entry)' : ''} (${fx(Math.abs(px - (tr.effStop ?? tr.stop)), dp)} away)${tr.t1 ? ` · TP1 ${fx(tr.t1, dp)} (${fx(Math.abs(tr.t1 - px), dp)} away)` : ''}${tr.holdH ? ` · ${fx(Math.max(0, tr.holdH - hrs), 1)} h left` : ''}.` };
  }
  function monitorTrade() {
    { const tr0 = st.myTrade; if (tr0 && tr0.id && LS.get('closedTr', []).includes(tr0.id)) { st.myTrade = null; LS.set('mytrade', null); try { renderTradeBar(); } catch { } return; } } // V34: closed on another device
    const tr = st.myTrade; if (!tr) return; const cp = curPrice(tr.sym); if (!cp || !isNum(cp.price) || Math.abs(cp.price / tr.entry - 1) > 0.15) { renderTradeBar(); return; } // >15% away = wrong metal / data glitch → ignore
    const dir = tr.side === 'BUY' ? 1 : -1, risk = Math.abs(tr.entry - (tr.origStop || tr.stop)) || Math.abs(tr.entry - tr.stop), px = cp.price, r = (px - tr.entry) * dir / risk, dp = dpOf(tr.sym), F = tr.fired, once = k => F[k] ? false : (F[k] = Date.now(), true);
    tr.lastR = r; tr.lastPx = px; tr.peakR = Math.max(tr.peakR || 0, r); tr.worstR = Math.min(tr.worstR || 0, r);
    const an = cp.an && cp.an.sym === tr.sym ? cp.an : null, why = () => explainAgainst(tr, an), sl = F.be ? tr.entry : tr.stop; tr.effStop = sl;
    const deeper = { sl: ['m80', 'm50', 'm25'], m80: ['m50', 'm25'], m50: ['m25'] }, mark = k => { for (const x of deeper[k] || []) F[x] = F[x] || Date.now(); };
    if ((px - sl) * dir <= 0) mark('sl'); else if (r <= -0.8) mark('m80'); else if (r <= -0.5) mark('m50');
    if ((px - sl) * dir <= 0 && once('sl')) tradeAlert(r > -0.05 ? 'warn' : 'bad', r > -0.05 ? 'STOPPED AT ENTRY' : 'STOP-LOSS HIT', `Price ${fx(px, dp)} crossed your stop ${fx(sl, dp)}. If MT5 has not closed it, close it now — do not move the stop.`, r > -0.05 ? [] : why());
    else if (r <= -0.8 && once('m80')) tradeAlert('bad', `${tr.side}: stop-loss ke bilkul qareeb (−0.8R)`, `Price ${fx(px, dp)} · stop ${fx(tr.stop, dp)} only ${fx(Math.abs(px - tr.stop), dp)} away. Keep the stop or exit early — never widen it.`, why());
    else if (r <= -0.5 && once('m50')) tradeAlert('bad', `${tr.side}: aadhe stop-loss tak (−0.5R)`, `Price ${fx(px, dp)} is halfway to your stop ${fx(tr.stop, dp)}. If most reasons below point against you, a smaller loss now is an option.`, why());
    else if (r <= -0.25 && once('m25')) tradeAlert('warn', `${tr.side} loss mein ja rahi hai (−0.25R)`, `Price ${fx(px, dp)} vs entry ${fx(tr.entry, dp)}. Why the market is going against you:`, why());
    if (tr.t1 && (px - tr.t1) * dir >= 0 && once('t1')) { F.be = F.be || Date.now(); if (!momentumWith(tr.sym, dir) || !offerExtend(tr, px, 't1')) tradeAlert('good', 'TP1 HIT 🎯 — book 50%', `Price ${fx(px, dp)} reached TP1 ${fx(tr.t1, dp)}. Close HALF now and move the stop to entry ${fx(tr.entry, dp)}.${tr.t2 ? ` Let the rest run to TP2 ${fx(tr.t2, dp)}.` : ''}`, []); }
    else if (r >= 1 && once('p1') && (F.be = F.be || Date.now())) tradeAlert('good', '+1R profit — move stop to entry', `Price ${fx(px, dp)}. Move your stop to ${fx(tr.entry, dp)} in MT5 so this trade cannot become a loss.`, []);
    if (tr.t2 && (px - tr.t2) * dir >= 0 && once('t2') && !offerExtend(tr, px, 't2')) tradeAlert('good', 'TP2 HIT 🎯🎯 — close the rest', `Price ${fx(px, dp)} reached TP2 ${fx(tr.t2, dp)}. Close the remaining position and press "Close trade" here.`, []);
    if (tr.peakR >= 0.8 && r <= 0.1 && !F.sl && !F.t1 && once('giveback')) tradeAlert('warn', 'Profit wapas ja raha hai', `Trade was +${fx(tr.peakR, 1)}R, now ${r >= 0 ? '+' : ''}${fx(r, 2)}R. Consider exiting at break-even.`, why());
    if (tr.timeStop && Date.now() - tr.t > tr.timeStop * 60e3 && r < 0.3 && once('time')) tradeAlert('warn', `Time-stop (${tr.timeStop} min)`, `Scalp has not reached target in time (${r >= 0 ? '+' : ''}${fx(r, 2)}R). Consider closing.`, why());
    if (tr.t1 && !F.t1) { const pr = (px - tr.entry) * dir / ((tr.t1 - tr.entry) * dir); if (pr >= 0.7 && once('nearT1')) tradeAlert('good', `TP1 QAREEB 🎯 — ${fx(pr * 100, 0)}% raasta tay`, `Price ${fx(px, dpOf(tr.sym))}, TP1 ${fx(tr.t1, dpOf(tr.sym))} sirf ${fx(Math.abs(tr.t1 - px), dpOf(tr.sym))} door. Tayyar rahein: TP1 par 50% band karein, stop entry par.${momentumWith(tr.sym, dir) ? ' Momentum saath hai — TP barhane ka popup aa sakta hai.' : ''}`, []); }
    if (tr.t2 && F.t1 && !F.t2) { const pr = (px - tr.t1) * dir / ((tr.t2 - tr.t1) * dir); if (pr >= 0.7 && once('nearT2')) tradeAlert('good', `TP2 ki taraf 🎯🎯 — ${fx(pr * 100, 0)}% raasta tay`, `TP2 ${fx(tr.t2, dpOf(tr.sym))} sirf ${fx(Math.abs(tr.t2 - px), dpOf(tr.sym))} door.${momentumWith(tr.sym, dir) ? ' Momentum zinda hai — TP2 par app naya TP batayegi.' : ' Momentum kam — TP2 par baqi band karein.'}`, []); }
    mkTradeCheck(tr, px, r);
    const adv = advise(tr, px, r, an); tr.advice = adv;
    const loud = ['TIME', 'NEWS_BOOK', 'NEWS_RISK', 'OPPOSITE', 'CUT', 'CLOSE_T2'];
    if (loud.includes(adv.code) && once('adv_' + adv.code)) tradeAlert(adv.lv || 'warn', adv.t.split(' — ')[0], adv.t, adv.code === 'CUT' || adv.code === 'OPPOSITE' ? why() : []);
    if (Date.now() - (tr.saved || 0) > 30e3) { tr.saved = Date.now(); LS.set('mytrade', tr); }
    renderTradeBar();
  }
  function renderTradeBar() {
    const tr = st.myTrade, bar = $('tbar'); if (!tr) { bar.className = 'tradebar'; return; }
    const dp = dpOf(tr.sym), dir = tr.side === 'BUY' ? 1 : -1, cp0 = curPrice(tr.sym), cp = cp0 && isNum(cp0.price) && Math.abs(cp0.price / tr.entry - 1) <= 0.15 ? cp0 : null, r = tr.lastR, px = cp ? cp.price : tr.lastPx, a = acct();
    const mins = Math.round((Date.now() - tr.t) / 60e3), usdv = isNum(px) ? (exitPx(tr, px) - tr.entry) * dir : NaN, oz = ozOf(tr), lots = tr.lots || 1, pkr = usdv * oz * lots * a.fx;
    const unit = tr.sym === 'XAU' ? 1 : 0.01, uname = tr.sym === 'XAU' ? 'points ($)' : 'cents', P = v => fx(v / unit, tr.sym === 'XAU' ? 1 : 0);
    $('tbKick').textContent = `MERI ${tr.side} TRADE · LIVE MONITORING${st.pmMode && activeOffset(tr.sym) ? ' · PMEX qeemat' : ' · ⚠ Binance qeemat'}${cp && !cp.live ? ` · ⚠ qeemat ${Math.round((cp.age || 0) / 60e3)} min purani` : ''}`;
    $('tbHead').innerHTML = `<span class="mtag m-${tr.sym}">${MN(tr.sym)}</span> <span class="${dir > 0 ? 'good' : 'bad'}">${dir > 0 ? '▲ BUY' : '▼ SELL'}</span> @ ${fx(tr.entry, dp)} → abhi <b>${fx(px, dp)}</b>`;
    $('tbPl').innerHTML = isNum(usdv) ? `<span class="${usdv >= 0 ? 'good' : 'bad'}">${usdv >= 0 ? '+' : '−'} Rs ${Math.abs(Math.round(pkr)).toLocaleString()} ${usdv >= 0 ? 'PROFIT' : 'LOSS'}</span><small>${usdv >= 0 ? '+' : '−'}${P(Math.abs(usdv))} ${uname} · ${lots} lot × ${oz} oz · ${isNum(r) ? (r >= 0 ? '+' : '') + fx(r, 2) + 'R' : ''}</small>` : '—';
    const tgt = tr.fired.t1 && tr.t2 ? tr.t2 : tr.t1 || tr.t2, base = tr.fired.t1 && tr.t2 ? tr.entry : tr.entry;
    if (tgt && isNum(usdv)) { const tot = (tgt - base) * dir, cov = usdv, left = tot - cov, pct = Math.max(-100, Math.min(100, cov / tot * 100)), risk = Math.abs(tr.entry - tr.stop), lp = usdv < 0 ? Math.min(100, -usdv / risk * 100) : 0;
      $('tbBar').style.width = (usdv >= 0 ? Math.max(0, pct) : lp) + '%'; $('tbBar').className = usdv >= 0 ? '' : 'neg'; $('tbMark1').style.left = tr.t2 && !tr.fired.t1 && tr.t1 ? Math.min(100, ((tr.t1 - tr.entry) * dir) / ((tr.t2 - tr.entry) * dir) * 100) + '%' : '-10px';
      $('tbPts').innerHTML = usdv >= 0 ? `🎯 ${tr.fired.t1 ? 'TP2' : 'TP1'} target: <b>${P(tot)}</b> ${uname} · cover: <b class="good">${P(cov)}</b> (${fx(pct, 0)}%) · baqi: <b>${P(Math.max(0, left))}</b>` : `🛑 Loss ki taraf: SL tak ${P(risk)} ${uname} mein se <b class="bad">${P(-usdv)}</b> ja chuke (${fx(lp, 0)}%) · TP1 tak ${P(tot - cov)} baqi`; }
    else { $('tbBar').style.width = '0'; $('tbPts').textContent = 'TP set nahi — Edit SL/TP se TP lagayein'; }
    $('tbAdvice').innerHTML = tr.advice ? `<b class="${tr.advice.lv}">👉 ${esc(tr.advice.t)}</b>` : '';
    const mk = st.mk[tr.sym], live = [];
    if (mk) { const ms = mk.ms, fav = v => v * dir > 0; live.push(`📈 Pichle 15 min: <b class="${fav(ms.d15) ? 'good' : 'bad'}">${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, dp)}</b> — ${fav(ms.d15) ? 'aap ke favour mein' : Math.abs(ms.d15) < 0.2 * ms.atr15 ? 'qareeban barabar' : 'aap ke khilaf'}`);
      live.push(`⚡ Momentum: <b>${esc(REG[ms.regime][0])}</b> — ${ms.trend === dir ? 'bara rujhaan aap ke saath ✅' : 'bara rujhaan aap ke khilaf ⚠️'}${ms.breakout ? ` · breakout ${ms.breakout.dir > 0 ? 'upar' : 'neeche'}` : ''}`);
      live.push(`🕐 Agla 1 ghanta (aam range): ${fx(ms.exp1h.lo, dp)} – ${fx(ms.exp1h.hi, dp)}${tgt ? ((tgt - ms.exp1h.lo) * (tgt - ms.exp1h.hi) <= 0 ? ' · target is range ke andar hai' : ' · target is range se bahar — waqt lag sakta hai') : ''}`); }
    if (isNum(px)) live.push(`🎯 ${tr.t1 && !tr.fired.t1 ? `TP1 ${fx(tr.t1, dp)} tak ${P(Math.abs(tr.t1 - px))}` : tr.t2 ? `TP2 ${fx(tr.t2, dp)} tak ${P(Math.abs(tr.t2 - px))}` : ''} · SL ${fx(tr.effStop ?? tr.stop, dp)} tak ${P(Math.abs(px - (tr.effStop ?? tr.stop)))} ${uname}`);
    $('tbLive').innerHTML = live.map(x => `<li>${x}</li>`).join('');
    $('tbSub').innerHTML = `SL ${fx(tr.stop, dp)}${tr.t1 ? ` · TP1 ${fx(tr.t1, dp)}${tr.fired.t1 ? ' ✓' : ''}` : ''}${tr.t2 ? ` · TP2 ${fx(tr.t2, dp)}` : ''} · ${mins < 120 ? mins + ' min' : fx(mins / 60, 1) + ' ghante'} se khuli`;
    const w = st.tbWhy && Date.now() - st.tbWhy.t < 30 * 60e3 ? st.tbWhy : null;
    $('tbWhy').innerHTML = w ? `<li><b>${esc(w.title)}</b> (${pkt(w.t)}) — ${esc(w.body)}</li>` + (w.why || []).map(x => `<li>${esc(x)}</li>`).join('') : '';
    $('tbExt').style.display = tr.extOffer ? '' : 'none'; if (tr.extOffer) $('tbExt').textContent = `Apply new TP ${fx(tr.extOffer.t2, dp)}`;
    bar.className = 'tradebar on m-' + tr.sym + (st.tbBlink ? ' blink' : '') + ' ' + (isNum(r) ? (r <= -0.5 ? 'bad' : r < -0.15 ? 'warn' : r > 0.3 ? 'good' : '') : '');
  }
  $('tbExt').addEventListener('click', () => { const tr = st.myTrade; if (!tr || !tr.extOffer) return; const o = tr.extOffer, dp = dpOf(tr.sym); tr.t2 = o.t2; tr.stop = o.stop; tr.effStop = o.stop; tr.fired.be = tr.fired.be || Date.now(); delete tr.fired.t2; delete tr.fired.adv_CLOSE_T2; tr.extOffer = null; tradeNote('EXTEND', `TP extended to ${fx(o.t2, dp)}, stop ${fx(o.stop, dp)}`); LS.set('mytrade', tr); tbAlarmStop(); toast(`✅ Naya TP ${fx(o.t2, dp)} · stop ${fx(o.stop, dp)} — MT5 mein bhi badlein`); renderTradeBar(); });
  $('tbEdit').addEventListener('click', () => { const tr = st.myTrade; if (!tr) return; st.takePre = { ...tr }; $('take').dataset.kind = tr.kind; $('takeTitle').textContent = `Edit ${tr.side} trade`;
    $('tkSym').value = tr.sym; $('tkSide').value = tr.side; $('tkEntry').value = tr.entry; $('tkStop').value = tr.stop; $('tkT1').value = tr.t1 || ''; $('tkT2').value = tr.t2 || ''; $('tkLots').value = tr.lots; $('take').classList.add('show');
    st.keepTrade = { sigKey: tr.sigKey, sigFailed: tr.sigFailed, fired: tr.fired, notes: tr.notes, t: tr.t, id: tr.id, peakR: tr.peakR, worstR: tr.worstR, signal: tr.signal, kind: tr.kind, holdH: tr.holdH, origStop: tr.origStop, stop: tr.stop }; });
  $('tkX').addEventListener('click', () => { st.keepTrade = null; });
  $('tbClose').addEventListener('click', () => { const tr = st.myTrade; if (!tr) return; tbAlarmStop(); const cp = curPrice(tr.sym); $('tcExit').value = cp && isNum(cp.price) ? cp.price.toFixed(dpOf(tr.sym)) : ''; $('tcPnl').value = ''; $('tclose').classList.add('show'); });
  $('tcX').addEventListener('click', () => $('tclose').classList.remove('show'));
  $('tcSave').addEventListener('click', () => {
    const tr = st.myTrade; if (!tr) return; const ex = +$('tcExit').value, dir = tr.side === 'BUY' ? 1 : -1, risk = Math.abs(tr.entry - (tr.origStop || tr.stop));
    tr.closed = Date.now(); tr.exit = ex > 0 ? ex : null; tr.resultR = ex > 0 ? (ex - tr.entry) * dir / risk : null; tr.pnl = $('tcPnl').value === '' ? null : +$('tcPnl').value;
    const hist = LS.get('mytrades', []); hist.push(tr); LS.set('mytrades', hist.slice(-300));
    if (ex > 0) { const j = jGet(); j.push({ symbol: tr.sym === 'XAU' ? 'GO1OZ' : 'SILVER', side: tr.side, setup: tr.kind === 'zone' ? '⚡ Zone scalp (monitored)' : tr.kind === 'quality' ? '★ Quality signal (monitored)' : tr.kind === 'scalp' ? 'Scalp (monitored)' : 'Own trade (monitored)', entry: tr.entry, exit: ex, pnl: tr.pnl, notes: `SL ${tr.stop}${tr.t1 ? ' · TP1 ' + tr.t1 : ''}${tr.t2 ? ' · TP2 ' + tr.t2 : ''} · result ${tr.resultR >= 0 ? '+' : ''}${fx(tr.resultR, 2)}R · ${Math.round((tr.closed - tr.t) / 60e3)} min`, date: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }), engine: tr.signal ? { state: 'signal ' + tr.signal.side, comp: 0, agree: true } : null }); localStorage.setItem('mg5_journal', JSON.stringify(j.slice(-1000))); renderJournal(); }
    dayEvent('CLOSED', tr.sym, tr.side, `Closed ${tr.side} ${nmOf(tr.sym)}${isNum(tr.resultR) ? ` at ${tr.resultR >= 0 ? '+' : ''}${fx(tr.resultR, 2)}R` : ''}`);
    if (tr && tr.id) LS.set('closedTr', [...LS.get('closedTr', []).filter(x => x !== tr.id), tr.id].slice(-60)); // V34: tombstone → every device drops this trade
    st.myTrade = null; LS.set('mytrade', null); st.tbWhy = null; $('tclose').classList.remove('show'); renderTradeBar(); renderPlan();
    const ds = dayStats(); toast(`Trade closed. Today: ${ds.trades} trades, ${ds.losses} losses. Monitoring OFF — signals continue.`);
  });
  $('oppTake').addEventListener('click', () => { alarmStop(); $('opp').classList.remove('show'); openTake(st.oppPlan); });
  $('planTake').addEventListener('click', () => { const an = st.an, p = an && an.plan; openTake(p && p.entry ? { sym: st.sym, kind: 'swing', side: p.side, entry: p.entry, stop: p.stop, t1: p.t1, t2: p.t2 } : { sym: st.sym, kind: 'manual' }); });
  $('scTake').addEventListener('click', () => { const sc = st.sc, p = sc && sc.plan; openTake(p && p.entry ? { sym: st.sym, kind: 'scalp', side: p.side, entry: p.entry, stop: p.stop, t1: p.t1, t2: p.t2, timeStop: p.timeStop } : { sym: st.sym, kind: 'scalp' }); });
  /* Export everything stored on this device for review (no API keys). */
  function buildExport() {
    const days = +$('expRange').value, PK = 5 * 3600e3, since = days ? Math.floor((Date.now() + PK) / 864e5) * 864e5 - PK - (days - 1) * 864e5 : 0;
    const keep = (a, f) => (a || []).filter(x => (x[f] || 0) >= since);
    const an = st.an, snap = an ? { sym: an.sym, price: an.price, composite: an.composite, confidence: an.confidence, alignment: an.alignment, regime: an.regime, plan: an.plan, per: Object.fromEntries(Object.entries(an.per || {}).map(([k, v]) => [k, +v.score.toFixed(3)])), flow: an.flow, backtest: an.backtest && { ok: an.backtest.ok, hitRate: an.backtest.hitRate, signals: an.backtest.signals } } : null;
    const out = { app: 'MetalGuardian Pro', version: '41.0', appSignals: st.sigs, history: HDB.cache, exportedAt: new Date().toISOString(), exportedPKT: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }), rangeDays: days || 'all',
      settings: { pmMode: st.pmMode, pmexCalibration: st.pmex, autoOffset: st.autoOff, oppMin: st.oppMin, popOn: st.popOn, scGap: st.scGap, scalp: st.scalp, provider: st.prov, minSev: st.minSev },
      openTrade: st.myTrade, myTrades: keep(LS.get('mytrades', []), 't'), signals: keep(LS.get('track', []), 't'), alerts: keep(st.log, 'at'), journal: jGet(),
      trackStats: { swing: T.stats(), scalp: T.stats('scalp'), zone: T.statsOf(T.list('zone')), quality: T.statsOf(T.list('quality')) }, day: dayState(), qsig: LS.get('qsig', {}), zoneSignals: st.zoneAct, market: { XAU: mkContext('XAU'), XAG: mkContext('XAG') }, aiChat: LS.get('aiHist', []).slice(-40), currentAnalysis: snap, scalpNow: st.sc && st.sc.ok ? { composite: st.sc.composite, confidence: st.sc.confidence, plan: st.sc.plan, trend15: st.sc.trend15 } : null };
    const name = `MetalGuardian_data_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }).replace(/-/g, '')}.json`;
    return { out, name, text: JSON.stringify(out, null, 1) };
  }
  const expCount = o => `${o.signals.length} signals, ${o.alerts.length} alerts, ${o.myTrades.length} monitored trades, ${o.journal.length} journal rows`;
  $('expAll').addEventListener('click', () => {
    const x = buildExport(), r = saveFile(x.name, 'application/json', x.text);
    $('expInfo').textContent = saveMsg(r, x.name) + ` (${expCount(x.out)})` + (oldApp() ? ' ⚠ Purani app: agar file na mile to nayi APK install karein.' : '');
  });
  $('expShare').addEventListener('click', () => {
    const x = buildExport(), r = shareFile(x.name, 'application/json', x.text);
    $('expInfo').textContent = r === 'NOSHARE' ? 'Share sirf Android app mein hai — "Export my data" use karein.' : r.startsWith('ERR') ? `❌ Share nahi hua (${r.slice(4)})` : `📤 Share khul gaya — Claude app ya WhatsApp chunein. (${expCount(x.out)})`;
  });

  /* ---------------- V9: STAGED QUALITY SIGNALS (pattern → confirmed / pullback), never blocked ---------------- */
  const STAGE = { PATTERN: { badge: '⏳ CONFIRMATION PENDING', short: 'not yet confirmed' }, CONFIRMED: { badge: '✅ CONFIRMED', short: 'confirmed' }, FAILED: { badge: '↩ PULLBACK ENTRY', short: 'confirmation failed → pullback entry' } };
  function runQuality(sym, sbars, priceNow) {
    let q, dp; const dxy = (M.state.series && M.state.series.dxy) || [];
    try { q = E.qualitySignals({ sym, bars1h: sbars['1h'], dxy, now: Date.now() }); dp = E.dayPlan({ sym, bars1h: sbars['1h'], now: Date.now(), price: priceNow, dxy24: q.ctx.dxy24h }); } catch (e) { console.warn(e); return; }
    st.q[sym] = { ...q, price: priceNow, at: Date.now() }; if (dp) st.dp[sym] = dp;
    const day = dayState(); if (dp) day.plan[sym] = dp; day.q[sym] = { ctx: q.ctx, at: Date.now(), atr: q.atr }; saveDay(day);
    for (const s of q.signals) checkQuality(s, sym, priceNow);
    try { T.evaluate(sym, sbars['5m'], 'quality'); } catch { }
    renderPlan(); renderQuality();
  }
  function softAlert(title, body) { inboxAdd('soft', st.sym, title, body); toast(`<b>${esc(title)}</b><br>${esc(body)}`); if (st.sound) tone(0, 2); if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body, icon: 'icon-192.png', tag: 'watch' }); } catch { } } }
  function newsBlock(at = Date.now(), win = 30) {
    const n = st.news; if (!n) return null; if (n.lock && n.lock.active) return `NEWS LOCK — ${n.lock.title}`;
    const ev = (n.calendar || N.state.calendar || []).filter(e => e.impact === 'High' && (e.country === 'US' || e.country === 'USD') && Math.abs(e.t - at) <= win * 60e3);
    return ev.length ? `${ev[0].title} at ${pkt(ev[0].t)}` : null;
  }
  const rate = s => s ? `${fx(s.win * 100, 0)}% (${s.n} tests)` : '—';
  /* V13: market picture at the moment of a signal — the Signal report uses it to find the missed angle. */
  function sigCtx(sym) {
    try {
      const mk = st.mk[sym], ms = mk && mk.ms, sc = mk && mk.sc, n = st.news, nb = newsBlock(Date.now(), 30);
      return { session: (() => { const ss = E.sessions(); return ss.list.filter(x => x.open).map(x => x.key).join('+') || 'off'; })(), regime: ms && ms.regime, trend1h: ms ? (ms.trend > 0 ? 'UP' : 'DOWN') : null, move15: ms && +(+ms.d15).toFixed(2), move60: ms && +(+ms.d60).toFixed(2), atr1h: ms && +(+ms.atr1h).toFixed(2), where: sc && sc.between || null, news30: nb, nextNews: n && n.next ? `${n.next.title} @ ${pkt(n.next.t)}` : null, pmex: !!st.pmMode };
    } catch { return null; }
  }
  function checkQuality(s, sym, priceNow) {
    const map = LS.get('qsig', {}), prev = map[s.key], nm = nmOf(sym), dp = dpOf(sym), tr = st.myTrade;
    if (prev && prev.stage === s.stage) return;
    map[s.key] = { stage: s.stage, t: Date.now(), side: s.side, sym }; const ks = Object.keys(map); if (ks.length > 200) delete map[ks[0]]; LS.set('qsig', map); setTimeout(renderQuality, 0);
    if (Date.now() > s.validUntil) return; // found too late (app was closed) — the robot covers these
    const d = s.dir, entry = priceNow, near = s.stage !== 'FAILED', sl = entry - d * 1.5 * s.atr, t1 = entry + d * (near ? 1.125 : 1.5) * s.atr, t2 = entry + d * (near ? 2.25 : 2.5) * s.atr, sg = STAGE[s.stage], stt = s.stats;
    T.add({ id: `${s.key}:${s.stage}`, kind: 'quality', setup: 'PIN-' + s.stage, sym, side: s.side, t: Date.now(), price: priceNow, entry, stop: sl, t1, t2, rr: near ? 0.75 : 1, pWin: stt.win, source: 'live', ctx: sigCtx(sym) });
    dayEvent(s.stage === 'PATTERN' ? 'SIGNAL' : 'UPDATE', sym, s.side, `${s.side} ${nm} · ${sg.short} · ${rate(stt)} · entry ${fx(entry, dp)} SL ${fx(sl, dp)} TP1 ${fx(t1, dp)}`, `Q:${s.key}:${s.stage}`);
    // the user is already in THIS signal → update the trade instead of a new popup
    if (tr && tr.sigKey === s.key) {
      if (s.stage === 'CONFIRMED') tradeAlert('good', 'Signal CONFIRMED ✓', `The next 1-hour candle confirmed your ${tr.side}. Tested success for confirmed signals: ${rate(stt)}. Keep the plan.`, []);
      if (s.stage === 'FAILED') { tr.sigFailed = true; LS.set('mytrade', tr); const fh = E.Q_STATS.PIN[sym].failedHold; tradeAlert('bad', 'Confirmation FAILED', `The next 1-hour candle went against your ${tr.side}. Trades held from the pattern entry won only ${rate(fh)}. Consider closing early or keep the ORIGINAL stop — do not add more.`, explainAgainst(tr, (curPrice(sym) || {}).an)); }
      return;
    }
    const checks = s.checks.map(c => c.req ? `${c.ok === true ? '✅' : c.pending ? '⏳' : '↩'} ${c.t}` : `${c.ok ? '➕' : '➖'} ${c.t}`);
    const nb = newsBlock(Date.now(), 30), nb60 = newsBlock(Date.now() + 30 * 60e3, 30);
    checks.splice(3, 0, nb ? `⚠️ NEWS: ${nb} — within 30 min, high risk of a spike` : nb60 ? `⚠️ News soon: ${nb60}` : '✅ No big US news within 30 min');
    const warn = [];
    if (Math.abs(priceNow - s.entry) > s.validMove) warn.push(`⚠️ Price already moved ${fx(Math.abs(priceNow - s.entry), dp)} from the candle close — entry is worse than tested`);
    if (tr) warn.push(`ℹ️ You already have a ${tr.side} ${nmOf(tr.sym)} trade open`);
    const S = E.Q_STATS.PIN[sym], ladder = `Success ladder: pattern ${rate(S.pattern)} → confirmed ${rate(S.confirmed)} · pullback after failed confirmation ${rate(S.failed)}`;
    const why = [...checks, ...warn, `💰 ${riskLine(sym, 1.5 * s.atr)}`, `📋 Plan: TP1 (~$${fx(Math.abs(t1 - entry), 0)}) → 50% band + stop entry par · baqi TP2 · ${s.holdH} ghante baad sab band.${stt.medH ? ` Test mein TP1 aam tor par ~${stt.medH} ghante mein aaya.` : ''}`, `📊 THIS STAGE: ${rate(stt)} hit TP1 before stop, avg ${stt.avgR >= 0 ? '+' : ''}${fx(stt.avgR, 2)}R (${stt.period}). ${ladder}. Not a guarantee.`];
    const verified = s.checks.filter(c => c.req && c.ok === true).length + (nb ? 0 : 1);
    const plan = { side: s.side, entry, stop: sl, t1, t2, rr: near ? 0.75 : 1, pWin: stt.win, validUntil: s.validUntil, ev: stt.avgR, holdH: s.holdH, reasons: why, sigKey: s.key, badge: `${sg.badge} · ${rate(stt)}`, good: stt.avgR > 0.1,
      trigger: s.stage === 'PATTERN' ? `Confirmation at ${pkt(s.confirmAt)} PKT — the popup updates then` : `Valid until ${pkt(s.validUntil)} PKT`, title: `★ ${s.side === 'BUY' ? '▲ BUY' : '▼ SELL'} ${nm} — ${s.name}`, sub: `Verified ${verified}/4 · enter within ±${fx(s.validMove, dp)} of ${fx(s.entry, dp)} · hold max ${s.holdH} h` };
    const okQ = sigAdd({ key: 'Q:' + s.key, sigKey: s.key, sym, kind: 'quality', kindTxt: `⭐ LONG · ${sg.short}`, side: s.side, entry, stop: sl, t1, t2, validUntil: s.validUntil, validMove: s.validMove || 0.5 * s.atr, holdH: s.holdH, pWin: stt.win, plan: { ...plan } });
    if (!okQ || !st.qOn || sigOff('Q:' + s.key)) return;
    // V42 ONE MOVE = ONE ALERT: a later stage of the same pin bar, or another ⭐ the same way within 90 min, only updates the list
    const qp = LS.get('qpop', {}), lp = popRecent(s.side, 90);
    if (qp[s.key] || lp) { const why = qp[s.key] ? `pehle wale ${s.side} signal ka agla stage` : `${s.side} ka alert ${Math.round((Date.now() - lp.t) / 60e3)} min pehle aa chuka (${lp.what})`;
      inboxAdd('soft', sym, `⭐ Update: ${s.side} ${nm} — ${sg.short}`, `Naya popup nahi (${why}). Entry ${fx(entry, dp)} · SL ${fx(sl, dp)} · TP1 ${fx(t1, dp)} · ${rate(stt)}`); qp[s.key] = Date.now(); LS.set('qpop', qp); return; }
    qp[s.key] = Date.now(); const qk = Object.keys(qp); if (qk.length > 60) delete qp[qk[0]]; LS.set('qpop', qp); popMark(s.side, '⭐ LONG');
    showOpp({ dp, price: priceNow, plan, composite: null, confidence: null }, sym, false, 'quality');
  }
  /* V42: shared memory of the last loud alert per side — any engine checks it before ringing again */
  function popRecent(side, mins) { const m = LS.get('lastPop', {}), x = m[side]; return x && Date.now() - x.t < mins * 60e3 ? x : null; }
  function popMark(side, what) { const m = LS.get('lastPop', {}); m[side] = { t: Date.now(), what }; LS.set('lastPop', m); }
  function renderQuality() {
    const el = $('qOld'); if (!el) return; const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`; let h = '';
    const map = LS.get('qsig', {}), s0 = dayStartT(), today = Object.entries(map).filter(([k, v]) => v.t >= s0).sort((a, b) => b[1].t - a[1].t);
    for (const sym of ['XAU']) {
      const q = st.q[sym], nm = nmOf(sym), S = E.Q_STATS.PIN[sym]; let status = 'Waiting for data…';
      if (q && q.ok) { const w = q.watch; status = w ? `<span class="warn">${w.side}: ${esc(w.name)} — ⏳ confirmation at ${pkt(w.confirmAt)} · ${rate(S.pattern)}</span>` : esc(q.ctx.pinCheck || 'Scanning'); }
      h += row(`${nm} · now`, status);
      h += row(`${nm} · tested`, `pattern ${rate(S.pattern)} · confirmed ${rate(S.confirmed)} · pullback ${rate(S.failed)}`);
    }
    h += row("Today's signals", today.length ? today.slice(0, 5).map(([k, v]) => `<span class="${v.side === 'BUY' ? 'good' : 'bad'}">${pkt(v.t)} ${v.side} ${nmOf(v.sym)} — ${STAGE[v.stage].short}</span>`).join('<br>') : 'None yet — checked at every 1-hour candle close');
    const live = T.statsOf(T.list('quality')); h += row('Live record (this phone)', live.done ? `${live.wins}/${live.done} won · ${live.netR >= 0 ? '+' : ''}${fx(live.netR, 1)}R` : `${live.open ? live.open + ' open · ' : ''}no closed signals yet`);
    h += row('Next check', `${pkt(Math.ceil(Date.now() / 3600e3) * 3600e3)} PKT`);
    el.innerHTML = h; $('qPill').textContent = st.qOn ? 'LIVE' : 'POPUPS OFF'; $('qPill').className = 'pill ' + (st.qOn ? 'g' : 'a');
  }
  function todayEvents() { const s0 = dayStartT(), e0 = s0 + 864e5; return ((st.news && st.news.calendar) || N.state.calendar || []).filter(e => e.t >= s0 && e.t < e0 && e.impact === 'High' && (e.country === 'US' || e.country === 'USD')).sort((a, b) => a.t - b.t); }
  function renderPlan() {
    const el = $('dayBox'); if (!el) return; const sym = st.sym, nm = nmOf(sym), dp = dpOf(sym), day = dayState(), P = st.dp[sym] || day.plan[sym], ds = dayStats();
    const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`; let h = '';
    h += row('Today', `trades ${ds.trades} · losses ${ds.losses}${ds.closed ? ` · result ${ds.R >= 0 ? '+' : ''}${fx(ds.R, 2)}R` : ''}`);
    if (P) {
      const bt = P.bias > 0 ? '<span class="good">UP — prefer BUY signals</span>' : P.bias < 0 ? '<span class="bad">DOWN — prefer SELL signals</span>' : '<span class="warn">MIXED — take only ★ signals, either side</span>';
      h += row(`${nm} big picture`, `${bt}<br><small>${P.biasWhy.map(esc).join(' · ')}</small>`);
      const lv = [['Yesterday high', P.yHigh], ['Yesterday low', P.yLow], ['24h high', P.h24], ['24h low', P.l24], ['Today high', P.tHigh], ['Today low', P.tLow]].filter(x => isNum(x[1]));
      h += row('Key levels', lv.map(x => `${x[0]} <b>${fx(x[1], dp)}</b>`).join(' · ') + `<br><small>Round numbers: ${P.rounds.map(x => fx(x, sym === 'XAU' ? 0 : 1)).join(' · ')} · price now ${fx(P.price, dp)} · 1h ATR ${fx(P.atr1h, dp)}</small>`);
      if (isNum(P.overnight)) h += row('Since Asia open', `${P.overnight >= 0 ? '+' : ''}${fx(P.overnight, dp)} ${Math.abs(P.overnight) > 2 * P.atr1h ? '<span class="warn">— big move already, don\'t chase it</span>' : ''}`);
    } else h += row(`${nm} big picture`, 'Loading 1-hour candles…');
    const ev = todayEvents(); h += row('No-trade windows (US news)', ev.length ? ev.map(e => `<span class="${Math.abs(e.t - Date.now()) <= 30 * 60e3 ? 'bad' : ''}">${pkt(e.t - 30 * 60e3)}–${pkt(e.t + 30 * 60e3)} ${esc(e.title)}</span>`).join('<br>') : 'No high-impact US news today');
    const ss = E.sessions(); h += row('Best windows', `London 13:00–18:00 · New York 19:30–22:30 PKT · now: ${esc(ss.activity)}`);
    const evs = day.events.slice(-8).reverse(); h += row("Today's log", evs.length ? evs.map(e => `<small>${pkt(e.t)} · ${e.type === 'SIGNAL' ? '★' : e.type === 'WATCH' ? '👀' : e.type === 'TRADE' ? '✅' : e.type === 'CLOSED' ? '🏁' : '·'} ${esc(e.text)}</small>`).join('<br>') : '<small>Nothing yet today</small>');
    el.innerHTML = h; $('dayPill').textContent = `${ds.trades} trades today`; $('dayPill').className = 'pill g';
  }
  { const cp = document.querySelector('.chart-panel'), redraw = () => setTimeout(() => { try { renderChart(); } catch { } }, 60);
    $('chMax').addEventListener('click', () => { const on = !cp.classList.contains('max'); cp.classList.toggle('max', on); cp.classList.remove('min'); document.body.classList.toggle('chartmax', on); $('chMax').textContent = on ? '✕' : '⤢'; redraw(); });
    $('chMin').addEventListener('click', () => { const on = !cp.classList.contains('min'); cp.classList.toggle('min', on); cp.classList.remove('max'); document.body.classList.remove('chartmax'); $('chMax').textContent = '⤢'; $('chMin').textContent = on ? '+' : '–'; redraw(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && cp.classList.contains('max')) $('chMax').click(); });
    window.addEventListener('resize', redraw); }
  /* ---------------- AI ANALYST (Gemini or Claude, key stored only on this device) ---------------- */
  const AI_SYS = `You are a senior GOLD trading analyst (this app is gold-only; silver was removed) helping ONE retail trader in Pakistan who trades PMEX contracts (GO1OZ gold = 1 oz) on MT5.
Reply in simple Roman Urdu (English trading terms are fine).
HOW TO ANSWER (most important):
A. First understand WHAT the user asked and answer THAT question only. Market question → talk about the market (do NOT start with his trade). Trade question → his trade. Signal question → that signal. If the user says you misunderstood, re-read his last message and answer it directly.
B. Line 1 = the direct answer in 1–2 lines. Then short bullets with real numbers from LIVE DATA. Normal length ~120–200 words; long detail ONLY when he writes "detail" / "tafseel".
C. For "kahan tak ja sakti hai" give levels up and down with your probability judgment (meri raye) using expectedRange, levels and ifThenScenarios.
D. Mention his open trade in a market answer only as ONE last line, and only if something urgent (SL hit / near SL).
RULES (strict):
1. Use ONLY the numbers in the LIVE DATA block for prices, levels, signals, success rates and the trade. Never invent prices, news or statistics. If something is missing, say "ye data app mein nahi hai".
2. Separate facts (from data) from your judgment ("meri raye"). Never promise profit or certainty; markets are uncertain. Quote the tested success rate of the relevant signal stage when you talk about a signal.
3. Tested facts of this app: the 1-hour pin bar at the 24h level (★ signals) failed a 10-month 1-minute re-test (51%, −0.14R); the BIG MOVE pullback trade looked strong on 5-min bars but a 1-minute re-test (79 days) showed it is break-even (55%, +0.02R) — treat it as information, not an edge. The zone scalp at volume levels FAILED on real volume (32%). On 11 Dec ~25 classic intraday methods were tested on 61+76 days (VWAP, RSI2, MACD, Supertrend, EMA pullback, Donchian, Bollinger, squeeze, FVG, previous-day and Asian-range sweeps, round numbers, engulfing, NY/London opening-range breakout, order flow delta/CVD/absorption, move continuation): none beat the spread reliably. Do not recommend them as trade signals. The only tested edge is the purple 15-min scalp (EMA pullback with the 1h trend, only when ADX(15m) > 25 in NY / > 30 otherwise; SL $10, TP $15, optional runner TP $30): ~50% TP first, +0.17R over 10 months — small edge, small size. Use them as evidence, not as limits on your analysis.
4. Risk rules you must defend: max ~1% of account per trade, never move a stop further away, never average down a losing trade, book 50% at TP1 and move stop to entry, avoid entries ±30 min around big US news.
5. For an open trade give ONE clear action now (HOLD / MOVE STOP / BOOK PARTIAL / CLOSE) with the price level, and when to re-check.
6. If the user wants to break the risk rules, explain the risk plainly but respect that the decision is theirs.
7. If an image (e.g. MT5 screenshot) is attached, read the visible numbers carefully and say if anything is unclear.
8. EARLIER MESSAGES ARE OLD. Prices, trades and sessions in earlier answers may be hours old and WRONG now. The user's open trade is ONLY LIVE DATA.openTrade (if it is missing, there is no open trade). Session = LIVE DATA.session exactly. Profit/loss = LIVE DATA.openTrade.status — never say "profit" when it says LOSS.
9. Never repeat the same advice in every answer; if he already knows (e.g. his SL was hit), say it once in one line.`;
  function aiContext() {
    const sym = st.sym, ctx = { timePKT: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' }), session: E.sessions().activity, viewing: sym, priceMode: st.offNow ? 'PMEX (MT5 SELL price, estimated from Binance + offset)' : 'Binance perpetual' };
    for (const s of ['XAU']) {
      const cp = curPrice(s), P = st.dp[s], q = st.q[s];
      ctx[s] = { price: cp && cp.price, plan: P && { bias: P.bias > 0 ? 'UP' : P.bias < 0 ? 'DOWN' : 'MIXED', why: P.biasWhy, yesterdayHigh: P.yHigh, yesterdayLow: P.yLow, high24h: P.h24, low24h: P.l24, todayHigh: P.tHigh, todayLow: P.tLow, roundNumbers: P.rounds, atr1h: P.atr1h, sinceAsiaOpen: P.overnight },
        signalNow: q && (q.watch ? { stage: 'PATTERN (confirmation pending)', side: q.watch.side, name: q.watch.name, confirmAtPKT: pkt(q.watch.confirmAt), checks: q.watch.checks.map(c => c.t) } : q.ctx && q.ctx.pinCheck), dollar: q && q.ctx && { dxy4hPct: q.ctx.dxy4h, dxy24hPct: q.ctx.dxy24h, dxy4hVsNormal: q.ctx.dxyZ },
        testedStats: E.Q_STATS.PIN[s], marketNow: mkContext(s) };
    }
    const an = st.an; if (an) ctx.indicatorEngine = { note: 'descriptive only — no proven edge', composite: +an.composite.toFixed(2), confidence: +an.confidence.toFixed(2), regime: an.regime, perTF: Object.fromEntries(Object.entries(an.per || {}).map(([k, v]) => [k, +v.score.toFixed(2)])), buyPct2h: an.flow && an.flow.buyPct, recentEvents: (an.events || []).slice(-5).map(e => `${pkt(e.t)} ${e.text}`) };
    const n = st.news; if (n) ctx.news = { lock: n.lock && n.lock.active ? n.lock.title : null, next: n.next && { title: n.next.title, timePKT: pkt(n.next.t), inMin: Math.round((n.next.t - Date.now()) / 60e3) }, todayHighImpactUS: todayEvents().map(e => `${pkt(e.t)} ${e.title}`), headlines: (N.state.headlines || []).slice(0, 8).map(x => `${pkt(x.t)} ${x.title}`) };
    const tr = st.myTrade; if (tr) { const cpx = (curPrice(tr.sym) || {}).price, ex = exitPx(tr, cpx), u = isNum(ex) ? (ex - tr.entry) * (tr.side === 'BUY' ? 1 : -1) : null; ctx.openTrade = { status: isNum(u) ? `${u >= 0 ? 'PROFIT' : 'LOSS'} of $${Math.abs(u).toFixed(2)} per oz ≈ PKR ${Math.round(Math.abs(u) * ozOf(tr) * (tr.lots || 1) * acct().fx)} (${u >= 0 ? 'in profit' : 'in LOSS'})` : 'price unknown', closePriceNow: ex, side: tr.side, metal: tr.sym, entry: tr.entry, stop: tr.effStop ?? tr.stop, originalStop: tr.origStop, tp1: tr.t1, tp2: tr.t2, lots: tr.lots, openedPKT: pkt(tr.t), minutesOpen: Math.round((Date.now() - tr.t) / 60e3), nowR: tr.lastR, bestR: tr.peakR, worstR: tr.worstR, tp1Hit: !!tr.fired.t1, confirmationFailed: !!tr.sigFailed, appAdvice: tr.advice && tr.advice.t, lastAlerts: tr.notes.slice(-5).map(x => `${pkt(x.t)} ${x.text}`) }; } else ctx.openTrade = null;
    const ds = dayStats(); ctx.today = { trades: ds.trades, losses: ds.losses, resultR: ds.R, log: dayState().events.slice(-10).map(e => `${pkt(e.t)} ${e.text}`) };
    ctx.account = { sizePKR: ds.a.pkr || 'not set', riskPct: ds.a.risk, usdPkr: ds.a.fx };
    ctx.recentClosedTrades_NOT_OPEN = LS.get('mytrades', []).slice(-5).map(t => ({ side: t.side, metal: t.sym, entry: t.entry, exit: t.exit, R: t.resultR, date: new Date(t.t + PKO).toISOString().slice(0, 16) }));
    return JSON.stringify(ctx, (k, v) => typeof v === 'number' ? +v.toFixed(4) : v);
  }
  const ai = { hist: LS.get('aiHist', []), busy: false, img: null };
  function aiProvider(key) { key = (key || '').trim(); return /^sk-ant-/.test(key) ? 'claude' : key.length >= 20 ? 'gemini' : null; } // Google keys: AIza… or the newer AQ.… format
  async function aiCall(msgs) {
    const key = (LS.get('aiKey', '') || '').trim(), prov = aiProvider(key); if (!prov) throw new Error('AI key missing or not recognised — add a Gemini (AIza…) or Claude (sk-ant-…) key on this page.');
    const sys = AI_SYS + '\n\nLIVE DATA (JSON, from the app right now):\n' + aiContext();
    let model = (LS.get('aiModel', '') || '').trim();
    if (prov === 'claude') {
      model = model || 'claude-sonnet-5-5';
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model, max_tokens: 4000, system: sys, messages: msgs.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.img ? [{ type: 'image', source: { type: 'base64', media_type: m.img.type, data: m.img.data } }, { type: 'text', text: m.text || 'Is screenshot ko dekh kar batayein.' }] : m.text })) }) });
      const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Claude error ' + r.status);
      return { text: j.content.map(c => c.text || '').join(''), model };
    }
    const tryModel = async mdl => {
      const body = JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, generationConfig: { temperature: 0.3, maxOutputTokens: 4000 }, contents: msgs.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [...(m.img ? [{ inline_data: { mime_type: m.img.type, data: m.img.data } }] : []), { text: m.text || 'Is screenshot ko dekh kar batayein.' }] })) });
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent`;
      let r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body }).catch(() => null);
      if (!r || r.status === 401 || r.status === 403) r = await fetch(url + '?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body }); // older key style
      const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j };
    };
    const pool = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
    let cands = [...new Set([model, LS.get('aiAuto', ''), ...pool].filter(Boolean))], last, used = null;
    const busy = x => [429, 500, 502, 503, 504].includes(x.status) || /high demand|overloaded|unavailable|try again/i.test((x.j.error && x.j.error.message) || '');
    for (let round = 0; round < 2 && !used; round++) { // busy model → try the next one, then one more round after a pause
      for (const m of cands) { last = await tryModel(m); if (last.ok) { used = m; break; } if (last.status === 401 || last.status === 403) break; if (!busy(last) && last.status !== 404 && last.status !== 400) break; }
      if (!used && busy(last)) await new Promise(r => setTimeout(r, 2500)); else break;
    }
    if (used) { if (!LS.get('aiModel', '')) LS.set('aiAuto', used); model = used; }
    if (!last.ok && last.status === 404) { // discover a working flash model
      const lr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': key } }); const lj = await lr.json();
      const m = ((lj.models || []).map(x => x.name.replace('models/', '')).filter(n => /flash/.test(n) && !/tts|image|live|lite|audio/.test(n)).sort().reverse())[0];
      if (m) { last = await tryModel(m); if (last.ok) { LS.set('aiAuto', m); model = m; } }
    }
    if (!last.ok) throw new Error(busy(last) ? 'Google ke saare free models is waqt busy hain (high demand). 1–2 minute baad dobara try karein.' : (last.j.error && last.j.error.message) || 'Gemini error ' + last.status);
    const c = last.j.candidates && last.j.candidates[0]; return { text: c && c.content ? c.content.parts.map(p => p.text || '').join('') : '(no answer — try again)', model };
  }
  /* simple formatting for analyst replies: headings, bold, bullets */
  function aiFmt(t) {
    return esc(t).split('\n').map(l => { let x = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      if (/^\s*#{1,4}\s+/.test(x)) return `<h4>${x.replace(/^\s*#{1,4}\s+/, '')}</h4>`;
      if (/^\s*\d\)\s|^\s*\d\.\s+[A-Z]/.test(l) && l.length < 70) return `<h4>${x}</h4>`;
      if (/^\s*[-•*]\s+/.test(x)) return `<div class="bul">• ${x.replace(/^\s*[-•*]\s+/, '')}</div>`;
      return x ? `<div>${x}</div>` : '<div class="sp"></div>'; }).join('');
  }
  function aiRender() {
    const el = $('aiMsgs'); if (!el) return;
    const row = (who, cls, inner, t) => `<div class="airow ${who}"><div class="av">${who === 'u' ? '👤' : '🤖'}</div><div class="aib"><small class="aiwho">${who === 'u' ? 'Aap' : 'AI Analyst'}${t ? ' · ' + pkt(t) : ''}</small><div class="aim ${cls}">${inner}</div></div></div>`;
    el.innerHTML = ai.hist.length ? ai.hist.map(m => row(m.role === 'user' ? 'u' : 'a', m.role === 'user' ? 'u' : m.err ? 'e' : 'a', (m.role === 'user' ? esc(m.text || '') : aiFmt(m.text || '')) + (m.img ? `<img src="data:${m.img.type};base64,${m.img.data}" alt="">` : '') + (m.model ? `<small class="muted aimodel">${esc(m.model)}</small>` : ''), m.t)).join('') + (ai.busy ? row('a', 'a typing', '<span class="dots"><i></i><i></i><i></i></span> Analyst live data dekh kar likh raha hai…') : '')
      : row('a', 'a', 'Assalam o alaikum! Main aap ka analyst hoon. Mujhe app ka live data (prices, plan, levels, signals, aap ki trade, news, dollar) har sawal ke saath milta hai. Neeche koi sawal chunein ya likhein. Pehle dayein taraf AI key lagayein.');
    el.scrollTop = el.scrollHeight; { const last = el.lastElementChild; if (last && st.view === 'ai') setTimeout(() => last.scrollIntoView({ block: ai.busy ? 'end' : 'start', behavior: 'smooth' }), 30); }
    const key = LS.get('aiKey', ''), prov = aiProvider(key || ''); $('aiStatus').textContent = prov ? `Connected key: ${prov === 'gemini' ? 'Google Gemini' : 'Claude'}${LS.get('aiAuto', '') && prov === 'gemini' ? ' · model ' + LS.get('aiAuto', '') : ''}` : 'Not connected — add a key above.';
  }
  /* V15: when the AI is busy/unreachable, answer at once from the app's own live data */
  function localAnswer() {
    const sym = 'XAU', cp = curPrice(sym), px = cp && cp.price, mk = st.mk[sym], tr = st.myTrade, L = [];
    L.push(`**AI abhi busy hai — app ka apna foran jawab (${pkt(Date.now())} PKT):**`);
    if (isNum(px)) L.push(`- Gold abhi **${fx(px, 2)}** · ${E.sessions().activity}`);
    if (mk && mk.ms) L.push(`- Market: ${mk.ms.txt} · agla 1 ghanta ${fx(mk.ms.exp1h.lo, 2)}–${fx(mk.ms.exp1h.hi, 2)}`);
    if (tr) { const ex = exitPx(tr, px), u = isNum(ex) ? (ex - tr.entry) * (tr.side === 'BUY' ? 1 : -1) : null;
      L.push(`- Aap ki **${tr.side}** @ ${fx(tr.entry, 2)}: ${isNum(u) ? `${u >= 0 ? '**PROFIT**' : '**LOSS**'} $${fx(Math.abs(u), 2)} ≈ Rs ${Math.round(Math.abs(u) * ozOf(tr) * (tr.lots || 1) * acct().fx).toLocaleString()}` : ''} · SL ${fx(tr.effStop ?? tr.stop, 2)} · TP1 ${fx(tr.t1, 2)}`);
      if (tr.advice) L.push(`- 👉 App ki salah: ${tr.advice.t}`); }
    else L.push('- Koi khuli trade nahi.');
    const act = st.sigs.filter(x => sigStatus(x)[1] === 'act').slice(0, 2); act.forEach(x => L.push(`- Active signal: ${x.kindTxt} ${x.side} entry ${fx(x.entry, 2)} SL ${fx(x.stop, 2)} TP1 ${fx(x.t1, 2)}`));
    return L.join('\n');
  }
  async function aiSend(text) {
    text = (text || '').trim(); if ((!text && !ai.img) || ai.busy) return;
    ai.hist.push({ role: 'user', text, img: ai.img, t: Date.now() }); ai.img = null; $('aiImgInfo').textContent = ''; $('aiText').value = ''; ai.busy = true; aiRender();
    try { const msgs = ai.hist.filter(m => !m.err).slice(-5).map((m, i, a) => ({ role: m.role, text: i === a.length - 1 ? `${m.text || ''}\n\n[App note: abhi ${pkt(Date.now())} PKT hai. Sirf LIVE DATA ke numbers lein — purane jawab purane hain.]` : m.text, img: i === a.length - 1 ? m.img : null })); const r = await aiCall(msgs); ai.hist.push({ role: 'assistant', text: r.text.trim(), model: r.model, t: Date.now() }); }
    catch (e) { ai.hist.push({ role: 'assistant', err: true, text: 'Error: ' + e.message, t: Date.now() }); try { ai.hist.push({ role: 'assistant', text: localAnswer(), model: 'app (offline jawab)', t: Date.now() }); } catch { } }
    ai.busy = false; LS.set('aiHist', ai.hist.slice(-30).map(m => ({ ...m, img: null }))); aiRender();
  }
  $('aiSend').addEventListener('click', () => aiSend($('aiText').value));
  /* 🎤 voice question → text → sent to the analyst at once */
  window.__mgVoiceResult = t => { $('aiMic').classList.remove('rec'); t = String(t || '').trim(); if (!t) return toast('Awaaz samajh nahi aayi — dobara 🎤 dabayein'); $('aiText').value = t; aiSend(t); };
  window.__mgVoiceErr = m => { $('aiMic').classList.remove('rec'); toast('🎤 ' + esc(m || 'Voice band ho gayi')); };
  $('aiMic').addEventListener('click', () => {
    if (window.MGAndroid && window.MGAndroid.voice) { $('aiMic').classList.add('rec'); try { window.MGAndroid.voice(); } catch { $('aiMic').classList.remove('rec'); } return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Is browser mein voice nahi chalti — Android app ya Chrome istemal karein');
    const r = new SR(); r.lang = 'ur-PK'; r.interimResults = true; r.maxAlternatives = 1; let fin = '';
    r.onresult = e => { let t = ''; for (const x of e.results) { t += x[0].transcript; if (x.isFinal) fin = t; } $('aiText').value = t; };
    r.onerror = e => window.__mgVoiceErr(e.error === 'not-allowed' ? 'Mic ki ijazat dein' : 'Awaaz nahi suni'); r.onend = () => { $('aiMic').classList.remove('rec'); if (fin || $('aiText').value.trim()) window.__mgVoiceResult(fin || $('aiText').value); };
    $('aiMic').classList.add('rec'); toast('🎤 Bolein… (khamosh hote hi sawal chala jayega)'); try { r.start(); } catch { $('aiMic').classList.remove('rec'); }
  });
  $('aiText').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); aiSend($('aiText').value); } });
  document.querySelectorAll('#aiChips button').forEach(b => b.addEventListener('click', () => aiSend(b.textContent)));
  $('aiFile').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const s = String(rd.result); ai.img = { type: f.type || 'image/png', data: s.slice(s.indexOf(',') + 1) }; $('aiImgInfo').textContent = `📎 ${f.name} attached — it will be sent with your next message.`; }; rd.readAsDataURL(f); e.target.value = ''; });
  $('aiKey').value = LS.get('aiKey', ''); $('aiKey').addEventListener('change', e => { LS.set('aiKey', e.target.value.trim()); LS.set('aiAuto', ''); aiRender(); });
  $('aiModel').value = LS.get('aiModel', ''); $('aiModel').addEventListener('change', e => { LS.set('aiModel', e.target.value.trim()); aiRender(); });
  $('aiNew').addEventListener('click', () => { ai.hist = []; LS.set('aiHist', []); aiRender(); });
  $('aiTest').addEventListener('click', async () => { $('aiStatus').textContent = 'Testing…'; try { const r = await aiCall([{ role: 'user', text: 'Sirf "OK" likhein.' }]); $('aiStatus').textContent = `✅ Working (${r.model}).`; } catch (e) { $('aiStatus').textContent = '❌ ' + e.message; } });
  $('aiFab').addEventListener('click', () => nav('ai'));
  /* V17 AI = chat room only. ⚙ shows the key box. 📊 Analysis = instant live overview from all angles (no AI wait), refreshed every 2 s */
  function overviewHTML() {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), cp = curPrice(sym), px = cp && cp.price, ns = N.summarize(), m = st.macro, A = st.analysts, L = [];
    L.push(`<div class="ov-h"><b>${fx(px, dp)}</b><span>${pkt(Date.now())} PKT · ${esc(E.sessions().activity)}</span></div>`);
    if (mk) { const ms = mk.ms; L.push(`<p>📡 <b>${esc(REG[ms.regime][0])}</b> — ${esc(REG[ms.regime][2])}. 15 min ${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, 1)} · 1 ghanta ${ms.d60 >= 0 ? '+' : ''}${fx(ms.d60, 1)} · bara rujhaan ${ms.trend > 0 ? '<b class="good">UPAR</b>' : '<b class="bad">NEECHE</b>'}</p>`);
      L.push(`<p>🔮 Agla 1 ghanta <b>${fx(ms.exp1h.lo, dp)}–${fx(ms.exp1h.hi, dp)}</b> · 4 ghante ${ms.exp4h ? `${fx(ms.exp4h.lo, dp)}–${fx(ms.exp4h.hi, dp)}` : '—'}</p>`);
      const lv = mk.map ? mk.map.levels : [], ups = lv.filter(l => l.p > px + 1).sort((a, b) => a.p - b.p).slice(0, 2), dns = lv.filter(l => l.p < px - 1).sort((a, b) => b.p - a.p).slice(0, 2);
      L.push(`<p>🧱 Upar: ${ups.map(l => `<b class="bad">${fx(l.p, dp)}</b> ${esc(l.n)}`).join(' · ') || '—'}<br>🧱 Neeche: ${dns.map(l => `<b class="good">${fx(l.p, dp)}</b> ${esc(l.n)}`).join(' · ') || '—'}</p>`);
      const pl = planLines(sym, mk.sc, mk.ms).slice(0, 2); if (pl.length) L.push(`<p>🎯 ${pl.map(esc).join('<br>🎯 ')}</p>`); }
    const nx = st.news && st.news.next; L.push(`<p>📰 ${nx ? `Agli bari news <b>${pkt(nx.t)} ${esc(nx.title)}</b> (${pktIn(nx.t)}) — ${esc(usdGuide(nx.title))}` : 'Aaj koi bari US news baqi nahi'}</p>`);
    L.push(`<p>💵 ${m && m.verified ? esc(m.read) : 'Dollar data aa raha hai'} · 🗞️ Headlines: ${ns && ns.confidence > 0.15 ? (ns.bias > 0.1 ? '<b class="good">gold ke haq mein</b>' : ns.bias < -0.1 ? '<b class="bad">gold ke khilaf</b>' : 'mila-jula') : 'kam data'}${A && A.items ? ` · 🗣️ Analysts ${A.bull}🟢/${A.bear}🔴` : ''}</p>`);
    const live = st.sigs.filter(x => Date.now() - x.t < 18 * 3600e3 && sigStatus(x)[1] === 'act'); L.push(`<p>⚡ ${live.length ? live.map(x => `<b>${esc(x.kindTxt)} ${x.side}</b> entry ${fx(x.entry, dp)} · SL ${fx(x.stop, dp)} · TP1 ${fx(x.t1, dp)} (${fx(x.pWin * 100, 0)}%)`).join('<br>') : 'Koi VALID quality signal nahi — intezar.'}</p>`);
    const tr = st.myTrade; if (tr && isNum(px)) { const u = (exitPx(tr, px) - tr.entry) * (tr.side === 'BUY' ? 1 : -1); L.push(`<p>📌 Meri ${tr.side} @ ${fx(tr.entry, dp)}: <b class="${u >= 0 ? 'good' : 'bad'}">${u >= 0 ? 'PROFIT' : 'LOSS'} $${fx(Math.abs(u), 2)}</b>${tr.advice ? ' — ' + esc(tr.advice.t) : ''}</p>`); }
    return L.join('');
  }
  let ovTimer = null;
  $('aiAnal').addEventListener('click', () => { const o = $('aiOv'); if (!o.hidden) { o.hidden = true; clearInterval(ovTimer); return; } o.hidden = false; o.innerHTML = overviewHTML(); clearInterval(ovTimer); ovTimer = setInterval(() => { if (st.view !== 'ai' || o.hidden) { clearInterval(ovTimer); return; } o.innerHTML = overviewHTML(); }, 2000); });
  $('aiSetT').addEventListener('click', () => document.querySelector('#v-ai .aiset').classList.toggle('show'));
  $('aiClose').addEventListener('click', () => nav('overview'));
  aiRender();
  window.__mgTest = { zoneSignal, st, mkTradeCheck, offerExtend, newsWatch, checkSessions,  checkQuality: (s, sym, p) => checkQuality(s, sym, p), dayEvent };
  $('qOn').checked = st.qOn; $('qOn').addEventListener('change', e => { st.qOn = e.target.checked; LS.set('qOn', st.qOn); renderQuality(); });
  for (const [id, key, def] of [['accPkr', 'accPkr', 0], ['riskPct', 'riskPct', 1], ['usdPkr', 'usdPkr', 280], ['maxTrades', 'maxTrades', 2], ['maxLoss', 'maxLoss', 2]]) { const el = $(id); if (!el) continue; el.value = LS.get(key, def) || ''; el.addEventListener('change', () => { LS.set(key, +el.value || def); renderPlan(); }); }
  $('advOn').checked = st.adv; $('advOn').addEventListener('change', e => { st.adv = e.target.checked; LS.set('adv', st.adv); document.body.classList.toggle('simple', !st.adv); });
  document.body.classList.toggle('simple', !st.adv);
  { const day = dayState(); Object.assign(st.dp, day.plan); } // restore today's plan instantly after a reload

  /* ===================== V12: clear dashboard, signals column, live trade card, reader, back button, screenshot ===================== */
  const MN = s => s === 'XAU' ? 'GOLD' : 'SILVER';
  /* text size (whole app) */
  document.body.style.setProperty('--fz', 1); LS.set('fz', 1); // whole-app zoom removed: tap any box to read it big instead
  $('hdSum').addEventListener('click', () => $('sumBtn').click()); { const ab = $('anBtn'); if (ab) ab.addEventListener('click', () => openAnalyse()); } $('hdAi').addEventListener('click', () => nav('ai'));
  $('inboxBtn').addEventListener('click', () => nav('inbox'));
  /* ---- contract size (oz per lot) ---- */
  const ozDef = sym => sym === 'XAU' ? 1 : (+LS.get('oz_' + sym, 10) || 10); // V15: GO1OZ = 1 oz per lot, always
  const ozOf = tr => tr.sym === 'XAU' ? 1 : (tr.oz || ozDef(tr.sym));
  /* V15: MT5 closes a BUY at the SELL (bid) price and a SELL at the BUY (ask) price. App price in PMEX mode = MT5 SELL price, so a SELL pays the spread on exit. */
  const exitPx = (tr, px) => { if (!isNum(px)) return px; const m = st.pmex && st.pmex[tr.sym], sp = st.pmMode && m && isNum(m.spread) ? m.spread : 0; return tr.side === 'SELL' ? px + sp : px; };
  /* ---- signals column ---- */
  st.sigs = LS.get('sigs', []).filter(x => Date.now() - x.t < 36 * 3600e3 && x.sym !== 'XAG');
  /* V15 ONE SIGNAL AT A TIME: a new signal opposite to a still-active one is compared by tested accuracy (pWin).
     Stronger new one → shown, the old one is marked 'replaced'. Weaker/equal → saved in the list as 'rejected' with the reason, no popup/alarm. */
  const KIND_TXT = { zone: '⚡ ZONE', big: '🚀 BIG MOVE', quality: '⭐ LONG', sc15: '🟣 SCALP' };
  /* V17 QUALITY GATE (his rule: kam signal, magar quality): popup + alarm only when the tested accuracy of THIS setup is >= 70%.
     V25: after the 1-minute re-tests nothing reaches 70% (big move 55%, ⭐ pin bar 51%); the only tested edge is the 🟣 scalp (own path, ADX filter).
     V22: big move re-tested on 1-min data = 55% → below the gate, list/info only; zone scalp (32% on real volume, 11 Dec) no longer shown. */
  const MIN_POP = 0.50; // V27: his decision (18 Dec) — 70% let nothing through after the 1-min re-tests; every popup shows its tested %
  function sigActive(x, now) { if (x.off || x.weak) return false; const f = sigStatus(x); return f[1] === 'act' || f[1] === 'run'; }
  function sigAdd(o) { if (!st.leader) return false;
    const now = Date.now(), i = st.sigs.findIndex(x => x.key === o.key); let ok = true;
    if (i < 0 && !o.scalp && (o.pWin || 0) < MIN_POP) { ok = false; o.weak = true; o.final = [`ℹ️ Sirf maloomat — tested ${fx((o.pWin || 0) * 100, 0)}% (popup sirf ${fx(MIN_POP * 100, 0)}%+ par)`, '']; }
    if (i < 0) {
      const opp = !ok || o.scalp ? null : st.sigs.filter(x => x.sym === o.sym && x.side !== o.side && x.kind !== 'sc15' && !x.rejected && !x.weak && sigActive(x, now)).sort((a, b) => (b.pWin || 0) - (a.pWin || 0))[0];
      if (opp) {
        const pn = o.pWin || 0, po = opp.pWin || 0;
        if (pn > po + 0.03) { try { hCancel('S:' + opp.key, 'Ulta zyada strong signal aaya'); } catch { } opp.final = [`Badal diya — ulta ${KIND_TXT[o.kind] || ''} ${o.side} zyada strong (${fx(pn * 100, 0)}% vs ${fx(po * 100, 0)}%)`, '']; o.note = `Pehle wala ${opp.side} (${fx(po * 100, 0)}%) is se kamzor tha — ab ye signal lein. Agar wo trade li hui hai to band karne ka sochein.`; if (o.plan && o.plan.reasons) o.plan.reasons.unshift(`🔁 ONE-SIGNAL: ${o.note}`); }
        else { ok = false; o.rejected = true; o.final = [`Rad — ulta ${KIND_TXT[opp.kind] || ''} ${opp.side} pehle se active aur zyada strong (${fx(po * 100, 0)}% vs ${fx(pn * 100, 0)}%)`, '']; mkLog(o.sym, 'ZONE_INFO', o.side === 'BUY' ? 1 : -1, 1, `${KIND_TXT[o.kind] || ''} ${o.side} signal rad: ulta ${opp.side} (${fx(po * 100, 0)}%) zyada strong hai`); }
      }
      st.sigs.unshift({ ...o, t: now }); try { hPut(histFromSig({ ...o, t: now })); } catch (e) { console.warn('hist', e); }
    } else st.sigs[i] = { ...st.sigs[i], ...o, off: st.sigs[i].off, rejected: st.sigs[i].rejected, final: st.sigs[i].final };
    st.sigs = st.sigs.slice(0, 40); LS.set('sigs', st.sigs); renderSignals(); return ok && !(i >= 0 && (st.sigs[i].rejected || st.sigs[i].weak));
  }
  /* type / validity / live-accuracy line shown on every tested popup */
  function sigMeta(kind, p) {
    const now = Date.now(), vu = p.validUntil, left = vu ? Math.round((vu - now) / 60e3) : null, tr = T.stats(kind), dur = { zone: 'trade ~15–60 min', big: 'trade 30 min – 4 ghante', sc15: 'scalp 15 min – 3 ghante (aksar 30–60 min)', quality: `trade ${p.holdH || 12} ghante tak (TP1 aam tor par 3–4 h)` }[kind] || '';
    const live = tr && tr.done ? `Live: ${tr.wins}/${tr.done} (${fx(tr.winRate * 100, 0)}%)` : 'Live: abhi record ban raha';
    return `${KIND_TXT[kind] || ''} · ⏳ ${vu ? `entry valid ${pkt(vu)} tak${left > 0 ? ` (${left} min)` : ' — EXPIRED'}` : ''} · ${dur} · ${live}`;
  }
  const sigOff = key => { const s = st.sigs.find(x => x.key === key); return !!(s && s.off); };
  function sigStatus(s) {
    if (s.off) return ['OFF (aap ne band kiya)', ''];
    if (s.final) return s.final;
    const cp = curPrice(s.sym), px = cp && cp.price, d = s.side === 'BUY' ? 1 : -1, now = Date.now(), dp = dpOf(s.sym), left = s.validUntil ? Math.round((s.validUntil - now) / 60e3) : null;
    if (s.limit && !s.filled) { // a LIMIT signal only counts after price reaches the entry
      if (isNum(px) && (px - s.entry) * d <= 0.3) { s.filled = now; LS.set('sigs', st.sigs); }
      else if (s.validUntil && now > s.validUntil) { s.final = ['⚫ EXPIRED — entry nahi aayi, order cancel (koi nuqsan nahi)', '']; LS.set('sigs', st.sigs); return s.final; }
      else return [`🟢 VALID — LIMIT ${fx(s.entry, dp)} lagayein · ${Math.max(0, left)} min baqi`, 'act'];
    }
    if (isNum(px)) { if ((px - s.t1) * d >= 0) s.final = ['✅ TP1 pahuncha', 'win']; else if ((px - s.stop) * d <= 0) s.final = ['❌ SL laga', 'loss']; }
    { const endT = (s.filled || s.t) + (s.holdH ? s.holdH * 3600e3 : s.timeStop ? s.timeStop * 60e3 : 3600e3); if (!s.final && now > Math.max(endT, s.validUntil || 0)) s.final = ['⚫ Waqt khatam (TP/SL dono nahi)', '']; }
    if (s.final) { LS.set('sigs', st.sigs); return s.final; }
    // entry window: still valid only while the time is left AND price has not run away from the entry
    const away = isNum(px) ? (px - s.entry) * d : 0, vm = s.validMove || 3;
    if (!s.limit && (!s.validUntil || now <= s.validUntil) && away <= vm) return [`🟢 VALID — entry ${fx(s.entry, dp)} abhi le sakte hain${left != null ? ` · ${Math.max(0, left)} min baqi` : ''}`, 'act'];
    const why = away > vm ? `price entry se $${fx(away, 1)} aage nikal gayi` : 'entry ka waqt guzar gaya';
    return [`🟡 ENTRY BAND — ${why}. Nayi entry mat lein; li hui trade TP/SL tak chal rahi`, 'run'];
  }
  function sigRows(xs) {
    return xs.map(s => { const dp = dpOf(s.sym), [stt, cls] = sigStatus(s), k = esc(s.key || String(s.t));
      return `<div class="sigrow v-${cls || 'done'}${s.off ? ' off' : ''}${s.weak ? ' weak' : ''}" data-sigk="${k}"><span><b class="sd ${s.side === 'BUY' ? 'buy' : 'sell'}">${s.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</b> ${sigImportant(s) ? '<i class="imp">🔥 IMPORTANT</i> ' : ''}<small class="muted">${pkt(s.t)} · ${esc(s.kindTxt || '')} · ${fx((s.pWin || 0) * 100, 0)}% tested${s.took ? ' · ✋ aap ne li' : ''}</small></span><span class="stt ${cls}">${esc(stt)}</span>
      ${(() => { const h = HDB.cache.find(r => r.id === 'S:' + s.key), cp = curPrice(s.sym); return `<div class="lv"><b>Entry ${fx(s.entry, dp)}</b><b class="bad">SL ${fx(s.stop, dp)}</b><b class="good">T1 ${fx(s.t1, dp)}</b>${h ? `<b class="good">T2 ${fx(h.t2, dp)}</b><b class="good">T3 ${fx(h.t3, dp)}</b>` : ''}</div><small class="muted">${h ? h.tf + ' · ' : ''}Abhi ${cp && isNum(cp.price) ? fx(cp.price, dp) : '…'}${h ? ` · <b>${esc(h.status)}</b>` : ''}${s.plan && s.plan.reasons && s.plan.reasons[0] ? ' · ' + esc(String(s.plan.reasons[0]).replace(/<[^>]+>/g, '').slice(0, 90)) : ''}</small>`; })()}
      <div class="acts"><button class="btn ghost" data-sa="open">Open</button><button class="btn ghost" data-sa="sum">📋 Summary</button>${cls === 'act' && !s.took ? `<button class="btn take" data-sa="take">I took it</button>` : ''}${s.took && !s.final ? `<button class="btn ghost" data-sa="closed">Trade band ki</button>` : ''}${s.off ? `<button class="btn ghost" data-sa="on">Turn ON</button>` : cls === 'act' ? `<button class="btn ghost" data-sa="off">Off</button>` : ''}</div></div>`; }).join('');
  }
  function renderSignals() {
    const el = $('sigList'); if (!el) return; const today = st.sigs.filter(x => Date.now() - x.t < 18 * 3600e3), live = today.filter(x => { const c = sigStatus(x)[1]; return x.kind !== 'sc15' && (c === 'act' || (c === 'run' && x.took)); }), scLive = today.filter(x => x.kind === 'sc15' && ['act', 'run'].includes(sigStatus(x)[1]));
    $('sigN').textContent = `${live.length} active · ${today.filter(x => !x.weak).length} aaj`;
    el.innerHTML = (!scLive.length ? `<button class="scbanner idle" data-scopen="1">🟣 SCALP window kholein — ${st.scNow ? `ADX ${fx(st.scNow.adx, 0)} · ${st.scNow.strong ? 'market TREND mein' : 'market dheema, scalp nahi'}` : 'live candles + move'} ›</button>` : '') + (scLive.length ? `<button class="scbanner" data-scopen="1">🟣 SCALP ${esc(scLive[0].side)} active @ ${fx(scLive[0].entry, 2)} — Scalp window kholein ›</button>` : '') + (live.length ? sigRows(live) : '<p class="hint">Abhi koi VALID signal nahi. Quality signal (70%+ tested) aate hi yahan dikhega, saath popup + alarm.</p>') + `<div class="sigbtns"><button class="btn ghost sigall" data-sa="all">⚡ Aaj ke signals (${today.length})</button><button class="btn ghost" data-hopen="sig">📜 Signal history (${HDB.cache.filter(r => r.src === 'signal').length})</button></div>`;
  }
  function openAllSignals() {
    const xs = st.sigs.filter(x => Date.now() - x.t < 48 * 3600e3 && x.kind !== 'sc15'), good = xs.filter(x => !x.weak), info = xs.filter(x => x.weak);
    openReader(null, `<div class="detail sigall-win" id="sigAllBox"><p class="muted">🟢 VALID = abhi entry le sakte hain · 🟡 ENTRY BAND = nayi entry nahi, li hui trade chal rahi · ⚫ khatam · ✅/❌ nateeja</p><h3>⚡ Quality signals (70%+ tested)</h3>${good.length ? sigRows(good) : '<p>Koi nahi.</p>'}<h3>ℹ️ Sirf maloomat (accuracy 70% se kam — popup nahi aata)</h3>${info.length ? sigRows(info) : '<p>Koi nahi.</p>'}</div>`, '⚡ Saare signals (2 din)');
  }
  document.addEventListener('click', e => {
    const all = e.target.closest('[data-sa="all"]'); if (all) { openAllSignals(); return; }
    if (e.target.closest('[data-scopen]')) { openScalpWin(); return; }
    const row = e.target.closest('[data-sigk]'); if (!row || !e.target.closest('#sigList,#sigAllBox,#swSig')) return; const s = st.sigs.find(x => (x.key || String(x.t)) === row.dataset.sigk); if (!s) return; const a = e.target.dataset.sa || 'sum';
    if (a === 'off') try { hCancel('S:' + s.key, 'Aap ne OFF kiya'); } catch { }
    if (a === 'off' || a === 'on') { s.off = a === 'off'; LS.set('sigs', st.sigs); renderSignals(); toast(s.off ? 'Signal OFF — is par mazeed popup/alarm nahi' : 'Signal dobara ON'); return; }
    if (a === 'closed') { s.final = ['✋ Aap ne trade band ki', '']; LS.set('sigs', st.sigs); renderSignals(); toast('Record ho gaya — trade band'); return; }
    if (a === 'sum') return openReader(null, `<div class="detail">${sigImpactHTML(s)}${detailHTML(s.sym, { kind: 'signal', p: { ...s.plan, side: s.side, entry: s.entry, stop: s.stop, t1: s.t1, t2: s.t2 } })}</div>`, `📋 ${s.kindTxt || ''} ${s.side} — summary + market ka asar`);
    if (a === 'take') { s.took = Date.now(); LS.set('sigs', st.sigs); return openTake({ sym: s.sym, kind: s.kind, side: s.side, entry: s.entry, stop: s.stop, t1: s.t1, t2: s.t2, sigKey: s.sigKey, timeStop: s.timeStop }); }
    if (s.plan) showOpp({ dp: dpOf(s.sym), price: s.entry, plan: s.plan }, s.sym, true, s.kind);
  });
  /* ---- home card: what is happening + what to do, in plain words ---- */
  function renderHome() {
    const sym = st.sym, el = $('homeCard'); if (!el) return; el.className = 'panel home m-' + sym; $('hmMetal').textContent = MN(sym); $('hmMetal').className = 'mtag m-' + sym;
    const mk = st.mk[sym], dp = dpOf(sym), cp = curPrice(sym), px = cp && cp.price, k = kOf(sym), now = Date.now();
    if (!mk) { $('hmVerdict').textContent = D.spotMarketOpen() ? 'Market padh rahe hain…' : 'Market band hai (weekend)'; $('hmGrid').innerHTML = ''; $('hmPill').textContent = '—'; return; }
    const { ms, sc } = mk, lab = REG[ms.regime], up = /UP|TEZI/.test(ms.regime), dn = /DOWN|MANDI/.test(ms.regime);
    const V = { TREND_UP: '<span class="up">▲ TEZI</span> — rujhaan UPAR hai. Sirf BUY ke mauqe dekhein.', TREND_DOWN: '<span class="dn">▼ MANDI</span> — rujhaan NEECHE hai. Sirf SELL ke mauqe dekhein.',
      RANGE: `↔ RANGE — price ${fx(ms.rangeL, dp)} aur ${fx(ms.rangeH, dp)} ke beech ghoom rahi hai. Breakout ka intezar.`, BREAKOUT_UP: '<span class="up">▲ BREAKOUT</span> — range upar se toot gayi. Chase na karein, retest ka intezar.',
      BREAKOUT_DOWN: '<span class="dn">▼ BREAKDOWN</span> — range neeche se toot gayi. Chase na karein, retest ka intezar.', TEZI: '<span class="up">⚡ TEZ KHAREEDARI</span> — price tezi se upar ja rahi hai.', MANDI: '<span class="dn">⚡ TEZ FAROKHT</span> — price tezi se neeche ja rahi hai.' };
    $('hmVerdict').innerHTML = `${MN(sym) === 'GOLD' ? 'Gold' : 'Silver'}: ${V[ms.regime] || esc(lab[2])}`; $('hmPill').textContent = lab[0]; $('hmPill').className = 'pill ' + lab[1];
    const o = st.pmMode ? activeOffset(sym) : null, a = st.zoneAct[sym], tr = st.myTrade, nx = st.news && st.news.next, ss = E.sessions(), on = ss.list.filter(x => x.open);
    let todo;
    if (tr && tr.sym === sym) todo = `Aap ki <b>${tr.side}</b> trade monitor ho rahi hai — upar wala trade card dekhein.`;
    else if (a && a.status === 'active') todo = `<b class="${a.dir > 0 ? 'good' : 'bad'}">⚡ ${a.side} SCALP ACTIVE</b> — Entry ${fx(a.entry, dp)} · SL ${fx(a.stop, dp)} · TP1 ${fx(a.t1, dp)} · ${Math.max(0, Math.round((a.validUntil - now) / 60e3))} min baqi`;
    else if (st.big && (st.big.status === 'pending' || st.big.status === 'active')) { const B = st.big; todo = `<b class="${B.dir > 0 ? 'good' : 'bad'}">🚀 BIG MOVE ${B.side}</b> — ${B.status === 'pending' ? `LIMIT ${fx(B.entry, dp)} par entry (${pkt(B.validUntil)} tak)` : `trade chal rahi @ ${fx(B.entry, dp)}`} · SL ${fx(B.stop, dp)} · TP ${fx(B.tp, dp)}`; }
    else { const vp = mk.map ? mk.map.levels.filter(l => l.vp) : [], lv = ms.trend > 0 ? vp.filter(l => l.p < ms.price).sort((x, y) => y.p - x.p)[0] : vp.filter(l => l.p > ms.price).sort((x, y) => x.p - y.p)[0];
      todo = lv && Math.abs(lv.p - ms.price) <= Math.max(2 * ms.atr1h, 25 * k) ? `Intezar: price <b>${fx(lv.p, dp)}</b> (${esc(lv.k)}, ${usd(sym, Math.abs(lv.p - ms.price))} door) par aa kar mude to <b>${ms.trend > 0 ? 'BUY' : 'SELL'}</b> ki taraf dekhein (ye level hai, signal nahi). Popup tested signal (50%+) par aayega: 🚀 bara move, ⭐ long, 🟣 scalp.` : 'Intezar karein — chase na karein. Popup + alarm sirf 70%+ quality signal par (🚀 trend ke saath bara move / ⭐ long pin bar).'; }
    const lean = ms.trend > 0 ? 'upar ki taraf jhukaav' : 'neeche ki taraf jhukaav', box = (t, b, p, w) => `<div class="${w ? 'wide' : 'hb-sm'}"><small>${t}</small><b>${b}</b>${p ? `<p>${p}</p>` : ''}</div>`;
    const batt = (() => { try { return window.MGAndroid && window.MGAndroid.batteryOk && !window.MGAndroid.batteryOk(); } catch { return false; } })();
    const bw = batt ? `<div class="lvv bad"><b>⚠️ Background band ho sakta hai</b> — Android battery bachane ke liye app rok deta hai, is liye alerts miss hote hain. <button class="btn gold" id="battFix">Background ON karein</button><br><small>Motorola: Settings → Apps → Metal Guardian → Battery → <b>Unrestricted</b>.</small></div>` : '';
    $('hmGrid').innerHTML = bw + box('Abhi qeemat', isNum(px) ? fx(px, dp) : '…', `${o ? 'PMEX qeemat' : '<span class="warn">Binance qeemat — PMEX calibrate karein</span>'} · 15 min: ${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, dp)}`)
      + box('Agla 1 ghanta', `${fx(ms.exp1h.lo, dp)} – ${fx(ms.exp1h.hi, dp)}`, `aam range · ${lean} (pakka nahi)`)
      + box('👉 Abhi kya karein', '', todo, true)
      ;
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'battFix') { try { window.MGAndroid.askBattery(); } catch { } } });
  /* ---- collapsible panels + reader (tap ⤢ to read big) ---- */
  function setupPanels() {
    /* V16 compact dashboard: core cards on top, everything else in one closed "Aur detail" drawer */
    (() => { const ov = $('v-overview'); if (!ov || $('moreGroup')) return; const core = new Set(['dashPick', 'duoCard', 'tiles', 'homeCard', 'sigCol']); // V27 simple dashboard
      const g = document.createElement('details'); g.id = 'moreGroup'; g.className = 'moregrp'; g.innerHTML = '<summary>📂 More — scanner, narrator, news, plan, macro, PMEX ▾</summary>';
      const rest = [...ov.children].filter(x => !core.has(x.id) && x.id !== 'moreGroup'); rest.forEach(x => g.appendChild(x));
      const order = ['duoCard', 'tiles', 'homeCard', 'sigCol']; order.forEach(id => { const el = $(id); if (el) ov.appendChild(el); }); ov.appendChild(g);
      const oc = $('outlook'); if (oc) oc.classList.add('v16hide'); })();
    const keep = new Set(['homeCard', 'sigCol', 'qPanel']); let n = 0; const closed = LS.get('closedP', ['mkPanel', 'dayPanel', 'qPanel']);
    document.querySelectorAll('#v-overview .panel, #v-ai .panel, #v-news .panel').forEach(p => {
      const h = p.querySelector(':scope > .phead') || p.querySelector('.phead'); if (!p.id) p.id = 'pnl' + (n++);
      const b = document.createElement('button'); b.className = 'xbtn'; b.textContent = '⤢'; b.title = 'Bada karke parhein';
      b.addEventListener('click', e => { e.stopPropagation(); openReader(p.id); });
      (h || p).appendChild(b);
      if (!keep.has(p.id) && !p.classList.contains('chart-panel') && !p.querySelector('canvas')) p.addEventListener('click', e => { if (e.target.closest('button,a,input,select,textarea,label,summary,.phead,[data-sig]')) return; openReader(p.id); });
      if (keep.has(p.id) || !h || p.closest('#v-ai') || p.parentElement.id === 'rdBody' || h.parentElement !== p) return;
      p.classList.add('coll'); if (closed.includes(p.id)) p.classList.add('closed');
      h.addEventListener('click', e => { if (e.target.closest('button,select,input,a,label')) return; p.classList.toggle('closed'); const c = [...document.querySelectorAll('.panel.coll.closed')].map(x => x.id); LS.set('closedP', c); });
    });
  }
  let rdSrc = null, rdT = null; let RZ = +LS.get('rz2', 1.25) || 1.25;
  const setRz = v => { RZ = Math.min(2.2, Math.max(0.9, Math.round(v * 100) / 100)); $('rdBody').style.setProperty('--rz', RZ); LS.set('rz2', RZ); };
  function openReader(id, html, title) {
    rdSrc = id; const src = id && $(id), fill = () => { if (!rdSrc) return; const s = $(rdSrc); if (s) { const c = s.cloneNode(true); c.classList.remove('closed'); c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); const y = $('rdBody').scrollTop; $('rdBody').innerHTML = ''; $('rdBody').appendChild(c); $('rdBody').scrollTop = y; } };
    if (html) { $('rdBody').innerHTML = html; } else fill();
    setTimeout(seeMore, 30);
    $('rdTitle').textContent = title || (src && (src.querySelector('h2') || {}).textContent) || 'Parhein'; setRz(RZ); $('reader').classList.add('show');
    clearInterval(rdT); if (!html) rdT = setInterval(fill, 3000);
  }
  function seeMore() { // long parts of a summary fold behind "See more ▾"
    const body = $('rdBody'); const blocks = body.querySelectorAll('.detail > ul, .detail > div, .detail > p, .levels, .reasons, .mklv, .sesscard');
    blocks.forEach(b => { if (b.dataset.sm || b.classList.contains('ladder') || b.id === 'sigAllBox' || b.scrollHeight < window.innerHeight * 0.55) return; b.dataset.sm = '1'; b.classList.add('folded');
      const btn = document.createElement('button'); btn.className = 'seemore'; btn.textContent = 'See more ▾';
      btn.addEventListener('click', () => { const f = b.classList.toggle('folded'); btn.textContent = f ? 'See more ▾' : 'See less ▴'; }); b.after(btn); });
  }
  const closeReader = () => { $('reader').classList.remove('show'); clearInterval(rdT); rdSrc = null; };
  $('rdBack').addEventListener('click', () => closeReader()); $('rdUp').addEventListener('click', () => setRz(RZ + 0.15)); $('rdDn').addEventListener('click', () => setRz(RZ - 0.15));
  $('aiMsgs').addEventListener('click', e => { const m = e.target.closest('.aim'); if (m && !e.target.closest('img')) openReader(null, `<div class="aim">${m.innerHTML}</div>`, 'AI Analyst ka jawab'); });
  $('inboxList') && $('inboxList').addEventListener('click', e => { const m = e.target.closest('.ib'); if (m) openReader(null, m.outerHTML, 'Alert'); });
  /* ---- news impact in plain words (gold / silver / market) ---- */
  function headlineImpact(h) {
    const s0 = h.s || 0;
    if (s0 > 0.15) return ['📈 Market: dollar par dabao / dar (risk-off) — safe-haven ki maang', '🟡 Gold: UPAR ka imkaan', `Taqat: ${Math.abs(s0) >= 0.6 ? 'BARI khabar' : 'darmiyani khabar'} — pehle 5–15 min spike ho sakta hai`];
    if (s0 < -0.15) return ['📉 Market: dollar / yields mazboot — metals par dabao', '🟡 Gold: NEECHE ka imkaan', `Taqat: ${Math.abs(s0) >= 0.6 ? 'BARI khabar' : 'darmiyani khabar'} — pehle 5–15 min spike ho sakta hai`];
    return ['↔ Market: is khabar ka seedha asar kam lagta hai', '🟡 Gold: halka asar'];
  }
  function eventImpact(e) { const inv = invUSD(e.title), v = newsVerdict(e);
    return [v ? `✅ Nateeja: ${v}` : `Forecast ${e.forecast ?? '—'} · Previous ${e.previous ?? '—'}${e.actual ? ` · Actual ${e.actual}` : ''}`,
      `Agar actual forecast se ${inv ? 'KAM' : 'ZYADA'} → USD mazboot → 🟡 Gold NEECHE`, `Agar actual forecast se ${inv ? 'ZYADA' : 'KAM'} → USD kamzor → 🟡 Gold UPAR`, 'Release ke pehle 2–5 min dono taraf spike — entry na lein, spread barhta hai']; }
  function openNewsDetail(n) {
    const h = n.news, e = n.event, imp = h ? headlineImpact(h) : eventImpact(e);
    openReader(null, `<div class="detail"><h3>📰 Khabar</h3><p><b>${esc(h ? h.title : e.title)}</b><br><small>${h ? `${esc(h.source || '')} · ${h.t ? pkt(h.t) : ''}` : `${pkt(e.t)} PKT · ${esc(e.impact || '')}`}</small></p><h3>Khulasa aur asar</h3><ul>${imp.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${detailHTML(st.sym, null)}</div>`, '📰 News — impact');
  }
  /* ---- session card: which session, time left / to start, pre / post, and what the market did in it ---- */
  function sessionInfo(sym) {
    const ss = E.sessions(), now = Date.now(), dp = dpOf(sym), mk = st.mk[sym], b5 = mk && mk.b5, out = [];
    const NM = { ldn: 'London (UK)', ny: 'New York (US)', asia: 'Tokyo (Asia)', syd: 'Sydney' }, hm = m => `${Math.floor(m / 60)}h ${m % 60}m`;
    for (const x of ss.list) { const dur = (x.close - x.open) * 60;
      let stt, cls = '';
      if (x.open) { stt = `🟢 CHAL RAHA · ${hm(x.minsToClose)} baqi${x.minsToClose <= 60 ? ' (aakhri ghanta)' : ''}`; cls = 'on'; }
      else if (x.minsToOpen <= 60) { stt = `⏳ PRE-SESSION · ${x.minsToOpen} min mein shuru`; cls = 'pre'; }
      else { const ago = 24 * 60 - x.minsToOpen - dur; const post = ago >= 0 && ago <= 90; stt = post ? `🔚 POST-SESSION · ${ago} min pehle band hua` : `⚪ Band · ${hm(x.minsToOpen)} mein shuru`; cls = post ? 'post' : ''; }
      let mv = '';
      if (x.open && b5 && b5.length && mk.ms) { const st0 = now - (dur - x.minsToClose) * 60e3, xs = b5.filter(b => b.t >= st0);
        if (xs.length > 1) { const o = xs[0].o, c = xs[xs.length - 1].c, hi = Math.max(...xs.map(b => b.h)), lo = Math.min(...xs.map(b => b.l)), ch = c - o, a1 = mk.ms.atr1h;
          const ch1 = Math.abs(ch) > 1.0 * a1 ? (ch > 0 ? '<b class="good">TEZI ▲</b>' : '<b class="bad">GIRAWAT ▼</b>') : hi - lo < 1.3 * a1 ? '<b>CONSOLIDATION ↔</b>' : '<b>UTAAR-CHARHAAO</b>';
          mv = `Is session mein: ${ch1} · ${ch >= 0 ? '+' : ''}${fx(ch, dp)} (${fx(o, dp)} → ${fx(c, dp)}) · high ${fx(hi, dp)} · low ${fx(lo, dp)}`; } }
      out.push({ key: x.key, name: NM[x.key] || x.name, stt, cls, mv, pk: `${String(Math.floor(x.pkOpen)).padStart(2, '0')}:00–${String(Math.floor(x.pkClose)).padStart(2, '0')}:00 PKT` }); }
    const order = { on: 0, pre: 1, post: 2, '': 3 }; out.sort((a, b) => order[a.cls] - order[b.cls]);
    return { list: out, activity: ss.activity };
  }
  function sessionHTML(sym) { const si = sessionInfo(sym); return `<div class="sesscard">${si.list.map(x => `<div class="${x.cls}"><b>${esc(x.name)}</b> <small>${x.pk}</small><br>${x.stt}${x.mv ? `<br><span>${x.mv}</span>` : ''}</div>`).join('')}<p class="muted">${esc(si.activity)}</p></div>`; }
  /* ---- 📋 detail summary for a signal / trade / metal (opens big, scrollable) ---- */
  function detailHTML(sym, focus) {
    const dp = dpOf(sym), nm = nmOf(sym), mk = st.mk[sym], cp = curPrice(sym), px = cp && cp.price, now = Date.now(), L = [], k = kOf(sym);
    const sec = (t, b) => L.push(`<h3>${t}</h3>${b}`), li = xs => `<ul>${xs.filter(Boolean).map(x => `<li>${x}</li>`).join('')}</ul>`, P = v => sym === 'XAU' ? `$${fx(v, 2)}` : `${fx(v * 100, 0)} cents`;
    const tr = st.myTrade && st.myTrade.sym === sym ? st.myTrade : null;
    if (focus && focus.kind === 'signal' && focus.p) { const p = focus.p, d = p.side === 'BUY' ? 1 : -1, late = isNum(px) ? (px - p.entry) * d : 0;
      sec(`🎯 Ye signal: ${p.side} ${nm}`, li([`<b>Entry ${fx(p.entry, dp)}</b> · SL <b class="bad">${fx(p.stop, dp)}</b> (${P(Math.abs(p.entry - p.stop))} risk) · TP1 <b class="good">${fx(p.t1, dp)}</b> (+${P(Math.abs(p.t1 - p.entry))})${isNum(p.t2) ? ` · TP2 <b class="good">${fx(p.t2, dp)}</b> (+${P(Math.abs(p.t2 - p.entry))})` : ''}`,
        (() => { const ptsOf = v => Math.round(Math.abs(v) / (sym === 'XAU' ? 0.01 : 0.001)).toLocaleString(), a1 = mk ? mk.ms.atr1h : null, eta = v => a1 ? Math.max(5, Math.round(Math.pow(Math.abs(v) / a1, 2) * 60)) : null, d1 = Math.abs(p.t1 - p.entry), d2 = isNum(p.t2) ? Math.abs(p.t2 - p.entry) : null;
          return `🎯 <b>Target:</b> TP1 ${P(d1)} (= ${ptsOf(d1)} MT5 points)${d2 ? ` · TP2 ${P(d2)} (= ${ptsOf(d2)} points)` : ''} · 🛑 Risk ${P(Math.abs(p.entry - p.stop))} (= ${ptsOf(p.entry - p.stop)} points)<br>⏱️ <b>Kitni der:</b> ${focus.p.kind === 'quality' || p.holdH ? `1-ghante ka signal — aam taur par kuch ghante; app ${p.holdH || 24} ghante baad band karne ko kahegi` : `test mein +$10 aam taur par ~25 min (10–55 min), +$15 ~50 min (20–95 min) mein pahuncha`}${eta(d1) ? ` · abhi ki raftaar (1h ATR ${P(a1)}) se TP1 ka andaza ~${eta(d1)} min${d2 ? `, TP2 ~${eta(d2)} min` : ''}` : ''}. Waqt guzarta jaye aur target na aaye to setup kamzor — app time-stop batayegi.`; })(),
        isNum(px) ? `Abhi qeemat ${fx(px, dp)} — entry se ${late >= 0 ? P(late) + ' aage (favour mein)' : P(-late) + ' peeche'}${late > 4 * k ? ' ⚠️ entry late ho chuki' : ''}` : '',
        p.badge ? `Test ka nateeja: ${esc(p.badge)}` : '', mk ? (mk.ms.trend === d ? '✅ Signal bare rujhaan ke saath hai' : '⚠️ Signal bare rujhaan ke khilaf hai') : '', p.sub ? esc(p.sub) : '', `💰 ${esc(riskLine(sym, Math.abs(p.entry - p.stop)))}`,
        'Plan: TP1 par 50% band + stop entry par · baqi TP2 tak · momentum ho to app TP barhane ka popup degi']) + (p.reasons && p.reasons.length ? `<details><summary>Signal ki wajahein</summary>${li(p.reasons.map(esc))}</details>` : '')); }
    if (tr) { const d = tr.side === 'BUY' ? 1 : -1, u = isNum(px) ? (exitPx(tr, px) - tr.entry) * d : NaN, pkr = u * ozOf(tr) * (tr.lots || 1) * acct().fx, tg = tr.fired.t1 && tr.t2 ? tr.t2 : tr.t1 || tr.t2;
      sec(`📌 Aap ki ${tr.side} ${nm} trade`, li([isNum(u) ? `<b class="${u >= 0 ? 'good' : 'bad'}">${u >= 0 ? '+' : '−'} Rs ${Math.abs(Math.round(pkr)).toLocaleString()} ${u >= 0 ? 'profit' : 'loss'}</b> · ${u >= 0 ? '+' : '−'}${P(Math.abs(u))} · ${isNum(tr.lastR) ? fx(tr.lastR, 2) + 'R' : ''}` : '',
        `Entry ${fx(tr.entry, dp)} → abhi ${fx(px, dp)} · SL ${fx(tr.effStop ?? tr.stop, dp)} (${isNum(px) ? P(Math.abs(px - (tr.effStop ?? tr.stop))) : '—'} door)`,
        tg && isNum(px) ? `Target ${fx(tg, dp)} tak ${P(Math.abs(tg - px))} baqi${mk ? ((tg - mk.ms.exp1h.lo) * (tg - mk.ms.exp1h.hi) <= 0 ? ' — agle 1 ghante ki aam range ke andar' : ' — agle 1 ghante ki aam range se bahar, waqt lag sakta hai') : ''}` : '',
        tr.advice ? `👉 <b>${esc(tr.advice.t)}</b>` : '', mk ? (mk.ms.trend === d ? '✅ Bara rujhaan aap ke saath' : '⚠️ Bara rujhaan aap ke khilaf — stop ka khayal rakhein') : '', `${Math.round((now - tr.t) / 60e3)} min se khuli · best ${fx(tr.peakR || 0, 2)}R · worst ${fx(tr.worstR || 0, 2)}R`])); }
    if (mk) { const ms = mk.ms, sc = mk.sc, ss = E.sessions(), on = ss.list.filter(x => x.open);
      sec('📡 Abhi ki haalat', li([`<b>${esc(REG[ms.regime][2])}</b>`, esc(ms.txt), `Qeemat ${fx(ms.price, dp)} ${st.pmMode && activeOffset(sym) ? '(PMEX)' : '(Binance — PMEX calibrate karein)'} · 15 min: ${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, dp)} · 1 ghanta: ${ms.d60 >= 0 ? '+' : ''}${fx(ms.d60, dp)}`,
        `Bara rujhaan (1h): ${ms.trend > 0 ? '<b class="good">UPAR</b>' : '<b class="bad">NEECHE</b>'}`, `Session: ${on.length ? on.map(x => `${x.name} (${Math.floor(x.minsToClose / 60)}h ${x.minsToClose % 60}m baqi)`).join(' + ') : 'koi bara session nahi'} — ${esc(ss.activity)}`]));
      sec('🔮 Aage market', li([`Agla 1 ghanta (aam range): <b>${fx(ms.exp1h.lo, dp)} – ${fx(ms.exp1h.hi, dp)}</b>`, `Agle 4 ghante: <b>${fx(ms.exp4h.lo, dp)} – ${fx(ms.exp4h.hi, dp)}</b>`, `Jhukaav: ${ms.trend > 0 ? 'upar' : 'neeche'} ki taraf (rujhaan ki wajah se — pakka nahi)`,
        sc && sc.R ? `Upar rukawat: <b>${fx(sc.R.lo, dp)}</b> (${esc(sc.R.names.join('/'))})` : '', sc && sc.S ? `Neeche sahara: <b>${fx(sc.S.hi, dp)}</b> (${esc(sc.S.names.join('/'))})` : '']) + `<h4>Agar–to plan</h4>${li(planLines(sym, sc, ms).map(esc))}`); }
    sec('🕐 Sessions', sessionHTML(sym));
    const cal = (N.state.calendar || []).filter(e => e.impact === 'High' && e.t > now - 3 * 3600e3 && e.t < now + 24 * 3600e3), hl = (N.state.headlines || []).filter(h => now - (h.t || 0) < 6 * 3600e3).slice(0, 4), nb = newsBlock(now, 30);
    sec('📰 Zaroori news', (nb ? `<p class="bad"><b>⚠️ Abhi news ka waqt: ${esc(nb)}</b></p>` : '') + li([...cal.map(e => `<b>${pkt(e.t)}</b> ${esc(e.title)}${e.forecast ? ` · forecast ${esc(e.forecast)}` : ''}${e.actual ? ` · <b>actual ${esc(e.actual)}</b>` : ''} — ${esc(newsVerdict(e) || usdGuide(e.title))}${e.t < now ? ' (ho chuki)' : ''}`), ...hl.map(h => `🗞️ ${pkt(h.t)} ${esc(h.title)}`)]) + (cal.length || hl.length ? '' : '<p>Agle 24 ghante mein koi bari US news nahi.</p>'));
    sec('⚠️ Risk', '<p>Har trade mein stop zaroor; ek trade mein account ka 0.5–1% se zyada risk na lein. Bari news se 30 min pehle/baad nayi entry na lein. Ye andaze hain, guarantee nahi.</p>');
    return L.join('');
  }
  function openDetail(sym, focus, title) { openReader(null, `<div class="detail">${detailHTML(sym, focus)}</div>`, title || `📋 ${nmOf(sym)} — poori detail`); }
  $('toast').addEventListener('click', () => { $('toast').classList.remove('show'); if (st.toastCtx && (st.toastCtx.news || st.toastCtx.event)) return openNewsDetail(st.toastCtx); openDetail(st.myTrade && st.tbBlink ? st.myTrade.sym : st.sym, st.myTrade && st.tbBlink ? { kind: 'trade' } : null); });
  $('oppSum').addEventListener('click', () => { alarmStop(); const sym = $('opp').dataset.sym || st.sym; openDetail(sym, { kind: 'signal', p: st.oppPlan ? { ...st.oppPlan, ...(st.oppFull || {}) } : null }, `📋 ${nmOf(sym)} signal — poori detail`); });
  $('tbar').addEventListener('click', e => { if (e.target.closest('button,a,input,label')) return; const tr = st.myTrade; if (tr) openDetail(tr.sym, { kind: 'trade' }, `📋 Meri ${tr.side} ${nmOf(tr.sym)} trade — poori detail`); });
  $('tbSum').addEventListener('click', () => { const tr = st.myTrade; if (tr) openDetail(tr.sym, { kind: 'trade' }, `📋 Meri ${tr.side} ${nmOf(tr.sym)} trade — poori detail`); });
  $('homeCard').addEventListener('click', e => { if (e.target.closest('button,a')) return; openDetail(st.sym, null); });
  $('sumBtn').addEventListener('click', e => { e.stopImmediatePropagation(); return openTajzia(); openReader(null, `<div class="detail ss">${shortSummaryHTML()}<p><button class="btn ghost" id="ssMore">📋 Poori detail dekhein</button></p></div>`, `📋 Gold — short summary`); }, true);
  document.addEventListener('click', e => { if (e.target && e.target.id === 'ssMore') { const s = buildSummary(); openReader(null, `<div class="detail">${detailHTML(st.sym, st.myTrade && st.myTrade.sym === st.sym ? { kind: 'trade' } : null)}<hr><h3>${esc(s.title)}</h3>${s.html}</div>`, `📋 Gold — poori detail`); } });
  /* ---- app health: keep memory / storage small and refresh the page by itself when it gets heavy ---- */
  const BOOT = Date.now(); let lastTick = Date.now(), lagHits = 0, lastTouch = Date.now();
  document.addEventListener('pointerdown', () => { lastTouch = Date.now(); }, true);
  function lsBytes() { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; } } catch { } return n * 2; }
  function prune(hard) {
    st.log = st.log.slice(0, hard ? 120 : 200); LS.set('log', st.log); st.inbox = st.inbox.slice(0, hard ? 80 : 150); LS.set('inbox', st.inbox);
    st.sigs = st.sigs.filter(x => Date.now() - x.t < 24 * 3600e3).slice(0, 30); LS.set('sigs', st.sigs);
    LS.set('aiHist', (LS.get('aiHist', []) || []).slice(hard ? -16 : -30)); if (st.trades.length > 3000) st.trades.splice(0, st.trades.length - 3000);
    if (hard) { LS.set('seen', [...st.seen].slice(-300)); st.seen = new Set(LS.get('seen', [])); }
  }
  function busyNow() { return !!(topOpen() || st.alarmT || st.tbAlarmT || st.tbBlink || (document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName)) || ai.busy); }
  function healthCheck() {
    const now = Date.now(), up = now - BOOT, mem = performance && performance.memory ? performance.memory.usedJSHeapSize : 0, ls = lsBytes();
    if (ls > 3.5e6) prune(ls > 4.5e6);
    const heavy = mem > 350e6 || lagHits >= 3, old = up > 8 * 3600e3, idle = document.hidden || now - lastTouch > 10 * 60e3;
    st.health = { upMin: Math.round(up / 60e3), memMB: Math.round(mem / 1e6), lsKB: Math.round(ls / 1024), lag: lagHits };
    if ((heavy || old) && idle && !busyNow()) { LS.set('autoRefresh', { t: now, why: heavy ? 'memory/lag' : '8h' }); location.reload(); }
    lagHits = Math.max(0, lagHits - 1);
  }
  function lagCheck() { const now = Date.now(); if (!document.hidden && now - lastTick > 5000) lagHits++; lastTick = now; }
  { const ar = LS.get('autoRefresh', null); if (ar && Date.now() - ar.t < 60e3) setTimeout(() => toast(`♻️ App khud fresh ho gayi (${ar.why === '8h' ? '8 ghante chalne ke baad' : 'memory/hang se bachne ke liye'}) — sab settings aur trade mehfooz hain.`), 3000); }
  /* ---- quick strip: small live buttons; tap → full detail, Back → return ---- */
  function newsHTML() { const now = Date.now(), cal = (N.state.calendar || []).filter(e => /High|Medium/.test(e.impact) && e.t > now - 6 * 3600e3 && e.t < now + 36 * 3600e3), hl = (N.state.headlines || []).slice(0, 8);
    return `<h3>📅 Calendar (PKT)</h3><ul>${cal.map(e => `<li><b>${pkt(e.t)}</b> ${esc(e.title)}${e.impact === 'High' ? ' <b class="bad">BARI</b>' : ''}${e.t < now ? ' (ho chuki)' : ''}<br><small>${eventImpact(e).map(esc).join('<br>')}</small></li>`).join('') || '<li>Koi bari news nahi</li>'}</ul><h3>🗞️ Headlines</h3><ul>${hl.map(x => `<li>${x.t ? pkt(x.t) + ' · ' : ''}${esc(x.title)}<br><small>${headlineImpact(x).map(esc).join(' · ')}</small></li>`).join('') || '<li>—</li>'}</ul>`; }
  function renderStrip() {
    const el = $('qStrip'); if (!el) return; const si = sessionInfo(st.sym), on = si.list.find(x => x.cls === 'on'), pre = si.list.find(x => x.cls === 'pre'), nx = st.news && st.news.next, now = Date.now();
    const act = st.sigs.filter(x => Date.now() - x.t < 18 * 3600e3 && sigStatus(x)[1] === 'act').length, tr = st.myTrade;
    const chips = [`<button class="qc sess" data-q="sess"><i class="live"></i>${on ? `${esc(on.name.replace(/ \(.*\)/, ''))} · ${esc(on.stt.split('·')[1] || '').trim()}` : pre ? `${esc(pre.name.replace(/ \(.*\)/, ''))} ${esc(pre.stt.split('·')[1] || '').trim()}` : 'Sessions'} ▸</button>`,
      `<button class="qc" data-q="news">📰 ${nx ? `${pkt(nx.t)} ${esc(nx.title.slice(0, 18))}` : 'News'} ▸</button>`,
      `<button class="qc${act ? ' hot' : ''}" data-q="sig">⚡ ${act ? act + ' active' : 'Signals'} ▸</button>`,
      tr ? `<button class="qc" data-q="trade">📌 ${tr.side} ${nmOf(tr.sym)} ▸</button>` : '', `<button class="qc" data-q="lv">📊 Levels & plan ▸</button>`];
    el.innerHTML = chips.join('');
    renderTiles();
  }
  /* V18 information clusters: visual tiles (gauge, ladder, countdown, progress, arrow). Plain SVG strings — no library, cheap to redraw. */
  const clamp1 = x => Math.max(-1, Math.min(1, x));
  function mkStrength(mk) { // -100 (strong SELL pressure) … +100 (strong BUY pressure): state only, NOT a trade signal
    if (!mk) return null; const ms = mk.ms, an = st.an, flow = an && an.flow && isNum(an.flow.buyPct) ? (an.flow.buyPct - 50) / 25 : 0;
    const v = 0.35 * clamp1(ms.d15 / (1.5 * (ms.atr15 || 5))) + 0.35 * clamp1(ms.d60 / (1.5 * (ms.atr1h || 12))) + 0.15 * (ms.trend || 0) + 0.15 * clamp1(flow);
    return Math.round(clamp1(v) * 100);
  }
  function gaugeSVG(v) { const a = Math.PI * (1 - (v + 100) / 200), x = 80 + 52 * Math.cos(a), y = 82 - 52 * Math.sin(a);
    return `<svg viewBox="0 0 160 96" class="gauge"><path d="M18 82 A62 62 0 0 1 49 28" stroke="#ef6f82"/><path d="M49 28 A62 62 0 0 1 111 28" stroke="#6b7385"/><path d="M111 28 A62 62 0 0 1 142 82" stroke="#3fcf9b"/><line x1="80" y1="82" x2="${fx(x, 1)}" y2="${fx(y, 1)}" class="needle"/><circle cx="80" cy="82" r="5" class="hub"/><text x="14" y="95">SELL</text><text x="124" y="95">BUY</text></svg>`; }
  function ringSVG(frac, txt, col) { const c = 2 * Math.PI * 24, f = Math.max(0, Math.min(1, frac)); return `<svg viewBox="0 0 60 60" class="ring"><circle cx="30" cy="30" r="24" class="rbg"/><circle cx="30" cy="30" r="24" stroke="${col}" stroke-dasharray="${fx(c * f, 1)} ${fx(c, 1)}" transform="rotate(-90 30 30)"/><text x="30" y="35">${txt}</text></svg>`; }
  const barHTML = (frac, col) => `<div class="tbar"><i style="width:${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%;background:${col}"></i></div>`;
  function renderTiles() {
    let el = $('tiles'); if (!el) { const d = $('duoCard'); if (!d) return; el = document.createElement('div'); el.id = 'tiles'; el.className = 'tiles'; d.after(el);
      el.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (!b) return; const q = b.dataset.q; if (q === 'lv') return openLevels(); const fake = document.createElement('button'); fake.dataset.q = q; $('qStrip').appendChild(fake); fake.dispatchEvent(new MouseEvent('click', { bubbles: true })); fake.remove(); }); }
    if (document.hidden) return;
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), cp = curPrice(sym), px = cp && cp.price, ss = E.sessions(), on = ss.list.find(x => x.open), nx = st.news && st.news.next, m = st.macro, tr = st.myTrade, now = Date.now();
    const live = st.sigs.filter(x => now - x.t < 18 * 3600e3 && sigStatus(x)[1] === 'act');
    const sv = mkStrength(mk), lad = mk ? ladder(mk, px) : null, H = [];
    H.push(`<button class="tile t-mk" data-q="mk"><small>📡 MARKET KI TAQAT</small>${isNum(sv) ? gaugeSVG(sv) : ''}<b class="${sv > 20 ? 'good' : sv < -20 ? 'bad' : ''}">${isNum(sv) ? `${sv > 0 ? '+' : ''}${sv} · ${esc(REG[mk.ms.regime][0])}` : '…'}</b><span>${mk ? `15m ${mk.ms.d15 >= 0 ? '+' : ''}${fx(mk.ms.d15, 1)} · 1h ${mk.ms.d60 >= 0 ? '+' : ''}${fx(mk.ms.d60, 1)}` : ''}</span></button>`);
    const lh = mk && isNum(px) ? levelHeadlines(mk, px) : [];
    H.push(`<button class="tile t-lv${lh.some(x => x[0] === 'bad' || x[0] === 'warn') ? ' alertz' : ''}" data-q="lv"><small>🧱 LEVELS · tap = sab + wajah</small>${lh.slice(0, 2).map(x => `<em class="lvh ${x[0]}">${esc(x[1])}</em>`).join('')}${lad ? `<div class="mlad">${lad.slice(0, 5).map(r => `<div class="${r.cls}${r.cls === 'now' || (r.cls === 'dz' && isNum(px) && px >= r.lo && px <= r.hi) ? ' here' : ''}"><span>${esc(r.short)}</span><span>${r.cls === 'dz' ? `${fx(r.lo, 0)}–${fx(r.hi, 0)}` : fx(r.p, dp)}</span></div>`).join('')}</div>` : '…'}</button>`);
    if (live.length) { const x = live[0], left = x.validUntil ? (x.validUntil - now) / 60e3 : 0, tot = x.validUntil ? (x.validUntil - x.t) / 60e3 : 1;
      H.push(`<button class="tile t-sig on" data-q="sig"><small>⚡ SIGNAL · ${fx((x.pWin || 0) * 100, 0)}% tested</small><b class="${x.side === 'BUY' ? 'good' : 'bad'}">${x.side} @ ${fx(x.entry, dp)}</b>${barHTML(left / tot, '#4fa3ff')}<span>🟢 VALID · ${Math.max(0, Math.round(left))} min baqi${live.length > 1 ? ` · +${live.length - 1}` : ''}</span></button>`); }
    else H.push(`<button class="tile t-sig" data-q="sig"><small>⚡ SIGNAL</small><b>Koi VALID nahi</b><span>50%+ tested signal ka intezar</span></button>`);
    const nl = newsLive(), ug = usdGoldLine();
    if (nl.length) { const x = nl[0]; H.push(`<button class="tile t-news live" data-evt="${x.e.t}"><small>📰 ${x.s[0] === 'live' ? '🔴 LIVE' : '⏳ ABHI AANE WALI'}</small><b>${esc(x.e.title.slice(0, 28))}</b><em class="lvh ${x.s[0] === 'live' ? 'bad' : 'warn'}">${esc(x.s[1])}</em>${ug ? `<span class="${ug[0]}">${ug[1]}</span>` : ''}</button>`); }
    else if (nx) { const mins = (nx.t - now) / 60e3; H.push(`<button class="tile t-news row" data-q="news">${ringSVG(1 - Math.min(mins, 240) / 240, mins < 60 ? Math.max(0, Math.round(mins)) + 'm' : Math.round(mins / 60) + 'h', mins < 30 ? '#ef6f82' : mins < 120 ? '#e9c27a' : '#4fa3ff')}<div><small>📰 AGLI NEWS</small><b>${pkt(nx.t)}</b><span>${esc(nx.title.slice(0, 30))}</span>${ug ? `<span class="${ug[0]}">${ug[1]}</span>` : ''}</div></button>`); }
    else H.push(`<button class="tile t-news" data-q="news"><small>📰 NEWS</small><b>Koi bari nahi</b><span>aaj US ki bari news baqi nahi</span></button>`);
    if (on) { const tot = (on.close - on.open) * 60 || 1, left = on.minsToClose || 0, SD = sessData(), sk = SD.ny && SD.ny.w.live ? 'ny' : SD.ldn && SD.ldn.w.live ? 'ldn' : 'asia', sx = SD[sk]; H.push(`<button class="tile t-sess" data-q="sess"><small>🕐 SESSION · LIVE</small><b>${esc(on.name.replace(/ \(.*\)/, ''))}${sx && sx.s ? ` <i class="${sx.s.ch >= 0 ? 'good' : 'bad'}">${sx.s.ch >= 0 ? '+' : '−'}${pips(Math.abs(sx.s.ch))}p</i>` : ''}</b>${barHTML(1 - left / tot, '#3fcf9b')}${sx ? `<em class="lvh ${sx.cond[0][0]}">${esc(sx.cond[0][1])}</em>` : ''}<span>${Math.floor(left / 60)}h ${left % 60}m baqi${sx && sx.s ? ` · H ${fx(sx.s.h, 0)} L ${fx(sx.s.l, 0)}` : ''}</span></button>`); }
    else H.push(`<button class="tile t-sess" data-q="sess"><small>🕐 SESSION</small><b>Band</b><span>${esc(ss.activity.slice(0, 40))}</span></button>`);
    { const c = m && m.dxy ? m.dxy.ch4Pct : null; H.push(`<button class="tile t-dollar row" data-q="dollar"><i class="arrow ${c > 0.05 ? 'up' : c < -0.05 ? 'dn' : ''}">${c > 0.05 ? '▲' : c < -0.05 ? '▼' : '▬'}</i><div><small>💵 DOLLAR 4h</small><b>${isNum(c) ? `${c >= 0 ? '+' : ''}${fx(c, 2)}%` : '…'}</b><span class="${c > 0.05 ? 'bad' : c < -0.05 ? 'good' : ''}">${isNum(c) ? (c > 0.05 ? 'gold par dabao' : c < -0.05 ? 'gold ko sahara' : 'seedha') : 'data aa raha'}</span></div></button>`); }
    if (tr && isNum(px)) { const d = tr.side === 'BUY' ? 1 : -1, u = (exitPx(tr, px) - tr.entry) * d, sl = tr.effStop ?? tr.stop, toTp = isNum(tr.t1) ? Math.abs(tr.t1 - tr.entry) : 1, toSl = isNum(sl) ? Math.abs(tr.entry - sl) : 1, frac = u >= 0 ? u / toTp : u / toSl;
      H.push(`<button class="tile t-trade" data-q="trade"><small>📌 MERI ${tr.side} @ ${fx(tr.entry, dp)}</small><b class="${u >= 0 ? 'good' : 'bad'}">${u >= 0 ? '+' : '−'}$${fx(Math.abs(u), 2)} ≈ Rs ${Math.round(Math.abs(u) * ozOf(tr) * (tr.lots || 1) * acct().fx).toLocaleString()}</b><div class="pl"><i class="sl">SL</i><div class="plbar"><i style="${u >= 0 ? 'left:50%' : 'right:50%'};width:${Math.round(Math.min(1, Math.abs(frac)) * 50)}%;background:${u >= 0 ? '#3fcf9b' : '#ef6f82'}"></i></div><i class="tp">TP</i></div><span>${tr.advice ? esc(tr.advice.t.slice(0, 60)) : 'monitor on'}</span></button>`); }
    el.innerHTML = H.join('');
  }
  /* ---- V18 levels ladder: all levels, danger zones, tap a level for the reason ---- */
  const LV_WHY = {
    POH: ['Kal ka sab se upar wala bhaao', 'Pichle din ki chot. Yahan aksar bechne wale aate hain; saaf toot kar upar band ho to naya upar ka raasta. Test: is level ke paar "sweep" (thora nikal kar wapas) wali entry ghaate mein rahi — is liye iske ±$3 ko danger zone mana hai.'],
    POL: ['Kal ka sab se neeche wala bhaao', 'Pichle din ka farsh. Yahan aksar khareedne wale aate hain; neeche band ho to aur girawat. Sweep wali entry test mein ghaate mein — ±$3 danger zone.'],
    POC: ['Kal sab se zyada trade yahan hui', 'Volume ka markaz — price is ki taraf khinchti hai aur yahan atakti hai. Range ke din magnet, trend ke din support/resistance.'],
    VAH: ['Value area ka upar wala kinara', 'Kal ke 70% volume ka upar wala kinara. Upar band = tezi ka ishara; wapas andar aaye to POC ki taraf.'],
    VAL: ['Value area ka neeche wala kinara', 'Kal ke 70% volume ka neeche wala kinara. Neeche band = mandi ka ishara; wapas andar aaye to POC ki taraf.'],
    P: ['Pivot (kal ka average)', 'Din ka beech ka level. Upar = buyers ka din, neeche = sellers ka din.'],
    R1: ['Pehla resistance (pivot)', 'Kal ke high/low/close se nikla pehla rukawat level — aam din mein aksar yahan tak jata hai.'], R2: ['Doosra resistance', 'Mazboot tezi ke din ka target / rukawat.'], R3: ['Teesra resistance', 'Bohat tez din hi yahan tak jate hain — aksar yahan thakan.'], R4: ['Chautha resistance', 'Ghair-mamooli din ki had.'],
    S1: ['Pehla support (pivot)', 'Pehla sahara level — aam din mein aksar yahan tak aata hai.'], S2: ['Doosra support', 'Mazboot mandi ke din ka target / sahara.'], S3: ['Teesra support', 'Bohat tez girawat ke din hi yahan tak.'], S4: ['Chautha support', 'Ghair-mamooli din ki had.'],
    tPOC: ['Aaj ka volume markaz', 'Aaj abhi tak sab se zyada trade yahan — din ke andar magnet.'], RN: ['Round number', 'Gol number (jaise 3,800) — log yahan orders lagate hain, is liye yahan ruk-ruk kar chalti hai.']
  };
  function ladder(mk, px) {
    const lv = keyLevels(mk, px), dp = dpOf(st.sym), a1 = mk.ms.atr1h || 12, rows = []; // V27: only the 6 levels that matter
    lv.forEach(l => { l.short = l.k === 'RN' ? 'Round' : l.k; l.dist = l.p - px; });
    const near = lv.slice().sort((a, b) => b.p - a.p);
    // danger zones: level clusters (2+ within $4), POH/POL ±$3 (sweep zone), 24h extreme within 0.3×ATR1h
    const dz = [];
    for (let i = 0; i < near.length - 1; i++) { const a = near[i], b = near[i + 1]; if (a.p - b.p <= 4 && !(a.k === 'RN' && b.k === 'RN')) dz.push({ hi: a.p, lo: b.p, why: `${a.short} aur ${b.short} sirf $${fx(a.p - b.p, 1)} door — level ka jhurmat: price yahan phansti hai, dono taraf jhatke. Candle band hone tak entry nahi.` }); }
    near.filter(l => l.k === 'POH' || l.k === 'POL').forEach(l => dz.push({ hi: l.p + 3, lo: l.p - 3, why: `${l.short} ke ±$3 — "sweep" zone: price thora paar ja kar wapas aati hai (test mein yahan ki entry ghaate mein). Yahan entry nahi.` }));
    const nb = newsBlock(); if (nb) dz.push({ hi: px + a1, lo: px - a1, why: `NEWS window: ${nb} — spread aur jhatke. Abhi koi entry nahi.` });
    near.forEach(l => rows.push({ ...l, cls: l.p > px ? 'res' : 'sup' }));
    rows.push({ k: 'NOW', short: 'Abhi', n: 'Abhi ki qeemat', p: px, cls: 'now' });
    dz.forEach((z, i) => rows.push({ k: 'DZ', short: '⚠️ Danger', n: 'Danger zone', p: (z.hi + z.lo) / 2, hi: z.hi, lo: z.lo, why: z.why, cls: 'dz', i }));
    rows.sort((a, b) => b.p - a.p);
    // put the 2 above + now + 2 below first for the small tile
    const idx = rows.findIndex(r => r.k === 'NOW'); const mini = rows.slice(Math.max(0, idx - 2), idx + 3);
    mini.all = rows; return Object.assign(mini, { all: rows });
  }
  function touches(p) { const b = st.data && st.data.bars['15m']; if (!b) return 0; const off = st.offNow ? st.offNow.off : 0; return b.slice(-96).filter(x => x.l + off <= p + 1 && x.h + off >= p - 1).length; }
  function openLevels() {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), px = (curPrice(sym) || {}).price; if (!mk || !isNum(px)) return toast('Levels abhi ban rahe hain…');
    const rows = ladder(mk, px).all;
    const lh = levelHeadlines(mk, px), a1 = mk.ms.atr1h || 12, sv = mkStrength(mk);
    const html = `<div class="lvheads">${lh.map(x => `<div class="lvh big ${x[0]}"><b>${esc(x[1])}</b><small>${esc(x[2] || '')}</small></div>`).join('')}</div><p class="muted">🔴 Resistance (upar) · 🟢 Support (neeche) · ⚠️ Danger zone = yahan entry nahi · har line par tap karein → wajah</p><div class="ladder">${rows.map((r, i) => `<details class="lr ${r.cls}${r.cls !== 'now' && r.cls !== 'dz' && Math.abs(r.p - px) <= 0.3 * a1 ? ' near' : r.cls === 'dz' && px >= r.lo && px <= r.hi ? ' near' : ''}"><summary><span>${r.cls === 'dz' ? '⚠️' : r.cls === 'now' ? '➤' : r.cls === 'res' ? '🔴' : '🟢'} ${esc(r.cls === 'dz' ? 'Danger zone' : r.n)}</span><b>${r.cls === 'dz' ? `${fx(r.lo, dp)}–${fx(r.hi, dp)}` : fx(r.p, dp)}</b>${r.cls !== 'now' && r.cls !== 'dz' ? `<small>${r.p > px ? '+' : ''}${fx(r.p - px, 1)}</small>` : ''}</summary>${r.cls === 'dz' ? `<p>${esc(r.why)}</p>` : r.cls === 'now' ? `<p>Abhi ki qeemat. Upar ki laal lines rukawat, neeche ki hari lines sahara.</p>` : lvVerdict(r, px, mk)}</details>`).join('')}</div>`;
    openReader(null, `<div class="detail">${html}</div>`, '🧱 Saare levels — support, resistance, danger zones');
  }
  $('qStrip').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (!b) return; const q = b.dataset.q;
    if (q === 'sess-old') { const sn = sessNews({ minsToClose: 8 * 60 }); return openReader(null, `<div class="detail"><h3>🕐 Sessions (PKT)</h3>${sessionHTML(st.sym)}<h3>📰 Agle ghanton ki news</h3><p>${esc(sn).replace(/ \| /g, '<br>')}</p></div>`, '🕐 Sessions'); }
    if (q === 'news') return openNewsCenter();
    if (q === 'sig') return openAllSignals();
    if (q === 'mk') return openReader('mkPanel');
    if (q === 'dollar') { const mp = $('macroBox') && $('macroBox').closest('.panel'); return mp ? openReader(mp.id) : null; }
    if (q === 'trade' && st.myTrade) return openDetail(st.myTrade.sym, { kind: 'trade' }, '📌 Meri trade — poori detail');
    if (q === 'lv') return openLevels();
    if (q === 'sess') return openSessions(); });
  /* ---- dashboard designs: A cards · B tabs · C both metals ---- */
  let DASH = LS.get('dash', 'C'), TAB = 'now';
  const TABMAP = { now: ['homeCard', 'mkPanel'], sig: ['sigCol', 'qPanel'], news: ['newsCard'], more: null };
  function applyDash() {
    document.body.classList.remove('dash-A', 'dash-B', 'dash-C'); document.body.classList.add('dash-' + DASH);
    document.querySelectorAll('[data-dash]').forEach(b => b.classList.toggle('on', b.dataset.dash === DASH));
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === TAB));
    const want = TABMAP[TAB], kids = [...document.querySelectorAll('#v-overview > section, #v-overview > div')].filter(x => !['dashPick', 'dashTabs', 'duoCard'].includes(x.id));
    kids.forEach(x => { if (DASH === 'B' && (want ? want.includes(x.id) : !['homeCard', 'sigCol', 'qPanel', 'mkPanel', 'newsCard'].includes(x.id))) x.dataset.tabon = '1'; else delete x.dataset.tabon; });
    renderDuo(); renderNewsCard();
  }
  document.querySelectorAll('[data-dash]').forEach(b => b.addEventListener('click', () => { DASH = b.dataset.dash; LS.set('dash', DASH); applyDash(); }));
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { TAB = b.dataset.tab; applyDash(); window.scrollTo({ top: 0 }); }));
  function renderDuo() {
    if (DASH !== 'C') return;
    document.querySelectorAll('[data-duo]').forEach(el => { const sym = el.dataset.duo, mk = st.mk[sym], cp = curPrice(sym), dp = dpOf(sym), a = st.zoneAct[sym], q = st.sigs.find(x => x.sym === sym && sigStatus(x)[1] === 'act');
      el.className = 'duo-m m-' + sym + (st.sym === sym ? ' cur' : '');
      el.innerHTML = `<div class="duo-l"><span class="mtag m-${sym}">${MN(sym)}</span><div class="px">${cp && isNum(cp.price) ? fx(cp.price, dp) : '…'}</div><div class="rg ${mk && /UP|TEZI/.test(mk.ms.regime) ? 'good' : mk && /DOWN|MANDI/.test(mk.ms.regime) ? 'bad' : ''}">${mk ? esc(REG[mk.ms.regime][0]) : '—'}</div>${mk ? `<small>1 ghanta: ${fx(mk.ms.exp1h.lo, dp)}–${fx(mk.ms.exp1h.hi, dp)}</small><small>15 min: ${mk.ms.d15 >= 0 ? '+' : ''}${fx(mk.ms.d15, dp)}</small>` : ''}${q ? `<div class="act">⚡ ${q.side} signal ACTIVE</div>` : '<small>Koi active signal nahi</small>'}${st.patFlash && Date.now() - st.patFlash.t < 15 * 60e3 ? `<div class="patf blink">🕯️ ${PAT[st.patFlash.pat][0]} · ${MCN[st.patFlash.tf]}</div>` : ''}</div>${sym === 'XAU' ? miniCandles() : ''}`; });
  }
  document.querySelectorAll('[data-duo]').forEach(el => el.addEventListener('click', () => { const sym = el.dataset.duo, b = document.querySelector(`.metal[data-sym=${sym}]`); if (b && st.sym !== sym) b.click(); openDetail(sym, st.myTrade && st.myTrade.sym === sym ? { kind: 'trade' } : null, `📋 ${nmOf(sym)} — poori detail`); }));
  function renderNewsCard() {
    if (!(DASH === 'B' && TAB === 'news')) return; const now = Date.now(), cal = (N.state.calendar || []).filter(e => /High|Medium/.test(e.impact) && e.t > now - 6 * 3600e3 && e.t < now + 36 * 3600e3), hl = (N.state.headlines || []).slice(0, 8);
    $('newsCardBody').innerHTML = newsHTML(); return; $('newsCardBody').innerHTML = `<h3>Calendar (PKT)</h3><ul>${cal.map(e => `<li><b>${pkt(e.t)}</b> ${esc(e.title)}${e.impact === 'High' ? ' <b class="bad">BARI</b>' : ''}${e.forecast ? ` · forecast ${esc(e.forecast)}` : ''}${e.actual ? ` · <b>actual ${esc(e.actual)}</b>` : ''}<br><small>${esc(newsVerdict(e) || usdGuide(e.title))}</small></li>`).join('') || '<li>Koi bari news nahi</li>'}</ul><h3>Headlines</h3><ul>${hl.map(h => `<li>${h.t ? pkt(h.t) + ' · ' : ''}${esc(h.title)}</li>`).join('')}</ul>`;
  }
  /* ---- phone BACK button closes the top window / returns to the dashboard ---- */
  const OVL = ['reader', 'opp', 'take', 'tclose'];
  const topOpen = () => OVL.find(id => $(id) && $(id).classList.contains('show'));
  new MutationObserver(ms => ms.forEach(m => { const el = m.target, on = el.classList.contains('show'), was = (m.oldValue || '').split(' ').includes('show');
    if (on && !was) history.pushState({ mg: el.id }, '');
    if (!on && was && history.state && history.state.mg === el.id) { st.skipPop = true; history.back(); } }))
    && OVL.forEach(id => $(id) && new MutationObserver(ms => ms.forEach(m => { const el = m.target, on = el.classList.contains('show'), was = (m.oldValue || '').split(' ').includes('show');
      if (on && !was) history.pushState({ mg: el.id }, '');
      if (!on && was && history.state && history.state.mg === el.id) { st.skipPop = true; history.back(); } })).observe($(id), { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));
  const navPlain = nav; nav = v => { const from = st.view; navPlain(v); if (v !== 'overview' && from === 'overview') history.pushState({ mg: 'page' }, ''); if (v === 'inbox') renderInbox(); };
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { if (b.dataset.view === 'inbox') renderInbox(); }));
  $('menuBtn').addEventListener('click', () => { if ($('side').classList.contains('open')) history.pushState({ mg: 'side' }, ''); });
  window.addEventListener('popstate', () => {
    if (st.skipPop) { st.skipPop = false; return; }
    const o = topOpen(); if (o) { if (o === 'opp') alarmStop(); if (o === 'reader') closeReader(); else $(o).classList.remove('show'); return; }
    if ($('side').classList.contains('open')) { $('side').classList.remove('open'); return; }
    if (st.view !== 'overview') navPlain('overview');
  });
  /* ---- inbox page ---- */
  let ibf = 'all';
  function renderInbox() {
    const el = $('inboxList'); if (!el) return; const xs = st.inbox.filter(x => ibf === 'all' || (ibf === 'loud' ? x.lvl !== 'soft' : x.sym === ibf));
    el.innerHTML = xs.length ? xs.slice(0, 120).map(x => `<div class="ib ${x.lvl}${x.read ? '' : ' unread'}"><small>${pkt(x.t)} · ${x.sym ? MN(x.sym) : ''} ${x.lvl === 'loud' ? '· ZAROORI' : ''}</small><b>${esc(x.title)}</b><p>${esc(x.body)}</p></div>`).join('') : '<p class="hint">Koi alert nahi.</p>';
    setTimeout(() => { st.inbox.forEach(x => x.read = true); LS.set('inbox', st.inbox); renderInboxBadge(); }, 1500);
  }
  document.querySelectorAll('[data-ibf]').forEach(b => b.addEventListener('click', () => { ibf = b.dataset.ibf; document.querySelectorAll('[data-ibf]').forEach(x => x.classList.toggle('on', x === b)); renderInbox(); }));
  $('inboxRead').addEventListener('click', () => { st.inbox.forEach(x => x.read = true); LS.set('inbox', st.inbox); renderInbox(); renderInboxBadge(); });
  $('inboxClear').addEventListener('click', () => { st.inbox = []; LS.set('inbox', []); renderInbox(); renderInboxBadge(); });
  /* ---- MT5 screenshot → entry / SL / TP + PMEX calibration (uses the AI key) ---- */
  async function readShot(file) {
    const data = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => { const s = String(rd.result); ok(s.slice(s.indexOf(',') + 1)); }; rd.onerror = no; rd.readAsDataURL(file); });
    const q = 'This is a MetaTrader 5 screenshot from PMEX (gold GO1OZ or silver). Read ONLY numbers that are visible. Reply with ONLY one JSON object, no other text: {"metal":"XAU" or "XAG" or null,"side":"BUY" or "SELL" or null,"entry":number or null,"sl":number or null,"tp":number or null,"bid":number or null,"ask":number or null,"current":number or null,"lots":number or null}. bid = SELL (red) quote, ask = BUY (blue) quote; current = the current price shown on the open position. Use null for anything not visible.';
    const r = await aiCall([{ role: 'user', text: q, img: { type: file.type || 'image/png', data } }]);
    const m = r.text.match(/\{[\s\S]*\}/); if (!m) throw new Error('Screenshot se numbers nahi parhe ja sake'); return JSON.parse(m[0]);
  }
  async function rawPrice(sym) { if (st.data && st.sym === sym && st.data.provider === 'binance') return st.data.price; const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${sym === 'XAU' ? 'XAUUSDT' : 'XAGUSDT'}`); const j = await r.json(); return +j.price; }
  async function calibrateFromShot(sym, j, side) {
    let bid = j.bid; const m = st.pmex[sym], spread = isNum(j.ask) && isNum(j.bid) ? j.ask - j.bid : m && isNum(m.spread) ? m.spread : null;
    if (!isNum(bid) && isNum(j.current)) bid = side === 'SELL' ? (isNum(spread) ? j.current - spread : j.current) : j.current; // a SELL position shows the BUY (ask) price
    if (!isNum(bid)) return null; const raw = await rawPrice(sym); if (!(raw > 0)) return null; const off = bid - raw;
    if (Math.abs(off) / raw > 0.05) return null; st.pmex[sym] = { off, t: Date.now(), spread }; LS.set('pmex', st.pmex); st.calWarn = 0; analyzeNow(); return off;
  }
  $('tkShot').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('tkShotInfo').textContent = '⏳ Screenshot parh raha hoon…';
    try { const j = await readShot(f), sym = j.metal || $('tkSym').value, side = j.side || $('tkSide').value; $('tkSym').value = sym; $('tkSide').value = side;
      if (isNum(j.entry)) $('tkEntry').value = j.entry; if (isNum(j.sl)) $('tkStop').value = j.sl; if (isNum(j.tp)) { $('tkT1').value = j.tp; $('tkT2').value = ''; } /* V15: MT5 TP = TP1 (it was put in TP2 → app TP1 was beyond the real TP) */ for (const id of ['tkEntry', 'tkStop', 'tkT1']) $(id).classList.add('chk'); if (isNum(j.lots)) $('tkLots').value = j.lots;
      const off = await calibrateFromShot(sym, j, side);
      $('tkShotInfo').innerHTML = `✅ Parh liya: ${esc(MN(sym))} ${esc(side)} · entry ${j.entry ?? '—'} · SL ${j.sl ?? '—'} · TP ${j.tp ?? '—'}${isNum(off) ? ` · PMEX calibrate ho gaya (offset ${off >= 0 ? '+' : ''}${fx(off, dpOf(sym))})` : ''}. <br><b>⚠️ Peele dabbon ke numbers MT5 se mila lein</b> — entry wohi likhein jo MT5 ki position mein hai (#ticket wali line), TP wohi jo MT5 mein laga hai.${!isNum(j.sl) ? ' ⚠️ SL nazar nahi aaya — khud likhein.' : ''}`; }
    catch (er) { $('tkShotInfo').textContent = '❌ ' + er.message; } });
  $('tbShot').addEventListener('click', () => $('tbShotIn').click());
  $('tbShotIn').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; const tr = st.myTrade; if (!f || !tr) return; toast('⏳ Screenshot parh raha hoon…');
    try { const j = await readShot(f), dp = dpOf(tr.sym), ch = [];
      if (isNum(j.entry) && Math.abs(j.entry - tr.entry) > 1e-9) { ch.push(`entry ${fx(tr.entry, dp)} → ${fx(j.entry, dp)}`); tr.entry = j.entry; }
      if (isNum(j.sl) && Math.abs(j.sl - tr.stop) > 1e-9) { ch.push(`SL ${fx(tr.stop, dp)} → ${fx(j.sl, dp)}`); tr.stop = j.sl; tr.origStop = tr.origStop || j.sl; }
      if (isNum(j.tp) && Math.abs(j.tp - (tr.t2 || 0)) > 1e-9) { ch.push(`TP ${fx(tr.t2 || 0, dp)} → ${fx(j.tp, dp)}`); tr.t2 = j.tp; }
      if (isNum(j.lots)) tr.lots = j.lots; const off = await calibrateFromShot(tr.sym, j, tr.side); LS.set('mytrade', tr);
      const d = tr.side === 'BUY' ? 1 : -1, adv = [], k = kOf(tr.sym);
      if (isNum(j.sl) && Math.abs(tr.entry - tr.stop) > 16 * k * (tr.sym === 'XAU' ? 1 : 1)) adv.push(`SL entry se ${usd(tr.sym, Math.abs(tr.entry - tr.stop))} door hai — app ke plan (max ~$14) se zyada; loss bara ho sakta hai.`);
      if (!isNum(j.sl)) adv.push('Screenshot mein SL nazar nahi aaya — MT5 mein SL zaroor lagayein.');
      if (tr.t1 && tr.t2 && (tr.t2 - tr.t1) * d < 0) adv.push('TP, TP1 se pehle hai — TP ko TP1 ke baad rakhein ya TP1 hata dein.');
      tradeAlert(adv.length ? 'warn' : 'good', 'Screenshot se trade update', `${ch.length ? ch.join(' · ') : 'Numbers wahi hain'}${isNum(off) ? ` · PMEX calibrate (offset ${off >= 0 ? '+' : ''}${fx(off, dp)})` : ''}`, adv);
    } catch (er) { toast('❌ ' + esc(er.message)); } });
  $('tkSym').addEventListener('change', () => { $('tkOz').value = ozDef($('tkSym').value); });
  /* ---- calibration lost → tell the user at once ---- */
  function calibWatch() {
    if (!st.pmMode || !st.data || st.data.provider !== 'binance') return; const sym = st.sym, o = activeOffset(sym), now = Date.now(), src = o ? (/manual/.test(o.src) ? 'manual' : 'auto') : 'none', prev = (st.calSrc || {})[sym];
    st.calSrc = { ...(st.calSrc || {}), [sym]: src };
    if (prev && prev !== src && src !== 'manual' && now - (st.calWarn || 0) > 30 * 60e3) { st.calWarn = now;
      marketSoft(sym, `⚠️ ${nmOf(sym)}: PMEX calibration hat gayi`, src === 'none' ? 'Is waqt app BINANCE ki qeemat dikha rahi hai, PMEX ki nahi. Entry/TP/SL MT5 se mukhtalif honge. Trade card ya Dashboard par 📷 MT5 screenshot dein, ya PMEX panel mein SELL price likhein.' : 'Manual calibration purani ho gayi (36 h). Ab andaze wala (auto) offset chal raha hai — MT5 se thoda farq ho sakta hai. 📷 screenshot ya SELL price se dobara calibrate karein.', 'calib-' + sym, 'alert'); }
  }

  /* ---------------- scheduler ---------------- */
  /* ================= V11: MARKET NARRATOR + TREND-ZONE SCALPS + SESSIONS + NEWS IMPACT ================= */
  st.mk = {}; st.mkReg = {}; st.mkBreak = {}; st.zoneAct = LS.get('zact', {}); const zCool = LS.get('zcool', {}), zSeen = new Set(LS.get('zseen', []));
  const kOf = sym => sym === 'XAU' ? 1 : 0.012; // $1 on gold ≈ $0.012 on silver (same % move)
  const usd = (sym, v) => sym === 'XAU' ? `$${fx(v, 0)}` : `$${fx(v, 2)}`;
  const REG = { TREND_UP: ['TREND ▲', 'g', 'Market ka rujhaan UPAR hai (tezi) — 1 ghante ke averages ke upar'], TREND_DOWN: ['TREND ▼', 'r', 'Market ka rujhaan NEECHE hai (mandi) — 1 ghante ke averages ke neeche'],
    RANGE: ['CONSOLIDATION ↔', 'a', 'Market range mein hai (consolidation) — upar neeche ghoom rahi hai, breakout ka intezar'], BREAKOUT_UP: ['BREAKOUT ▲', 'g', 'BREAKOUT UPAR — range toot gayi'], BREAKOUT_DOWN: ['BREAKOUT ▼', 'r', 'BREAKDOWN NEECHE — range toot gayi'],
    TEZI: ['TEZI ⚡▲', 'g', 'TEZI — tez khareedari, price tezi se upar'], MANDI: ['MANDI ⚡▼', 'r', 'MANDI — tez farokht, price tezi se neeche'] };
  const LOUD_REG = new Set(['BREAKOUT_UP', 'BREAKOUT_DOWN', 'TEZI', 'MANDI']);
  /* V20 ONE ACTIVE COPY: 10 Dec export showed every alert twice, one copy with a frozen price (two app copies writing the same storage).
     The copy with the freshest heartbeat is the leader; others stay quiet (no alerts, signals or records). Key is not synced to the cloud. */
  const IID = Math.random().toString(36).slice(2);
  function leaderBeat() { const now = Date.now(); let L = null; try { L = JSON.parse(localStorage.getItem('mgLeader') || 'null'); } catch { }
    const fresh = st.data && st.data.priceTime && now - st.data.priceTime < 30e3;
    if (!L || L.id === IID || now - L.t > 20e3 || (fresh && !L.fresh)) { try { localStorage.setItem('mgLeader', JSON.stringify({ id: IID, t: now, fresh: !!fresh })); } catch { } st.leader = true; }
    else st.leader = false; return st.leader; }
  st.leader = true; setInterval(leaderBeat, 5000); leaderBeat();
  const recentTxt = new Map();
  function dupe(text) { const k = String(text).slice(0, 90), now = Date.now(), t = recentTxt.get(k); recentTxt.set(k, now); if (recentTxt.size > 300) recentTxt.clear(); return t && now - t < 90e3; }
  function mkLog(sym, type, dir, sev, text) { if (!st.leader || dupe(type + text)) return; const item = { key: `${type}:${sym}:${Date.now()}`, type, dir, sev, tf: 'MARKET', t: Date.now(), at: Date.now(), sym, text, price: (curPrice(sym) || {}).price }; st.log.unshift(item); st.log = st.log.slice(0, 300); LS.set('log', st.log); renderFeed(); return item; }
  function marketAlarm(sym, dir, title, body, tag) { if (!st.leader) return; // LOUD: melody ~10 s + vibration + sticky notification + voice
    mkLog(sym, 'MARKET', dir, 3, `${title} — ${body}`); inboxAdd('loud', sym, title, body); toast(`<b>${esc(title)}</b><br>${esc(body)}`);
    if (st.sound && audio) { melody(dir); setTimeout(() => melody(dir), 1800); setTimeout(() => melody(dir), 3600); setTimeout(() => melody(dir), 7000); }
    if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate([400, 150, 400, 150, 400]);
    if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body, icon: 'icon-192.png', tag: tag || 'mk-' + sym, requireInteraction: true, renotify: true }); } catch { } }
    if (st.voice && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(title));
  }
  const QUIET_RE = /🕯️|halaat badle|15 min mein (BAND|SHURU)|Volume burst|order-flow/i; // V27: log only — kept in Alerts, no toast/notification
  function marketSoft(sym, title, body, tag, lvl) { if (!st.leader) return; if (QUIET_RE.test(title)) return mkLog(sym, 'MARKET', 0, 1, `${title} — ${body}`);
    if (/calibration hat gayi/.test(title)) { const k = 'calW' + new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10); if (LS.get(k, 0)) return mkLog(sym, 'MARKET', 0, 1, `${title} — ${body}`); LS.set(k, 1); } mkLog(sym, 'MARKET', 0, 2, `${title} — ${body}`); inboxAdd(lvl || 'soft', sym, title, body); toast(`<b>${esc(title)}</b><br>${esc(body)}`); if (st.sound) tone(0, 2); if (st.notify && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body, icon: 'icon-192.png', tag: tag || 'mks-' + sym, data: { level: lvl || 'soft' } }); } catch { } } }
  const zTxt = (c, dp) => c ? `${fx(c.lo, dp)}${c.hi - c.lo > 0.01 ? '–' + fx(c.hi, dp) : ''} (${c.names.join('/')})` : '—';
  function planLines(sym, sc, ms) { // short broker-style plan text
    if (!sc) return []; const dp = dpOf(sym), out = [];
    for (const x of sc.list) { if (!x.zone) continue; out.push(`${x.prefer ? '⭐ ' : ''}${x.text} → SL ${fx(x.sl, dp)}${isNum(x.t1) ? `, T1 ${fx(x.t1, dp)}` : ''}${isNum(x.t2) ? `, T2 ${fx(x.t2, dp)}` : ''}`); }
    return out;
  }
  function runNarrator(sym, sb, price) {
    const now = Date.now(); let map, ms, sc, z;
    try { map = E.levelMap({ sym, bars5: sb['5m'], now, price }); ms = E.marketState({ sym, bars5: sb['5m'], bars15: sb['15m'], bars1h: sb['1h'], now, price }); sc = E.scenarios(map, ms, sym); z = map && ms ? E.zoneScalp({ sym, bars5: sb['5m'], map, ms, now }) : null; } catch (e) { console.warn(e); return; }
    if (!ms) return; st.mk[sym] = { map, ms, sc, at: now, price, b5: sb['5m'] };
    const open = D.spotMarketOpen();
    if (open) { regimeAlert(sym, ms, sc); levelBreak(sym, sc, ms, price); }
    // V21: zone scalp popups/list removed — re-test on real traded volume (Binance 76 days) gave 32% @ +$10; no order-flow filter fixed it.
    // if (z && open) zoneSignal(sym, z, price, ms);
    zoneValidity(sym, price);
    try { bigWatch(sym, sb, price, ms, map); } catch (e) { console.warn('big', e); }
    try { scalpWatch(sym, sb, price); } catch (e) { console.warn('sc15', e); }
    try { T.evaluate(sym, sb['5m'], 'zone'); T.evaluate(sym, sb['5m'], 'zone-info'); T.evaluate(sym, sb['5m'], 'big'); } catch { }
  }
  function regimeAlert(sym, ms, sc) {
    const R = st.mkReg[sym] || (st.mkReg[sym] = { cur: null, cand: null, candT: 0, last: {} }), now = Date.now(), nm = nmOf(sym), dp = dpOf(sym);
    if (R.cur === null) { R.cur = ms.regime; return; } // first reading: silent
    if (ms.regime === R.cur) { R.cand = null; return; }
    if (R.cand !== ms.regime) { R.cand = ms.regime; R.candT = now; }
    const fast = LOUD_REG.has(ms.regime); if (!fast && now - R.candT < 4 * 60e3) return; // calm changes must hold 4 min (no flip-flop spam)
    const was = R.cur; R.cur = ms.regime; R.cand = null; const lab = REG[ms.regime];
    if (fast) {
      const d = /UP|TEZI/.test(ms.regime) ? 1 : -1, ck = ms.regime; if (R.last[ck] && now - R.last[ck] < 45 * 60e3) return; R.last[ck] = now;
      const nxt = sc && (d > 0 ? sc.R : sc.S), body = `${ms.txt}. ${nxt ? `Agla ${d > 0 ? 'resistance' : 'support'}: ${zTxt(nxt, dp)}. ` : ''}Chase na karein — test kiya: level tootne par foran entry ghaate mein rahi; pehle retest / pullback ka intezar, ya trend ke saath zone scalp ka popup.`;
      if (st.bigAlarmT && now - st.bigAlarmT < 15 * 60e3) { mkLog(sym, 'MARKET', d, 2, `${nm}: ${lab[0]} — ${body}`); return; } // V18: same move already announced
      marketSoft(sym, `${nm}: ${lab[0]} — ${lab[2]} (halat, signal nahi)`, body, 'mkreg-' + sym, 'alert');
    } else {
      if (R.last.soft && now - R.last.soft < 20 * 60e3) return; R.last.soft = now;
      marketSoft(sym, `${nm}: halaat badle → ${lab[0]}`, `${REG[was] ? REG[was][0] + ' se ' : ''}${lab[2]}. ${ms.txt}. Agle 1 ghante ki aam range ${fx(ms.exp1h.lo, dp)}–${fx(ms.exp1h.hi, dp)}.`);
    }
  }
  function levelBreak(sym, sc, ms, price) { // plan refresh when a key zone breaks
    const B = st.mkBreak[sym] || (st.mkBreak[sym] = { R: null, S: null, t: {} }), dp = dpOf(sym), buf = 2 * kOf(sym), now = Date.now(), nm = nmOf(sym);
    const chk = (z, up) => { if (!z) return; const broke = up ? price > z.hi + buf : price < z.lo - buf; if (!broke) return; const k = (up ? 'R' : 'S') + fx(z.mid, dp); if (B.t[k] && now - B.t[k] < 60 * 60e3) return; B.t[k] = now;
      marketSoft(sym, `${nm}: ${up ? 'resistance' : 'support'} ${zTxt(z, dp)} TOOT GAYA ${up ? '▲' : '▼'}`, `Ab ye ${up ? 'support' : 'resistance'} ban sakta hai. Naya plan: ${planLines(sym, sc, ms).slice(0, 2).join(' | ') || '—'}`, 'mkbrk-' + sym); };
    chk(B.R, true); chk(B.S, false); if (sc) { B.R = sc.R || null; B.S = sc.S || null; }
  }
  function zoneSignal(sym, z, price, ms) {
    if (zSeen.has(z.key)) return; zSeen.add(z.key); LS.set('zseen', [...zSeen].slice(-200));
    const now = Date.now(), nm = nmOf(sym), dp = dpOf(sym), k = kOf(sym), d = z.dir;
    if (now > z.validUntil) return;
    const moved = (price - z.entry) * d; if (moved > z.validMove) { mkLog(sym, 'ZONE_INFO', d, 1, `${z.side} zone signal at ${z.level.n} — missed, price already ${usd(sym, moved)} away`); return; }
    const ck = sym + z.level.k + z.side; if (zCool[ck] && now - zCool[ck] < 30 * 60e3) { mkLog(sym, 'ZONE_INFO', d, 1, `Repeat ${z.side} rejection at ${z.level.n} within 30 min (same opportunity, no new popup)`); return; }
    if (!z.tested) { const why = sym === 'XAG' ? 'silver par ye setup test mein ghaate mein raha' : !z.withTrend ? 'trend ke KHILAF (test mein ghaata)' : z.late ? `LATE entry — price pehle hi 2 ghante ke ${z.dir > 0 ? 'low' : 'high'} se ${usd(sym, z.ext)} door (test: 4/4 loss)` : `wick ${usd(sym, z.pen)} level ke paar — deep sweep (test: 42%, ghaata)`; mkLog(sym, 'ZONE_INFO', d, 1, `${z.side} rejection at ${z.level.n} ${fx(z.level.p, dp)} — ${why}; information only`); st.zoneAct[sym + '_weak'] = { ...z, at: now, whyWeak: why }; try { const e = price, sl = e - d * z.sl; T.add({ id: 'ZI:' + z.key, kind: 'zone-info', setup: 'INFO-' + z.level.k, sym, side: z.side, t: now, price, entry: e, stop: sl, t1: e + d * 10 * k, t2: e + d * 15 * k, rr: 10 * k / z.sl, pWin: null, source: 'info', why, ctx: sigCtx(sym) }); } catch { } return; }
    zCool[ck] = now; LS.set('zcool', zCool);
    const entry = price, stop = entry - d * z.sl, t1 = entry + d * 10 * k, t2 = entry + d * 15 * k, nx = z.next, ground = ms.trend === d && (ms.burst === d || (ms.breakout && ms.breakout.dir === d) || Math.abs(ms.slope) > 0.3), t3 = nx && (nx.p - entry) * d > 18 * k ? nx.p - d * 1 * k : entry + d * 20 * k;
    const act = { ...z, entry, stop, t1, t2, t3, ground, at: now, status: 'active' }; st.zoneAct[sym] = act; LS.set('zact', st.zoneAct);
    T.add({ id: 'Z:' + z.key, kind: 'zone', setup: 'ZONE-' + z.level.k, sym, side: z.side, t: now, price, entry, stop, t1, t2, rr: 10 * k / z.sl, pWin: E.Z_STATS.withTrend.t10, source: 'live', ctx: sigCtx(sym) });
    dayEvent('SIGNAL', sym, z.side, `⚡ Zone scalp ${z.side} ${nm} @ ${z.level.k} · entry ${fx(entry, dp)} SL ${fx(stop, dp)} T1 ${fx(t1, dp)} T2 ${fx(t2, dp)}`, 'ZS:' + z.key);
    const nb = newsBlock(now, 20), S = E.Z_STATS.withTrend;
    const reasons = [`📍 ENTRY: ${fx(entry, dp)} (behtar: ${fx(z.zoneLo, dp)}–${fx(z.zoneHi, dp)} ke beech). Agar price ${fx(entry + d * z.validMove, dp)} ${d > 0 ? 'se upar' : 'se neeche'} nikal jaye ya ${pkt(z.validUntil)} PKT guzar jaye → SKIP, peechay mat bhaagein.`, `🛡️ +$${fx(z.be, 0)} profit par stop ko entry ${d > 0 ? '+' : '−'}$0.5 par le jayein (test: poora stop lagne wali trades 56% → 44%).`, ...z.why, `Validity: ${pkt(z.validUntil)} PKT tak (15 min) aur jab tak price entry se ${usd(sym, z.validMove)} se zyada aage na nikal jaye.`,
      `Targets: T1 +${usd(sym, 10 * k)} (yahan 50% band, stop entry par) → T2 +${usd(sym, 15 * k)}.${ground ? ` Ground bana hua hai (trend + momentum) → T3 ${fx(t3, dp)} tak extend ho sakta hai — app TP1 par batayegi.` : ' Momentum kam hai — T2 par poora band karein.'}`,
      `Tested (${S.period}, real COMEX 5-min data, ${S.n} trades, spread shamil): +$10 pehle ${fx(S.t10 * 100, 0)}% · +$15 pehle ${fx(S.t15 * 100, 0)}% (avg +${fx(S.avgR15, 2)}R). Har doosri trade stop bhi ho sakti hai — stop zaroor lagayein.`,
      riskLine(sym, z.sl)];
    if (nb) reasons.unshift(`⚠️ NEWS: ${nb} — 20 min ke andar, spike / spread ka khatra. Size kam ya skip.`);
    const okZ = sigAdd({ key: 'Z:' + z.key, sigKey: 'Z:' + z.key, sym, kind: 'zone', pWin: S.t10, validMove: z.validMove, kindTxt: `⚡ SCALP @ ${z.level.k}`, side: z.side, entry, stop, t1, t2, validUntil: z.validUntil, timeStop: 90, plan: { title: `⚡ SCALP ${z.side} ${nm} — ${z.level.n}`, side: z.side, entry, stop, t1, t2, reasons, pWin: S.t10, rr: 10 * k / z.sl, ev: 0.06, sigKey: 'Z:' + z.key, timeStop: 90, badge: `✅ TESTED: ${fx(S.t10 * 100, 0)}% @ +$10 · ${fx(S.t15 * 100, 0)}% @ +$15`, good: true, trigger: `5-min rejection at ${fx(z.level.p, dp)}`, sub: `valid till ${pkt(z.validUntil)}` } });
    const tr = st.myTrade; // V11.2: an open trade never blocks a tested signal — it only adds a note
    if (tr) reasons.unshift(tr.sym === sym && tr.side !== z.side ? `⚠️ Aap ki ${tr.side} ${nmOf(tr.sym)} khuli hai aur ye signal ULTA hai — pehle us trade ko band karne ka sochein.` : `ℹ️ Aap ki ${tr.side} ${nmOf(tr.sym)} trade pehle se khuli hai — ye naya, alag mauqa hai. Dono ka kul risk dekh kar faisla karein (app ek waqt mein ek trade monitor karti hai).`);
    if (okZ) showOpp({ dp, price, plan: { validUntil: z.validUntil, zone: { lo: z.zoneLo, hi: z.zoneHi }, title: `⚡ SCALP ${z.side === 'BUY' ? '▲ BUY' : '▼ SELL'} ${nm} — ${z.level.n}`, trigger: `5-min rejection at ${fx(z.level.p, dp)}, trend ke saath`, sub: `Entry ${fx(entry, dp)} · SL ${usd(sym, z.sl)} · T1 +${usd(sym, 10 * k)} · T2 +${usd(sym, 15 * k)} · +$8 par stop entry · valid till ${pkt(z.validUntil)}`, badge: `✅ TESTED: ${fx(S.t10 * 100, 0)}% @ +$10 · ${fx(S.t15 * 100, 0)}% @ +$15`, good: true, side: z.side, entry, stop, t1, t2, reasons, pWin: S.t10, rr: 10 * k / z.sl, ev: 0.06, sigKey: 'Z:' + z.key, timeStop: 90 } }, sym, false, 'zone');
  }
  function zoneValidity(sym, price) {
    const a = st.zoneAct[sym]; if (!a || a.status !== 'active') return; const now = Date.now(), d = a.dir, nm = nmOf(sym), dp = dpOf(sym); let why = null;
    if ((price - a.stop) * d <= 0) why = `stop ${fx(a.stop, dp)} lag gaya`; else if ((price - a.t1) * d >= 0) why = `T1 ${fx(a.t1, dp)} pahunch gaya ✅`; else if (now > a.validUntil) why = 'waqt khatam (20 min)'; else if ((price - a.entry) * d > a.validMove) why = `price entry se ${usd(sym, (price - a.entry) * d)} aage nikal gayi — ab entry late hai`;
    if (!why) return; a.status = 'done'; a.endWhy = why; a.endT = now; LS.set('zact', st.zoneAct);
    if (!(st.myTrade && st.myTrade.sigKey === 'Z:' + a.key)) { mkLog(sym, 'ZONE_INFO', d, 1, `${a.side} zone signal ${nm} closed: ${why}`); if ($('opp').classList.contains('show') && st.oppPlan && st.oppPlan.sigKey === 'Z:' + a.key) { alarmStop(); $('opp').classList.remove('show'); toast(`⌛ ${nm} ${a.side} scalp ab valid nahi: ${esc(why)}`); } }
  }
  /* ---- V14 BIG MOVE: (1) early alarm from the live price, (2) tested pullback trade after the 5-min candle closes ---- */
  st.big = LS.get('big', null); const bigLast = {};
  function bigWatch(sym, sb, price, ms, map) {
    if (sym !== 'XAU' || !isNum(price) || !D.spotMarketOpen()) return; const now = Date.now(), dp = 2, S = E.BIG_STATS, b1 = sb['1m'] || [], b5 = sb['5m'] || [];
    const pAt = mins => { const t = Math.floor((now - mins * 60e3) / 60e3) * 60e3, b = b1.find(x => x.t === t); return b ? b.o : null; };
    const p5 = pAt(5), p15 = pAt(15), m5 = isNum(p5) ? price - p5 : 0, m15 = isNum(p15) ? price - p15 : 0;
    const fast = Math.abs(m5) >= 12 ? [m5, 5] : Math.abs(m15) >= 15 ? [m15, 15] : null;
    if (fast) { const d = Math.sign(fast[0]); if (!bigLast[d] || now - bigLast[d] > 30 * 60e3) { bigLast[d] = now;
      const nx = map ? map.levels.filter(l => (l.p - price) * d > 3).sort((a, b) => (a.p - b.p) * d)[0] : null, op = st.myTrade;
      st.bigAlarmT = now; marketAlarm(sym, d, `🚨 GOLD BARA MOVE ${d > 0 ? '▲ UPAR' : '▼ NEECHE'} — ${d > 0 ? '+' : '−'}$${fx(Math.abs(fast[0]), 0)} in ${fast[1]} min`,
        `Abhi ${fx(price, dp)}. Peechay mat bhaagein (test: move ke peeche foran entry har dafa ghaate mein). 5-min candle band hone par app PULLBACK ka plan degi: limit entry, stop aur target ke saath.${nx ? ` Agla level: ${nx.n} ${fx(nx.p, dp)}.` : ''}${op ? ` ⚠️ Aap ki ${op.side} trade khuli hai — ${(op.side === 'BUY' ? 1 : -1) === d ? 'move aap ke haq mein, stop entry par le jayein' : 'move aap ke KHILAF hai, stop check karein / band karne ka sochein'}.` : ''}`, 'big-' + d);
      dayEvent('SIGNAL', sym, d > 0 ? 'BUY' : 'SELL', `🚨 Bara move ${d > 0 ? '+' : '−'}$${fx(Math.abs(fast[0]), 0)} in ${fast[1]} min @ ${fx(price, dp)}`, 'BIGA:' + Math.floor(now / 60e3)); } }
    const B = st.big;
    if (B && (B.status === 'pending' || B.status === 'active')) { bigFollow(B, price, now, b5); return; }
    if (B && B.blockUntil && now < B.blockUntil) return; // V21: after a cancel, no new big signal until 30 min after the old impulse (as tested; re-anchoring tested worse)
    const z = E.bigMove({ sym, bars5: b5, now }); if (!z || zSeen.has(z.key)) return; zSeen.add(z.key); LS.set('zseen', [...zSeen].slice(-200));
    if ((price - z.entry) * z.dir <= 0) return; // already back at the entry before the popup — not the tested order
    st.big = { ...z, status: 'pending', at: now }; LS.set('big', st.big);
    const d = z.dir, side = z.side, nb = newsBlock(now, 20), wT = !!ms && ms.trend === d, SS = wT ? S.withTrend : S.against;
    T.add({ id: 'B:' + z.key, kind: 'big', setup: 'BIG-PULLBACK', sym, side, t: now, price, entry: z.entry, stop: z.stop, t1: z.tp, t2: z.tp, rr: 1, pWin: S.win, immediate: false, source: 'live', ctx: sigCtx(sym) });
    dayEvent('SIGNAL', sym, side, `🚀 Big move ${side} pullback plan · LIMIT ${fx(z.entry, dp)} SL ${fx(z.stop, dp)} TP ${fx(z.tp, dp)}`, 'BIG:' + z.key);
    const reasons = [`📍 LIMIT ENTRY: ${fx(z.entry, dp)} (zone ${fx(z.zoneLo, dp)}–${fx(z.zoneHi, dp)}). Abhi entry NA lein — MT5 mein ${side} LIMIT order lagayein, ya price wahan aaye to app dobara bajegi.`,
      `🛑 SL ${fx(z.stop, dp)} ($${fx(z.sl, 1)}) · 🎯 TP ${fx(z.tp, dp)} (+$${fx(z.sl, 1)}, 1:1). ${pkt(z.validUntil)} PKT tak fill na ho to order cancel. Fill se PEHLE koi 5-min candle ${fx(z.ext, dp)} ke ${z.dir > 0 ? 'upar' : 'neeche'} band ho jaye to bhi CANCEL (app batayegi). Fill ke baad max ${S.holdH} ghante.`,
      `Kya hua: 15 min mein ${z.move >= 0 ? '+' : '−'}$${fx(Math.abs(z.move), 1)} — move ${fx(z.start, dp)} se ${fx(z.ext, dp)} tak ($${fx(z.size, 1)}). Aadha wapas aane (50%) par move ki taraf entry; stop 80% wapsi par.`,
      `✅ TESTED (${S.period}, real COMEX 5-min data, spread shamil): kul ${S.n} trades, ${fx(S.win * 100, 0)}% target pehle (+${fx(S.avgR, 2)}R). Ye move 1h trend ${wT ? `KE SAATH hai → is qisam ki ${SS.n} trades mein ${fx(SS.win * 100, 0)}% ✅` : `ke KHILAF hai → is qisam ki ${SS.n} trades mein ${fx(SS.win * 100, 0)}% ✅`}. Stop zaroor lagayein.`,
      ms ? `Market: ${ms.txt}` : '', riskLine(sym, z.sl)].filter(Boolean);
    if (nb) reasons.unshift(`⚠️ NEWS: ${nb} — spike / spread ka khatra. Size kam ya skip.`);
    const title = `🚀 BIG MOVE ${side === 'BUY' ? '▲ BUY' : '▼ SELL'} GOLD — pullback par entry`;
    const okB = sigAdd({ key: 'B:' + z.key, sigKey: 'B:' + z.key, sym, kind: 'big', pWin: SS.win, limit: true, kindTxt: '🚀 BIG MOVE', side, entry: z.entry, stop: z.stop, t1: z.tp, t2: z.tp, validUntil: z.validUntil, timeStop: S.holdH * 60, plan: { title, side, entry: z.entry, stop: z.stop, t1: z.tp, t2: null, reasons, pWin: SS.win, rr: 1, ev: SS.avgR, sigKey: 'B:' + z.key, limit: true, zone: { lo: z.zoneLo, hi: z.zoneHi }, badge: `✅ TESTED: ${fx(SS.win * 100, 0)}% (${SS.n} trades, ${wT ? 'trend ke saath' : 'trend ke khilaf'})`, good: true, trigger: 'Bara move → 50% pullback', sub: `LIMIT ${fx(z.entry, dp)} · valid till ${pkt(z.validUntil)}` } });
    if (!okB) { st.big.status = 'done'; st.big.endWhy = 'rad — ulta signal zyada strong'; LS.set('big', st.big); return; }
    popMark(side, '🚀 Big move'); showOpp({ dp, price, plan: { validUntil: z.validUntil, title, side, entry: z.entry, stop: z.stop, t1: z.tp, t2: null, reasons, pWin: SS.win, rr: 1, ev: SS.avgR, sigKey: 'B:' + z.key, timeStop: S.holdH * 60, limit: true, zone: { lo: z.zoneLo, hi: z.zoneHi }, badge: `✅ TESTED: ${fx(SS.win * 100, 0)}% target pehle (${SS.n} trades, ${wT ? 'trend ke saath' : 'trend ke khilaf'})`, good: true, trigger: `Bara move ${z.move >= 0 ? '+' : '−'}$${fx(Math.abs(z.move), 0)} / 15 min`, sub: `LIMIT ${fx(z.entry, dp)} · SL ${fx(z.stop, dp)} · TP ${fx(z.tp, dp)} · valid till ${pkt(z.validUntil)}` } }, sym, false, 'big');
  }
  function bigFollow(B, price, now, b5) { // pending → entry reached (LOUD) / new extreme = cancel / expired; active → TP / SL / 4 h
    const d = B.dir, dp = 2; let end = null;
    if (B.status === 'pending' && b5 && E.bigCancel(B, b5, now)) { end = `5-min candle naye ${d > 0 ? 'high' : 'low'} ke ${d > 0 ? 'upar' : 'neeche'} band hui — order CANCEL (test: aisi der wali fill kamzor)`; B.blockUntil = B.barT + 35 * 60e3; const sg = st.sigs.find(x => x.key === 'B:' + B.key); if (sg && !sg.final) { sg.final = ['⚫ CANCEL — move aage nikal gaya, pullback nahi aaya (koi nuqsan nahi)', '']; LS.set('sigs', st.sigs); renderSignals(); } try { hCancel('S:B:' + B.key, 'Naya extreme — order cancel'); } catch { } }
    else if (B.status === 'pending') {
      if ((price - B.entry) * d <= 0.3) { if ((price - B.stop) * d <= 0) end = 'stop se pehle fill nahi hua — skip'; else { B.status = 'active'; B.fillT = now; LS.set('big', B);
        marketAlarm('XAU', d, `🎯 ENTRY AB — Gold ${B.side} @ ${fx(B.entry, dp)}`, `Pullback entry par aa gayi. SL ${fx(B.stop, dp)} · TP ${fx(B.tp, dp)}. Limit order laga hai to check karein ke fill hua; warna abhi ${B.side} lein (price ${fx(price, dp)}).`, 'bigfill'); return; } }
      else if (now > B.validUntil) end = `${pkt(B.validUntil)} tak entry ${fx(B.entry, dp)} nahi aayi — order cancel karein`;
    } else if (B.status === 'active') {
      if ((price - B.tp) * d >= 0) end = `TP ${fx(B.tp, dp)} ✅`; else if ((price - B.stop) * d <= 0) end = `SL ${fx(B.stop, dp)} lag gaya`; else if (now - B.fillT > E.BIG_STATS.holdH * 3600e3) end = '4 ghante poore — trade band karein';
    }
    if (!end) return; const wasActive = B.status === 'active'; B.status = 'done'; B.endWhy = end; B.endT = now; LS.set('big', B);
    if (wasActive) marketSoft('XAU', `🚀 Big move trade: ${end}`, `${B.side} @ ${fx(B.entry, dp)} · abhi ${fx(price, dp)}`, 'bigend', 'alert');
    else { mkLog('XAU', 'ZONE_INFO', d, 1, `Big move ${B.side} plan khatam: ${end}`); if ($('opp').classList.contains('show') && st.oppPlan && st.oppPlan.sigKey === 'B:' + B.key) { alarmStop(); $('opp').classList.remove('show'); } toast(`⌛ Big move ${B.side}: ${esc(end)}`); }
  }
  /* ---- sessions: open / close notifications (soft) with a fresh plan at each open ---- */
  function checkSessions() {
    if (Date.now() - (st.sessChk || 0) < 30e3) return; st.sessChk = Date.now(); if (!D.spotMarketOpen()) return;
    const ss = E.sessions(), prev = st.sessPrev || {}, day = new Date(Date.now() + PKO).toISOString().slice(0, 10), mk = st.mk[st.sym];
    for (const x of ss.list) {
      if (prev[x.key] === false && x.open) { const k = `SESS:${x.key}:open:${day}`; if (!zSeen.has(k)) { zSeen.add(k); const dp = dpOf(st.sym), sn = sessNews(x);
        const br = sessionBrief(x); marketSoft(st.sym, `🔔 ${x.name} session SHURU — brief`, br.join('\n'), 'sess-' + x.key, 'alert'); if (!document.hidden && !$('opp').classList.contains('show')) openReader(null, `<div class="detail"><ul>${br.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`, `🔔 ${x.name} session shuru — brief`); } }
      if (!x.open && x.minsToOpen <= 15 && x.minsToOpen > 0) { const k = `SESS:${x.key}:pre:${day}`; if (!zSeen.has(k)) { zSeen.add(k); const sn = sessNews({ minsToClose: (x.close - x.open) * 60 + x.minsToOpen }); marketSoft(st.sym, `⏳ ${x.name} session ${x.minsToOpen} min mein SHURU`, `Pre-session: volume barhne wala hai, pehle 15–30 min tez harkat ho sakti hai.\n📰 Is session ki news: ${sn}`, 'sessp-' + x.key, 'alert'); } }
      if (x.open && x.minsToClose <= 15 && x.minsToClose > 0) { const k = `SESS:${x.key}:close:${day}`; if (!zSeen.has(k)) { zSeen.add(k); marketSoft(st.sym, `🔕 ${x.name} session ${x.minsToClose} min mein BAND`, 'Volume kam hoga — naye scalp mein ehtiyat; khuli trade ka profit check karein.', 'sessc-' + x.key, 'alert'); } }
      prev[x.key] = x.open;
    }
    st.sessPrev = prev;
  }
  function sessNews(x) { const now = Date.now(), end = now + (x.minsToClose || 360) * 60e3, ev = (N.state.calendar || []).filter(e => /High|Medium/.test(e.impact) && e.t >= now - 5 * 60e3 && e.t <= end);
    return ev.length ? ev.slice(0, 5).map(e => `${pkt(e.t)} ${e.title}${e.impact === 'High' ? ' (BARI)' : ''} — ${usdGuide(e.title)}`).join(' | ') : 'koi bari news nahi'; }
  /* ---- news: 15 min before (soft), release (LOUD), reaction 5 min later with USD/gold verdict ---- */
  const invUSD = t => /unemploy|jobless|claims/i.test(t);
  function usdGuide(title) { const inv = invUSD(title); return `Actual forecast se ${inv ? 'KAM' : 'ZYADA'} → USD positive → Gold neeche ka imkaan; ${inv ? 'ZYADA' : 'KAM'} → USD negative → Gold upar`; }
  const numOf = v => { if (v == null) return NaN; const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? +m[0] : NaN; };
  function newsVerdict(e) { const a = numOf(e.actual), f = numOf(e.forecast); if (!isNum(a) || !isNum(f) || a === f) return null; const better = (a > f) !== invUSD(e.title); return `${e.title}: Actual ${e.actual} · Forecast ${e.forecast} → USD ${better ? 'POSITIVE' : 'NEGATIVE'} → Gold ${better ? 'NEGATIVE ▼' : 'POSITIVE ▲'}`; }
  function newsWatch() {
    if (Date.now() - (st.newsChk || 0) < 15e3) return; st.newsChk = Date.now();
    const cal = (N.state.calendar || []).filter(e => e.impact === 'High' && (e.country === 'US' || e.country === 'USD')), now = Date.now(), sym = st.sym, dp = dpOf(sym);
    for (const e of cal) {
      const dt = e.t - now, base = `${e.title}:${e.t}`;
      if (dt > 0 && dt <= 15 * 60e3 && !zSeen.has('N15:' + base)) { zSeen.add('N15:' + base); setTimeout(() => { st.toastCtx = { event: e }; }, 0); marketSoft(sym, `📰 ${e.title} — ${Math.ceil(dt / 60e3)} min baad (${pkt(e.t)})`, `Forecast ${e.forecast ?? '—'} · Previous ${e.previous ?? '—'}. ${usdGuide(e.title)}.\nKhuli trade ka stop / size check karein; naya scalp release ke 5 min baad.`, 'news', 'alert'); }
      if (dt <= 0 && dt > -3 * 60e3 && !zSeen.has('NR:' + base)) { zSeen.add('NR:' + base); setTimeout(() => { st.toastCtx = { event: e }; }, 0); const p0 = (curPrice(sym) || {}).price; st.newsRel = { e, p0, t: now };
        marketAlarm(sym, 0, `📰 ${e.title} RELEASE — abhi`, `${newsVerdict(e) || `Forecast ${e.forecast ?? '—'} · ${usdGuide(e.title)}`}. Pehle 2–5 min spike dono taraf — entry na lein, spread barh jata hai.`, 'newsrel'); }
      if (dt <= -5 * 60e3 && dt > -12 * 60e3 && !zSeen.has('NX:' + base)) { zSeen.add('NX:' + base); const p1 = (curPrice(sym) || {}).price, r = st.newsRel && st.newsRel.e.t === e.t ? st.newsRel : null, mk = st.mk[sym];
        if (r && isNum(r.p0) && isNum(p1)) { const mv = p1 - r.p0, big = mk && Math.abs(mv) > 0.5 * mk.ms.atr1h; marketSoft(sym, `📰 ${e.title}: 5 min ka asar`, `${nmOf(sym)} ${mv >= 0 ? '+' : ''}${fx(mv, dp)} (${fx(r.p0, dp)} → ${fx(p1, dp)}) → market ne isay USD ${mv < 0 ? 'POSITIVE (gold ke liye manfi)' : 'NEGATIVE (gold ke liye musbat)'} samjha${big ? ' — BARA move' : ' — halka asar'}. ${newsVerdict(e) || 'Actual figure is feed mein nahi aata — broker / ForexFactory par dekhein.'}`, 'newsx', 'alert'); } }
    }
    LS.set('zseen', [...zSeen].slice(-200));
  }
  /* ---- trade monitor add-on: CLOSE NOW on a massive change against you, HOLD/EXTEND with a new TP when in favour ---- */
  function momentumWith(sym, d) { const mk = st.mk[sym]; if (!mk) return null; const ms = mk.ms; return ms.trend === d && (ms.burst === d || (ms.breakout && ms.breakout.dir === d) || Math.abs(ms.slope) > 0.3) ? ms : null; }
  function nextLevelBeyond(sym, d, from) { const mk = st.mk[sym]; if (!mk || !mk.map) return null; const k = kOf(sym); const xs = mk.map.levels.filter(l => (l.p - from) * d > 3 * k).sort((a, b) => (a.p - b.p) * d); return xs[0] || null; }
  function offerExtend(tr, px, stage) {
    const d = tr.side === 'BUY' ? 1 : -1, dp = dpOf(tr.sym), ms = momentumWith(tr.sym, d); if (!ms) return false; const k = kOf(tr.sym), base = Math.max((tr.t2 || px) * d, px * d) * d;
    const nl = nextLevelBeyond(tr.sym, d, base), nt = nl ? nl.p - d * 1 * k : base + d * 5 * k; if ((nt - px) * d < 3 * k) return false;
    const newStop = stage === 't2' ? tr.t1 || tr.entry : tr.entry;
    tr.extOffer = { t2: nt, stop: newStop, at: Date.now() }; LS.set('mytrade', tr);
    tradeAlert('good', `HOLD ✅ — favour mein hai, TP barhayein → ${fx(nt, dp)}`, `${stage === 't2' ? 'TP2 pahunch gaya' : 'TP1 pahunch gaya — 50% band karein'} aur momentum ab bhi ${d > 0 ? 'upar' : 'neeche'} ka hai. ${stage === 't2' ? 'Mazeed 50% book karein, ' : ''}stop ${fx(newStop, dp)} par le jayein, baqi ka naya target ${fx(nt, dp)}${nl ? ` (agla level: ${nl.n} ${fx(nl.p, dp)})` : ''}. "Apply new TP" dabayein — ya mehfooz rehna ho to band karein.`, [ms.txt, `Bada trend ${ms.trend > 0 ? 'UP' : 'DOWN'} — aap ki trade ke saath`, `Agle 1 ghante ki aam range ${fx(ms.exp1h.lo, dp)}–${fx(ms.exp1h.hi, dp)}`]);
    return true;
  }
  function mkTradeCheck(tr, px, r) {
    const d = tr.side === 'BUY' ? 1 : -1, mk = st.mk[tr.sym], F = tr.fired, dp = dpOf(tr.sym); if (!mk) return; const ms = mk.ms, now = Date.now(), once = k => F[k] ? false : (F[k] = now, true);
    if (ms.at > tr.t + 60e3 && ((ms.breakout && ms.breakout.dir === -d) || ms.burst === -d) && once('mkAdv:' + ms.regime + ':' + Math.floor(now / 1800e3)) && !(tr.extOffer = null))
      tradeAlert('bad', `TRADE BAND KAREIN ❌ — ${REG[ms.regime][0]} aap ki ${tr.side} ke khilaf`, `${ms.txt}. Market zor se aap ke khilaf chal rahi hai (abhi ${r >= 0 ? '+' : ''}${fx(r, 2)}R). ${r > 0 ? 'Profit bacha kar abhi band karein.' : 'Poore stop ka intezar karne se behtar abhi chhota loss.'}`, [ms.txt, `Bada trend: ${ms.trend > 0 ? 'UP' : 'DOWN'}`, ...explainAgainst(tr, (curPrice(tr.sym) || {}).an).slice(0, 2)]);
    if (tr.extOffer && now - tr.extOffer.at > 20 * 60e3) { tr.extOffer = null; LS.set('mytrade', tr); }
    const z = st.zoneAct[tr.sym]; if (z && z.dir === -d && z.at > tr.t && z.status === 'active' && once('mkOppZ:' + z.key)) tradeAlert('bad', 'ULTA zone signal — band karein ya stop tight', `${z.level.n} ${fx(z.level.p, dp)} par ${z.side} rejection, trend ke saath. Aap ki ${tr.side} ke khilaf (abhi ${fx(r, 2)}R).`, z.why);
  }

  /* ---- dashboard panel ---- */
  function renderMarket() {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), nm = nmOf(sym), now = Date.now(), el = $('mkPanel'); if (!el) return;
    if (!mk) { $('mkTitle').textContent = D.spotMarketOpen() ? 'Market padh rahe hain…' : 'Market band hai (weekend)'; return; }
    const { ms, map, sc } = mk, lab = REG[ms.regime], row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    el.className = 'panel mkpanel ' + (/UP|TEZI/.test(ms.regime) ? 'up' : /DOWN|MANDI/.test(ms.regime) ? 'dn' : '') + (el.classList.contains('coll') ? ' coll' : '') + (el.classList.contains('closed') ? ' closed' : '');
    $('mkTitle').textContent = `${nm}: ${lab[2]}`; $('mkPill').textContent = lab[0]; $('mkPill').className = 'pill ' + lab[1];
    const a = st.zoneAct[sym], wk = st.zoneAct[sym + '_weak'], k = kOf(sym);
    let zs = '';
    if (a && a.status === 'active') { const left = Math.max(0, Math.round((a.validUntil - now) / 60e3)); zs = `<b class="big ${a.dir > 0 ? 'good' : 'bad'}">⚡ ${a.side} SCALP ACTIVE</b> · ${esc(a.level.n)} · valid ${left} min aur (${pkt(a.validUntil)} tak)<br>Entry ${fx(a.entry, dp)} · SL <b class="bad">${fx(a.stop, dp)}</b> · T1 <b class="good">${fx(a.t1, dp)}</b> · T2 <b class="good">${fx(a.t2, dp)}</b>${a.ground ? ` · T3 ${fx(a.t3, dp)} (ground hai)` : ''}<br><small>Tested: +$10 pehle ${fx(E.Z_STATS.withTrend.t10 * 100, 0)}% · +$15 pehle ${fx(E.Z_STATS.withTrend.t15 * 100, 0)}%</small><div class="row"><button class="btn ${a.dir > 0 ? 'take' : 'takesell'}" id="mkTake">${a.dir > 0 ? '▲ I took this BUY' : '▼ I took this SELL'} — monitor</button></div>`; $('mkScalp').className = 'mkscalp ' + (a.dir > 0 ? 'buy' : 'sell'); }
    else { const vp = map ? map.levels.filter(l => l.vp) : [], up = vp.filter(l => l.p > ms.price).sort((x, y) => x.p - y.p)[0], dn = vp.filter(l => l.p < ms.price).sort((x, y) => y.p - x.p)[0], tsd = ms.trend > 0 ? 'BUY' : 'SELL', lvl0 = ms.trend > 0 ? dn : up, lvl = lvl0 && Math.abs(lvl0.p - ms.price) <= Math.max(2 * ms.atr1h, 25 * k) ? lvl0 : null;
      zs = sym === 'XAG' ? `<b>⚡ Silver scalp:</b> zone scalp silver par 49 din ke test mein ghaate mein raha (+$10-barabar pehle 46%), is liye silver par scalp popup nahi aata — silver ke liye ★ quality signals dekhein. Levels aur plan neeche hain.${wk && now - wk.at < 3600e3 ? `<br><small class="muted">${wk.side} rejection ${pkt(wk.at)} @ ${esc(wk.level.k)} — ${esc(wk.whyWeak || '')}</small>` : ''}` : `<b>⚡ Scalp nazar:</b> trend ${ms.trend > 0 ? 'UP' : 'DOWN'} hai → sirf <b>${tsd}</b> scalp${lvl ? ` jab price <b>${esc(lvl.n)} ${fx(lvl.p, dp)}</b> (${usd(sym, Math.abs(lvl.p - ms.price))} door) par aa kar 5-min rejection candle banaye (wick level se $1 se zyada paar na jaye)` : ` — abhi koi volume level qareeb nahi (price kal ki value area se ${lvl0 ? usd(sym, Math.abs(lvl0.p - ms.price)) + ' door' : 'bahar'}). Is waqt scalp setup nahi; trend chal raha hai to chase na karein, pullback ka intezar`}. Popup + alarm khud aayega.${a && a.status === 'done' ? `<br><small class="muted">Pichla signal (${pkt(a.at)} ${a.side} @ ${esc(a.level.k)}): ${esc(a.endWhy)}</small>` : ''}${wk && now - wk.at < 3600e3 ? `<br><small class="muted">${wk.side} rejection ${pkt(wk.at)} @ ${esc(wk.level.k)} — ${esc(wk.whyWeak || 'sirf maloomat')}</small>` : ''}`; $('mkScalp').className = 'mkscalp'; }
    { const B = st.big; if (B && (B.status === 'pending' || B.status === 'active') && sym === 'XAU') zs = `<b class="big ${B.dir > 0 ? 'good' : 'bad'}">🚀 BIG MOVE ${B.side} ${B.status === 'pending' ? `— LIMIT ${fx(B.entry, dp)} (zone ${fx(B.zoneLo, dp)}–${fx(B.zoneHi, dp)}) · ${pkt(B.validUntil)} tak` : `— TRADE CHAL RAHI @ ${fx(B.entry, dp)}`}</b><br>SL <b class="bad">${fx(B.stop, dp)}</b> · TP <b class="good">${fx(B.tp, dp)}</b> · tested ${fx(E.BIG_STATS.win * 100, 0)}% (${E.BIG_STATS.n} trades)<br>` + zs; }
    $('mkScalp').innerHTML = zs; const tk = $('mkTake'); if (tk) tk.onclick = () => openTake({ sym, kind: 'zone', side: a.side, entry: a.entry, stop: a.stop, t1: a.t1, t2: a.t2, sigKey: 'Z:' + a.key, timeStop: 90 });
    const ss = E.sessions(), nx = st.news && st.news.next, on = ss.list.filter(x => x.open);
    let h = row('Abhi', esc(ms.txt)) + row('Bada rujhaan (1h)', ms.trend > 0 ? '<span class="good">UP ▲ — BUY scalps ko tarjeeh</span>' : '<span class="bad">DOWN ▼ — SELL scalps ko tarjeeh</span>')
      + row('Agla 1 ghanta (aam range)', `${fx(ms.exp1h.lo, dp)} – ${fx(ms.exp1h.hi, dp)} <small class="muted">(±1 ATR = ${usd(sym, ms.atr1h)})</small>`) + row('Agle 4 ghante', `${fx(ms.exp4h.lo, dp)} – ${fx(ms.exp4h.hi, dp)}`)
      + row('Pichle 15 min / 1 ghanta', `${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, dp)} / ${ms.d60 >= 0 ? '+' : ''}${fx(ms.d60, dp)}`)
      + (sc && sc.between ? row('Price kahan hai', esc(sc.between)) : '')
      + row('Session', `${esc(ss.activity)}${on.length ? ` · ${on.map(x => `${x.name} ${Math.floor(x.minsToClose / 60)}h ${x.minsToClose % 60}m baqi`).join(' · ')}` : ''}`)
      + (nx ? row('Agli bari news', `${esc(nx.title)} · ${pkt(nx.t)} (${Math.max(0, Math.round((nx.t - now) / 60e3))} min)<br><small>${esc(usdGuide(nx.title))}</small>`) : '');
    $('mkBox').innerHTML = h;
    $('mkScen').innerHTML = planLines(sym, sc, ms).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Levels ban rahe hain…</li>';
    if (map) { const span = 45 * k, lv = map.levels.filter(l => Math.abs(l.p - ms.price) <= span).sort((x, y) => y.p - x.p); let out = '', put = false;
      for (const l of lv) { if (!put && l.p < ms.price) { out += `<div class="now"><span>● ABHI</span><b>${fx(ms.price, dp)}</b></div>`; put = true; } out += `<div class="${l.vp ? 'vp' : ''}"><span class="${l.p > ms.price ? 'r' : 's'}">${esc(l.n)}</span><b>${fx(l.p, dp)} <small class="muted">${l.p > ms.price ? '+' : ''}${fx(l.p - ms.price, dp)}</small></b></div>`; }
      if (!put) out += `<div class="now"><span>● ABHI</span><b>${fx(ms.price, dp)}</b></div>`; $('mkLevels').innerHTML = out; }
    $('mkFoot').innerHTML = `Levels = kal (PKT din) ke high/low, volume profile (POC/VAH/VAL) aur pivots R1–R4 / S1–S4. Peela = volume-profile level (scalp yahin bante hain). Zone scalp test (gold, ${E.Z_STATS.withTrend.period}): trend ke saath, saaf rejection, late entry nahi — ${E.Z_STATS.withTrend.n} trades, +$10 ${fx(E.Z_STATS.withTrend.t10 * 100, 0)}%, +$15 ${fx(E.Z_STATS.withTrend.t15 * 100, 0)}%. 🚀 Big move pullback: ${E.BIG_STATS.n} trades, ${fx(E.BIG_STATS.win * 100, 0)}% target pehle. Trend ke khilaf, deep sweep, late entry aur move ke peeche bhaagna ghaate mein — un par popup nahi. ${ago(mk.at)} pehle update.`;
  }
  function mkSummary(sym) {
    const mk = st.mk[sym]; if (!mk) return ''; const { ms, sc } = mk, dp = dpOf(sym), a = st.zoneAct[sym];
    return `<p><b>${esc(REG[ms.regime][2])}</b> — ${esc(ms.txt)}</p><p>Bada rujhaan: <b class="${ms.trend > 0 ? 'good' : 'bad'}">${ms.trend > 0 ? 'UP' : 'DOWN'}</b> · agle 1 ghante ki aam range <b>${fx(ms.exp1h.lo, dp)}–${fx(ms.exp1h.hi, dp)}</b> · 4 ghante <b>${fx(ms.exp4h.lo, dp)}–${fx(ms.exp4h.hi, dp)}</b></p>${sc && sc.between ? `<p>${esc(sc.between)}</p>` : ''}<p><b>Agar–to plan:</b><br>${planLines(sym, sc, ms).map(esc).join('<br>')}</p>${a && a.status === 'active' ? `<p><b class="${a.dir > 0 ? 'good' : 'bad'}">⚡ Active scalp: ${a.side} @ ${fx(a.entry, dp)} · SL ${fx(a.stop, dp)} · T1 ${fx(a.t1, dp)} · T2 ${fx(a.t2, dp)} · ${pkt(a.validUntil)} tak valid</b></p>` : ''}`;
  }
  function mkContext(sym) {
    const mk = st.mk[sym]; if (!mk) return null; const { ms, sc, map } = mk, a = st.zoneAct[sym];
    return { situation: ms.txt, regime: ms.regime, bigTrend1h: ms.trend > 0 ? 'UP' : 'DOWN', move15min: ms.d15, move1h: ms.d60, range4h: { high: ms.rangeH, low: ms.rangeL }, atr1h: ms.atr1h,
      expectedRangeNext1h: ms.exp1h, expectedRangeNext4h: ms.exp4h, whereIsPrice: sc && sc.between, ifThenScenarios: planLines(sym, sc, ms),
      levels: map && map.levels.filter(l => Math.abs(l.p - ms.price) < 60 * kOf(sym)).map(l => `${l.k} ${l.p.toFixed(dpOf(sym))}`),
      activeZoneScalp: a && a.status === 'active' ? { side: a.side, level: a.level.n, entry: a.entry, stop: a.stop, t1: a.t1, t2: a.t2, validUntilPKT: pkt(a.validUntil) } : null,
      zoneScalpTestedStats: E.Z_STATS, nextNewsImpactRule: st.news && st.news.next ? usdGuide(st.news.next.title) : null };
  }

  function loop() {
    const d = st.data, now = Date.now();
    $('clock').textContent = pkt(now, { second: '2-digit' }) + ' PKT';
    if (d && d.provider !== 'spot' && st.dirty && now - st.lastAnalysis > (st.scalp ? 4000 : 8000)) analyzeNow();
    else if (d) renderTop();
    if (d && d.provider === 'binance') liveDetect();
    monitorTrade(); checkSessions(); newsWatch();
    if (st.view === 'overview' && !document.hidden) { renderMarket(); renderHome(); renderDuo(); renderNewsCard(); renderStrip(); if (Date.now() - (st.sigR || 0) > 10e3) { st.sigR = Date.now(); renderSignals(); } }
    if (st.view === 'flow' && d) renderFlow();
  }
  /* ---- V11.3: Android app bridge (MGAndroid). Browser Notifications → phone notifications with the phone's own sounds ---- */
  const NAT = (() => { try { return window.MGAndroid && window.MGAndroid.isApp() ? window.MGAndroid : null; } catch { return null; } })();
  if (NAT) {
    document.documentElement.classList.add('native');
    const NN = function (title, o) { o = o || {}; const loud = !!o.requireInteraction, lv = o.data && o.data.level ? o.data.level : loud ? 'loud' : 'soft'; try { NAT.notify(lv, String(title || ''), String(o.body || '').slice(0, 1500), String(o.tag || '')); } catch { } };
    NN.permission = 'granted'; NN.requestPermission = () => Promise.resolve('granted');
    try { window.Notification = NN; } catch { }
    st.notify = true;
  }
  async function otherPx() { // live price of the metal NOT on screen when a trade on it is open
    const tr = st.myTrade; if (!tr || tr.sym === st.sym || !st.data || st.data.provider !== 'binance') return;
    try { const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${tr.sym === 'XAU' ? 'XAUUSDT' : 'XAGUSDT'}`); const j = await r.json(), p = +j.price; if (!(p > 0)) return; const o = st.pmMode ? activeOffset(tr.sym) : null; st.otherPx = { sym: tr.sym, price: p + (o ? o.off : 0), t: Date.now() }; } catch { }
  }
  function nativeStatus() { if (!NAT) return; try { const sym = st.sym, mk = st.mk && st.mk[sym], p = (curPrice(sym) || {}).price, a = st.zoneAct && st.zoneAct[sym]; NAT.status(`${nmOf(sym)} ${isNum(p) ? fx(p, dpOf(sym)) : '…'}${mk ? ' · ' + mk.ms.regime.replace('_', ' ') : ''}${a && a.status === 'active' ? ` · ⚡ ${a.side} scalp active` : ''}${st.myTrade ? ` · trade ${st.myTrade.side} monitored` : ''} · ✓ ${pkt(Date.now(), { second: '2-digit' })}`); } catch { } }
  /* =================== V16: News center · MT5-style chart · session brief · short summary · signal importance =================== */
  const pktIn = t => { const m = Math.round((t - Date.now()) / 60e3); if (m <= 0) return m > -60 ? `${-m} min pehle` : 'ho chuki'; return m < 60 ? `${m} min baad` : `${Math.floor(m / 60)}h ${m % 60}m baad`; };
  const GEO = /war|missile|strike|attack|invasion|tariff|sanction|election|trump|white house|congress|china|russia|ukraine|iran|israel|gaza|north korea|ceasefire|nato|opec|geopolit|shutdown|debt ceiling/i;
  st.analysts = null;
  async function loadAnalysts(force) { try { st.analysts = await N.analysts(force); } catch (e) { st.analysts = st.analysts || { err: e.message }; } return st.analysts; }
  function dot(v) { return v > 0.2 ? '🟢' : v < -0.2 ? '🔴' : '⚪'; }
  function newsCenterHTML() {
    const now = Date.now(), ns = N.summarize(), m = st.macro, A = st.analysts, cal = (N.state.calendar || []).filter(e => /High|Medium/.test(e.impact) && e.t > now - 6 * 3600e3 && e.t < now + 30 * 3600e3), hl = N.state.headlines || [];
    // combined tilt: headlines + dollar/yields + analysts (data ka jhukao, guarantee nahi)
    const votes = []; if (ns && ns.confidence > 0.15) votes.push(['Headlines (12 ghante)', Math.sign(ns.bias) * (Math.abs(ns.bias) > 0.1 ? 1 : 0)]);
    if (m && m.verified) votes.push(['Dollar + US yields', m.score > 0.25 ? 1 : m.score < -0.25 ? -1 : 0]);
    if (A && A.items) votes.push(['Analysts ki headlines (2 din)', A.bull > A.bear + 2 ? 1 : A.bear > A.bull + 2 ? -1 : 0]);
    const sum = votes.reduce((a, v) => a + v[1], 0), verdict = sum >= 2 ? ['good', 'GOLD KE HAQ MEIN (upar ka jhukao)'] : sum <= -2 ? ['bad', 'GOLD KE KHILAF (neeche ka jhukao)'] : sum > 0 ? ['good', 'halka upar ka jhukao'] : sum < 0 ? ['bad', 'halka neeche ka jhukao'] : ['warn', 'MILA-JULA — koi saaf jhukao nahi'];
    let h = `<div class="nc-verdict ${verdict[0]}"><small>AAJ KA JHUKAO · USD → GOLD</small><b>${verdict[1]}</b><span>${votes.map(v => `${v[1] > 0 ? '🟢' : v[1] < 0 ? '🔴' : '⚪'} ${esc(v[0])}`).join(' · ') || 'data aa raha hai…'}</span><em>Ye news/data ka jhukao hai, guarantee nahi. Trade sirf tested signal par.</em></div>`;
    { const nl = newsLive(), ug = usdGoldLine(); h += `<div class="nc-live">${nl.map(x => `<div class="nl ${x.s[0]}" data-evt="${x.e.t}"><b>${x.s[0] === 'live' ? '🔴' : '⏳'} ${esc(x.e.title.toUpperCase())} – ${esc(x.s[1])}</b>${(() => { const r = x.s[0] === 'live' ? reaction(x.e) : null; return r ? `<small>Gold release se ${r.now >= 0 ? '+' : '−'}$${fx(Math.abs(r.now), 1)} (${pips(Math.abs(r.now))} pips) → ${r.now > 3 ? 'GOLD BULLISH reaction' : r.now < -3 ? 'GOLD BEARISH reaction' : 'abhi saaf nahi'}</small>` : '<small>Tap = poori detail</small>'; })()}</div>`).join('')}${ug ? `<div class="nl ${ug[0]}"><b>💵 ${ug[1]}</b><small>Dollar index (DXY) 4 ghante ke hisaab se</small></div>` : ''}</div>`; }
    if (m && m.dxy) h += `<p>💵 <b>Dollar (DXY)</b> 4h ${m.dxy.ch4Pct >= 0 ? '+' : ''}${fx(m.dxy.ch4Pct, 2)}% → ${m.dxy.ch4Pct > 0.1 ? '<b class="bad">dollar mazboot = gold par dabao</b>' : m.dxy.ch4Pct < -0.1 ? '<b class="good">dollar kamzor = gold ko sahara</b>' : 'dollar seedha'}${m.tnx ? ` · 🏦 US 10Y ${m.tnx.ch4 >= 0 ? '+' : ''}${fx(m.tnx.ch4 * 100, 1)} bp` : ''}</p>`;
    h += `<h3>📅 News timing (PKT)</h3>` + (cal.length ? `<div class="nc-cal">${cal.map(e => { const vd = newsVerdict(e); const es = evStatus(e, now); return `<div class="${e.t < now ? 'past' : e.t - now < 3600e3 ? 'soon' : ''}${es[0] === 'live' ? ' live' : ''}${KEYEV.test(e.title) ? ' key' : ''}" data-evt="${e.t}"><b>${pkt(e.t)}</b><span>${es[0] === 'live' || es[0] === 'soon' ? `<i class="hi">${es[1]}</i> ` : ''}${esc(e.title)} ${e.impact === 'High' ? '<i class="hi">BARI</i>' : '<i>medium</i>'}<small>${pktIn(e.t)} · Forecast ${esc(String(e.forecast ?? '—'))} · Previous ${esc(String(e.previous ?? '—'))}</small><small>${esc(vd || usdGuide(e.title))}</small></span></div>`; }).join('')}</div>` : '<p>Agle 30 ghante mein koi bari news nahi.</p>');
    const geo = hl.filter(x => GEO.test(x.title)).slice(0, 6);
    h += `<h3>🌍 Siyasi / geopolitical asar</h3>` + (geo.length ? `<ul>${geo.map(x => `<li>${dot(x.s)} ${esc(x.title)} <small class="muted">${x.t ? pkt(x.t) : ''}${x.source ? ' · ' + esc(x.source) : ''}</small></li>`).join('')}</ul><p class="muted">🟢 = aam tor par gold ke haq mein (dar / jang / tariff = safe-haven), 🔴 = khilaf (sulah / risk-on).</p>` : '<p>Abhi koi bari siyasi headline nahi.</p>');
    h += `<h3>🗣️ Analysts / experts ka view</h3>` + (A && A.items ? `<p><b class="good">${A.bull} bullish</b> · <b class="bad">${A.bear} bearish</b> · ${A.neutral} neutral <small class="muted">(pichle 2 din ki ${A.items.length} headlines, ${pkt(A.t)} par li gayi)</small></p><ul>${A.items.slice(0, 8).map(x => `<li>${dot(x.v)} ${esc(x.title)} <small class="muted">${esc(x.source || '')} · ${pkt(x.t)}</small></li>`).join('')}</ul>` : A && A.err ? `<p class="muted">Analysts ki headlines abhi nahi mil sakin (${esc(A.err)}). ⟳ dabayein.</p>` : '<p class="muted">Load ho raha hai…</p>');
    h += `<h3>🗞️ Taza headlines</h3><ul>${hl.slice(0, 10).map(x => `<li>${dot(x.s)} ${esc(x.title)} <small class="muted">${x.t ? pkt(x.t) : ''}${x.breaking ? ' · <b class="bad">BREAKING</b>' : ''}</small></li>`).join('') || '<li>—</li>'}</ul>`;
    return h;
  }
  async function openNewsCenter() { openReader(null, `<div class="detail">${newsCenterHTML()}</div>`, '📰 News center'); if (!st.analysts || !st.analysts.items) { await loadAnalysts(); const b = document.querySelector('#reader .detail'); if (b && $('reader').classList.contains('show')) b.innerHTML = newsCenterHTML(); } }
  /* breaking headline popup (once each, gold-relevant, last 20 min) */
  function breakingWatch() { if (Date.now() - (st.brkChk || 0) < 60e3) return; st.brkChk = Date.now(); const seen = new Set(LS.get('brkSeen', []));
    for (const h of (N.state.headlines || []).filter(x => x.breaking && Date.now() - x.t < 20 * 60e3 && Math.abs(x.s) >= 0.3)) { const k = h.title.slice(0, 60); if (seen.has(k)) continue; seen.add(k);
      marketSoft(st.sym, `📰 BREAKING: ${h.title.slice(0, 90)}`, `${h.s > 0 ? '🟢 Aam tor par GOLD ke haq mein' : '🔴 Aam tor par GOLD ke khilaf'} (${esc(h.source || '')}). Pehle 5–15 min spike ho sakta hai — khuli trade ka stop check karein.`, 'brk', 'alert'); }
    LS.set('brkSeen', [...seen].slice(-60)); }
  /* ---- session brief ---- */
  function sessionBrief(x) {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), b5 = st.data && st.data.bars['5m'], off = st.offNow ? st.offNow.off : 0, L = [];
    if (b5 && b5.length > 50) { const t1 = Date.now() - 6 * 3600e3, xs = b5.filter(b => b.t >= t1); if (xs.length) { const hi = Math.max(...xs.map(b => b.h)) + off, lo = Math.min(...xs.map(b => b.l)) + off, mv = xs[xs.length - 1].c - xs[0].o; L.push(`📊 Pichle 6 ghante: ${mv >= 0 ? '+' : ''}${fx(mv, 1)} · range ${fx(lo, dp)}–${fx(hi, dp)} ($${fx(hi - lo, 0)})`); } }
    if (mk) { const px = mk.price, lv = mk.map ? mk.map.levels : [], up = lv.filter(l => l.p > px + 1).sort((a, b) => a.p - b.p)[0], dn = lv.filter(l => l.p < px - 1).sort((a, b) => b.p - a.p)[0];
      L.push(`📍 Abhi ${fx(px, dp)} · ${REG[mk.ms.regime][2]} · bara rujhaan ${mk.ms.trend > 0 ? 'UPAR' : 'NEECHE'}`);
      L.push(`🧱 Upar: ${up ? `${up.n} ${fx(up.p, dp)}` : '—'} · Neeche: ${dn ? `${dn.n} ${fx(dn.p, dp)}` : '—'}`);
      L.push(`🕐 Is session ke pehle ghante ki aam range: ${fx(mk.ms.exp1h.lo, dp)}–${fx(mk.ms.exp1h.hi, dp)}`);
      L.push(...planLines(sym, mk.sc, mk.ms).slice(0, 2).map(t => '🎯 ' + t)); }
    L.push(`📰 News: ${sessNews(x)}`);
    L.push(x.key === 'ny' || /New York/.test(x.name) ? '⚠️ NY: 6 pm session shuru, 6:30 pm US ki news, 7:30 pm US stock market — in waqton par aksar bara jhatka aata hai. App ka 🚀 alarm on rakhein, move ke peeche mat bhaagein.' : /London/.test(x.name) ? '⚠️ London open (1 pm) aksar Asia ki range todta hai — range ke bahar band candle dekhein.' : '💤 Asia session aam tor par dheema — choti range.');
    return L;
  }
  /* ---- short, precise summary (📋) ---- */
  function shortSummaryHTML() {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), cp = curPrice(sym), px = cp && cp.price, tr = st.myTrade, ns = st.news, now = Date.now(), L = [];
    L.push(`<div class="ss-price"><b>${fx(px, dp)}</b><span>${st.offNow ? 'PMEX' : 'Binance'} · ${pkt(now)} PKT · ${esc(E.sessions().activity)}</span></div>`);
    if (mk) { L.push(`<p>📡 <b>${REG[mk.ms.regime][0]}</b> — ${REG[mk.ms.regime][2]}. 15 min ${mk.ms.d15 >= 0 ? '+' : ''}${fx(mk.ms.d15, 1)} · 1 ghanta ${mk.ms.d60 >= 0 ? '+' : ''}${fx(mk.ms.d60, 1)}</p>`);
      const lv = mk.map ? mk.map.levels : [], up = lv.filter(l => l.p > px + 1).sort((a, b) => a.p - b.p)[0], dn = lv.filter(l => l.p < px - 1).sort((a, b) => b.p - a.p)[0];
      L.push(`<p>🧱 Resistance <b class="bad">${up ? fx(up.p, dp) + ' (' + esc(up.n) + ')' : '—'}</b> · Support <b class="good">${dn ? fx(dn.p, dp) + ' (' + esc(dn.n) + ')' : '—'}</b> · Agla 1 ghanta ${fx(mk.ms.exp1h.lo, dp)}–${fx(mk.ms.exp1h.hi, dp)}</p>`); }
    if (st.macro && st.macro.verified) L.push(`<p>💵 ${esc(st.macro.read)}</p>`);
    const nx = ns && ns.next; L.push(`<p>📰 ${nx ? `Agli bari news: <b>${pkt(nx.t)} ${esc(nx.title)}</b> (${pktIn(nx.t)})` : 'Aaj koi bari US news baqi nahi'}${newsBlock() ? ' · <b class="bad">ABHI news window — entry na lein</b>' : ''}</p>`);
    const act = st.sigs.filter(x => sigStatus(x)[1] === 'act');
    L.push(`<p>⚡ Signals: ${act.length ? act.map(x => `<b class="${x.side === 'BUY' ? 'good' : 'bad'}">${esc(x.kindTxt)} ${x.side}</b> entry ${fx(x.entry, dp)} · SL ${fx(x.stop, dp)} · TP1 ${fx(x.t1, dp)}`).join('<br>') : 'koi active signal nahi'}</p>`);
    if (tr) { const ex = exitPx(tr, px), u = isNum(ex) ? (ex - tr.entry) * (tr.side === 'BUY' ? 1 : -1) : null; L.push(`<p>📌 Meri ${tr.side} @ ${fx(tr.entry, dp)}: ${isNum(u) ? `<b class="${u >= 0 ? 'good' : 'bad'}">${u >= 0 ? 'PROFIT' : 'LOSS'} $${fx(Math.abs(u), 2)} ≈ Rs ${Math.round(Math.abs(u) * ozOf(tr) * (tr.lots || 1) * acct().fx).toLocaleString()}</b>` : ''}${tr.advice ? `<br>👉 ${esc(tr.advice.t)}` : ''}</p>`); }
    const todo = act.length ? 'Active signal ka plan follow karein (entry zone + SL zaroor).' : newsBlock() ? 'News ka intezar — naya trade nahi.' : 'Intezar karein — tested signal aate hi popup + alarm aayega.';
    L.push(`<div class="ss-todo">👉 <b>Abhi kya karein:</b> ${todo}</div>`);
    return L.join('');
  }
  /* ---- signal importance + market impact ---- */
  const sigImportant = s => (s.pWin || 0) >= 0.7;
  function sigImpactHTML(s) {
    const mk = st.mk[s.sym], d = s.side === 'BUY' ? 1 : -1, nb = newsBlock(Date.now() + 30 * 60e3, 60), L = [];
    if (mk) { L.push(`${mk.ms.trend === d ? '✅' : '⚠️'} 1h rujhaan ${mk.ms.trend > 0 ? 'UPAR' : 'NEECHE'} — signal ${mk.ms.trend === d ? 'saath' : 'KHILAF'}`); L.push(`📡 Market: ${REG[mk.ms.regime][2]}`); }
    L.push(nb ? `⚠️ News qareeb: ${nb}` : '✅ Agle 1 ghante mein bari US news nahi');
    if (st.macro && st.macro.verified) L.push(`💵 ${st.macro.read} → ${(st.macro.score > 0.25 && d > 0) || (st.macro.score < -0.25 && d < 0) ? 'signal ke haq mein' : Math.abs(st.macro.score) <= 0.25 ? 'neutral' : 'signal ke khilaf'}`);
    L.push(`📊 Tested accuracy: ${fx((s.pWin || 0) * 100, 0)}%${sigImportant(s) ? ' — 🔥 IMPORTANT (70%+)' : ''}`);
    return `<h3>🌐 Market ka asar is signal par</h3><ul>${L.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  }
  /* ---- MT5-style chart window ---- */
  const CW = { tf: LS.get('cwTf', '15m'), n: 60, off: 0, timer: null };
  function cwBars() { if (!st.data || !st.data.bars) return []; const off = st.offNow ? st.offNow.off : 0, b = st.data.bars[CW.tf] || []; return b.map(x => ({ t: x.t, o: x.o + off, h: x.h + off, l: x.l + off, c: x.c + off })); }
  function cwDraw() {
    const cv = $('cwCanvas'); if (!cv || !$('cw').classList.contains('show')) return; const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const all = cwBars(); if (all.length < 5) { g.fillStyle = '#888'; g.font = '14px sans-serif'; g.fillText('Candles load ho rahi hain…', 20, 40); return; }
    CW.n = Math.max(15, Math.min(200, CW.n)); CW.off = Math.max(0, Math.min(all.length - CW.n, CW.off)); const B = all.slice(Math.max(0, all.length - CW.n - CW.off), all.length - CW.off);
    const AX = 74, TB = 26, pw = W - AX, ph = H - TB, tr = st.myTrade, cp = curPrice(st.sym), bid = cp && cp.price, m = st.pmex && st.pmex[st.sym], spr = m && isNum(m.spread) ? m.spread : 0.6;
    const lines = []; if (tr) { lines.push([tr.entry, '#ef5350', `${tr.side} ${tr.lots || 1}`, [6, 4]]); if (isNum(tr.effStop ?? tr.stop)) lines.push([tr.effStop ?? tr.stop, '#ef5350', 'SL', []]); if (isNum(tr.t1)) lines.push([tr.t1, '#26a69a', 'TP', []]); }
    for (const s of st.sigs.filter(x => sigStatus(x)[1] === 'act').slice(0, 1)) { lines.push([s.entry, '#f5c84b', `${s.side} signal`, [2, 3]]); lines.push([s.stop, '#ef535088', 'sig SL', [2, 3]]); lines.push([s.t1, '#26a69a88', 'sig TP1', [2, 3]]); }
    let hi = Math.max(...B.map(b => b.h)), lo = Math.min(...B.map(b => b.l)); if (isNum(bid)) { hi = Math.max(hi, bid + spr); lo = Math.min(lo, bid); }
    for (const l of lines) if (isNum(l[0]) && Math.abs(l[0] - (hi + lo) / 2) < (hi - lo) * 1.5) { hi = Math.max(hi, l[0]); lo = Math.min(lo, l[0]); }
    const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad; const Y = v => (hi - v) / (hi - lo) * ph, cw = pw / B.length, X = i => i * cw + cw / 2;
    // grid + price axis
    const step = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100].find(s => (hi - lo) / s <= 10) || 100; g.font = '12px sans-serif'; g.setLineDash([3, 4]); g.strokeStyle = '#2a2a2a'; g.lineWidth = 1;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(pw, Y(v)); g.stroke(); g.fillStyle = '#bbb'; g.fillText(fx(v, 2), pw + 6, Y(v) + 4); }
    const tStep = Math.max(1, Math.round(B.length / 4)); g.fillStyle = '#bbb';
    for (let i = 0; i < B.length; i += tStep) { g.beginPath(); g.moveTo(X(i), 0); g.lineTo(X(i), ph); g.stroke(); const d = new Date(B[i].t + 5 * 3600e3); g.fillText(`${d.getUTCDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`, Math.min(X(i) - 30, pw - 80), H - 8); }
    g.setLineDash([]); g.strokeStyle = '#444'; g.beginPath(); g.moveTo(pw, 0); g.lineTo(pw, ph); g.lineTo(0, ph); g.stroke();
    // candles (MT5 colours)
    B.forEach((b, i) => { const up = b.c >= b.o, col = up ? '#26a69a' : '#ef5350'; g.strokeStyle = col; g.fillStyle = col; g.beginPath(); g.moveTo(X(i), Y(b.h)); g.lineTo(X(i), Y(b.l)); g.stroke(); const y0 = Y(Math.max(b.o, b.c)), y1 = Y(Math.min(b.o, b.c)); g.fillRect(X(i) - cw * 0.35, y0, cw * 0.7, Math.max(1, y1 - y0)); });
    // trade / signal lines
    const tag = (v, col, txt, dash) => { if (!isNum(v) || v > hi || v < lo) return; g.setLineDash(dash); g.strokeStyle = col; g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(pw, Y(v)); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.font = '12px sans-serif'; g.fillText(txt, 6, Y(v) - 4); g.fillRect(pw, Y(v) - 9, AX, 18); g.fillStyle = '#000'; g.fillText(fx(v, 2), pw + 6, Y(v) + 4); };
    for (const l of lines) { let txt = l[2]; if (tr && l[2].startsWith(tr.side) && isNum(bid)) { const ex = exitPx(tr, bid), u = (ex - tr.entry) * (tr.side === 'BUY' ? 1 : -1); txt += `, ${u >= 0 ? '+' : ''}${Math.round(u * ozOf(tr) * (tr.lots || 1) * acct().fx).toLocaleString()} PKR`; } tag(l[0], l[1], txt, l[3]); }
    if (isNum(bid)) { tag(bid + spr, '#2f6fde', '', [4, 4]); tag(bid, '#ef5350', '', []); }
    $('cwInfo').textContent = `GO1OZ · ${CW.tf.toUpperCase()} · SELL ${fx(bid, 2)} · BUY ${fx(isNum(bid) ? bid + spr : NaN, 2)}${st.offNow ? ' (PMEX)' : ' (Binance)'}`;
  }
  function openChartWin() { $('cw').classList.add('show'); history.pushState({ cw: 1 }, ''); document.querySelectorAll('#cwTfs [data-cwtf]').forEach(b => b.classList.toggle('on', b.dataset.cwtf === CW.tf)); cwDraw(); clearInterval(CW.timer); CW.timer = setInterval(cwDraw, 2000); }
  function closeChartWin() { $('cw').classList.remove('show'); clearInterval(CW.timer); }
  (() => {
    const cw = $('cw'); if (!cw) return;
    $('cwX').addEventListener('click', () => { closeChartWin(); });
    window.addEventListener('popstate', () => { if (cw.classList.contains('show')) closeChartWin(); });
    $('cwTfs').addEventListener('click', e => { const b = e.target.closest('[data-cwtf]'); if (!b) return; if (b.dataset.cwtf === '+') CW.n = Math.round(CW.n * 0.75); else if (b.dataset.cwtf === '-') CW.n = Math.round(CW.n * 1.35); else { CW.tf = b.dataset.cwtf; CW.off = 0; LS.set('cwTf', CW.tf); document.querySelectorAll('#cwTfs [data-cwtf]').forEach(x => x.classList.toggle('on', x === b)); } cwDraw(); });
    const cv = $('cwCanvas'); let t0 = null, d0 = null, n0 = 0, o0 = 0;
    cv.addEventListener('touchstart', e => { if (e.touches.length === 2) { d0 = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); n0 = CW.n; } else { t0 = e.touches[0].clientX; o0 = CW.off; } }, { passive: true });
    cv.addEventListener('touchmove', e => { if (e.touches.length === 2 && d0) { const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); CW.n = Math.round(n0 * d0 / d); cwDraw(); } else if (t0 !== null) { const cwid = (cv.clientWidth - 74) / CW.n; CW.off = Math.round(o0 + (e.touches[0].clientX - t0) / cwid); cwDraw(); } }, { passive: true });
    cv.addEventListener('touchend', () => { t0 = null; d0 = null; });
    let md = null; cv.addEventListener('mousedown', e => { md = e.clientX; o0 = CW.off; }); window.addEventListener('mouseup', () => { md = null; }); cv.addEventListener('mousemove', e => { if (md === null) return; const cwid = (cv.clientWidth - 74) / CW.n; CW.off = Math.round(o0 + (e.clientX - md) / cwid); cwDraw(); });
    cv.addEventListener('wheel', e => { e.preventDefault(); CW.n = Math.round(CW.n * (e.deltaY > 0 ? 1.15 : 0.87)); cwDraw(); }, { passive: false });
    window.addEventListener('resize', cwDraw);
    $('hdNews').addEventListener('click', openNewsCenter); $('hdChart').addEventListener('click', openChartWin);
    setInterval(() => { try { breakingWatch(); } catch { } }, 30e3);
    setTimeout(() => loadAnalysts(), 8000); setInterval(() => loadAnalysts(true), 2 * 3600e3);
  })();
  /* ======================= V19: candles · levels headlines · news status · sessions · signal/opportunity history (IndexedDB) · opportunity scanner ======================= */
  const PIP = 0.1; // gold: 1 pip = $0.10 (MT5 convention); points shown as $ too
  const pips = usd => Math.round(usd / PIP);
  const MCTF = ['1m', '5m', '15m', '1h', '4h'], MCN = { '1m': 'M1', '5m': 'M5', '15m': 'M15', '1h': 'H1', '4h': 'H4' }, TFMS = { '1m': 60e3, '3m': 180e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3 };
  st.mcTf = LS.get('mcTf', '15m');
  function sbars(tf) { if (!st.data || !st.data.bars || !st.data.bars[tf]) return []; const off = st.offNow ? st.offNow.off : 0; return st.data.bars[tf].map(b => ({ t: b.t, o: b.o + off, h: b.h + off, l: b.l + off, c: b.c + off, v: b.v })); }
  /* ---------- candle patterns ---------- */
  const PAT = {
    HAMMER: ['🔨 Hammer', 'bull', 'Lambi neeche ki wick (body ka 2 guna+), choti body upar. Neeche bechne walon ne dabaya, khareedaron ne wapas upar band karwaya — neeche ki taraf thakan. Support ya din ke low par zyada maani rakhta hai.'],
    STAR: ['🌠 Shooting star', 'bear', 'Lambi upar ki wick, choti body neeche. Upar khareedaron ne dhakela, bechne walon ne wapas neeche band karwaya — upar ki taraf thakan. Resistance ya din ke high par zyada maani rakhta hai.'],
    BULLENG: ['🟢 Bullish engulfing', 'bull', 'Hari candle ne pichli laal candle ki poori body nigal li — khareedaron ne control le liya. Neeche ke level par zyada mazboot.'],
    BEARENG: ['🔴 Bearish engulfing', 'bear', 'Laal candle ne pichli hari candle ki poori body nigal li — bechne walon ne control le liya. Upar ke level par zyada mazboot.'],
    DOJI: ['➕ Doji', 'neutral', 'Open aur close taqreeban barabar — khareedar aur bechne wale barabar, faisla nahi hua. Agli candle direction batayegi.'],
    MARU: ['🧱 Strong candle (marubozu)', 'trend', 'Body poori candle jitni, wick na hone ke barabar — ek taraf ka zor. Momentum ka ishara.']
  };
  const IMPORTANT_PAT = new Set(['HAMMER', 'STAR', 'BULLENG', 'BEARENG']);
  function patternOf(b, p) {
    const r = b.h - b.l; if (!(r > 0)) return null; const body = Math.abs(b.c - b.o), up = b.h - Math.max(b.o, b.c), lo = Math.min(b.o, b.c) - b.l;
    if (p) { const pb = Math.abs(p.c - p.o); if (p.c < p.o && b.c > b.o && b.o <= p.c && b.c >= p.o && body > pb) return 'BULLENG'; if (p.c > p.o && b.c < b.o && b.o >= p.c && b.c <= p.o && body > pb) return 'BEARENG'; }
    if (lo >= 2 * body && up <= 0.3 * r && body <= 0.4 * r) return 'HAMMER';
    if (up >= 2 * body && lo <= 0.3 * r && body <= 0.4 * r) return 'STAR';
    if (body <= 0.1 * r) return 'DOJI';
    if (body >= 0.85 * r) return 'MARU';
    return null;
  }
  function miniCandles() {
    const tf = st.mcTf, B = sbars(tf); if (B.length < 6) return '<div class="mc"><small class="muted">Candles aa rahi hain…</small></div>';
    const now = Date.now(), last = B[B.length - 1], forming = last.t + TFMS[tf] > now, xs = B.slice(-4), pv = B[B.length - 5];
    const hi = Math.max(...xs.map(b => b.h)), lo = Math.min(...xs.map(b => b.l)), pad = (hi - lo) * 0.08 || 0.5, H = 120, W = 150, Y = v => 6 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 12), cw = 22, gap = 12;
    let svg = `<svg viewBox="0 0 ${W + 58} ${H}" class="mcsvg">`;
    xs.forEach((b, i) => { const x = 8 + i * (cw + gap), up = b.c >= b.o, isF = forming && i === xs.length - 1, pat = isF ? null : patternOf(b, i ? xs[i - 1] : pv), imp = pat && IMPORTANT_PAT.has(pat), col = up ? '#26a69a' : '#ef5350';
      svg += `<g class="mcc${imp ? ' imp' : ''}${isF ? ' frm' : ''}" data-mci="${i}"><rect x="${x - 4}" y="0" width="${cw + 8}" height="${H}" fill="transparent"/>${imp ? `<rect x="${x - 3}" y="${fx(Y(b.h) - 3, 1)}" width="${cw + 6}" height="${fx(Y(b.l) - Y(b.h) + 6, 1)}" rx="4" class="glow"/>` : ''}<line x1="${x + cw / 2}" x2="${x + cw / 2}" y1="${fx(Y(b.h), 1)}" y2="${fx(Y(b.l), 1)}" stroke="${col}" stroke-width="2"/><rect x="${x}" y="${fx(Y(Math.max(b.o, b.c)), 1)}" width="${cw}" height="${fx(Math.max(1.5, Math.abs(Y(b.o) - Y(b.c))), 1)}" fill="${isF ? 'none' : col}" stroke="${col}" stroke-width="${isF ? 2 : 0}" ${isF ? 'stroke-dasharray="3 2"' : ''}/><line x1="${x + cw}" x2="${W + 2}" y1="${fx(Y(b.c), 1)}" y2="${fx(Y(b.c), 1)}" class="cl"/></g>`; });
    svg += `<line x1="${W + 4}" x2="${W + 4}" y1="4" y2="${H - 4}" class="ruler"/>`;
    const labs = xs.map((b, i) => ({ y: Y(b.c), v: b.c, f: forming && i === xs.length - 1 })).sort((a, b) => a.y - b.y); let lastY = -99;
    labs.forEach(l => { const y = Math.max(l.y, lastY + 11); lastY = y; svg += `<text x="${W + 8}" y="${fx(y + 4, 1)}" class="${l.f ? 'lf' : ''}">${fx(l.v, 1)}</text>`; });
    svg += '</svg>';
    const left = forming ? Math.max(0, Math.round((last.t + TFMS[tf] - now) / 1000)) : 0;
    return `<div class="mc"><div class="mctf">${MCTF.map(k => `<button data-mctf="${k}" class="${k === tf ? 'on' : ''}">${MCN[k]}</button>`).join('')}</div>${svg}<small class="mcst">${forming ? `🕯️ Akhri candle FORMING · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} baqi` : 'Saari candles CLOSED'}</small></div>`;
  }
  function candleInfo(i) {
    const tf = st.mcTf, B = sbars(tf), xs = B.slice(-4), b = xs[i]; if (!b) return; const prev = i ? xs[i - 1] : B[B.length - 5], forming = i === xs.length - 1 && b.t + TFMS[tf] > Date.now(), pat = forming ? null : patternOf(b, prev), dp = dpOf(st.sym);
    const r = b.h - b.l, body = Math.abs(b.c - b.o), mk = st.mk[st.sym], lv = mk && mk.map ? mk.map.levels : [], near = lv.filter(l => Math.abs(l.p - (pat && PAT[pat][1] === 'bear' ? b.h : b.l)) <= Math.max(2, 0.3 * ((mk && mk.ms.atr1h) || 10))).sort((a, c) => Math.abs(a.p - b.c) - Math.abs(c.p - b.c))[0];
    const L = [`<p><b>${MCN[tf]} candle · ${pkt(b.t)} PKT</b> — ${forming ? '<b class="warn">FORMING (abhi bani nahi, badal sakti hai)</b>' : '<b>CLOSED</b>'}</p>`,
      `<p>Open ${fx(b.o, dp)} · High ${fx(b.h, dp)} · Low ${fx(b.l, dp)} · Close <b>${fx(b.c, dp)}</b> · ${b.c >= b.o ? '<b class="good">+' : '<b class="bad">−'}$${fx(Math.abs(b.c - b.o), 2)}</b> (${pips(Math.abs(b.c - b.o))} pips)</p>`,
      `<p>Body ${r ? fx(body / r * 100, 0) : 0}% · upar ki wick $${fx(b.h - Math.max(b.o, b.c), 2)} · neeche ki wick $${fx(Math.min(b.o, b.c) - b.l, 2)}</p>`];
    if (pat) L.push(`<h3>${PAT[pat][0]}</h3><p>${PAT[pat][2]}</p>${near ? `<p>📍 Ye ${esc(near.n)} (${fx(near.p, dp)}) ke paas bani — level par pattern zyada maani rakhta hai.</p>` : '<p>📍 Kisi bare level ke paas nahi — is ka wazan kam hai.</p>'}<p class="muted">⚠️ Akeli candle trade ka signal nahi. App ka tested signal ⭐ LONG = 1 ghante ki hammer/shooting star 24h low/high par (71–72%).</p>`);
    else if (!forming) L.push('<p>Koi khaas pattern nahi.</p>');
    openReader(null, `<div class="detail">${L.join('')}</div>`, `🕯️ ${MCN[tf]} candle${pat ? ' — ' + PAT[pat][0] : ''}`);
  }
  st.patSeen = LS.get('patSeen', {});
  function patternWatch() { // blink + inbox once per closed important candle on M15/H1/H4
    for (const tf of ['15m', '1h', '4h']) { const B = sbars(tf); if (B.length < 3) continue; const now = Date.now(), i = B[B.length - 1].t + TFMS[tf] > now ? B.length - 2 : B.length - 1, b = B[i], pat = patternOf(b, B[i - 1]);
      if (!pat || !IMPORTANT_PAT.has(pat) || st.patSeen[tf] === b.t) continue; st.patSeen[tf] = b.t; LS.set('patSeen', st.patSeen);
      st.patFlash = { tf, pat, t: now, bt: b.t }; if (tf === '15m') continue; marketSoft(st.sym, `🕯️ ${PAT[pat][0]} bana — ${MCN[tf]} (${pkt(b.t)})`, `${PAT[pat][2].split('—')[0]} Close ${fx(b.c, 2)}. Ye confirmation candle hai, akela signal nahi.`, 'pat-' + tf, 'soft'); }
  }
  /* ---------- levels headlines ---------- */
  function levelHeadlines(mk, px) {
    const out = []; if (!mk || !isNum(px)) return out; const ms = mk.ms, a = ms.atr1h || 12, lv = mk.map ? mk.map.levels : [], sv = mkStrength(mk), lad = ladder(mk, px).all;
    const up = lv.filter(l => l.p > px).sort((x, y) => x.p - y.p)[0], dn = lv.filter(l => l.p < px).sort((x, y) => y.p - x.p)[0], dz = lad.find(r => r.cls === 'dz' && px >= r.lo && px <= r.hi);
    if (dz) out.push(['bad', '⚠️ DANGER ZONE – HIGH RISK', dz.why]);
    if (ms.breakout && /BREAKOUT/.test(ms.regime)) out.push(['warn', ms.regime === 'BREAKOUT_UP' ? '🚀 BREAKOUT – CONFIRMATION REQUIRED' : '📉 BREAKDOWN – CONFIRMATION REQUIRED', 'Range toot gayi; 15-min candle bahar band ho kar retest hold ho tab tasdeeq. Peeche bhaagna test mein ghaate mein raha.']);
    if (up && up.p - px <= 0.3 * a) out.push(['warn', `CAUTION: PRICE APPROACHING RESISTANCE ${fx(up.p, 1)} (${up.k})`, 'Rukawat qareeb — BUY ka risk barha hua; rejection candle aaye to SELL side ka imkaan.']);
    if (dn && px - dn.p <= 0.3 * a) out.push(['warn', `CAUTION: PRICE APPROACHING SUPPORT ${fx(dn.p, 1)} (${dn.k})`, 'Sahara qareeb — SELL ka risk barha hua; rejection candle aaye to BUY side ka imkaan.']);
    if (!dz && ms.trend > 0 && dn && px - dn.p <= 0.5 * a && sv > -20) out.push(['good', `🟢 BUY ZONE ACTIVE — ${dn.k} ${fx(dn.p, 1)} ke upar`, 'Trend upar aur price support ke paas — BUY setups yahan banti hain (entry sirf signal / confirmation candle par).']);
    if (!dz && ms.trend < 0 && up && up.p - px <= 0.5 * a && sv < 20) out.push(['bad', `🔴 SELL ZONE ACTIVE — ${up.k} ${fx(up.p, 1)} ke neeche`, 'Trend neeche aur price resistance ke paas — SELL setups yahan banti hain.']);
    if (sv >= 45) out.push(['good', '💪 BUYERS DOMINATING', `Market ki taqat +${sv}.`]); else if (sv <= -45) out.push(['bad', '💪 SELLERS DOMINATING', `Market ki taqat ${sv}.`]);
    if (!out.length) out.push(['', '➖ Levels ke beech — koi zone active nahi', `Upar ${up ? up.k + ' ' + fx(up.p, 1) : '—'} · neeche ${dn ? dn.k + ' ' + fx(dn.p, 1) : '—'}`]);
    return out;
  }
  /* ---------- news: live status, reaction, terms ---------- */
  const KEYEV = /FOMC|Fed|Federal Funds|Powell|Press Conference|CPI|PCE|Non-Farm|NFP|Unemployment|Jobless|GDP|Retail Sales|PPI|ISM|JOLTS|ADP/i;
  function priceAtT(t) { const B = sbars('1m'); for (let i = B.length - 1; i >= 0; i--) if (B[i].t <= t) return B[i]; return null; }
  function reaction(e) { const b0 = priceAtT(e.t - 60e3), px = (curPrice(st.sym) || {}).price; if (!b0 || !isNum(px)) return null; const out = { base: b0.c, now: px - b0.c };
    for (const m of [5, 15, 30, 60]) { if (Date.now() < e.t + m * 60e3) break; const b = priceAtT(e.t + m * 60e3); if (b) out['m' + m] = b.c - b0.c; } return out; }
  function evStatus(e, now) { const dur = /Press Conference|Speaks|Testimony/i.test(e.title) ? 60 : 30;
    if (now >= e.t && now < e.t + dur * 60e3) return /Press Conference|Speaks|Testimony/i.test(e.title) ? ['live', 'ONGOING'] : ['live', 'RELEASED · reaction live'];
    if (e.t > now && e.t - now <= 30 * 60e3) return ['soon', 'HIGH IMPACT – VOLATILITY EXPECTED'];
    if (e.t > now) return ['up', 'UPCOMING']; return ['past', 'DONE']; }
  function usdGoldLine() { const m = st.macro, c = m && m.dxy ? m.dxy.ch4Pct : null; if (!isNum(c)) return null; return c < -0.1 ? ['good', 'USD WEAKENING – GOLD BULLISH'] : c > 0.1 ? ['bad', 'USD STRENGTHENING – GOLD BEARISH'] : ['', 'USD STEADY – GOLD NEUTRAL']; }
  function newsLive() { const now = Date.now(), cal = (N.state.calendar || []).filter(e => /High|Medium/.test(e.impact) && (e.country === 'US' || e.country === 'USD' || !e.country)); return cal.map(e => ({ e, s: evStatus(e, now) })).filter(x => x.s[0] === 'live' || x.s[0] === 'soon').sort((a, b) => a.e.t - b.e.t); }
  function openEvent(t) {
    const e = (N.state.calendar || []).find(x => x.t === +t); if (!e) return; const now = Date.now(), s = evStatus(e, now), r = e.t <= now ? reaction(e) : null, dp = dpOf(st.sym), vd = newsVerdict(e);
    const L = [`<p><b>${esc(e.title)}</b> · ${pkt(e.t)} PKT · ${e.impact === 'High' ? '<b class="bad">BARI (high impact)</b>' : 'medium'} · <b>${s[1]}</b></p>`,
      `<p>Forecast <b>${esc(String(e.forecast ?? '—'))}</b> · Previous ${esc(String(e.previous ?? '—'))} · Actual <b>${e.actual != null && e.actual !== '' ? esc(String(e.actual)) : 'feed mein abhi nahi (free calendar actual nahi deta — neeche gold ka asli reaction dekhein)'}</b></p>`,
      `<h3>Ye news kya hai</h3><p>${esc(usdGuide(e.title))}</p>`];
    if (vd) L.push(`<p>🧾 ${esc(vd)}</p>`);
    if (r) { const dir = r.now > 1 ? 'good' : r.now < -1 ? 'bad' : ''; L.push(`<h3>Gold ka asli reaction (live data)</h3><p>Release se pehle ${fx(r.base, dp)} → abhi <b class="${dir}">${r.now >= 0 ? '+' : '−'}$${fx(Math.abs(r.now), 2)} (${pips(Math.abs(r.now))} pips)</b></p><p>${[5, 15, 30, 60].filter(m => isNum(r['m' + m])).map(m => `${m} min: ${r['m' + m] >= 0 ? '+' : '−'}$${fx(Math.abs(r['m' + m]), 1)}`).join(' · ') || 'Abhi 5 min nahi guzre'}</p><p><b>${r.now > 3 ? 'Gold UPAR react kar raha — aam tor par iska matlab USD kamzor / news gold ke haq mein (GOLD BULLISH).' : r.now < -3 ? 'Gold NEECHE react kar raha — aam tor par USD mazboot / news gold ke khilaf (GOLD BEARISH).' : 'Abhi saaf reaction nahi — pehle 5–15 min ke jhatke dono taraf ho sakte hain.'}</b></p>`); }
    else L.push(`<p>${e.t > now ? `⏳ ${pktIn(e.t)}. Release ke waqt 2–5 min spread barh jata hai aur dono taraf jhatke aate hain — pehle se khuli trade ka stop check karein.` : ''}</p>`);
    openReader(null, `<div class="detail">${L.join('')}</div>`, `📰 ${e.title}`);
  }
  /* ---------- sessions ---------- */
  function sessWindows(now) {
    const ss = E.sessions(now), map = {}; for (const s of ss.list) { if (s.key === 'syd') continue; const len = (s.close - s.open) * 60; let start;
      if (s.open) start = now - (len - s.minsToClose) * 60e3; else start = now + s.minsToOpen * 60e3 - 24 * 3600e3; start = Math.round(start / 60e3) * 60e3; map[s.key] = { ...s, start, end: start + len * 60e3, live: s.open }; }
    return map;
  }
  function sessStats(w) {
    const B = sbars('5m').filter(b => b.t >= w.start && b.t < w.end); if (!B.length) return null; const o = B[0].o, h = Math.max(...B.map(b => b.h)), l = Math.min(...B.map(b => b.l)), c = w.live ? ((curPrice(st.sym) || {}).price ?? B[B.length - 1].c) : B[B.length - 1].c;
    return { o, h, l, c, ch: c - o, pct: (c - o) / o * 100, range: h - l, pos: h > l ? (c - l) / (h - l) : 0.5, n: B.length, avgR: B.reduce((a, b) => a + b.h - b.l, 0) / B.length };
  }
  function sessCondition(s, prev, mk) {
    const out = []; if (!s) return [['', '⏳ Data nahi']]; const a5 = (mk && mk.ms.atr5) || 2;
    if (s.avgR > 1.35 * a5) out.push(['warn', '⚡ HIGH VOLATILITY']);
    if (prev && s.h > prev.h && s.h - prev.h <= 5 && s.c < prev.h) out.push(['bad', '🎣 LIQUIDITY HUNT (upar ka sweep)']); else if (prev && s.l < prev.l && prev.l - s.l <= 5 && s.c > prev.l) out.push(['good', '🎣 LIQUIDITY HUNT (neeche ka sweep)']);
    else if (prev && s.c > prev.h + 3) out.push(['good', '🚀 BREAKOUT (pichle session ke high ke upar)']); else if (prev && s.c < prev.l - 3) out.push(['bad', '📉 BREAKDOWN (pichle session ke low ke neeche)']);
    if (Math.abs(s.ch) < 0.25 * s.range) out.push(['', '↔️ RANGE-BOUND / CONSOLIDATION']); else out.push(s.ch > 0 ? ['good', '📈 BULLISH MOMENTUM'] : ['bad', '📉 BEARISH MOMENTUM']);
    out.push(s.pos > 0.65 ? ['good', '🟢 BUYERS ACTIVE'] : s.pos < 0.35 ? ['bad', '🔴 SELLERS ACTIVE'] : ['', '⚖️ Buyers = Sellers']);
    return out;
  }
  function sessData() { const now = Date.now(), W = sessWindows(now), order = ['asia', 'ldn', 'ny'], mk = st.mk[st.sym], res = {}; let prev = null;
    // previous session for each: asia→ previous NY, ldn → asia, ny → ldn
    const prevOf = { asia: 'ny', ldn: 'asia', ny: 'ldn' };
    for (const k of order) { const w = W[k]; if (!w) continue; res[k] = { w, s: sessStats(w) }; }
    for (const k of order) { if (!res[k]) continue; const pk = prevOf[k], p = res[pk]; const ps = p && p.w.start < res[k].w.start ? p.s : null; res[k].prev = ps; res[k].cond = sessCondition(res[k].s, ps, mk); }
    return res; }
  const SN = { asia: '🌏 Asian', ldn: '🇬🇧 London', ny: '🇺🇸 New York' };
  function openSessions() {
    const D_ = sessData(), dp = dpOf(st.sym), mk = st.mk[st.sym], sv = mkStrength(mk), px = (curPrice(st.sym) || {}).price;
    const card = k => { const x = D_[k]; if (!x) return ''; const s = x.s, w = x.w; return `<div class="sesbox ${w.live ? 'live' : ''}"><div class="sh"><b>${SN[k]}</b><span>${w.live ? `🔴 LIVE · ${Math.floor(w.minsToClose / 60)}h ${w.minsToClose % 60}m baqi` : `${pkt(w.start)}–${pkt(w.end)} PKT`}</span></div>${s ? `<div class="sgrid"><div><small>Open</small><b>${fx(s.o, dp)}</b></div><div><small>${w.live ? 'Abhi' : 'Close'}</small><b>${fx(s.c, dp)}</b></div><div><small>High</small><b class="bad">${fx(s.h, dp)}</b></div><div><small>Low</small><b class="good">${fx(s.l, dp)}</b></div></div><p class="schg ${s.ch >= 0 ? 'good' : 'bad'}">${s.ch >= 0 ? '▲ +' : '▼ −'}$${fx(Math.abs(s.ch), 2)} · ${pips(Math.abs(s.ch))} pips · ${s.pct >= 0 ? '+' : ''}${fx(s.pct, 2)}% · range $${fx(s.range, 1)}</p><div class="sconds">${x.cond.map(c => `<i class="${c[0]}">${c[1]}</i>`).join('')}</div>${x.prev ? `<small class="muted">Pichla session: H ${fx(x.prev.h, dp)} · L ${fx(x.prev.l, dp)}</small>` : ''}` : '<p class="muted">Is session ka data abhi nahi (weekend / shuru nahi hua).</p>'}</div>`; };
    const liveK = ['ny', 'ldn', 'asia'].find(k => D_[k] && D_[k].w.live), L = D_[liveK];
    let crux = 'Abhi koi bara session live nahi — market patla, moves chhote aur jhooti breakout zyada.';
    if (L && L.s) { const s = L.s; crux = `${SN[liveK]} session mein gold ${s.ch >= 0 ? 'upar' : 'neeche'} ${fx(Math.abs(s.ch), 1)} dollar (${pips(Math.abs(s.ch))} pips) chal chuka hai. Price session range ke ${s.pos > 0.65 ? 'upar wale hisse mein — khareedar haavi' : s.pos < 0.35 ? 'neeche wale hisse mein — bechne wale haavi' : 'beech mein — dono barabar'}. ${isNum(sv) ? `Market ki taqat ${sv > 0 ? '+' : ''}${sv}. ` : ''}${L.cond.map(c => c[1].replace(/^[^A-Z]+/, '')).join(', ')}.`; }
    const K = [['Asian High', D_.asia && D_.asia.s && D_.asia.s.h], ['Asian Low', D_.asia && D_.asia.s && D_.asia.s.l], ['London High', D_.ldn && D_.ldn.s && D_.ldn.s.h], ['London Low', D_.ldn && D_.ldn.s && D_.ldn.s.l], ['NY High', D_.ny && D_.ny.s && D_.ny.s.h], ['NY Low', D_.ny && D_.ny.s && D_.ny.s.l]].filter(x => isNum(x[1]));
    const W_ = sessWindows(Date.now()), nk = ['asia', 'ldn', 'ny'].filter(k => W_[k] && !W_[k].live).sort((a, b) => (W_[a].minsToOpen || 1e9) - (W_[b].minsToOpen || 1e9))[0];
    const html = `${liveK ? `<h3>🧭 Is session mein gold — upar ya neeche?</h3>${sessLeanHTML(liveK)}` : ''}${nk ? `<h3>⏭ Agla session ${SN[nk]}</h3>${sessLeanHTML(nk)}` : ''}<div class="scrux"><small>ABHI SESSION MEIN KYA HO RAHA HAI</small><p>${esc(crux)}</p></div>${['asia', 'ldn', 'ny'].map(card).join('')}<h3>📍 Session levels</h3><div class="slv">${K.map(x => `<div class="${x[1] > px ? 'res' : 'sup'}"><span>${x[0]}</span><b>${fx(x[1], dp)}</b><small>${x[1] > px ? '+' : ''}${fx(x[1] - px, 1)}</small></div>`).join('')}</div><p class="muted">Pips: gold mein 1 pip = $0.10. Session ke waqt PKT mein (Asian 5 am–2 pm, London 1 pm–10 pm, NY 6 pm–3 am, sardi).</p>`;
    openReader(null, `<div class="detail">${html}</div>`, '🕐 Trading sessions — live');
  }
  /* ===================== V27: ANALYSE · key levels · level verdict · session lean · real summary ===================== */
  const LV_RANK = { POH: 10, POL: 10, POC: 9, RN: 8, VAH: 7, VAL: 7, P: 6, R1: 6, S1: 6, tPOC: 5, R2: 4, S2: 4 };
  /* only the levels that matter for a trade: nearest 3 above + 3 below, weak ones (R3/R4/S3/S4) dropped,
     levels closer than $2 merged (the more important one stays) */
  function keyLevels(mk, px) {
    const all = (mk && mk.map ? mk.map.levels : []).filter(l => isNum(l.p) && LV_RANK[l.k]).map(l => ({ ...l, rank: LV_RANK[l.k] })).sort((a, b) => b.rank - a.rank), kept = [];
    for (const l of all) { const c = kept.find(x => Math.abs(x.p - l.p) < 2); if (c) { c.also = (c.also || []).concat(l.k); continue; } kept.push(l); }
    const up = kept.filter(l => l.p > px).sort((a, b) => a.p - b.p).slice(0, 3), dn = kept.filter(l => l.p <= px).sort((a, b) => b.p - a.p).slice(0, 3);
    return up.concat(dn);
  }
  /* how price behaved at a level in the last 2 days (15m candles): touched → held (came back) or broke (closed through) */
  function lvRecord(p) {
    const B = sbars('15m').slice(-192); let held = 0, broke = 0, last = -99;
    for (let i = 1; i < B.length - 1; i++) { const b = B[i]; if (!(b.l <= p + 1 && b.h >= p - 1) || i - last < 4) continue; last = i;
      const side = Math.sign(B[i - 1].c - p) || 1, nx = B.slice(i, i + 4); if (!nx.length) continue;
      if (nx.some(x => (x.c - p) * side < -1.5)) broke++; else held++; }
    return { held, broke, n: held + broke };
  }
  /* what to do at one level: role (BUY/SELL), with/against trend, entry now or wait, a ready plan, invalidation */
  function lvVerdict(l, px, mk) {
    const ms = mk.ms, a = ms.atr1h || 12, dp = dpOf(st.sym), res = l.p > px, side = res ? 'SELL' : 'BUY', d = res ? -1 : 1, dist = Math.abs(l.p - px), withT = ms.trend === d, rec = lvRecord(l.p), nb = newsBlock();
    const near = dist <= Math.max(2.5, 0.3 * a), why = (LV_WHY[l.k] || [l.n || l.k, ''])[0];
    const e = l.p - d * 1, sl = l.p + (res ? 1 : -1) * Math.max(4, 0.35 * a), tp1 = e + d * 10, tp2 = e + d * 15;
    let verdict, cls;
    if (nb) { verdict = `⛔ ABHI NAHI — news window (${nb})`; cls = 'bad'; }
    else if (!near) { verdict = `⏳ ABHI NAHI — price $${fx(dist, 1)} door hai. Yahan aaye to dobara dekhein.`; cls = ''; }
    else if (withT) { verdict = `✅ ${side} ki jagah — trend ke SAATH. 5-min/15-min candle yahan se ${res ? 'neeche' : 'upar'} mud kar band ho tab entry.`; cls = 'good'; }
    else { verdict = `⚠️ ${side} trend ke KHILAF — kamzor. Behtar: yahan ${res ? 'upar' : 'neeche'} toot kar 15-min candle band ho to ${res ? 'BUY' : 'SELL'} (breakout) ka intezar.`; cls = 'warn'; }
    const recTxt = rec.n ? `Pichle 2 din: ${rec.n} dafa chhua — ${rec.held} dafa ruka/mura, ${rec.broke} dafa toota${rec.held > rec.broke ? ' (mazboot level)' : rec.broke > rec.held ? ' (kamzor — toot-ta raha)' : ''}.` : 'Pichle 2 din price yahan nahi aayi.';
    return `<div class="lvv ${cls}"><b>${verdict}</b></div>
      <p>🧱 <b>${esc(l.k)}${l.also ? ' + ' + esc(l.also.join(', ')) : ''}</b> — ${esc(why)}. Ye ${res ? '<b class="bad">RESISTANCE (upar)</b> — SELL ke liye' : '<b class="good">SUPPORT (neeche)</b> — BUY ke liye'} best hai.</p>
      <p>📍 Price is se $${fx(dist, 1)} ${res ? 'neeche' : 'upar'} · rujhaan ${ms.trend > 0 ? 'UPAR' : 'NEECHE'} (${withT ? 'is level ke saath' : 'is level ke khilaf'}).</p>
      <p>📋 <b>Plan agar mude:</b> ${side} ${fx(e, dp)} · SL ${fx(sl, dp)} (−$${fx(Math.abs(e - sl), 1)}) · TP1 ${fx(tp1, dp)} (+$10) · TP2 ${fx(tp2, dp)} (+$15). <b>Ghalat kab:</b> 15-min candle ${fx(l.p + (res ? 1 : -1) * 2, dp)} ke ${res ? 'upar' : 'neeche'} band ho.</p>
      <p class="muted">📊 ${recTxt} Ye level ka plan hai — tested signal nahi; faisla aap ka.</p>`;
  }
  /* session lean: trend 1h/4h + dollar + news + how this session moved on past days. Honest: a lean, not a forecast */
  function ema(arr, n) { const k = 2 / (n + 1); let e = arr[0]; for (const v of arr) e = v * k + e * (1 - k); return e; }
  function sessRecord(key) {
    const W = sessWindows(Date.now())[key]; if (!W) return null; const B = sbars('1h'), out = [];
    for (let k = 1; k <= 25 && out.length < 15; k++) { const s = W.start - k * 864e5, e = W.end - k * 864e5, x = B.filter(b => b.t >= s && b.t < e); if (x.length < 3) continue;
      out.push({ ch: x[x.length - 1].c - x[0].o, r: Math.max(...x.map(b => b.h)) - Math.min(...x.map(b => b.l)) }); }
    if (!out.length) return null; const up = out.filter(x => x.ch > 0).length;
    return { n: out.length, up, upPct: up / out.length, avgR: out.reduce((a, x) => a + x.r, 0) / out.length, avgCh: out.reduce((a, x) => a + x.ch, 0) / out.length };
  }
  function sessLean(key) {
    const mk = st.mk[st.sym]; if (!mk) return null; const ms = mk.ms, why = []; let sc = 0;
    sc += ms.trend; why.push(`1h rujhaan ${ms.trend > 0 ? 'UPAR (+)' : 'NEECHE (−)'}`);
    const c4 = sbars('4h').map(b => b.c); if (c4.length > 60) { const t4 = ema(c4.slice(-120), 20) > ema(c4.slice(-120), 50) ? 1 : -1; sc += t4; why.push(`4h rujhaan ${t4 > 0 ? 'UPAR (+)' : 'NEECHE (−)'}`); }
    const dx = st.macro && st.macro.dxy ? st.macro.dxy.ch4Pct : null; if (isNum(dx) && Math.abs(dx) >= 0.08) { sc += dx > 0 ? -1 : 1; why.push(`Dollar 4h ${dx > 0 ? '+' : ''}${fx(dx, 2)}% → gold ke ${dx > 0 ? 'khilaf (−)' : 'haq mein (+)'}`); }
    try { const ns = N.summarize(); if (ns && ns.confidence > 0.15 && Math.abs(ns.bias) > 0.15) { sc += Math.sign(ns.bias); why.push(`Khabrein gold ke ${ns.bias > 0 ? 'haq mein (+)' : 'khilaf (−)'}`); } } catch { }
    const rec = sessRecord(key); if (rec && rec.n >= 6) { const b = rec.upPct >= 0.62 ? 0.5 : rec.upPct <= 0.38 ? -0.5 : 0; sc += b; why.push(`Pichle ${rec.n} din ye session ${rec.up} dafa upar band (${fx(rec.upPct * 100, 0)}%)`); }
    const lean = sc >= 1.5 ? ['▲ UPAR ka jhukao', 'good'] : sc <= -1.5 ? ['▼ NEECHE ka jhukao', 'bad'] : ['↔ Saaf nahi — range ka imkaan', ''];
    return { lean, sc, why, rec };
  }
  function sessLeanHTML(key) {
    const L = sessLean(key); if (!L) return ''; const r = L.rec;
    return `<div class="lvv ${L.lean[1]}"><b>${SN[key]}: ${L.lean[0]}</b></div><ul class="reasons">${L.why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${r ? `<p>📏 Is session ki aam range ~$${fx(r.avgR, 0)} (pichle ${r.n} din).</p>` : ''}<p class="muted">Ye jhukao hai, pakki peshgoi nahi — iska alag test nahi hua. Trade sirf level/signal par.</p>`;
  }
  /* week: open, high/low so far, typical weekly range from the last 6 full weeks (4h bars) */
  function weekInfo() {
    const B = sbars('4h'); if (B.length < 60) return null; const wk = t => Math.floor(((t + 2 * 3600e3) / 864e5 + 3) / 7), g = new Map();
    for (const b of B) { const k = wk(b.t); if (!g.has(k)) g.set(k, []); g.get(k).push(b); }
    const ks = [...g.keys()].sort((a, b) => a - b), cur = g.get(ks[ks.length - 1]), full = ks.slice(-7, -1).map(k => g.get(k)).filter(x => x.length >= 20);
    const rng = x => Math.max(...x.map(b => b.h)) - Math.min(...x.map(b => b.l)), avg = full.length ? full.reduce((a, x) => a + rng(x), 0) / full.length : null;
    const o = cur[0].o, h = Math.max(...cur.map(b => b.h)), l = Math.min(...cur.map(b => b.l));
    return { o, h, l, avg, n: full.length, done: avg ? (h - l) / avg : null, lo: avg ? h - avg : null, hi: avg ? l + avg : null };
  }
  function chg(hours) { const B = sbars('1h'), px = (curPrice(st.sym) || {}).price; if (!B.length || !isNum(px)) return null; const t = Date.now() - hours * 3600e3, b = B.find(x => x.t >= t); return b ? px - b.o : null; }
  /* the Analyse window (short) and the Summary (full): what is happening, why, what next */
  function tajziaHTML(full) {
    const sym = st.sym, mk = st.mk[sym], dp = dpOf(sym), px = (curPrice(sym) || {}).price, now = Date.now(); if (!mk || !isNum(px)) return '<p>Market data load ho raha hai…</p>';
    const ms = mk.ms, KL = keyLevels(mk, px), up = KL.filter(l => l.p > px).sort((a, b) => a.p - b.p)[0], dn = KL.filter(l => l.p <= px).sort((a, b) => b.p - a.p)[0], H = [];
    const sig = st.sigs.find(x => !x.weak && !x.rejected && !x.off && sigStatus(x)[1] === 'act'), tr = st.myTrade, nb = newsBlock(), nx = st.news && st.news.next;
    H.push(`<div class="ss-price"><b>${fx(px, dp)}</b><span>${st.offNow ? 'PMEX' : 'Binance'} · ${pkt(now)} PKT · ${esc(REG[ms.regime][0])}</span></div>`);
    // 1) where is price
    const dU = up ? up.p - px : null, dD = dn ? px - dn.p : null, at = dU !== null && dU <= 3 ? ['res', up] : dD !== null && dD <= 3 ? ['sup', dn] : null;
    H.push(`<h3>📍 Price kahan hai</h3><p>${at ? (at[0] === 'res' ? `<b class="bad">RESISTANCE par</b> — ${esc(at[1].k)} ${fx(at[1].p, dp)} sirf $${fx(dU, 1)} upar.` : `<b class="good">SUPPORT par</b> — ${esc(at[1].k)} ${fx(at[1].p, dp)} sirf $${fx(dD, 1)} neeche.`) : 'Do levels ke beech — koi level qareeb nahi.'} Upar resistance <b class="bad">${up ? `${fx(up.p, dp)} (${esc(up.k)})` : '—'}</b>${isNum(dU) ? ` +$${fx(dU, 1)}` : ''} · neeche support <b class="good">${dn ? `${fx(dn.p, dp)} (${esc(dn.k)})` : '—'}</b>${isNum(dD) ? ` −$${fx(dD, 1)}` : ''}.</p>`);
    // 2) what is the market doing
    H.push(`<h3>📡 Market kya kar rahi hai</h3><p>${esc(REG[ms.regime][2] || REG[ms.regime][0])}. 15 min ${ms.d15 >= 0 ? '+' : ''}${fx(ms.d15, 1)} · 1 ghanta ${ms.d60 >= 0 ? '+' : ''}${fx(ms.d60, 1)} · rujhaan (1h) <b class="${ms.trend > 0 ? 'good' : 'bad'}">${ms.trend > 0 ? 'UPAR' : 'NEECHE'}</b> · taqat ${mkStrength(mk)}.</p>`);
    // 3) what to do now
    let todo;
    if (tr) todo = `Aap ki <b>${tr.side}</b> trade chal rahi hai — trade card dekhein; nayi trade na kholein.`;
    else if (nb) todo = `<b class="bad">⛔ Abhi entry nahi</b> — news window: ${esc(nb)}.`;
    else if (sig) todo = `<b class="${sig.side === 'BUY' ? 'good' : 'bad'}">${esc(sig.kindTxt || '')} ${sig.side} VALID</b> — entry ${fx(sig.entry, dp)} · SL ${fx(sig.stop, dp)} · TP1 ${fx(sig.t1, dp)} (tested ~${fx((sig.pWin || 0) * 100, 0)}%).`;
    else if (at && ((at[0] === 'res' && ms.trend < 0) || (at[0] === 'sup' && ms.trend > 0))) { const s = at[0] === 'res' ? 'SELL' : 'BUY', d = s === 'BUY' ? 1 : -1, e = at[1].p - d, sl = at[1].p - d * Math.max(4, 0.35 * ms.atr1h);
      todo = `<b class="${d > 0 ? 'good' : 'bad'}">${s} ki jagah (trend ke saath)</b> — 5-min candle ${at[1].k} se ${d > 0 ? 'upar' : 'neeche'} mud kar band ho to: entry ~${fx(e, dp)} · SL ${fx(sl, dp)} · TP $10/$15. Bina rejection candle ke entry na lein.`; }
    else if (at) todo = `<b class="warn">⚠️ Trend ke khilaf level</b> — yahan ulti trade kamzor. ${at[0] === 'res' ? `${fx(at[1].p, dp)} ke upar 15-min close ho to BUY` : `${fx(at[1].p, dp)} ke neeche 15-min close ho to SELL`} ka intezar.`;
    else { const tgt = ms.trend > 0 ? dn : up; todo = `⏳ <b>Intezar</b> — beech mein entry ka faida kam. ${tgt ? `Trend ${ms.trend > 0 ? 'UPAR' : 'NEECHE'} hai: price ${fx(tgt.p, dp)} (${esc(tgt.k)}) tak aaye aur mude to <b>${ms.trend > 0 ? 'BUY' : 'SELL'}</b>.` : ''}`; }
    H.push(`<h3>👉 Abhi kya karein</h3><p>${todo}</p>`);
    // 4) consequences / scenarios
    const sc = planLines(sym, mk.sc, ms).slice(0, full ? 4 : 2); if (sc.length) H.push(`<h3>🔀 Agar–to</h3><ul class="reasons">${sc.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
    H.push(`<p>🕐 Agla 1 ghanta aam range <b>${fx(ms.exp1h.lo, dp)} – ${fx(ms.exp1h.hi, dp)}</b>${nx ? ` · 📰 agli bari news <b>${pkt(nx.t)} ${esc(nx.title)}</b>` : ''}</p>`);
    if (!full) return H.join('');
    // 5) WHY did it move
    const c24 = chg(24), c5d = chg(120), why = [];
    if (isNum(c24)) why.push(`24 ghante: ${c24 >= 0 ? '+' : '−'}$${fx(Math.abs(c24), 1)} · 5 din: ${isNum(c5d) ? `${c5d >= 0 ? '+' : '−'}$${fx(Math.abs(c5d), 1)}` : '—'}.`);
    const dx = st.macro && st.macro.dxy; if (dx && isNum(dx.ch4Pct)) why.push(`💵 Dollar (DXY) 4 ghante ${dx.ch4Pct >= 0 ? '+' : ''}${fx(dx.ch4Pct, 2)}% — ${Math.abs(dx.ch4Pct) < 0.08 ? 'flat, asar kam' : dx.ch4Pct > 0 ? 'dollar mazboot = gold par dabao' : 'dollar kamzor = gold ko sahara'}.`);
    try { const hl = (st.news && st.news.breaking ? st.news.breaking : []).filter(h => now - h.t < 18 * 3600e3 && Math.abs(h.s) >= 0.15).slice(0, 3);
      for (const h of hl) why.push(`${h.s > 0 ? '🟢 gold ke haq mein' : '🔴 gold ke khilaf'}: "${h.title}" (${h.source}, ${pkt(h.t)})`); } catch { }
    for (const x of levelHeadlines(mk, px).filter(x => /TOOT|BREAK|DOMINAT|ZONE/.test(x[1])).slice(0, 2)) why.push(`🧱 ${x[1]}`);
    H.push(`<h3>❓ Gold ${isNum(c24) && c24 < 0 ? 'kyun gira' : 'kyun chadha'}</h3><ul class="reasons">${why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
    // 6) sessions
    const W = sessWindows(now), liveK = ['ny', 'ldn', 'asia'].find(k => W[k] && W[k].live), nextK = ['asia', 'ldn', 'ny'].filter(k => W[k] && !W[k].live).sort((a, b) => (W[a].minsToOpen || 1e9) - (W[b].minsToOpen || 1e9))[0];
    if (liveK) H.push(`<h3>🕐 Abhi ka session</h3>${sessLeanHTML(liveK)}`);
    if (nextK) H.push(`<h3>⏭ Agla session (${pkt(now + (W[nextK].minsToOpen || 0) * 60e3)} PKT)</h3>${sessLeanHTML(nextK)}`);
    // 7) week
    const wi = weekInfo(); if (wi) H.push(`<h3>📅 Is hafta</h3><p>Hafte ka open ${fx(wi.o, dp)} → abhi ${fx(px, dp)} (<b class="${px >= wi.o ? 'good' : 'bad'}">${px >= wi.o ? '+' : '−'}$${fx(Math.abs(px - wi.o), 1)}</b>). Is hafte high ${fx(wi.h, dp)} · low ${fx(wi.l, dp)} (range $${fx(wi.h - wi.l, 0)}).</p>${wi.avg ? `<p>Pichle ${wi.n} hafton ki aam range ~$${fx(wi.avg, 0)}. ${wi.done >= 1 ? 'Is hafte ki aam range <b>poori ho chuki</b> — naye bare move ka imkaan kam, ulti harkat (pullback) zyada.' : `Abhi tak ${fx(wi.done * 100, 0)}% — baqi hafte ki mumkin had: <b>${fx(wi.lo, dp)} – ${fx(wi.hi, dp)}</b>.`}${new Date(now + 5 * 3600e3).getUTCDay() === 5 ? ' Aaj Friday — hafta band hone se pehle trade band karein.' : ''}</p>` : ''}`);
    H.push(`<p class="muted">Jhukao aur ranges pichle data ke averages hain — pakki peshgoi nahi. Popup sirf tested signals (50%+) par.</p>`);
    return H.join('');
  }
  function openAnalyse() { openReader(null, `<div class="detail ss tajzia">${tajziaHTML(false)}<p><button class="btn ghost" id="tzFull">📋 Poora tajzia (kyun · session · hafta)</button></p></div>`, '🎯 Abhi ka jaiza');
    setTimeout(() => { const b = $('tzFull'); if (b) b.onclick = openTajzia; }, 0); }
  function openTajzia() { openReader(null, `<div class="detail ss tajzia">${tajziaHTML(true)}</div>`, '📋 Summary — kya ho raha hai, kyun, aage kya'); }
  /* ---------- permanent history: IndexedDB (all signals + opportunities) ---------- */
  const HDB = { db: null, cache: [], ready: null };
  HDB.ready = new Promise(res => { try { const rq = indexedDB.open('mg5db', 1); rq.onupgradeneeded = () => { const d = rq.result; if (!d.objectStoreNames.contains('hist')) d.createObjectStore('hist', { keyPath: 'id' }); };
    rq.onsuccess = () => { HDB.db = rq.result; const tx = HDB.db.transaction('hist', 'readonly').objectStore('hist').getAll(); tx.onsuccess = () => { HDB.cache = (tx.result || []).sort((a, b) => b.t - a.t); res(true); }; tx.onerror = () => res(false); };
    rq.onerror = () => { HDB.cache = LS.get('hist', []); res(false); }; } catch { HDB.cache = LS.get('hist', []); res(false); } });
  function hPut(r) { const i = HDB.cache.findIndex(x => x.id === r.id); if (i >= 0) HDB.cache[i] = r; else HDB.cache.unshift(r);
    try { if (HDB.db) HDB.db.transaction('hist', 'readwrite').objectStore('hist').put(r); } catch { }
    LS.set('hist', HDB.cache.slice(0, 300)); } // copy of the newest 300 for cloud sync / export safety
  const T3R = { big: 2, quality: 2.5, zone: null };
  function histFromSig(o) { const d = o.side === 'BUY' ? 1 : -1, risk = Math.abs(o.entry - o.stop) || 1;
    const t1 = o.t1, t2 = isNum(o.t2) && o.t2 !== o.t1 ? o.t2 : o.entry + d * 1.5 * risk, t3 = o.kind === 'zone' ? o.entry + d * 20 : o.entry + d * (T3R[o.kind] || 2) * risk;
    return { id: 'S:' + (o.key || o.t), src: 'signal', kind: o.kind, type: o.kindTxt || o.kind, side: o.side, t: o.t || Date.now(), entry: o.entry, sl: o.stop, t1, t2, t3, tf: { zone: 'M5', big: 'M5', quality: 'H1' }[o.kind] || 'M5', limit: !!o.limit, validUntil: o.validUntil || (Date.now() + 30 * 60e3), holdUntil: (o.t || Date.now()) + (o.holdH ? o.holdH * 3600e3 : o.timeStop ? o.timeStop * 60e3 : 4 * 3600e3), acc: o.pWin || null, weak: !!o.weak, reason: ((o.plan && o.plan.reasons) || []).slice(0, 6).map(x => String(x).replace(/<[^>]+>/g, '')), session: E.sessions().activity, status: 'ACTIVE', hit: {}, pnl: 0 }; }
  /* candle-by-candle outcome: fill → VALIDATED, T1 → stop to entry, T2, T3, SL, EXPIRED; P/L in $ and pips */
  function hEval(r) {
    if (r.final) return false; const now = Date.now(), d = r.side === 'BUY' ? 1 : -1, B = sbars('1m').concat([]).filter(b => b.t >= r.t - 60e3), px = (curPrice(st.sym) || {}).price; let ch = false, sl = r.hit.t1 ? r.entry : r.sl;
    if (!B.length && !isNum(px)) return false;
    const steps = B.map(b => [b.t, b.h, b.l]); if (isNum(px)) steps.push([now, px, px]);
    for (const [t, h, l] of steps) { if (t < (r.lastT || 0)) continue;
      const fav = d > 0 ? h : l, adv = d > 0 ? l : h;
      if (r.hit.fill && t < Math.floor(r.hit.fill / 60e3) * 60e3) continue; // V27: candles before the fill never count
      if (!r.hit.fill) { const inZone = r.zoneLo != null ? (l <= r.zoneHi && h >= r.zoneLo) : r.limit ? (adv - r.entry) * d <= 0.3 : true; if (inZone) { r.hit.fill = t; ch = true; } else if (t > r.validUntil) { r.final = 'EXPIRED'; r.status = 'EXPIRED'; r.endT = t; r.pnl = 0; return true; } else continue; }
      if ((adv - sl) * d <= 0) { r.hit.sl = t; r.final = r.hit.t1 ? (r.hit.t2 ? 'TP2 + BE' : 'TP1 + BE') : 'STOP LOSS HIT'; r.status = r.final; r.pnl = r.hit.t2 ? (r.t2 - r.entry) * d : r.hit.t1 ? (r.t1 - r.entry) * d * 0.5 : (r.sl - r.entry) * d; r.endT = t; return true; }
      const fillBar = r.limit && t < Math.floor(r.hit.fill / 60e3) * 60e3 + 60e3; // V22 rule: LIMIT → TP not in the fill minute
      if (!fillBar && !r.hit.t1 && (fav - r.t1) * d >= 0) { r.hit.t1 = t; sl = r.entry; r.status = 'TARGET 1 HIT'; r.pnl = (r.t1 - r.entry) * d * 0.5; ch = true; }
      if (r.hit.t1 && !r.hit.t2 && (fav - r.t2) * d >= 0) { r.hit.t2 = t; r.status = 'TARGET 2 HIT'; r.pnl = (r.t2 - r.entry) * d; ch = true; } // V42: locked P/L shown while the runner continues
      if (r.hit.t2 && !isNum(r.t3)) { r.final = 'TARGET 2 HIT'; r.status = r.final; r.pnl = (r.t2 - r.entry) * d; r.endT = t; return true; }
      if (r.hit.t2 && !r.hit.t3 && (fav - r.t3) * d >= 0) { r.hit.t3 = t; r.status = 'TARGET 3 HIT'; r.final = 'TARGET 3 HIT'; r.pnl = (r.t3 - r.entry) * d; r.endT = t; return true; }
      if (!r.hit.t1 && !r.hit.val && (fav - r.entry) * d >= 0.5 * Math.abs(r.entry - r.sl)) { r.hit.val = t; r.status = 'VALIDATED'; ch = true; }
    }
    r.lastT = Math.max(r.lastT || 0, B.length ? B[B.length - 1].t : 0);
    if (r.hit.fill && now > r.holdUntil) { const cur = isNum(px) ? (px - r.entry) * d : 0; r.final = r.hit.t1 ? r.status : 'EXPIRED'; r.status = r.final; r.pnl = r.hit.t2 ? (r.t2 - r.entry) * d : r.hit.t1 ? (r.t1 - r.entry) * d * 0.5 + 0.5 * Math.max(0, cur) : cur; r.endT = now; return true; }
    if (r.hit.fill && r.status === 'ACTIVE') { r.status = 'ACTIVE'; }
    return ch;
  }
  function hEvalAll() { if (!st.leader) return; let n = 0; for (const r of HDB.cache) { if (r.final) continue; if (Date.now() - r.t > 3 * 864e5) { if (!r.final) { r.final = r.hit.fill ? r.status : 'EXPIRED'; r.status = r.final; hPut(r); } continue; } if (hEval(r)) { hPut(r); n++; } } if (n) { renderOpp(); } }
  function hCancel(id, why) { const r = HDB.cache.find(x => x.id === id); if (!r || r.final) return; r.final = 'CANCELLED'; r.status = 'CANCELLED'; r.why = why; r.endT = Date.now(); hPut(r); }
  const STC = { ACTIVE: 'act', VALIDATED: 'val', 'TP1 + BE': 'win', 'TP2 + BE': 'win', 'TARGET 1 HIT': 'win', 'TARGET 2 HIT': 'win', 'TARGET 3 HIT': 'win', 'STOP LOSS HIT': 'loss', EXPIRED: 'exp', CANCELLED: 'exp', INFO: 'exp' };
  function hRow(r) { const dp = dpOf(st.sym), d = r.side === 'BUY' ? 1 : -1, px = (curPrice(st.sym) || {}).price, cur = !r.final && r.hit.fill && isNum(px) ? (px - r.entry) * d : null, pl = r.final ? r.pnl : cur;
    return `<div class="hrow h-${STC[r.status] || 'exp'}" data-hid="${esc(r.id)}"><div class="hr1"><b class="sd ${r.side === 'BUY' ? 'buy' : 'sell'}">${r.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</b><span>${esc(r.type)} · ${r.tf}</span><i class="hst">${esc(r.status)}${r.weak ? ' · ℹ️ sirf maloomat' : ''}</i></div>
      <div class="hr2"><small>${new Date(r.t + 5 * 3600e3).toISOString().slice(0, 10)} ${pkt(r.t)}</small><span>Entry <b>${r.zoneLo != null ? `${fx(r.zoneLo, dp)}–${fx(r.zoneHi, dp)}` : fx(r.entry, dp)}</b> · SL <b class="bad">${fx(r.sl, dp)}</b> · T1 ${fx(r.t1, dp)} · T2 ${fx(r.t2, dp)}${isNum(r.t3) ? ` · T3 ${fx(r.t3, dp)}` : ''}</span>
      <span>${r.hit.t1 ? '✅T1 ' : ''}${r.hit.t2 ? '✅T2 ' : ''}${r.hit.t3 ? '✅T3 ' : ''}${r.hit.sl ? (r.hit.t1 ? '↩ SL entry par ' : '❌ SL ') : ''}${!r.hit.fill && !r.final ? '⏳ entry ka intezar ' : ''}${isNum(pl) ? `<b class="${pl >= 0 ? 'good' : 'bad'}">${pl >= 0 ? '+' : '−'}${Math.abs(pips(pl))} pips ($${fx(Math.abs(pl), 2)})${r.final ? '' : ' live'}</b>` : ''}${r.acc ? ` · tested ${fx(r.acc * 100, 0)}%` : r.src === 'opp' ? ' · UNTESTED' : ''}</span></div></div>`; }
  function hStats(xs) { const done = xs.filter(r => r.final && r.final !== 'CANCELLED'), filled = done.filter(r => r.hit.fill), w = filled.filter(r => r.hit.t1).length, l = filled.filter(r => r.hit.sl && !r.hit.t1).length, net = filled.reduce((a, r) => a + (r.pnl || 0), 0);
    return { n: xs.length, done: done.length, filled: filled.length, w, l, exp: done.filter(r => r.final === 'EXPIRED').length, net, wr: filled.length ? w / filled.length : null }; }
  function openHistory(filter) {
    filter = filter || st.hFilter || 'all'; st.hFilter = filter; const xs = HDB.cache.filter(r => filter === 'all' ? true : filter === 'sig' ? r.src === 'signal' && !r.weak : filter === 'opp' ? r.src === 'opp' : filter === 'win' ? !!r.hit.t1 : filter === 'loss' ? r.final === 'STOP LOSS HIT' : filter === 'exp' ? r.final === 'EXPIRED' : true);
    const S = hStats(xs), byType = {}; xs.forEach(r => { (byType[r.type] = byType[r.type] || []).push(r); });
    let html = `<div class="hfil">${[['all', 'Sab'], ['sig', '⚡ Signals'], ['opp', '🎯 Opportunities'], ['win', '✅ Target'], ['loss', '❌ SL'], ['exp', '⚫ Expired']].map(f => `<button data-hf="${f[0]}" class="${f[0] === filter ? 'on' : ''}">${f[1]}</button>`).join('')}</div>
      <div class="hsum"><div><small>Kul</small><b>${S.n}</b></div><div><small>Entry mili</small><b>${S.filled}</b></div><div><small>T1+ hit</small><b class="good">${S.w}${S.wr != null ? ` (${fx(S.wr * 100, 0)}%)` : ''}</b></div><div><small>SL</small><b class="bad">${S.l}</b></div><div><small>Expired</small><b>${S.exp}</b></div><div><small>Net</small><b class="${S.net >= 0 ? 'good' : 'bad'}">${S.net >= 0 ? '+' : '−'}${Math.abs(pips(S.net))} pips</b></div></div>
      <details class="htype"><summary>📊 Type ke hisaab se accuracy</summary>${Object.entries(byType).map(([k, v]) => { const s = hStats(v); return `<p>${esc(k)}: ${s.filled} entries · T1+ ${s.w} · SL ${s.l} · ${s.wr != null ? fx(s.wr * 100, 0) + '%' : '—'} · net ${s.net >= 0 ? '+' : '−'}${Math.abs(pips(s.net))} pips</p>`; }).join('') || '<p>—</p>'}</details>
      <p><button class="btn ghost" id="hCsv">⬇️ Export CSV</button></p><div class="hlist">${xs.slice(0, 200).map(hRow).join('') || '<p>Abhi koi record nahi — naye signals / opportunities yahan permanently save honge.</p>'}</div><p class="muted">Qaida: T1 hit hone par SL entry par (breakeven) mana jata hai; P/L = jis target tak pahuncha. Records phone ke database (IndexedDB) mein permanent; Export / ☁ account se backup.</p>`;
    openReader(null, `<div class="detail" id="hBox">${html}</div>`, '📜 Signal & opportunity history');
  }
  function hDetail(id) { const r = HDB.cache.find(x => x.id === id); if (!r) return; const dp = dpOf(st.sym);
    openReader(null, `<div class="detail">${hRow(r)}<h3>Wajah</h3><ul>${(r.reason || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li>—</li>'}</ul><p>Session: ${esc(r.session || '—')}${r.cond ? ` · Market: ${esc(r.cond)}` : ''}</p><p>Status timeline: ${[['fill', 'Entry'], ['val', 'Validated'], ['t1', 'T1'], ['t2', 'T2'], ['t3', 'T3'], ['sl', 'SL']].filter(k => r.hit[k[0]]).map(k => `${k[1]} ${pkt(r.hit[k[0]])}`).join(' → ') || 'abhi kuch nahi'}${r.endT ? ` · khatam ${pkt(r.endT)}` : ''}</p><p class="muted">Valid till ${pkt(r.validUntil)} · trade max ${pkt(r.holdUntil)} tak${r.why ? ' · ' + esc(r.why) : ''}</p></div>`, `📜 ${r.type} ${r.side}`); }
  function hCsv() { const cols = ['date_pkt', 'time_pkt', 'source', 'type', 'side', 'tf', 'entry', 'zone_lo', 'zone_hi', 'sl', 't1', 't2', 't3', 'status', 'fill', 't1_hit', 't2_hit', 't3_hit', 'sl_hit', 'pnl_usd', 'pnl_pips', 'tested_acc', 'session', 'reason'];
    const q = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = HDB.cache.map(r => { const iso = new Date(r.t + 5 * 3600e3).toISOString(); return [iso.slice(0, 10), iso.slice(11, 16), r.src, r.type, r.side, r.tf, r.entry, r.zoneLo, r.zoneHi, r.sl, r.t1, r.t2, r.t3, r.status, !!r.hit.fill, !!r.hit.t1, !!r.hit.t2, !!r.hit.t3, !!r.hit.sl, r.final ? fx(r.pnl, 2) : '', r.final ? pips(r.pnl) : '', r.acc ?? '', r.session, (r.reason || []).join(' | ')].map(q).join(','); });
    const res = saveFile(`MetalGuardian_history_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv', [cols.join(','), ...rows].join('\n')); toast(String(res).startsWith('ERR') ? 'Save nahi hua: ' + res : 'History CSV save ho gayi (Downloads/MetalGuardian)'); }
  /* ---------- opportunity scanner ---------- */
  const OPP_TEST = { 'Trend Continuation': { acc: 0.51, n: 37, txt: '⚠️ RE-TEST: 51% (1-minute data) — dashboard par nahi' }, 'Reversal Opportunity': { acc: 0.51, n: 172, txt: '⚠️ RE-TEST: 51% (10 mahine, 1-minute) — dashboard par nahi' }, 'Support Bounce': { acc: 0.32, n: 83, txt: '⚠️ TEST: sirf 32% (asli volume par, 76 din) — dashboard par nahi' }, 'Resistance Rejection': { acc: 0.32, n: 83, txt: '⚠️ TEST: sirf 32% (asli volume par, 76 din) — dashboard par nahi' }, 'Liquidity Sweep': { acc: null, txt: '⚠️ test mein kamzor (deep sweep entries ghaate mein)' }, 'Momentum Breakout': { acc: null, txt: '⚠️ breakout ke peeche bhaagna test mein ghaate mein — sirf retest par' }, 'Momentum Breakdown': { acc: null, txt: '⚠️ breakdown ke peeche bhaagna test mein ghaate mein — sirf retest par' } };
  st.opps = []; st.oppNewT = 0;
  function mkOpp(o) { const d = o.side === 'BUY' ? 1 : -1, e = o.entry, risk = Math.abs(e - o.sl); o.t1 = o.t1 ?? e + d * risk; o.t2 = o.t2 ?? e + d * 2 * risk; o.pips1 = pips(Math.abs(o.t1 - e)); o.pips2 = pips(Math.abs(o.t2 - e)); o.test = OPP_TEST[o.type] || { acc: null, txt: 'UNTESTED — live record ban raha hai' }; return o; }
  function scanOpps() {
    const sym = st.sym, mk = st.mk[sym], an = st.an, px = (curPrice(sym) || {}).price, now = Date.now(); if (!mk || !isNum(px) || !D.spotMarketOpen()) { st.opps = []; return; }
    const ms = mk.ms, I = window.MGI, out = [], sess = E.sessions().activity, lv = mk.map ? mk.map.levels : [], cond = `${REG[ms.regime][0]} · taqat ${mkStrength(mk)}`;
    const B5 = sbars('5m').filter(b => b.t + 300e3 <= now), B15 = sbars('15m').filter(b => b.t + 900e3 <= now), B1 = sbars('1h').filter(b => b.t + 3600e3 <= now), B4 = sbars('4h');
    if (B5.length < 30 || B15.length < 60 || B1.length < 90) { st.opps = []; return; }
    const c15 = B15.map(b => b.c), c1 = B1.map(b => b.c), c4 = B4.map(b => b.c), last = a => a[a.length - 1];
    const e15a = last(I.ema(c15, 20)), e15b = last(I.ema(c15, 50)), r15 = I.rsi(c15, 14), rs = last(r15), rsP = r15[r15.length - 2], e1a = last(I.ema(c1, 20)), e1b = last(I.ema(c1, 80)), m1 = I.macd(c1), hist = m1.hist || m1.histogram || [], h1 = last(hist), h1p = hist[hist.length - 2], e4a = c4.length > 60 ? last(I.ema(c4, 20)) : null, e4b = c4.length > 60 ? last(I.ema(c4, 50)) : null, a15 = ms.atr15 || 4, a1 = ms.atr1h || 12;
    const tfDir = [e15a > e15b ? 1 : -1, e1a > e1b ? 1 : -1, e4a != null ? (e4a > e4b ? 1 : -1) : 0];
    const dirTxt = `M15 ${tfDir[0] > 0 ? '▲' : '▼'} · H1 ${tfDir[1] > 0 ? '▲' : '▼'} · H4 ${tfDir[2] > 0 ? '▲' : tfDir[2] < 0 ? '▼' : '—'}`, base = { t: now, sess, cond, mtf: dirTxt };
    // 1) tested signals currently valid → Trend Continuation / Reversal / scalps
    for (const s of st.sigs.filter(x => now - x.t < 6 * 3600e3 && !x.weak && sigStatus(x)[1] === 'act')) out.push(mkOpp({ ...base, key: 'SIG:' + s.key, type: s.kind === 'big' ? 'Trend Continuation' : s.kind === 'quality' ? 'Reversal Opportunity' : s.side === 'BUY' ? 'Support Bounce' : 'Resistance Rejection', scalp: s.kind !== 'quality', side: s.side, tf: s.kind === 'quality' ? 'H1' : 'M5', entry: s.entry, sl: s.stop, t1: s.t1, t2: isNum(s.t2) && s.t2 !== s.t1 ? s.t2 : null, confirm: 'CONFIRMED', reason: [`App ka ${s.kindTxt} signal (tested) abhi VALID hai.`], validUntil: s.validUntil || now + 30 * 60e3 }));
    // 2) support bounce / resistance rejection: last closed 5m candle rejects a level
    { const b = last(B5), r = b.h - b.l; if (r > 0) for (const l of lv) { if (l.k === 'RN') continue;
      if (b.l <= l.p + 1 && b.c >= l.p + 1.5 && (Math.min(b.o, b.c) - b.l) >= 0.4 * r && l.p - b.l <= 3) { const sl = Math.min(b.l, l.p) - 2, e = b.c; if (e - sl >= 4 && e - sl <= 14) out.push(mkOpp({ ...base, key: `SB:${l.k}:${b.t}`, type: 'Support Bounce', scalp: true, side: 'BUY', tf: 'M5', entry: e, zoneLo: e - 1.5, zoneHi: e + 0.5, sl, t1: e + 10, t2: e + 15, confirm: ms.trend > 0 ? 'CONFIRMED' : 'FORMING', reason: [`5-min candle ne ${l.n} (${fx(l.p, 1)}) ko chhoo kar neeche lambi wick chhodi aur upar band hui — khareedar wapas aaye.`, ms.trend > 0 ? '1h trend bhi upar — saath hai.' : '⚠️ 1h trend neeche — trend ke khilaf (test mein ghaata), sirf maloomat.'], validUntil: b.t + 300e3 + 15 * 60e3 })); break; }
      if (b.h >= l.p - 1 && b.c <= l.p - 1.5 && (b.h - Math.max(b.o, b.c)) >= 0.4 * r && b.h - l.p <= 3) { const sl = Math.max(b.h, l.p) + 2, e = b.c; if (sl - e >= 4 && sl - e <= 14) out.push(mkOpp({ ...base, key: `RR:${l.k}:${b.t}`, type: 'Resistance Rejection', scalp: true, side: 'SELL', tf: 'M5', entry: e, zoneLo: e - 0.5, zoneHi: e + 1.5, sl, t1: e - 10, t2: e - 15, confirm: ms.trend < 0 ? 'CONFIRMED' : 'FORMING', reason: [`5-min candle ne ${l.n} (${fx(l.p, 1)}) ko chhoo kar upar lambi wick chhodi aur neeche band hui — bechne wale wapas aaye.`, ms.trend < 0 ? '1h trend bhi neeche — saath hai.' : '⚠️ 1h trend upar — trend ke khilaf (test mein ghaata), sirf maloomat.'], validUntil: b.t + 300e3 + 15 * 60e3 })); break; } } }
    // 3) range trading
    if (ms.ranging && !/TREND|TEZI|MANDI|BREAKOUT/.test(ms.regime) && Math.abs(mkStrength(mk)) < 45 && isNum(ms.rangeH) && isNum(ms.rangeL) && ms.rangeH - ms.rangeL > 2 * a15) { const w = ms.rangeH - ms.rangeL, pos = (px - ms.rangeL) / w;
      if (pos <= 0.25) out.push(mkOpp({ ...base, key: `RNG:B:${Math.round(ms.rangeL)}`, type: 'Range Trading', scalp: false, side: 'BUY', tf: 'M15', entry: ms.rangeL + 0.12 * w, zoneLo: ms.rangeL, zoneHi: ms.rangeL + 0.25 * w, sl: ms.rangeL - 0.4 * a15, t1: ms.rangeL + 0.5 * w, t2: ms.rangeH - 0.1 * w, confirm: 'FORMING', reason: [`Market ${fx(ms.rangeL, 1)}–${fx(ms.rangeH, 1)} ki range mein ($${fx(w, 0)}). Price neeche wale 25% mein — range ke farsh se BUY, beech aur upar wala kinara target.`, 'Range toot jaye (15-min close neeche) to plan khatam.'], validUntil: now + 60 * 60e3 }));
      else if (pos >= 0.75) out.push(mkOpp({ ...base, key: `RNG:S:${Math.round(ms.rangeH)}`, type: 'Range Trading', scalp: false, side: 'SELL', tf: 'M15', entry: ms.rangeH - 0.12 * w, zoneLo: ms.rangeH - 0.25 * w, zoneHi: ms.rangeH, sl: ms.rangeH + 0.4 * a15, t1: ms.rangeL + 0.5 * w, t2: ms.rangeL + 0.1 * w, confirm: 'FORMING', reason: [`Market ${fx(ms.rangeL, 1)}–${fx(ms.rangeH, 1)} ki range mein. Price upar wale 25% mein — range ki chhat se SELL.`, 'Range toot jaye (15-min close upar) to plan khatam.'], validUntil: now + 60 * 60e3 }));
      else st.rangeInfo = { lo: ms.rangeL, hi: ms.rangeH }; }
    // 4) momentum breakout / breakdown → wait for retest; breakout retest when price is back at the edge
    if (/BREAKOUT/.test(ms.regime) && isNum(ms.rangeH)) { const up = ms.regime === 'BREAKOUT_UP', edge = up ? ms.rangeH : ms.rangeL, d = up ? 1 : -1, near = Math.abs(px - edge) <= 0.3 * a15 && (px - edge) * d >= -0.2 * a15;
      out.push(mkOpp({ ...base, key: `BO:${up ? 'U' : 'D'}:${Math.round(edge)}`, type: near ? 'Breakout Retest' : up ? 'Momentum Breakout' : 'Momentum Breakdown', scalp: false, side: up ? 'BUY' : 'SELL', tf: 'M15', entry: edge + d * 0.1 * a15, zoneLo: edge - (up ? 0.2 : 0.3) * a15, zoneHi: edge + (up ? 0.3 : 0.2) * a15, sl: edge - d * a15, confirm: near ? 'CONFIRMED' : 'FORMING', reason: [`4 ghante ki range ${up ? 'upar' : 'neeche'} toot gayi (${fx(edge, 1)}).`, near ? 'Price wapas toote level par aa kar tik rahi — retest entry.' : 'Peeche mat bhaagein — price wapas toote level tak aaye (retest) tab entry.'], validUntil: now + 60 * 60e3 })); }
    // 5) liquidity sweep: last closed 15m candle takes the previous session / yesterday high-low and closes back inside
    { const b = last(B15), SD = sessData(), refs = []; for (const k of ['asia', 'ldn', 'ny']) { const x = SD[k]; if (x && x.s && !x.w.live) refs.push([`${SN[k].replace(/^\S+ /, '')} high`, x.s.h, 1], [`${SN[k].replace(/^\S+ /, '')} low`, x.s.l, -1]); }
      if (mk.map) refs.push(['Kal ka high (POH)', mk.map.prevH, 1], ['Kal ka low (POL)', mk.map.prevL, -1]);
      for (const [n, p, s] of refs) { if (!isNum(p)) continue; if (s > 0 && b.h > p && b.h - p <= 5 && b.c < p) { out.push(mkOpp({ ...base, key: `LS:H:${b.t}`, type: 'Liquidity Sweep', scalp: false, side: 'SELL', tf: 'M15', entry: b.c, sl: b.h + 2, confirm: 'FORMING', reason: [`15-min candle ne ${n} (${fx(p, 1)}) ke upar ke stop-loss utha kar (sweep) wapas neeche band kiya.`], validUntil: b.t + 900e3 + 45 * 60e3 })); break; }
        if (s < 0 && b.l < p && p - b.l <= 5 && b.c > p) { out.push(mkOpp({ ...base, key: `LS:L:${b.t}`, type: 'Liquidity Sweep', scalp: false, side: 'BUY', tf: 'M15', entry: b.c, sl: b.l - 2, confirm: 'FORMING', reason: [`15-min candle ne ${n} (${fx(p, 1)}) ke neeche ke stop-loss utha kar (sweep) wapas upar band kiya.`], validUntil: b.t + 900e3 + 45 * 60e3 })); break; } } }
    // 6) short-term (M15): EMA20/50 + H1 trend aligned, RSI turns back from pullback
    if (tfDir[0] > 0 && tfDir[1] > 0 && rsP < 42 && rs >= 42) out.push(mkOpp({ ...base, key: `ST:B:${last(B15).t}`, type: 'Short-Term Buy', scalp: false, side: 'BUY', tf: 'M15', entry: px, sl: px - 1.2 * a15, confirm: 'FORMING', reason: ['M15 aur H1 dono ka rujhaan upar (EMA20 > EMA50/80).', `RSI(14, M15) ${fx(rsP, 0)} se ${fx(rs, 0)} — pullback ke baad wapas upar mud raha.`], validUntil: now + 45 * 60e3 }));
    if (tfDir[0] < 0 && tfDir[1] < 0 && rsP > 58 && rs <= 58) out.push(mkOpp({ ...base, key: `ST:S:${last(B15).t}`, type: 'Short-Term Sell', scalp: false, side: 'SELL', tf: 'M15', entry: px, sl: px + 1.2 * a15, confirm: 'FORMING', reason: ['M15 aur H1 dono ka rujhaan neeche.', `RSI(14, M15) ${fx(rsP, 0)} se ${fx(rs, 0)} — pullback ke baad wapas neeche mud raha.`], validUntil: now + 45 * 60e3 }));
    // 7) intraday (H1): H1 + H4 aligned, MACD rising, price at H1 EMA20
    if (tfDir[1] > 0 && tfDir[2] >= 0 && h1 > 0 && h1 > h1p && Math.abs(px - e1a) <= 0.3 * a1) out.push(mkOpp({ ...base, key: `ID:B:${last(B1).t}`, type: 'Intraday Buy', scalp: false, side: 'BUY', tf: 'H1', entry: e1a, zoneLo: e1a - 0.2 * a1, zoneHi: e1a + 0.2 * a1, sl: e1a - 1.2 * a1, confirm: 'FORMING', reason: ['H1 aur H4 rujhaan upar, MACD (H1) positive aur barh raha.', `Price H1 EMA20 (${fx(e1a, 1)}) par wapas — trend mein pullback.`], validUntil: now + 3 * 3600e3 }));
    if (tfDir[1] < 0 && tfDir[2] <= 0 && h1 < 0 && h1 < h1p && Math.abs(px - e1a) <= 0.3 * a1) out.push(mkOpp({ ...base, key: `ID:S:${last(B1).t}`, type: 'Intraday Sell', scalp: false, side: 'SELL', tf: 'H1', entry: e1a, zoneLo: e1a - 0.2 * a1, zoneHi: e1a + 0.2 * a1, sl: e1a + 1.2 * a1, confirm: 'FORMING', reason: ['H1 aur H4 rujhaan neeche, MACD (H1) negative aur gir raha.', `Price H1 EMA20 (${fx(e1a, 1)}) par wapas — trend mein pullback.`], validUntil: now + 3 * 3600e3 }));
    // scalp naming for 5m ones
    out.forEach(o => { if (o.scalp && o.tf === 'M5' && !/Continuation|Reversal/.test(o.type)) o.label = (o.side === 'BUY' ? 'Buy' : 'Sell') + ' Scalping · ' + o.type; else o.label = o.type; });
    // record new ones permanently
    const seen = new Set(HDB.cache.map(r => r.id)); let fresh = 0;
    // V20: hide UNTESTED opportunities that go against BOTH the H1 and H4 trend (10 Dec: both counter-trend BUY sweeps lost while gold fell after the Fed hike)
    const ns = N.summarize(), bias = ns && ns.confidence > 0.15 ? Math.sign(ns.bias) * (Math.abs(ns.bias) > 0.15 ? 1 : 0) : 0;
    for (const o of out) { const d = o.side === 'BUY' ? 1 : -1; if (o.key.startsWith('SIG:') || (o.test && o.test.acc >= 0.7)) continue; if ((tfDir[1] === -d && tfDir[2] === -d) || (bias === -d && tfDir[1] === -d)) o.counter = true; if (o.test && o.test.acc != null && o.test.acc < 0.55) o.counter = true; }
    const shown = out.filter(o => !o.counter);
    const cool = HDB.cache.filter(r => r.src === 'opp' && r.final === 'STOP LOSS HIT' && now - (r.endT || 0) < 60 * 60e3).map(r => r.type + r.side);
    for (let k = out.length - 1; k >= 0; k--) if (!out[k].key.startsWith('SIG:') && cool.includes(out[k].label + out[k].side)) { out[k].cool = true; out.splice(k, 1); }
    const dupOpp = o => HDB.cache.some(r => r.src === 'opp' && r.side === o.side && (r.type === o.label || r.type.split(' ·')[0] === o.label.split(' ·')[0]) && now - r.t < 90 * 60e3 && (!r.final || Math.abs(r.entry - o.entry) <= 6)); // V27: one move = one record
    const dupAny = o => HDB.cache.some(r => r.side === o.side && now - r.t < 30 * 60e3 && Math.abs(r.entry - o.entry) <= 3); // V34: same move from another scanner = one record
    const flipOf = o => HDB.cache.find(r => r.side !== o.side && !r.final && now - r.t < 15 * 60e3); // V34: no BUY↔SELL ping-pong within 15 min
    for (const o of out) { const id = 'O:' + o.key; if (o.key.startsWith('SIG:') || seen.has(id) || dupOpp(o) || dupAny(o)) continue;
      if (!o.validUntil || o.validUntil <= now + 60e3) continue; // V34: never record an opportunity that is already stale (app woke up late)
      const fl = flipOf(o); if (fl) { o.flip = true; o.reason = [`⚠️ Ulta ${fl.side} ${pkt(fl.t)} par aaya tha — 15 min ke andar ulta signal: alert nahi diya`, ...o.reason]; }
      fresh++; hPut({ flip: !!o.flip, id, src: 'opp', kind: 'opp', type: o.label, side: o.side, t: now, entry: o.entry, zoneLo: o.zoneLo ?? null, zoneHi: o.zoneHi ?? null, sl: o.sl, t1: o.t1, t2: o.t2, t3: null, tf: o.tf, limit: false, validUntil: o.validUntil, holdUntil: o.validUntil + ({ M5: 2, M15: 4, H1: 12 }[o.tf] || 4) * 3600e3, acc: o.test.acc, weak: !!o.counter, reason: o.counter ? [o.test && o.test.acc != null && o.test.acc < 0.55 ? '⚠️ Test mein kamzor' : '⚠️ H1/H4 trend ke KHILAF (test mein aksar ghaata)', ...o.reason] : o.reason, session: sess, cond: o.cond + ' · ' + o.mtf, confirm: o.confirm, status: 'ACTIVE', hit: {}, pnl: 0 }); }
    if (fresh) st.oppNewT = now;
    st.oppHidden = out.length - shown.length; st.opps = shown.sort((a, b) => (b.confirm === 'CONFIRMED') - (a.confirm === 'CONFIRMED') || (b.test.acc || 0.4) - (a.test.acc || 0.4)); st.oppMtf = dirTxt;
  }
  function renderOpp() {
    const box = $('qBox'); if (!box || document.hidden) return; const dp = dpOf(st.sym), o0 = st.opps[0], blink = Date.now() - st.oppNewT < 90e3, now = Date.now();
    const head = o0 ? `<div class="ophead ${o0.side === 'BUY' ? 'buy' : 'sell'}${blink ? ' blink' : ''}"><b>${o0.side}</b><span>${esc(o0.label)} · ${o0.tf}</span><i>${o0.confirm}</i></div>` : `<div class="ophead wait"><b>WAIT</b><span>${st.rangeInfo ? `Range ${fx(st.rangeInfo.lo, 1)}–${fx(st.rangeInfo.hi, 1)}: neeche ke kinare par BUY, upar par SELL zone` : 'Abhi koi opportunity nahi — market dekh raha hai'}${st.oppHidden ? ` · ${st.oppHidden} kamzor / trend ke khilaf wali chhupa di` : ''}</span></div>`;
    const cards = st.opps.slice(0, 6).map((o, i) => `<div class="opc ${o.side === 'BUY' ? 'buy' : 'sell'}" data-opi="${i}"><div class="o1"><b>${o.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</b><span>${esc(o.label)}</span><i class="${o.confirm === 'CONFIRMED' ? 'ok' : ''}">${o.confirm}</i></div><div class="o2">Entry <b>${o.zoneLo != null ? `${fx(o.zoneLo, dp)}–${fx(o.zoneHi, dp)}` : fx(o.entry, dp)}</b> · SL <b class="bad">${fx(o.sl, dp)}</b> · T1 <b class="good">${fx(o.t1, dp)}</b> (${o.pips1}p) · T2 ${fx(o.t2, dp)} (${o.pips2}p)</div><div class="o3">${o.tf} · ${esc(o.test.txt)} · valid ${Math.max(0, Math.round((o.validUntil - now) / 60e3))} min</div></div>`).join('');
    const hs = hStats(HDB.cache.filter(r => r.src === 'opp'));
    box.innerHTML = head + `<p class="opmtf">${esc(st.oppMtf || '')} · ${esc(E.sessions().activity)}</p>` + (cards || '') + `<div class="ophist"><button class="btn ghost" data-hopen="opp">📜 Opportunity history (${hs.n}) · live T1+ ${hs.wr != null ? fx(hs.wr * 100, 0) + '%' : '—'}</button></div>`;
    const qp = $('qPanel'); if (qp) qp.classList.toggle('blink', blink);
  }
  function openOpp(i) { const o = st.opps[i]; if (!o) return; const dp = dpOf(st.sym);
    openReader(null, `<div class="detail"><div class="ophead ${o.side === 'BUY' ? 'buy' : 'sell'}"><b>${o.side}</b><span>${esc(o.label)} · ${o.tf}</span><i>${o.confirm}</i></div>
      <p>Entry ${o.zoneLo != null ? `zone <b>${fx(o.zoneLo, dp)}–${fx(o.zoneHi, dp)}</b> (beech ${fx(o.entry, dp)})` : `<b>${fx(o.entry, dp)}</b>`} · SL <b class="bad">${fx(o.sl, dp)}</b> (${pips(Math.abs(o.entry - o.sl))} pips) · T1 <b class="good">${fx(o.t1, dp)}</b> (+${o.pips1} pips) · T2 ${fx(o.t2, dp)} (+${o.pips2} pips)</p>
      <h3>AI ne ye kyun pakra</h3><ul>${o.reason.map(r => `<li>${esc(r)}</li>`).join('')}<li>Timeframes: ${esc(o.mtf)}</li><li>Market: ${esc(o.cond)} · ${esc(o.sess)}</li></ul>
      <h3>Potential aur risk</h3><p>${esc(o.test.txt)}. Reward:risk T1 par ${fx(Math.abs(o.t1 - o.entry) / Math.abs(o.entry - o.sl), 2)} : 1. ${o.confirm === 'CONFIRMED' ? 'Shartein poori — plan ready.' : 'Abhi FORMING — tasdeeq (candle close / retest) ka intezar.'}</p>
      <p class="muted">Valid ${pkt(o.validUntil)} tak. Popup + alarm sirf 70%+ tested signals par aata hai; baqi opportunities yahan dikhti hain aur un ka nateeja history mein record hota hai taake aage test ho sakein.</p></div>`, `🎯 ${o.label}`); }
  document.addEventListener('click', e => {
    const tf = e.target.closest('[data-mctf]'); if (tf) { e.stopPropagation(); st.mcTf = tf.dataset.mctf; LS.set('mcTf', st.mcTf); renderDuo(); return; }
    const mc = e.target.closest('[data-mci]'); if (mc) { e.stopPropagation(); candleInfo(+mc.dataset.mci); return; }
    const ev = e.target.closest('[data-evt]'); if (ev) { openEvent(ev.dataset.evt); return; }
    const op = e.target.closest('[data-opi]'); if (op) { openOpp(+op.dataset.opi); return; }
    const ho = e.target.closest('[data-hopen]'); if (ho) { openHistory(ho.dataset.hopen); return; }
    const hf = e.target.closest('[data-hf]'); if (hf) { openHistory(hf.dataset.hf); return; }
    const hr = e.target.closest('[data-hid]'); if (hr && e.target.closest('#hBox')) { hDetail(hr.dataset.hid); return; }
    if (e.target.id === 'hCsv') { hCsv(); return; }
    const lh = e.target.closest('[data-lvh]'); if (lh) { openLevels(); return; }
  }, true);
  setInterval(() => { try { patternWatch(); } catch (e) { console.warn('pat', e); } }, 15e3);
  setInterval(() => { try { scanOpps(); renderOpp(); } catch (e) { console.warn('opp', e); } }, 30e3);
  setInterval(() => { try { hEvalAll(); } catch (e) { console.warn('hist', e); } }, 20e3);
  setTimeout(() => { try { scanOpps(); renderOpp(); } catch { } }, 9000);
  /* ===== V23 🟣 SCALP (own colour, own window). Engine: E.scalp15 — NY 15m EMA pullback with the 1h trend, SL $10 / TP $15, tested ~48% (+0.09R), thin edge, test mode. ===== */
  st.scl = LS.get('scl', null); st.scNow = null;
  /* V43 CROWD POSITIONING (Binance XAUUSDT perps): top traders' long/short (positions) vs all accounts (the crowd), each as a
     z-score against its last 7 days (30-min samples). dv = topZ − crowdZ, signed by the trade: > 1 = smart money leans our way
     AND the crowd leans the other way. Test (Feb–Dec 2026, 1-minute resolved, same live calculation, 5-min delay):
     🟣 tier-1 scalp with dv > 1 → 69 tr 58% +0.37R (thirds +0.41/+0.18/+0.53, train +0.30 / test +0.43); tier-1 with dv ≤ 1 →
     64 tr ~46% ≈ 0R. Windows 3/7/14 days and thresholds 0.5–1.5 all helped. Untested as a standalone signal (it lost alone). */
  const POS_STATS = { aplus: { n: 69, win: 0.58, avgR: 0.37 }, rest: { n: 64, win: 0.46, avgR: 0.01 } };
  async function loadPos() { try {
    const u = (ep, per, lim) => `https://fapi.binance.com/futures/data/${ep}?symbol=XAUUSDT&period=${per}&limit=${lim}`;
    const [th, ch, tn, cn] = await Promise.all([u('topLongShortPositionRatio', '30m', 337), u('globalLongShortAccountRatio', '30m', 337), u('topLongShortPositionRatio', '5m', 2), u('globalLongShortAccountRatio', '5m', 2)].map(x => fetch(x).then(r => r.json())));
    const z = (hist, now) => { const xs = hist.slice(0, -1).map(x => +x.longShortRatio), mu = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1)); return (+now.longShortRatio - mu) / (sd || 1); };
    const tL = tn[tn.length - 1], cL = cn[cn.length - 1]; if (!tL || !cL || th.length < 100) return;
    st.pos = { t: Date.now(), topZ: z(th, tL), crowdZ: z(ch, cL), crowdLong: +cL.longAccount, topLong: +tL.longAccount }; st.pos.dv = st.pos.topZ - st.pos.crowdZ; LS.set('pos', st.pos);
  } catch (e) { console.warn('pos', e); } }
  st.pos = LS.get('pos', null);
  function posGrade(dir) { const P = st.pos; if (!P || Date.now() - P.t > 20 * 60e3 || !isNum(P.dv)) return null; const v = P.dv * dir; return { v, aplus: v > 1, txt: `Bheed (sab accounts) ${fx(P.crowdLong * 100, 0)}% long · bare traders ${fx(P.topLong * 100, 0)}% long → farq ${v >= 0 ? '+' : ''}${fx(v, 1)}σ ${v > 1 ? 'HAMARE haq mein ✅' : v > 0 ? 'thora haq mein' : 'hamare KHILAF ⚠️'}` }; }
  window.__mgPos = () => st.pos;
  function scalpWatch(sym, sb, price) {
    if (sym !== 'XAU' || !isNum(price)) return; const now = Date.now(), S = E.SC_STATS, dp = 2;
    let z = null; try { z = E.scalp15({ sym, bars15: sb['15m'], now }); } catch (e) { console.warn('sc15', e); }
    if (z) st.scNow = z;
    const A = st.scl;
    if (A && A.status === 'active') { const d = A.dir; let end = null;
      if ((price - A.tp) * d >= 0) end = `TP ${fx(A.tp, dp)} ✅ (+$${S.tp})`; else if ((price - A.stop) * d <= 0) end = `SL ${fx(A.stop, dp)} ❌ (−$${S.sl})`; else if (now - A.at > S.holdMin * 60e3) end = '3 ghante poore — trade band karein';
      if (end) { A.status = 'done'; A.end = end; A.endT = now; LS.set('scl', A); marketSoft('XAU', `🟣 Scalp: ${end}`, `${A.side} @ ${fx(A.entry, dp)} · abhi ${fx(price, dp)}`, 'scend', 'alert'); }
        if (end) { try { const tr = T.stats('sc15'), dk = 'scDecay' + new Date().toDateString(); if (tr && tr.done >= 20 && tr.winRate < 0.40 && !LS.get(dk, false)) { LS.set(dk, true); marketSoft('XAU', '⚠️ Scalp strategy kamzor chal rahi hai', `Live record ${tr.wins}/${tr.done} (${fx(tr.winRate * 100, 0)}%) — test ~${fx(S.win * 100, 0)}% tha. Size kam karein ya kuch din sirf dekhein.`, 'scdecay', 'alert'); } } catch { } } }
    if (!z || !z.signal || zSeen.has(z.key) || !D.spotMarketOpen()) return; zSeen.add(z.key); LS.set('zseen', [...zSeen].slice(-200));
    if (A && z.barT - A.barT < 30 * 60e3) return; // as tested: at least 2 candles between scalps
    if ((price - z.entry) * z.dir > z.validMove + 1) { mkLog(sym, 'ZONE_INFO', z.dir, 1, `🟣 Scalp ${z.side} chhoda: price entry ${fx(z.entry, dp)} se aage nikal chuki`); return; }
    z.tp2 = z.entry + z.dir * S.tp2; st.scl = { ...z, status: 'active', at: now }; LS.set('scl', st.scl);
    try { T.add({ id: 'SC:' + z.key, kind: 'sc15', setup: 'SCALP15', sym, side: z.side, t: now, price, entry: z.entry, stop: z.stop, t1: z.tp, t2: z.tp, rr: S.tp / S.sl, pWin: S.win, immediate: true, source: 'live', ctx: sigCtx(sym) }); } catch (e) { console.warn(e); }
    const pg = posGrade(z.dir), aplus = z.tier === 1 && pg && pg.aplus; if (!st.pos || Date.now() - st.pos.t > 20 * 60e3) loadPos();
    const t2 = z.tier === 2 || (z.tier === 1 && pg && !pg.aplus), SW_ = z.tier === 2 ? { ...S, ...S.t2 } : aplus ? { ...S, ...POS_STATS.aplus } : pg ? { ...S, ...POS_STATS.rest } : S; // V43: tier 1 + crowd confirm = A+ (loud); without = soft
    const reasons = [...(aplus ? [`🏅 A+ — bheed hamare KHILAF aur bare traders hamare SAATH. Is qisam ki ${POS_STATS.aplus.n} test trades: ${fx(POS_STATS.aplus.win * 100, 0)}% TP pehle (+${fx(POS_STATS.aplus.avgR, 2)}R).`] : []), ...(pg ? [`👥 ${pg.txt}`] : ['👥 Positioning data nahi mila — grade nahi diya']), ...(z.tier === 2 ? [`🟡 HALKA SCALP — market ki taqat kam (ADX ${fx(z.adx, 0)}). Test: ${S.t2.n} trades ${fx(S.t2.win * 100, 0)}% (+${fx(S.t2.avgR, 2)}R) — mazboot wale se kamzor. Chhota size ya sirf dekhein.`] : t2 ? [`🟡 Scalp rule poora, lekin bheed ki taraf se tasdeeq nahi — test ${POS_STATS.rest.n} trades ~${fx(POS_STATS.rest.win * 100, 0)}% (≈ barabar). Chhota size ya sirf dekhein.`] : []), `📍 ENTRY ABHI ${fx(z.entry, dp)} (15-min candle band hui). Price $${z.validMove} se zyada aage nikal jaye to entry na lein. Valid ${pkt(z.validUntil)} tak.`,
      `🛑 SL ${fx(z.stop, dp)} (−$${S.sl}) · 🎯 TP1 ${fx(z.tp, dp)} (+$${S.tp}, max 3 ghante, ~${fx(S.win * 100, 0)}%) · 🏃 TP2 ${fx(z.tp2, dp)} (+$${S.tp2}, max 6 ghante, ~${fx(S.tp2Win * 100, 0)}%).`, `💡 Do tareeqe, dono test mein barabar faide wale: poori trade TP1 par band karein (zyada baar jeet), YA aadhi TP1 par band karke baaqi ka SL entry par le aayein aur TP2 tak chalne dein (lambi trade).`,
      `Kya hua: 1 ghante ka trend ${z.trend > 0 ? 'UPAR' : 'NEECHE'}, EMA9 ${z.trend > 0 ? 'upar' : 'neeche'} EMA21 se, aur 15-min candle EMA21 (${fx(z.e21, dp)}) ko chhoo kar ${z.dir > 0 ? 'upar' : 'neeche'} band hui — trend ke saath pullback.`,
      `📶 Market ki taqat ADX ${fx(z.adx, 0)} (had ${t2 ? z.adxLo : z.adxMin}) · 1h trend line abhi bhi ${z.dir > 0 ? 'upar' : 'neeche'} ja rahi (V42 filter).`, `🟣 Test: ${S.period}: ${SW_.n} trades, ~${fx(SW_.win * 100, 0)}% TP pehle, +${fx(SW_.avgR, 2)}R (1 oz par avg ~$${fx(SW_.avgR * S.sl, 1)} har trade). Chhota size, SL zaroor.`];
    const nb = newsBlock(now, 20); if (nb) reasons.unshift(`⚠️ NEWS: ${nb} — scalp skip karein ya size kam.`);
    const title = `🟣 ${aplus ? 'A+ ' : t2 ? 'HALKA ' : ''}SCALP ${z.side === 'BUY' ? '▲ BUY' : '▼ SELL'} GOLD — 15 min`, plan = { title, side: z.side, entry: z.entry, stop: z.stop, t1: z.tp, t2: z.tp2, reasons, pWin: SW_.win, rr: S.tp / S.sl, ev: SW_.avgR, sigKey: 'SC:' + z.key, timeStop: S.holdMin, validUntil: z.validUntil, badge: `🟣 ${aplus ? 'A+ ' : t2 ? 'HALKA ' : ''}SCALP · ADX ${fx(z.adx, 0)} · ~${fx(SW_.win * 100, 0)}% (10 mahine, ${SW_.n} trades)`, good: true, trigger: '15-min EMA pullback + ADX', sub: `Entry ${fx(z.entry, dp)} · SL ${fx(z.stop, dp)} · TP ${fx(z.tp, dp)}` };
    sigAdd({ key: 'SC:' + z.key, sigKey: 'SC:' + z.key, sym, kind: 'sc15', scalp: true, pWin: SW_.win, kindTxt: aplus ? '🟣 A+ SCALP' : t2 ? '🟣 HALKA SCALP' : '🟣 SCALP', side: z.side, entry: z.entry, stop: z.stop, t1: z.tp, t2: z.tp2, validUntil: z.validUntil, validMove: z.validMove, timeStop: S.holdMin, plan });
    dayEvent('SIGNAL', sym, z.side, `🟣 Scalp ${z.side} @ ${fx(z.entry, dp)} SL ${fx(z.stop, dp)} TP ${fx(z.tp, dp)}`, 'SC:' + z.key);
    if (t2) { marketSoft(sym, title, `Entry ${fx(z.entry, dp)} · SL ${fx(z.stop, dp)} · TP ${fx(z.tp, dp)} · test ${fx(SW_.win * 100, 0)}% — kamzor qisam, chhota size`, 'sc-' + z.key, 'alert'); renderScalpWin(); return; }
    popMark(z.side, '🟣 Scalp'); showOpp({ dp, price, plan }, sym, false, 'sc15'); renderScalpWin();
  }
  /* ---- 🟣 Scalp window: live candles + EMA9/21, move meter, setup checklist, scalp signals + live record ---- */
  const SW = { tf: LS.get('swTf', '5m'), timer: null };
  function swMove() { const b1 = (st.data && st.data.bars && st.data.bars['1m']) || [], cp = curPrice('XAU'), px = cp && cp.price; if (!isNum(px) || b1.length < 20) return null;
    const at = m => { const t = Math.floor((Date.now() - m * 60e3) / 60e3) * 60e3, b = b1.find(x => x.t === t); return b ? b.o : null; }; const m5 = isNum(at(5)) ? px - at(5) : 0, m15 = isNum(at(15)) ? px - at(15) : 0;
    const st_ = Math.abs(m5) >= 8 || Math.abs(m15) >= 12 ? (m15 >= 0 ? ['⚡▲ TEZ UPAR', 'good'] : ['⚡▼ TEZ NEECHE', 'bad']) : Math.abs(m15) >= 5 ? (m15 >= 0 ? ['▲ upar ja rahi', 'good'] : ['▼ neeche ja rahi', 'bad']) : ['↔ dheemi / range', ''];
    return { px, m5, m15, txt: st_[0], cls: st_[1] }; }
  function renderScalpWin() {
    const box = $('swBody'); if (!box || !$('sw').classList.contains('show')) return; const S = E.SC_STATS, z = st.scNow, mv = swMove(), now = Date.now(), ny = E.scNyOpen(now), dp = 2, cp = curPrice('XAU'), px = cp && cp.price;
    const nx15 = 900e3 - (now % 900e3), mm = Math.floor(nx15 / 60e3), ss = Math.floor(nx15 % 60e3 / 1000);
    const ok = (b, t) => `<li class="${b ? 'good' : 'muted'}">${b ? '✅' : '⬜'} ${t}</li>`;
    const tfDirOf = tf => { const b = (st.data && st.data.bars && st.data.bars[tf]) || []; if (b.length < 60) return 0; const c = b.slice(-200).map(x => x.c); let a = c[0], q = c[0]; c.forEach(v => { a += (v - a) * (2 / 21); q += (v - q) * (2 / 51); }); return Math.sign(a - q); };
    const mtf = ['4h', '1h', '15m', '5m'].map(tf => { const d = tfDirOf(tf); return `<span class="mtf ${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${tf.toUpperCase()} ${d > 0 ? '▲' : d < 0 ? '▼' : '–'}</span>`; }).join('');
    const chk = z ? `<div class="mtfrow">${mtf}</div><ul class="swchk">${ok(z.strong, `Market ki taqat (ADX 15m): <b>${fx(z.adx, 0)}</b> — chahiye ${z.adxMin}+ ${ny ? '(NY session)' : '(NY ke ilawa)'} → ${z.strong ? '<b>TREND hai, scalp ho sakta hai</b>' : '<b>market dheema — abhi scalp NAHI</b>'}`)}${ok(!!z.trend, `1 ghante ka trend: <b>${z.trend > 0 ? 'UPAR → sirf BUY' : z.trend < 0 ? 'NEECHE → sirf SELL' : '—'}</b>`)}${(() => { const pg = z.trend ? posGrade(z.trend) : null; return ok(!!(pg && pg.aplus), pg ? `👥 ${pg.txt}` : '👥 Positioning data load ho raha hai'); })()}${ok(isNum(z.slope) && Math.sign(z.slope) === z.trend, `Trend line abhi bhi chal rahi (1 ghante mein ${isNum(z.slope) ? (z.slope >= 0 ? '+' : '') + fx(z.slope, 2) : '—'}) — V42 filter`)}${ok(z.trend > 0 ? z.e9 > z.e21 : z.e9 < z.e21, `EMA9 ${fx(z.e9, dp)} / EMA21 ${fx(z.e21, dp)} trend ki taraf`)}${ok(isNum(px) && Math.abs(px - z.e21) <= 4, `Price EMA21 se $${isNum(px) ? fx(Math.abs(px - z.e21), 1) : '—'} door (pullback zone ≤ $4)`)}</ul>` : '<p class="muted">15-min data load ho raha hai…</p>';
    const xs = st.sigs.filter(x => x.kind === 'sc15' && now - x.t < 24 * 3600e3), tr = T.stats('sc15');
    box.innerHTML = `<div class="swtop"><div class="swmv ${mv ? mv.cls : ''}"><b>${mv ? mv.txt : '…'}</b><small>5 min ${mv ? (mv.m5 >= 0 ? '+' : '') + fx(mv.m5, 1) : '—'} · 15 min ${mv ? (mv.m15 >= 0 ? '+' : '') + fx(mv.m15, 1) : '—'}</small></div><div class="swclk"><small>Agli 15-min candle</small><b>${mm}:${String(ss).padStart(2, '0')}</b></div></div>
      ${chk}<div id="swSig">${xs.length ? sigRows(xs) : `<p class="hint">Abhi koi 🟣 scalp signal nahi. Upar ke chaaron ✅ hon (ADX sab se zaroori) aur 15-min candle EMA21 se ${z && z.trend > 0 ? 'upar' : 'neeche'} band ho → popup + sound.</p>`}</div>
      <p class="swrec">📊 Test: ${S.period} · ${S.n} trades · ~${fx(S.win * 100, 0)}% TP pehle · +${fx(S.avgR, 2)}R · SL $${S.sl} / TP $${S.tp}<br>📈 Live record: ${tr && tr.done ? `${tr.wins}/${tr.done} (${fx(tr.winRate * 100, 0)}%) · ${tr.netR >= 0 ? '+' : ''}${fx(tr.netR, 1)}R` : 'abhi ban raha hai'}<br>⚠️ Kinara chhota hai (avg +$2 har trade, 1 oz) — size chhota, SL zaroor. ⭐ LONG signals is window mein nahi aate.</p>`;
  }
  function swDraw() {
    const cv = $('swCanvas'); if (!cv || !$('sw').classList.contains('show')) return; const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#05030c'; g.fillRect(0, 0, W, H);
    const off = st.offNow ? st.offNow.off : 0, all = ((st.data && st.data.bars && st.data.bars[SW.tf]) || []).map(x => ({ t: x.t, o: x.o + off, h: x.h + off, l: x.l + off, c: x.c + off })); if (all.length < 30) { g.fillStyle = '#888'; g.font = '13px sans-serif'; g.fillText('Candles load ho rahi hain…', 14, 30); return; }
    const cl = all.map(b => b.c), e9 = [], e21 = []; cl.forEach((c, i) => { e9.push(i ? e9[i - 1] + (c - e9[i - 1]) * 0.2 : c); e21.push(i ? e21[i - 1] + (c - e21[i - 1]) * (2 / 22) : c); });
    const N = 48, s0 = all.length - N, B = all.slice(s0), AX = 62, pw = W - AX, ph = H - 6, A = st.scl && st.scl.status === 'active' ? st.scl : null;
    let hi = Math.max(...B.map(b => b.h)), lo = Math.min(...B.map(b => b.l)); if (A) { hi = Math.max(hi, A.tp + off, A.stop + off); lo = Math.min(lo, A.tp + off, A.stop + off); } const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad;
    const Y = v => (hi - v) / (hi - lo) * ph, cw = pw / N, X = i => i * cw + cw / 2; g.font = '11px sans-serif';
    const step = [1, 2, 2.5, 5, 10, 20, 25, 50].find(s => (hi - lo) / s <= 8) || 50; g.strokeStyle = '#1d1630'; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(pw, Y(v)); g.stroke(); g.fillStyle = '#aaa'; g.fillText(fx(v, 1), pw + 4, Y(v) + 4); }
    B.forEach((b, i) => { const up = b.c >= b.o, col = up ? '#26a69a' : '#ef5350'; g.strokeStyle = col; g.fillStyle = col; g.beginPath(); g.moveTo(X(i), Y(b.h)); g.lineTo(X(i), Y(b.l)); g.stroke(); const y0 = Y(Math.max(b.o, b.c)), y1 = Y(Math.min(b.o, b.c)); g.fillRect(X(i) - cw * 0.35, y0, cw * 0.7, Math.max(1, y1 - y0)); });
    const line = (arr, col) => { g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); arr.slice(s0).forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))); g.stroke(); g.lineWidth = 1; }; line(e9, '#f5c84b'); line(e21, '#b07cff');
    const tag = (v, col, txt) => { if (!isNum(v)) return; v += off; g.setLineDash([5, 4]); g.strokeStyle = col; g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(pw, Y(v)); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.fillText(txt + ' ' + fx(v, 1), 4, Y(v) - 3); };
    if (A) { tag(A.entry, '#b07cff', A.side); tag(A.stop, '#ef5350', 'SL'); tag(A.tp, '#26a69a', 'TP'); }
    const cp = curPrice('XAU'); if (cp && isNum(cp.price)) { const v = cp.price; g.fillStyle = '#4fa3ff'; g.fillRect(pw, Y(v) - 8, AX, 16); g.fillStyle = '#000'; g.fillText(fx(v, 2), pw + 4, Y(v) + 4); }
    g.fillStyle = '#ccc'; g.fillText(`${SW.tf.toUpperCase()} · 🟡 EMA9  🟣 EMA21`, 6, ph - 6);
  }
  function openScalpWin() { $('sw').classList.add('show'); history.pushState({ sw: 1 }, ''); document.querySelectorAll('#swTfs [data-swtf]').forEach(b => b.classList.toggle('on', b.dataset.swtf === SW.tf)); renderScalpWin(); swDraw(); clearInterval(SW.timer); SW.timer = setInterval(() => { renderScalpWin(); swDraw(); }, 2000); }
  function closeScalpWin() { $('sw').classList.remove('show'); clearInterval(SW.timer); }
  (() => { const sw = $('sw'); if (!sw) return; $('swX').addEventListener('click', closeScalpWin); window.addEventListener('popstate', () => { if (sw.classList.contains('show')) closeScalpWin(); });
    $('swTfs').addEventListener('click', e => { const b = e.target.closest('[data-swtf]'); if (!b) return; SW.tf = b.dataset.swtf; LS.set('swTf', SW.tf); document.querySelectorAll('#swTfs [data-swtf]').forEach(x => x.classList.toggle('on', x === b)); swDraw(); }); })();
  function start() {
    nav('overview'); risk(); renderJournal(); renderFeed(); renderTradeBar();
    load(); pollSpot(); refreshNews();
    const refreshMacro = async () => { try { await M.refresh(); st.macro = M.summarize(st.sym, st.data && st.data.bars['5m']); renderMacro(); if (st.data && st.data.provider !== 'spot') analyzeNow(); } catch { } };
    if (LS.get('wake', false) && NAT && NAT.keepScreen) wakeOn(); // V50: Android remembers ☀ — on at every open
    else if (LS.get('wake', false) && 'wakeLock' in navigator) document.addEventListener('pointerdown', () => { if (!st.wake) wakeOn(); }, { once: true });
    /* V11.3: one scheduler. Browser timers drive it, and inside the Android app the native service also calls __mgPulse()
       every few seconds, so analysis + alerts keep running with the screen off even if the WebView throttles timers. */
    const JOBS = [['loop', 2000, loop], ['session', 30000, renderSession], ['spot', 15000, pollSpot],
      ['full', 60000, () => { const p = st.data && st.data.provider; if (p === 'binance' ? true : Date.now() - (st.lastFull || 0) > 120e3) { st.lastFull = Date.now(); load(); } }],
      ['newsfeed', 5 * 60e3, refreshNews], ['other', 60e3, scanOther], ['macro', 4 * 60e3, refreshMacro],
      ['newsev', 30000, () => { st.news = N.summarize(); handleEvents(newsEvents(), false); }],
      ['stale', 20000, () => { if (st.data && st.data.provider === 'binance' && Date.now() - (st.lastAnalysis || 0) > 30e3) load(); }],
      ['nstatus', 10000, nativeStatus], ['otherpx', 5000, otherPx], ['calib', 60000, calibWatch], ['lag', 1000, lagCheck], ['health', 60000, healthCheck], ['pos', 300000, loadPos]];
    const due = { other: Date.now() - 35e3, macro: Date.now() - 4 * 60e3 + 3000, newsfeed: Date.now(), spot: Date.now(), full: Date.now() };
    /* V17: if JS was frozen (app closed / phone asleep) or the live price stopped, reconnect at once — no manual ⟳ needed */
    function fresh(now) { const gap = now - (st.lastTickRun || now); st.lastTickRun = now;
      const stale = st.data && st.data.provider === 'binance' && D.spotMarketOpen() && now - (st.data.priceTime || now) > 25e3;
      if ((gap > 15e3 || stale) && now - (st.lastRecon || 0) > 20e3) { st.lastRecon = now; try { closeStream(); } catch { } load(); pollSpot(); if (gap > 5 * 60e3) refreshNews(); } }
    function tick() { const now = Date.now(); fresh(now); for (const [k, ms, fn] of JOBS) { if (now - (due[k] || 0) >= ms - 250) { due[k] = now; try { fn(); } catch (e) { console.warn(k, e); } } } }
    window.__mgPulse = tick; setInterval(tick, 1000);
    window.__mgOpenNote = (title) => { const it = st.inbox.find(x => x.title === title) || st.inbox[0]; if (!it) return; it.read = true; LS.set('inbox', st.inbox); renderInboxBadge();
      openReader(null, `<div class="detail"><p class="muted">${pkt(it.t)} · ${it.sym ? MN(it.sym) : ''}</p><h3>${esc(it.title)}</h3><p style="white-space:pre-line">${esc(it.body)}</p><hr>${detailHTML(it.sym || st.sym, st.myTrade && st.myTrade.sym === it.sym ? { kind: 'trade' } : null)}</div>`, '🔔 Alert'); };
    window.__mgSilence = () => { try { alarmStop(); tbAlarmStop(); st.tbBlink = false; $('tbar').classList.remove('blink'); } catch { } };
    document.addEventListener('pointerdown', window.__mgSilence, true);
    renderInboxBadge(); setupPanels(); renderSignals(); applyDash();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { window.__mgSilence(); load(); pollSpot(); } });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  }
  start();
  /*@UI2@*/
  try { startUI(); } catch (e) { console.error('V34 UI failed', e); document.body.classList.remove('v2'); }
})();
