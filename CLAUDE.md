# Metal Guardian Pro — handoff for Claude

Read this first. It replaces re-explaining the project in every new chat.

## Owner and how to work with him
- Pakistan (PKT, UTC+5). Trades **PMEX gold GO1OZ** and **silver** on MetaTrader 5, both BUY and SELL. Works from an Android phone (Motorola).
- **Write in Roman Urdu** (Urdu in English letters). Buttons/tabs in the app stay in **English**; explanations, summaries, news impact in **Roman Urdu**.
- His messages often arrive in Hindi script (voice typing): start the reply by rewriting his message in Roman Urdu.
- **Listen first, build only when he says "banao" / "karo".** Collect his points as a numbered list; don't build after every message (saves usage).
- Keep usage low: few screenshots (only final designs), no repeated builds, short replies.
- Never repeat API keys he pastes. NTFY topic only in GitHub Secrets. Telegram doesn't work in Pakistan.
- Be honest about numbers: only claim tested stats; say when something is a judgment.

## What it is
- Live site (GitHub Pages): https://syedrahatalizaidi09-maker.github.io/metal-guardian/
- Android app (WebView wrapper of the same site + foreground service): `android/`. APK: https://github.com/syedrahatalizaidi09-maker/metal-guardian/releases/download/app-latest/MetalGuardian.apk
- Robot: `.github/workflows/robot.yml` runs `robot.js` (GitHub cron ~hourly in practice), pushes to ntfy, writes `data/market.json`, and publishes the site.

