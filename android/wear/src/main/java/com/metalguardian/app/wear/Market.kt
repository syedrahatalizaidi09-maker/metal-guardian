package com.metalguardian.app.wear

import android.content.ComponentName
import android.content.Context
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * Data for the watch: live gold (Binance XAUUSDT, same feed as the phone app), 5-min candles with
 * buyer/seller volume, the robot's market.json (USD news calendar + robot state), the phone app's
 * status line and the last BUY/SELL signal. Saved on the watch so the face shows data at once.
 */
object Market {
    data class Candle(val t: Long, val o: Double, val h: Double, val l: Double, val c: Double, val vol: Double, val buyVol: Double)
    data class Event(val t: Long, val title: String, val impact: String)
    data class Signal(val side: String, val title: String, val body: String, val entry: String, val sl: String,
                      val tp1: String, val tp2: String, val pct: String, val kind: String, val t: Long)

    data class Snap(
        val price: Double = Double.NaN, val chgPct: Double = Double.NaN, val priceAt: Long = 0,
        val candles: List<Candle> = emptyList(),
        val events: List<Event> = emptyList(), val newsAt: Long = 0,
        val robot: String = "", val robotAt: Long = 0,
        val phone: String = "", val phoneAt: Long = 0,
        val signal: Signal? = null,
        val monitorAt: Long = 0, val monitorOk: Boolean = false,
        val off: Double = Double.NaN, val offAt: Long = 0, // V31: PMEX/phone price minus Binance
    ) {
        /** V31: the price the phone shows (Binance + the phone's PMEX difference, if known in the last 12 h) */
        val px: Double get() = if (!off.isNaN() && System.currentTimeMillis() - offAt < 12 * 3600_000L && !price.isNaN()) price + off else price
        val pmex: Boolean get() = !off.isNaN() && System.currentTimeMillis() - offAt < 12 * 3600_000L
        val phoneLinked: Boolean get() = phoneAt > 0 && System.currentTimeMillis() - phoneAt < 3 * 60_000L
        /** 0..100 share of buying volume over the last 12 five-minute candles (-1 = unknown) */
        val buyers: Int get() {
            val last = candles.takeLast(12); val v = last.sumOf { it.vol }
            return if (v <= 0) -1 else (last.sumOf { it.buyVol } / v * 100).toInt().coerceIn(0, 100)
        }
        fun nextEvent(now: Long): Event? =
            events.filter { it.t > now - 15 * 60_000 }.minByOrNull { it.t }
    }

    @Volatile var snap = Snap(); private set
    private var loaded = false

    private fun sp(ctx: Context) = ctx.applicationContext.getSharedPreferences("mg_watch", Context.MODE_PRIVATE)

    @Synchronized
    fun load(ctx: Context): Snap {
        if (loaded) return snap
        loaded = true
        try { sp(ctx).getString("snap", null)?.let { snap = fromJson(JSONObject(it)) } } catch (_: Exception) { }
        return snap
    }

    private fun save(ctx: Context) { try { sp(ctx).edit().putString("snap", toJson(snap).toString()).apply() } catch (_: Exception) { } }

    private fun get(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000; c.readTimeout = 20000
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (MetalGuardian watch)")
        try {
            if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode}")
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally { c.disconnect() }
    }

    /** V32: candles of any timeframe for the candle screen (empty list on error) */
    suspend fun klines(interval: String, limit: Int): List<Candle> = withContext(Dispatchers.IO) {
        try {
            val k = JSONArray(get("https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=$interval&limit=$limit"))
            (0 until k.length()).map { i -> val a = k.getJSONArray(i)
                Candle(a.getLong(0), a.getString(1).toDouble(), a.getString(2).toDouble(), a.getString(3).toDouble(),
                    a.getString(4).toDouble(), a.getString(5).toDouble(), a.getString(9).toDouble()) }
        } catch (_: Exception) { emptyList() }
    }

