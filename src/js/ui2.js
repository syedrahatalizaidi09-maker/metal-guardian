  /* =====================================================================
     V34 — new interface (Phoenix-style). Runs INSIDE the app closure, so it
     uses the same live state (st), engine, history DB and alert machinery.
     The old dashboard stays in the DOM (hidden) so nothing that writes to it breaks.
     ===================================================================== */
  const U = { view: 'home', arg: null, sheet: null, oppTab: 'today', histF: 'all', tf: LS.get('u_tf', '15m'), mcTf: LS.get('u_mcTf', '15m'), ta: null,
    seen: new Set(LS.get('u_seen', [])), known: null, lastDraw: 0, newsOpen: {}, flowHist: [] };
  const UFMT = (v, d = 2) => isNum(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  const usdF = (v, d = 1) => isNum(v) ? (v < 0 ? '−$' : '$') + Math.abs(v).toFixed(d) : '—';
  const sgnUsd = (v, d = 1) => isNum(v) ? (v >= 0 ? '+$' : '−$') + Math.abs(v).toFixed(d) : '—';
  const dur = ms => { if (!(ms > 0)) return '0m'; const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : m >= 5 ? `${m} min` : `${m}:${String(s % 60).padStart(2, '0')}`; };
  const pktDay = t => new Date(t + 5 * 3600e3).toISOString().slice(0, 10);
  const pktFull = t => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(t));
  const PX = () => { const c = curPrice(st.sym); return c && isNum(c.price) ? c.price : null; };
  const MK = () => st.mk[st.sym] || null;
  const usdPkr = () => +LS.get('usdPkr', 0) || 280;
  const ico = { home: '⌂', opp: '🎯', trend: '📈', ai: '✦', more: '☰' };

  /* ---------- market hours + holidays (CME gold) ---------- */
  // Gold (COMEX/Globex) trades Sun 18:00 → Fri 17:00 New York, daily break 17–18 NY. Holidays: CME Group holiday calendar.
  const HOLI = [
    { name: '🎄 Christmas', close: Date.UTC(2026, 11, 24, 18, 45), open: Date.UTC(2026, 11, 27, 23, 0), note: 'Jumeraat 24 Dec jaldi band (12:45 PM Chicago), Jumma 25 Dec chhutti' },
    { name: '🎆 New Year', close: Date.UTC(2026, 11, 31, 18, 45), open: Date.UTC(2027, 0, 3, 23, 0), note: 'Jumeraat 31 Dec jaldi band (andaza), Jumma 1 Jan chhutti' },
    { name: '✝️ Good Friday', close: Date.UTC(2027, 2, 25, 21, 0), open: Date.UTC(2027, 2, 28, 22, 0), note: 'Jumma 26 Mar 2027 band' }
  ];
  function nyParts(t) { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(t)); const g = k => p.find(x => x.type === k).value; return { wd: g('weekday'), h: +g('hour') % 24, m: +g('minute') }; }
  function mktState(now = Date.now()) {
    for (const h of HOLI) { if (now >= h.close && now < h.open) return { open: false, why: h.name + ' — market band', reopen: h.open, holiday: h };
      if (now < h.close && h.close - now < 30 * 3600e3) return { open: D.spotMarketOpen(new Date(now)), soon: h }; }
    if (D.spotMarketOpen(new Date(now))) return { open: true };
    // closed: find next reopen (NY 18:00)
    let t = now; for (let i = 0; i < 80 * 4; i++) { t += 15 * 60e3; if (D.spotMarketOpen(new Date(t))) break; }
    const p = nyParts(now); return { open: false, why: p.wd === 'Sat' || p.wd === 'Sun' || p.wd === 'Fri' ? 'Weekend — market band' : 'Rozana 1 ghante ka waqfa (NY 5–6 PM)', reopen: t };
  }
  function holiBanner() {
    const m = mktState(); if (m.open && !m.soon) return '';
    if (!m.open) return `<div class="u-ban" data-act="wk"><b>⛔ ${esc(m.why)}</b><span>Khulegi ${pktFull(m.reopen)} PKT · ${dur(m.reopen - Date.now())} baad</span><span class="gd b">📰 Weekend Bulletin parhein ›</span></div>`;
    const h = m.soon; return `<div class="u-ban gd"><b>${h.name}</b><span>${esc(h.note)} · band ${pkt(h.close)} PKT (${dur(h.close - Date.now())} baad) · khulegi ${pktFull(h.open)}</span></div>`;
  }

  /* ---------- small data helpers ---------- */
  function bars(tf) { return sbars(tf); }
  function h24() { const B = bars('1h').filter(b => b.t > Date.now() - 24 * 3600e3); if (!B.length) return null; return { h: Math.max(...B.map(b => b.h)), l: Math.min(...B.map(b => b.l)), o: B[0].o }; }
  function sessNow() { try { const W = sessWindows(Date.now()), now = Date.now(); const live = ['asia', 'ldn', 'ny'].filter(k => W[k] && W[k].start <= now && now < W[k].end);
      if (live.length) { const k = live[live.length - 1]; return { k, name: SN[k], left: W[k].end - now, live: true }; }
      const nx = ['asia', 'ldn', 'ny'].map(k => W[k] && W[k].start > now ? { k, t: W[k].start } : null).filter(Boolean).sort((a, b) => a.t - b.t)[0];
      return nx ? { k: nx.k, name: SN[nx.k], left: nx.t - now, live: false } : null; } catch { return null; } }
  function usEvents() { const cal = (N.state && N.state.calendar) || (st.news && st.news.upcoming) || []; return cal.filter(e => /^(US|USD)$/.test(e.country || 'USD')).sort((a, b) => a.t - b.t); }
  function nextBig() { const now = Date.now(); return usEvents().find(e => e.impact === 'High' && e.t > now - 30 * 60e3) || null; }
  /* strength of a level: confluence + how it behaved in the last 2 days */
  function lvStrength(l, all) { const rec = lvRecord(l.p), conf = (l.also || []).length + all.filter(x => x !== l && Math.abs(x.p - l.p) < 3).length, base = ['POH', 'POL', 'POC'].includes(l.k) ? 1 : 0;
    const hold = rec.n ? rec.held - rec.broke : 0, score = conf + base + (hold >= 2 ? 2 : hold > 0 ? 1 : hold < 0 ? -2 : 0); return { strong: score >= 2 && rec.broke <= rec.held + 1, rec, conf, score }; }
  function levelsNow() { const mk = MK(), px = PX(); if (!mk || !isNum(px)) return null; const all = mk.map ? mk.map.levels.filter(l => isNum(l.p)) : [], kl = keyLevels(mk, px);
    const xs = kl.map(l => ({ ...l, ...lvStrength(l, all), res: l.p > px })); return { px, xs, up: xs.filter(l => l.res).sort((a, b) => a.p - b.p), dn: xs.filter(l => !l.res).sort((a, b) => b.p - a.p) }; }
  const lvName = l => l.k === 'RN' ? 'Round number' : (l.n || l.k).replace(/ \(.*\)/, '');

  /* ---------- direction ("Market kahan ja rahi hai") ---------- */
  function direction() {
    const mk = MK(), L = levelsNow(); if (!mk || !L) return null; const ms = mk.ms, v = mkStrength(mk), an = st.an, buy = an && an.flow && isNum(an.flow.buyPct) ? an.flow.buyPct : null;
    const dir = v >= 25 ? 1 : v <= -25 ? -1 : 0, up = L.up[0], dn = L.dn[0], strongUp = L.up.find(l => l.strong), strongDn = L.dn.find(l => l.strong);
    const pts = [];
    pts.push(`Pichle 1 ghante ${sgnUsd(ms.d60, 1)}, 15 min ${sgnUsd(ms.d15, 1)}${isNum(buy) ? ` · buyers ${fx(buy, 0)}%` : ''}.`);
    if (dir > 0 && strongUp) pts.push(`${UFMT(strongUp.p, 0)} (${lvName(strongUp)}) strong chhat hai${strongUp.rec.held ? ` — 2 din mein ${strongUp.rec.held} dafa wahan se wapas aayi` : ''}: wahan ruk sakti hai.`);
    else if (dir < 0 && strongDn) pts.push(`${UFMT(strongDn.p, 0)} (${lvName(strongDn)}) strong sahara hai${strongDn.rec.held ? ` — 2 din mein ${strongDn.rec.held} dafa wahan se upar gayi` : ''}: wahan girawat ruk sakti hai.`);
    else if (!dir && up && dn) pts.push(`${UFMT(dn.p, 0)} aur ${UFMT(up.p, 0)} ke beech ghoom rahi hai — kinare par faisla hoga.`);
    return { v, dir, up, dn, strongUp, strongDn, pts, ms };
  }
  /* "If you BUY / SELL now": nearest structure for SL and target, trend agreement */
  function ifNow(side) {
    const mk = MK(), L = levelsNow(); if (!mk || !L) return null; const ms = mk.ms, a1 = ms.atr1h || 12, a15 = ms.atr15 || 5, px = L.px, d = side === 'BUY' ? 1 : -1;
    const beh = d > 0 ? L.dn : L.up, ahead = d > 0 ? L.up : L.dn, minSL = Math.max(4, 0.5 * a15 * 2), maxSL = Math.max(10, 1.3 * a1);
    let sl = null; for (const l of beh) { const s = l.p - d * Math.max(1.5, 0.25 * a15); const dist = (px - s) * d; if (dist >= minSL && dist <= maxSL) { sl = s; break; } }
    if (sl === null) sl = px - d * Math.min(maxSL, Math.max(minSL, 0.8 * a1));
    const risk = Math.abs(px - sl); let tp = null; for (const l of ahead) { if (Math.abs(l.p - px) >= 0.8 * risk) { tp = l.p - d * 0.5; break; } }
    if (tp === null) tp = px + d * 1.5 * risk;
    return { side, px, sl, tp, risk, rew: Math.abs(tp - px), rr: Math.abs(tp - px) / risk, withTrend: ms.trend === d, pkr: Math.round(risk * usdPkr()) };
  }

  /* ---------- opportunities (all records: signals + scanner), nothing hidden ---------- */
  function oppCat(r) { if (r.kind === 'big') return 'big'; if (r.kind === 'quality') return 'long'; if (r.kind === 'sc15' || r.tf === 'M5' || (r.validUntil - r.t) <= 16 * 60e3) return 'scalp'; return 'intra'; }
  const CAT = { scalp: ['⚡ SCALP', 'p-pur'], big: ['🚀 BIG MOVE', 'p-gd'], long: ['⭐ LONG', 'p-up'], intra: ['🎯 INTRADAY', 'p-bl'] };
  /* V43: live record of a scanner type on THIS phone (wins = any target hit, losses = stop before target) */
  function liveRec(type) { let w = 0, n = 0; for (const x of HDB.cache) { if (x.src !== 'opp' || x.type !== type || !x.final || x.final === 'EXPIRED' || x.final === 'CANCELLED') continue; n++; if (/TARGET|TP/.test(x.final)) w++; } return { w, n, p: n ? w / n : 0 }; }
  function oppHorizon(r) { const c = oppCat(r), tf = r.tf || 'M15', hrs = Math.round((r.holdUntil - r.t) / 36e5);
    if (c === 'scalp') return { k: '⚡ SCALP', hold: '15–60 min', why: `${tf} candle par bana, stop sirf $${fx(Math.abs(r.entry - r.sl), 1)} aur target paas — chhoti chaal pakadne wala, is liye SCALP. Entry ka waqt ${Math.round((r.validUntil - r.t) / 60e3)} min.` };
    if (c === 'long') return { k: '⭐ LONG', hold: `${hrs} ghante tak`, why: '1-ghante / 4-ghante ka setup, bara stop — kai ghante chalne wali trade.' };
    return { k: '🎯 INTRADAY', hold: `${hrs} ghante tak (usi din)`, why: `${tf} ${/H1|H4/.test(tf) ? 'aur bare timeframe' : ''} ka setup (${r.type}); stop $${fx(Math.abs(r.entry - r.sl), 1)} — scalp se bara, lekin raat bhar rakhne wala nahi, is liye INTRADAY.` }; }
  function oppState(r, now = Date.now()) {
    if (r.final) { const w = /TARGET|TP\d \+ BE/.test(r.final), l = r.final === 'STOP LOSS HIT'; return { k: w ? 'win' : l ? 'loss' : 'exp', txt: w ? '✅ ' + r.final : l ? '❌ STOP LOSS' : r.final === 'CANCELLED' ? '⚫ CANCEL' : '⚫ EXPIRED', active: false }; }
    if (r.hit && r.hit.fill) return { k: 'run', txt: r.hit.t1 ? '✅ TP1 · chal rahi' : '▶ CHAL RAHI', active: true };
    if (now < r.validUntil) return { k: 'valid', txt: `⏳ ${dur(r.validUntil - now)} baqi`, active: true, left: r.validUntil - now, frac: Math.max(0, Math.min(1, (r.validUntil - now) / Math.max(60e3, r.validUntil - r.t))) };
    return { k: 'exp', txt: '⚫ EXPIRED', active: false };
  }
  function oppList(tab) { const now = Date.now(), today = pktDay(now), xs = HDB.cache.slice().sort((a, b) => b.t - a.t);
    if (tab === 'hist') return xs.filter(r => r.final || oppState(r, now).k === 'exp');
    const act = xs.filter(r => oppState(r, now).active), doneToday = xs.filter(r => !oppState(r, now).active && pktDay(r.t) === today && /win|loss/.test(oppState(r, now).k));
    const base = tab === 'today' ? act.concat(doneToday) : act.concat(doneToday).filter(r => oppCat(r) === tab);
    return base; }
  function livePL(r) { const px = PX(); if (!r.hit || !r.hit.fill || r.final || !isNum(px)) return null; return (px - r.entry) * (r.side === 'BUY' ? 1 : -1); }
  function typeStats(r) { const xs = HDB.cache.filter(x => x.type === r.type && x.final && x.final !== 'CANCELLED' && x.hit && x.hit.fill); const w = xs.filter(x => x.hit.t1).length; return { n: xs.length, w, l: xs.length - w }; }
  function oppCard(r) {
    const s = oppState(r), c = CAT[oppCat(r)], dp = 2, isNew = s.active && !U.seen.has(r.id), pl = livePL(r), sideC = r.side === 'BUY' ? 'up' : 'dn';
    return `<div class="u-card u-opp ${s.active ? '' : 'dimx'} ${r.flip ? 'flip' : ''}" data-oid="${esc(r.id)}"><div class="sb"><span class="pill ${c[1]}">${c[0]} · <b class="${sideC}">${r.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</b>${r.limit ? ' LIMIT' : ''}</span>${isNew ? '<span class="pill p-gd blink">🆕 NAYA</span>' : `<span class="pill ${s.k === 'win' ? 'p-up' : s.k === 'loss' ? 'p-dn' : s.k === 'valid' ? 'p-yl' : ''}">${s.txt}</span>`}</div>
      ${r.late ? '<div class="t yl" style="margin-top:6px">⏰ Der se mila — app so rahi thi. Entry se pehle price aur validity dekhein.</div>' : ''}<div class="sb t mut" style="margin-top:7px"><span>${esc(r.type)} · ${r.tf}</span><span>${pktFull(r.t)}</span></div>
      ${s.k === 'valid' ? `<div class="u-bar"><i style="width:${fx(s.frac * 100, 0)}%"></i></div>` : ''}
      <div class="g3 u-nums"><div><small>${r.limit ? 'LIMIT' : 'ENTRY'}</small><b>${r.zoneLo != null ? `${UFMT(r.zoneLo, 0)}–${UFMT(r.zoneHi, 0)}` : UFMT(r.entry, dp)}</b></div><div><small>SL</small><b class="dn">${UFMT(r.sl, dp)}</b></div><div><small>TP1</small><b class="up">${UFMT(r.t1, dp)}</b></div></div>
      <div class="sb t" style="margin-top:7px"><span class="mut">${r.acc ? `Test ${fx(r.acc * 100, 0)}%${r.acc < 0.5 ? ' ⚠️ kamzor' : ''}` : 'UNTESTED (record ban raha)'}${r.flip ? ' · ⚠️ ulta signal' : ''}</span>${isNum(pl) ? `<b class="${pl >= 0 ? 'up' : 'dn'}">${sgnUsd(pl, 1)} live</b>` : r.final ? `<b class="${r.pnl >= 0 ? 'up' : 'dn'}">${sgnUsd(r.pnl || 0, 1)}</b>` : ''}</div></div>`;
  }
  function oppSheet(id) {
    const r = HDB.cache.find(x => x.id === id); if (!r) return '<p class="mut">Ye record nahi mila.</p>'; U.seen.add(id); LS.set('u_seen', [...U.seen].slice(-400)); try { window.__mgSilence(); } catch { }
    const s = oppState(r), c = CAT[oppCat(r)], d = r.side === 'BUY' ? 1 : -1, ts = typeStats(r), risk = Math.abs(r.entry - r.sl), dist = v => isNum(v) ? sgnUsd((v - r.entry) * d, 1) : '';
    const tps = [['TP1', r.t1], ['TP2', r.t2], ['TP3', r.t3]].filter(x => isNum(x[1]));
    return `<div class="sb"><span class="pill ${c[1]} big">${c[0]} · ${r.side}</span><span class="pill ${s.k === 'valid' ? 'p-yl blink' : s.k === 'win' ? 'p-up' : s.k === 'loss' ? 'p-dn' : ''}">${s.txt}</span></div>
      <h3 class="u-h">${r.side === 'BUY' ? 'BUY' : 'SELL'} Gold ${r.zoneLo != null ? `${UFMT(r.zoneLo, 1)} – ${UFMT(r.zoneHi, 1)}` : UFMT(r.entry, 2)}</h3>
      <div class="t mut">${pktFull(r.t)} PKT · ${esc((r.session || '').split('—')[0])}<br>${r.limit ? 'LIMIT order · ' : ''}Validity: ${pkt(r.validUntil)} tak (${dur(r.validUntil - r.t)}) · trade max ${pkt(r.holdUntil)} tak</div>
      <div class="g${1 + tps.length} u-nums box"><div><small>STOP</small><b class="dn">${UFMT(r.sl, 2)}</b><em>${usdF(-risk)}</em></div>${tps.map(([k, v]) => `<div><small>${k}</small><b class="up">${UFMT(v, 2)}</b><em>${dist(v)}</em></div>`).join('')}</div>
      ${r.hit && r.hit.fill ? `<div class="u-card"><div class="lbl">Kya hua</div><div class="s" style="line-height:1.6">Fill ${pkt(r.hit.fill)}${r.hit.t1 ? ` · TP1 ✅ ${pkt(r.hit.t1)}` : ''}${r.hit.t2 ? ` · TP2 ✅ ${pkt(r.hit.t2)}` : ''}${r.hit.t3 ? ` · TP3 ✅ ${pkt(r.hit.t3)}` : ''}${r.hit.sl ? ` · ${r.hit.t1 ? 'SL entry par' : '❌ SL'} ${pkt(r.hit.sl)}` : ''}${isNum(livePL(r)) ? ` · abhi <b class="${livePL(r) >= 0 ? 'up' : 'dn'}">${sgnUsd(livePL(r))}</b>` : ''}</div></div>` : ''}
      <div class="u-card ai"><div class="lbl">Kyun</div><ul class="k">${(r.reason || []).slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${r.cond ? `<div class="t mut" style="margin-top:6px">${esc(r.cond)}</div>` : ''}</div>
      <div class="u-card"><div class="sb s"><span>Test</span><b>${r.acc ? `${fx(r.acc * 100, 0)}%${r.acc < 0.5 ? ' ⚠️' : ''}` : 'UNTESTED'}</b></div><div class="sb s"><span>Live record (${esc(r.type)})</span><b>${ts.n ? `${ts.w} jeet / ${ts.l} haar` : 'abhi nahi'}</b></div><div class="sb s"><span>1 oz risk</span><b>$${fx(risk, 1)} ≈ PKR ${Math.round(risk * usdPkr()).toLocaleString()}</b></div></div>
      ${(() => { const hz = oppHorizon(r), sc = r.src === 'signal' && window.__mgSci ? window.__mgSci(r.kind, { pWin: r.acc }) : null; return `<div class="u-card"><div class="lbl">🔬 ${sc && sc.why.length ? '' : esc(hz.k) + ' '}kyun? · ⏱ ${esc(hz.hold)}</div>${sc && sc.why.length ? `<ul class="k">${sc.why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="t">${esc(hz.why)}</div>`}</div>`; })()}
      ${s.active ? `<div class="t mut" style="margin:6px 2px 10px">Entry se $${fx(Math.max(2, 0.3 * risk), 0)} zyada door nikal jaye to entry na lein · TP1 par aadha band, SL entry par.</div>
      <div class="g2"><button class="u-btn" data-act="take" data-oid="${esc(r.id)}">✅ Maine trade li</button><button class="u-btn gh" data-act="close">Band karein</button></div>` : `<button class="u-btn gh" data-act="close">Band karein</button>`}`;
  }

  /* ---------- news ---------- */
  const EV_INFO = [
    [/core pce|pce price/i, 'Fed ka pasandeeda mehngai ka paimana (khana aur fuel nikal kar).', 'PCE har mahine BEA jaari karta hai. Fed apna 2% ka target isi par naapta hai, is liye CPI ke baad ye sab se ahem mehngai ki report hai. Zyada aaye to rate cut door hota hai.'],
    [/\bcpi\b|consumer price/i, 'America ki mehngai (Consumer Price Index).', 'CPI BLS har mahine jaari karta hai. Mehngai zyada → Fed sakht (rate upar ya der tak) → dollar aur yields upar → gold par dabao. Kam → rate cut ki umeed → gold ko sahara.'],
    [/non-farm|nonfarm|\bnfp\b/i, 'America mein naukriyan (Non-Farm Payrolls).', 'Mahine ke pehle Jumma ko aata hai. Zyada naukriyan → maeeshat mazboot → Fed ko jaldi nahi → dollar upar, gold neeche. Kam → gold upar. Saath mein Unemployment aur Wages bhi dekhe jate hain.'],
    [/unemployment rate/i, 'Berozgari ki sharah.', 'NFP ke saath aati hai. Berozgari barhe → Fed narm → gold ko sahara.'],
    [/unemployment claims|jobless/i, 'Hafte ke naye berozgari claims.', 'Har Jumeraat. Claims barhein → job market kamzor → gold upar ka imkaan.'],
    [/powell|fed chair|fomc press|fomc member|fed .*speaks/i, 'Fed officials ki taqreer.', 'Sakht baatein (mehngai par fikar) → dollar upar, gold neeche. Narm baatein (rate cut ki taraf ishara) → gold upar.'],
    [/fomc|federal funds|fed interest rate/i, 'Fed ka sood (interest rate) ka faisla.', 'Saal mein 8 meetings. Rate barhe ya "hawkish" lehja → dollar upar → gold neeche. Rate cut ya "dovish" → gold upar. Statement ke 30 min baad press conference mein dobara jhatka aata hai.'],
    [/\bgdp\b/i, 'America ki maeeshat ki raftar (GDP).', 'Quarter ki report teen dafa aati hai (advance, prelim, final). Final par asar kam hota hai.'],
    [/retail sales/i, 'Dukano ki bikri.', 'Zyada bikri → maeeshat garam → dollar upar → gold neeche.'],
    [/\bppi\b|producer price/i, 'Producer mehngai (factory gate).', 'CPI se pehle ishara deta hai. Zyada → gold par dabao.'],
    [/ism|pmi/i, 'Karobari sargarmi ka survey (50 se upar = barhti hui).', 'Zyada → dollar upar → gold neeche. 50 se neeche → gold ko sahara.'],
    [/jolts|job openings/i, 'Khaali naukriyan.', 'Zyada → job market garam → Fed sakht → gold neeche.'],
    [/consumer sentiment|consumer confidence/i, 'Logon ka maeeshat par aitmad.', 'Asar aam tor par halka.'],
    [/durable goods/i, 'Lambi chalne wali cheezon ke orders.', 'Asar darmiyana.'],
    [/treasury|bond auction/i, 'US bond nilaam.', 'Kamzor nilaam → yields upar → gold par dabao.']
  ];
  const evInfo = t => EV_INFO.find(x => x[0].test(t)) || null;
  function evStats(title) { const S = (st.newsStats && st.newsStats.events) || {}, k = Object.keys(S).find(k => k.toLowerCase() === String(title).toLowerCase()) || Object.keys(S).find(k => title.toLowerCase().includes(k.toLowerCase())); return k ? { key: k, ...S[k] } : null; }
  function newsPct(e) { const s = evStats(e.title); if (s && s.n >= 3) return { n: s.n, down: s.down / s.n, up: 1 - s.down / s.n, avgDn: s.avgDn, avgUp: s.avgUp, maxDn: s.maxDn, maxUp: s.maxUp, m5: s.m5, m30: s.m30, m120: s.m120, revert: s.revert, src: `Pichli ${s.n} releases · Binance 1-min · 30 min baad` };
    const g = st.newsStats && st.newsStats.generic; if (g && g.n >= 5 && e.impact === 'High') return { n: g.n, down: g.down / g.n, up: 1 - g.down / g.n, avgDn: g.avgDn, avgUp: g.avgUp, maxDn: g.maxDn, maxUp: g.maxUp, m5: g.m5, m30: g.m30, m120: g.m120, revert: g.revert, generic: true, src: `Is news ka apna record kam hai — ye ${g.n} bari US releases (8:30 NY jhatke) ka aam record hai` };
    return null; }
  function headDir(h) { return h.s > 0.15 ? 1 : h.s < -0.15 ? -1 : 0; }
  function headWhy(h) { const t = h.title || ''; if (/rate hike|hawkish|hot (cpi|pce|inflation)|strong dollar|yields? (rise|jump|climb)/i.test(t)) return 'Fed ki sakhti / dollar mazboot → gold par dabao.';
    if (/rate cut|dovish|cool(s|ing)? inflation|weak dollar|yields? (fall|drop)/i.test(t)) return 'Rate cut ki umeed / dollar kamzor → gold ko sahara.';
    if (/\bwars?\b|missile|attack|conflict|sanction|tariff|trade war|geopolit/i.test(t)) return 'Jang / khauf ki khabar → mehfooz panah (safe haven) ki talab → gold ko sahara.';
    if (/ceasefire|peace/i.test(t)) return 'Aman ki khabar → khauf kam → gold se paisa nikal sakta hai.';
    return h.s > 0.15 ? 'Gold ke haq mein.' : h.s < -0.15 ? 'Gold ke khilaf.' : 'Gold par asar saaf nahi.'; }

  /* ---------- trend tool: swings, structure, trend line, plan ---------- */
  function swings(B, k = 3) { const out = []; for (let i = k; i < B.length - k; i++) { let hi = true, lo = true; for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (B[j].h >= B[i].h) hi = false; if (B[j].l <= B[i].l) lo = false; } if (hi) out.push({ i, t: 'H', p: B[i].h }); if (lo) out.push({ i, t: 'L', p: B[i].l }); } return out; }
  function trendRead(tf) {
    const B = bars(tf).slice(-90); if (B.length < 40) return null; const I = window.MGI, c = B.map(b => b.c), e20 = I.ema(c, 20), e50 = I.ema(c, 50), sw = swings(B, tf === '5m' ? 3 : 2), Hs = sw.filter(s => s.t === 'H'), Ls = sw.filter(s => s.t === 'L');
    const lab = []; for (let i = 1; i < Hs.length; i++) lab.push({ ...Hs[i], lab: Hs[i].p > Hs[i - 1].p ? 'HH' : 'LH' }); for (let i = 1; i < Ls.length; i++) lab.push({ ...Ls[i], lab: Ls[i].p > Ls[i - 1].p ? 'HL' : 'LL' });
    const lastH = lab.filter(x => x.t === 'H').slice(-2), lastL = lab.filter(x => x.t === 'L').slice(-2), px = c[c.length - 1], ea = e20[e20.length - 1], eb = e50[e50.length - 1];
    let sc = 0; if (lastH.length && lastH[lastH.length - 1].lab === 'HH') sc++; if (lastH.length && lastH[lastH.length - 1].lab === 'LH') sc--; if (lastL.length && lastL[lastL.length - 1].lab === 'HL') sc++; if (lastL.length && lastL[lastL.length - 1].lab === 'LL') sc--; sc += ea > eb ? 1 : -1; sc += px > ea ? 0.5 : -0.5;
    const dir = sc >= 2 ? 1 : sc <= -2 ? -1 : 0;
    // trend line through the last two swing lows (up) or highs (down)
    let line = null; const pts = dir > 0 ? Ls.slice(-2) : dir < 0 ? Hs.slice(-2) : []; if (pts.length === 2 && pts[1].i !== pts[0].i) { const m = (pts[1].p - pts[0].p) / (pts[1].i - pts[0].i); if ((dir > 0 && m > 0) || (dir < 0 && m < 0)) line = { i0: pts[0].i, p0: pts[0].p, m }; }
    let lineNow = line ? line.p0 + line.m * (B.length - 1 - line.i0) : null; const aT = (MK() && MK().ms.atr15) || 5;
    if (line && ((dir > 0 && lineNow > px + 0.3 * aT) || (dir < 0 && lineNow < px - 0.3 * aT))) { line = null; lineNow = null; } // price already through the line → trend line broken, don't draw it
    return { tf, B, e20, e50, lab, dir, sc, px, ea, eb, line, lineNow, lastSwH: Hs[Hs.length - 1], lastSwL: Ls[Ls.length - 1] };
  }
  function trendPlan(R) {
    if (!R || !R.dir) return null; const d = R.dir, L = levelsNow(), a = (MK() && MK().ms.atr15) || 5, buf = Math.max(1.5, 0.3 * a);
    const pull = [R.ea, R.lineNow].filter(isNum), entry = d > 0 ? Math.min(R.px, Math.max(...pull)) : Math.max(R.px, Math.min(...pull)), sw = d > 0 ? R.lastSwL : R.lastSwH;
    let sl = sw ? sw.p - d * buf : entry - d * 1.5 * a; if ((entry - sl) * d < 0.8 * a) sl = entry - d * Math.max(0.8 * a, 4); const cap = Math.min(20, Math.max(8, 2.5 * a)); if ((entry - sl) * d > cap) sl = entry - d * cap;
    const risk = Math.abs(entry - sl), tgt = L ? (d > 0 ? L.up : L.dn).filter(l => Math.abs(l.p - entry) >= risk) : [], t1 = tgt[0] ? tgt[0].p - d * 0.5 : entry + d * 1.5 * risk, t2 = tgt[1] ? tgt[1].p - d * 0.5 : entry + d * 2.5 * risk;
    return { side: d > 0 ? 'BUY' : 'SELL', entry, sl, t1, t2, risk, p1: pips(Math.abs(t1 - entry)), p2: pips(Math.abs(t2 - entry)), ps: pips(risk), brk: sw ? sw.p : null };
  }
  function chartSVG(R, plan, W = 352, H = 300) {
    const B = R.B.slice(-60), off = R.B.length - B.length, lo0 = Math.min(...B.map(b => b.l)), hi0 = Math.max(...B.map(b => b.h)), ex = plan ? [plan.sl, plan.t1, plan.entry] : [];
    const lo = Math.min(lo0, ...ex) - 2, hi = Math.max(hi0, ...ex) + 2, vh = 34, ph = H - vh - 14, y = v => 6 + (hi - v) / (hi - lo) * (ph - 12), cw = (W - 46) / B.length, x = i => 4 + i * cw + cw / 2;
    let g = ''; const step = (hi - lo) > 60 ? 20 : (hi - lo) > 25 ? 10 : 5;
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) g += `<line x1="0" x2="${W - 40}" y1="${fx(y(v), 1)}" y2="${fx(y(v), 1)}" class="gl"/><text x="${W - 2}" y="${fx(y(v) + 3, 1)}" class="ax">${v}</text>`;
    const vm = Math.max(...B.map(b => b.v || 0)) || 1;
    B.forEach((b, i) => { const up = b.c >= b.o, col = up ? '#22C08A' : '#F0484E'; g += `<line x1="${fx(x(i), 1)}" x2="${fx(x(i), 1)}" y1="${fx(y(b.h), 1)}" y2="${fx(y(b.l), 1)}" stroke="${col}"/><rect x="${fx(x(i) - cw * 0.33, 1)}" y="${fx(y(Math.max(b.o, b.c)), 1)}" width="${fx(cw * 0.66, 1)}" height="${fx(Math.max(1.2, Math.abs(y(b.o) - y(b.c))), 1)}" fill="${col}"/>`;
      if (b.v) g += `<rect x="${fx(x(i) - cw * 0.33, 1)}" y="${fx(H - 4 - (b.v / vm) * vh, 1)}" width="${fx(cw * 0.66, 1)}" height="${fx((b.v / vm) * vh, 1)}" fill="${col}" opacity=".35"/>`; });
    const pl = arr => { let d = ''; arr.slice(-B.length).forEach((v, i) => { if (isNum(v)) d += (d ? 'L' : 'M') + fx(x(i), 1) + ' ' + fx(y(v), 1); }); return d; };
    g += `<path d="${pl(R.e20)}" class="e20"/><path d="${pl(R.e50)}" class="e50"/>`;
    if (R.line) { const i0 = Math.max(R.line.i0, off), p0 = R.line.p0 + R.line.m * (i0 - R.line.i0), i1 = R.B.length - 1, p1 = R.line.p0 + R.line.m * (i1 - R.line.i0); g += `<line x1="${fx(x(i0 - off), 1)}" y1="${fx(y(p0), 1)}" x2="${fx(x(i1 - off) + 8, 1)}" y2="${fx(y(p1), 1)}" class="tl"/>`; }
    R.lab.filter(s => s.i >= off).sort((p, q) => p.i - q.i).slice(-6).forEach(s => { const yy = s.t === 'H' ? y(s.p) - 5 : y(s.p) + 12; g += `<text x="${fx(x(s.i - off), 1)}" y="${fx(yy, 1)}" class="sw ${/HH|HL/.test(s.lab) ? 'u' : 'd'}">${s.lab}</text>`; });
    if (plan) [[plan.t1, 'TP1 ' + UFMT(plan.t1, 0), '#22C08A'], [plan.entry, plan.side + ' ' + UFMT(plan.entry, 0), '#E8B04B'], [plan.sl, 'SL ' + UFMT(plan.sl, 0), '#F0484E']].forEach(([v, t, c]) => { if (!isNum(v)) return; g += `<line x1="${fx(W * 0.55, 1)}" x2="${W - 40}" y1="${fx(y(v), 1)}" y2="${fx(y(v), 1)}" stroke="${c}" stroke-width="1.4"/><rect x="${fx(W * 0.55, 1)}" y="${fx(y(v) - 14, 1)}" width="64" height="13" rx="4" fill="${c}"/><text x="${fx(W * 0.55 + 32, 1)}" y="${fx(y(v) - 4, 1)}" class="tag">${t}</text>`; });
    const pxl = R.px; g += `<line x1="0" x2="${W - 40}" y1="${fx(y(pxl), 1)}" y2="${fx(y(pxl), 1)}" class="pxl"/><rect x="${W - 44}" y="${fx(y(pxl) - 7, 1)}" width="44" height="14" rx="3" fill="#E8B04B"/><text x="${W - 22}" y="${fx(y(pxl) + 3, 1)}" class="tag">${UFMT(pxl, 0)}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="u-chart">${g}</svg>`;
  }

  /* ---------- mini candles (home) ---------- */
  function miniC() {
    const tf = U.mcTf, B = bars(tf); if (B.length < 6) return '<div class="t mut">Candles aa rahi hain…</div>';
    const now = Date.now(), xs = B.slice(-4), last = xs[3], forming = last.t + TFMS[tf] > now, hi = Math.max(...xs.map(b => b.h)), lo = Math.min(...xs.map(b => b.l)), pad = (hi - lo) * 0.1 || 0.5, H = 96, Y = v => 4 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 8);
    let g = ''; xs.forEach((b, i) => { const x = 16 + i * 40, up = b.c >= b.o, col = up ? '#22C08A' : '#F0484E', f = forming && i === 3, pat = f ? null : patternOf(b, i ? xs[i - 1] : B[B.length - 5]), imp = pat && IMPORTANT_PAT.has(pat);
      g += `<g data-act="cand" data-ci="${i}"><rect x="${x - 6}" y="0" width="34" height="${H}" fill="transparent"/>${imp ? `<rect x="${x - 4}" y="${fx(Y(b.h) - 3, 1)}" width="30" height="${fx(Y(b.l) - Y(b.h) + 6, 1)}" rx="5" class="glow"/>` : ''}<line x1="${x + 11}" x2="${x + 11}" y1="${fx(Y(b.h), 1)}" y2="${fx(Y(b.l), 1)}" stroke="${col}" stroke-width="2"/><rect x="${x}" y="${fx(Y(Math.max(b.o, b.c)), 1)}" width="22" height="${fx(Math.max(2, Math.abs(Y(b.o) - Y(b.c))), 1)}" fill="${f ? 'none' : col}" stroke="${col}" stroke-width="1.6" ${f ? 'stroke-dasharray="3 2"' : ''}/></g>`; });
    const px = PX(); if (isNum(px)) g += `<line x1="6" x2="170" y1="${fx(Y(px), 1)}" y2="${fx(Y(px), 1)}" stroke="#E8B04B" stroke-dasharray="2 3"/>`;
    const left = forming ? last.t + TFMS[tf] - now : 0;
    return `<div class="u-mc"><svg viewBox="0 0 176 ${H}" width="176" height="${H}">${g}</svg><div class="u-mcr"><div class="u-chips">${['1m', '5m', '15m', '1h', '4h'].map(k => `<button data-act="mctf" data-v="${k}" class="${k === tf ? 'on' : ''}">${MCN[k]}</button>`).join('')}</div>
      <div class="t mut">${forming ? `Nayi candle: ${dur(left)} baqi` : ''}</div><div class="t">${(() => { const p = patternOf(xs[2], xs[1]); return p ? `<b class="gd">${PAT[p][0]}</b> pichli candle` : 'Candle par tap → poori detail'; })()}</div></div></div>`;
  }
  function candleSheet(i) {
    const tf = U.mcTf, B = bars(tf), xs = B.slice(-4), b = xs[i]; if (!b) return ''; const prev = i ? xs[i - 1] : B[B.length - 5], forming = i === 3 && b.t + TFMS[tf] > Date.now(), pat = forming ? null : patternOf(b, prev);
    const r = b.h - b.l, body = Math.abs(b.c - b.o), up = b.c >= b.o, vs = B.slice(-24).map(x => x.v || 0), va = vs.reduce((a, v) => a + v, 0) / (vs.length || 1), vr = b.v && va ? b.v / va : null;
    const prior = B.slice(-14 - (4 - i), -(4 - i)), ph = prior.length ? Math.max(...prior.map(x => x.h)) : null, pl = prior.length ? Math.min(...prior.map(x => x.l)) : null;
    const brk = ph && b.c > ph ? `▲ BREAKOUT: pichli 10 candles ka high ${UFMT(ph, 1)} tor kar upar band hui.` : pl && b.c < pl ? `▼ BREAKDOWN: pichli 10 candles ka low ${UFMT(pl, 1)} tor kar neeche band hui.` : ph && b.h > ph ? `Upar ${UFMT(ph, 1)} tak gayi magar andar band hui — breakout pakka nahi.` : pl && b.l < pl ? `Neeche ${UFMT(pl, 1)} tak gayi magar andar band hui — breakdown pakka nahi.` : 'Breakout nahi — pichli range ke andar.';
    const mom = r && body / r > 0.6 ? (up ? 'Mazboot buyers (badi hari body)' : 'Mazboot sellers (badi laal body)') : r && body / r < 0.3 ? 'Kamzor — faisla nahi (choti body, lambi wicks)' : 'Darmiyana';
    return `<div class="sb"><h3 class="u-h" style="margin:0">${MCN[tf]} · ${pkt(b.t)}</h3><span class="pill ${forming ? 'p-yl' : ''}">${forming ? 'BAN RAHI' : 'CLOSED'}</span></div>
      ${pat ? `<div class="u-card ai"><div class="lbl">${PAT[pat][0]}</div><div class="s" style="margin-top:4px;line-height:1.55">${esc(PAT[pat][2])}</div></div>` : ''}
      <div class="g4 u-nums box"><div><small>OPEN</small><b>${UFMT(b.o, 2)}</b></div><div><small>HIGH</small><b class="up">${UFMT(b.h, 2)}</b></div><div><small>LOW</small><b class="dn">${UFMT(b.l, 2)}</b></div><div><small>CLOSE</small><b>${UFMT(b.c, 2)}</b></div></div>
      <div class="u-card"><div class="sb s"><span>Size</span><b>$${fx(r, 1)} · body ${sgnUsd(b.c - b.o)}</b></div><div class="sb s"><span>Momentum</span><b>${mom}</b></div><div class="sb s"><span>Volume</span><b>${vr ? `${fx(vr, 1)}× aam se${vr > 1.8 ? ' 🔥' : vr < 0.6 ? ' (patla)' : ''}` : '—'}</b></div></div>
      <div class="u-card"><div class="lbl">Breakout?</div><div class="s" style="margin-top:4px">${brk}</div></div>
      <div class="t mut">Candle ka naam aur breakout sirf maloomat hai, akela trade signal nahi.</div>`;
  }

  /* ---------- order flow ---------- */
  function flowBook() { const bk = st.data && st.data.book, off = st.offNow ? st.offNow.off : 0; if (!bk || !bk.walls) return null;
    const w = bk.walls.map(x => ({ p: x.price + off, q: x.qty, side: x.side, mult: x.mult })).sort((a, b) => b.p - a.p); return { w, imb: bk.imbalance, bid: bk.bidVol, ask: bk.askVol, t: bk.time }; }


  /* ---------- live tile states (blink + one-line label) ---------- */
  function tileStates() {
    const now = Date.now(), px = PX(), mk = MK(), a15 = (mk && mk.ms.atr15) || 5, T = {};
    // News: next big US event timer; blink 15 min before → 5 min after
    const nb = nextBig(); if (nb) { const dt = nb.t - now, nm = nb.title.replace(/ (m\/m|q\/q|y\/y)$/i, '').slice(0, 16);
      T.news = { lab: dt > 0 ? `${nm}<br><b>${dur(dt)}</b>` : `${nm}<br><b>● LIVE</b>`, cls: dt <= 15 * 60e3 && dt > -5 * 60e3 ? 'bk-gd' : dt <= 60 * 60e3 && dt > 0 ? 'hot' : '' }; }
    // Opportunity: newest active one not yet opened → blink green (BUY) / red (SELL)
    const act = oppList('today').filter(r => oppState(r, now).active), nw = act.find(r => !U.seen.has(r.id)) || null, o = nw || act[0];
    if (o) T.opp = { lab: `${o.side} ${UFMT(o.entry, 0)}${act.length > 1 ? `<br>+${act.length - 1} aur` : ''}`, cls: nw ? (o.side === 'BUY' ? 'bk-up' : 'bk-dn') : (o.side === 'BUY' ? 'on-up' : 'on-dn') };
    // Trend (M15): direction + weak/strong; blink for 30 min after it changes, and while strong
    const R = trendRead('15m'); if (R) { if (U.trDir !== R.dir) { U.trDir = R.dir; U.trT = now; } const strong = Math.abs(R.sc) >= 3, fresh = now - (U.trT || 0) < 30 * 60e3 && U.trT && R.dir;
      T.trend = R.dir ? { lab: `${R.dir > 0 ? '▲ UP' : '▼ DOWN'}<br><b>${strong ? 'STRONG' : 'weak'}</b>`, cls: (fresh || strong) ? (R.dir > 0 ? 'bk-up' : 'bk-dn') : (R.dir > 0 ? 'on-up' : 'on-dn') } : { lab: '↔ range', cls: '' }; }
    // Levels: price at a STRONG support/resistance, or a strong level just broke (last closed 15m candle)
    const L = levelsNow(); if (L && isNum(px)) { const near = L.xs.filter(l => l.strong && Math.abs(l.p - px) <= Math.max(1.5, 0.3 * a15)).sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px))[0];
      const B = bars('15m').filter(b => b.t + 900e3 <= now), c1 = B.length > 1 ? B[B.length - 1].c : null, c0 = B.length > 1 ? B[B.length - 2].c : null;
      const brk = isNum(c1) && isNum(c0) ? L.xs.find(l => l.strong && (c0 - l.p) * (c1 - l.p) < 0) : null;
      if (brk) T.levels = { lab: `TOOTA ${c1 > brk.p ? '▲' : '▼'}<br><b>${UFMT(brk.p, 0)}</b>`, cls: c1 > brk.p ? 'bk-up' : 'bk-dn' };
      else if (near) T.levels = { lab: `${near.res ? 'Strong R' : 'Strong S'}<br><b>${UFMT(near.p, 0)}</b>`, cls: near.res ? 'bk-dn' : 'bk-up' };
      else { const n2 = L.xs.slice().sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px))[0]; if (n2) T.levels = { lab: `${n2.strong ? 'strong' : 'weak'} ${n2.res ? 'R' : 'S'}<br><b>${UFMT(n2.p, 0)}</b>`, cls: '' }; } }
    // Order flow: blink when a big wall (≥8× normal) sits within $3 of price, or 2h taker buying/selling is lopsided (≥62% / ≤38%), or volume ≥2× normal
    const fb = flowBook(), f = st.an && st.an.flow; if (isNum(px)) { const w = fb ? fb.w.filter(x => x.mult >= 8 && Math.abs(x.p - px) <= 3).sort((a, b) => b.q - a.q)[0] : null, bp = f && isNum(f.buyPct) ? f.buyPct : null, rv = f && isNum(f.rvol) ? f.rvol : null;
      if (w) T.flow = { lab: `${w.side === 'ask' ? 'SELL wall' : 'BUY wall'}<br><b>${UFMT(w.p, 0)}</b>`, cls: w.side === 'ask' ? 'bk-dn' : 'bk-up' };
      else if (bp !== null && (bp >= 62 || bp <= 38)) T.flow = { lab: `${bp >= 62 ? 'Buyers' : 'Sellers'}<br><b>${fx(bp >= 62 ? bp : 100 - bp, 0)}%</b>`, cls: bp >= 62 ? 'bk-up' : 'bk-dn' };
      else if (rv !== null && rv >= 2) T.flow = { lab: `Volume<br><b>${fx(rv, 1)}×</b>`, cls: 'bk-gd' };
      else if (bp !== null) T.flow = { lab: `buyers ${fx(bp, 0)}%`, cls: '' }; }
    if (st.myTrade) { const tr = st.myTrade, d = tr.side === 'BUY' ? 1 : -1, pl = isNum(px) ? (px - tr.entry) * d : null; T.trade = { lab: isNum(pl) ? `<b>${sgnUsd(pl)}</b>` : 'ON', cls: isNum(pl) ? (pl >= 0 ? 'on-up' : 'on-dn') : '' }; }
    return T;
  }


  /* ---------- 📰 Weekend bulletin: the whole week + next week ---------- */
  const nyDay = t => new Date(t + (nyParts(t).h < 18 ? 0 : 864e5) - 5 * 3600e3).toISOString().slice(0, 10); // gold trading day (NY 18:00 → 17:00)
  function weekData() {
    const now = Date.now(), H = bars('1h').filter(b => b.t + 3600e3 <= now); if (H.length < 60) return null;
    // current/last trading week = since the latest Sunday 18:00 NY open
    let start = null; for (let i = H.length - 1; i > 0; i--) { if (H[i].t - H[i - 1].t > 20 * 3600e3) { start = i; break; } } if (start === null) start = Math.max(0, H.length - 120);
    const W = H.slice(start), prevW = (() => { let s0 = null; for (let i = start - 1; i > 0; i--) if (H[i].t - H[i - 1].t > 20 * 3600e3) { s0 = i; break; } return s0 === null ? null : H.slice(s0, start); })();
    const o = W[0].o, c = W[W.length - 1].c, h = Math.max(...W.map(b => b.h)), l = Math.min(...W.map(b => b.l));
    const days = []; const g = {}; for (const b of W) { const k = nyDay(b.t); (g[k] = g[k] || []).push(b); }
    for (const k of Object.keys(g).sort()) { const x = g[k]; days.push({ k, o: x[0].o, c: x[x.length - 1].c, h: Math.max(...x.map(b => b.h)), l: Math.min(...x.map(b => b.l)), t: x[0].t }); }
    const wi = weekInfo(), P = (h + l + c) / 3;
    return { W, o, c, h, l, ch: c - o, pct: (c - o) / o * 100, days, prev: prevW && prevW.length ? { o: prevW[0].o, c: prevW[prevW.length - 1].c, h: Math.max(...prevW.map(b => b.h)), l: Math.min(...prevW.map(b => b.l)) } : null,
      avg: wi && wi.avg, piv: { P, R1: 2 * P - l, S1: 2 * P - h, R2: P + (h - l), S2: P - (h - l) }, from: W[0].t, to: W[W.length - 1].t + 3600e3 };
  }
  function moveAfter(t, mins) { const B = bars('15m'); let i0 = -1; for (let i = B.length - 1; i >= 0; i--) if (B[i].t + 900e3 <= t) { i0 = i; break; } if (i0 < 0) return null; const base = B[i0].c, j = B.findIndex(b => b.t + 900e3 >= t + mins * 60e3); return j > i0 ? B[j].c - base : null; }
  /* ---------- V36: world angles for gold (news by category) ---------- */
  const ANG = [
    { k: 'fed', i: '🏦', n: 'FED aur sood (interest rate)', re: /federal reserve|\bfed\b|fomc|powell|rate cuts?|rate hikes?|interest rates?|dovish|hawkish|waller|williams|bowman|jefferson/i, cal: /fomc|federal funds|powell|fed |fomc member/i,
      how: 'Gold par koi sood (interest) nahi milta. Fed rate kam kare ya kam karne ka ishara de → dollar aur yields girte hain → gold upar. Rate barhe ya "der tak ooncha" rahe → gold par dabao.',
      bg: 'Fed America ka State Bank hai. Saal mein 8 meetings hoti hain; har meeting ke baad statement, Powell ki press conference, aur quarter mein ek dafa "dot plot" (officials ka agle saalon ke rate ka andaza). Market har waqt andaza lagati hai ke agli meeting mein cut hoga ya nahi — jab ye andaza badalta hai (kisi data ya taqreer se), gold sab se zyada hilta hai. Fed ke doosre officials (Waller, Williams, Bowman waghera) ki taqreerein bhi isi andaze ko badalti hain.',
      up: 'rate cut ki umeed barhe, Fed officials narm (dovish) baat karein', dn: 'mehngai ki fikar, cut ki umeed khatam ya hike ki baat' },
    { k: 'usdata', i: '📊', n: 'US maeeshat ka data (mehngai, naukriyan)', re: /\bcpi\b|\bpce\b|inflation|consumer prices|payrolls?|\bnfp\b|jobs report|jobless|unemployment|\bgdp\b|retail sales|\bppi\b|\bism\b|\bpmi\b|us economy|consumer (sentiment|confidence)/i, cal: /cpi|pce|payroll|non-farm|unemployment|gdp|retail|ppi|ism|pmi|jolts|claims|adp|sentiment|confidence|durable/i,
      how: 'Mehngai (CPI/PCE) aur naukriyan (NFP) Fed ke agle qadam ka rasta batate hain. Data kamzor ya mehngai kam → rate cut ki umeed → gold upar. Data garam → gold neeche.',
      bg: 'America ka data aksar 8:30 AM New York (6:30 PM PKT) par aata hai. Asal cheez "forecast vs actual" ka farq hai — forecast pehle se market ki qeemat mein shamil hota hai, sirf surprise gold ko hilata hai. Sab se bari reports: NFP (mahine ka pehla Jumma), CPI (mahine ke beech), PCE (mahine ke aakhir), GDP (quarter mein teen dafa), aur har Jumeraat jobless claims.',
      up: 'kamzor naukriyan, thandi mehngai, girti maeeshat', dn: 'mazboot naukriyan, garam mehngai' },
    { k: 'dollar', i: '💵', n: 'Dollar aur bond yields', re: /dollar|\bdxy\b|greenback|treasury yields?|bond yields?|10-year|real yields?|\byields?\b/i, cal: /auction|treasury/i,
      how: 'Gold dollar mein bikta hai. Dollar mazboot → baaqi duniya ke liye gold mehnga → talab kam → gold neeche. 10-saala yield barhe → sood wali cheezein behtar lagti hain → gold par dabao. Dollar/yields girein → gold ko sahara.',
      bg: 'DXY dollar ko 6 bari currencies (euro, yen, pound waghera) ke muqable naapta hai. US 10-saala bond ka yield (sood) "real yield" ke zariye gold se ulta chalta hai: jab mehngai nikaal kar sood zyada mile to log gold chhor kar bond lete hain. Pichle kuch saalon mein central banks ki khareed ne ye rishta kamzor kiya hai, lekin chhoti muddat (din/hafta) mein ab bhi kaam karta hai.',
      up: 'dollar ya yields girein', dn: 'dollar ya yields barhein' },
    { k: 'tariff', i: '🚢', n: 'Tariffs aur trade war', re: /tariffs?|trade war|trade deal|trade talks|customs dut|import tax|export (ban|curb|control)/i, cal: /$^/,
      how: 'Naye tariff ya trade war → maeeshat aur mehngai ka khauf → log mehfooz jagah (gold) dhoondte hain. Trade deal ya tariff hatna → khauf kam → gold se paisa nikal sakta hai. Kabhi tariff dollar ko bhi mazboot karte hain, is liye asar mila-jula ho sakta hai.',
      bg: 'America ke tariff (import par tax) doosre mulkon ko jawabi tariff par majboor karte hain. Is se tijarat dheemi, cheezein mehngi aur maeeshat ke girne ka khauf barhta hai — teeno gold ke haq mein. Magar agar tariff se US mehngai barhe aur Fed cut rok de, to ye gold ke khilaf bhi ja sakta hai. Is liye dekhna ye hai ke market "khauf" par react kar rahi hai ya "mehngai → Fed" par.',
      up: 'naye tariff, talks toot jayein, jawabi tariff', dn: 'trade deal, tariff mein chhoot ya hatna' },
    { k: 'china', i: '🇨🇳', n: 'China', re: /china|chinese|beijing|\bpboc\b|yuan|renminbi|shanghai gold/i, cal: /$^/,
      how: 'China duniya mein gold ka sab se bara khareedar hai (logon ki khareed + PBOC ki reserves). PBOC ka gold khareedna, China ka stimulus ya yuan ki kamzori → talab barhti hai → gold ko sahara. China ki maeeshat girna ya khareed rukna → talab kam.',
      bg: 'PBOC (China ka central bank) har mahine ki 7 tareekh ke aas paas apni gold reserves batata hai — lagataar khareed gold ka lamba sahara rahi hai. Chinese log property aur stocks kamzor hon to gold khareedte hain. Shanghai gold ki qeemat London se oopar ho (premium) to China ki talab mazboot samjhi jati hai. China–US tension tariff aur Taiwan ke zariye bhi gold ko chhoota hai.',
      up: 'PBOC khareed, stimulus, yuan kamzor, China–US tension', dn: 'PBOC khareed ruk jaye, China ki talab kam' },
    { k: 'war', i: '⚔️', n: 'Jang aur global tension', re: /\bwars?\b|missile|airstrike|air strike|invasion|military|(terror|drone|missile|military) attacks?|attacks? on (ships?|port|base|city|troops)|troops|ceasefire|truce|iran|israel|ukraine|russia|gaza|hezbollah|houthi|taiwan|north korea|middle east|geopolit|drone strike|nuclear/i, cal: /$^/,
      how: 'Jang, hamle, Middle East / Ukraine / Taiwan tension → khauf → gold "safe haven" ke tor par khareeda jata hai. Ceasefire ya aman ki baat → khauf kam → gold neeche aa sakta hai. Aksar ye asar jaldi aata hai aur jaldi utar jata hai, jab tak jang phaile nahi ya tel (oil) mehnga na ho.',
      bg: 'Geopolitical khauf gold ka purana sahara hai. Tajurba ye hai ke pehle din jhatka aata hai, phir agar jang mehdood rahe to qeemat wapas aa jati hai. Asar lamba tab hota hai jab (1) tel ki supply khatre mein ho (Middle East, Hormuz), (2) bari taqatein (US, Russia, China) seedha shamil hon, ya (3) sanctions se mulk dollar chhor kar gold rakhne lagein.',
      up: 'naya hamla, jang phaile, tel mehnga', dn: 'ceasefire, aman ke muzakraat kamyab' },
    { k: 'politics', i: '🗳️', n: 'Siyasat (election, hukoomat, shutdown)', re: /election|vote|ballot|government (shutdown|collapse)|shutdown|impeach|coup|debt ceiling|resign|no-confidence|parliament|prime minister|president(ial)?|white house|congress|senate/i, cal: /$^/,
      how: 'Election ka ghair-yaqeeni nateeja, hukoomat girna, US government shutdown ya debt ceiling ka jhagra → ghair-yaqeeni → gold ko sahara. Mamla hal ho jaye → asar khatam.',
      bg: 'Siyasi jhatke tab gold ko hilate hain jab woh maeeshat ya dollar par shak paida karein: US shutdown (data ruk jata hai, Fed andhere mein), debt ceiling (America ke default ka khauf), Fed ki azadi par sawal (President ka Fed par dabao), ya bare mulkon mein hukoomat girna. Aam elections ka asar aksar chhota aur thori der ka hota hai.',
      up: 'shutdown, default ka khauf, Fed par siyasi dabao, hukoomat girna', dn: 'budget deal, siyasi mamla hal' },
    { k: 'cb', i: '🏛️', n: 'Central banks aur ETF ki khareed', re: /central banks? (buy|buying|purchas|add)|gold reserves|reserve(s)? .*gold|\betfs?\b|spdr|gld\b|world gold council|\bwgc\b|gold demand|gold imports|india.*gold|gold.*india/i, cal: /$^/,
      how: 'Duniya ke central banks (China, India, Turkey, Poland waghera) reserves mein gold barha rahe hain — ye lambi muddat ka sahara hai. Gold ETF mein paisa aaye (inflows) → talab upar; paisa nikle (outflows) → dabao. India/China ki jewellery talab bhi asar karti hai.',
      bg: 'World Gold Council (WGC) har mahine ETF flows aur har quarter central bank khareed batata hai. 2022 ke baad central banks har saal 1,000 ton ke qareeb khareed rahe hain — is liye gold girne par bhi neeche khareedar milte hain. ETF flows Western investors ka mood batate hain: yields girein to ETF mein paisa aata hai.',
      up: 'central bank khareed, ETF inflows, India/China talab', dn: 'ETF outflows, central banks bechein' },
    { k: 'gold', i: '🥇', n: 'Gold market ki apni baat (analysts)', re: /gold|bullion|xau|precious metal/i, cal: /$^/,
      how: 'Analysts aur market reports kya keh rahe hain — targets, forecasts, record high. Ye khud wajah nahi, magar market ka mood batata hai. Jab sab ek hi taraf hon to aksar ulta jhatka bhi aata hai.',
      bg: 'Bare banks (Goldman, JPMorgan, UBS waghera) aur research firms gold ke targets dete hain. Ye aam tor par pichli harkat ke peeche chalte hain. Kaam ki baat ye hai ke kya log mazeed khareedne ka keh rahe hain (bullish) ya profit lene ka (bearish) — aur kya qeemat un ki baat maan rahi hai.',
      up: 'analysts ke targets upar, record high ki baat', dn: 'profit-taking, correction ki baat' }
  ];
  const ANGK = Object.fromEntries(ANG.map(a => [a.k, a]));
  function angleOf(t) { const o = ['war', 'tariff', 'china', 'fed', 'usdata', 'politics', 'cb', 'dollar', 'gold']; for (const k of o) if (ANGK[k].re.test(t || '')) return k; return 'gold'; }
  /* importance of a headline: HIGH = big policy/war/data words or strong score; MEDIUM = clear gold/dollar link; LOW = rest */
  const IMP_RE = /\bfed\b|fomc|powell|rate (cut|hike)|cpi|payroll|\bnfp\b|pce|emergency|\bwars?\b|invasion|missile|nuclear|attack|sanction|tariff|default|shutdown|record high|central bank.*gold|pboc.*gold/i;
  function impOf(h) { const a = Math.abs(h.s || 0); return IMP_RE.test(h.title || '') || a >= 0.7 ? 3 : a >= 0.3 || /gold|dollar|yield|inflation/i.test(h.title || '') ? 2 : 1; }
  const IMPL = { 3: ['🔴', 'HIGH', 'imp-h'], 2: ['🟠', 'MEDIUM', 'imp-m'], 1: ['⚪', 'LOW', 'imp-l'] };
  const impBadge = (lv, corner) => `<span class="imp ${IMPL[lv][2]}${corner ? ' cn' : ''}">${lv === 3 ? 'IMP · ' : ''}${IMPL[lv][1]}</span>`;
  const evImp = e => e.impact === 'High' ? 3 : e.impact === 'Medium' ? 2 : 1;
  function weekNews(from, to) { const W = (st.newsWeek && st.newsWeek.items) || [], L = ((st.news && st.news.headlines) || []).map(h => ({ t: h.t, title: h.title, source: h.source, url: h.url, s: h.s })), seen = new Set(), out = [];
    for (const x of [...W, ...L]) { if (!x || !x.title || !(x.t >= from && x.t <= to)) continue; const k = x.title.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 80); if (seen.has(k)) continue; seen.add(k); out.push({ ...x, a: x.a || angleOf(x.title), s: isNum(x.s) ? x.s : (N.scoreHeadline ? N.scoreHeadline(x.title).s : 0) }); }
    return out.sort((a, b) => b.t - a.t); }
  function angleStats(items) { const g = {}; for (const a of ANG) g[a.k] = { a, xs: [], bull: 0, bear: 0, net: 0 };
    for (const x of items) { const G = g[x.a] || g.gold; G.xs.push(x); if (x.s > 0.15) G.bull++; else if (x.s < -0.15) G.bear++; G.net += x.s || 0; }
    for (const G of Object.values(g)) { G.n = G.xs.length; G.tilt = G.n ? G.net / Math.max(4, G.n) : 0; G.top = G.xs.slice().sort((p, q) => impOf(q) - impOf(p) || Math.abs(q.s) - Math.abs(p.s) || q.t - p.t).slice(0, 3); }
    return g; }
  async function loadNewsWeek() { try { const r = await fetch('data/news_week.json?ts=' + Math.floor(Date.now() / 1800e3), { cache: 'no-store' }); if (r.ok) st.newsWeek = await r.json(); } catch { } }
  U.wkItems = [];
  function whSheet() { const h = U.whItem; if (!h) return ''; const A = ANGK[h.a] || ANGK.gold, d = headDir(h), lv = impOf(h), more = U.newsOpen['wh' + h.a];
    const rel = weekNews(Date.now() - 7 * 864e5, Date.now()).filter(x => x.a === h.a && x.title !== h.title).slice(0, 4);
    return `${U.whFrom ? '<button class="u-link" data-act="wk" style="margin:0 0 8px">‹ Bulletin par wapas</button>' : ''}<div class="u-row" style="flex-wrap:wrap">${impBadge(lv)}<span class="pill">${A.i} ${esc(A.n)}</span><span class="pill ${d > 0 ? 'p-up' : d < 0 ? 'p-dn' : ''}">${d > 0 ? '▲ gold ke haq mein' : d < 0 ? '▼ gold ke khilaf' : '↔ saaf nahi'}</span></div>
      <h3 class="u-h">${esc(h.title)}</h3><div class="t mut">${esc(h.source || '')} · ${h.t ? pktFull(h.t) + ' PKT' : ''}</div>
      <div class="u-card ai"><div class="lbl">Ye khabar kis baare mein hai</div><div class="s" style="margin-top:6px;line-height:1.6">${esc(A.n)}: ${esc(A.how)}</div><div class="s" style="margin-top:8px;line-height:1.6"><b>Is khabar ka asar:</b> ${esc(headWhy(h))}</div></div>
      <div class="u-card"><div class="lbl">Background</div><div class="s sub" style="margin-top:6px;line-height:1.6">${esc(more ? A.bg : A.bg.slice(0, 140) + '…')}</div>${more ? `<div class="s" style="margin-top:8px;line-height:1.6"><b class="up">Gold upar jata hai jab:</b> ${esc(A.up)}.<br><b class="dn">Gold neeche jata hai jab:</b> ${esc(A.dn)}.</div>` : ''}<button class="u-link" data-act="newsmore" data-v="wh${h.a}">${more ? 'Kam dikhao ‹' : 'See more ›'}</button></div>
      ${rel.length ? `<div class="u-card"><div class="lbl">Isi mauzu ki aur khabrein (7 din)</div>${rel.map(x => `<div class="s" style="margin-top:7px"><span class="${headDir(x) > 0 ? 'up' : headDir(x) < 0 ? 'dn' : 'mut'}">${headDir(x) > 0 ? '▲' : headDir(x) < 0 ? '▼' : '↔'}</span> ${esc(x.title)} <span class="t mut">· ${dur(Date.now() - x.t)} pehle</span></div>`).join('')}</div>` : ''}
      ${h.url ? `<a class="u-btn gh" href="${esc(h.url)}" target="_blank" rel="noopener">Asal khabar parhein ›</a>` : ''}`; }
  function wkBulletin() {
    const w = weekData(), now = Date.now(), m = mktState(), fs = +LS.get('u_fs', 1), fn = +LS.get('u_fn', 1); if (!w) return '<p class="mut">Hafte ka data abhi kam hai.</p>';
    const c4 = bars('4h').map(b => b.c), cD = (() => { const g = {}; for (const b of bars('4h')) g[nyDay(b.t)] = b.c; return Object.values(g); })();
    const t1 = (MK() && MK().ms.trend) || 0, t4 = c4.length > 60 ? (ema(c4.slice(-120), 20) > ema(c4.slice(-120), 50) ? 1 : -1) : 0, tD = cD.length > 22 ? (ema(cD, 10) > ema(cD, 20) ? 1 : -1) : 0;
    const N0 = n => `<b class="n">${UFMT(n, 0)}</b>`, N1 = n => `<b class="n">${UFMT(n, 1)}</b>`, S = v => `<b class="n ${v >= 0 ? 'up' : 'dn'}">${sgnUsd(v, 1)}</b>`;
    const big = w.days.slice().sort((a, b) => Math.abs(b.c - b.o) - Math.abs(a.c - a.o))[0];
    const dayName = k => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(k + 'T12:00:00Z'));
    const ev = (() => { const g = new Map(); for (const e of usEvents().filter(e => (e.impact === 'High' || e.impact === 'Medium') && e.t >= w.from && e.t <= now)) { const x = g.get(e.t); if (x) { x.title += ' + ' + e.title; if (e.impact === 'High') x.impact = 'High'; } else g.set(e.t, { ...e }); } return [...g.values()]; })();
    const evNext = usEvents().filter(e => (e.impact === 'High' || e.impact === 'Medium') && e.t > now && e.t < now + 9 * 864e5);
    const ser = k => { try { const sr = M.state && M.state.series && M.state.series[k]; if (!sr || sr.length < 20) return null; const a = sr.find(x => x.t >= w.from) || sr[0], b = sr[sr.length - 1]; return { a: a.c, b: b.c, ch: (b.c - a.c) / a.c * 100, d: b.c - a.c }; } catch { return null; } };
    const dx = ser('dxy'), ty = ser('tnx'), cot = (() => { try { return M.state.cot && M.state.cot.XAU; } catch { return null; } })();
    const items = weekNews(w.from - 12 * 3600e3, now), AS = angleStats(items), recent = angleStats(items.filter(x => x.t > now - 3 * 864e5));
    U.wkItems = []; const hLine = x => { const i = U.wkItems.push(x) - 1, d = headDir(x); return `<div class="u-hl" data-act="wh" data-v="${i}">${impBadge(impOf(x))}<span class="${d > 0 ? 'up' : d < 0 ? 'dn' : 'mut'}">${d > 0 ? '▲' : d < 0 ? '▼' : '↔'}</span> ${esc(x.title)} <span class="t mut">· ${esc(x.source || '')} · ${pktDay(x.t).slice(5)}</span></div>`; };
    const verd = v => v > 0.12 ? '<span class="pill p-up">▲ gold ke haq mein</span>' : v < -0.12 ? '<span class="pill p-dn">▼ gold ke khilaf</span>' : '<span class="pill">↔ mila-jula</span>';
    // per-angle extra facts from numbers / calendar
    const evMove = e => { const a30 = moveAfter(e.t, 30), a120 = moveAfter(e.t, 120); return `<div class="u-sess"><div class="sb"><span class="b">${e.impact === 'High' ? '🔴 ' : '🟠 '}${esc(e.title)}</span><span class="t mut">${pktFull(e.t)}</span></div><div class="t">${e.actual ? `Actual ${esc(e.actual)} vs forecast ${esc(e.forecast ?? '—')} · ` : ''}Gold 30 min ${isNum(a30) ? S(a30) : '—'} · 2 ghante ${isNum(a120) ? S(a120) : '—'}</div></div>`; };
    const extra = { dollar: (dx || ty) ? `<div class="g2 u-nums" style="margin:8px 0"><div><small>DOLLAR (DXY) HAFTA</small><b class="${dx && dx.ch > 0 ? 'dn' : 'up'}">${dx ? (dx.ch >= 0 ? '+' : '') + fx(dx.ch, 2) + '%' : '—'}</b></div><div><small>US 10Y YIELD HAFTA</small><b class="${ty && ty.d > 0 ? 'dn' : 'up'}">${ty ? (ty.d >= 0 ? '+' : '') + fx(ty.d * 100, 0) + ' bp' : '—'}</b></div></div><p>${dx ? (dx.ch > 0.2 ? 'Dollar mazboot hua — gold ke khilaf.' : dx.ch < -0.2 ? 'Dollar kamzor hua — gold ke haq mein.' : 'Dollar taqreeban barabar raha.') : ''} ${ty ? (ty.d > 0.05 ? 'Yields barhe — gold par dabao.' : ty.d < -0.05 ? 'Yields gire — gold ko sahara.' : 'Yields mein khaas tabdeeli nahi.') : ''} <span class="mut">(rang gold ke hisaab se: hara = gold ke liye acha)</span></p>` : '' };
    for (const k of ['fed', 'usdata']) { const xs = ev.filter(e => ANGK[k].cal.test(e.title)); if (xs.length) extra[k] = `<div style="margin:6px 0">${xs.slice(-6).map(evMove).join('')}</div>`; }
    const numVote = { dollar: (dx ? (dx.ch > 0.3 ? -1 : dx.ch < -0.3 ? 1 : 0) : 0) + (ty ? (ty.d > 0.08 ? -1 : ty.d < -0.08 ? 1 : 0) : 0) };
    const order = ANG.map(a => ({ a, G: AS[a.k], w: (a.k === 'gold' ? 0.3 : 1) * AS[a.k].n * (0.3 + Math.abs(AS[a.k].tilt)) + (extra[a.k] ? 3 : 0) + (AS[a.k].xs.some(x => impOf(x) === 3) ? 2 : 0) })).sort((p, q) => q.w - p.w);
    const angCard = ({ a, G }) => { const v = a.k === 'dollar' && numVote.dollar ? numVote.dollar * 0.3 + G.tilt : G.tilt;
      if (!G.n && !extra[a.k]) return `<div class="u-card ang"><div class="sb"><b>${a.i} ${esc(a.n)}</b><span class="pill">— khaamosh</span></div><div class="t mut" style="margin-top:4px">Is hafte is mauzu par koi khaas khabar nahi mili.</div></div>`;
      return `<div class="u-card ang"><div class="sb"><b>${a.i} ${esc(a.n)}</b>${verd(v)}</div><div class="t mut" style="margin:4px 0">${G.n} khabrein · ${G.bull} gold ke haq mein · ${G.bear} khilaf</div>
        <p><b>Ye gold ko kaise hilata hai:</b> ${esc(a.how)}</p>${extra[a.k] || ''}${G.top.length ? `<div class="lbl" style="margin-top:6px">Is hafte ki khas khabrein (tap → detail)</div>${G.top.map(hLine).join('')}` : ''}
        <p><b>Is hafte ka nateeja:</b> ${v > 0.12 ? `Is mauzu ne gold ko <b class="up">sahara</b> diya` : v < -0.12 ? `Is mauzu ne gold par <b class="dn">dabao</b> dala` : 'Is mauzu se gold ko koi ek taraf ka saaf dhakka nahi mila'}${(v > 0.12 && w.ch > 0) || (v < -0.12 && w.ch < 0) ? ' — aur qeemat ne bhi yehi kiya.' : (v > 0.12 && w.ch < 0) || (v < -0.12 && w.ch > 0) ? ' — magar qeemat ulti chali, yaani market ne is ko zyada ahmiyat nahi di.' : '.'}</p></div>`; };
    const cotCard = cot && isNum(cot.net) ? `<div class="u-card ang"><div class="sb"><b>🐋 Bare players (CFTC, hedge funds)</b>${verd(cot.change > 0 ? 0.2 : cot.change < 0 ? -0.2 : 0)}</div>
      <p>COMEX gold mein "managed money" (hedge funds) ki net khareed ${N0(cot.net)} contracts hai — pichle hafte se ${cot.change >= 0 ? '+' : ''}${UFMT(cot.change, 0)}. ${cot.change > 0 ? 'Yaani bare players ne aur khareeda.' : cot.change < 0 ? 'Yaani bare players ne kuch becha / profit liya.' : ''} Ye sath ${Math.round(cot.weeks || 0)} hafton mein ${fx((cot.percentile || 0) * 100, 0)}% par hai — ${cot.percentile > 0.85 ? 'bohat bhari khareed (crowded) — ulte jhatke ka khatra zyada' : cot.percentile < 0.2 ? 'bohat kam khareed — neeche girne ki gunjaish kam' : 'darmiyana'}.</p><div class="t mut">Report ${esc(cot.date || '')} (Mangal ka data, Jumma ko aata hai).</div></div>` : '';
    // ---- next week, angle by angle
    const nextLines = ANG.map(a => { const cal = evNext.filter(e => a.cal.test(e.title)), R = recent[a.k], hot = R.n >= 4;
      if (!cal.length && !hot && !['fed', 'dollar', 'war'].includes(a.k)) return '';
      return `<div class="u-sess"><div class="b">${a.i} ${esc(a.n)}</div>
        ${cal.length ? `<div class="t">📅 ${cal.slice(0, 4).map(e => `${e.impact === 'High' ? '🔴' : '🟠'} ${esc(e.title)} — ${pktFull(e.t)}`).join('<br>📅 ')}</div>` : ''}
        ${hot ? `<div class="t">🔥 Garam mauzu: pichle 3 din ${R.n} khabrein, jhukao ${R.tilt > 0.12 ? '<b class="up">gold ke haq mein</b>' : R.tilt < -0.12 ? '<b class="dn">gold ke khilaf</b>' : 'mila-jula'}${R.top[0] ? ` — "${esc(R.top[0].title.slice(0, 90))}"` : ''}</div>` : ''}
        <div class="t"><span class="up">▲ upar agar:</span> ${esc(a.up)} · <span class="dn">▼ neeche agar:</span> ${esc(a.dn)}</div></div>`; }).filter(Boolean).join('');
    // ---- combined opinion: every factor votes
    const votes = [['1h trend', t1], ['4h trend', t4], ['Rozana trend', tD], ['Dollar + yields', Math.max(-1, Math.min(1, numVote.dollar))]];
    for (const k of ['fed', 'usdata', 'tariff', 'china', 'war', 'politics', 'cb']) { const G = AS[k]; if (G.n >= 2) votes.push([ANGK[k].i + ' ' + ANGK[k].n.split(' (')[0], G.tilt > 0.12 ? 1 : G.tilt < -0.12 ? -1 : 0]); }
    if (cot && isNum(cot.percentile)) votes.push(['🐋 Bare players', cot.percentile > 0.85 ? -1 : cot.change > 0 ? 1 : cot.change < 0 ? -1 : 0]);
    const sum = votes.reduce((s, v) => s + v[1], 0), pro = votes.filter(v => v[1] > 0), con = votes.filter(v => v[1] < 0), lean = sum >= 2 ? 1 : sum <= -2 ? -1 : 0;
    const avg = w.avg || (w.h - w.l), upT = w.c + 0.6 * avg, dnT = w.c - 0.6 * avg, L = levelsNow();
    const hotK = Object.values(recent).filter(G => G.n).sort((p, q) => q.n - p.n)[0];
    const lowNews = items.length < 25;
    return `<div class="u-wk" style="--fs:${fs};--fn:${fn}"><div class="sb"><h3 class="u-h" style="margin:0">📰 Weekend Bulletin</h3></div>
      <div class="u-row" style="margin:8px 0 10px"><span class="t mut">Text</span><button class="u-tg" data-act="fs" data-v="-1">A−</button><button class="u-tg" data-act="fs" data-v="1">A+</button><span class="t mut" style="margin-left:8px">Numbers</span><button class="u-tg" data-act="fn" data-v="-1">1−</button><button class="u-tg" data-act="fn" data-v="1">1+</button></div>
      <div class="t mut">${pktFull(w.from)} → ${pktFull(w.to)} PKT${!m.open ? ` · market khulegi ${pktFull(m.reopen)}` : ''}</div>
      <div class="u-card ai"><div class="lbl">⚡ Khulasa (30 second mein)</div><ul class="k">
        <li>Gold hafte mein ${S(w.ch)} (${fx(w.pct, 2)}%), range ${N0(w.h - w.l)} dollar${w.avg ? (w.h - w.l > w.avg * 1.15 ? ' — tez hafta' : w.h - w.l < w.avg * 0.85 ? ' — dheema hafta' : '') : ''}.</li>
        ${order.filter(o => o.a.k !== 'gold' && (o.G.n || extra[o.a.k])).slice(0, 3).map(o => `<li>${o.a.i} ${esc(o.a.n.split(' (')[0])}: ${o.G.tilt > 0.12 || (o.a.k === 'dollar' && numVote.dollar > 0) ? 'gold ke <b class="up">haq</b> mein' : o.G.tilt < -0.12 || (o.a.k === 'dollar' && numVote.dollar < 0) ? 'gold ke <b class="dn">khilaf</b>' : 'mila-jula'}${o.G.n ? ` (${o.G.n} khabrein)` : ''}.</li>`).join('')}
        <li>Agle hafte ka jhukao: ${lean > 0 ? '<b class="up">UPAR</b>' : lean < 0 ? '<b class="dn">NEECHE</b>' : '<b class="gd">do-tarfa</b>'} · andazan range ${N0(dnT)}–${N0(upT)}.</li></ul></div>
      <div class="u-card"><div class="lbl">1 · Hafte ka nateeja</div><div class="g4 u-nums"><div><small>OPEN</small>${N1(w.o)}</div><div><small>HIGH</small>${N1(w.h)}</div><div><small>LOW</small>${N1(w.l)}</div><div><small>CLOSE</small>${N1(w.c)}</div></div>
        <p>Gold is hafte ${S(w.ch)} (${fx(w.pct, 2)}%) ${w.ch >= 0 ? 'upar' : 'neeche'} band hua. Poori harkat ${N0(w.h - w.l)} dollar ki rahi${w.avg ? ` — aam hafte (${N0(w.avg)}) se ${w.h - w.l > w.avg * 1.15 ? 'ZYADA, yaani tez hafta' : w.h - w.l < w.avg * 0.85 ? 'KAM, yaani dheema hafta' : 'taqreeban barabar'}` : ''}. Close hafte ki range ke ${(w.c - w.l) / ((w.h - w.l) || 1) > 0.66 ? 'UPAR wale hisse mein hua — khareedar aakhir tak haavi rahe' : (w.c - w.l) / ((w.h - w.l) || 1) < 0.34 ? 'NEECHE wale hisse mein hua — bechne wale aakhir tak haavi rahe' : 'beech mein hua — aakhir mein koi haavi nahi tha'}.${w.prev ? ` Pichle hafte ka close ${N1(w.prev.c)} tha.` : ''}</p>
        <div class="lbl" style="margin-top:8px">Din ba din</div>${w.days.map(d => `<div class="sb u-sess"><span>${dayName(d.k)}</span><span>${S(d.c - d.o)} · ${N0(d.l)}–${N0(d.h)}</span></div>`).join('')}<p>Sab se bara din ${dayName(big.k)} tha (${S(big.c - big.o)}).</p></div>
      <div class="lbl" style="margin:14px 4px 6px">2 · Gold kyun hila — har zawiye se</div>
      ${lowNews ? `<div class="t mut" style="margin:0 4px 8px">ℹ️ Abhi ${items.length} khabrein jama hain. Robot har ~2 ghante duniya ki khabrein (FED, tariff, China, jang, siyasat…) jama karta hai — agle hafte ka bulletin poora hoga.</div>` : ''}
      ${order.map(angCard).join('')}${cotCard}
      ${ev.length ? `<div class="u-card"><div class="lbl">📅 Is hafte ka US calendar aur gold ka jawab</div>${ev.slice(-10).map(evMove).join('')}</div>` : ''}
      <div class="u-card"><div class="lbl">3 · Rujhaan (chart ka trend)</div><div class="g3 u-nums"><div><small>1 GHANTA</small><b class="${t1 > 0 ? 'up' : 'dn'}">${t1 > 0 ? '▲ UPAR' : '▼ NEECHE'}</b></div><div><small>4 GHANTE</small><b class="${t4 > 0 ? 'up' : 'dn'}">${t4 > 0 ? '▲ UPAR' : t4 < 0 ? '▼ NEECHE' : '—'}</b></div><div><small>ROZANA</small><b class="${tD > 0 ? 'up' : 'dn'}">${tD > 0 ? '▲ UPAR' : tD < 0 ? '▼ NEECHE' : '—'}</b></div></div>
        <p>${t4 === tD && t4 ? `Bara rujhaan saaf ${t4 > 0 ? 'UPAR' : 'NEECHE'} hai — ${t1 === t4 ? 'chhota trend bhi saath hai.' : 'magar chhota (1h) trend ulta hai, yaani abhi wapsi (pullback) chal rahi hai.'}` : 'Bare aur chhote trend mile-jule hain — market faisla nahi kar payi.'}</p>
        <p><b>Levels:</b> hafte ka high ${N1(w.h)} (resistance), low ${N1(w.l)} (support), pivot ${N1(w.piv.P)} · R1 ${N0(w.piv.R1)} · S1 ${N0(w.piv.S1)}${L && L.xs.filter(l => l.strong).length ? ` · abhi ke strong: ${L.xs.filter(l => l.strong).slice(0, 3).map(l => N0(l.p)).join(', ')}` : ''}.</p></div>
      <div class="lbl" style="margin:14px 4px 6px">4 · Agla hafta — har zawiye se</div>
      <div class="u-card">${nextLines || '<p class="mut">Agle hafte ka calendar abhi nahi aaya (aam tor par Sunday ko aata hai).</p>'}
        ${HOLI.filter(h => h.close > now && h.close < now + 9 * 864e5).map(h => `<p>⚠️ ${h.name}: ${esc(h.note)} — chhutti ke aas paas volume patla, achanak jhatke mumkin.</p>`).join('')}</div>
      <div class="u-card ai"><div class="lbl">5 · Opinion — sab zawiye mila kar</div>
        <div class="u-votes">${votes.map(([n, v]) => `<div class="sb s"><span>${esc(n)}</span><b class="${v > 0 ? 'up' : v < 0 ? 'dn' : 'mut'}">${v > 0 ? '▲ upar' : v < 0 ? '▼ neeche' : '— neutral'}</b></div>`).join('')}</div>
        <p style="margin-top:8px">${pro.length} cheezein upar ke haq mein, ${con.length} neeche ke haq mein. Is liye agle hafte ka jhukao ${lean > 0 ? '<b class="up">UPAR</b> hai' : lean < 0 ? '<b class="dn">NEECHE</b> hai' : '<b class="gd">do-tarfa</b> hai (koi saaf jhukao nahi — range ka imkaan)'}.${hotK && hotK.n >= 4 ? ` Sab se garam mauzu abhi ${hotK.a.i} ${esc(hotK.a.n.split(' (')[0])} hai — is ki nayi khabar sab se bara jhatka de sakti hai.` : ''}</p>
        <p>Aam hafte ki range ~${N0(avg)} dollar hai, to gold ${N0(dnT)} se ${N0(upT)} ke beech ghoom sakta hai.<br><b class="up">Agar ${UFMT(w.piv.R1, 0)} ke upar din band ho</b> → ${N0(w.piv.R2)} aur phir ${N0(w.h + 0.5 * avg)}.<br><b class="dn">Agar ${UFMT(w.piv.S1, 0)} ke neeche din band ho</b> → ${N0(w.piv.S2)} aur phir ${N0(w.l - 0.5 * avg)}.<br>Pivot ${N0(w.piv.P)} ke aas paas rahe to range ka hafta.</p>
        <p class="mut">Ye opinion andaza hai (trend, dollar, khabron ka mizaaj, bare players) — test kiya hua signal nahi. Khabron ka "haq/khilaf" alfaz se naapa gaya hai, galat bhi ho sakta hai. Trade ke liye Opportunity window ke tested % dekhein.</p></div></div>`;
  }

  /* =============================== VIEWS =============================== */
  /* V44 MARKET MODE card + breakout radar (tested numbers live in engine.js VM) */
  /* V47: compact boxes — highlight + one key line + one action; "Summary ›" opens that box's science + rule */
  const MODE = { VOLATILE: ['🔥', 'Bare move ka waqt', 'Trend ke saath, SL bara. Ulti entry nahi.'], ACTIVE: ['⚡', 'Achhi harkat', '🟣 Scalp ka achha waqt. Breakout par na bhaagein.'],
    NORMAL: ['🙂', 'Aam din', 'Sirf tested signal, chhota size.'], QUIET: ['😴', 'Market so rahi hai', 'Chhote TP ya trade na karein.'] };
  function modeNow() { try { return window.MGE.volMode(bars('15m'), Date.now()); } catch { return null; } }
  const bxClr = k => k === 'up' ? 'var(--up,#22C08A)' : k === 'dn' ? 'var(--dn,#F0484E)' : k === 'gd' ? 'var(--gold,#E8B04B)' : 'var(--u-line)';
  const bx = (key, clr, title, pill, line, act) => `<div class="u-card u-bx" data-act="sum" data-v="${key}" style="border:2px solid ${bxClr(clr)}"><div class="sb"><div class="lbl">${title}</div>${pill || ''}</div><div class="s b u-bx1">${line}</div>${act ? `<div class="t u-bx2">👉 ${act}</div>` : ''}</div>`;
  function modeCard() { const v = modeNow(); if (!v) return ''; const M = MODE[v.mode], px = PX();
    return bx('mode', v.mode === 'VOLATILE' ? 'dn' : v.mode === 'QUIET' ? 'up' : 'gd', '🧭 Market Mode', `<span class="pill ${v.mode === 'VOLATILE' ? 'p-dn' : v.mode === 'QUIET' ? 'p-up' : 'p-gd'}">${M[0]} ${v.mode}</span>`,
      `Agle 2 ghante ~$${fx(v.pred, 0)}${isNum(px) ? ` (${UFMT(px - v.pred / 2, 0)}–${UFMT(px + v.pred / 2, 0)})` : ''} · bara move ${fx(v.pBig * 100, 0)}%`, M[2]); }
  U.bo = LS.get('boSeen', ''); U.modeLast = LS.get('modeLast', '');
  function modeWatch() { if (!mktState().open) return; const v = modeNow(); if (!v) return;
    if (v.mode !== U.modeLast) { const prev = U.modeLast; U.modeLast = v.mode; LS.set('modeLast', v.mode);
      if (prev && (v.mode === 'VOLATILE' || (prev === 'VOLATILE' && v.mode !== 'ACTIVE'))) phoneAlert('alert', `${MODE[v.mode][0]} Market Mode: ${v.mode}`, `Agle 2 ghante ki range ~$${fx(v.pred, 0)} · bara move ka chance ${fx(v.pBig * 100, 0)}%\n👉 ${MODE[v.mode][2]}`, 'mode', 0); }
    let b = null; try { b = window.MGE.breakoutRead(bars('15m'), Date.now()); } catch { }
    if (b && b.key !== U.bo && Date.now() - (b.t + 900e3) < 10 * 60e3) { U.bo = b.key; LS.set('boSeen', b.key);
      const why = b.kind === 'novol' ? 'bina volume ke' : b.kind === 'vol' ? `tez volume (${fx(b.vr, 1)}× normal) ke saath` : b.kind === 'squeeze' ? 'dabi hui market se' : `volume ${isNum(b.vr) ? fx(b.vr, 1) + '×' : '—'}`;
      phoneAlert(b.kind === 'vol' ? 'alert' : 'soft', `📣 Breakout ${b.dir > 0 ? 'UPAR ▲' : 'NEECHE ▼'} — 4 ghante ki range ${b.dir > 0 ? 'ki chhat' : 'ka farsh'} ${UFMT(b.level, 1)} toota`,
        `${why} · Test (${b.n} breakouts): ${fx(b.run * 100, 0)}% ne +$10 aur chala, ${fx(b.fail * 100, 0)}% wapas range mein aaye.\n👉 ${b.fail >= 0.6 ? 'Peeche mat bhaagein — nakli breakout ka imkaan zyada.' : 'Asli aur nakli barabar — sirf tested signal ka intezar karein.'} (Maloomat, signal nahi.)`, 'bo-' + b.t, b.dir); } }
  /* V45: new features as big Home boxes so nothing stays hidden; 🔬 Science page explains every change + action */
  function boxRadar() { let b = null; try { b = window.MGE.breakoutRead(bars('15m'), Date.now()); } catch { }
    const B = bars('15m').filter(x => x.t + 900e3 <= Date.now()).slice(-16), hi = B.length ? Math.max(...B.map(x => x.h)) : null, lo = B.length ? Math.min(...B.map(x => x.l)) : null, last = LS.get('boLast', null);
    if (b && (!last || last.key !== b.key)) LS.set('boLast', { key: b.key, t: b.t, dir: b.dir, level: b.level, kind: b.kind, run: b.run, fail: b.fail, vr: b.vr });
    const L = LS.get('boLast', null), fresh = L && Date.now() - L.t < 2 * 3600e3;
    return fresh ? bx('radar', L.dir > 0 ? 'up' : 'dn', '📣 Breakout', '', `${L.dir > 0 ? '▲' : '▼'} ${UFMT(L.level, 0)} toota · ${fx(L.fail * 100, 0)}% wapas aate`, L.fail >= 0.6 ? 'Peeche mat bhaagein' : 'Signal ka intezar')
      : bx('radar', '', '📣 Breakout', '', isNum(hi) ? `Range ${UFMT(lo, 0)}–${UFMT(hi, 0)}` : 'Abhi nahi', 'Bahar close par alert'); }
  function boxCrowd() { const P = st.pos, ok = P && Date.now() - P.t < 20 * 60e3; if (!ok) return bx('crowd', '', '👥 Bheed', '', 'Load ho raha…', '');
    const dv = P.dv, side = dv > 1 ? 'BUY' : dv < -1 ? 'SELL' : null;
    return bx('crowd', side === 'BUY' ? 'up' : side === 'SELL' ? 'dn' : '', '👥 Bheed', '', `Bheed ${fx(P.crowdLong * 100, 0)}% long · bare ${fx(P.topLong * 100, 0)}%`, side ? `🏅 ${side} scalp = A+` : 'Abhi A+ nahi'); }
  function newsBox() { return ''; }
  /* V48: the new features live as ordinary tiles (same look as Plan/News/Levels); tap = live state + what it is + rule */
  function newTiles() { const T = {}, v = modeNow();
    if (v) T.mode = { cls: v.mode === 'VOLATILE' ? 'on-dn' : v.mode === 'QUIET' ? 'on-up' : v.mode === 'ACTIVE' ? 'hot' : '', lab: `${MODE[v.mode][0]} ${v.mode}<br><b>~$${fx(v.pred, 0)}</b> / 2 ghante` };
    let b = null; try { b = window.MGE.breakoutRead(bars('15m'), Date.now()); } catch { } const last = LS.get('boLast', null);
    if (b && (!last || last.key !== b.key)) LS.set('boLast', { key: b.key, t: b.t, dir: b.dir, level: b.level, kind: b.kind, run: b.run, fail: b.fail, vr: b.vr });
    const L = LS.get('boLast', null), age = L ? Date.now() - L.t : 1e12, B = bars('15m').filter(x => x.t + 900e3 <= Date.now()).slice(-16);
    T.radar = age < 2 * 3600e3 ? { cls: (age < 30 * 60e3 ? 'bk-' : 'on-') + (L.dir > 0 ? 'up' : 'dn'), lab: `${L.dir > 0 ? '▲' : '▼'} toota ${UFMT(L.level, 0)}<br><b>${fx(L.fail * 100, 0)}% wapas</b>` }
      : { cls: '', lab: B.length ? `Range<br><b>${UFMT(Math.min(...B.map(x => x.l)), 0)}–${UFMT(Math.max(...B.map(x => x.h)), 0)}</b>` : '—' };
    const P = st.pos; if (P && Date.now() - P.t < 20 * 60e3) { const side = P.dv > 1 ? 'BUY' : P.dv < -1 ? 'SELL' : null; T.crowd = side ? { cls: side === 'BUY' ? 'on-up' : 'on-dn', lab: `🏅 <b>${side} A+</b><br>bheed ${fx(P.crowdLong * 100, 0)}% long` } : { cls: '', lab: `Bheed ${fx(P.crowdLong * 100, 0)}% long<br>A+ nahi` }; }
    const A = st.scl, z = st.scNow; T.scalp = A && A.status === 'active' ? { cls: A.dir > 0 ? 'bk-up' : 'bk-dn', lab: `<b>${A.side} chal raha</b><br>@ ${UFMT(A.entry, 1)}` } : z ? { cls: z.strong ? 'hot' : '', lab: `ADX ${fx(z.adx, 0)}<br>${z.strong ? 'trend — ho sakta' : 'dheema'}` } : null;
    const fresh = L && age < 2 * 3600e3, aP = T.crowd && /A\+/.test(T.crowd.lab);
    T.halat = fresh ? { ...T.radar, k: 'radar' } : aP ? { ...T.crowd, k: 'crowd' } : T.mode ? { ...T.mode, k: 'mode' } : { cls: '', lab: 'Load ho raha…', k: 'mode' };
    return T; }
  /* V49: one 'Market Halat' tile — the most important state now; sheet = what + action + consequences */
  function halatSheet() { const T = newTiles(), k = T.halat.k, v = modeNow(), L = LS.get('boLast', null), P = st.pos; let now = '', act = '', con = [];
    if (k === 'radar' && L) { const side = L.dir > 0 ? 'upar' : 'neeche'; now = `📣 Price ne ${UFMT(L.level, 0)} ${side} toda (4 ghante ki range se bahar).`;
      act = 'Peeche mat bhaagein. Trade sirf tab, jab 🟣 Scalp ya 🏅 A+ signal aaye.';
      con = [`Abhi bhaag kar entry li to: test mein ${fx(L.fail * 100, 0)}% baar price wapas range mein aayi — SL lagne ka chance zyada.`, `Ruk gaye to: ${fx(L.run * 100, 0)}% baar move $10 aur chala — wo miss ho sakta hai, magar paisa nahi jata.`, 'Volume tez ho to breakout thoda zyada sachcha hota hai (49% fail), bina volume 71% fail.'];
    } else if (k === 'crowd' && P) { const side = P.dv > 1 ? 'BUY' : 'SELL'; now = `🏅 Bare traders ${side} ki taraf, aam bheed ulti taraf (${fx(P.crowdLong * 100, 0)}% long).`;
      act = `Agar 🟣 Scalp ${side} aaye to poora size lein. ${side === 'BUY' ? 'SELL' : 'BUY'} scalp halka lein ya chhor dein.`;
      con = ['A+ ke saath 🟣 scalp: test mein 58% jeet (69 trades, +0.37R).', 'A+ ke baghair: ~46% — taqreeban barabar, faida nahi.', 'Ye khud signal nahi — akele is par trade kiya to koi tested faida nahi. Sirf Binance ka data.'];
    } else if (v) { const M = MODE[v.mode]; now = `${M[0]} ${v.mode} — agle 2 ghante ~$${fx(v.pred, 0)} ki harkat ka andaza (bara move ${fx(v.pBig * 100, 0)}%).`; act = M[2];
      con = v.mode === 'VOLATILE' ? ['Chhota SL rakha to tez jhatke mein jaldi lag sakta hai.', 'Trend ke khilaf entry = bara nuksaan ho sakta hai.', `Test: aisi halat mein 56% baar $33 se bara move aaya.`]
        : v.mode === 'QUIET' ? ['Bara TP rakha to aksar nahi pahunchega — waqt zaya, trade waqt khatam par band.', 'Test: tight range ke baad sirf 0–8% baar bara move aaya.', 'Breakout aaye bhi to 72% wapas aata hai.']
        : v.mode === 'ACTIVE' ? ['🟣 Scalp ke liye achhi harkat — signal aaye to le sakte hain.', 'Breakout ke peeche bhaage to 58% baar wapsi (SL).'] : ['Aam din — sirf tested signal par trade.', 'Andaze par trade kiya to koi tested faida nahi.']; }
    const others = [['mode', modeCard], ['radar', boxRadar], ['crowd', boxCrowd]].filter(([x]) => x !== k).map(([, f]) => f().replace(/ data-act="sum"/, ' data-act="sum"')).join('');
    return `<h3 class="u-h" style="margin:0 0 10px">🧭 Market Halat</h3><div class="u-card hl"><div class="lbl">Abhi kya hai</div><div class="s b" style="margin-top:6px;line-height:1.5">${now || 'Data load ho raha…'}</div></div>`
      + (act ? `<div class="u-card"><div class="lbl">👉 Kya karein</div><div class="t b" style="margin-top:6px;line-height:1.6">${act}</div></div>` : '')
      + (con.length ? `<div class="u-card"><div class="lbl">⚠️ Consequences</div><ul class="k" style="margin-top:6px">${con.map(c => `<li>${c}</li>`).join('')}</ul></div>` : '')
      + `<div class="lbl" style="margin:14px 2px 6px">Baqi halat (tap = detail)</div>${others}<div class="t" style="opacity:.7;margin-top:8px">Andaze test par mabni hain, signal nahi.</div>`; }
  /* box summaries: what it is (tested numbers, short) + the rule to follow */
  const SUM = {
    mode: ['🧭 Market Mode', 'Agle 2 ghante gold kitna chalega — pichli chaal aur NY ke waqt se andaza (test: farq ~$8; NY subah 8–10 = sab se tez). Taraf nahi batata.', ['🔥 VOLATILE → trend ke saath, SL bara, ulti entry nahi', '⚡ ACTIVE → 🟣 scalp ka behtareen waqt', '😴 QUIET → chhote TP ya trade nahi']],
    radar: ['📣 Breakout Radar', '4 ghante ki range ke bahar 15-min close. Test (1,215): 58% wapas range mein; bina volume 71%, tez volume 49%.', ['Breakout par foran entry nahi', 'Sirf 🟣 / 🏅 signal par trade']],
    crowd: ['👥 Bheed vs bare traders', 'Binance: aam accounts vs bare traders ka long %. Bheed ulti aur bare traders hamari taraf → 🟣 scalp 58% (69 test); warna ~46%.', ['🏅 A+ = poora size, alarm bajta hai', 'HALKA = chhota size ya sirf dekhein', 'Sirf Binance ka data — poori market nahi']],
    scalp: ['🟣 Scalp', '15-min, trend ke saath EMA21 tak wapsi, ADX + trend line ka jhukao. 133 test, 52%; SL $10, TP $15, ~40 min.', ['Entry 5 min ke andar, $2 se door ho to nahi', 'SL zaroor; TP1 par band ya aadha + SL entry']] };
  function sumSheet(k) { if (k === 'halat') return halatSheet(); const x = SUM[k]; if (!x) return ''; const live = (({ mode: modeCard, radar: boxRadar, crowd: boxCrowd })[k] || (() => ''))().replace(/ data-act="sum" data-v="[a-z]+"/, ''); return `<h3 class="u-h" style="margin:0 0 10px">${x[0]}</h3>${live}<div class="u-card"><div class="lbl">Kya hai</div><div class="t" style="margin-top:6px;line-height:1.6">${x[1]}</div></div><div class="u-card hl"><div class="lbl">Rule</div><ul class="k" style="margin-top:6px">${x[2].map(r => `<li>${r}</li>`).join('')}</ul></div>`; }
  function vSci() { return Object.keys(SUM).map(k => `<div class="u-card">${sumSheet(k)}</div>`).join(''); }
  /* V46: whole-app size (CSS zoom) — default a bit bigger on phones */
  const SIZES = [[1.0, 'Normal'], [1.12, 'Bara'], [1.22, 'Aur bara'], [1.32, 'Bohat bara']];
  const uiZ = () => { const z = +LS.get('uiZoom', 1.12); return SIZES.some(x => x[0] === z) ? z : 1.12; };
  function applyZ() { try { document.body.style.setProperty('--uz', uiZ()); } catch { } }
  applyZ();
  function vHome() {
    const px = PX(), d = h24(), ch = d && isNum(px) ? px - d.o : null, pct = ch !== null ? ch / d.o * 100 : null, sn = sessNow(), nb = nextBig(), dir = direction(), b = ifNow('BUY'), s = ifNow('SELL');
    const live = st.data && Date.now() - (st.data.priceTime || 0) < 60e3, opps = oppList('today').filter(r => oppState(r).active), nNew = opps.filter(r => !U.seen.has(r.id)).length, tr = st.myTrade;
    const better = dir ? (dir.dir > 0 ? `<b class="up">BUY</b> behtar — ${dir.dn ? `${UFMT(dir.dn.p + 2, 0)}–${UFMT(dir.dn.p, 0)} tak pullback ka intezar` : 'pullback par'}` : dir.dir < 0 ? `<b class="dn">SELL</b> behtar — ${dir.up ? `${UFMT(dir.up.p - 2, 0)}–${UFMT(dir.up.p, 0)} tak wapsi ka intezar` : 'wapsi par'}` : `Market range mein — beech mein trade nahi, kinare (${dir.dn ? UFMT(dir.dn.p, 0) : '—'} / ${dir.up ? UFMT(dir.up.p, 0) : '—'}) par`) : '';
    const box = (x, k) => x ? `<div class="u-card u-if ${k}" data-act="ifnow" data-v="${x.side}"><div class="lbl">Abhi ${x.side} karein to</div><div class="s" style="margin-top:6px;line-height:1.65">SL <b>${UFMT(x.sl, 1)}</b> (${usdF(-x.risk)})<br>TP <b>${UFMT(x.tp, 1)}</b> (+$${fx(x.rew, 1)})<br><span class="${x.withTrend ? 'up' : 'yl'}">${x.withTrend ? '✅ trend ke saath' : '⚠️ trend ke khilaf'}</span><span class="mut"> · R:R 1:${fx(x.rr, 1)}</span></div></div>` : '<div class="u-card"><div class="t mut">Data aa raha hai…</div></div>';
    return `${holiBanner()}${staleBanner()}${sleepBanner()}
    <div class="u-card"><div class="sb"><div><div class="t mut b">${st.pmMode && st.offNow ? 'PMEX GOLD' : 'GOLD (Binance)'} · ${live ? 'LIVE <span class="up">●</span>' : '<span class="yl">⚠ data ruka hua</span>'}</div><div class="u-px num">${UFMT(px, 2)}</div></div>
      <div style="text-align:right">${isNum(pct) ? `<span class="pill ${ch >= 0 ? 'p-up' : 'p-dn'}">${ch >= 0 ? '▲' : '▼'} ${fx(pct, 2)}% · ${sgnUsd(ch)}</span>` : ''}<div class="t mut" style="margin-top:6px">${d ? `24h H ${UFMT(d.h, 1)} · L ${UFMT(d.l, 1)}` : ''}</div></div></div>
      <div class="u-row" style="margin-top:8px">${sn ? `<span class="pill">${sn.live ? esc(sn.name) + ' ⏱ ' + dur(sn.left) + ' baqi' : esc(sn.name) + ' ' + dur(sn.left) + ' mein'}</span>` : ''}${nb ? `<span class="pill p-gd" data-act="go" data-v="news">📰 ${esc(nb.title.slice(0, 22))} · ${nb.t > Date.now() ? dur(nb.t - Date.now()) : 'LIVE'}</span>` : ''}</div>
      ${miniC()}</div>
    ${(() => { const TS = tileStates(), NT = newTiles(); return `<div class="g4 u-tiles">${[['plan', '📅', 'Aaj ka Plan'], ['opp', '🎯', 'Opportunity'], ['news', '📰', 'News'], ['levels', '🧱', 'Levels'], ['trend', '📈', 'Trend'], ['now', '🔍', 'Abhi ka jaiza'], ['wk', '🗞️', 'Bulletin'], ['trade', '📌', 'Meri trade'], ['halat', '🧭', 'Market Halat'], ['scalp', '🟣', 'Scalp']].map(([v, i, t]) => { const x = v === 'wk' ? { cls: '', lab: mktState().open ? 'Hafte ka khulasa' : 'Parhein ›' } : TS[v] || NT[v]; return `<button class="u-tile ${x ? x.cls : ''}" data-act="${v === 'wk' ? 'wk' : v === 'scalp' ? 'scalpwin' : v === 'halat' ? 'sum' : SUM[v] ? 'sum' : 'go'}" data-v="${v}"><span class="ic">${i}</span>${t}${x ? `<em>${x.lab}</em>` : ''}</button>`; }).join('')}</div>`; })()}
    ${opps.slice(0, 2).map(oppCard).join('')}
    ${tr ? `<div class="u-card" data-act="go" data-v="trade" style="border-color:var(--gold)">${tradeMini(tr)}</div>` : ''}
    ${dir ? `<div class="u-card ai" data-act="where"><div class="sb"><div class="lbl">🧭 Market kahan ja rahi hai</div><span class="t mut">${pkt(Date.now())} · detail ›</span></div>
      <div class="u-row" style="margin-top:8px;gap:12px;flex-wrap:nowrap;align-items:center"><div class="u-gmini">${gaugeSVG(dir.v)}</div><div><div class="xb" style="font-size:16px">${dir.dir > 0 ? 'UPAR' : dir.dir < 0 ? 'NEECHE' : 'RANGE (side mein)'} · taqat ${Math.abs(dir.v)}/100</div><div class="s sub">${dir.up ? `Agla stop <b class="gd">${UFMT(dir.up.p, 0)}</b> (${lvName(dir.up)})` : ''}${dir.dn ? ` · girne par sahara <b class="up">${UFMT(dir.dn.p, 0)}</b>` : ''}</div></div></div>
      <ul class="k">${dir.pts.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
    <div class="g2">${box(b, 'buy')}${box(s, 'sell')}</div>${better ? `<div class="t sub" style="margin:2px 4px 12px">👉 ${better}</div>` : ''}
    ${batteryWarn()}`;
  }
  function batteryWarn() { try { if (window.MGAndroid && window.MGAndroid.batteryOk && !window.MGAndroid.batteryOk()) return `<div class="u-card" style="border-color:#5A4518"><div class="s"><b class="yl">🔋 Battery saver app ko rok raha hai</b> — background mein alerts ruk sakte hain.</div><button class="u-btn sm" style="margin-top:8px" data-act="batt">Allow karein</button></div>`; } catch { } return ''; }
  function tradeMini(tr) { const px = PX(), d = tr.side === 'BUY' ? 1 : -1, pl = isNum(px) ? (px - tr.entry) * d : null, oz = tr.oz || 1, lots = tr.lots || 1;
    return `<div class="sb"><div class="lbl">📌 Meri trade · ${tr.side}</div>${isNum(pl) ? `<b class="${pl >= 0 ? 'up' : 'dn'}">${sgnUsd(pl * oz * lots)} · PKR ${Math.round(pl * oz * lots * usdPkr()).toLocaleString()}</b>` : ''}</div><div class="t mut" style="margin-top:5px">Entry ${UFMT(tr.entry, 2)} · SL ${UFMT(tr.effStop || tr.stop, 2)} · TP1 ${UFMT(tr.t1, 2)}${tr.advice ? ` · <b class="sub">${esc(tr.advice.code)}</b>` : ''}</div>`; }

  function vOpp() {
    const tab = U.oppTab, xs = tab === 'hist' ? null : oppList(tab);
    const tabs = `<div class="u-tabs">${[['today', 'Aaj'], ['scalp', 'Scalp'], ['big', 'Big move'], ['long', 'Long'], ['hist', 'History']].map(([k, l]) => `<button data-act="otab" data-v="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (tab === 'hist') return tabs + vHist();
    return tabs + (xs.length ? xs.map(oppCard).join('') : `<div class="u-card"><div class="s sub">Abhi ${tab === 'today' ? '' : CAT[tab] ? CAT[tab][0] + ' ki ' : ''}koi active opportunity nahi. Nayi aate hi notification aur yahan card aayega.</div></div>`) +
      `<div class="t mut" style="padding:4px 4px 10px;line-height:1.5">🔔 Naya signal: pehli dafa notification + sound. Card khol liya to dobara nahi bajega. Ulta signal 15 min ke andar aaye to alert nahi (BUY-SELL ki dor nahi), sirf card par ⚠️. Expire hote hi card History mein.</div>`;
  }
  function vHist() {
    const f = U.histF, all = HDB.cache.filter(r => r.final || oppState(r).k === 'exp'), xs = all.filter(r => f === 'all' ? true : f === 'win' ? r.hit && r.hit.t1 : f === 'loss' ? r.final === 'STOP LOSS HIT' : f === 'exp' ? /EXPIRED|CANCEL/.test(r.final || 'EXPIRED') && !(r.hit && r.hit.fill) : oppCat(r) === f).slice(0, 120), S = hStats(all);
    return `<div class="u-chipsrow">${[['all', 'Sab'], ['win', '✅ Target'], ['loss', '❌ SL'], ['exp', '⚫ Expired'], ['scalp', 'Scalp'], ['big', 'Big'], ['long', 'Long'], ['intra', 'Intraday']].map(([k, l]) => `<button data-act="hf" data-v="${k}" class="${k === f ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="u-card"><div class="g3 u-nums"><div><small>FILL HUE</small><b>${S.filled !== undefined ? S.filled : '—'}</b></div><div><small>TP1 PEHLE</small><b class="up">${S.wr !== undefined && S.wr !== null ? fx(S.wr * 100, 0) + '%' : '—'}</b></div><div><small>NET</small><b class="${(S.net || 0) >= 0 ? 'up' : 'dn'}">${isNum(S.net) ? sgnUsd(S.net, 0) : '—'}</b></div></div></div>
      ${xs.map(oppCard).join('') || '<div class="u-card"><div class="s mut">Koi record nahi.</div></div>'}
      <button class="u-btn gh" data-act="legacy" data-v="report">📊 Poori signal report</button>`;
  }

  function vNews() {
    const now = Date.now(), ev = usEvents().filter(e => e.t > now - 2 * 3600e3 && (e.impact === 'High' || e.impact === 'Medium')).slice(0, 8), hs = ((st.news && st.news.headlines) || []).filter((h, i, a) => h && h.title && a.findIndex(x => x.title === h.title) === i).slice(0, 10);
    const top = ev.find(e => e.impact === 'High' && e.t > now - 30 * 60e3);
    const evCard = (e, big) => { const p = newsPct(e), stt = evStatus(e, now), info = evInfo(e.title);
      return `<div class="u-card ib${evImp(e)} ${big ? 'hl' : ''}" data-act="newsd" data-v="${esc(e.title + '|' + e.t)}"><div class="sb"><span>${impBadge(evImp(e))} <span class="pill">🇺🇸 USD</span></span><b class="${e.t > now ? 'yl' : 'dn'}">${e.t > now ? '⏳ ' + dur(e.t - now) : '● ' + (stt ? esc(stt[1]) : 'RELEASED')}</b></div>
        <div class="xb" style="font-size:${big ? 17 : 14}px;margin:7px 0 2px">${esc(e.title)}</div><div class="t mut">${pktFull(e.t)} PKT · Forecast ${esc(e.forecast ?? '—')} · Pichla ${esc(e.previous ?? '—')}${e.actual ? ` · <b class="gd">Actual ${esc(e.actual)}</b>` : ''}</div>
        ${info ? `<div class="t" style="margin-top:4px"><b>Ye kya hai:</b> ${esc(info[1])} <span class="gd">See more ›</span></div>` : ''}
        ${big ? (p ? `<div class="g2" style="margin-top:10px"><div class="u-card rd"><div class="t">GIRNE KA IMKAAN</div><div class="xb" style="font-size:22px">${fx(p.down * 100, 0)}%</div><div class="t sub">avg ${usdF(-Math.abs(p.avgDn || 0))} · max ${usdF(-Math.abs(p.maxDn || 0))}</div></div><div class="u-card gr"><div class="t">BARHNE KA IMKAAN</div><div class="xb" style="font-size:22px">${fx(p.up * 100, 0)}%</div><div class="t sub">avg +$${fx(Math.abs(p.avgUp || 0), 1)} · max +$${fx(Math.abs(p.maxUp || 0), 1)}</div></div></div><div class="t mut" style="margin-top:8px">📊 ${esc(p.src)}${usdGoldLine() ? ' · ' + esc(usdGoldLine()[1]) : ''}</div>`
          : `<div class="t mut" style="margin-top:8px">📊 Is news ka pichla record abhi jama ho raha hai — % tab dikhega jab kam se kam 3 releases ka asal data ho. ${info ? esc(info[1]) : ''}</div>`) : ''}</div>`; };
    return `<div class="u-legend t"><span class="imp imp-h">HIGH</span> bara asar (FED, CPI, NFP, jang) <span class="imp imp-m">MEDIUM</span> darmiyana <span class="imp imp-l">LOW</span> halka · tap → detail</div>
      ${top ? evCard(top, true) : '<div class="u-card"><div class="s sub">Agle 24 ghante koi bari US news nahi.</div></div>'}
      ${ev.filter(e => e !== top).map(e => evCard(e, false)).join('')}
      <div class="lbl" style="margin:12px 4px 8px">Duniya ki khabrein (gold ke liye)</div>
      ${(U.wkItems = hs.map(h => ({ ...h, a: angleOf(h.title) })).sort((p, q) => impOf(q) - impOf(p) || q.t - p.t), U.wkItems).map((h, i) => { const d = headDir(h), lv = impOf(h), A = ANGK[h.a]; return `<div class="u-card ib${lv}" data-act="wh" data-v="${i}">${impBadge(lv, true)}<div class="u-row"><span class="pill ${d > 0 ? 'p-up' : d < 0 ? 'p-dn' : ''}">${d > 0 ? '▲ gold' : d < 0 ? '▼ gold' : '↔'}</span><span class="pill">${A.i} ${esc(A.n.split(' (')[0])}</span><span class="t mut">${h.t ? dur(now - h.t) + ' pehle' : ''}</span></div><div class="b s" style="margin-top:6px">${esc(h.title)}</div><div class="t sub" style="margin-top:3px">${esc(headWhy(h))} <span class="gd">Detail ›</span></div></div>`; }).join('') || '<div class="u-card"><div class="s mut">Khabrein aa rahi hain…</div></div>'}`;
  }
  function vNewsD(arg) {
    const [title, t] = String(arg || '').split('|'), e = usEvents().find(x => x.title === title && String(x.t) === t) || { title, t: +t }, info = evInfo(title), p = newsPct(e), r = e.t < Date.now() ? reaction(e) : null, more = U.newsOpen[title];
    return `<div class="u-row" style="margin-bottom:10px;flex-wrap:wrap">${impBadge(evImp(e))}<span class="pill">🇺🇸 USD</span><span class="pill">${pktFull(e.t)} PKT</span></div>
      <h3 class="u-h">${esc(title)}</h3><div class="u-card ai"><div class="lbl">Ye kya hai</div><ul class="k"><li>${esc(info ? info[1] : 'US maeeshat ki report.')}</li>${(() => { const A = ANG.find(a => a.k !== 'gold' && a.cal.test(title)); return A ? `<li>${esc(A.how)}</li>` : ''; })()}<li>${esc(usdGuide(title))}.</li></ul></div>
      ${r ? `<div class="u-card"><div class="lbl">Release ke baad asal harkat</div><div class="g3 u-nums">${[['5 MIN', 5], ['15 MIN', 15], ['30 MIN', 30]].map(([l, m]) => { const v = r['m' + m]; return `<div><small>${l}</small><b class="${isNum(v) ? (v >= 0 ? 'up' : 'dn') : ''}">${isNum(v) ? sgnUsd(v) : '—'}</b></div>`; }).join('')}</div><div class="t mut" style="margin-top:6px">Abhi tak release se ${sgnUsd(r.now)}${e.actual ? ` · Actual ${esc(e.actual)} vs Forecast ${esc(e.forecast ?? '—')}` : ' · actual figure feed mein nahi'}</div></div>` : ''}
      <div class="u-card"><div class="lbl">Release ke baad gold (pichla record)</div>${p ? `<div class="g3 u-nums"><div><small>5 MIN</small><b>±$${fx(p.m5 || 0, 0)}</b></div><div><small>30 MIN</small><b>±$${fx(p.m30 || 0, 0)}</b></div><div><small>2 GHANTE</small><b>±$${fx(p.m120 || 0, 0)}</b></div></div><div class="t mut" style="margin-top:6px">${p.n} releases · ${fx(p.down * 100, 0)}% dafa gira${isNum(p.revert) ? ` · ${fx(p.revert * 100, 0)}% dafa pehla jhatka 30 min mein aadha wapas` : ''}</div>` : '<div class="s mut" style="margin-top:4px">Pichla record abhi kam hai (3 se kam releases). Har release ke baad robot asal asar khud likhta hai.</div>'}</div>
      ${(() => { const L = levelsNow(); if (!L || e.t < Date.now()) return ''; const u = L.up.slice(0, 2), dd = L.dn.slice(0, 2); return `<div class="u-card"><div class="lbl">Is dafa kya mumkin</div><div class="s" style="margin-top:6px;line-height:1.65"><b class="dn">USD ke haq mein aayi</b> → ${dd.map(l => UFMT(l.p, 0)).join(' → ') || '—'} tak gir sakti hai<br><b class="up">USD ke khilaf aayi</b> → ${u.map(l => UFMT(l.p, 0)).join(' → ') || '—'} tak ja sakti hai<br><span class="mut">Release ke pehle 5 min entry na lein — spread barhta hai.</span></div></div>`; })()}
      ${(() => { const A = ANG.find(a => a.k !== 'gold' && a.cal.test(title)) || ANGK.usdata, txt = (info ? info[2] : '') ; return `<div class="u-card"><div class="lbl">Background</div><div class="s sub" style="margin-top:6px;line-height:1.6">${esc(more ? (txt ? txt + ' ' : '') : (txt || A.bg).slice(0, 120) + '…')}</div>${more ? `<div class="s sub" style="margin-top:8px;line-height:1.6">${esc(A.bg)}</div><div class="s" style="margin-top:8px;line-height:1.6"><b class="up">Gold upar jata hai jab:</b> ${esc(A.up)}.<br><b class="dn">Gold neeche jata hai jab:</b> ${esc(A.dn)}.</div><div class="s sub" style="margin-top:8px">Asal cheez forecast aur actual ka farq hai: forecast pehle se qeemat mein shamil hota hai, sirf surprise gold ko hilata hai.</div>` : ''}<button class="u-link" data-act="newsmore" data-v="${esc(title)}">${more ? 'Kam dikhao ‹' : 'See more ›'}</button></div>`; })()}`;
  }


  function vLevels() {
    const L = levelsNow(); if (!L) return '<div class="u-card"><div class="s mut">Levels ban rahe hain…</div></div>';
    const rows = L.up.slice().reverse().concat([{ now: true, p: L.px }], L.dn);
    return `<div class="t mut" style="margin:0 4px 8px">STRONG = 2 din mein yahan se market mudi ya kayi levels ek jagah · tap karein → kyun, toota to kahan tak, aur kya karein</div>${rows.map(l => l.now ? `<div class="u-lv now blink"><span class="p num gd">${UFMT(l.p, 1)}</span><span class="n b">◀ PRICE YAHAN</span><span class="tag nw">NOW</span></div>`
      : `<div class="u-lv" data-act="lv" data-v="${l.p}"><span class="p num">${UFMT(l.p, l.k === 'RN' ? 0 : 1)}</span><span class="n">${esc(lvName(l))}${(l.also || []).length ? ` + ${esc(l.also.join(', '))}` : ''}<br><small class="mut">${l.res ? 'resistance' : 'support'} · ${sgnUsd(l.p - L.px)} door${l.rec.n ? ` · ${l.rec.held} dafa ruki, ${l.rec.broke} dafa tooti` : ''}</small></span><span class="tag ${l.strong ? (l.res ? 'st' : 'ss') : 'wk'}">${l.strong ? 'STRONG ' + (l.res ? 'R' : 'S') : 'WEAK'}</span></div>`).join('')}`;
  }
  function lvSheet(p) {
    const L = levelsNow(); if (!L) return ''; const l = L.xs.find(x => Math.abs(x.p - +p) < 0.01); if (!l) return ''; const mk = MK(), side = l.res ? L.up : L.dn, idx = side.indexOf(l), beyond = side.slice(idx + 1), back = l.res ? L.dn[0] : L.up[0], v = lvVerdict(l, L.px, mk);
    const why = []; if (l.rec.held) why.push(`2 din mein ${l.rec.held} dafa yahan se market wapas mudi${l.rec.broke ? `, ${l.rec.broke} dafa tooti` : ''}.`); if ((l.also || []).length) why.push(`Kayi levels ek jagah: ${[l.k, ...l.also].join(' + ')}.`); if (['POH', 'POL', 'POC'].includes(l.k)) why.push(l.k === 'POC' ? 'Kal sab se zyada sauda yahan hua — market yahan wapas aati hai.' : 'Kal ka high/low — yahan stop-loss jama hote hain.'); if (!why.length) why.push('Is level par 2 din mein khaas rad-o-amal nahi hua — kamzor.');
    return `<div class="sb"><h3 class="u-h" style="margin:0">${UFMT(l.p, 1)} · ${esc(lvName(l))}</h3><span class="tag ${l.strong ? (l.res ? 'st' : 'ss') : 'wk'}">${l.strong ? 'STRONG' : 'WEAK'} ${l.res ? 'RESISTANCE' : 'SUPPORT'}</span></div>
      <div class="u-card"><div class="lbl">Kyun ${l.strong ? 'strong' : 'weak'}</div><ul class="k">${why.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="u-card"><div class="lbl">Toota to · Rad hua to</div><div class="s" style="margin-top:6px;line-height:1.65">${l.res ? 'Upar' : 'Neeche'} 15-min close → <b class="${l.res ? 'up' : 'dn'}">${beyond.slice(0, 2).map(x => UFMT(x.p, 0)).join(', phir ') || (l.res ? 'naya high' : 'naya low')}</b><br>Rad hua → wapas <b class="${l.res ? 'dn' : 'up'}">${back ? UFMT(back.p, 0) : '—'}</b> tak</div></div>
      <div class="u-card ai"><div class="lbl">Action</div><div class="s" style="margin-top:4px;line-height:1.6">${esc(((String(v).match(/<b>([^<]*)<\/b>/) || [])[1] || '').replace(/&[a-z#0-9]+;/g, ''))}</div></div>`;
  }

  function vTrend() {
    const tf = U.tf, R = trendRead(tf), plan = U.ta === tf ? trendPlan(R) : null;
    if (U.taFrom === 'alarm') { U.taFrom = null; }
    const chips = `<div class="u-chips u-tfc">${['5m', '15m', '1h', '4h'].map(k => `<button data-act="tf" data-v="${k}" class="${k === tf ? 'on' : ''}">${MCN[k]}</button>`).join('')}</div>`;
    if (!R) return chips + '<div class="u-card"><div class="s mut">Candles aa rahi hain…</div></div>';
    const name = R.dir > 0 ? 'UPTREND' : R.dir < 0 ? 'DOWNTREND' : 'RANGE / koi saaf trend nahi', last = R.lab.slice(-4).map(x => x.lab).join(' · ');
    const w = U.trW, fresh = w && w.dir && Date.now() - w.t < 30 * 60e3, alarm = fresh ? `<div class="u-card ${w.dir > 0 ? 'bk-up' : 'bk-dn'}" data-act="ta"><div class="xb">🔔 ${w.strong ? 'STRONG ' : ''}${w.dir > 0 ? 'UPTREND ▲' : 'DOWNTREND ▼'} bana (M15) · ${dur(Date.now() - w.t)} pehle</div><div class="t sub">Tap → poori Trend Analysis</div></div>` : '';
    return `${chips}${alarm}<div class="u-card" style="padding:6px">${chartSVG(R, plan)}</div>
      <div class="u-row" style="margin:0 2px 10px;flex-wrap:wrap"><span class="pill"><i class="lg e20"></i>EMA 20</span><span class="pill"><i class="lg e50"></i>EMA 50</span><span class="pill"><i class="lg tl"></i>Trend line</span><span class="pill">Volume</span></div>
      <button class="u-btn" data-act="ta">🧭 Trend Analysis</button>
      ${U.ta === tf ? taFull(tf) : ''}`;
  }

  function vPlan() {
    const mk = MK(), px = PX(), pl = st.day && st.day.plan && st.day.plan[st.sym], wk = weekInfo(), L = levelsNow(), sd = (() => { try { return sessData(); } catch { return {}; } })(); if (!mk || !isNum(px)) return '<div class="u-card"><div class="s mut">Plan ban raha hai…</div></div>';
    const ms = mk.ms, y = mk.map || {}, d5 = chg(120), a1 = ms.atr1h || 12, up = L ? L.up.slice(0, 2) : [], dn = L ? L.dn.slice(0, 2) : [], t4 = (() => { const c = bars('4h').map(b => b.c); return c.length > 60 ? (ema(c.slice(-120), 20) > ema(c.slice(-120), 50) ? 1 : -1) : 0; })();
    const yTxt = isNum(y.prevH) ? `Kal ${UFMT(y.prevL, 0)} se ${UFMT(y.prevH, 0)} tak ($${fx(y.prevH - y.prevL, 0)} ki range), band ${UFMT(y.prevC, 0)}.` : '';
    const todayTxt = isNum(y.todayH) ? ` Aaj ab tak ${UFMT(y.todayL, 0)}–${UFMT(y.todayH, 0)}; price ${px > y.prevH ? 'kal ke high ke UPAR' : px < y.prevL ? 'kal ke low ke NEECHE' : 'kal ki range ke andar'}.` : '';
    const lean = ms.trend + t4, leanTxt = lean >= 2 ? '<b class="up">UPAR ka rujhaan</b> (1h aur 4h dono upar)' : lean <= -2 ? '<b class="dn">NEECHE ka rujhaan</b> (1h aur 4h dono neeche)' : `<b class="gd">${ms.trend > 0 ? 'recovery mode' : 'thakan'}</b> (1h ${ms.trend > 0 ? 'upar' : 'neeche'}, 4h ${t4 > 0 ? 'upar' : 'neeche'})`;
    const nw = (() => { const e = usEvents().filter(x => x.impact === 'High' && x.t < Date.now() && Date.now() - x.t < 12 * 3600e3).slice(-1)[0]; if (!e) return null; const r = reaction(e); if (!r || !isNum(r.m30)) return null; const back = r.now - r.m30; return { e, r, back }; })();
    const sess = ['asia', 'ldn', 'ny'].map(k => { const x = sd[k]; if (!x) return ''; const s = x.s, lv = sessLean(k), done = x.w.end < Date.now(), liveS = x.w.start <= Date.now() && !done;
      return `<div class="sb s u-sess"><span>${SN[k]} ${done ? '<small class="mut">(khatam)</small>' : liveS ? '<small class="up">(abhi)</small>' : `<small class="mut">${pkt(x.w.start)}</small>`}</span><b class="${s && s.ch >= 0 ? 'up' : 'dn'}">${done || liveS ? (s ? `${sgnUsd(s.ch, 0)} · ${UFMT(s.l, 0)}–${UFMT(s.h, 0)}` : '—') : lv ? `<span class="${lv.sc > 0 ? 'up' : lv.sc < 0 ? 'dn' : 'gd'}">${lv.sc > 0 ? 'upar ka lean' : lv.sc < 0 ? 'neeche ka lean' : 'barabar'} · ±$${fx(0.8 * a1, 0)}</span>` : '—'}</b></div>`; }).join('');
    const bias = pl && pl.bias ? pl.bias : ms.trend, verdictSide = lean > 0 || (lean === 0 && ms.trend > 0) ? 'BUY' : 'SELL';
    return `<div class="u-card"><div class="lbl">Kal kya hua</div><div class="s" style="margin-top:6px;line-height:1.6">${esc(yTxt + todayTxt)}</div></div>
      <div class="u-card"><div class="lbl">Bari tasveer</div><div class="s" style="margin-top:6px;line-height:1.6">5 din: <b class="${(d5 || 0) >= 0 ? 'up' : 'dn'}">${sgnUsd(d5, 0)}</b> · ${leanTxt}${wk && wk.avg ? `<br>Is hafte ${UFMT(wk.l, 0)}–${UFMT(wk.h, 0)} · aam hafte ki range $${fx(wk.avg, 0)} (${fx((wk.done || 0) * 100, 0)}% ho chuki)` : ''}${usdGoldLine() ? `<br>Dollar: ${esc(usdGoldLine()[1])}` : ''}</div></div>
      <div class="g2"><div class="u-card gr"><div class="lbl" style="color:#5BE0AE">Upar gayi to</div><div class="xb" style="font-size:17px;margin-top:4px">${up.map(l => UFMT(l.p, 0)).join(' → ') || '—'}</div><div class="t mut">${up[0] ? `pehle ${UFMT(up[0].p, 0)} (${lvName(up[0])}) todna hoga` : ''}</div></div>
        <div class="u-card rd"><div class="lbl" style="color:#FF8A8F">Neeche gayi to</div><div class="xb" style="font-size:17px;margin-top:4px">${dn.map(l => UFMT(l.p, 0)).join(' → ') || '—'}</div><div class="t mut">${dn[0] ? `pehle ${UFMT(dn[0].p, 0)} (${lvName(dn[0])}) todna hoga` : ''}</div></div></div>
      ${nw ? `<div class="u-card"><div class="lbl">News ka asar: ${esc(nw.e.title)}</div><div class="s" style="margin-top:6px;line-height:1.6">Release ke 30 min mein ${sgnUsd(nw.r.m30)}; abhi tak kul ${sgnUsd(nw.r.now)}. ${Math.abs(nw.r.m30) > 3 ? (Math.sign(nw.back) !== Math.sign(nw.r.m30) ? `Market ${fx(Math.min(100, Math.abs(nw.back / nw.r.m30) * 100), 0)}% wapas aa chuki — asar khatam ho raha hai.` : 'Asar abhi jaari hai.') : 'Asar halka raha.'}</div></div>` : ''}
      <div class="u-card"><div class="lbl">Sessions</div>${sess}<div class="t mut" style="margin-top:6px">Session ka lean 1h/4h trend, dollar aur khabron se — andaza, test nahi.</div></div>
      <div class="u-card ai"><div class="lbl">✦ Khulasa</div><div class="s" style="margin-top:6px;line-height:1.65;color:#E9E4DA">${lean >= 1 ? `Aaj ka din <b>dips par BUY</b> ka hai: ${dn[0] ? UFMT(dn[0].p, 0) + ' sahara' : ''}${up[0] ? ', ' + UFMT(up[0].p, 0) + ' chhat' : ''}.` : lean <= -1 ? `Aaj ka din <b>rallies par SELL</b> ka hai: ${up[0] ? UFMT(up[0].p, 0) + ' chhat' : ''}${dn[0] ? ', ' + UFMT(dn[0].p, 0) + ' sahara' : ''}.` : `Aaj market <b>do-tarfa</b> hai: ${dn[0] ? UFMT(dn[0].p, 0) : '—'} aur ${up[0] ? UFMT(up[0].p, 0) : '—'} ke beech kinare par trade.`} ${mktState().soon ? 'Chhutti se pehle volume patla — bara breakout kam imkaan.' : ''} ${dn[0] && verdictSide === 'BUY' ? `${UFMT(dn[0].p - 0.5 * a1, 0)} ke neeche 15m close aaye to plan khatam.` : up[0] ? `${UFMT(up[0].p + 0.5 * a1, 0)} ke upar 15m close aaye to plan khatam.` : ''}</div></div>`;
  }

  function vNow() {
    const mk = MK(), px = PX(), L = levelsNow(), an = st.an; if (!mk || !L) return '<div class="u-card"><div class="s mut">Jaiza ban raha hai…</div></div>';
    const ms = mk.ms, v = mkStrength(mk), f = an && an.flow, rv = f && isNum(f.rvol) ? f.rvol : null, buy = f && isNum(f.buyPct) ? f.buyPct : null, a1 = ms.atr1h || 12, B1 = bars('1m').slice(-30), m30 = B1.length > 5 ? px - B1[0].o : null;
    const momTxt = Math.abs(v) >= 60 ? (v > 0 ? 'Bohat mazboot ▲' : 'Bohat mazboot ▼') : Math.abs(v) >= 30 ? (v > 0 ? 'Mazboot ▲' : 'Mazboot ▼') : 'Kamzor / side', volTxt = rv === null ? '—' : rv >= 1.8 ? 'Bohat zyada' : rv >= 1.1 ? 'Barh raha' : rv >= 0.7 ? 'Aam' : 'Ghat raha';
    const up = L.up[0], dn = L.dn[0], tired = isNum(m30) && Math.abs(m30) > 0.5 * a1 && rv !== null && rv < 0.9;
    // last sudden move: biggest 5-min move in the last 2 hours
    const B5 = bars('5m').slice(-24); let sp = null; for (let i = 1; i < B5.length; i++) { const dlt = B5[i].c - B5[i - 1].c; if (!sp || Math.abs(dlt) > Math.abs(sp.d)) sp = { d: dlt, b: B5[i], i }; }
    const vs = B5.map(b => b.v || 0), va = vs.reduce((a, x) => a + x, 0) / (vs.length || 1), spBig = sp && Math.abs(sp.d) >= Math.max(5, 0.45 * a1), spVol = sp && va ? (sp.b.v || 0) / va : null, after = sp ? px - sp.b.c : null;
    const spReal = spBig ? (spVol >= 1.6 ? (Math.sign(after) === Math.sign(sp.d) || Math.abs(after) < 0.5 * Math.abs(sp.d) ? 'asli (volume ke saath, wapas nahi aayi)' : 'volume tha magar aadhe se zyada wapas aa gayi — trap/fake ho sakta hai') : 'kam volume par — fake/kamzor ho sakta hai') : null;
    const sweep = (() => { const b = bars('15m').slice(-3, -1); if (!b.length || !mk.map) return null; const x = b[b.length - 1]; if (x.l < mk.map.prevL && x.c > mk.map.prevL) return `kal ke low ${UFMT(mk.map.prevL, 0)} ke neeche stop-loss uthe aur wapas upar band hui`; if (x.h > mk.map.prevH && x.c < mk.map.prevH) return `kal ke high ${UFMT(mk.map.prevH, 0)} ke upar stop-loss uthe aur wapas neeche band hui`; return null; })();
    const fb = flowBook(), wallUp = fb ? fb.w.filter(w => w.side === 'ask' && w.p > px).sort((a, b) => a.p - b.p)[0] : null, wallDn = fb ? fb.w.filter(w => w.side === 'bid' && w.p < px).sort((a, b) => b.p - a.p)[0] : null;
    const pullFrom = v > 0 ? (wallUp && (!up || wallUp.p < up.p) ? wallUp.p : up && up.p) : (wallDn && (!dn || wallDn.p > dn.p) ? wallDn.p : dn && dn.p), pullTo = v > 0 ? (dn ? Math.max(dn.p, px - 0.6 * a1) : px - 0.5 * a1) : (up ? Math.min(up.p, px + 0.6 * a1) : px + 0.5 * a1);
    return `${modeCard()}<div class="u-card ai"><div class="lbl">Market kahan hai</div><div class="s" style="margin-top:6px;line-height:1.6;color:#E9E4DA">${dn ? UFMT(dn.p, 0) + ' (sahara)' : ''} aur ${up ? UFMT(up.p, 0) + ' (chhat)' : ''} ke beech, ${UFMT(px, 1)} par. Pichle 30 min ${sgnUsd(m30)}${tired ? ', magar volume ghat raha — chadhai/girawat thaki hui' : ''}.</div></div>
      <div class="g2"><div class="u-card"><div class="t mut b">MOMENTUM</div><div class="xb ${v > 0 ? 'up' : v < 0 ? 'dn' : 'gd'}" style="font-size:17px">${momTxt}</div><div class="u-bar"><i style="width:${Math.min(100, Math.abs(v))}%;background:${v >= 0 ? 'var(--up)' : 'var(--dn)'}"></i></div><div class="t mut" style="margin-top:4px">15m ${sgnUsd(ms.d15)} · 1h ${sgnUsd(ms.d60)}</div></div>
        <div class="u-card"><div class="t mut b">VOLUME</div><div class="xb yl" style="font-size:17px">${volTxt}</div><div class="u-bar"><i style="width:${Math.min(100, (rv || 0) * 40)}%;background:var(--yl)"></i></div><div class="t mut" style="margin-top:4px">${rv !== null ? fx(rv, 1) + '× aam' : ''}${isNum(buy) ? ` · buyers ${fx(buy, 0)}%` : ''}</div></div></div>
      ${spBig ? `<div class="u-card"><div class="lbl">Achanak ${sp.d > 0 ? 'tezi' : 'mandi'} kyun (${pkt(sp.b.t)})</div><div class="s" style="margin-top:6px;line-height:1.6">5 min mein <b class="${sp.d > 0 ? 'up' : 'dn'}">${sgnUsd(sp.d)}</b>${spVol ? `, volume ${fx(spVol, 1)}×` : ''}.${sweep ? ' Wajah: ' + esc(sweep) + '.' : ''} Faisla: <b>${esc(spReal)}</b>. Us ke baad ${sgnUsd(after)}.</div></div>` : sweep ? `<div class="u-card"><div class="lbl">Stop-loss hunt</div><div class="s" style="margin-top:6px">${esc(sweep)}.</div></div>` : ''}
      <div class="u-card ai"><div class="lbl">Pullback kahan se · kahan tak</div><div class="s" style="margin-top:6px;line-height:1.6">${v > 0 ? `Upar ka pehla ruk <b>${UFMT(pullFrom, 0)}</b>${wallUp && pullFrom === wallUp.p ? ' (bari sell wall)' : ''} — wahan se <b>${UFMT(pullTo, 0)}</b> tak wapsi mumkin.${up && up.strong ? ` ${UFMT(up.p, 0)} strong chhat — us ke upar abhi mushkil.` : ''}` : v < 0 ? `Neeche ka pehla ruk <b>${UFMT(pullFrom, 0)}</b>${wallDn && pullFrom === wallDn.p ? ' (bari buy wall)' : ''} — wahan se <b>${UFMT(pullTo, 0)}</b> tak wapsi mumkin.${dn && dn.strong ? ` ${UFMT(dn.p, 0)} strong sahara — us ke neeche abhi mushkil.` : ''}` : `Range: ${dn ? UFMT(dn.p, 0) : '—'} par buyers, ${up ? UFMT(up.p, 0) : '—'} par sellers ka imkaan. Beech mein entry nahi.`}</div></div>
      ${fb ? flowCard(fb, px, 4) : ''}`;
  }
  function flowCard(fb, px, n) { const ws = fb.w.filter(w => Math.abs(w.p - px) < 40), mx = Math.max(1, ...ws.map(w => w.q)), asks = ws.filter(w => w.side === 'ask').sort((a, b) => a.p - b.p).slice(0, n).reverse(), bids = ws.filter(w => w.side === 'bid').sort((a, b) => b.p - a.p).slice(0, n);
    const row = w => `<div class="sb s" style="margin-top:7px"><span class="${w.side === 'ask' ? 'dn' : 'up'} ${w.q === mx ? 'b' : ''}">${w.side === 'ask' ? 'SELL' : 'BUY'}${w.q >= 0.6 * mx ? ' wall' : ''} ${UFMT(w.p, 1)}</span><span>${fx(w.q, 0)} oz · ${fx(w.mult, 1)}×</span></div><div class="u-bar"><i style="width:${fx(w.q / mx * 100, 0)}%;background:${w.side === 'ask' ? 'var(--dn)' : 'var(--up)'}"></i></div>`;
    return `<div class="u-card" data-act="go" data-v="flow"><div class="lbl">🌊 Order flow · bare orders</div>${asks.map(row).join('')}<div class="u-pxline">◀ ${UFMT(px, 1)} price</div>${bids.map(row).join('')}<div class="t mut" style="margin-top:8px">⚠️ Sirf Binance ka order book — poori gold market nahi (London/COMEX ka order book public nahi). Aam se 4× bare orders dikhaye hain; test mein walls se faida nahi nikla — maloomat ke liye.</div></div>`; }
  function vFlow() {
    const fb = flowBook(), px = PX(), f = st.an && st.an.flow; if (!fb || !isNum(px)) return '<div class="u-card"><div class="s mut">Order book aa raha hai…</div></div>';
    const imb = fb.imb, tot = (fb.bid || 0) + (fb.ask || 0), near = fb.w.filter(x => Math.abs(x.p - px) < 15), wa = near.filter(x => x.side === 'ask' && x.p > px).sort((a, b) => a.p - b.p)[0], wb = near.filter(x => x.side === 'bid' && x.p < px).sort((a, b) => b.p - a.p)[0], tb = f && isNum(f.buyPct) ? f.buyPct : null;
    const lean = (isNum(imb) ? (imb > 0.2 ? 1 : imb < -0.2 ? -1 : 0) : 0) + (tb !== null ? (tb >= 55 ? 1 : tb <= 45 ? -1 : 0) : 0);
    return `<div class="u-card ai"><div class="lbl">📋 Summary — abhi order flow kya keh raha hai</div><ul class="k">
        <li>${lean > 0 ? '<b class="up">Khareedar thore haavi</b>' : lean < 0 ? '<b class="dn">Bechne wale thore haavi</b>' : '<b class="gd">Koi haavi nahi</b>'}${tb !== null ? ` — pichle 2 ghante ${fx(tb, 0)}% sauda khareedne walon ne market price par kiya` : ''}.</li>
        <li>${wa ? `Upar sab se qareebi bari SELL deewar <b class="dn">${UFMT(wa.p, 1)}</b> (${sgnUsd(wa.p - px)} door, aam se ${fx(wa.mult, 1)}× bari) — yahan price ruk sakti hai.` : 'Upar $15 tak koi bari SELL deewar nahi.'}</li>
        <li>${wb ? `Neeche sab se qareebi bari BUY deewar <b class="up">${UFMT(wb.p, 1)}</b> (${sgnUsd(wb.p - px)} door, ${fx(wb.mult, 1)}×) — yahan sahara mil sakta hai.` : 'Neeche $15 tak koi bari BUY deewar nahi.'}</li></ul>
      <div class="t mut" style="margin-top:6px"><b>Is mein kya dekhna hai:</b> (1) deewar (wall) = ek qeemat par bohat bara order — price aksar wahan rukti ya palatti hai; (2) taker buy % = kaun jaldi mein hai (55%+ khareedar, 45%− bechne wale); (3) deewar toot jaye to aksar tez harkat aati hai. <b>Imaandari:</b> humne order-flow ke tareeqe (delta, CVD, absorption) 76 din ke data par test kiye — koi bhi akele munafa nahi deta. Is liye ye sirf ishara hai, signal nahi; isi liye ye ab dashboard se hata kar More mein hai.</div></div>
      <div class="u-card"><div class="lbl">Kaun haavi hai</div><div class="g3 u-nums" style="margin-top:6px"><div><small>BUY ORDERS</small><b class="up">${fx(fb.bid || 0, 0)} oz</b></div><div><small>SELL ORDERS</small><b class="dn">${fx(fb.ask || 0, 0)} oz</b></div><div><small>TAKER BUY 2h</small><b class="${f && f.buyPct >= 50 ? 'up' : 'dn'}">${f && isNum(f.buyPct) ? fx(f.buyPct, 0) + '%' : '—'}</b></div></div>
      <div class="u-bar" style="height:10px;margin-top:8px"><i style="width:${tot ? fx(fb.bid / tot * 100, 0) : 50}%;background:var(--up)"></i></div><div class="t mut" style="margin-top:6px">${isNum(imb) ? (imb > 0.2 ? 'Order book mein khareedar zyada — neeche sahara.' : imb < -0.2 ? 'Order book mein bechne wale zyada — upar dabao.' : 'Order book barabar.') : ''} Bari deewarein (walls) aksar price ko rokti hain, lekin hat bhi sakti hain (spoofing) — sirf ishara samjhein.</div></div>
      ${flowCard(fb, px, 8)}`;
  }

  function vTrade() {
    const tr = st.myTrade, px = PX();
    if (!tr) return `<div class="u-card"><div class="s sub">Koi khuli trade nahi. Trade li hai to yahan daal dein — app SL/TP aur khatre par nazar rakhegi, aur doosri device par bhi wahi trade dikhegi.</div></div><div class="g2"><button class="u-btn" style="background:var(--up)" data-act="newtr" data-v="BUY">▲ BUY li</button><button class="u-btn" style="background:var(--dn);color:#fff" data-act="newtr" data-v="SELL">▼ SELL li</button></div>
      ${(LS.get('mytrades', []) || []).slice(-6).reverse().map(t => `<div class="u-card"><div class="sb s"><b class="${t.side === 'BUY' ? 'up' : 'dn'}">${t.side} ${UFMT(t.entry, 2)} → ${UFMT(t.exit, 2)}</b><b class="${(t.resultR || 0) >= 0 ? 'up' : 'dn'}">${isNum(t.resultR) ? (t.resultR >= 0 ? '+' : '') + fx(t.resultR, 2) + 'R' : ''}</b></div><div class="t mut">${t.closed ? pktFull(t.closed) : ''}</div></div>`).join('')}`;
    const d = tr.side === 'BUY' ? 1 : -1, pl = isNum(px) ? (px - tr.entry) * d : null, sl = tr.effStop || tr.stop, toSL = isNum(px) ? Math.abs(px - sl) : null, toTP = isNum(px) && isNum(tr.t1) ? Math.abs(tr.t1 - px) : null, prog = isNum(pl) && isNum(tr.t1) ? Math.max(-1, Math.min(1, pl / Math.abs(tr.t1 - tr.entry))) : 0, m = (tr.oz || 1) * (tr.lots || 1);
    return `<div class="u-card" style="border-color:${(pl || 0) >= 0 ? '#1D5A41' : '#5E2328'}"><div class="sb"><span class="pill ${d > 0 ? 'p-up' : 'p-dn'}">${tr.side} · ${tr.lots || 1} lot</span><span class="t mut">${pktFull(tr.t)}</span></div>
      <div class="u-px num ${(pl || 0) >= 0 ? 'up' : 'dn'}" style="margin-top:6px">${isNum(pl) ? sgnUsd(pl * m) : '—'}</div><div class="s sub">PKR ${isNum(pl) ? Math.round(pl * m * usdPkr()).toLocaleString() : '—'} · ${isNum(pl) ? (pl >= 0 ? '+' : '−') + Math.abs(pips(pl)) + ' pips' : ''}</div>
      <div class="u-prog"><i class="${prog >= 0 ? 'up' : 'dn'}" style="${prog >= 0 ? `left:50%;width:${fx(prog * 50, 0)}%` : `right:50%;width:${fx(-prog * 50, 0)}%`}"></i><span class="l">SL</span><span class="r">TP1</span></div>
      <div class="g3 u-nums"><div><small>ENTRY</small><b>${UFMT(tr.entry, 2)}</b></div><div><small>SL</small><b class="dn">${UFMT(sl, 2)}</b><em>${isNum(toSL) ? '$' + fx(toSL, 1) + ' door' : ''}</em></div><div><small>TP1</small><b class="up">${UFMT(tr.t1, 2)}</b><em>${isNum(toTP) ? '$' + fx(toTP, 1) + ' door' : ''}</em></div></div></div>
      ${tr.advice ? `<div class="u-card ai"><div class="lbl">App ki salah: ${esc(tr.advice.code)}</div><div class="s" style="margin-top:6px;line-height:1.6">${esc(tr.advice.t)}</div></div>` : ''}
      ${(tr.notes || []).length ? `<div class="u-card"><div class="lbl">Trade ki diary</div>${tr.notes.slice(-6).reverse().map(n => `<div class="t" style="margin-top:6px"><b class="mut">${pkt(n.t)}</b> ${esc(n.text)}</div>`).join('')}</div>` : ''}
      <div class="g2"><button class="u-btn gh" data-act="edtr">✏️ SL/TP badlein</button><button class="u-btn" style="background:var(--dn);color:#fff" data-act="cltr">Trade band ki</button></div>`;
  }

  /* ---------- AI (Phoenix-style chat) ---------- */
  const QUICK = ['Abhi kya karun?', 'Meri trade ka kya karun?', 'Aaj ka plan aasaan alfaz mein', 'Agli news ka asar?', 'Market kahan ja rahi hai?'];
  function vAI() {
    const key = (LS.get('aiKey', '') || '').trim(), msgs = ai.hist.slice(-20);
    return `<div class="u-card ai u-chat" id="u2chat">${msgs.length ? msgs.map(m => `<div class="msg ${m.role === 'user' ? 'me' : 'bot'}${m.err ? ' err' : ''}">${m.role === 'user' ? esc(m.text || '📷 screenshot') : aiFmt(m.text || '')}${m.role !== 'user' && m.model ? `<small>${esc(m.model)} · ${pkt(m.t)}</small>` : ''}</div>`).join('') : `<div class="s sub" style="line-height:1.6">Misaal: "Abhi BUY lun ya intezar?" · "Kal PCE ka asar?" · "Meri trade ka kya karun?"<br><br>${key ? 'AI live data (price, levels, news, aap ki trade) ke saath jawab deta hai.' : '<b class="yl">AI key nahi</b> — ☰ More → AI key mein Gemini key daalein (mufat).'}</div>`}${ai.busy ? '<div class="msg bot">… soch raha hai</div>' : ''}</div>
      <div class="u-chipsrow">${QUICK.map(q => `<button data-act="q" data-v="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form id="u2f" class="u-row" style="margin-top:8px"><input id="u2q" placeholder="Sawal likhein…" autocomplete="off"><button type="button" class="u-btn sq" data-act="mic">🎤</button><button class="u-btn sq" aria-label="Send">➤</button></form>
      ${msgs.length ? '<button class="u-link" data-act="aiclear">Chat saaf karo</button>' : ''}`;
  }

  function vMore() {
    const it = [['wk', '🗞️', 'Weekend Bulletin (hafte ka khulasa)'], ['flow', '🌊', 'Order flow (bare orders)'], ['hist', '📜', 'History (saare signals)'], ['scalpwin', '🟣', 'Scalp window (M1/M5/M15)'], ['chartwin', '📈', 'MT5 jaisa chart'], ['report', '📊', 'Signal report'], ['journal', '▤', 'Trade journal'], ['risk', '⛨', 'Risk calculator'], ['inbox', '🔔', 'Alerts inbox'], ['aikey', '🔑', 'AI key'], ['size', '🔠', `Size: ${(SIZES.find(x => x[0] === uiZ()) || SIZES[1])[1]} (tap = badlein)`], ['sci', '🔬', 'Summary & Rules (har box)'], ['bot', '🤖', 'Bot (MT5) — setup'], ['health', '🩺', 'App ki sehat (background)'], ['settings', '⚙', 'Data, PMEX aur settings'], ['logout', '🔒', 'Logout']];
    return `<div class="u-list">${it.map(([v, i, t]) => `<button class="u-li" data-act="${['aikey', 'logout', 'wk', 'scalpwin', 'chartwin', 'size'].includes(v) ? v : 'go'}" data-v="${v}"><span>${i}</span>${t}<em>›</em></button>`).join('')}</div>
      <div class="u-card"><div class="sb s"><span>Popup alarm</span><button class="u-tg ${st.popOn ? 'on' : ''}" data-act="popon">${st.popOn ? 'ON' : 'OFF'}</button></div><div class="sb s" style="margin-top:8px"><span>Sound</span><button class="u-tg ${st.sound ? 'on' : ''}" data-act="sound">${st.sound ? 'ON' : 'OFF'}</button></div><div class="sb s" style="margin-top:8px"><span>PMEX price</span><button class="u-tg ${st.pmMode ? 'on' : ''}" data-act="pm">${st.pmMode ? 'ON' : 'OFF'}</button></div></div>
      <div class="t mut" style="padding:4px">Metal Guardian V41 · faisla aap ka — app sirf maloomat deti hai, order nahi lagati.</div>`;
  }

  /* ===================== V39: phone alerts, sleep watch, trend alarm, trend analysis, where-going, hosted pages ===================== */
  function phoneAlert(lvl, title, body, tag, dir) { // in-app inbox + phone notification (+ sound) — once per call
    try { inboxAdd(lvl, st.sym, title, body); } catch { }
    if (!st.leader) return;
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: tag || title, requireInteraction: lvl === 'loud', data: { level: lvl } }); } catch { }
    try { if (st.sound && !document.hidden) tone(dir || 0, lvl === 'loud' ? 3 : 2); } catch { }
  }
  // the phone freezes the app in the background → keep a record of every sleep so signals found on wake-up are labelled late
  U.beat = Date.now(); U.wakeAt = 0; U.sleeps = LS.get('sleeps', []);
  function beat() { const now = Date.now(), gap = now - U.beat; U.beat = now;
    if (gap > 5 * 60e3) { U.wakeAt = now; if (mktState().open) { U.sleeps.unshift({ from: now - gap, to: now }); U.sleeps = U.sleeps.slice(0, 30); LS.set('sleeps', U.sleeps); } } }
  /* V41: live price stopped → red strip; still stopped after 60 s while on screen → reload the page (max once per 5 min) */
  function staleAge() { const d = st.data; if (!d || !d.priceTime) return 0; try { if (!D.spotMarketOpen()) return 0; } catch { } return Date.now() - d.priceTime; }
  function staleBanner() { const a = staleAge(); if (a < 20e3) return '';
    return `<div class="u-ban rd" data-act="reload"><b>⛔ Data ruka hua — ${dur(a)} se price nahi aya</b><span>Khud dobara jor raha hai… tap = abhi reload</span></div>`; }
  function staleWatch() { const a = staleAge(); if (a < 60e3 || document.hidden) return; const last = +(sessionStorage.getItem('mgStaleRl') || 0);
    if (Date.now() - last < 5 * 60e3) return; sessionStorage.setItem('mgStaleRl', Date.now()); location.reload(); }
  setInterval(staleWatch, 10e3);
  /* V51: bot step 1 — permission + MT5 screen map (no trading yet) */
  function vBot() { const A = window.MGAndroid; let ver = 0, ok = false, on = false, n = 0;
    try { ver = A.appVersion(); ok = !!A.botAccessOk(); on = !!A.botMapOn(); n = A.botMapCount(); } catch { }
    if (!A || ver < 52) return `<div class="u-card"><h3>🤖 Bot</h3><p>Is ke liye nayi APK (V52) chahiye. S10 Plus par nayi Metal Guardian APK install karein.</p></div>`;
    return `<div class="u-card hl"><h3>🤖 Bot — Qadam 1: MT5 ka naqsha</h3><p class="t">Abhi bot <b>koi trade nahi lagata</b>. Sirf MT5 ki screens ka naqsha (kaunsa button kahan) save karta hai, taake agle qadam mein sahi jagah tap kare. <b>Sirf demo account</b> mein karein.</p></div>
      <div class="u-card"><div class="sb"><b>1. Ijazat (Accessibility)</b><b class="${ok ? 'up' : 'dn'}">${ok ? '✓ ON' : '✗ band'}</b></div>
        ${ok ? '' : `<p class="t" style="margin-top:6px">Button dabayein → <b>Installed apps</b> (ya Downloaded apps) → <b>Metal Guardian Bot</b> → ON → Allow. Phir wapas aa kar ⟳ dabayein.</p><button class="u-btn" data-act="botacc">Ijazat dein ›</button>`}</div>
      <div class="u-card"><div class="sb"><b>2. Naqsha</b><b class="${on ? 'up' : ''}">${on ? '● chal raha · ' + n + ' screen' : n ? n + ' screen save' : 'band'}</b></div>
        ${on ? `<ol class="k" style="margin-top:6px"><li>MT5 kholein (neeche button)</li><li>Ye screens ek ek kar ke kholein, har screen par 2 second rukein:<br>Quotes → XAUUSD/gold par tap → <b>New Order</b> (Buy/Sell wala page) → Volume, SL, TP ke khanay par tap → wapas → <b>Trade</b> tab → chalti trade par lamba tap (Modify / Close) → <b>History</b></li><li><b>Koi order mat lagayein</b> — sirf screens kholein</li><li>Wapas aa kar STOP → File bhejein</li></ol>
          <div class="g2" style="margin-top:8px"><button class="u-btn" data-act="botmt5">MT5 kholein ›</button><button class="u-btn" data-act="botmap0">⏹ STOP</button></div>`
        : `<button class="u-btn" data-act="botmap1" ${ok ? '' : 'disabled'} style="margin-top:8px">▶ Naqsha START</button>`}
        ${!on && n ? `<button class="u-btn" data-act="botshare" style="margin-top:8px">📤 File bhejein (${n} screen)</button><p class="t mut" style="margin-top:6px">WhatsApp/Files mein save karein aur yahan chat mein bhej dein.</p>` : ''}</div>
      ${botPanel()}`; }
  function botPanel() { let B = null; try { B = JSON.parse(window.MGAndroid.botState()); } catch { } if (!B) return '';
    const S = B.s, O = B.open, T = B.trades || [], E = (B.ev || []).slice(-12).reverse(), w = T.filter(x => x.pnl > 0).length, pnl = T.reduce((a, x) => a + (x.pnl || 0), 0);
    const pr = [['scalp', '⚡ Scalp'], ['intra', '🎯 Intraday'], ['long', '⭐ Long']];
    return `<div class="u-card hl"><div class="sb"><h3 style="margin:0">🤖 Bot — Qadam 2: trading (DEMO)</h3><button class="u-tg ${S.on ? 'on' : ''}" data-act="botset" data-v="on">${S.on ? 'ON' : 'OFF'}</button></div>
        <label class="sb s" style="margin-top:10px"><span>✅ Ye MT5 <b>DEMO</b> account hai</span><input type="checkbox" data-act="botset" data-v="demo" ${S.demo ? 'checked' : ''}></label>
        <div class="t mut" style="margin-top:10px">Priority (pehli pasand — baqi signal bhi liye jate hain)</div><div class="g3" style="margin-top:6px">${pr.map(([k, t]) => `<button class="u-btn ${S.prio === k ? 'on' : ''}" data-act="botset" data-v="prio:${k}">${t}</button>`).join('')}</div>
        <div class="sb s" style="margin-top:10px"><span>Lot</span><span><button class="u-btn" data-act="botset" data-v="lot:-">−</button> <b>${fx(S.lot, 2)}</b> <button class="u-btn" data-act="botset" data-v="lot:+">+</button></span></div>
        <div class="sb s" style="margin-top:8px"><span>Din mein itne SL ke baad bot band (0 = had nahi)</span><span><button class="u-btn" data-act="botset" data-v="maxSL:-">−</button> <b>${S.maxSL}</b> <button class="u-btn" data-act="botset" data-v="maxSL:+">+</button></span></div>
        <p class="t mut" style="margin-top:8px">Rules: har signal · ek waqt mein ek trade · SL hamesha · price entry se $${fx(S.drift, 1)} se zyada door ho to nahi · naya signal tab hi switch jab us ka tested faida chalti trade ke bache faide se $0.60 zyada ho (ya priority type ho) · LIMIT (🚀) signal nahi.</p>
        <button class="u-btn" data-act="botstop" style="margin-top:8px;background:#5a1d22">🛑 Bot band + trade band</button></div>
      <div class="u-card"><b>Chalti trade</b>${O ? `<p class="t" style="margin-top:6px">${esc(O.name)} · #${esc(O.ticket || '')}<br>SL ${UFMT(O.sl, 2)} · TP ${UFMT(O.tp, 2)} · lot ${O.lot} · ${O.slSet ? '✓ SL laga' : '⚠ SL check'}${isNum(B.px) ? `<br>Abhi ${UFMT(B.px, 2)} · ${sgnUsd((B.px - O.entry) * (O.side === 'BUY' ? 1 : -1) * O.lot, 2)}` : ''}</p>` : '<p class="t mut">Koi nahi.</p>'}
        <p class="t" style="margin-top:6px">Record: <b>${T.length}</b> trades · jeet <b>${T.length ? fx(w / T.length * 100, 0) : 0}%</b> · kul <b class="${pnl >= 0 ? 'up' : 'dn'}">${sgnUsd(pnl, 2)}</b>/oz×lot</p></div>
      <div class="u-card"><b>Bot log</b>${E.length ? E.map(x => `<div class="u-row"><span>${pkt(x.t)}</span><span>${esc(x.x)}</span></div>`).join('') : '<p class="t mut">Abhi kuch nahi.</p>'}</div>
      <div class="u-card"><b>⚠ S10 tayyari</b><p class="t" style="margin-top:6px">Bot MT5 ko khud kholta hai, is liye phone <b>unlock</b> aur screen <b>on</b> rehni chahiye: Settings → Lock screen → Screen lock type → <b>None</b> · Display → Screen timeout → sab se zyada · charger lagayein · Metal Guardian mein ☀ ON · Battery → Unrestricted.</p></div>`; }
  document.addEventListener('visibilitychange', () => { try { if (!document.hidden && U.view === 'bot') { const y = window.scrollY; go('bot', null, false); window.scrollTo(0, y); } } catch { } });
  setInterval(() => { try { const ae = document.activeElement; if (!document.hidden && U.view === 'bot' && !document.querySelector('.u-sheet.open') && !(ae && /INPUT|TEXTAREA/.test(ae.tagName))) { const y = window.scrollY; go('bot', null, false); window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); } } catch { } }, 5000); // V53: keep the scroll position
  function vHealth() { let nat = [], ok = null, bat = null, ver = 0;
    try { nat = JSON.parse(window.MGAndroid.health()); } catch { } try { ok = !!window.MGAndroid.nativeOk(); } catch { } try { bat = !!window.MGAndroid.batteryOk(); } catch { } try { ver = window.MGAndroid.appVersion(); } catch { }
    const rows = [...nat.map(x => ({ t: x.t, k: x.k === 'native' ? '🛡️' : x.k === 'web' ? '🌐' : '📱', x: x.x })), ...U.sleeps.map(x => ({ t: x.to, k: '😴', x: `Page ${dur(x.to - x.from)} so gaya tha (${pkt(x.from)}–${pkt(x.to)})` }))].sort((a, b) => b.t - a.t).slice(0, 60);
    const a = staleAge();
    return `<div class="u-card"><h3>🩺 App ki sehat</h3>
      <p>Live price: <b class="${a > 20e3 ? 'dn' : 'up'}">${a > 20e3 ? '⛔ ruka ' + dur(a) : '✓ chal raha'}</b></p>
      <p>Background engine (APK): <b class="${ver >= 41 && ok ? 'up' : 'dn'}">${ver >= 41 ? (ok ? '✓ ON — screen band ho tab bhi 🟣 scalp, bara move, news check karta hai' : '⚠ band') : '✗ purani APK — nayi APK install karein'}</b></p>
      <p>Battery: <b class="${bat === false ? 'dn' : 'up'}">${bat === null ? '—' : bat ? '✓ Unrestricted' : '⚠ phone app ko rok sakta hai'}</b>${bat === false ? ' <button class="u-btn" data-act="batt">Allow</button>' : ''}</p>
      <p class="muted">🛡️ = background engine ne alert bheja · 🌐 = page ruka/reload · 📱 = app/service · 😴 = page so gaya</p></div>
      <div class="u-card"><h3>Log</h3>${rows.length ? rows.map(r => `<div class="u-row"><span>${r.k} ${pkt(r.t)}</span><span>${esc(r.x)}</span></div>`).join('') : '<p class="muted">Abhi kuch nahi.</p>'}</div>`; }
  const justWoke = () => U.wakeAt && Date.now() - U.wakeAt < 3 * 60e3;
  function sleepBanner() { const s = U.sleeps.find(x => Date.now() - x.to < 3 * 3600e3 && x.to - x.from > 5 * 60e3); if (!s) return '';
    let ok = null; try { ok = window.MGAndroid && window.MGAndroid.batteryOk ? !!window.MGAndroid.batteryOk() : null; } catch { }
    return `<div class="u-ban gd" data-act="batt"><b>⚠ App ${dur(s.to - s.from)} so gayi thi (${pkt(s.from)}–${pkt(s.to)})</b><span>Is dauran ke signal der se milte hain. ${ok === false ? 'Phone battery bachane ke liye app rok raha hai — tap karein aur "Allow" dabayein.' : 'Settings → Apps → Metal Guardian → Battery → Unrestricted rakhein.'}</span></div>`; }

  /* V52: every new active signal / opportunity also goes to the MT5 bot (Android decides take / skip / switch) */
  const BOT_P = { sc15: 0.52, quality: 0.51, zone: 0.5, big: 0.55 };
  function botFeed(r) { try { const A = window.MGAndroid; if (!A || !A.botSignal || r.flip || !oppState(r).active || !isNum(r.entry) || !isNum(r.sl) || !isNum(r.t1)) return;
    A.botSignal(JSON.stringify({ id: r.id, cat: oppCat(r), label: CAT[oppCat(r)][0] + (r.type ? ' ' + r.type : ''), side: r.side, entry: r.entry, sl: r.sl, tp: r.t1, p: r.acc || BOT_P[r.kind] || 0.45, limit: !!r.limit, validUntil: r.validUntil, holdUntil: r.holdUntil })); } catch { } }
  function watchNew() { // scanner opportunities: phone notification + sound once per record
    const ids = new Set(HDB.cache.map(r => r.id)); if (!U.known) { U.known = ids; return; }
    for (const r of HDB.cache) { if (U.known.has(r.id)) continue; U.known.add(r.id); botFeed(r); if (r.src !== 'opp' || r.flip || !oppState(r).active) continue;
      const late = justWoke(); if (late && !r.late) { r.late = true; try { hPut(r); } catch { } }
      const strong = r.acc && r.acc >= 0.5 && !r.weak, title = `${late ? '⏰ ' : ''}${CAT[oppCat(r)][0]} · ${r.side} Gold ${UFMT(r.entry, 1)}`;
      const lr = liveRec(r.type), hz = oppHorizon(r);
      const body = `${late ? '⏰ Der se mila — app so rahi thi, pehle price dekh lein.\n' : ''}🎯 TP1 chance: ${r.acc ? '~' + fx(r.acc * 100, 0) + '% (test)' : lr.n >= 5 ? `~${fx(lr.p * 100, 0)}% (aap ke phone ka live record ${lr.w}/${lr.n}, test nahi hua)` : 'abhi maloom nahi (test nahi hua, live record kam)'} · ${hz.k} · ⏱ ${hz.hold}\n${r.type} · SL ${UFMT(r.sl, 1)} · TP1 ${UFMT(r.t1, 1)} · valid ${pkt(r.validUntil)} tak\n🔬 ${hz.why}`;
      // V42: weak / against-trend ideas, a same-side alert in the last 60 min, or a late find that price already left → list only, no ring
      const px = (curPrice('XAU') || {}).price, gone = isNum(px) && Math.abs(px - r.entry) > 3, prev = popRecent(r.side, 60);
      if (r.weak || (r.acc && r.acc < 0.5)) { r.quiet = 'kamzor / trend ke khilaf — sirf list'; try { hPut(r); } catch { } continue; }
      if (prev) { r.quiet = `${r.side} alert ${Math.round((Date.now() - prev.t) / 60e3)} min pehle aa chuka (${prev.what})`; try { hPut(r); } catch { } continue; }
      if (late && gone) { r.quiet = '⏰ der se mila aur price $3 se aage nikal gayi — entry na lein'; try { hPut(r); } catch { } inboxAdd('soft', 'XAU', '⏰ ' + title, r.quiet); continue; }
      popMark(r.side, r.type);
      phoneAlert(!st.popOn ? 'soft' : strong ? 'loud' : 'alert', title, body, 'opp-' + r.id, r.side === 'BUY' ? 1 : -1); }
    U.known = ids; }

  // trend alarm: M15 direction (structure + EMAs) confirmed on 2 reads in a row; ADX tells strength
  function adxOf(tf) { try { const B = bars(tf); if (B.length < 60) return null; const a = window.MGE.adxArr(B, 14); return a[a.length - 1]; } catch { return null; } }
  const adxTxt = a => !isNum(a) ? '—' : a >= 40 ? 'bohat strong' : a >= 25 ? 'strong' : a >= 20 ? 'ban raha hai' : 'dheema';
  U.trW = LS.get('trW', { dir: 0, strong: false, t: 0 }); U.trCand = null;
  function trendWatch() { if (!mktState().open) return; const R = trendRead('15m'); if (!R) return; const a = adxOf('15m'), strong = Math.abs(R.sc) >= 3 && isNum(a) && a >= 25, key = R.dir + ':' + strong;
    if (U.trCand !== key) { U.trCand = key; return; } // needs two reads (30 s apart) to agree
    const w = U.trW; if (R.dir === w.dir && strong === w.strong) return;
    if (!w.t) { U.trW = { dir: R.dir, strong, t: Date.now() - 31 * 60e3 }; LS.set('trW', U.trW); return; } // first run: remember silently
    const newDir = R.dir !== w.dir, h1 = trendRead('1h'), agree = h1 && h1.dir === R.dir;
    U.trW = { dir: R.dir, strong, t: Date.now() }; LS.set('trW', U.trW); U.trT = Date.now(); U.trDir = R.dir;
    if (!R.dir || (!newDir && !strong)) return; // only alarm on a real new trend or on weak → strong
    const p = trendPlan(R), title = `📈 ${newDir ? 'Naya trend' : 'Trend mazboot hua'}: ${R.dir > 0 ? 'UPAR ▲' : 'NEECHE ▼'} (M15)${strong ? ' · STRONG' : ''}`;
    const body = `Taqat (ADX) ${isNum(a) ? fx(a, 0) : '—'} — ${adxTxt(a)} · 1 ghanta ${agree ? 'saath hai ✅' : 'saath nahi ⚠️'}.\n${p ? `Pullback entry ~${UFMT(p.entry, 1)} · SL ${UFMT(p.sl, 1)} · TP1 ${UFMT(p.t1, 1)}.` : ''}\nTrend window mein poori Trend Analysis. (Maloomat — signal nahi.)`;
    phoneAlert(st.popOn ? 'alert' : 'soft', title, body, 'trend-' + R.dir, R.dir); }

  /* full trend analysis — every timeframe, strength tools, structure, S/R, plan, tested rule */
  function taFull(tf) {
    const I = window.MGI, R = trendRead(tf); if (!R) return '';
    const TFS = ['5m', '15m', '1h', '4h'], rows = TFS.map(k => { const r = trendRead(k), a = adxOf(k), B = bars(k); let st2 = null; try { const s2 = I.supertrend(B.map(b => b.h), B.map(b => b.l), B.map(b => b.c), 10, 3); st2 = s2.dir[s2.dir.length - 1]; } catch { } return { k, r, a, st: st2 }; });
    const up = rows.filter(x => x.r && x.r.dir > 0).length, dn = rows.filter(x => x.r && x.r.dir < 0).length;
    const B = R.B, c = B.map(b => b.c), rsi = (() => { try { const x = I.rsi(c, 14); return x[x.length - 1]; } catch { return null; } })(), chop = (() => { try { const x = I.choppiness(B.map(b => b.h), B.map(b => b.l), c, 14); return x[x.length - 1]; } catch { return null; } })();
    const a = adxOf(tf), v = MK() ? mkStrength(MK()) : null, plan = trendPlan(R), L = levelsNow(), px = R.px;
    const lastH = R.lab.filter(x => x.t === 'H').slice(-1)[0], lastL = R.lab.filter(x => x.t === 'L').slice(-1)[0];
    const choch = R.dir < 0 && R.lastSwH && px > R.lastSwH.p ? `⚠️ Price ne pichla swing high ${UFMT(R.lastSwH.p, 1)} toda — downtrend kamzor (CHoCH).` : R.dir > 0 && R.lastSwL && px < R.lastSwL.p ? `⚠️ Price ne pichla swing low ${UFMT(R.lastSwL.p, 1)} toda — uptrend kamzor (CHoCH).` : '';
    const lvRow = l => `<div class="sb s u-lvr"><span>${l.p > px ? '🔴' : '🟢'} ${UFMT(l.p, 1)} <span class="mut">${esc(lvName(l))}</span></span><b class="${l.strong ? 'gd' : 'mut'}">${l.strong ? 'STRONG' : 'weak'}${l.rec ? ` · ${l.rec.held || 0}× ruki / ${l.rec.broke || 0}× tooti` : ''}</b></div>`;
    // tested part: 🟣 scalp rule (M15 EMA pullback with 1h trend + ADX filter)
    let sc = ''; try { const B15 = bars('15m'), cc = B15.map(b => b.c); if (B15.length > 330) { const e9 = I.ema(cc, 9), e21 = I.ema(cc, 21), e80 = I.ema(cc, 80), e320 = I.ema(cc, 320), i = cc.length - 1, trd = Math.sign(e80[i] - e320[i]), a15 = adxOf('15m'), ny = window.MGE.scNyOpen(B15[i].t), need = ny ? 25 : 30;
      const ck = [[trd !== 0, `1h trend (EMA80/320): ${trd > 0 ? 'UPAR' : 'NEECHE'}`], [trd > 0 ? e9[i] > e21[i] : e9[i] < e21[i], 'EMA9 / EMA21 trend ki taraf'], [isNum(a15) && a15 > need, `ADX ${isNum(a15) ? fx(a15, 0) : '—'} > ${need} (${ny ? 'NY session' : 'baaqi sessions'})`], [trd > 0 ? B15[i].l <= e21[i] && cc[i] > e9[i] : B15[i].h >= e21[i] && cc[i] < e9[i], 'Pichli 15-min candle ne EMA21 chhooa aur wapas band hui (pullback)']];
      sc = `<div class="u-card"><div class="lbl">✅ Test-shuda hissa — 🟣 Scalp rule (M15)</div>${ck.map(([ok, t]) => `<div class="s" style="margin-top:6px">${ok ? '🟢' : '⚪'} ${esc(t)}</div>`).join('')}<div class="t mut" style="margin-top:6px">Chaaron 🟢 hon to scalp signal banta hai (SL $10, TP $15). Test: 300 din, ~50% jeet, +0.16R har trade — patla faida, chhota size.</div></div>`; } } catch { }
    return `<div class="u-card ai" style="margin-top:10px"><div class="sb"><div class="lbl">🧭 Trend Analysis · ${MCN[tf]}</div><span class="t mut">${pkt(Date.now())}</span></div>
      <div class="xb" style="font-size:17px;margin-top:6px">${R.dir > 0 ? '▲ UPTREND' : R.dir < 0 ? '▼ DOWNTREND' : '↔ RANGE'} · ${adxTxt(a)}</div>
      <div class="s sub">${up} timeframe upar, ${dn} neeche — ${up >= 3 ? 'zyada tar UPAR: BUY ke pullback behtar' : dn >= 3 ? 'zyada tar NEECHE: SELL ki wapsi behtar' : 'timeframes mile-jule: chhota target, ehtiyat'}.</div></div>
      <div class="u-card"><div class="lbl">1 · Har timeframe</div>${rows.map(x => `<div class="sb s u-lvr"><span><b>${MCN[x.k]}</b> ${x.r ? (x.r.dir > 0 ? '<span class="up">▲ UP</span>' : x.r.dir < 0 ? '<span class="dn">▼ DOWN</span>' : '<span class="mut">↔ range</span>') : '—'}</span><span class="t">ADX ${isNum(x.a) ? fx(x.a, 0) : '—'} · Supertrend ${x.st > 0 ? '<span class="up">▲</span>' : x.st < 0 ? '<span class="dn">▼</span>' : '—'} · EMA20 ${x.r ? (x.r.ea > x.r.eb ? '>' : '<') : ''} EMA50</span></div>`).join('')}
        <div class="t mut" style="margin-top:6px">ADX = trend ki taqat (20 se kam dheema, 25+ strong). Supertrend = ATR par bana trend-palat ishara.</div></div>
      <div class="u-card"><div class="lbl">2 · Structure (${MCN[tf]})</div><ul class="k"><li>Aakhri swings: ${esc(R.lab.slice(-4).map(x => x.lab).join(' → ') || '—')} (HH/HL = upar, LH/LL = neeche).</li>
        ${lastH ? `<li>Pichla swing high <b>${UFMT(lastH.p, 1)}</b> · swing low <b>${lastL ? UFMT(lastL.p, 1) : '—'}</b>.</li>` : ''}${isNum(R.lineNow) ? `<li>Trend line abhi <b>${UFMT(R.lineNow, 1)}</b> par — ${R.dir > 0 ? 'neeche band candle = trend tootne ka pehla ishara' : 'upar band candle = trend tootne ka pehla ishara'}.</li>` : ''}${choch ? `<li>${choch}</li>` : ''}</ul></div>
      <div class="u-card"><div class="lbl">3 · Momentum</div><ul class="k"><li>Market ki taqat ${isNum(v) ? (v > 0 ? '+' : '') + v : '—'}/100 (speedometer).</li><li>RSI(14) ${isNum(rsi) ? fx(rsi, 0) : '—'} — ${!isNum(rsi) ? '' : rsi > 70 ? 'zyada khareeda ja chuka (overbought): naya BUY der se' : rsi < 30 ? 'zyada becha ja chuka (oversold): naya SELL der se' : 'darmiyana'}.</li><li>Choppiness ${isNum(chop) ? fx(chop, 0) : '—'} — ${!isNum(chop) ? '' : chop > 61 ? 'market ulajh rahi (range) — trend trade kamzor' : chop < 38 ? 'saaf trend chal raha' : 'beech ka haal'}.</li></ul></div>
      <div class="u-card"><div class="lbl">4 · Support / Resistance</div>${L ? [...L.up.slice(0, 3).reverse(), ...L.dn.slice(0, 3)].map(lvRow).join('') : '<div class="t mut">Levels aa rahe hain…</div>'}</div>
      <div class="u-card ${plan ? (plan.side === 'BUY' ? 'u-if buy' : 'u-if sell') : ''}"><div class="lbl">5 · Plan (entry / exit)</div>${plan ? `<div class="g3 u-nums box" style="margin-top:6px"><div><small>${plan.side} ENTRY</small><b>${UFMT(plan.entry, 1)}</b></div><div><small>STOP</small><b class="dn">${UFMT(plan.sl, 1)}</b><em>${plan.ps} pips</em></div><div><small>TP1 / TP2</small><b class="up">${UFMT(plan.t1, 1)}</b><em>${UFMT(plan.t2, 1)}</em></div></div>
        <ul class="k">${Math.abs(plan.entry - px) > ((MK() && MK().ms.atr15) || 5) ? `<li>⚠️ Entry abhi ki price se $${fx(Math.abs(plan.entry - px), 1)} door hai — sirf wapsi par; abhi market price par entry na lein.</li>` : ''}<li>Entry pullback par (EMA20 / trend line) — price ke peeche na bhaagein.</li><li>TP1 +${plan.p1} pips, TP2 +${plan.p2} pips · R:R 1:${fx(Math.abs(plan.t1 - plan.entry) / plan.risk, 1)}.</li><li>TP1 par aadhi band karein aur SL entry par le aayein.</li><li>Plan khatam agar ${MCN[tf]} candle ${UFMT(plan.brk || plan.sl, 1)} ke ${plan.side === 'BUY' ? 'neeche' : 'upar'} band ho.</li></ul>` : '<div class="s" style="margin-top:6px">Is timeframe par saaf trend nahi — trend trade nahi. Range ke kinare (strong levels upar) dekhein.</div>'}</div>
      ${sc}<div class="t mut" style="margin:4px">Sections 1–5 chart ke tools se nikle andaze hain (test nahi). Sirf 🟣 Scalp rule test-shuda hai.</div>`;
  }

  /* where is the market going — the old outlook detail, on tap of the home card */
  function whereHTML() {
    const an = st.an, mk = MK(), v = mk ? mkStrength(mk) : null, pj = an && an.proj, dir = direction(), lab = T => T < 60 ? T + ' min' : T / 60 + ' ghante';
    const L = [];
    if (pj) { for (const h of pj.horizons.filter(h => h.T !== 30)) L.push(`Agle <b>${lab(h.T)}</b>: <b>${UFMT(h.lo68, 1)}</b> se <b>${UFMT(h.hi68, 1)}</b> ke beech · upar jaane ka imkaan ${fx(h.pUp * 100, 0)}%`);
      if (pj.race) { const u = pj.race.pUpFirst >= 0.5, z = u ? pj.race.up : pj.race.dn; L.push(`Pehle kya chhuegi: <b class="${u ? 'up' : 'dn'}">${u ? '▲ resistance' : '▼ support'} ${UFMT(u ? z.lo : z.hi, 1)}</b> (${fx((u ? pj.race.pUpFirst : 1 - pj.race.pUpFirst) * 100, 0)}%)${z.eta ? ` · andazan ${z.eta < 60 ? z.eta + ' min' : (z.eta / 60).toFixed(1) + ' ghante'} mein` : ''}`); }
      if (pj.targetsUp[0]) L.push(`Upar ke levels: ${pj.targetsUp.slice(0, 3).map(z => `${UFMT(z.lo, 1)} <span class="mut">(${fx(z.p60 * 100, 0)}% / 1 ghanta)</span>`).join(' → ')}`);
      if (pj.targetsDn[0]) L.push(`Neeche ke levels: ${pj.targetsDn.slice(0, 3).map(z => `${UFMT(z.hi, 1)} <span class="mut">(${fx(z.p60 * 100, 0)}% / 1 ghanta)</span>`).join(' → ')}`); }
    const sn = (st.snaps && st.snaps[st.sym]) || [], old = sn.find(x => Date.now() - x.time >= 14 * 60e3); if (old && an) { const d = an.composite - old.composite; L.push(`Momentum (15 min): ${Math.abs(d) < 0.08 ? 'barabar' : d > 0 ? '<b class="up">upar ki taraf mazboot ho raha</b>' : '<b class="dn">neeche ki taraf mur raha</b>'} (${fx(old.composite * 100, 0)} → ${fx(an.composite * 100, 0)})`); }
    return `<h3 class="u-h">🧭 Market kahan ja rahi hai</h3>
      <div class="u-card u-gauge">${isNum(v) ? gaugeSVG(v) : ''}<div><div class="xb" style="font-size:18px">${isNum(v) ? (v > 0 ? '+' : '') + v : '—'} · ${mk ? esc(mk.ms.regime || '') : ''}</div><div class="t sub">15 min ${mk ? sgnUsd(mk.ms.d15, 1) : '—'} · 1 ghanta ${mk ? sgnUsd(mk.ms.d60, 1) : '—'}</div><div class="t mut">Market ki taqat: −100 = bechne wale haavi, +100 = khareedne wale (halat, signal nahi).</div></div></div>
      ${dir ? `<div class="u-card ai"><div class="xb">${dir.dir > 0 ? '↗ UPAR' : dir.dir < 0 ? '↘ NEECHE' : '↔ RANGE'}</div><ul class="k">${dir.pts.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      <div class="u-card"><div class="lbl">Timeframe ke hisaab se</div>${L.length ? `<ul class="k">${L.map(x => `<li>${x}</li>`).join('')}</ul>` : '<div class="t mut">Hisaab ho raha hai…</div>'}</div>
      <div class="t mut">Ranges aur % volatility model ke andaze hain (test nahi) — trade ka faisla tested signals aur levels se karein.</div>
      <button class="u-btn gh" style="margin-top:10px" data-act="gonow">🔍 Abhi ka poora jaiza ›</button>`;
  }

  /* the old pages (settings, report, journal, risk, inbox) live inside the new design — same controls, no old dashboard */
  const HOSTS = { settings: '⚙ Data & settings', report: '📊 Signal report', journal: '▤ Trade journal', risk: '⛨ Risk calculator', inbox: '🔔 Alerts' };
  U.home = {};
  const HOST_X = { settings: ['.pmpanel'] }; // pieces of the old overview page that belong to a hosted page
  function unhost() { const v = U.hosted; if (!v) return; const el = document.getElementById('v-' + v), h = U.home[v]; if (el && h) h.p.insertBefore(el, h.n);
    for (const x of U.homeX || []) x.p.insertBefore(x.el, x.n); U.homeX = []; U.hosted = null; }
  function hostNow(v) { const el = document.getElementById('v-' + v), box = $('u2host'); if (!el || !box) return; if (!U.home[v]) U.home[v] = { p: el.parentNode, n: el.nextSibling };
    try { nav(v); } catch { } U.homeX = []; for (const q of HOST_X[v] || []) { const x = document.querySelector(q); if (x) { U.homeX.push({ el: x, p: x.parentNode, n: x.nextSibling }); box.appendChild(x); } }
    el.classList.add('active'); box.appendChild(el); U.hosted = v; if (v === 'inbox') { try { st.inbox.forEach(x => x.read = true); LS.set('inbox', st.inbox); renderInboxBadge(); } catch { } } }
  const hostView = v => () => `<div class="u-host" id="u2host" data-host="${v}"></div>`;

  /* =============================== SHELL =============================== */
  const VIEWS = { home: ['Metal Guardian', vHome, 1], opp: ['🎯 Opportunity', vOpp, 1], news: ['📰 News', vNews, 1], newsd: ['📰 News', vNewsD, 1], levels: ['🧱 Levels', vLevels, 1], trend: ['📈 Trend', vTrend, 1], plan: ['📅 Aaj ka Plan', vPlan, 1], now: ['🔍 Abhi ka jaiza', vNow, 1], flow: ['🌊 Order flow', vFlow, 1], trade: ['📌 Meri trade', vTrade, 1], ai: ['✦ Guardian AI', vAI, 0], more: ['☰ More', vMore, 0], hist: ['📜 History', vHist, 1], health: ['🩺 Health', vHealth, 1], bot: ['🤖 Bot', vBot, 1], sci: ['🔬 Summary & Rules', vSci, 1] };
  for (const k in HOSTS) VIEWS[k] = [HOSTS[k], hostView(k), 0];
  const NAVV = { home: 'home', opp: 'opp', hist: 'opp', trend: 'trend', ai: 'ai' };
  function shell() {
    document.body.classList.add('v2');
    const root = document.createElement('div'); root.id = 'u2';
    root.innerHTML = `<header class="u-top"><button class="u-back" data-act="back" aria-label="Back">‹</button><div class="u-title" id="u2t"></div><div class="u-tr"><button class="u-ib" data-act="go" data-v="inbox" aria-label="Inbox">🔔<i id="u2bd"></i></button><button class="u-ib" data-act="go" data-v="ai" aria-label="AI">✦</button><button class="u-ib${LS.get('wake', false) ? ' on' : ''}" id="u2wake" data-act="wake" aria-label="Screen on">☀</button><button class="u-ib" data-act="refresh" aria-label="Refresh">⟳</button></div></header>
      <main id="u2v"></main><nav class="u-nav">${[['home', 'Home'], ['opp', 'Opportunity'], ['trend', 'Trend'], ['ai', 'AI'], ['more', 'More']].map(([k, l]) => `<button data-act="nav" data-v="${k}" id="u2n-${k}"><span class="i">${ico[k]}</span>${l}<em></em></button>`).join('')}</nav>
      <div class="u-sh" id="u2s"><div class="u-dim" data-act="close"></div><div class="u-sheet"><div class="u-grab"></div><button class="u-x" data-act="close" aria-label="Band">✕</button><div id="u2sb"></div></div></div>`;
    document.body.appendChild(root);
    root.addEventListener('click', onClick); root.addEventListener('submit', e => { e.preventDefault(); const q = $('u2q'); if (q && q.value.trim()) { const t = q.value; q.value = ''; askAI(t); } });
    window.addEventListener('popstate', () => { if (U.skipPop) { U.skipPop = false; return; } if (U.sheet) { closeSheet(true); return; } if (U.overlay) { U.overlay = false; return; } if (U.view !== 'home') { U.view = U.stackPrev || 'home'; U.stackPrev = null; draw(true); } });
  }
  function go(v, arg, push = true) { if (!VIEWS[v]) v = 'home'; if (v !== U.view && push) { U.stackPrev = ['home', 'opp', 'trend', 'ai', 'more'].includes(v) ? null : U.view; history.pushState({ u2: v }, ''); } U.view = v; U.arg = arg; window.scrollTo(0, 0); draw(true); }
  function draw(force) {
    if (document.hidden) return; const V = VIEWS[U.view]; if (!V) return; if (!force && !V[2]) { if (U.sheet) drawSheet(); return; }
    const el = $('u2v'); if (!el) return; el.className = ['home', 'news', 'opp', 'plan', 'now', 'levels', 'flow', 'hist', 'more'].includes(U.view) ? 'cols' : ''; let html; try { html = V[1](U.arg); } catch (e) { console.warn('ui2', U.view, e); html = `<div class="u-card"><div class="s mut">Ye hissa abhi ban raha hai (${esc(e.message)}).</div></div>`; }
    if (U.view !== 'ai' || force) { unhost(); el.innerHTML = `<div class="u-pg">${html}</div>`; if (HOSTS[U.view]) hostNow(U.view); }
    $('u2t').innerHTML = U.view === 'home' ? 'Metal <b>Guardian</b>' : V[0]; document.querySelector('.u-back').style.visibility = U.view === 'home' ? 'hidden' : 'visible';
    for (const k of ['home', 'opp', 'trend', 'ai', 'more']) { const b = $('u2n-' + k); if (b) b.classList.toggle('on', (NAVV[U.view] || (['news', 'newsd', 'levels', 'plan', 'now', 'flow', 'trade'].includes(U.view) ? 'home' : U.view)) === k); }
    const nn = oppList('today').filter(r => oppState(r).active && !U.seen.has(r.id)).length, be = document.querySelector('#u2n-opp em'); if (be) { be.textContent = nn || ''; be.classList.toggle('on', !!nn); }
    const ib = $('u2bd'); if (ib) { const n = (st.inbox || []).filter(x => !x.read).length; ib.textContent = n > 9 ? '9+' : n || ''; ib.classList.toggle('on', !!n); }
    if (U.view === 'ai') { const c = $('u2chat'); if (c) c.scrollTop = c.scrollHeight; }
    if (U.sheet) drawSheet();
  }
  function openSheet(kind, arg) { U.sheet = { kind, arg }; history.pushState({ u2s: 1 }, ''); $('u2s').classList.add('show'); drawSheet(); $('u2sb').parentElement.scrollTop = 0; }
  function closeSheet(fromPop) { if (!U.sheet) return; U.sheet = null; $('u2s').classList.remove('show'); if (!fromPop) { U.skipPop = true; history.back(); } draw(true); }
  function drawSheet() { const s = U.sheet; if (!s) return; let h = ''; try { h = s.kind === 'opp' ? oppSheet(s.arg) : s.kind === 'lv' ? lvSheet(s.arg) : s.kind === 'cand' ? candleSheet(s.arg) : s.kind === 'if' ? ifSheet(s.arg) : s.kind === 'wk' ? wkBulletin() : s.kind === 'wh' ? whSheet() : s.kind === 'where' ? whereHTML() : s.kind === 'sum' ? sumSheet(s.arg) : ''; } catch (e) { h = `<p class="mut">${esc(e.message)}</p>`; } $('u2sb').innerHTML = h; }
  function ifSheet(side) { const x = ifNow(side); if (!x) return ''; const dir = direction();
    return `<h3 class="u-h">Abhi ${side} karein to</h3><div class="g3 u-nums box"><div><small>ENTRY</small><b>${UFMT(x.px, 1)}</b></div><div><small>STOP</small><b class="dn">${UFMT(x.sl, 1)}</b><em>${usdF(-x.risk)}</em></div><div><small>TARGET</small><b class="up">${UFMT(x.tp, 1)}</b><em>+$${fx(x.rew, 1)}</em></div></div>
      <div class="u-card"><div class="sb s"><span>Risk : Reward</span><b>1 : ${fx(x.rr, 1)}</b></div><div class="sb s"><span>1 oz risk</span><b>PKR ${x.pkr.toLocaleString()}</b></div><div class="sb s"><span>Trend</span><b class="${x.withTrend ? 'up' : 'yl'}">${x.withTrend ? 'saath ✅' : 'khilaf ⚠️'}</b></div></div>
      <div class="u-card ai"><div class="lbl">Matlab</div><div class="s" style="margin-top:6px;line-height:1.6">Agar aap abhi market price par ${side} karein to SL qareebi ${side === 'BUY' ? 'support ke neeche' : 'resistance ke upar'} aur target agle ${side === 'BUY' ? 'resistance' : 'support'} se thora pehle. ${x.rr < 1 ? '⚠️ Reward risk se kam hai — abhi entry ka waqt acha nahi, pullback ka intezar karein.' : x.withTrend ? 'Trend ke saath hai — behtar hai ke thore pullback par lein.' : 'Trend ke khilaf hai — test mein aisi trades aksar ghaate mein rahin. Sirf chhota size.'}${dir && dir.dir === 0 ? ' Market range mein hai — kinare se door entry kamzor hoti hai.' : ''}</div></div>
      <div class="t mut">Ye seedha hisaab hai (levels + ATR), test-shuda signal nahi. Test-shuda setups Opportunity window mein hain.</div><button class="u-btn" style="margin-top:10px" data-act="newtr" data-v="${side}">${side} li — monitor karein</button>`; }

  function legacy(v) { if (HOSTS[v]) go(v); }
  async function askAI(t) { if (!t || ai.busy) return; if (U.view !== 'ai') go('ai'); const p = aiSend(t); draw(true); try { await p; } catch { } draw(true); }

  function onClick(e) {
    const a = e.target.closest('[data-act]'); if (!a) { const c = e.target.closest('[data-oid]'); if (c) openSheet('opp', c.dataset.oid); return; }
    const act = a.dataset.act, v = a.dataset.v;
    if (act === 'nav') { history.replaceState({ u2: v }, ''); U.stackPrev = null; U.view = v; U.arg = null; window.scrollTo(0, 0); draw(true); }
    else if (act === 'go') { if (v === 'opp' && U.view === 'home') U.oppTab = 'today'; go(v); }
    else if (act === 'back') { if (U.view !== 'home') history.back(); }
    else if (act === 'close') closeSheet();
    else if (act === 'otab') { U.oppTab = v; draw(true); }
    else if (act === 'hf') { U.histF = v; draw(true); }
    else if (act === 'newsd') go('newsd', v);
    else if (act === 'newsmore') { U.newsOpen[v] = !U.newsOpen[v]; draw(true); }
    else if (act === 'wh') { const x = U.wkItems[+v]; if (x) { U.whFrom = U.sheet && U.sheet.kind === 'wk'; U.whItem = x; if (U.sheet) { U.sheet = { kind: 'wh' }; drawSheet(); $('u2sb').parentElement.scrollTop = 0; } else openSheet('wh'); } }
    else if (act === 'lv') openSheet('lv', v);
    else if (act === 'cand') openSheet('cand', +a.dataset.ci);
    else if (act === 'ifnow') openSheet('if', v);
    else if (act === 'mctf') { U.mcTf = v; LS.set('u_mcTf', v); draw(true); }
    else if (act === 'tf') { U.tf = v; LS.set('u_tf', v); draw(true); }
    else if (act === 'ta') { if (a.classList.contains('u-card')) { U.tf = '15m'; U.ta = '15m'; } else U.ta = U.ta === U.tf ? null : U.tf; draw(true); }
    else if (act === 'q') askAI(v);
    else if (act === 'mic') { try { if (window.MGAndroid && window.MGAndroid.voice) window.MGAndroid.voice(); else { const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Is browser mein awaaz nahi'); const r = new SR(); r.lang = 'ur-PK'; r.onresult = ev => window.__mgVoiceResult(ev.results[0][0].transcript); r.start(); } } catch { } }
    else if (act === 'aiclear') { ai.hist = []; LS.set('aiHist', []); draw(true); }
    else if (act === 'aikey') { const k = prompt('Gemini key (AIza… ya AQ.…) ya Claude key (sk-ant-…). Khali chhorein = hatana.', LS.get('aiKey', '') ? '••• (rakhi hui)' : ''); if (k !== null && !/^•/.test(k)) { LS.set('aiKey', k.trim()); toast(k.trim() ? '🔑 AI key save' : 'AI key hata di'); } }
    else if (act === 'take') { const r = HDB.cache.find(x => x.id === a.dataset.oid); if (r) { closeSheet(); openTake({ sym: st.sym, side: r.side, entry: r.entry, stop: r.sl, t1: r.t1, t2: r.t2, kind: r.kind === 'quality' ? 'quality' : r.kind === 'zone' ? 'zone' : 'scalp', sigKey: r.id, pWin: r.acc }); } }
    else if (act === 'newtr') { if (U.sheet) closeSheet(); const x = ifNow(v); openTake({ sym: st.sym, side: v, kind: 'manual', stop: x ? x.sl : undefined, t1: x ? x.tp : undefined }); }
    else if (act === 'cltr') { try { $('tbClose').click(); } catch { } }
    else if (act === 'edtr') { try { $('tbEdit') ? $('tbEdit').click() : openTake({ sym: st.sym, side: st.myTrade.side, entry: st.myTrade.entry, stop: st.myTrade.stop, t1: st.myTrade.t1, t2: st.myTrade.t2 }); } catch { } }
    else if (act === 'logout') { if (confirm('Logout karein? Dobara kholne par password lagega.')) { try { LS.set('authUid', ''); window.MGCloud.state.fb.auth().signOut(); } catch { } setTimeout(() => location.reload(), 600); } }
    else if (act === 'fs' || act === 'fn') { const k = 'u_' + act, x = Math.max(0.85, Math.min(1.8, +LS.get(k, 1) + 0.15 * +v)); LS.set(k, x); drawSheet(); }
    else if (act === 'wk') { if (U.sheet) { U.sheet = { kind: 'wk' }; drawSheet(); } else openSheet('wk'); }
    else if (act === 'legacy') legacy(v);
    else if (act === 'wake') { try { $('wakeBtn').click(); } catch { } setTimeout(() => { const on = LS.get('wake', false); const w = document.getElementById('u2wake'); if (w) w.classList.toggle('on', !!on); if (!on) toast('Screen normal — phone ka timeout'); }, 300); }
    else if (act === 'botset') { try { const B = JSON.parse(window.MGAndroid.botState()).s, o = {};
        if (v === 'on') o.on = !B.on; else if (v === 'demo') o.demo = !B.demo; else if (v.startsWith('prio:')) o.prio = v.slice(5);
        else if (v.startsWith('lot:')) o.lot = Math.round((B.lot + (v.endsWith('+') ? 0.01 * (B.lot >= 1 ? 100 : 10) : -0.01 * (B.lot > 1 ? 100 : 10))) * 100) / 100;
        else if (v.startsWith('maxSL:')) o.maxSL = B.maxSL + (v.endsWith('+') ? 1 : -1);
        if (o.on && !B.demo) { toast('Pehle DEMO ka tick lagayein'); return; } window.MGAndroid.botSave(JSON.stringify(o)); } catch { } go('bot'); }
    else if (act === 'botstop') { try { window.MGAndroid.botStop(); } catch { } toast('🛑 Bot band — chalti trade band ki ja rahi hai'); go('bot'); }
    else if (act === 'botacc') { try { window.MGAndroid.botOpenAccess(); } catch { } }
    else if (act === 'botmap1') { try { window.MGAndroid.botMap(true); } catch { } go('bot'); toast('Naqsha shuru — ab MT5 kholein'); }
    else if (act === 'botmap0') { try { window.MGAndroid.botMap(false); } catch { } go('bot'); }
    else if (act === 'botmt5') { try { window.MGAndroid.botOpenMt5(); } catch { } }
    else if (act === 'botshare') { try { const t = window.MGAndroid.botMapText(); window.MGAndroid.shareFile('mt5_naqsha.txt', 'text/plain', t); } catch (e) { toast('File nahi bani'); } }
    else if (act === 'refresh') { if (U.view === 'bot') { go('bot'); return; } try { load(); pollSpot(); refreshNews(); } catch { } toast('⟳ Data dobara load ho raha hai'); }
    else if (act === 'where') openSheet('where');
    else if (act === 'gonow') { closeSheet(); setTimeout(() => go('now'), 30); }
    else if (act === 'scalpwin') { U.overlay = true; openScalpWin(); }
    else if (act === 'chartwin') { U.overlay = true; openChartWin(); }
    else if (act === 'reload') { location.reload(); }
    else if (act === 'size') { const i = SIZES.findIndex(x => x[0] === uiZ()), n = SIZES[(i + 1) % SIZES.length]; LS.set('uiZoom', n[0]); applyZ(); draw(true); toast('🔠 Size: ' + n[1]); }
    else if (act === 'sum') { openSheet('sum', a.dataset.v); }
    else if (act === 'newok') { LS.set('newSeen', NEWV); draw(true); }
    else if (act === 'batt') { try { window.MGAndroid.askBattery(); } catch { } }
    else if (act === 'popon') { st.popOn = !st.popOn; LS.set('popOn3', st.popOn); draw(true); }
    else if (act === 'sound') { st.sound = !st.sound; LS.set('sound', st.sound); draw(true); }
    else if (act === 'pm') { try { $('pmMode') ? $('pmMode').click() : null; } catch { } setTimeout(() => draw(true), 300); }
  }

  /* ---------- new signal → the new window (replaces the old popup); first time only ---------- */
  const _showOpp = showOpp;
  showOpp = function (an, sym, isTest, kind) { _showOpp(an, sym, isTest, kind); try { $('opp').classList.remove('show'); } catch { }
    const key = an && an.plan && an.plan.sigKey, r = (key && HDB.cache.find(x => x.id === 'S:' + key)) || HDB.cache.filter(x => x.src === 'signal').sort((a, b) => b.t - a.t)[0];
    if (r && !isTest && justWoke() && !r.late) { r.late = true; try { hPut(r); } catch { } }
    if (r) { if (isTest) U.seen.delete(r.id); openSheet('opp', r.id); } };
  /* ---------- news reaction stats (robot file) ---------- */
  async function loadNewsStats() { loadNewsWeek(); try { const r = await fetch('data/news_stats.json?ts=' + Math.floor(Date.now() / 3600e3), { cache: 'no-store' }); if (r.ok) st.newsStats = await r.json(); } catch { } }

  window.__u2dbg = () => { const mk = MK(), px = PX(); return { px, h24: h24(), mk: !!mk, map: !!(mk && mk.map), nlv: mk && mk.map ? mk.map.levels.length : 0, kl: mk && isNum(px) ? keyLevels(mk, px).map(l => l.k + ':' + Math.round(l.p)) : null, L: (() => { const L = levelsNow(); return L ? { up: L.up.map(l => l.k), dn: L.dn.map(l => l.k) } : null; })(), b1h: bars('1h').length, last1h: (bars('1h').slice(-1)[0] || {}).t, now: Date.now() }; };
  window.__u2go = (v, a) => { go(v, a); return document.querySelector('#u2v').innerText.length; };
  window.__u2put = r => { hPut(r); return HDB.cache.length; };
  window.__u2seed = xs => { for (const r of xs) hPut(r); U.known = null; draw(true); return HDB.cache.length; };

  /* ---------- login gate (same Firebase account as Phoenix) ---------- */
  function gate() {
    const C = window.MGCloud && window.MGCloud.state; if (!window.MG_FIREBASE || !C) return; // no cloud config → no gate
    const g = document.createElement('div'); g.id = 'u2gate'; g.innerHTML = `<div class="u-gbox"><div class="u-glogo">Metal <b>Guardian</b></div><div class="t mut" style="margin-bottom:14px">Sirf aap ke liye — login karein</div>
      <input id="u2ge" type="email" autocomplete="username" inputmode="email" placeholder="Email" value="${esc(LS.get('lastEmail', ''))}"><input id="u2gp" type="password" autocomplete="current-password" placeholder="Password">
      <button class="u-btn" id="u2gi">Login</button><button class="u-link" id="u2gf">Password bhool gaye?</button><div class="t" id="u2gm" style="min-height:18px;margin-top:6px"></div></div>`;
    // V43: a device that logged in before opens straight away; the gate appears only if Firebase says 'signed out'
    const trusted = !!LS.get('authUid', ''); let shown = false; const show = () => { if (shown) return; shown = true; document.body.appendChild(g); document.body.classList.add('locked'); };
    if (!trusted) show();
    const msg = (t, c) => { const m = g.querySelector('#u2gm'); m.textContent = t; m.className = 't ' + (c || 'mut'); };
    const ERRS = { 'auth/invalid-credential': 'Email ya password ghalat hai', 'auth/wrong-password': 'Password ghalat hai', 'auth/user-not-found': 'Ye email registered nahi', 'auth/too-many-requests': 'Bohat koshishen — thori der baad', 'auth/network-request-failed': 'Internet nahi mila' };
    const q = id => g.querySelector('#' + id);
    q('u2gi').onclick = async () => { const e = q('u2ge').value.trim(), p = q('u2gp').value; if (!e || !p) return msg('Email aur password dono likhein', 'yl'); if (!C.fb) return msg('Login system load ho raha hai…', 'yl');
      try { msg('…'); await C.fb.auth().signInWithEmailAndPassword(e, p); LS.set('lastEmail', e); } catch (x) { msg('❌ ' + (ERRS[x.code] || x.message), 'dn'); } };
    q('u2gp').addEventListener('keydown', ev => { if (ev.key === 'Enter') q('u2gi').click(); });
    q('u2gf').onclick = async () => { const e = q('u2ge').value.trim(); if (!e || !C.fb) return; try { await C.fb.auth().sendPasswordResetEmail(e); msg('📧 Reset email bhej di — inbox/spam dekhein', 'up'); } catch (x) { msg('❌ ' + (ERRS[x.code] || x.message), 'dn'); } };
    const t0 = Date.now(), tick = setInterval(() => {
      if (C.user) { LS.set('authUid', C.user.uid); open(); return; }
      // offline: this device logged in before and Firebase can't be reached → let the owner in
      if ((C.err || Date.now() - t0 > 12e3) && !C.ready && LS.get('authUid', '')) { open(); return; }
      if (C.ready && !C.user) { if (Date.now() - t0 < 4e3) return; LS.set('authUid', ''); show(); } // really signed out (4 s grace for session restore)
    }, 500);
    function open() { clearInterval(tick); if (shown) g.remove(); document.body.classList.remove('locked'); draw(true); }
  }
  function startUI() {
    shell(); document.body.classList.add('gatewait'); const runGate = () => { document.body.classList.remove('gatewait'); try { gate(); } catch (e) { console.warn('gate', e); } }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', runGate); else setTimeout(runGate, 0); history.replaceState({ u2: 'home' }, ''); draw(true); loadNewsStats(); setInterval(loadNewsStats, 3 * 3600e3); setInterval(loadNewsWeek, 30 * 60e3);
    setInterval(() => { try { const m = mktState(); if (!m.open && m.reopen - Date.now() > 3 * 3600e3 && !document.body.classList.contains('locked') && !U.sheet && LS.get('wkSeen', 0) !== m.reopen && bars('1h').length > 60) { LS.set('wkSeen', m.reopen); openSheet('wk'); } } catch { }
      uTick(); }, 1000);
    // V43: Android throttles hidden-page timers (Health log showed 6–60 min gaps while the native pulse kept running) → the
    // alert work (watchNew, trendWatch, sleep check) also runs from window.__mgPulse, which the service calls every 5 s
    function uTick() { const now = Date.now(); if (now - (U.lastU || 0) < 900) return; U.lastU = now;
      try { beat(); watchNew(); } catch (e) { console.warn('watchNew', e); } if (now - U.lastDraw >= 2000) { U.lastDraw = now; draw(false); }
      if (now - (U.lastTW || 0) >= 30e3) { U.lastTW = now; try { trendWatch(); } catch (e) { console.warn('trendWatch', e); } try { modeWatch(); } catch (e) { console.warn('modeWatch', e); } } }
    { const prev = window.__mgPulse; window.__mgPulse = () => { try { prev && prev(); } catch (e) { } try { uTick(); } catch (e) { } }; }
    window.__mgVoiceResult = t => { t = String(t || '').trim(); if (t) askAI(t); }; window.__mgVoiceErr = m => toast('🎤 ' + esc(m || 'Voice band ho gayi'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(true); });
  }
