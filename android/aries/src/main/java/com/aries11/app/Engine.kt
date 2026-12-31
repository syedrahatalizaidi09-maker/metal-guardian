package com.aries11.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.sign

/**
 * Aries11 eyes: every 20 s reads Binance gold (1m/5m/15m/1h), the robot's market.json (USD calendar, DXY, US10Y,
 * COMEX gold → PMEX difference), the robot's news_week.json (headlines), and Binance crowd positioning.
 * Builds the full picture ("har angle") and, on each closed candle, checks the two TESTED entry models:
 *   🟣 SCALP  (15m EMA pullback + 1h trend + slope + ADX)   ·   🧪 BURST (5m 2× range + 2× volume + trend + ADX>25)
 * Context that is NOT tested is shown to the user but only the tested blocks (QUIET mode, US High news) stop trades.
 */
object Engine {
    @Volatile var ctx: JSONObject = JSONObject()
    @Volatile var px = Double.NaN; @Volatile var pxAt = 0L          // Binance last price
    @Volatile var atr5 = 3.0; @Volatile var atr15 = 6.0
    // V58: what the bot looks at when it decides (5m EMA21 slope over 3 candles, 12-candle taker-buy share, last closed 5m close vs EMA21, 15m ADX)
    @Volatile var sl21 = 0.0; @Volatile var tbr = 0.5; @Volatile var c5 = 0.0; @Volatile var e21v = 0.0; @Volatile var c5t = 0L; @Volatile var adx15 = 0.0
    @Volatile private var fastBusy = false; private var lastFast = 0L
    /** V58: while a trade is open, live price every 3 s → Brain.tick (SL/TP/news/time handled within seconds) */
    fun fast(c: Context) { val now = System.currentTimeMillis(); if (fastBusy || now - lastFast < 3000 || now - lastRun < 2000) return
        val o = Brain.open(c) ?: return; if (o.optBoolean("doubt") || o.optString("model") == "EXTERNAL") return; lastFast = now; fastBusy = true
        Thread { try { px = Net.price(); pxAt = System.currentTimeMillis(); Brain.tick(c.applicationContext) } catch (_: Throwable) { } finally { fastBusy = false } }.start() }
    @Volatile private var offC = Double.NaN; @Volatile private var offCAt = 0L   // COMEX − Binance (robot data)
    @Volatile var offF = Double.NaN; @Volatile var offFAt = 0L                    // learned from MT5 itself (fill / sheet bid)
    @Volatile var spread = Double.NaN
    /** V60: MT5's own SELL (bid) / BUY (ask) from the position sheet → offset = bid − Binance (same meaning as Metal Guardian's PMEX calibration) */
    fun mt5Quote(c: Context, bid: Double, ask: Double) { val now = System.currentTimeMillis(); if (px.isNaN() || now - pxAt > 30_000 || bid <= 0 || ask < bid || ask - bid > 5) return
        val o = bid - px; if (abs(o) > 60) return; spread = ask - bid
        offF = if (!offF.isNaN() && now - offFAt < 3600_000L) offF * 0.7 + o * 0.3 else o; offFAt = now
        Store.sp(c).edit().putFloat("offF", offF.toFloat()).putLong("offFAt", now).putFloat("spread", spread.toFloat()).apply()
        Cloud.maybePush(c, offF, spread) }
    fun restore(c: Context) { val p = Store.sp(c); if (offF.isNaN() && System.currentTimeMillis() - p.getLong("offFAt", 0) < 12 * 3600_000L) { offF = p.getFloat("offF", Float.NaN).toDouble(); offFAt = p.getLong("offFAt", 0) }
        if (spread.isNaN()) spread = p.getFloat("spread", Float.NaN).toDouble() }
    private var last15 = 0L; private var last5 = 0L; private var lastMk = 0L; private var lastNw = 0L; private var lastPos = 0L
    private var events: List<Pair<Long, String>> = emptyList(); private var dxy4 = Double.NaN; private var tnx4 = Double.NaN
    private var heads: List<JSONObject> = emptyList(); @Volatile var dv: Double? = null
    @Volatile private var running = false; private var lastRun = 0L