## Code layout
- `src/` = **editable source**. `src/index.html`, `src/css/styles.css`, `src/js/{indicators,engine,data,news,macro,track,chart,app,report,cloud-config,cloud}.js`.
- V13: `report.js` = 📊 Signal report page (track list + robot log, lessons from losing trades). `cloud.js` = ☁ Account: Firebase email/password + Firestore sync of all `mg5_` keys (API keys/device prefs excluded; lists merged, scalars newest-wins). Config in `cloud-config.js` (`window.MG_FIREBASE`, null = off). Firestore rules: `users/{uid}/**` owner only.
- V13: Export/Share go through `MGAndroid.saveFile/shareFile` (WebView can't download blob: links) → Downloads/MetalGuardian/.
- V13: robot logs every ★ quality signal and replays the ⚡ zone rule on every 5m candle since its last run → branch **`signal-log`** (`signals.json` + `README.md` table), judged with the same rules as `track.js`. Read it for reviews: `git fetch origin signal-log`.
- V13: signing key from Secrets `MG_KEYSTORE_B64` + `MG_KEY_PASS` (fallback: old repo key until set; switching key needs one uninstall). Pages publishes only `_site` (index, sw, manifest, icons, data/).
- `index.html` (repo root) = **built single file — never edit by hand**. Build: `python3 src/build.py`, then bump `mg5-shell-vNN` in `sw.js` (currently **v46**).
- `robot.js` = `cat src/js/indicators.js src/js/engine.js src/robot/main.js` (robot only needs the engine; rebuild only if engine/robot changes).
- `android/` Kotlin: `MainActivity` (shows the shared WebView, back button, file chooser, 🎤 voice, notification tap → opens alert), `MonitorService` (foreground service, wake lock, calls `window.__mgPulse()` every 5 s), `WebHolder` (single WebView, pinch zoom), `Bridge` (`window.MGAndroid`: notify(level,title,body,tag), status, keepScreen, voice), `Notifier` (channels: loud = insistent until app opened + full-screen `AlertActivity` on lock screen; alert = heads-up once; soft), `BootReceiver`. Signing key `android/app/mg-release.jks` (pass in build.gradle.kts) so updates install over the old app.
- `research/` backtest scripts (zone scalp). Price data is not in the repo — get it with the "Get data for review" workflow or Yahoo/Binance.

## Deploy (do it this way)
1. `git checkout -B <branch> origin/main`, edit `src/`, `python3 src/build.py`, bump sw.js cache.
2. Push branch → PR → merge (gh api). Merge to main publishes the site (robot workflow) and, if `android/**` changed, builds + publishes the APK release `app-latest` (only from main).
3. Site-only changes need no new APK (app loads the live site).

## Data and engine facts
- Prices: Binance USDⓈ-M perps (XAUUSDT/XAGUSDT) via WebSocket; **PMEX mode** adds an offset (manual SELL price / MT5 screenshot calibration, or auto). Yahoo needs UA `Mozilla/5.0 (MetalGuardian robot)`. Calendar: ForexFactory (no actual values).
- localStorage prefix `mg5_` (mytrade, sigs, inbox, log, qsig, zact, zcool, zseen, pmex, aiKey, aiHist, oz_XAU/oz_XAG, closedP, dash, …).
- **Tested edges only:**
  - ★ Quality signal: 1h pin bar (hammer / shooting star) at the 24h low/high, 6 months: gold pattern 59% (+0.15R), confirmed 63% (+0.24R), failed→pullback entry 68% (+0.27R); silver pullback 67%.
  - ⚡ Gold zone scalp (V11.2, app engine, 51 weekdays): 5-min rejection at yesterday's volume levels (POH/POL/POC/VAH/VAL), with the 1h trend (EMA20>EMA80), wick ≤ $1 through the level, SL $8–14 → 71 trades (~1.4/day), +$10 first 55%, +$15 first 45% (+0.17R). Median time: +$10 ~25 min, +$15 ~50 min. 30-min repeat gap per level.
  - Shown as info only (tested negative): counter-trend, deep sweeps, **all silver zone scalps**, breakout chasing, market-shift/flip/killzone variants, indicator composites.
- Market narrator: regimes TREND/RANGE/BREAKOUT/TEZI/MANDI; level map = previous PKT-day pivots R1–R4/S1–S4 + volume profile; if-then scenarios; sessions (Asia/London/NY, pre/post, what the market did in the session); news 15 min before / at release / 5 min reaction with USD→gold/silver impact.
- No daily-limit blocking of signals (his decision). Open trade never blocks a tested signal.

## V14 (8 Dec 2026) — GOLD ONLY
- Silver removed everywhere (UI switch hidden, no XAG scan, robot gold only, AI gold only). Old XAG sigs filtered out on load.
- 🚀 Big move: early LOUD alarm from live price (≥$12 in 5 min or ≥$15 in 15 min, 1m bars) + tested trade `E.bigMove` on the closed 5m candle (≥$15 vs close 15 min earlier) → LIMIT at 50% pullback, SL at 80% (min $4), TP 1R, valid 30 min, hold 4 h. Test 49 weekdays: 75 trades 73% (+0.38R); with 1h trend 83%, against 64%. App state `mg5_big`, track kind `big`, robot logs `robot-big`.
- ⚡ Zone scalp: new LATE filter (close > $25 beyond 2h low/high in trade direction → info only), entry zone shown, validity 15 min / $3, BE rule at +$8. Re-test 49 days: 60 trades, 52% @+$10, 47% @+$15 (+0.26R).
- Old 1m scalp popups stay OFF (live record 30% win, −6.6R).
- Research scripts for this: /research is not updated; logic is in the engine comments.

## V15 (9 Dec 2026) — part 1 of his 17-point list
- ONE SIGNAL: `sigAdd` returns false when an opposite active signal has higher tested pWin (+0.03 margin) → no popup, row marked "Rad"; stronger new one marks the old "Badal diya". Popup sub-line `sigMeta`: type (⚡ SCALP / 🚀 BIG MOVE / ⭐ LONG), entry validity countdown, trade duration, live accuracy (T.stats(kind)).
- Untested swing/1m-scalp models no longer recorded (T.record removed) or popped.
- ⭐ LONG (pin bar pattern/confirmed): TP1 0.75R (≈$20, 71–72%, median 3–4 h), TP2 1.5R, hold 12 h (replayed 6 months 1h). Failed stage keeps 1R.
- Big-move signals are LIMIT: list status waits for fill; "Waqt khatam" only after hold time.
- Trade monitor: gold always 1 oz/lot (`ozOf`), SELL P/L at ask (`exitPx` = price + calibrated spread). MT5 screenshot TP → TP1 (was TP2), fields highlighted to confirm.
- AI: only last 5 messages + note that old answers are stale, `openTrade.status` PROFIT/LOSS, rules 8–9 (short, live data only), 1500 tokens, `localAnswer()` fallback when AI busy.
- Still to do (part 2): news popup/button + analysts view (robot web summary 2–3×/day), session brief, MT5-style chart, macro drivers "unavailable", market summary, dashboard redesign. Tested idea pending: slow move $15/30 min (65%, +0.22R).

## V16 (9 Dec 2026) — part 2
- Header: 📰 News center (`openNewsCenter`: combined USD→gold tilt from headlines + DXY/yields + analysts, PKT news timing with forecast/previous/verdict, geopolitical headlines, analysts view via `MGN.analysts()` Google News, 2 h cache) and 📈 MT5-style chart window `#cw` (M1–H4, pinch/drag, trade + signal lines, SELL/BUY lines, PKR on the trade line).
- Breaking gold-relevant headline popup (`breakingWatch`). Session open → `sessionBrief()` notification + reader popup.
- 📋 Summary = `shortSummaryHTML()` (price, regime, S/R, macro, next news, signals, trade, what to do) + "Poori detail" button.
- Signals list: 🔥 IMPORTANT badge at pWin ≥ 70%, % tested shown; Summary opens `sigImpactHTML` (trend, regime, news, dollar, accuracy).
- Macro: robot data accepted up to 4 h (was 50 min → "unavailable"); pill WAITING instead of UNAVAILABLE.
- Dashboard: core cards (strip, gold card, Abhi kya karein, Signals, Narrator, News) with coloured accents; everything else in a closed "📂 Aur detail" drawer; untested outlook panel hidden.

## V17 (9 Dec 2026 night)
- QUALITY GATE `MIN_POP = 0.70` in `sigAdd`: popup/alarm only if the setup's tested accuracy ≥ 70% (big move WITH 1h trend 78%, ⭐ LONG 71–72%). Zone scalp (52%) and big move against trend (68%) → list only as "ℹ️ Sirf maloomat" (`weak`). BIG_STATS re-tested on 61 days (78 trades 73%).
- Signal validity in `sigStatus`: 🟢 VALID (time left AND price within validMove of entry) / 🟡 ENTRY BAND (no new entry, taken trade runs) / ⚫ EXPIRED / ✅ / ❌. Dashboard shows only VALID (+ taken & running); "⚡ Saare signals" window (`openAllSignals`) has the rest; rows keyed by `data-sigk`, buttons Open / Summary / I took it / Trade band ki / Off.
- Dashboard: info tiles `#tiles` (Market, Signals, Levels, News, Session, Dollar, Meri trade) → tap opens detail window; chart panel removed from dashboard (📈 window only). Fixed V16 CSS bug (`#v-overview` was always visible under other pages).
- AI page = chat room only (header/key box hidden behind ⚙), 📊 Analysis = live overview card refreshed every 2 s (`overviewHTML`). AI prompt: answer exactly the question asked (market ≠ trade), short by default.
- Background: `fresh()` in tick — if JS was frozen > 15 s or live price older than 25 s → reconnect stream + reload data automatically (no manual ⟳).
- Export version 17.0 includes `appSignals` (st.sigs).

## V18 (9 Dec 2026, late)
- Visual tiles (plain SVG, redrawn only when visible): Market ki taqat gauge (`mkStrength`: 15m/1h move vs ATR + trend + order flow, −100…+100, state only), Levels mini-ladder, Signal validity bar, News countdown ring, Session progress bar, Dollar arrow, Trade P/L bar SL↔TP.
- 🧱 Levels window `openLevels()`: every level as a ladder row (resistance red / support green / now), danger zones (level clusters ≤ $4, POH/POL ±$3 sweep zone, news window), tap a row → explanation (`LV_WHY`) + touches in last 24 h.
- Alerts: regime changes (TEZI/MANDI/BREAKOUT) are no longer LOUD — they are "halat, signal nahi" heads-up, and silent for 15 min after a 🚨 BARA MOVE alarm (replay of 9 Dec 20:08 gave 7 loud alarms in 30 min). Home "Abhi kya karein" text matches the 70% gate.
- Background: dashboard render skipped when `document.hidden`; native status every 10 s with a ✓ time; Android watchdog in `MonitorService` reloads the WebView if no heartbeat for 150 s (needs the new APK).
- Replay harness used for testing: /tmp/pwt/replay.py (playwright, routes Binance klines from review/XAU.json, advances the clock minute by minute) — rebuild it from this description if needed.

## V19 (10 Dec 2026) — his 6-dashboard spec
- Gold card: `miniCandles()` 4 live candles (M1/M5/M15/H1/H4 chips, forming = dashed + countdown, close-price ruler), `patternOf` (hammer, shooting star, engulfing, doji, marubozu), important ones glow; `patternWatch` (M15/H1/H4) → blinking badge + soft notification; tap candle → `candleInfo`.
- Levels: `levelHeadlines` (DANGER ZONE, BREAKOUT/BREAKDOWN confirmation, CAUTION approaching R/S, BUY/SELL ZONE ACTIVE, BUYERS/SELLERS DOMINATING) on tile + window; near rows blink; level rows explain market position + why risky.
- News: `newsLive`/`evStatus` (ONGOING press conf 60 min, RELEASED 30 min, HIGH IMPACT 30 min before), `usdGoldLine` from DXY 4h, `reaction()` = real gold move since release (5/15/30/60 min), `openEvent` popup. Actual figure only if the feed has it (ForexFactory usually not — said so in UI).
- Sessions: `sessData`/`openSessions` — Asian/London/NY windows from E.sessions, open/current/high/low, $ + pips (1 pip = $0.10) + %, conditions (HIGH VOLATILITY, LIQUIDITY HUNT, BREAKOUT/BREAKDOWN vs previous session, RANGE-BOUND, BULLISH/BEARISH MOMENTUM, BUYERS/SELLERS ACTIVE), session H/L levels, crux text.
- History DB: IndexedDB `mg5db/hist` (+ newest 300 mirrored to `mg5_hist` for cloud/export; export 19.0 has `history`). Every signal (`histFromSig`, T2/T3 derived) and every scanner opportunity recorded; `hEval` walks 1m candles: fill/zone → VALIDATED (+0.5R) → T1 (stop to entry) → T2 → T3 / SL / EXPIRED; CANCELLED on Off or replaced. `openHistory` (filters, stats, per-type accuracy, CSV export).
- Opportunity scanner `scanOpps` every 30 s (in #qPanel, now on the dashboard): tested signals mapped (Trend Continuation 78%, Reversal 71%, Support Bounce / Resistance Rejection 52%), level rejection on M5, Range Trading, Momentum Breakout/Breakdown → Breakout Retest, Liquidity Sweep (session/yesterday H/L), Short-Term (M15 EMA + RSI turn), Intraday (H1/H4 + MACD + EMA20 pullback). Untested ones are labelled UNTESTED and only blink (no loud popup); all outcomes recorded for future testing.

## V20 + V21 (11 Dec 2026)
- V20: ONE ACTIVE COPY leader lock (`mgLeader` in localStorage, `st.leader`; non-leader copies make no alerts/signals/records) + 90 s text de-dupe; scanner hides UNTESTED opportunities against both H1 and H4 (or H1 + news bias); Fed hike/"further hikes" lexicon = gold bearish; trade save asks to confirm when SL > $20 or against the 1h trend.
- V21 strategy lab (/home/claude/lab/lab.py, data: COMEX GC=F 5m 61 days via getdata.yml + Binance XAUUSDT aggTrades 76 days via `research-of` branch workflow → branch `of-data` `of/xau_of_5m.csv.gz` with buy/sell/footprint columns). ~25 methods, spread $0.60, both halves: VWAP pullback/2σ, RSI2, MACD, Supertrend, EMA9/21, Donchian 1h, BB reversion, squeeze, FVG, PDH/PDL sweep, Asian-range Judas, round numbers, engulfing, 3-candle momentum, order-flow delta/CVD divergence/absorption, NY/London ORB (ET/DST-correct), move continuation → NONE robust. NY ORB at fixed 13:30 UTC looked 66% but vanished with DST-correct ET times; continuation looked 61–65% but was look-ahead (live rule 51–55%).
- Only edge: 🚀 big move 50% pullback. NEW cancel rule `E.bigCancel`: cancel the pending LIMIT when a closed 5m candle ends beyond the impulse extreme before fill (+ no new big signal until 35 min after the impulse, `B.blockUntil`). COMEX 63 tr 74.6%, Binance 66 tr 72.7%; with trend 75%, against 73% → both now pop up (BIG_STATS updated). App-logic node sim on COMEX: 70 trades 74.3% +0.41R.
- Zone scalp removed from dashboard (32% on real volume); scanner Support Bounce / Resistance Rejection hidden (acc 0.32).
- Blink: only the mini-ladder row where price is (`.mlad .here`) and ladder `.lr.near` blink; tiles/candles/news/scanner static (CSS override at end of styles.css). Trade bar alarm blink kept.
- Why no signal on 10 Dec fall: one-way move, no 50% pullbacks; every 'catch the move without pullback' method tested at or below break-even.

## V22 (11 Dec 2026) — CORRECTION
- Big-move stats from V14–V21 were wrong: limit fill and TP inside the same 5-min candle were counted as wins (~60% of wins). Binance 1m klines (branch `k1m-data`, `of/xau_1m.csv.gz`, workflow `kline1m.yml` on branch `research-1m`) re-test with TP not counted in the fill minute: 69 trades 55% +0.02R (trend 51%, against 59%). BIG_STATS set to these → below MIN_POP, so big-move trades are list/info only; the 🚨 BARA MOVE price alarm still rings.
- Rule for all future tests: any LIMIT entry must be resolved on 1-minute bars; never count TP in the fill bar.
- No tested scalp edge exists today. Pin bar ⭐ (market entry on close, stop-first on 1h bars) is not affected by this bug but a Binance 75-day replica showed ~50% — needs a re-check.

## V23 (11 Dec 2026) — 🟣 SCALP
- Engine `E.scalp15` + `SC_STATS`: NY-only (08–16 New York via Intl, weekdays) 15m EMA pullback with the 1h trend (EMA80/320 on 15m): trend UP, EMA9>EMA21, candle low ≤ EMA21, close > EMA9 → BUY (mirror SELL). Entry close, SL $10, TP $15, max 3 h. Test (Binance 1m-resolved, 9 months): Feb–Sep 256 tr 48% +0.08R, Sep–Dec 78 tr 49% +0.14R; node engine sim 329 tr 46.8% +0.065R. Thin edge → 'TEST MODE'. Last 3 days COMEX ≈ break-even (slow 1h trend kept BUYs during the 10 Dec fall).
- 15m lab (/home/claude/rev12/m15.py): broker-style level rejection (pivot/Camarilla/POC — reverse-engineered from FC Research Desk WhatsApp, their 15 gold calls 7–10 Dec = 8W/7L ≈ break-even), engulfing, 2h breakout, RSI2, big-candle follow/fade → all ≤ 0.
- App: `scalpWatch` (in runNarrator) → sigAdd kind 'sc15' (`o.scalp` bypasses MIN_POP and the one-signal resolver), purple popup `.mbox.scalp15` with the normal alarm sound, track kind 'sc15'. Own window `#sw` (header 🟣 Scalp button, no longer `adv`-hidden; dashboard purple banner `data-scopen`): M1/M5/M15 candles + EMA9/21 + trade lines, move meter (5/15 min), next 15m candle countdown, live checklist, scalp signals (`#swSig`), tested + live record. Scalp rows are not in the dashboard signal list / all-signals window. Old 1m scalp mode retired.
## V24 (11 Dec 2026) — framework audit + regime filter
- He sent a ChatGPT 26-section 'professional system' framework. Tested its signal engines on Binance 1m 300 days (/home/claude/lab2/lab2.py, sens.py; entries at next 1m open, 1m-resolved, $0.60): M15 BOS continuation −0.13R, CHoCH reversal ~0, range break −0.09R, break-and-retest after BOS +0.05R (n 106), after CHoCH/range −0.12…−0.15R, PDH/PDL sweep + M5 MSS ~0, H4 alignment made scalp worse. → none added as signals.
- What worked: REGIME FILTER on 🟣 scalp — ADX14 (15m). Edge rises monotonically with ADX; NY ADX>25 87 tr 53% +0.25R (thirds +0.09/+0.27/+0.36), non-NY ADX>30 143 tr 50% +0.16R. Engine `scalp15` now: signal only if ADX > 25 (NY) / > 30 (other sessions); `adxArr` exported. Node sim 300 d: 236 tr 50.4% +0.16R (+$387/oz) vs 329 tr +0.065R before. SC_STATS updated.
- Scalp window: H4/H1/M15/M5 direction chips (EMA20/50), ADX line ('market dheema — abhi scalp NAHI'), banner shows ADX state.
- Framework items still missing on purpose: 100-point score (would need calibration; not faked), position sizing / daily loss stop (his decision: no blocking), live spread feed (PMEX has no API).
## V25 (11 Dec 2026) — timeframe check + corrections
- Same EMA-pullback + trend rule on every TF (1m-resolved, 300 d): M5 SL$6/TP$9 −0.03…−0.08R (any ADX); M15 SL$10/TP$15 ADX>25 +0.14R, ADX>30 +0.18R (only winner); H1 SL$20/TP$30 (4h trend) −0.09…−0.37R.
- ⭐ LONG pin bar re-test (10 months, 1m): 172 tr, TP 0.75R 51% −0.14R, TP 1.5R 37% −0.14R, all thirds negative → Q_STATS XAU set to 51% → info only (MIN_POP); robot ntfy for ★ only if win ≥ 0.70; OPP_TEST Trend Continuation / Reversal set to 0.51 (hidden).
- Second ChatGPT list tested (/home/claude/lab2/lab3.py, ib.py, ml.py): OTE ~0, Order Block trend +0.02 / counter −0.19, premium/discount 0 / −0.32, failed-breakout fade −0.13, RSI divergence +0.11/−0.23, NY Initial Balance +0.21 only at 08:20/60m (neighbours ~0 → rejected), HistGradientBoosting walk-forward (6 OOS months, 20 features) −0.04…−0.15R and over-confident (pred 0.65 → actual 0.30) → no ML.
- Scalp: runner TP2 $30 (6 h, ~36%, same +0.15–0.17R as TP1) shown as option; decay alarm (live ≥20 trades and win < 40% → soft warning once a day).

## V26 (11 Dec 2026)
- Levels window: only the current-price row (`.ladder .lr.now`) blinks; `.lr.near` rows are a still gold edge (he wants only the zone where the market is to blink).

## V27 (18 Dec 2026) — his review of export 18 Dec
- Export review: popups never fired (MIN_POP 70% > every tested setup after re-tests; popOn key reset OFF in an update). Scanner made duplicate records (Intraday Sell ×4 for one move), History vs Signals disagreed on big-move LIMIT fills (track counted TP in the fill candle), 2 history rows had SL before fill, 'TARGET 1 HIT' hid TP1→BE exits, ~300 log alerts/2 days.
- MIN_POP = 0.50 (his decision), popOn default ON (key `popOn3`), legacy untested composite popups removed; any tap on the popup → `alarmStop()` + `MGAndroid.silence()`.
- 🎯 ANALYSE button (homeCard `#anBtn` → `openAnalyse`, short `tajziaHTML(false)`); 📋 Summary → `openTajzia` (full: why moved — 24h/5d change, DXY 4h, headlines, broken levels; live + next session lean `sessLean` (1h/4h trend, DXY, news, session record from 1h bars); week open/high/low + 6-week average range (4h bars)). Leans are labelled as untested.
- Levels: `keyLevels` = 3 above + 3 below, R3/R4/S3/S4 dropped, levels < $2 apart merged; ladder rows show `lvVerdict` (role BUY/SELL, with/against trend, entry now or wait, plan, invalidation, 2-day held/broke record `lvRecord`).
- Noise: SUDDEN_MOVE not loud, EVENT_SOON only US, `QUIET_RE` (candle patterns, regime change, session 15-min, volume burst) → log only, calibration warning once a day. Scanner `dupOpp` (same type+side within 90 min). hEval: no candle before the fill minute, LIMIT TP not in the fill minute, finals 'TP1 + BE' / 'TP2 + BE'. track.js: LIMIT fill candle counts only the stop.
- Dashboard core: duoCard, tiles, homeCard (Analyse), sigCol; everything else in '📂 More'. dashTabs/qStrip hidden. AI max tokens 4000. Robot ntfy ★ at ≥ 50%.
- Android: Bridge `silence()`, `batteryOk()`, `askBattery()`; home card warns when battery optimisation is on (button opens Android's allow screen).

## UI now (V12.x, design "C")
Icon header (📋 summary, 🤖 AI, 🔔 inbox, ☀ screen-on, 🔊, 📳, ⟳) · live strip (🔴 session ▸, 📰 news ▸, ⚡ signals ▸, 📌 trade ▸, 📊 levels ▸) · gold & silver mini cards · "👉 Abhi kya karein" · Signals (last 4, Open/Summary/I took it/Off) · collapsed detail panels. Tap any box → full-screen reader with large text + "See more"; phone Back closes. Trade card: PKR P/L (oz per lot: gold 1, silver default 10 — **he must confirm**), progress to TP, live notes, 📷 MT5 screenshot (AI reads entry/SL/TP + calibrates PMEX). AI analyst: Gemini or Claude key on the phone, 6-part answers, avatars, 🎤 voice. App health: storage pruning, lag/memory watch, idle auto-refresh.

## Open items
- **Data review pending:** needs his app Export file (☰ → Data & settings → Export). Check the shooting-star signals of 4 Dec afternoon, his 3 trades (2 closed in profit, 1 silver SELL open), and his AI chat for confusion points; improve only what tests confirm.
- Confirm silver contract size (oz per lot) for PKR P/L.
- Known: `track.js` evaluation only counts candles that start after a signal. V13 fixed the hidden `if (!after.length)` crash; time-outs now count by R sign everywhere.
- V13: Firebase project `metal-guardian` (asia-south1, Spark) live, rules published. Pending: he creates his account in the app; then he adds signing Secrets, uninstalls once, installs new APK, logs in. Then delete `android/app/mg-release.jks` from repo.

## V28 (18 Dec 2026) — Galaxy Watch 5 app (`android/wear`, branch watch-v1)
- Separate Wear OS module, **same applicationId `com.metalguardian.app` + same signing key** as the phone app (needed for the Data Layer). apk.yml builds both; artifact/release asset `MetalGuardian-WATCH.apk` (sideload via ADB / Wear Installer; never on the phone).
- `TraderGridFace` = AndroidX canvas watch face "Trader Grid" (legacy API: may be blocked on some One UI Watch versions → same dashboard is also the launcher app `DashActivity`, plus 4 complications for any watch face: price+%, news countdown, session, buyers meter).
- `GridPainter` draws it (design 450×450): 24h session ring (Asia/London/NY, DST-aware, PKT), time, gold price + 24h % (green/red), 26 × 5m candles, buyers/sellers speedometer (taker-buy volume share, last 12 candles), next USD High/Medium news countdown / LIVE, session line, phone status line. Ambient = black, no candles/gauge.
- Watch fetches its own data: Binance fapi ticker + klines (XAUUSDT, no PMEX offset), `data/market.json` (calendar, robot state) every 15 min.
- Phone → watch: `WatchLink` sends `/mg/signal` for notifications tagged `opp-*` (signals, incl. Test button) and `mytrade`, with entry/SL/TP1/TP2/% parsed from the text; `/mg/status` = status line (≤ every 30 s). Watch `SignalListener` → `SignalActivity` big BUY/SELL popup + vibration. Phone notification `setLocalOnly` when the watch app is reachable.
- **V29 (watch independent of the phone):** `WatchMonitor` foreground service (specialUse, partial wake lock, START_STICKY; started by DashActivity, the watch face, boot and a 15-min `Watchdog` alarm; asks for battery-optimisation exemption). Every 20 s live price/candles, every 10 min market.json, every 2 min the robot's `signal-log/signals.json` (tested `robot-zone` / `robot-quality` / `robot-big`, last 30 min) → popup. `Alerts`: high-impact USD news 15 min before + LIVE, 5m big move (>2.5× avg range), London/NY open in 5 min; each once. Phone and robot signals of the same side within 20 min are shown once. Face shows "⌚ watch monitor ON" line.

## V30 (19 Dec 2026) — watch: readable panel, real watch face, battery
- `Panel.kt` = new big Trader Grid panel (no clock): theme rim = mood (buyers ≥55% green, ≤45% red, else gold; active signal overrides), gold price + 24h % pill, 24 × 5m candles, SESSION box (active session, since / left), NEWS box (next USD High/Med, 12-hour time + live countdown), bottom bar (signal or BUYERS/SELLERS %). `Panel.hit` → tap regions; `Panel.detail` → text for `DetailActivity` (big 17sp text, bezel scroll). App (`DashActivity`) shows the panel, no clock; ambient = dim gold/news/session (no clock).
- Alerts: tapping a watch notification opens `DetailActivity` with the full message. SignalActivity text bigger.
- `PanelComplication` (PHOTO_IMAGE / SMALL_IMAGE, 400 px RGB_565) = the whole panel as one picture; SAFE_WATCH_FACES = com.metalguardian.app.face.
- New module `android/face` = **MG Trader Grid** Watch Face Format v1 face (hasCode=false, id `com.metalguardian.app.face`): full-screen slot 0 → PanelComplication, WFF DigitalClock hh:mm 12-hour + day/date/AM-PM on top; Always-On: big dim clock + slot 1 PriceComplication only. Release asset `MetalGuardian-FACE.apk`. apk.yml validates it with google/watchface dwf-validator-cli.
- Battery: WatchMonitor holds the wake lock only while gold trades (`Sessions.goldOpen`, Sun 18:00–Fri 17:00 NY); closed → one check per 30 min; screen off → price every 60 s (on: 20 s); robot signals every 3 min. DashActivity refresh 15 s (ambient 60 s).

## V31 (22 Dec 2026) — watch fixes
- Price: watch reads the phone's status line ("Gold 3,681.40 …", regex case-insensitive since V33 — V31 matched only "GOLD" and never fired), sent every 30 s) and keeps `off` = phone price − Binance (smoothed, valid 12 h) → `Snap.px` shown everywhere, label "PMEX GOLD".
- Alerts: phone `Notifier` forwards every loud/alert notification that is not a signal to the watch (`/mg/note` → `Alerts.note`), phone copy local-only when the watch app is reachable. Watch's own news/big-move/session alerts run only when the phone link is older than 3 min (`phoneLinked`). App bottom line shows "✓ live · 📱 link/nahi" or "⚠ alerts band — tap" → detail with Test alert / turn alerts on.
- Watch face V31: picture = only price (40 px) + 14 candles + mood; session (slot 2, "LONDON · band 10:00 PM" + countdown) and news (slot 3, "6:30 PM · name" + countdown) are WFF text complications with TimeDifference countdowns (tick by themselves, minute steps). Always-On: clock, big price (slot 1), session + news. App ambient (GridPainter) shows the same.
- V32 (same PR): `CandleActivity` — tap the candles on the watch app → candle screen with 5m/15m/30m/1H/4H chips (Binance klines, 18 shown, 40 fetched, refresh 20 s, mood rim), tap a candle → DetailActivity: time (12 h), O/H/L/C (+PMEX offset), size, buyers/sellers %, name (doji/engulfing/hammer/shooting star/marubozu/bull/bear), breakout/breakdown vs previous 10 candles (close beyond = breakout, wick only = 'pakka nahi'), forming-candle minutes left; labelled info only, not a signal.

## V35 (24 Dec 2026) — live tiles + Weekend Bulletin
- Home tiles show a live line and blink by meaning (`tileStates()`): News = next US High event + timer (blink 15 min before → 5 min after, gold); Opportunity = newest active (blink green BUY / red SELL until opened); Trend (M15 `trendRead`) = UP/DOWN + STRONG (|score| ≥ 3) / weak, blinks 30 min after a change and while strong; Levels = price within max($1.5, 0.3×ATR15) of a STRONG level, or a strong level crossed by the last closed 15m candle ("TOOTA"); Order flow = wall ≥8× normal within $3, or 2h taker buyers ≥62% / ≤38%, or volume ≥2×; Meri trade = live P/L.
- 📰 Weekend Bulletin (`wkBulletin`, sheet 'wk'): week O/H/L/C + range vs average week, day by day, 1h/4h/daily trend, US High events of the week with gold's 30-min/2-h move (same-time releases merged), headline mood + DXY week change, weekly pivots R1/R2/S1/S2, next-week range (±0.6 × average week range), break-up/break-down scenarios, next week's US High events, holiday warning. Text A−/A+ and Numbers 1−/1+ (`mg5_u_fs`, `mg5_u_fn`). Opens by itself once per weekend/holiday closure (`mg5_wkSeen` = reopen time), from the closed-market banner and More.

## Status 24 Dec 2026 (end of chat) — start here next time
- Live: V34 redesign (src/js/ui2.js + src/css/v2.css, injected by build.py) + V35 tiles/Weekend Bulletin (PR #29 merged). He is testing it this week and will report back.
- Updating his phone: the WebView lives in the foreground service, so a new site version only loads after **Settings → Apps → Metal Guardian → Force stop** (+ GitHub Pages cache ~10 min). Offered (not built): auto version check every 10 min → reload.
- Watch: he reported the watch still shows the Binance price, not PMEX (after the V33 regex fix). Ask for: watch bottom line (📱 link / nahi), both prices, PMEX mode on phone.
- Security plan agreed (not started): Firebase Hosting deploy (needs his service-account secret) → move APK + watch data URLs (github.io market.json, raw signal-log) to Firebase → make repo private; robot already slimmed (cron every 2 h weekdays). Never put his email/personal info in repo code (public).
- Login gate = same Firebase account as his Phoenix (PSX) app. If he says "email registered nahi", add a "new account" button.
- Test harness: /home/claude/harness/run.py (playwright, review/XAU.json data, fake clock MG_NOW, seed.json history) — rebuild from the V34/V35 notes if the sandbox was reset.
- Known flaky: occasional "reading 'toFixed'" page error in harness, origin not found.
## V36 (24 Dec 2026) — world-angle Bulletin, news importance, order flow
- Robot (`robot.js` now = indicators + engine + **news.js** + main): every run pulls Google News for 9 angles (fed, usdata, dollar, tariff, china, war, politics, cb = central banks/ETF, gold) — `when:7d` on the first run, then `when:2d` — dedupes, scores with `MGN.scoreHeadline`, keeps 21 days in `logbr/news_week.json`, publishes 15 days to `data/news_week.json` (app `loadNewsWeek`, every 30 min).
- ui2: `ANG` (per angle: how it moves gold, background, what pushes up/down, calendar regex), `angleOf`, `impOf` (HIGH/MEDIUM/LOW), `weekNews`, `angleStats`. Bulletin: 30-second khulasa → week result + day by day → every angle (verdict, counts, how it works, top 3 headlines → `wh` sheet with background/See more/related, price agreed or not) + DXY/10Y numbers + CFTC managed money + US calendar with gold 30m/2h → trend + levels (short) → next week per angle (calendar, hot topic last 3 days, up/down triggers) → opinion with every factor's vote. Labelled andaza, headline tilt = word-based.
- News page: legend + coloured importance badges (left border red/orange/grey, corner IMP·HIGH), "Ye kya hai" line, headlines sorted by importance with angle chip → detail sheet; event detail Background + See more includes angle background and up/down triggers.
- Order flow: summary card (who dominates, nearest walls, what to watch, honest: order-flow methods tested ~0 in V21) and moved from the home tiles to More; tile replaced by 🗞️ Bulletin.
- V37: Home order = price+candles → 8 tiles → active opportunities → my trade → "Market kahan ja rahi hai" → Abhi BUY/SELL boxes.
- V38: tablets — v2.css media queries: ≥700px CSS width → body zoom 1.2, full width (no 560px column), sheets up to 820px; ≥1150px → views in `cols` list (home, news, opp, plan, now, levels, flow, hist, more) flow in 2 CSS columns (`#u2v.cols>.u-pg`), banner spans both. Phones (<700px) unchanged.

## V39 (29 Dec 2026) — alerts fixed, sleep watch, trend alarm + full Trend Analysis, where-going, old dashboard gone
- Export 29 Dec review: since V34 scanner opportunities only went to the in-app inbox (`inboxAdd`) — no phone notification/sound. Now `phoneAlert()` (inbox + `new Notification` → MGAndroid.notify + tone) from `watchNew` once per record (strong → loud, else alert; popOn OFF → soft).
- Late signals = phone froze the WebView (28 Dec 18:15–20:45 no alerts in NY, then 2 records at once; 1h-candle alerts 37–50 min late after wake). `beat()` records sleeps > 5 min (`mg5_sleeps`), `justWoke()` (3 min after a wake) marks new records/signals `late` (⏰ label + notification text), Home `sleepBanner()` with battery advice (tap → askBattery).
- `trendWatch()` every 30 s: M15 `trendRead` + ADX(14) (`MGE.adxArr`), needs 2 agreeing reads; new direction or weak→STRONG (|sc|≥3 & ADX≥25) → phoneAlert + Trend window blinking banner 30 min (`U.trW` / `mg5_trW`; first run silent).
- Trend Analysis button → `taFull(tf)`: every TF (trend, ADX, Supertrend, EMA20/50), structure (HH/HL…, trend line, CHoCH warning), momentum (strength gauge value, RSI, Choppiness), 6 S/R levels strong/weak with held/broke, plan (entry/SL/TP1/TP2 pips, far-entry warning, invalidation), tested 🟣 scalp-rule checklist. Sections 1–5 labelled untested.
- Home market card: mini speedometer (`gaugeSVG`), tap → sheet `where` (`whereHTML`: gauge, direction points, 15m/1h/4h ranges with pUp, next test + ETA, up/down levels with 1h %, 15-min momentum) — model estimates, labelled.
- Old dashboard removed: no `legacy`/Wapas. Pages settings/report/journal/risk/inbox are hosted inside the new UI (`HOSTS`, `hostNow`/`unhost` move the original `#v-*` node into `#u2host`; settings also hosts the `.pmpanel` PMEX calibration; "advanced (old) screens" checkbox hidden). More also opens 🟣 Scalp window and MT5 chart overlays (`U.overlay` guards popstate).
- news.js `NOISE` filter (movies/“Secret Wars”, local “gold rate today” pages) → score 0, not relevant/breaking. Export version 39.0. Debug hooks `__u2go`, `__u2put`.

## V40 (29 Dec 2026) — watch: simple face, own signal checks
- He confirmed (photos 29 Dec) the watch now shows the PMEX price, link ✓ and phone signals.
- Trader Grid canvas face: screen-on and Always-On both use the always-on layout (`drawAmbient(bright)`: PMEX price + %, session + timer, next USD news + timer) with a small digital clock at the bottom; screen-on = brighter, active signal replaces the "PMEX GOLD" label. Candles/gauge picture removed from the face (still in the watch app). Tap anywhere → `DashActivity`.
- `WatchEngine` (called from `WatchMonitor` loop, once per closed 15m candle, Binance 15m × 400): 🟣 scalp rule identical to `E.scalp15` (EMA80/320 trend, EMA9/21, EMA21 touch, ADX14 > 25 NY / > 30 other) → `Alerts.signal` popup (entry/SL $10/TP $15/TP2 $30, PMEX offset added); M15 trend (EMA20/50, 2 closed candles agree, ADX ≥ 20) change → note when the phone link is down; `trDir/trAdx` shown on the panel bottom bar and in its detail.
- Alerts: big move also when a 5m candle range ≥ $12. Sessions: close/open times rounded up to the minute (was "band 9:59 PM").

## V41 (29 Dec 2026) — phone native engine (screen off, no stopping)
- `android/app/.../NativeEngine.kt`: runs inside the app process from `MonitorService` pulse (every 20 s, own thread, only while gold trades), independent of the WebView. Binance 5m/15m klines + `data/market.json` calendar. Checks: 🚨 big move (closed 5m ≥ $12 or > 2.5× avg, or ≥ $15 in 15 min), 🟣 scalp (same rule as `E.scalp15`/`WatchEngine`, SL $10 TP $15 TP2 $30), M15 trend change (EMA20/50, ADX ≥ 20), USD High news 15 min before + LIVE. **Alerts only when the web page is silent > 45 s** (`MonitorService.lastBeat`), so no doubles. PMEX offset learned from the web status line. Dedupe keys in prefs `mg_native` (3 days).
- `KeepAlive` receiver: AlarmManager `setAndAllowWhileIdle` every ~10 min → restarts MonitorService if killed. WebView renderer priority IMPORTANT (API 26+).
- `Health` log (prefs `mg_health`, 200 rows): page silent/reloaded, renderer crash, whole-app freeze > 60 s, native alerts. Bridge `health()`, `nativeOk()`, `appVersion()` (=41).
- Web: red "⛔ Data ruka" strip when the live price is > 20 s old (market open); still stale after 60 s while visible → `location.reload()` (max once per 5 min, sessionStorage `mgStaleRl`). More → 🩺 App ki sehat (`vHealth`): price, engine, battery, merged log (native + JS sleeps). Export 41.0.
- Note: `sw.js` has been an empty file since V26 (no cache-name to bump; empty service worker = no offline cache, pages always fresh).
- V41b: engine every 20 s, takes over after 45 s of page silence; Health logs any app freeze > 30 s. KeepAlive alarm is silent (system timer, no sound).
- V41c: MainActivity asks for battery Unrestricted on every open (max once per 20 min) until allowed; if background-restricted → opens app details page.

## V42 (29 Dec 2026) — one move = one alert, quiet weak ideas, news noise, scalp slope filter
- Export 29 Dec review: one SELL move gave 4 ⭐ popups (pattern → failed → new pattern → confirmed) + a scanner Range SELL in the same minute; weak/against-trend scanner ideas rang the phone (V39 `watchNew` had no weak filter: against-trend Range 1 win / 7 SL); GDELT headlines ("Nostradamus predicts war", "Latvia electricity tariff", "Which wars could break out in 2027?") marked BREAKING; history P/L stayed $0 while TP2 was hit; track.js LIMIT fill had BUY/SELL sides swapped (instant fake big-move "wins").
- Fixes: `popRecent/popMark` (LS `lastPop`, per side) — ⭐ later stages or another ⭐ same side within 90 min → inbox update only (`qpop`); scanner: weak / acc < 0.5 → list only (`r.quiet`), same-side alert in last 60 min → list only, late + price moved > $3 → inbox "⏰" only; scalp + big move mark `lastPop`. news.js `SPEC` (questions, predictions, explainers, "have failed") never BREAKING and score ×0.3; war/tariff words need an action verb (`ACT_WAR`, `ACT_TARIFF`) or a core macro word. hEval shows locked P/L at T1 (50%) / T2. track.js fill = price travels to the entry.
- Research (/home/claude/lab3, Binance 1m 2 Feb – 28 Dec 2026 for XAU/XAG/EURUSDT/BTC/PAXG via `research-1m` → branch `k1m-data` `of/*_1m.csv.gz`; XAU has taker-buy `tb`): hour-of-day seasonality walk-forward +0.07R decaying; daily range exhaustion fade/follow ≤ +0.08 (n 80); news-time spike follow/fade ~0; weekend Binance move fade at Sunday open n 21 (too few); 15m streaks ≤ 0; 1m liquidation candles −0.09; cross-asset lead-lag: silver residual leads gold (corr +0.03 over 15 min) but after $0.60 cost ≤ +0.06R → rejected; EUR/BTC/PAXG no lead (gold leads EUR); big-move 50% pullback 1m-resolved −0.05R (with trend −0.15).
- What passed: 🟣 scalp + 1h trend-slope filter (EMA80 on 15m now vs 4 bars ago agrees with the trade). Tier 1 (ADX > 25 NY / > 30): 133 tr 52% +0.20R (was 147 tr 48% +0.12R), both halves positive, robust for slope windows 2–16. Tier 2 'HALKA' (ADX 20–25 NY / 25–30): 116 tr 47% +0.09R, first third negative → soft alert only, labelled. Engine `scalp15` returns `tier`, `slope`, `slopeOk`; SC_STATS.t2. Native engine (tier 2 = alert) and watch (tier 1 only) use the same filter. 10/20/30-min versions failed out of sample.
- Android appVersion 42.

## V43 (29 Dec 2026) — signal "science", crowd positioning A+, pulse-driven UI work, login gate
- Every signal popup/notification starts with `🎯 TP1 chance ~X% (test) · TYPE · ⏱ hold` and 🔬 lines on WHY it is SCALP / LONG / INTRADAY (`SCI`, `sciHead`, `window.__mgSci`). Scanner notifications: test % or this phone's live record per type (`liveRec`, ≥ 5 closed), type + horizon (`oppHorizon`); opp sheet has a "🔬 kyun?" card.
- Health screenshot 29 Dec: "page so gaya" 6–66 min all day while native pulse ran (no 📱/🌐 lines) → ui2's 1-s setInterval is throttled in a hidden WebView, so `watchNew` (scanner phone alerts), `trendWatch` and `beat` stalled. Now `uTick()` also runs from `window.__mgPulse` (service, every 5 s).
- Login gate shown on every open: now a device with `mg5_authUid` opens directly; gate only if Firebase says signed out (4 s grace).
- Research V43 (Binance metrics 5-min: `research-1m` → branch `pos-data` `of/xauusdt_metrics.csv.gz` (open interest, top-trader & all-account long/short, taker ratio) + funding): standalone crowd/OI/taker signals ≤ 0 after cost; but as a FILTER on 🟣 tier-1 scalp, dv = z(top traders L/S positions) − z(all accounts L/S), 7-day z, signed by trade: dv > 1 → 69 tr 58% +0.37R (train +0.30 / test +0.43, thirds all +); dv ≤ 1 → 64 tr ~46% ≈ 0. Live: `loadPos()` every 5 min (fapi /futures/data/topLongShortPositionRatio + globalLongShortAccountRatio, 30m×337 + 5m latest), `posGrade(dir)`, `POS_STATS`. Tier 1 + A+ = loud "🟣 A+ SCALP"; tier 1 without crowd confirm = soft "HALKA"; no positioning data → old tier-1 behaviour. Native engine `posDv()` same grading. appVersion 43.

## V44 (29 Dec 2026) — Market Mode + breakout radar (his "don't be blind to breakouts" request)
- Research /home/claude/lab3/r1–r3.py (Binance 15m/1m 22 Feb – 28 Dec, weekdays; OI from pos-data): a tight 4h range (squeeze) is followed by SMALL moves (P(big next 2h) 0–8%), wide range → 40%; NY 08–10 = 75% big-move rate. Next-2h range model (ATR16 quintile × NY hour, fit Feb–Jul) on Aug–Dec: MAE $8.3 vs $10.9, corr 0.51; predicted ≥ $35 → 56% big move (> $33), < $15 → 3%. Breakouts (15m close outside 4h range, n 1215): 36% run +$10, 58% fall back; no volume 71% fail, vol ≥ 2× 46/49, after squeeze 72% fail. OI/taker direction did not separate real from fake. Trading breakouts (follow, fade, failed-breakout re-entry) all lost after cost (fade after squeeze 75 tr +0.2R, too few). Scalp tier-1 by mode: no clear split.
- Engine: `VM` (edges, 5×24 table, pBig, breakout stats), `volMode(B15, now)` → {pred, pBig, mode VOLATILE/ACTIVE/NORMAL/QUIET, squeeze}, `breakoutRead(B15, now)` → first 15m close outside the 4h range with volume class and tested run/fail %.
- ui2: `modeCard()` on Home (after tiles) and Abhi ka jaiza (with 🔬 test note), `modeWatch()` from `uTick` every 30 s: mode change to/from VOLATILE → alert; breakout → soft (alert when volume ≥ 2×) "📣 Breakout … test: X% chala, Y% wapas — peeche mat bhaagein" (info, not a signal). Order-flow card labelled "sirf Binance".

## V45 (29 Dec 2026) — big Home boxes + Science page
- Home after the price card: `newsBox()` (🆕 what's new, dismiss → LS `newSeen` = `NEWV`), big `modeCard(false, true)` (mode-coloured border, tap → science), 2-col `boxRadar()` (last breakout ≤ 2 h from LS `boLast` with tested fail/run %, else the 4h range) + `boxCrowd()` (crowd vs top-trader long %, dv, which side A+). More → 🔬 Science & Actions (`vSci`, view `sci`): per feature "🔬 Science" (tested numbers) + "👉 Aap kya karein". CSS `.u-big`, `.u-big2`.
- V46: whole-app size via CSS var --uz on body (default 1.12 on phones, tablets ×1.09); More → 🔠 Size cycles Normal/Bara/Aur bara/Bohat bara (LS uiZoom).
- V47: he found the V45 boxes too wordy/repetitive. Boxes are now compact `bx()` = coloured border + one key line + one 👉 action + 'Summary ›' (act 'sum' → sheet `sumSheet(key)`: 'Kya hai' + 'Rule' bullets from `SUM`). 'Naya kya hai' box removed; More → 🔬 Summary & Rules lists all SUM entries. Keep future Home additions in this format.
- V48: he wanted the new features to work like the other tiles (no 'Summary' label, no separate cards). Home tiles are now 12: + 🧭 Market Mode, 📣 Breakout, 👥 Bheed (tap → sheet `sum`: live card + Kya hai + Rule) and 🟣 Scalp (tap → scalp window); live lines from `newTiles()`. `bx()` cards are fully tappable, no Summary button.
- V49: Market Mode / Breakout / Bheed merged into ONE tile 🧭 Market Halat (priority: fresh breakout ≤2h > 🏅 A+ crowd > mode). Tap → `halatSheet()`: Abhi kya hai · 👉 Kya karein · ⚠️ Consequences (tested numbers) + other two states as tappable cards. Home tiles = 10 (Scalp stays separate).

## V50 (30 Dec 2026) — no alarm on the 29 Dec fall (my bug)
- 29 Dec PKT: 3,628 → 3,550 (14:30 → 00:30). BARA MOVE should have rung at 15:35 (−$16.8/15 min) and 20:20 (5m −$12); 🟣 scalp gave nothing (one-way move, no EMA21 pullback). Cause: NativeEngine only rang when the page was silent, but the page kept sending status (lastBeat) while its price stream was dead → nobody rang.
- Fix: native counts the page asleep if silent > 45 s OR the status-line price unchanged > 90 s (then also reloads the WebView, max 1/5 min). Big move: native ALWAYS checks (45 s after the 5m close) unless the page rang 'BARA MOVE' in the last 10 min (`Bridge.notify` → `NativeEngine.fromWebNotify`). Scalp: page gets 60 s, else native rings. New native-only alarm 📉/📈 LAMBI GIRAWAT/CHARHAI: closed 5m, ≥ $20 in 1 h or ≥ $30 in 2 h, once per hour per direction (info, not a signal) — on 29 Dec it would ring 15:40, 20:25, 21:30.
- ☀ Screen ON back in the ui2 header (`u2wake` → old `#wakeBtn`); Android remembers it (prefs `mg_ui.keepOn`, re-applied in MainActivity.onResume and wakeOn() at start). appVersion 50.

## V51 (30 Dec 2026) — MT5 bot, step 1 (screen map)
- His plan (agreed, demo account first, phone = Samsung S10 Plus with MT5 auto-update OFF): bot taps MT5 Android via Accessibility; trades EVERY app signal, one trade at a time, switches when a new signal's tested expectancy beats the open trade's remaining expectancy by more than ~$0.60 cost, priority Scalp/Intraday/Long = option B (preferred, others still taken), SL always required (I refused a no-SL option), daily loss stop + 🛑 button suggested, every trade logged. I told him only 🟣 scalp tier-1 is tested positive.
- Step 1 built: `MgAccess` AccessibilityService (packageNames net.metaquotes.metatrader5, res/xml/mg_access.xml), map mode (prefs `mg_bot.map`) dumps each distinct MT5 screen's node tree (class, #id, text, [desc], {C E S K x}, bounds) to filesDir/mt5_map.txt (≤ 40 screens). Bridge botAccessOk/botOpenAccess/botMap/botMapOn/botMapCount/botMapText/botOpenMt5; More → 🤖 Bot (`vBot`). appVersion 51. NO taps yet — next step uses his mt5_naqsha.txt.

## V52 (30 Dec 2026) — MT5 bot, step 2 (trading on demo)
- His 2 map files (30 Dec): MT5 Android ids — Quotes rows `#symbol_view` > `#symbolName` "GO1OZ-FE27" (also GO100OZ — prefix must be "GO1OZ-"), New Order `#nav_order`: `#param_title` "Exchange Execution", `#amount_edit`, SL/TP `#sl|#tp > #price_edit`, `#button_buy/#button_sell`; result overlay `#process_success_text` "Done", `#process_status_text`, `#process_close_btn`; Trade tab `#bottom_bar_trade` → bottom sheet with `#position_card` (`#position_id` "#4359809", `#position_type_volume` "Buy 1.00", `#position_profit` PKR), actions "Close position"/"Modify position" (`#action_text`), modify `#sl_input/#tp_input/#stops_mode_price/#sltp_modify_btn`, close `#close_btn` → dialog `#button1` OK. Demo balance 100,000 PKR; 1 lot $1 ≈ 276 PKR.
- `Bot.kt` (brain, prefs `mg_bot`: on, demo tick required, prio scalp/intra/long, lot, maxSL/day default 5, sym prefix, drift $2): `signal()` skips LIMIT/big, expired, bad SL/TP, price > drift away, daily SL limit; switch if prio type (newEV>0) or newEV > remaining EV of open trade + $0.60. `tick()` (from NativeEngine.run every 20 s) → TP/SL crossed → `check` job, hold over → `close`, every 15 min check. Trades + events logged (200/150).
- `MgAccess` hands: worker thread queue jobs open/close/check, finds nodes by id across `windows`, taps (ACTION_CLICK or gesture), ACTION_SET_TEXT, verifies lot + SL text before pressing, reads "Done"/error words, verifies new position in Trade tab, opens Modify to confirm SL (sets it if missing), returns to Metal Guardian. Feed: ui2 `botFeed(r)` for every new active HDB record (signals + scanner) + native scalp. UI in More → 🤖 Bot (`botPanel`). appVersion 52. Phone must stay unlocked/screen on.