    /** Live price + 5-min candles (every minute while the screen is on). */
    suspend fun refreshPrice(ctx: Context): Boolean = withContext(Dispatchers.IO) {
        load(ctx)
        try {
            val t = JSONObject(get("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=XAUUSDT"))
            val k = JSONArray(get("https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=5m&limit=30"))
            val candles = (0 until k.length()).map { i ->
                val a = k.getJSONArray(i)
                Candle(a.getLong(0), a.getString(1).toDouble(), a.getString(2).toDouble(), a.getString(3).toDouble(),
                    a.getString(4).toDouble(), a.getString(5).toDouble(), a.getString(9).toDouble())
            }
            snap = snap.copy(price = t.getString("lastPrice").toDouble(), chgPct = t.getString("priceChangePercent").toDouble(),
                priceAt = System.currentTimeMillis(), candles = candles)
            save(ctx); true
        } catch (e: Exception) { false }
    }

    /** USD news calendar + robot state from the Metal Guardian site (every 15 minutes). */
    suspend fun refreshNews(ctx: Context): Boolean = withContext(Dispatchers.IO) {
        load(ctx)
        try {
            val m = JSONObject(get("https://syedrahatalizaidi09-maker.github.io/metal-guardian/data/market.json?t=" + System.currentTimeMillis() / 600000))
            val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ENGLISH)
            val cal = m.optJSONArray("calendar") ?: JSONArray()
            val now = System.currentTimeMillis()
            val ev = (0 until cal.length()).mapNotNull { cal.optJSONObject(it) }.mapNotNull { e ->
                val tm = try { iso.parse(e.optString("date"))?.time ?: 0L } catch (_: Exception) { 0L }
                if (e.optString("country") == "USD" && e.optString("impact") in setOf("High", "Medium") && tm > now - 3600_000 && tm < now + 7 * 86400_000L)
                    Event(tm, e.optString("title"), e.optString("impact")) else null
            }.sortedBy { it.t }.take(20)
            val r = m.optJSONObject("robot")?.optJSONObject("results")?.optJSONObject("XAU")
            val robot = r?.let { "Robot: ${it.optString("state").replace('_', ' ')} · ${(it.optDouble("composite", 0.0) * 100).toInt()}" } ?: snap.robot
            snap = snap.copy(events = ev, newsAt = now, robot = robot, robotAt = m.optJSONObject("robot")?.optLong("ranAt") ?: 0)
            save(ctx); true
        } catch (e: Exception) { false }
    }

    suspend fun refreshIfOld(ctx: Context, priceMaxAge: Long = 60_000, newsMaxAge: Long = 15 * 60_000): Boolean {
        load(ctx)
        val now = System.currentTimeMillis()
        var changed = false
        if (now - snap.priceAt > priceMaxAge) changed = refreshPrice(ctx) || changed
        if (now - snap.newsAt > newsMaxAge) changed = refreshNews(ctx) || changed
        if (changed) updateComplications(ctx)
        return changed
    }

    /** New tested robot signals (signal-log branch, written by the robot every ~10 min) from the last 30 min. */
    suspend fun refreshRobotSignals(ctx: Context): List<Signal> = withContext(Dispatchers.IO) {
        load(ctx)
        try {
            val a = JSONObject(get("https://raw.githubusercontent.com/syedrahatalizaidi09-maker/metal-guardian/signal-log/signals.json?t=" + System.currentTimeMillis() / 60000))
                .optJSONArray("signals") ?: JSONArray()
            val now = System.currentTimeMillis()
            (0 until a.length()).mapNotNull { a.optJSONObject(it) }
                .filter { it.optString("sym") == "XAU" && it.optString("kind") in setOf("robot-zone", "robot-quality", "robot-big") && now - it.optLong("t") < 30 * 60_000L }
                .map { o ->
                    fun f(k: String) = if (o.has(k) && !o.isNull(k)) String.format(Locale.ENGLISH, "%.2f", o.optDouble(k)) else ""
                    val kind = o.optString("kind")
                    val name = when (kind) { "robot-zone" -> "⚡ Zone scalp"; "robot-big" -> "🚀 Big move"; else -> "★ Quality" }
                    val pw = o.optDouble("pWin", Double.NaN)
                    Signal(o.optString("side"), "$name ${o.optString("side")} GOLD (robot)",
                        "Robot signal · ${o.optString("setup")} · COMEX≈PMEX qeemat. Watch ne phone ke bina pakra.",
                        f("entry"), f("stop"), f("t1"), f("t2"), if (pw.isNaN()) "" else (pw * 100).toInt().toString(), "robot", o.optLong("t"))
                }
        } catch (e: Exception) { emptyList() }
    }

    fun setMonitor(ctx: Context, ok: Boolean) { load(ctx); snap = snap.copy(monitorAt = System.currentTimeMillis(), monitorOk = ok) }

    fun setPhone(ctx: Context, text: String) {
        load(ctx); val now = System.currentTimeMillis()
        // V31: the phone's line starts with its price ("GOLD 3,681.40 · …") → remember the difference to Binance
        val ph = Regex("gold\\s+([0-9][0-9,]*\\.?[0-9]*)", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
        var off = snap.off; var offAt = snap.offAt
        if (ph != null && !snap.price.isNaN() && now - snap.priceAt < 90_000) {
            val d = ph - snap.price
            if (kotlin.math.abs(d) < 80) { off = if (off.isNaN() || now - offAt > 3600_000L) d else off * 0.6 + d * 0.4; offAt = now }
        }
        snap = snap.copy(phone = text, phoneAt = now, off = off, offAt = offAt); save(ctx)
    }
    fun setSignal(ctx: Context, s: Signal) { load(ctx); snap = snap.copy(signal = s); save(ctx) }

    fun updateComplications(ctx: Context) {
        for (c in listOf(PanelComplication::class.java, PriceComplication::class.java, NewsComplication::class.java, SessionComplication::class.java, BuyersComplication::class.java)) {
            try { ComplicationDataSourceUpdateRequester.create(ctx, ComponentName(ctx, c)).requestUpdateAll() } catch (_: Exception) { }
        }
    }

    // ---------------- JSON ----------------
    fun signalFromJson(o: JSONObject) = Signal(o.optString("side"), o.optString("title"), o.optString("body"),
        o.optString("entry"), o.optString("sl"), o.optString("tp1"), o.optString("tp2"), o.optString("pct"), o.optString("kind"),
        o.optLong("t", System.currentTimeMillis()))

    private fun signalToJson(s: Signal) = JSONObject().put("side", s.side).put("title", s.title).put("body", s.body)
        .put("entry", s.entry).put("sl", s.sl).put("tp1", s.tp1).put("tp2", s.tp2).put("pct", s.pct).put("kind", s.kind).put("t", s.t)

    private fun toJson(s: Snap) = JSONObject()
        .put("price", if (s.price.isNaN()) null else s.price).put("chg", if (s.chgPct.isNaN()) null else s.chgPct).put("priceAt", s.priceAt)
        .put("candles", JSONArray().apply { s.candles.forEach { put(JSONArray().put(it.t).put(it.o).put(it.h).put(it.l).put(it.c).put(it.vol).put(it.buyVol)) } })
        .put("events", JSONArray().apply { s.events.forEach { put(JSONObject().put("t", it.t).put("title", it.title).put("impact", it.impact)) } })
        .put("newsAt", s.newsAt).put("robot", s.robot).put("robotAt", s.robotAt).put("phone", s.phone).put("phoneAt", s.phoneAt)
        .put("signal", s.signal?.let { signalToJson(it) })
        .put("off", if (s.off.isNaN()) null else s.off).put("offAt", s.offAt)

    private fun fromJson(o: JSONObject): Snap {
        val c = o.optJSONArray("candles") ?: JSONArray()
        val e = o.optJSONArray("events") ?: JSONArray()
        return Snap(
            price = o.optDouble("price", Double.NaN), chgPct = o.optDouble("chg", Double.NaN), priceAt = o.optLong("priceAt"),
            candles = (0 until c.length()).map { i -> val a = c.getJSONArray(i); Candle(a.getLong(0), a.getDouble(1), a.getDouble(2), a.getDouble(3), a.getDouble(4), a.getDouble(5), a.getDouble(6)) },
            events = (0 until e.length()).map { i -> val x = e.getJSONObject(i); Event(x.getLong("t"), x.optString("title"), x.optString("impact")) },
            newsAt = o.optLong("newsAt"), robot = o.optString("robot"), robotAt = o.optLong("robotAt"),
            phone = o.optString("phone"), phoneAt = o.optLong("phoneAt"),
            signal = o.optJSONObject("signal")?.let { signalFromJson(it) },
            off = o.optDouble("off", Double.NaN), offAt = o.optLong("offAt"),
        )
    }
}
