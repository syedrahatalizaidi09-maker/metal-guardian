/* Metal Guardian Pro V5 — Market data providers (all browser-side, no backend needed).
   1) Binance USDⓈ-M TradFi perpetuals XAUUSDT / XAGUSDT — keyless; real volume, taker buy/sell flow,
      order book, open interest, live WebSocket ticks.
   2) Twelve Data XAU/USD, XAG/USD spot — free API key; candles without volume.
   3) gold-api.com spot reference — keyless; price only. */
(function (root) {
  'use strict';
  const FAPI = 'https://fapi.binance.com', FWS_MARKET = 'wss://fstream.binance.com/market/stream?streams=', FWS_PUBLIC = 'wss://fstream.binance.com/public/stream?streams=';
  const BN = { XAU: 'XAUUSDT', XAG: 'XAGUSDT' }, TD = { XAU: 'XAU/USD', XAG: 'XAG/USD' };
  const BN_TF = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h' };

  async function getJSON(url, ms = 12000) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    finally { clearTimeout(tm); }
  }

  /* Spot market hours (New York time): Sun 18:00 → Fri 17:00, daily break 17:00–18:00 */
  function spotMarketOpen(d = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(d);
    const wd = parts.find(p => p.type === 'weekday').value, h = +parts.find(p => p.type === 'hour').value % 24;
    if (wd === 'Sat') return false; if (wd === 'Sun') return h >= 18; if (wd === 'Fri') return h < 17; return h !== 17;
  }

  /* ---------------- Binance ---------------- */
  const binance = {
    id: 'binance', label: 'Binance XAUUSDT/XAGUSDT perpetual (volume + order flow)',
    async klines(sym, tf, limit = 600) {
      const raw = await getJSON(`${FAPI}/fapi/v1/klines?symbol=${BN[sym]}&interval=${BN_TF[tf]}&limit=${limit}`);
      const now = Date.now();
      return raw.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], tb: +k[9], hasFlow: true, closed: +k[6] < now }));
    },
    async depth(sym) {
      const d = await getJSON(`${FAPI}/fapi/v1/depth?symbol=${BN[sym]}&limit=100`);
      return bookStats(d.bids.map(x => [+x[0], +x[1]]), d.asks.map(x => [+x[0], +x[1]]));
    },
    async extras(sym) {
      const s = BN[sym], out = {};
      const [oi, tk, pi] = await Promise.allSettled([
        getJSON(`${FAPI}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=30`),
        getJSON(`${FAPI}/futures/data/takerlongshortRatio?symbol=${s}&period=5m&limit=12`),
        getJSON(`${FAPI}/fapi/v1/premiumIndex?symbol=${s}`)]);
      if (oi.status === 'fulfilled' && Array.isArray(oi.value)) out.oi = oi.value.map(x => ({ t: +x.timestamp, oi: +x.sumOpenInterest }));
      if (tk.status === 'fulfilled' && Array.isArray(tk.value) && tk.value.length) out.takerRatio = +tk.value[tk.value.length - 1].buySellRatio;
      if (pi.status === 'fulfilled' && pi.value) out.premium = { mark: +pi.value.markPrice, index: +pi.value.indexPrice, funding: +pi.value.lastFundingRate };
      return out;
    },
    async load(sym) {
      const tfs = ['1m', '3m', '5m', '15m', '1h', '4h'], res = await Promise.all(tfs.map(tf => this.klines(sym, tf, tf === '1m' || tf === '3m' ? 500 : 800)));
      const bars = {}; tfs.forEach((tf, i) => bars[tf] = res[i]);
      let book = null, extra = {};
      try { book = await this.depth(sym); } catch (e) { }
      try { extra = await this.extras(sym); } catch (e) { }
      const last = bars['1m'][bars['1m'].length - 1];
      return { bars, book, ...extra, price: last.c, priceTime: Date.now(), source: this.label };
    },
    /* Binance routes USD-M futures WebSockets by path (since 2026): trades & klines live on /market,
       order-book depth on /public. Two sockets, each auto-reconnecting; plus a REST price fallback
       if no trade arrives for 8 s (keeps the price fresh even if a socket is silently blocked). */
    stream(sym, handlers) {
      const s = BN[sym].toLowerCase(); let closed = false, lastTrade = Date.now(), lastStatus = '';
      const status = x => { if (x !== lastStatus) { lastStatus = x; handlers.status && handlers.status(x); } };
      const socks = [];
      const open = (url, onData) => {
        const st = { ws: null, retry: 1000 };
        const go = () => {
          if (closed) return;
          const ws = st.ws = new WebSocket(url);
          ws.onopen = () => { st.retry = 1000; };
          ws.onmessage = m => { let j; try { j = JSON.parse(m.data); } catch { return; } if (j && j.data) onData(j.data); };
          ws.onclose = () => { if (!closed) { status('reconnecting'); setTimeout(go, st.retry = Math.min(st.retry * 2, 30000)); } };
          ws.onerror = () => { try { ws.close(); } catch { } };
        };
        go(); socks.push(st);
      };
      open(FWS_MARKET + `${s}@aggTrade/${s}@kline_1m`, d => {
        if (d.e === 'aggTrade') { lastTrade = Date.now(); status('live'); handlers.trade && handlers.trade({ t: +d.T, p: +d.p, q: +d.q, buy: !d.m }); }
        else if (d.e === 'kline') handlers.kline && handlers.kline({ t: +d.k.t, o: +d.k.o, h: +d.k.h, l: +d.k.l, c: +d.k.c, v: +d.k.v, tb: +d.k.V, hasFlow: true, closed: !!d.k.x });
      });
      open(FWS_PUBLIC + `${s}@depth20@500ms`, d => { if (d.b && d.a) handlers.book && handlers.book(bookStats(d.b.map(x => [+x[0], +x[1]]), d.a.map(x => [+x[0], +x[1]]))); });
      const fb = setInterval(async () => {
        if (closed || Date.now() - lastTrade < 8000) return;
        status('polling');
        try { const j = await getJSON(`${FAPI}/fapi/v1/ticker/price?symbol=${BN[sym]}`, 5000); const p = +j.price; if (p > 0 && handlers.price) handlers.price({ t: +j.time || Date.now(), p }); } catch { }
      }, 3000);
      return { close() { closed = true; clearInterval(fb); for (const st of socks) { try { st.ws.close(); } catch { } } } };
    }
  };
  function bookStats(bids, asks) {
    if (!bids.length || !asks.length) return null;
    const mid = (bids[0][0] + asks[0][0]) / 2, band = mid * 0.003;
    const bidVol = bids.filter(b => b[0] >= mid - band).reduce((s, b) => s + b[1], 0), askVol = asks.filter(a => a[0] <= mid + band).reduce((s, a) => s + a[1], 0);
    const all = bids.concat(asks).map(x => x[1]).sort((a, b) => a - b), med = all[Math.floor(all.length / 2)] || 1;
    const walls = [];
    for (const [p, q] of bids) if (q > 4 * med && p > mid * 0.99) walls.push({ price: p, qty: q, side: 'bid', mult: q / med });
    for (const [p, q] of asks) if (q > 4 * med && p < mid * 1.01) walls.push({ price: p, qty: q, side: 'ask', mult: q / med });
    walls.sort((a, b) => b.mult - a.mult);
    return { mid, spread: asks[0][0] - bids[0][0], bidVol, askVol, imbalance: bidVol + askVol ? (bidVol - askVol) / (bidVol + askVol) : 0, walls: walls.slice(0, 6), time: Date.now() };
  }

  /* ---------------- Twelve Data ---------------- */
  const twelve = {
    id: 'twelve', label: 'Twelve Data spot (no exchange volume)',
    async load(sym, key) {
      if (!key) throw new Error('Twelve Data key missing');
      const j = await getJSON(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(TD[sym])}&interval=5min&outputsize=5000&timezone=UTC&order=ASC&apikey=${encodeURIComponent(key)}`, 20000);
      if (j.status === 'error' || !Array.isArray(j.values)) throw new Error(j.message || 'Twelve Data error');
      const b5 = j.values.map(v => ({ t: Date.parse(v.datetime.replace(' ', 'T') + 'Z'), o: +v.open, h: +v.high, l: +v.low, c: +v.close, v: 0, tb: 0, hasFlow: false, closed: true }));
      const last = b5[b5.length - 1]; if (last && last.t + 300e3 > Date.now()) last.closed = false;
      const A = root.MGI.aggregate, mk = ms => A(b5, ms).map(b => ({ ...b, closed: b.t + ms <= Date.now() }));
      return { bars: { '5m': b5, '15m': mk(900e3), '1h': mk(3600e3), '4h': mk(14400e3) }, price: last.c, priceTime: Date.now(), source: this.label };
    }
  };

  /* ---------------- gold-api spot ---------------- */
  async function spotQuote(sym) {
    const j = await getJSON('https://api.gold-api.com/price/' + sym, 8000);
    const p = +j.price, t = Date.parse(j.updatedAt || ''); if (!(p > 0)) throw new Error('Bad spot');
    return { price: p, time: Number.isFinite(t) ? t : Date.now(), source: 'gold-api.com spot' };
  }

  root.MGD = { binance, twelve, spotQuote, spotMarketOpen, getJSON };
})(typeof window !== 'undefined' ? window : globalThis);
