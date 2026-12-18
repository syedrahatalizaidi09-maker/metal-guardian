/* Metal Guardian Pro V13 — Signal report.
   Every signal the app recorded (track list) + the robot's server-side log on GitHub:
   how many signals, how many hit the target, how many failed, and for each failure the
   market picture at signal time, so a review can find the missed angle.
   Uses: window.MGT (track.js), window.MGReportIO = { saveFile, shareFile, saveMsg, toast } from app.js. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), T = window.MGT;
  const ROBOT_LOG = 'https://raw.githubusercontent.com/syedrahatalizaidi09-maker/metal-guardian/signal-log/signals.json';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = (x, d = 2) => Number.isFinite(x) ? x.toFixed(d) : '—';
  const dpOf = s => s === 'XAG' ? 3 : 2, nm = s => s === 'XAU' ? 'Gold' : 'Silver';
  const pk = t => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(t));
  const KIND = { sc15: '🟣 Scalp (15m)', big: '🚀 Big move (pullback)', 'robot-big': '🤖 Robot 🚀 Big move (COMEX)', quality: '★ Quality (pin bar)', zone: '⚡ Zone scalp', 'zone-info': 'ℹ Zone — info only (untested)', scalp: 'Scalp (old)', swing: 'Swing plan (old)', 'robot-quality': '🤖 Robot ★ Quality (COMEX)', 'robot-zone': '🤖 Robot ⚡ Zone (COMEX)', 'robot-zone-info': '🤖 Robot ℹ Zone info-only' };
  const RES = { win: ['✅ TARGET', 'good'], loss: ['❌ SL HIT', 'bad'], 'open-timeout': ['⌛ TIME-OUT', ''], expired: ['· no entry', 'muted'], pending: ['⏳ waiting', ''], triggered: ['▶ running', ''] };
  let robot = { list: [], at: 0, err: '' };

  async function loadRobot(force) {
    if (!force && Date.now() - robot.at < 10 * 60e3) return;
    try {
      const r = await fetch(ROBOT_LOG + '?ts=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 404 ? 'robot log abhi bana nahi (pehla signal aane par banega)' : 'HTTP ' + r.status);
      const j = await r.json(); robot = { list: j.signals || [], at: Date.now(), err: '' };
    } catch (e) { robot = { list: robot.list, at: Date.now(), err: e.message }; }
  }

  function filtered() {
    const sym = $('rpSym').value, days = +$('rpRange').value, kind = $('rpKind').value, PK = 5 * 3600e3;
    const since = days ? Math.floor((Date.now() + PK) / 864e5) * 864e5 - PK - (days - 1) * 864e5 : 0;
    let all = T.list().concat(robot.list);
    all = all.filter(r => r.t >= since && (sym === 'ALL' || r.sym === sym));
    if (kind === 'TESTED') all = all.filter(r => ['quality', 'zone', 'big', 'sc15', 'robot-quality', 'robot-zone', 'robot-big'].includes(r.kind));
    else if (kind === 'robot') all = all.filter(r => /^robot/.test(r.kind));
    else if (kind === 'zone-info') all = all.filter(r => /zone-info$/.test(r.kind));
    else if (kind !== 'ALL') all = all.filter(r => (r.kind || 'swing') === kind);
    return all.sort((a, b) => b.t - a.t);
  }

  function summarize(arr) {
    const done = arr.filter(T.isDone), wins = done.filter(T.isWin), loss = done.filter(r => !T.isWin(r));
    const avg = (a, k) => { const v = a.map(r => r[k]).filter(Number.isFinite); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
    return { n: arr.length, done: done.length, win: wins.length, loss: loss.length, hitTP: arr.filter(r => r.status === 'win').length, hitSL: arr.filter(r => r.status === 'loss').length,
      timeout: arr.filter(r => r.status === 'open-timeout').length, noEntry: arr.filter(r => r.status === 'expired').length, open: arr.filter(r => r.status === 'pending' || r.status === 'triggered').length,
      rate: done.length ? wins.length / done.length : null, netR: done.reduce((s, r) => s + (Number.isFinite(r.R) ? r.R : 0), 0),
      bestL: avg(loss, 'best'), minsW: avg(wins, 'mins'), minsL: avg(loss, 'mins'), lossList: loss };
  }

  /* Automatic "where did it go wrong" — counts only, no guessing. */
  function lessons(lossList, allDone) {
    const out = [], n = lossList.length; if (!n) return out;
    const pct = x => Math.round(x / n * 100) + '%';
    const nearTP = lossList.filter(r => Number.isFinite(r.best) && r.t1 && r.best >= 0.5 * Math.abs(r.t1 - r.entry)).length;
    if (nearTP) out.push(`${nearTP}/${n} (${pct(nearTP)}) haari trades pehle target ke aadhe raste tak gayi thin, phir SL laga → aadha target par 50% book / SL entry par laane ka rule test karna chahiye.`);
    const fast = lossList.filter(r => Number.isFinite(r.mins) && r.mins <= 10).length;
    if (fast) out.push(`${fast}/${n} (${pct(fast)}) SL 10 min ke andar laga → entry jaldi ho rahi hai ya SL tight hai.`);
    const same = lossList.filter(r => r.sameBar).length;
    if (same) out.push(`${same} trades me TP aur SL ek hi 5-min candle me lage (hum inhe LOSS ginte hain — asal result mumkin hai behtar ho).`);
    const counter = lossList.filter(r => r.ctx && r.ctx.trend1h && ((r.side === 'BUY') !== (r.ctx.trend1h === 'UP'))).length;
    if (counter) out.push(`${counter}/${n} (${pct(counter)}) haari trades 1h trend ke KHILAF thin.`);
    const news = lossList.filter(r => r.ctx && r.ctx.news30).length;
    if (news) out.push(`${news}/${n} (${pct(news)}) haari trades bari US news ke 30 min ke andar thin.`);
    const by = k => { const m = {}; for (const r of lossList) { const v = r.ctx && r.ctx[k]; if (v) m[v] = (m[v] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const sess = by('session'); if (sess.length) out.push('Haari trades session wise: ' + sess.map(([k, v]) => `${k} ${v}`).join(' · '));
    const reg = by('regime'); if (reg.length) out.push('Haari trades market mood wise: ' + reg.map(([k, v]) => `${k} ${v}`).join(' · '));
    if (allDone < 20) out.push(`⚠ Sirf ${allDone} mukammal signals — ye ginti abhi chhoti hai, is se pakka natija na nikalein (kam az kam 30–50 chahiye).`);
    return out;
  }

  function card(title, s) {
    const rate = s.rate === null ? '—' : Math.round(s.rate * 100) + '%';
    return `<div class="panel" style="margin:8px 0"><h3 style="margin:0 0 6px">${esc(title)}</h3><div class="levels">
      <div><span>Signals</span><b>${s.n}</b></div><div><span>Target hit</span><b class="good">${s.hitTP}</b></div><div><span>SL hit (fail)</span><b class="bad">${s.hitSL}</b></div>
      <div><span>Time-out</span><b>${s.timeout}</b></div><div><span>No entry</span><b>${s.noEntry}</b></div><div><span>Abhi chal rahe</span><b>${s.open}</b></div>
      <div><span>Success rate</span><b>${rate} <small class="muted">(${s.win}/${s.done})</small></b></div><div><span>Net result</span><b class="${s.netR >= 0 ? 'good' : 'bad'}">${s.netR >= 0 ? '+' : ''}${f(s.netR, 1)}R</b></div>
      <div><span>Avg time to target</span><b>${s.minsW === null ? '—' : Math.round(s.minsW) + ' min'}</b></div></div></div>`;
  }

  function rowHTML(r) {
    const dp = dpOf(r.sym), [lab, cls] = RES[r.status] || [r.status, ''], c = r.ctx || {};
    const ctx = [c.session && 'session ' + c.session, c.regime, c.trend1h && '1h ' + c.trend1h, c.news30 && '📰 ' + c.news30].filter(Boolean).map(esc).join(' · ');
    const mv = Number.isFinite(r.best) ? ` · best +${f(r.best, dp)} / worst −${f(r.worst || 0, dp)}` : '';
    return `<div class="rprow" style="border-bottom:1px solid #ffffff14;padding:7px 0"><b class="${r.side === 'BUY' ? 'good' : 'bad'}">${r.side === 'BUY' ? '▲' : '▼'} ${nm(r.sym)} ${esc(r.side)}</b> · <small>${esc(KIND[r.kind || 'swing'] || r.kind)}${r.setup ? ' · ' + esc(r.setup) : ''}</small> <b class="${cls}" style="float:right">${lab}</b>
      <br><small class="muted">${pk(r.t)} PKT · entry ${f(r.entry, dp)} · SL ${f(r.stop, dp)} · TP ${f(r.t1, dp)}${r.t2 ? ' / ' + f(r.t2, dp) : ''}${Number.isFinite(r.mins) ? ' · ' + r.mins + ' min' : ''}${mv}${r.hitT2 ? ' · TP2 ✓' : ''}</small>
      ${ctx ? `<br><small class="muted">${ctx}</small>` : ''}${r.why ? `<br><small class="muted">Info only: ${esc(r.why)}</small>` : ''}</div>`;
  }

  function render() {
    if (!$('rpSum')) return;
    const arr = filtered(), groups = {};
    for (const r of arr) { const k = `${r.sym}|${r.kind || 'swing'}`; (groups[k] = groups[k] || []).push(r); }
    const order = ['sc15', 'big', 'zone', 'quality', 'robot-big', 'robot-quality', 'robot-zone', 'zone-info', 'robot-zone-info', 'scalp', 'swing'];
    const keys = Object.keys(groups).sort((a, b) => a.split('|')[0].localeCompare(b.split('|')[0]) || order.indexOf(a.split('|')[1]) - order.indexOf(b.split('|')[1]));
    const tot = summarize(arr.filter(r => !/info$/.test(r.kind)));
    let h = card('Total (info-only chhor kar · app aur robot dono — ek hi signal dono me aa sakta hai)', tot);
    for (const k of keys) { const [sym, kind] = k.split('|'); h += card(`${nm(sym)} — ${KIND[kind] || kind}`, summarize(groups[k])); }
    $('rpSum').innerHTML = arr.length ? h : '<p class="hint">Is range me koi signal record nahi hua. (App jab khuli/chal rahi ho tab hi signals yahan record hote hain; robot ke signals neeche.)</p>';
    const ls = lessons(tot.lossList, tot.done);
    $('rpLessons').innerHTML = ls.length ? '<ul class="reasons">' + ls.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : '<p class="hint">Abhi koi haari trade nahi — ya data kam hai.</p>';
    $('rpList').innerHTML = arr.slice(0, 150).map(rowHTML).join('') + (arr.length > 150 ? `<p class="hint">+${arr.length - 150} aur — poori list "Download report" me.</p>` : '');
    $('rpRobotInfo').textContent = robot.err ? 'Robot log: ' + robot.err : robot.at ? `Robot log: ${robot.list.length} signals (GitHub, updated ${pk(robot.at)})` : 'Robot log load ho raha hai…';
  }

  function reportFile() {
    const arr = filtered(), tot = summarize(arr.filter(r => !/info$/.test(r.kind)));
    const groups = {}; for (const r of arr) { const k = `${nm(r.sym)} ${r.kind || 'swing'}`; (groups[k] = groups[k] || []).push(r); }
    const sum = Object.fromEntries(Object.entries(groups).map(([k, v]) => { const s = summarize(v); delete s.lossList; return [k, s]; }));
    delete tot.lossList;
    return { app: 'MetalGuardian Pro', report: 'signals', version: '13.0', madePKT: pk(Date.now()), filter: { metal: $('rpSym').value, days: $('rpRange').value, kind: $('rpKind').value }, total: tot, groups: sum, lessons: lessons(summarize(arr.filter(r => !/info$/.test(r.kind))).lossList, tot.done), signals: arr };
  }
  function summaryText() {
    const x = reportFile(), t = x.total, r = t.rate === null ? '—' : Math.round(t.rate * 100) + '%';
    return [`Metal Guardian signal report (${x.madePKT} PKT)`, `Signals ${t.n} · target ${t.hitTP} · SL ${t.hitSL} · time-out ${t.timeout} · no entry ${t.noEntry} · open ${t.open}`, `Success ${r} · net ${f(t.netR, 1)}R`,
      ...Object.entries(x.groups).map(([k, s]) => `${k}: ${s.n} signals, ${s.hitTP} target, ${s.hitSL} SL, ${s.rate === null ? '—' : Math.round(s.rate * 100) + '%'}`), ...x.lessons].join('\n');
  }

  function init() {
    if (!$('rpSum')) return;
    ['rpSym', 'rpRange', 'rpKind'].forEach(id => $(id).addEventListener('change', render));
    const IO = () => window.MGReportIO;
    const name = () => `MetalGuardian_signals_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }).replace(/-/g, '')}.json`;
    $('rpSave').addEventListener('click', () => { const n = name(); $('rpInfo').textContent = IO().saveMsg(IO().saveFile(n, 'application/json', JSON.stringify(reportFile(), null, 1)), n); });
    $('rpShare').addEventListener('click', () => { const n = name(), r = IO().shareFile(n, 'application/json', JSON.stringify(reportFile(), null, 1)); $('rpInfo').textContent = r === 'NOSHARE' ? 'Share sirf Android app me hai — Download use karein.' : r.startsWith('ERR') ? '❌ ' + r.slice(4) : '📤 Share khul gaya.'; });
    $('rpCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(summaryText()); $('rpInfo').textContent = '✅ Summary copy ho gayi — chat me paste karein.'; } catch { $('rpInfo').textContent = summaryText(); } });
    $('rpRefresh').addEventListener('click', async () => { await loadRobot(true); render(); });
    document.querySelectorAll('[data-view="report"]').forEach(b => b.addEventListener('click', async () => { render(); await loadRobot(false); render(); }));
  }
  window.MGReport = { render, init, loadRobot };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
