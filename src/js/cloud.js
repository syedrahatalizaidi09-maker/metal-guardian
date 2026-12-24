/* Metal Guardian Pro V13 — ☁ Account: one email + password, same data on phone, tablet and computer.
   Firebase Auth (email/password) + Firestore (free Spark plan). Every mg5_ key in localStorage is mirrored to
   users/{uid}/kv/{key} = { v: "<json string>", at: <ms>, dev: "<device id>" }.
   - API keys and device-only settings are NOT synced (stay on each device).
   - Lists (signals, trades, alerts, chat) are MERGED, never overwritten; single values: newest wins.
   - Important keys (open trade, journal, AI chat) sync within ~3 s; the rest every 2 min (stays inside the free quota). */
(function () {
  'use strict';
  const CFG = window.MG_FIREBASE, $ = id => document.getElementById(id), P = 'mg5_';
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const NOSYNC = /^(aiKey|tdKey|fhKey|aiModel|prov|c_.*|calLast|wake|sound|voice|autoRefresh|adv|__.*)$/;
  const FAST = /^(mytrade|closedTr|mytrades|journal|aiHist|pmex|pmMode|oz_XAU|oz_XAG|closedP|accPkr|riskPct|usdPkr|maxTrades|maxLoss)$/;
  const RELOAD = /^(mytrade|closedTr|mytrades|journal|aiHist|pmex|pmMode|oz_XAU|oz_XAG|accPkr|riskPct|usdPkr)$/;
  const raw = { get: Storage.prototype.getItem, set: Storage.prototype.setItem, del: Storage.prototype.removeItem };
  const ls = { get: k => raw.get.call(localStorage, k), set: (k, v) => raw.set.call(localStorage, k, v) };
  const meta = () => { try { return JSON.parse(ls.get(P + '__ts') || '{}'); } catch { return {}; } };
  const setMeta = m => ls.set(P + '__ts', JSON.stringify(m));
  let dev = ls.get(P + '__dev'); if (!dev) { dev = Math.random().toString(36).slice(2, 10); ls.set(P + '__dev', dev); }
  const st = { user: null, db: null, fb: null, dirty: new Set(), fastT: 0, slowT: 0, last: 0, err: '', ready: false, unsub: null, reloadT: 0 };
  const syncable = k => k.startsWith(P) && !NOSYNC.test(k.slice(P.length));

  /* ---- 1. watch every write to localStorage (whole app, all modules) ---- */
  Storage.prototype.setItem = function (k, v) {
    const old = this === localStorage ? raw.get.call(this, k) : null;
    raw.set.call(this, k, v);
    if (this === localStorage && syncable(String(k)) && old !== String(v)) mark(String(k).slice(P.length));
  };
  Storage.prototype.removeItem = function (k) {
    raw.del.call(this, k);
    if (this === localStorage && syncable(String(k))) mark(String(k).slice(P.length));
  };
  function mark(key) {
    const m = meta(); m[key] = Date.now(); setMeta(m);
    if (!st.user) return; st.dirty.add(key);
    if (FAST.test(key)) { clearTimeout(st.fastT); st.fastT = setTimeout(flush, 3000); }
    else if (!st.slowT) st.slowT = setTimeout(flush, 120e3);
  }

  /* ---- 2. merge rules ---- */
  const idOf = x => x && typeof x === 'object' ? (x.id ?? `${x.t ?? x.at ?? ''}|${x.sym ?? ''}|${x.side ?? ''}|${x.title ?? x.type ?? x.text ?? ''}`) : JSON.stringify(x);
  const richer = (a, b) => (Object.keys(b || {}).length > Object.keys(a || {}).length ? b : a);
  const tOf = x => (x && typeof x === 'object' ? (x.t ?? x.at ?? x.time ?? 0) : 0);
  function merge(localStr, remoteStr, localAt, remoteAt) {
    if (localStr === null || localStr === undefined) return remoteStr;
    if (remoteStr === null || remoteStr === undefined) return localStr;
    let a, b; try { a = JSON.parse(localStr); b = JSON.parse(remoteStr); } catch { return remoteAt >= localAt ? remoteStr : localStr; }
    if (Array.isArray(a) && Array.isArray(b)) {
      const m = new Map(); for (const x of a) m.set(idOf(x), x);
      for (const x of b) { const k = idOf(x); m.set(k, m.has(k) ? (remoteAt >= localAt ? richer(m.get(k), x) : richer(x, m.get(k))) : x); }
      const out = [...m.values()]; if (out.some(x => tOf(x))) out.sort((p, q) => tOf(p) - tOf(q));
      const cap = Math.max(a.length, b.length, 50) + 50; return JSON.stringify(out.slice(-cap));
    }
    return remoteAt >= localAt ? remoteStr : localStr;
  }

  /* ---- 3. Firebase ---- */
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = SDK + src; s.onload = ok; s.onerror = () => no(new Error('Firebase load nahi hua (internet?)')); document.head.appendChild(s); });
  async function boot() {
    if (!CFG) { ui(); return; }
    try {
      await load('firebase-app-compat.js'); await load('firebase-auth-compat.js'); await load('firebase-firestore-compat.js');
      const fb = st.fb = window.firebase; fb.initializeApp(CFG);
      st.db = fb.firestore(); try { st.db.settings({ experimentalAutoDetectLongPolling: true, merge: true }); } catch { }
      await fb.auth().setPersistence(fb.auth.Auth.Persistence.LOCAL);
      fb.auth().onAuthStateChanged(u => { st.user = u; st.ready = true; if (u) start(); else stop(); ui(); });
    } catch (e) { st.err = e.message; ui(); }
  }
  const col = () => st.db.collection('users').doc(st.user.uid).collection('kv');
  async function start() {
    try {
      st.err = ''; const snap = await col().get(), m = meta(), remote = {}, writes = []; let changedImportant = false;
      snap.forEach(d => { remote[d.id] = d.data(); });
      const keys = new Set(Object.keys(remote));
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (syncable(k)) keys.add(k.slice(P.length)); }
      for (const key of keys) {
        const r = remote[key], loc = ls.get(P + key), la = m[key] || 0;
        const merged = merge(loc, r ? r.v : null, la, r ? r.at : 0);
        if (merged !== null && merged !== loc) { ls.set(P + key, merged); m[key] = Date.now(); if (RELOAD.test(key)) changedImportant = true; }
        if (merged !== null && (!r || merged !== r.v)) writes.push(key);
      }
      setMeta(m); writes.forEach(k => st.dirty.add(k)); await flush();
      listen();
      const flag = 'mg5_cloudFirst_' + st.user.uid;
      if (changedImportant && !sessionStorage.getItem(flag)) { sessionStorage.setItem(flag, '1'); location.reload(); return; }
      sessionStorage.setItem(flag, '1');
    } catch (e) { st.err = e.message; }
    ui();
  }
  function listen() {
    if (st.unsub) st.unsub();
    st.unsub = col().onSnapshot(qs => {
      let important = false; const m = meta();
      qs.docChanges().forEach(ch => {
        if (ch.type === 'removed') return; const d = ch.doc.data(), key = ch.doc.id;
        if (!d || d.dev === dev || !syncable(P + key)) return;
        const loc = ls.get(P + key), merged = merge(loc, d.v, m[key] || 0, d.at);
        if (merged !== loc) { ls.set(P + key, merged); m[key] = d.at; if (RELOAD.test(key)) important = true; }
        if (merged !== d.v) st.dirty.add(key);
      });
      setMeta(m); st.last = Date.now(); ui();
      if (important) softReload();
    }, e => { st.err = e.message; ui(); });
  }
  /* another device changed the open trade / journal / chat → refresh this screen (not while typing) */
  function softReload() {
    clearTimeout(st.reloadT);
    st.reloadT = setTimeout(function go() {
      const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && !document.hidden) { st.reloadT = setTimeout(go, 5000); return; }
      location.reload();
    }, 2500);
  }
  async function flush() {
    clearTimeout(st.fastT); clearTimeout(st.slowT); st.slowT = 0;
    if (!st.user || !st.dirty.size) return;
    const keys = [...st.dirty]; st.dirty.clear();
    try {
      const b = st.db.batch(), m = meta(); let n = 0;
      for (const key of keys) {
        const v = ls.get(P + key), ref = col().doc(key);
        if (v === null) { b.delete(ref); n++; continue; }
        if (v.length > 900000) { st.err = `${key} bohat bara hai (${Math.round(v.length / 1024)} KB) — sync skip`; continue; }
        b.set(ref, { v, at: m[key] || Date.now(), dev }); n++;
      }
      if (n) await b.commit(); st.last = Date.now(); st.err = '';
    } catch (e) { keys.forEach(k => st.dirty.add(k)); st.err = e.message; st.slowT = setTimeout(flush, 60e3); }
    ui();
  }
  function stop() { if (st.unsub) { st.unsub(); st.unsub = null; } }
  window.addEventListener('pagehide', () => { if (st.dirty.size) flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && st.dirty.size) flush(); });

  /* ---- 4. Account panel ---- */
  const pk = t => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(t));
  const ERR = { 'auth/invalid-credential': 'Email ya password ghalat hai', 'auth/wrong-password': 'Password ghalat hai', 'auth/user-not-found': 'Ye email registered nahi', 'auth/email-already-in-use': 'Is email se account pehle se bana hai — Login karein', 'auth/weak-password': 'Password kam az kam 6 characters', 'auth/invalid-email': 'Email sahi likhein', 'auth/network-request-failed': 'Internet nahi mil raha', 'auth/too-many-requests': 'Bohat koshishen — thori der baad', 'auth/operation-not-allowed': 'Naya account band hai (sirf maalik ka account)' };
  const say = (t, cls = '') => { const el = $('acMsg'); if (el) { el.textContent = t; el.className = 'hint ' + cls; } };
  function ui() {
    const box = $('acBox'); if (!box) return;
    if (!CFG) { box.innerHTML = '<p class="hint">☁ Cloud login abhi setup nahi hua (Firebase config pending). Tab tak data sirf is device par hai.</p>'; return; }
    if (st.err && !st.ready) { box.innerHTML = `<p class="hint bad">☁ ${st.err}</p>`; return; }
    if (!st.ready) { box.innerHTML = '<p class="hint">☁ Connect ho raha hai…</p>'; return; }
    if (st.user) {
      box.innerHTML = `<div class="levels one"><div><span>Logged in</span><b class="good">${String(st.user.email).replace(/[<>&]/g, '')}</b></div><div><span>Last sync</span><b>${st.last ? pk(st.last) + ' PKT' : '—'}${st.dirty.size ? ` · ${st.dirty.size} baqi` : ' ✓'}</b></div></div>
        ${st.err ? `<p class="hint bad">⚠ ${st.err.replace(/[<>&]/g, '')}</p>` : ''}<div class="row"><button class="btn gold" id="acSync">⟳ Sync now</button><button class="btn ghost" id="acOut">Logout</button></div><p class="hint" id="acMsg">Isi email/password se tablet aur computer par login karein — trade, signals, journal aur AI chat har jagah same.</p>`;
      $('acSync').onclick = async () => { const m = meta(); Object.keys(m).forEach(k => st.dirty.add(k)); await flush(); say('✅ Sync ho gaya', 'good'); };
      $('acOut').onclick = async () => { await flush(); await st.fb.auth().signOut(); };
      return;
    }
    box.innerHTML = `<div class="form one"><label>Email<input id="acEmail" type="email" autocomplete="username" inputmode="email"></label><label>Password<input id="acPass" type="password" autocomplete="current-password"></label></div>
      <div class="row"><button class="btn gold" id="acIn">Login</button><button class="btn ghost" id="acNew">New account</button><button class="btn ghost" id="acForgot">Forgot password</button></div><p class="hint" id="acMsg">Login ke baad is device ka data cloud se mil jayega aur har device par same rahega.</p>`;
    const cred = () => [$('acEmail').value.trim(), $('acPass').value];
    const run = async (fn, okMsg) => { try { say('…'); await fn(); if (okMsg) say(okMsg, 'good'); } catch (e) { say('❌ ' + (ERR[e.code] || e.message), 'bad'); } };
    $('acIn').onclick = () => run(() => st.fb.auth().signInWithEmailAndPassword(...cred()));
    $('acNew').onclick = () => run(() => st.fb.auth().createUserWithEmailAndPassword(...cred()), '✅ Account ban gaya');
    $('acForgot').onclick = () => run(() => st.fb.auth().sendPasswordResetEmail(cred()[0]), '📧 Password reset email bhej di — inbox/spam dekhein');
  }
  window.MGCloud = { flush, state: st, merge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