    fun off(): Double { val now = System.currentTimeMillis()
        return if (!offF.isNaN() && now - offFAt < 12 * 3600_000L) offF else if (!offC.isNaN() && now - offCAt < 6 * 3600_000L) offC else 0.0 }
    fun offSrc(): String { val now = System.currentTimeMillis(); return if (!offF.isNaN() && now - offFAt < 12 * 3600_000L) "MT5" else if (!offC.isNaN() && now - offCAt < 6 * 3600_000L) "COMEX" else "nahi (0)" }
    fun pmex(): Double = if (!px.isNaN() && System.currentTimeMillis() - pxAt < 120_000) px + off() else Double.NaN
    fun newsBlock(now: Long, before: Long, after: Long): String? { for ((t, n) in events) { val d = t - now; if (d in -after..before) return n }; return null }

    fun tick(c: Context) { val now = System.currentTimeMillis(); if (running || now - lastRun < 20_000) return; lastRun = now; running = true
        Thread { try { run(c.applicationContext) } catch (e: Throwable) { Store.log(c, "Engine ghalti: ${e.javaClass.simpleName} ${e.message?.take(60)}") } finally { running = false } }.start() }

    private fun run(c: Context) { restore(c)
        val now = System.currentTimeMillis(); val open = T.goldOpen(now)
        val m1 = try { Net.klines("1m", 30) } catch (_: Exception) { emptyList() }
        if (m1.isNotEmpty()) { px = m1.last().c; pxAt = now }
        if (now - lastMk > 10 * 60_000L) try { mk(now); lastMk = now } catch (_: Exception) { }
        if (now - lastNw > 30 * 60_000L) try { nw(now); lastNw = now } catch (_: Exception) { }
        if (now - lastPos > 5 * 60_000L) { dv = posDv(); lastPos = now }
        val B15 = try { Net.klines("15m", 400).filter { it.t + 900_000L <= now } } catch (_: Exception) { emptyList() }
        val B5 = try { Net.klines("5m", 60).filter { it.t + 300_000L <= now } } catch (_: Exception) { emptyList() }
        val H1 = try { Net.klines("1h", 60) } catch (_: Exception) { emptyList() }
        if (B15.size < 330 || B5.size < 25) { Brain.tick(c); return }
        val cl = B15.map { it.c }.toDoubleArray(); val i = cl.size - 1; val b = B15[i]
        val e9 = Ind.ema(cl, 9); val e21 = Ind.ema(cl, 21); val e80 = Ind.ema(cl, 80); val e320 = Ind.ema(cl, 320); val ax = Ind.adx(B15)
        atr15 = Ind.atr(B15, i, 14); atr5 = Ind.atr(B5, B5.size - 1, 20); adx15 = ax[i]
        run { val c5a = B5.map { it.c }.toDoubleArray(); val e = Ind.ema(c5a, 21); val n = e.size - 1; sl21 = e[n] - e[n - 3]; e21v = e[n]; c5 = c5a[n]; c5t = B5[n].t + 300_000L
            val L = B5.takeLast(12); val v = L.sumOf { it.v }; tbr = if (v > 0) L.sumOf { it.tb } / v else 0.5 }
        val trd = sign(e80[i] - e320[i]).toInt(); val slope = sign(e80[i] - e80[i - 4]).toInt()
        val (mode, pred) = Rules.mode(B15, T.nyHour(now))
        // levels (context): today / yesterday high-low from 1h bars (PKT day)
        val today = T.day(now); val yd = T.day(now - 86400_000L)
        val tH = H1.filter { T.day(it.t) == today }; val yH = H1.filter { T.day(it.t) == yd }
        val h1c = H1.map { it.c }.toDoubleArray(); val h1Trend = if (h1c.size > 21) sign(Ind.ema(h1c, 9).last() - Ind.ema(h1c, 21).last()).toInt() else 0
        val o = off(); val nb = newsBlock(now, 10 * 60_000L, 10 * 60_000L); val nx = events.firstOrNull { it.first > now }
        val tilt = heads.sumOf { it.optDouble("s", 0.0) }
        ctx = JSONObject().put("t", now).put("open", open).put("px", if (px.isNaN()) JSONObject.NULL else px + o).put("off", o).put("offSrc", offSrc())
            .put("mode", mode).put("pred", pred).put("adx", ax[i]).put("trend1h", trd * (if (slope == trd) 1 else 0)).put("slope", slope).put("h1", h1Trend)
            .put("ema", if (e9[i] > e21[i]) 1 else -1).put("atr5", atr5).put("atr15", atr15).put("session", Rules.sess(now)).put("ny", T.nyOpen(now))
            .put("dv", dv ?: JSONObject.NULL).put("dxy4", if (dxy4.isNaN()) JSONObject.NULL else dxy4).put("tnx4", if (tnx4.isNaN()) JSONObject.NULL else tnx4)
            .put("news", nb ?: JSONObject.NULL).put("next", if (nx != null) JSONObject().put("t", nx.first).put("n", nx.second) else JSONObject.NULL)
            .put("tilt", tilt).put("heads", JSONArray(heads.take(4).map { JSONObject().put("x", it.optString("title")).put("s", it.optDouble("s")).put("t", it.optLong("t")) }))
            .put("todayH", tH.maxOfOrNull { it.h }?.plus(o) ?: JSONObject.NULL).put("todayL", tH.minOfOrNull { it.l }?.plus(o) ?: JSONObject.NULL)
            .put("ydH", yH.maxOfOrNull { it.h }?.plus(o) ?: JSONObject.NULL).put("ydL", yH.minOfOrNull { it.l }?.plus(o) ?: JSONObject.NULL)
            .put("next15", (b.t + 1800_000L) - now).put("next5", (B5.last().t + 600_000L) - now)
        Brain.tick(c)
        if (!open) return
        val blocked = if (mode == "QUIET") "QUIET market" else if (nb != null) "news: $nb" else null
        // 🟣 SCALP — once per closed 15m candle (same rule as Metal Guardian E.scalp15, tier 1 only)
        if (b.t != last15 && now - (b.t + 900_000L) < 4 * 60_000L) { last15 = b.t
            val sc = Rules.scalp(B15, T.nyOpen(b.t), dv)
            if (sc == null && Brain.settings(c).optBoolean("r1")) Rules.r15(B15)?.let { g -> val s = sigJson(g, "R15:${b.t}", o); val nb15 = newsBlock(now, 15 * 60_000L, 15 * 60_000L)
                if (nb15 != null) Store.log(c, "⏭ 🔶 R1-15m ${s.getString("side")} — news: $nb15") else Brain.signal(c, s) }
            sc?.let { g -> val s = sigJson(g, "SC:${b.t}", o).put("aplus", g.ev > 2)
                val ss = Rules.sess(now)
                if (blocked != null) Store.log(c, "⏭ 🟣 ${s.getString("side")} — $blocked") else if (!Rules.allowed("SCALP", ss)) Store.log(c, "⏭ 🟣 ${s.getString("side")} — $ss mein SCALP band (test: dono hisson mein ghaata)") else Brain.signal(c, s) } }
        // 🧪 BURST — once per closed 5m candle. V63: with 🔶 R1 ON the burst goes to R1 as "R1B" (own record) and R1's own rule runs too.
        val k = B5.last()
        if (k.t != last5 && now - (k.t + 300_000L) < 2 * 60_000L) { last5 = k.t
            val r1on = Brain.settings(c).optBoolean("r1"); val nb15 = newsBlock(now, 15 * 60_000L, 15 * 60_000L)   // R1 layer 1: ±15 min of US High news
            Rules.burst(B5, B15.filter { it.t + 900_000L <= k.t + 300_000L })?.let { g ->
                if (r1on) { val s = sigJson(g.copy(model = "R1B"), "R1B:${k.t}", o); if (nb15 != null) Store.log(c, "⏭ 🔶 R1-Burst ${s.getString("side")} — news: $nb15") else Brain.signal(c, s) }
                else { val s = sigJson(g, "BU:${k.t}", o); if (blocked != null) Store.log(c, "⏭ 🧪 ${s.getString("side")} — $blocked") else Brain.signal(c, s) } }
            if (r1on) Rules.r1(B5, Rules.sess(k.t + 300_000L), tilt)?.let { g -> val s = sigJson(g, "R1:${k.t}", o)
                if (nb15 != null) Store.log(c, "⏭ 🔶 R1 ${s.getString("side")} — news: $nb15") else Brain.signal(c, s) } }
    }

