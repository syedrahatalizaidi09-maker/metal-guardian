/* Metal Guardian Pro V5 — Canvas chart: candles, EMA/VWAP/Supertrend, S/R zones, projection cone,
   plan levels, buy/sell volume split and RSI/CVD sub-pane with crosshair. */
(function (root) {
  'use strict';
  const C = { grid: '#1c2c3f', text: '#8ba3b8', bull: '#3fcf9b', bear: '#ef6f82', ema21: '#e9c27a', ema50: '#78aef4', vwap: '#c58cf2', stUp: 'rgba(63,207,155,.75)', stDn: 'rgba(239,111,130,.75)', sup: 'rgba(63,207,155,.10)', res: 'rgba(239,111,130,.10)', cone: 'rgba(233,194,122,.13)', coneLine: '#e9c27a' };
  const pk = (t, withDate) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', ...(withDate ? { day: '2-digit', month: 'short' } : {}), hour12: false }).format(new Date(t));

  function Chart(canvas, tip) {
    this.cv = canvas; this.tip = tip; this.view = null; this.sub = 'rsi'; this.count = 110;
    canvas.addEventListener('mousemove', e => this.hover(e)); canvas.addEventListener('mouseleave', () => { this.mouse = null; this.draw(); tip.style.display = 'none'; });
    canvas.addEventListener('touchmove', e => { const t = e.touches[0]; this.hover({ clientX: t.clientX, clientY: t.clientY }); }, { passive: true });
    canvas.addEventListener('touchend', () => { setTimeout(() => { this.mouse = null; this.draw(); tip.style.display = 'none'; }, 1500); });
  }
  Chart.prototype.set = function (S, a, opts = {}) { this.S = S; this.a = a; this.opts = opts; this.draw(); };
  Chart.prototype.draw = function () {
    const cv = this.cv, S = this.S, dpr = window.devicePixelRatio || 1, W = Math.max(320, cv.parentElement.clientWidth), H = cv.parentElement.clientHeight || 460;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (!S || S.bars.length < 30) return;
    const n = S.bars.length, cnt = Math.min(this.count, n), start = n - cnt, future = this.opts.cone ? Math.max(6, Math.round(cnt * 0.14)) : 2;
    const L = 8, R = 70, T = 10, mainH = H * 0.64, volH = H * 0.11, subT = T + mainH + volH + 14, subH = H - subT - 22;
    const slots = cnt + future, sw = (W - L - R) / slots, X = k => L + (k - start + 0.5) * sw;
    const dp = this.a ? this.a.dp : 2;
    let lo = Infinity, hi = -Infinity; for (let i = start; i < n; i++) { lo = Math.min(lo, S.l[i]); hi = Math.max(hi, S.h[i]); }
    const cone = this.opts.cone && this.a && this.a.proj ? this.a.proj.horizons.find(h => h.T === this.opts.coneMin) || this.a.proj.horizons[2] : null;
    if (cone) { lo = Math.min(lo, cone.lo68); hi = Math.max(hi, cone.hi68); }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad; const Y = v => T + (hi - v) / (hi - lo) * mainH;
    this.geo = { start, n, sw, L, X, Y, W, H, T, mainH, lo, hi, dp };
    // grid
    g.font = '10.5px Inter, ui-sans-serif, Arial'; g.textBaseline = 'middle';
    for (let k = 0; k <= 6; k++) { const v = lo + (hi - lo) * k / 6, y = Y(v); g.strokeStyle = C.grid; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.fillStyle = C.text; g.fillText(v.toFixed(dp), W - R + 6, y); }
    // zones
    if (this.a && this.a.zones) for (const [arr, col] of [[this.a.zones.support, C.sup], [this.a.zones.resistance, C.res]]) for (const z of arr) {
      const y1 = Y(z.hi), y2 = Y(z.lo); if (y2 < T || y1 > T + mainH) continue; g.fillStyle = col; g.fillRect(L, y1, W - R - L, Math.max(2, y2 - y1));
      g.fillStyle = col === C.sup ? C.bull : C.bear; g.globalAlpha = .85; g.fillText('★'.repeat(z.stars), L + 4, (y1 + y2) / 2); g.globalAlpha = 1;
    }
    // overlays
    const line = (arr, col, w = 1.4, dash) => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); let st = false; for (let i = start; i < n; i++) { const v = arr[i]; if (!Number.isFinite(v)) { st = false; continue; } st ? g.lineTo(X(i), Y(v)) : (g.moveTo(X(i), Y(v)), st = true); } g.stroke(); g.setLineDash([]); };
    line(S.ema21, C.ema21); line(S.ema50, C.ema50); line(S.vwap.vwap, C.vwap, 1.2, [4, 3]);
    for (let i = start; i < n; i++) { const v = S.st.line[i]; if (!Number.isFinite(v)) continue; g.fillStyle = S.st.dir[i] > 0 ? C.stUp : C.stDn; g.fillRect(X(i) - 1, Y(v) - 1, 2, 2); }
    // candles
    const cw = Math.max(1.5, sw * 0.62);
    for (let i = start; i < n; i++) {
      const up = S.c[i] >= S.o[i], col = up ? C.bull : C.bear, x = X(i); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, Y(S.h[i])); g.lineTo(x, Y(S.l[i])); g.stroke();
      const y = Math.min(Y(S.o[i]), Y(S.c[i])), h = Math.max(1, Math.abs(Y(S.o[i]) - Y(S.c[i])));
      if (S.bars[i].closed === false) { g.globalAlpha = .55; } g.fillRect(x - cw / 2, y, cw, h); g.globalAlpha = 1;
    }
    // projection cone
    if (cone) {
      const x0 = X(n - 1), x1 = X(n - 1 + future), p0 = S.c[n - 1];
      g.fillStyle = C.cone; g.beginPath(); g.moveTo(x0, Y(p0)); g.lineTo(x1, Y(cone.hi68)); g.lineTo(x1, Y(cone.lo68)); g.closePath(); g.fill();
      g.strokeStyle = C.coneLine; g.setLineDash([5, 4]); g.lineWidth = 1.3; g.beginPath(); g.moveTo(x0, Y(p0)); g.lineTo(x1, Y(cone.center)); g.stroke(); g.setLineDash([]);
      g.fillStyle = C.coneLine; g.fillText(`${cone.T}m`, x1 - 18, Y(cone.hi68) - 8);
    }
    // plan levels
    const plan = this.a && this.a.plan;
    if (plan && plan.entry && this.opts.plan) for (const [v, lab, col] of [[plan.entry, 'ENTRY', '#e9c27a'], [plan.stop, 'SL', C.bear], [plan.t1, 'T1', C.bull], [plan.t2, 'T2', C.bull]]) {
      if (!Number.isFinite(v) || v < lo || v > hi) continue; const y = Y(v); g.strokeStyle = col; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = col; g.fillRect(W - R, y - 8, R - 2, 16); g.fillStyle = '#07111d'; g.fillText(lab + ' ' + v.toFixed(dp), W - R + 3, y);
    }
    // last price tag
    const lp = S.c[n - 1], ly = Y(lp); g.fillStyle = lp >= S.o[n - 1] ? C.bull : C.bear; g.fillRect(W - R, ly - 9, R - 2, 18); g.fillStyle = '#04101a'; g.font = 'bold 11px Inter, Arial'; g.fillText(lp.toFixed(dp), W - R + 4, ly); g.font = '10.5px Inter, Arial';
    // volume pane
    const vT = T + mainH + 4; let vmax = 0; for (let i = start; i < n; i++) vmax = Math.max(vmax, S.v[i]);
    if (vmax > 0) for (let i = start; i < n; i++) {
      const x = X(i), h = S.v[i] / vmax * volH; if (S.hasFlow) { const bh = h * Math.max(0, Math.min(1, S.bars[i].tb / S.v[i])); g.fillStyle = 'rgba(63,207,155,.55)'; g.fillRect(x - cw / 2, vT + volH - bh, cw, bh); g.fillStyle = 'rgba(239,111,130,.55)'; g.fillRect(x - cw / 2, vT + volH - h, cw, h - bh); }
      else { g.fillStyle = S.c[i] >= S.o[i] ? 'rgba(63,207,155,.4)' : 'rgba(239,111,130,.4)'; g.fillRect(x - cw / 2, vT + volH - h, cw, h); }
    } else { g.fillStyle = C.text; g.fillText('No exchange volume from this source', L + 6, vT + volH / 2); }
    // sub pane
    g.strokeStyle = C.grid; g.strokeRect(L, subT, W - R - L, subH);
    const subSeries = this.sub === 'cvd' && S.hasFlow ? S.cvd : this.sub === 'macd' ? S.macd.hist : S.rsi;
    let smin = Infinity, smax = -Infinity; for (let i = start; i < n; i++) { const v = subSeries[i]; if (Number.isFinite(v)) { smin = Math.min(smin, v); smax = Math.max(smax, v); } }
    if (this.sub === 'rsi') { smin = 0; smax = 100; }
    if (this.sub === 'macd') { const m = Math.max(Math.abs(smin), Math.abs(smax)); smin = -m; smax = m; }
    const SY = v => subT + (smax - v) / ((smax - smin) || 1) * subH;
    if (this.sub === 'rsi') for (const lv of [30, 50, 70]) { g.strokeStyle = lv === 50 ? C.grid : '#2b4058'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(L, SY(lv)); g.lineTo(W - R, SY(lv)); g.stroke(); g.setLineDash([]); g.fillStyle = C.text; g.fillText(lv, W - R + 6, SY(lv)); }
    if (this.sub === 'macd') { for (let i = start; i < n; i++) { const v = subSeries[i]; if (!Number.isFinite(v)) continue; g.fillStyle = v >= 0 ? 'rgba(63,207,155,.7)' : 'rgba(239,111,130,.7)'; const y0 = SY(0), y = SY(v); g.fillRect(X(i) - cw / 2, Math.min(y, y0), cw, Math.abs(y - y0)); } }
    else { g.strokeStyle = this.sub === 'cvd' ? '#5fd3e8' : '#d9b46a'; g.lineWidth = 1.4; g.beginPath(); let st = false; for (let i = start; i < n; i++) { const v = subSeries[i]; if (!Number.isFinite(v)) continue; st ? g.lineTo(X(i), SY(v)) : (g.moveTo(X(i), SY(v)), st = true); } g.stroke(); }
    g.fillStyle = C.text; g.fillText(this.sub === 'cvd' ? (S.hasFlow ? 'CVD (taker buy − sell)' : 'CVD needs exchange flow') : this.sub === 'macd' ? 'MACD histogram' : 'RSI 14', L + 6, subT + 10);
    // time axis (PKT)
    const big = S.tf === '4h' || S.tf === '1h'; for (let k = 0; k < 6; k++) { const i = start + Math.floor(k * (cnt - 1) / 5); g.fillStyle = C.text; g.textAlign = 'center'; g.fillText(pk(S.bars[i].t, big), X(i), H - 9); g.textAlign = 'left'; }
    // crosshair
    if (this.mouse) {
      const { x, y } = this.mouse, i = Math.round((x - L) / sw - 0.5) + start;
      if (i >= start && i < n) {
        g.strokeStyle = 'rgba(200,220,240,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(i), T); g.lineTo(X(i), H - 20); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.setLineDash([]);
        if (y > T && y < T + mainH) { const v = hi - (y - T) / mainH * (hi - lo); g.fillStyle = '#2b4058'; g.fillRect(W - R, y - 8, R - 2, 16); g.fillStyle = '#e6eef6'; g.fillText(v.toFixed(dp), W - R + 4, y); }
        const b = S.bars[i], fl = b.hasFlow && b.v ? ` · buy ${(100 * b.tb / b.v).toFixed(0)}%` : '';
        this.tip.style.display = 'block'; this.tip.innerHTML = `<b>${pk(b.t, true)} PKT</b> O ${b.o.toFixed(dp)} H ${b.h.toFixed(dp)} L ${b.l.toFixed(dp)} C ${b.c.toFixed(dp)}<br>Vol ${b.v ? b.v.toFixed(1) : '—'}${fl} · RSI ${Number.isFinite(S.rsi[i]) ? S.rsi[i].toFixed(1) : '—'}`;
      }
    }
  };
  Chart.prototype.hover = function (e) { const r = this.cv.getBoundingClientRect(); this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; this.draw(); };
  root.MGChart = Chart;
})(window);
