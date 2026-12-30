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
    @Volatile private var offC = Double.NaN; @Volatile private var offCAt = 0L   // COMEX − Binance (robot data)
    @Volatile var offF = Double.NaN; @Volatile var offFAt = 0L                    // learned from a real MT5 fill
    private var last15 = 0L; private var last5 = 0L; private var lastMk = 0L; private var lastNw = 0L; private var lastPos = 0L
    private var events: List<Pair<Long, String>> = emptyList(); private var dxy4 = Double.NaN; private var tnx4 = Double.NaN
    private var heads: List<JSONObject> = emptyList(); @Volatile var dv: Double? = null
    @Volatile private var running = false; private var lastRun = 0L

    fun off(): Double { val now = System.currentTimeMillis()
        return if (!offF.isNaN() && now - offFAt < 12 * 3600_000L) offF else if (!offC.isNaN() && now - offCAt < 6 * 3600_000L) offC else 0.0 }
    fun offSrc(): String { val now = System.currentTimeMillis(); return if (!offF.isNaN() && now - offFAt < 12 * 3600_000L) "MT5 fill" else if (!offC.isNaN() && now - offCAt < 6 * 3600_000L) "COMEX" else "nahi (0)" }
    fun pmex(): Double = if (!px.isNaN() && System.currentTimeMillis() - pxAt < 120_000) px + off() else Double.NaN
    fun newsBlock(now: Long, before: Long, after: Long): String? { for ((t, n) in events) { val d = t - now; if (d in -after..before) return n }; return null }

    fun tick(c: Context) { val now = System.currentTimeMillis(); if (running || now - lastRun < 20_000) return; lastRun = now; running = true
        Thread { try { run(c.applicationContext) } catch (e: Throwable) { Store.log(c, "Engine ghalti: ${e.javaClass.simpleName} ${e.message?.take(60)}") } finally { running = false } }.start() }

    private fun run(c: Context) {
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
        atr15 = Ind.atr(B15, i, 14); atr5 = Ind.atr(B5, B5.size - 1, 20)
        val trd = sign(e80[i] - e320[i]).toInt(); val slope = sign(e80[i] - e80[i - 4]).toInt()
        // Market Mode (tested V44): ATR16 quintile × NY hour → expected 2 h range
        val a16 = B15.takeLast(16).map { it.h - it.l }.average(); val q = Ind.VM_EDGES.count { a16 > it }; val pred = Ind.VM_TAB[q][T.nyHour(now)]
        val mode = if (pred >= 35) "VOLATILE" else if (pred >= 25) "ACTIVE" else if (pred >= 15) "NORMAL" else "QUIET"
        // levels (context): today / yesterday high-low from 1h bars (PKT day)
        val today = T.day(now); val yd = T.day(now - 86400_000L)
        val tH = H1.filter { T.day(it.t) == today }; val yH = H1.filter { T.day(it.t) == yd }
        val h1c = H1.map { it.c }.toDoubleArray(); val h1Trend = if (h1c.size > 21) sign(Ind.ema(h1c, 9).last() - Ind.ema(h1c, 21).last()).toInt() else 0
        val o = off(); val nb = newsBlock(now, 10 * 60_000L, 10 * 60_000L); val nx = events.firstOrNull { it.first > now }
        val tilt = heads.sumOf { it.optDouble("s", 0.0) }
        ctx = JSONObject().put("t", now).put("open", open).put("px", if (px.isNaN()) JSONObject.NULL else px + o).put("off", o).put("offSrc", offSrc())
            .put("mode", mode).put("pred", pred).put("adx", ax[i]).put("trend1h", trd * (if (slope == trd) 1 else 0)).put("slope", slope).put("h1", h1Trend)
            .put("ema", if (e9[i] > e21[i]) 1 else -1).put("atr5", atr5).put("atr15", atr15).put("session", T.session(now)).put("ny", T.nyOpen(now))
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
            val d = if (trd > 0 && e9[i] > e21[i] && b.l <= e21[i] && b.c > e9[i]) 1 else if (trd < 0 && e9[i] < e21[i] && b.h >= e21[i] && b.c < e9[i]) -1 else 0
            val need = if (T.nyOpen(b.t)) 25.0 else 30.0
            if (d != 0 && slope == d && ax[i] > need) { val ap = dv != null && dv!! * d > 1
                val s = JSONObject().put("id", "SC:${b.t}").put("model", "SCALP").put("side", if (d > 0) "BUY" else "SELL").put("d", d).put("entry", b.c + o)
                    .put("sl", 10.0).put("aplus", ap).put("why", "15m pullback trend ke saath · ADX ${ax[i].toInt()}${if (ap) " · 🏅 A+ bheed" else ""}").put("ev", if (ap) 3.5 else 1.5)
                if (blocked != null) Store.log(c, "⏭ 🟣 ${s.getString("side")} — $blocked") else Brain.signal(c, s) } }
        // 🧪 BURST — once per closed 5m candle
        val k = B5.last()
        if (k.t != last5 && now - (k.t + 300_000L) < 2 * 60_000L) { last5 = k.t
            val n = B5.size - 1; val a20 = Ind.atr(B5, n - 1, 20); val v20 = B5.subList(n - 20, n).map { it.v }.average(); val rng = k.h - k.l
            if (a20 > 0 && v20 > 0 && rng >= 2 * a20 && k.v >= 2 * v20) { val pos = (k.c - k.l) / rng; val d = if (pos >= 0.75) 1 else if (pos <= 0.25) -1 else 0
                if (d != 0 && slope == d && ax[i] > 25) { val sl = ((if (d > 0) k.c - k.l else k.h - k.c) + 0.5).coerceIn(3.0, 15.0)
                    val s = JSONObject().put("id", "BU:${k.t}").put("model", "BURST").put("side", if (d > 0) "BUY" else "SELL").put("d", d).put("entry", k.c + o)
                        .put("sl", sl).put("why", "5m candle ${"%.1f".format(rng / a20)}× bari · volume ${"%.1f".format(k.v / v20)}× · trend ke saath · ADX ${ax[i].toInt()}").put("ev", 0.7)
                    if (blocked != null) Store.log(c, "⏭ 🧪 ${s.getString("side")} — $blocked") else Brain.signal(c, s) } } }
    }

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
