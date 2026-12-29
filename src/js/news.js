/* Metal Guardian Pro V5 — Live news & economic-event intelligence.
   Sources: GDELT DOC 2.0 (keyless, global news, ~15 min indexing lag), Finnhub forex/general news (optional free key),
   economic calendars (financecalendar.com, ForexFactory weekly JSON, Finnhub) with manual event entry as fallback.
   Headlines are scored with a gold/silver-specific macro lexicon → news bias in [-1, 1]. */
(function (root) {
  'use strict';
  const getJSON = (...a) => root.MGD.getJSON(...a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const PROXIES = [u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u), u => 'https://corsproxy.io/?url=' + encodeURIComponent(u), u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u)];
  async function getText(url, ms = 15000) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); } finally { clearTimeout(tm); }
  }
  /* Try direct first (fastest); if the site blocks browser access (CORS) or rate-limits, retry through public read-only proxies. */
  async function fetchAny(url, asJson = true, valid = () => true) {
    const errs = [];
    for (const mk of [u => u, ...PROXIES]) {
      try { const t = await getText(mk(url)); const v = asJson ? JSON.parse(t) : t; if (!valid(v)) throw new Error('invalid/empty response'); return v; } catch (e) { errs.push(e.message); }
    }
    throw new Error(errs[0] || 'unreachable');
  }
  function cacheGet(k, maxAge) { try { const c = JSON.parse(localStorage.getItem('mg5_c_' + k) || 'null'); return c && Date.now() - c.t < maxAge ? c.v : null; } catch { return null; } }
  function cacheSet(k, v) { try { localStorage.setItem('mg5_c_' + k, JSON.stringify({ t: Date.now(), v })); } catch { } }

  /* Lexicon: positive = typically bullish for gold/silver, negative = bearish. Weights reflect usual macro channel strength. */
  const LEX = [
    [/rate cuts?|cuts? (interest )?rates?|dovish|easing cycle|pivot to cuts/i, 1.0], [/rate hikes?|hikes? (interest )?rates?|hawkish|higher for longer|tighten/i, -1.0],
    [/dollar (falls?|slips?|weakens?|slides?|drops?|tumbles?)|weaker dollar|dollar weakness/i, 0.8], [/dollar (rises?|gains?|strengthens?|rallies|jumps?|climbs?)|stronger dollar|dollar strength/i, -0.8],
    [/yields? (fall|drop|slip|ease|decline|tumble)/i, 0.7], [/yields? (rise|climb|jump|surge|spike)/i, -0.7],
    [/safe[- ]haven|flight to safety|risk[- ]off/i, 0.8], [/risk[- ]on|risk appetite/i, -0.4],
    [/\bwars?\b|missile|airstrike|invasion|attack|escalat|military strike|conflict/i, 0.7], [/ceasefire|peace (deal|talks|agreement)|de-?escalat/i, -0.6],
    [/sanctions?|tariffs?|trade war/i, 0.4], [/recession|slowdown|contraction|layoffs|jobless claims (rise|jump)/i, 0.5],
    [/bank (failure|collapse|run)|financial crisis|default|debt ceiling/i, 0.8], [/central banks? (buy|buying|purchases?|add)|gold reserves/i, 0.7],
    [/(cpi|inflation|pce).{0,30}(hotter|higher than|beats?|accelerat|jumps?)|(hotter|higher)[- ]than[- ]expected (cpi|inflation|pce)/i, -0.5], [/(cpi|inflation|pce).{0,30}(cool|lower than|slows?|eases?|misses?)/i, 0.6],
    [/(payrolls?|nfp|jobs report|employment).{0,30}(beats?|strong|surge|jumps?|higher than)/i, -0.6], [/(payrolls?|nfp|jobs report|employment).{0,30}(miss|weak|slow|falls?|lower than)/i, 0.6],
    [/(gold|silver|bullion).{0,25}(rall|soar|surge|record|jumps?|climbs?|gains?|rises?)/i, 0.35], [/(gold|silver|bullion).{0,25}(falls?|drops?|slides?|tumbles?|slumps?|declines?|loses)/i, -0.35],
    [/etf (inflows?|buying)/i, 0.4], [/etf (outflows?|selling)/i, -0.4],
    // V20: 10 Dec "Fed raises rates, signals further hikes" was scored 'unclear'
    [/raises? (interest )?rates?|rate (rise|increase)s?|(signals?|sees|plans?|projects?|eyes)\b.{0,25}\bhikes?\b|more hikes|further hikes/i, -0.9], [/lowers? (interest )?rates?|(signals?|sees|plans?|projects?)\b.{0,25}\bcuts?\b|more cuts|further cuts/i, 0.9],
    [/(gold|silver|bullion|metals?).{0,30}(extends? losses|extend(s|ed)? (its )?(decline|slide|fall)|under pressure|weighed)/i, -0.5], [/(gold|silver|bullion|metals?).{0,30}(extends? gains|extend(s|ed)? (its )?(rally|rise)|supported)/i, 0.5]
  ];
  const RELEVANT = /gold|silver|bullion|precious metal|xau|xag|federal reserve|\bfed\b|fomc|powell|inflation|cpi|pce|payroll|nfp|treasur|yield|dollar|dxy|interest rate|central bank|geopolit|\bwars?\b|missile|ceasefire|safe[- ]haven|sanction|tariff|recession|ecb|boj|pboc/i;
  const BREAKING = /\bfed\b|fomc|powell|cpi|payroll|nfp|pce|rate (cut|hike)|emergency|\bwars?\b|invasion|missile|nuclear|attack|sanction|tariff|default|bank (failure|collapse)/i;

  // V39: entertainment / local retail-price noise that matched 'war', 'attack' etc. ("Avengers: Secret Wars", "Gold rate today in <city>")
  const NOISE = /box office|movie|film|avengers|marvel|star wars|secret wars|netflix|season \d|episode|trailer|video ?game|gaming|cricket|football|\bnba\b|\bnfl\b|celebrity|recipe|gold rate today|gold price today in|24k|22k|jewell?ery (sale|design)|horoscope|lottery/i;
  // V42: questions, predictions, features and reviews are not news that moves gold now ("Which wars could break out in 2027?", "Nostradamus predicts…")
  const SPEC = /\?\s*$|^\s*(could|will|which|what|how|why|is|are|can|should)\b|predicts?|prophec|nostradamus|what (it|they|this) means?|explained|explainer|analysis:|opinion|column|in review|year in|look back|history of|lessons|from .{0,30} to .{0,30}:|have failed|has failed/i;
  // war / tariff words only count as BREAKING with an action verb (an attack, new tariffs) — not "war drives up costs"
  const ACT_WAR = /\b(attacks?|strikes?|struck|missiles?|airstrikes?|invad|invasion|troops|launch(es|ed)?|declares?|escalat|shell(ing|ed)|bomb(ing|ed|s)?|drone strike)/i;
  const ACT_TARIFF = /\b(impos|announc|slaps?|raises?|hikes?|new|threatens?|retaliat|doubles?|triples?)\w*\b.{0,25}\b(tariffs?|sanctions?)|\b(tariffs?|sanctions?)\b.{0,25}\b(imposed|announced|take effect|kick in|raised|hiked|on (china|russia|iran|eu|europe|india|mexico|canada))/i;
  const CORE_BRK = /\bfed\b|fomc|powell|cpi|payroll|nfp|pce|rate (cut|hike)|emergency|nuclear|default|bank (failure|collapse)/i;
  function scoreHeadline(title) {
    if (NOISE.test(title || '')) return { s: 0, hits: [], relevant: false, breaking: false, noise: true };
    const r0 = scoreHeadline0(title), spec = SPEC.test(title || '');
    let brk = r0.breaking && !spec && (CORE_BRK.test(title) || ACT_WAR.test(title) || ACT_TARIFF.test(title));
    return { ...r0, s: spec ? r0.s * 0.3 : r0.s, breaking: brk, spec };
  }
  function scoreHeadline0(title) {
    let s = 0, hits = []; for (const [re, w] of LEX) if (re.test(title)) { s += w; hits.push(re.source.split('|')[0].replace(/[\\()?^$]/g, '').slice(0, 22)); }
    if (/\b(not|no|denies|unlikely|rules out)\b/i.test(title) && Math.abs(s) > 0) s *= -0.5; // crude negation
    return { s: Math.max(-1, Math.min(1, s)), hits, relevant: RELEVANT.test(title), breaking: BREAKING.test(title) };
  }
  function parseGdeltDate(s) { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN; }

  async function gdelt() {
    const q = encodeURIComponent('(gold OR silver OR bullion OR "federal reserve" OR fomc OR inflation OR "treasury yields" OR "us dollar" OR tariffs OR geopolitical) sourcelang:english');
    const j = await fetchAny(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=ArtList&maxrecords=75&sort=DateDesc&timespan=12h&format=json`, true, j => Array.isArray(j.articles));
    return (j.articles || []).map(a => ({ title: a.title, url: a.url, source: a.domain, t: parseGdeltDate(a.seendate), via: 'GDELT' })).filter(a => a.title && Number.isFinite(a.t));
  }
  async function gdeltTone() {
    const q = encodeURIComponent('(gold OR bullion) sourcelang:english');
    const j = await fetchAny(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=TimelineTone&timespan=24h&format=json`, true, j => Array.isArray(j.timeline));
    const d = j.timeline && j.timeline[0] && j.timeline[0].data || []; return d.map(x => ({ t: parseGdeltDate(x.date), v: +x.value })).filter(x => Number.isFinite(x.t));
  }
  async function googleNews() {
    const q = encodeURIComponent('(gold price OR silver price OR "federal reserve" OR "us dollar" OR inflation OR "treasury yields") when:1d');
    const xml = await fetchAny(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, false, t => /<item[\s>]/.test(t));
    const doc = new DOMParser().parseFromString(xml, 'text/xml'); const items = [...doc.querySelectorAll('item')];
    if (!items.length) throw new Error('no items');
    return items.slice(0, 60).map(it => { const src = it.querySelector('source'); let title = (it.querySelector('title') || {}).textContent || ''; const s = src ? src.textContent : ''; if (s && title.endsWith(' - ' + s)) title = title.slice(0, -(s.length + 3)); return { title, url: (it.querySelector('link') || {}).textContent, source: s || 'Google News', t: Date.parse((it.querySelector('pubDate') || {}).textContent || ''), via: 'Google News' }; }).filter(a => a.title && Number.isFinite(a.t));
  }
  async function finnhub(key) {
    const [a, b] = await Promise.allSettled(['forex', 'general'].map(c => getJSON(`https://finnhub.io/api/v1/news?category=${c}&token=${encodeURIComponent(key)}`)));
    return [a, b].filter(r => r.status === 'fulfilled' && Array.isArray(r.value)).flatMap(r => r.value).map(n => ({ title: n.headline, url: n.url, source: n.source, t: n.datetime * 1000, via: 'Finnhub' }));
  }

  /* ---- economic calendar ---- */
  const normImpact = x => /high|3|red/i.test(String(x)) ? 'High' : /med|2|orange/i.test(String(x)) ? 'Medium' : /low|1|yellow/i.test(String(x)) ? 'Low' : 'Unknown';
  async function calFinanceCalendar() {
    const j = await getJSON('https://www.financecalendar.com/wp-json/fc/v1/calendar?impact=high&country=US,EU,CN,GB,JP&limit=200', 10000);
    const ev = j.events || j.data || (Array.isArray(j) ? j : []);
    return ev.map(e => ({ title: e.title || e.name || e.event || e.series_name || e.series_code, country: (e.country || '').toUpperCase(), t: Date.parse(e.release_at_utc || e.datetime || e.date), impact: normImpact(e.impact || 'high'), forecast: e.consensus ?? null, actual: e.actual ?? null, previous: e.prior ?? null, via: 'financecalendar.com' })).filter(e => e.title && Number.isFinite(e.t));
  }
  async function calForexFactory() {
    let j = cacheGet('ff', 60 * 60e3);
    if (!j) { j = await fetchAny('https://nfs.faireconomy.media/ff_calendar_thisweek.json', true, x => Array.isArray(x) && x.length > 0); cacheSet('ff', j); }
    return mapFF(j);
  }
  function mapFF(j) {
    return j.map(e => ({ title: e.title, country: e.country === 'USD' ? 'US' : e.country, t: Date.parse(e.date), impact: normImpact(e.impact), forecast: e.forecast || null, previous: e.previous || null, actual: e.actual || null, via: 'ForexFactory' })).filter(e => Number.isFinite(e.t));
  }
  async function calFinnhub(key) {
    const d = new Date(), f = new Date(d - 864e5).toISOString().slice(0, 10), t = new Date(+d + 7 * 864e5).toISOString().slice(0, 10);
    const j = await getJSON(`https://finnhub.io/api/v1/calendar/economic?from=${f}&to=${t}&token=${encodeURIComponent(key)}`);
    return (j.economicCalendar || []).map(e => ({ title: e.event, country: e.country, t: Date.parse(e.time.replace(' ', 'T') + 'Z'), impact: normImpact(e.impact), forecast: e.estimate, actual: e.actual, previous: e.prev, via: 'Finnhub' })).filter(e => Number.isFinite(e.t));
  }
  /* Economic data surprise → typical gold impact.
     Stronger US growth/inflation/jobs than forecast → firmer USD & yields → bearish gold; weaker → bullish.
     Unemployment rate and jobless claims work the other way round. */
  const num = x => { if (x === null || x === undefined) return NaN; const m = String(x).replace(/,/g, '').match(/-?\d+(\.\d+)?/); if (!m) return NaN; let v = +m[0]; if (/k/i.test(x)) v *= 1e3; if (/m/i.test(x)) v *= 1e6; if (/b/i.test(x)) v *= 1e9; return v; };
  function surprise(e) {
    const a = num(e.actual), f = num(e.forecast); if (!Number.isFinite(a) || !Number.isFinite(f)) return null;
    const t = e.title || ''; let k = 0, kind = '';
    if (/unemployment rate|jobless|unemployment claims|claimant/i.test(t)) { k = 1; kind = 'labour weakness'; }
    else if (/cpi|ppi|pce|inflation|price index/i.test(t)) { k = -1; kind = 'inflation'; }
    else if (/payroll|nfp|employment change|jolts|adp/i.test(t)) { k = -1; kind = 'jobs'; }
    else if (/gdp|retail sales|ism|pmi|durable|industrial|consumer confidence|sentiment/i.test(t)) { k = -1; kind = 'growth'; }
    else if (/rate decision|interest rate|federal funds|fomc/i.test(t)) { k = -1; kind = 'policy rate'; }
    if (!k || a === f) return a === f ? { dir: 0, text: `in line with forecast (${e.actual})`, s: 0 } : null;
    const hotter = a > f, s = (hotter ? 1 : -1) * k;
    const mag = Math.min(1, Math.abs(a - f) / Math.max(Math.abs(f) * 0.15, 0.1));
    return { dir: Math.sign(s), s: Math.sign(s) * (0.5 + 0.5 * mag), text: `actual ${e.actual} vs forecast ${e.forecast} → ${hotter ? 'higher' : 'lower'} ${kind} → ${s > 0 ? 'BULLISH' : 'BEARISH'} for gold` };
  }
  function manualEvents() { try { return JSON.parse(localStorage.getItem('mg5_manual_events') || '[]').map(e => ({ ...e, via: 'Manual' })); } catch { return []; } }

  const state = { headlines: [], tone: [], calendar: [], calendarSource: null, newsSource: null, lastFetch: 0, errors: [] };

  async function refresh(keys = {}) {
    state.errors = [];
    // GDELT allows ~1 request per 5 s, so its two calls run one after the other; other sources run in parallel.
    const gdeltSeq = (async () => { let g = []; try { g = await gdelt(); } catch (e) { state.errors.push('GDELT: ' + e.message); } await sleep(5500); let tone = []; try { tone = await gdeltTone(); } catch { } return [g, tone]; })();
    let rb = null; try { rb = await root.MGM.robot(6 * 24 * 3600e3); } catch (e) { state.errors.push('Robot: ' + e.message); }
    const rbNewsOk = rb && Date.now() - rb.updated < 4 * 3600e3;
    const gnP = rbNewsOk && Array.isArray(rb.news) && rb.news.length ? Promise.resolve(rb.news.map(n => ({ ...n, via: 'Google News (robot)' })).filter(n => n.title && Number.isFinite(n.t))) : googleNews().catch(e => { state.errors.push('Google News: ' + e.message); return []; });
    const fhP = keys.finnhub ? finnhub(keys.finnhub).catch(e => { state.errors.push('Finnhub news: ' + e.message); return []; }) : Promise.resolve([]);
    const [gn, fh] = await Promise.all([gnP, fhP]);
    // publish Google/Finnhub immediately, GDELT merges when it arrives
    let g = [], tone = state.tone;
    const merge = () => {
      const seen = new Set(), all = [];
      for (const h of [...fh, ...gn, ...g].sort((a, b) => b.t - a.t)) { const k = h.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 70); if (seen.has(k)) continue; seen.add(k); all.push({ ...h, ...scoreHeadline(h.title) }); }
      state.headlines = all.filter(h => h.relevant && Date.now() - h.t < 24 * 3600e3).slice(0, 80); state.tone = tone;
      state.newsSource = [fh.length ? 'Finnhub' : null, gn.length ? 'Google News' : null, g.length ? 'GDELT' : null].filter(Boolean).join(' + ') || null;
    };
    merge();
    gdeltSeq.then(([gg, tt]) => { g = gg; tone = tt.length ? tt : tone; merge(); if (state.onUpdate) state.onUpdate(summarize()); });
    let cal = [], src = null;
    if (rb && Array.isArray(rb.calendar) && rb.calendar.length) { cal = mapFF(rb.calendar); src = 'ForexFactory (robot)'; }
    if (!cal.length) for (const [name, fn] of [['ForexFactory', calForexFactory], ['financecalendar.com', calFinanceCalendar], ...(keys.finnhub ? [['Finnhub', () => calFinnhub(keys.finnhub)]] : [])]) {
      try { const r = await fn(); if (r.length) { cal = r; src = name; break; } } catch (e) { state.errors.push(`${name} calendar: ${e.message}`); }
    }
    // remember the last good calendar on this device; reuse it when every source fails (events are known a week ahead)
    try { if (cal.length) localStorage.setItem('mg5_calLast', JSON.stringify({ t: Date.now(), src, cal })); else { const c = JSON.parse(localStorage.getItem('mg5_calLast') || 'null'); if (c && Date.now() - c.t < 6 * 24 * 3600e3) { cal = c.cal; src = c.src + ' (saved copy)'; } } } catch { }
    state.calendar = cal.concat(manualEvents()).sort((a, b) => a.t - b.t); state.calendarSource = src ? src : (manualEvents().length ? 'Manual only' : null);
    state.lastFetch = Date.now();
    return summarize();
  }

  function summarize(now = Date.now()) {
    const H = 3 * 3600e3; let ws = 0, ss = 0, pos = 0, neg = 0;
    for (const h of state.headlines) { const age = now - h.t; if (age < 0 || age > 12 * 3600e3 || h.s === 0) continue; const w = Math.pow(0.5, age / H); ws += w; ss += w * h.s; if (h.s > 0) pos += w; else neg += w; }
    const surprises = [];
    for (const e of state.calendar) { const age = now - e.t; if (age < 0 || age > 4 * 3600e3 || !/High|Medium/.test(e.impact)) continue; const sp = surprise(e); if (!sp || !sp.dir) continue; surprises.push({ ...e, sp }); const w = (e.impact === 'High' ? 4 : 2) * Math.pow(0.5, age / (1.5 * 3600e3)); ws += w; ss += w * sp.s; if (sp.s > 0) pos += w; else neg += w; }
    const bias = ws ? ss / ws : 0, agreement = ws ? Math.abs(pos - neg) / (pos + neg) : 0;
    const confidence = Math.min(1, ws / 4) * (0.4 + 0.6 * agreement);
    const relevantCal = state.calendar.filter(e => e.impact === 'High' && /US|USD|^$/.test(e.country || 'US') || e.via === 'Manual');
    const upcoming = state.calendar.filter(e => e.t > now - 2 * 3600e3 && e.t < now + 48 * 3600e3).slice(0, 12);
    let lock = { active: false };
    for (const e of relevantCal) { const dt = e.t - now; if (dt <= 15 * 60e3 && dt >= -10 * 60e3) { lock = { active: true, title: e.title, t: e.t, when: dt > 0 ? `in ${Math.ceil(dt / 60e3)} min` : `${Math.floor(-dt / 60e3)} min ago` }; break; } }
    const next = relevantCal.find(e => e.t > now) || null;
    const breaking = state.headlines.filter(h => h.breaking && now - h.t < 30 * 60e3);
    const toneNow = state.tone.length ? state.tone.slice(-4).reduce((s, x) => s + x.v, 0) / Math.min(4, state.tone.length) : null;
    return { bias, confidence, agreement, surprises, lock, next, upcoming, breaking, headlines: state.headlines.slice(0, 30), tone: state.tone, toneNow, calendarSource: state.calendarSource, newsSource: state.newsSource, errors: state.errors, lastFetch: state.lastFetch, verified: !!state.newsSource };
  }

  /* V16: what analysts / forecasters are saying about gold (Google News search, last 2 days), scored with the same lexicon + outlook words */
  const OUT_UP = /(bullish|upside|higher|rally|record high|new high|rise to|climb to|target(s)? \$?\d|buy the dip|support holds|rebound)/i, OUT_DN = /(bearish|downside|lower|correction|pullback|slump|fall to|drop to|sell-?off|pressure|headwind|losses)/i;
  async function analysts(force) {
    const c = !force && cacheGet('analysts', 2 * 3600e3); if (c) return c;
    const q = encodeURIComponent('("gold price" OR "gold prices" OR "gold outlook" OR "gold forecast" OR "XAU/USD") (analyst OR analysts OR forecast OR outlook OR strategist OR expects OR "price prediction") when:2d');
    const xml = await fetchAny(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, false, t => /<item[\s>]/.test(t));
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const items = [...doc.querySelectorAll('item')].slice(0, 30).map(it => { const src = it.querySelector('source'); let title = (it.querySelector('title') || {}).textContent || ''; const s = src ? src.textContent : ''; if (s && title.endsWith(' - ' + s)) title = title.slice(0, -(s.length + 3));
      const t = Date.parse((it.querySelector('pubDate') || {}).textContent || ''), sc = scoreHeadline(title), o = (OUT_UP.test(title) ? 0.5 : 0) - (OUT_DN.test(title) ? 0.5 : 0), v = Math.max(-1, Math.min(1, sc.s + o));
      return { title, source: s, url: (it.querySelector('link') || {}).textContent || '', t, v }; }).filter(x => x.title && Number.isFinite(x.t));
    const bull = items.filter(x => x.v > 0.2).length, bear = items.filter(x => x.v < -0.2).length, res = { t: Date.now(), items, bull, bear, neutral: items.length - bull - bear };
    cacheSet('analysts', res); return res;
  }
  root.MGN = { surprise, refresh, summarize, scoreHeadline, state, manualEvents, analysts };
})(typeof window !== 'undefined' ? window : globalThis);