    private fun sigJson(g: Rules.Sig, id: String, o: Double) = JSONObject().put("id", id).put("model", g.model).put("side", if (g.d > 0) "BUY" else "SELL").put("d", g.d)
        .put("entry", g.entry + o).put("sl", g.sl).put("why", g.why).put("ev", g.ev)
    private fun mk(now: Long) {
        val m = JSONObject(Net.get("https://syedrahatalizaidi09-maker.github.io/metal-guardian/data/market.json?t=" + now / 600000))
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ENGLISH); val cal = m.optJSONArray("calendar") ?: JSONArray()
        events = (0 until cal.length()).mapNotNull { cal.optJSONObject(it) }.mapNotNull { e -> val tm = try { iso.parse(e.optString("date"))?.time ?: 0L } catch (_: Exception) { 0L }
            if (e.optString("country") == "USD" && e.optString("impact") == "High" && tm > now - 3600_000) tm to e.optString("title") else null }.sortedBy { it.first }
        val ser = m.optJSONObject("series") ?: JSONObject()
        fun ch4(k: String): Double { val a = ser.optJSONArray(k) ?: return Double.NaN; if (a.length() < 50) return Double.NaN
            val l = a.getJSONArray(a.length() - 1); if (now - l.getLong(0) > 40 * 60_000L) return Double.NaN; return l.getDouble(1) - a.getJSONArray(a.length() - 49).getDouble(1) }
        dxy4 = ch4("dxy"); tnx4 = ch4("tnx")
        val gc = ser.optJSONArray("gc"); if (gc != null && gc.length() > 0) { val l = gc.getJSONArray(gc.length() - 1); val t = l.getLong(0)
            if (now - t < 6 * 3600_000L) { val k = Net.klines("5m", 2, t); if (k.isNotEmpty() && abs(k[0].t - t) < 300_000L) { val dd = l.getDouble(1) - k[0].c; if (abs(dd) < 60) { offC = dd; offCAt = now } } } }
    }
    private fun nw(now: Long) { val n = JSONObject(Net.get("https://syedrahatalizaidi09-maker.github.io/metal-guardian/data/news_week.json?t=" + now / 1800000))
        val items = n.optJSONArray("items") ?: JSONArray()
        heads = (0 until items.length()).mapNotNull { items.optJSONObject(it) }
            .filter { now - it.optLong("t") < 12 * 3600_000L && abs(it.optDouble("s", 0.0)) >= 0.3 }.sortedByDescending { it.optLong("t") }.take(8) }
    private fun posDv(): Double? = try {
        fun arr(ep: String, per: String, lim: Int) = JSONArray(Net.get("https://fapi.binance.com/futures/data/$ep?symbol=XAUUSDT&period=$per&limit=$lim"))
        fun z(ep: String): Double { val h = arr(ep, "30m", 337); val n = arr(ep, "5m", 2); val xs = (0 until h.length() - 1).map { h.getJSONObject(it).getString("longShortRatio").toDouble() }
            val mu = xs.average(); val sd = Math.sqrt(xs.sumOf { (it - mu) * (it - mu) } / (xs.size - 1)); return (n.getJSONObject(n.length() - 1).getString("longShortRatio").toDouble() - mu) / (if (sd > 0) sd else 1.0) }
        z("topLongShortPositionRatio") - z("globalLongShortAccountRatio") } catch (_: Exception) { null }
}
