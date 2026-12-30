package com.metalguardian.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

/**
 * V41 native engine — runs in the app process (foreground service + wake lock), independent of the WebView.
 * Every minute: Binance price + 5m candles; once per closed 15m candle: 🟣 scalp rule (same as E.scalp15) and M15 trend;
 * every 15 min: USD news calendar. Alerts go out ONLY when the web app has been silent > 45 s (asleep / frozen),
 * so there are no double alerts while the web app is running.
 */
object NativeEngine {
    data class C(val t: Long, val o: Double, val h: Double, val l: Double, val c: Double)
    private val ex = Executors.newSingleThreadExecutor()
    @Volatile private var busy = false
    @Volatile private var lastRun = 0L
    private var last15 = 0L; private var lastNews = 0L
    /* V50: the page's own alerts (by kind) — native rings unless the page already rang the same thing */
    private val webAt = java.util.concurrent.ConcurrentHashMap<String, Long>()
    fun fromWebNotify(title: String) { val t = title.uppercase(Locale.ENGLISH); val now = System.currentTimeMillis()
        if ("BARA MOVE" in t) webAt["big"] = now; if ("SCALP" in t) webAt["sc"] = now; if ("TREND" in t) webAt["trend"] = now }
    private fun webRang(k: String, ms: Long) = System.currentTimeMillis() - (webAt[k] ?: 0L) < ms
    @Volatile private var stPx = Double.NaN; @Volatile private var stPxAt = 0L; @Volatile private var lastStaleReload = 0L
    private var events: List<Pair<Long, String>> = emptyList()
    @Volatile var lastPrice = Double.NaN; @Volatile var lastPriceAt = 0L
    /** PMEX offset learned from the web app's status line ("Gold 3,681.40 …") */
    @Volatile private var off = Double.NaN; @Volatile private var offAt = 0L

    private fun sp(ctx: Context) = ctx.getSharedPreferences("mg_native", Context.MODE_PRIVATE)
    private fun first(ctx: Context, key: String): Boolean { val p = sp(ctx); if (p.contains(key)) return false
        val now = System.currentTimeMillis(); val e = p.edit().putLong(key, now); p.all.forEach { (k, v) -> if (v is Long && now - v > 3 * 86400_000L) e.remove(k) }; e.apply(); return true }
    private fun get(url: String): String { val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000; c.readTimeout = 20000; c.setRequestProperty("User-Agent", "Mozilla/5.0 (MetalGuardian app)")
        try { if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode}"); return c.inputStream.bufferedReader().use { it.readText() } } finally { c.disconnect() } }
    private fun klines(iv: String, n: Int): List<C> { val k = JSONArray(get("https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=$iv&limit=$n"))
        return (0 until k.length()).map { i -> val a = k.getJSONArray(i); C(a.getLong(0), a.getString(1).toDouble(), a.getString(2).toDouble(), a.getString(3).toDouble(), a.getString(4).toDouble()) } }
    private fun ema(x: DoubleArray, k: Int): DoubleArray { val a = 2.0 / (k + 1); val o = DoubleArray(x.size); o[0] = x[0]; for (i in 1 until x.size) o[i] = o[i - 1] + (x[i] - o[i - 1]) * a; return o }
    private fun adx(B: List<C>, k: Int): DoubleArray { val n = B.size; val o = DoubleArray(n); if (n < k * 3) return o
        var tr = 0.0; var pd = 0.0; var nd = 0.0; var ax = 0.0; val a = 1.0 / k
        for (i in 1 until n) { val b = B[i]; val p = B[i - 1]; val up = b.h - p.h; val dn = p.l - b.l
            val t = maxOf(b.h - b.l, abs(b.h - p.c), abs(b.l - p.c)); val pdm = if (up > dn && up > 0) up else 0.0; val ndm = if (dn > up && dn > 0) dn else 0.0
            tr += (t - tr) * a; pd += (pdm - pd) * a; nd += (ndm - nd) * a
            val pdi = 100 * pd / max(tr, 1e-9); val ndi = 100 * nd / max(tr, 1e-9); ax += (100 * abs(pdi - ndi) / max(pdi + ndi, 1e-9) - ax) * a; o[i] = ax }
        return o }
    /** V43 crowd positioning: (top traders z − all accounts z) over 7 days of 30-min samples; null if unavailable */
    private fun posDv(): Double? = try {
        fun arr(ep: String, per: String, lim: Int) = JSONArray(get("https://fapi.binance.com/futures/data/$ep?symbol=XAUUSDT&period=$per&limit=$lim"))
        fun z(ep: String): Double { val h = arr(ep, "30m", 337); val n = arr(ep, "5m", 2); val xs = (0 until h.length() - 1).map { h.getJSONObject(it).getString("longShortRatio").toDouble() }
            val mu = xs.average(); val sd = Math.sqrt(xs.sumOf { (it - mu) * (it - mu) } / (xs.size - 1)); return (n.getJSONObject(n.length() - 1).getString("longShortRatio").toDouble() - mu) / (if (sd > 0) sd else 1.0) }
        z("topLongShortPositionRatio") - z("globalLongShortAccountRatio")
    } catch (_: Exception) { null }
    private fun nyOpen(t: Long): Boolean { val z = Instant.ofEpochMilli(t).atZone(ZoneId.of("America/New_York")); return z.hour in 8..15 && z.dayOfWeek.value <= 5 }
    private fun goldOpen(t: Long): Boolean { val z = Instant.ofEpochMilli(t).atZone(ZoneId.of("America/New_York")); val d = z.dayOfWeek.value; val h = z.hour
        return when (d) { 6 -> false; 7 -> h >= 18; 5 -> h < 17; else -> h != 17 } }
    private fun f(v: Double) = String.format(Locale.ENGLISH, "%,.2f", v)
    private fun hm(t: Long): String { val z = Instant.ofEpochMilli(t).atZone(ZoneId.of("Asia/Karachi")); val h = if (z.hour % 12 == 0) 12 else z.hour % 12; return "$h:${"%02d".format(z.minute)} ${if (z.hour < 12) "AM" else "PM"}" }

    /** web app status line → remember the PMEX difference */
    fun fromStatus(text: String) { val m = Regex("gold\\s+([0-9][0-9,]*\\.?[0-9]*)", RegexOption.IGNORE_CASE).find(text) ?: return
        val px = m.groupValues[1].replace(",", "").toDoubleOrNull() ?: return
        if (px != stPx) { stPx = px; stPxAt = System.currentTimeMillis() }
        if (!lastPrice.isNaN() && System.currentTimeMillis() - lastPriceAt < 120_000) { off = px - lastPrice; offAt = System.currentTimeMillis() } }
    fun pmexPrice(): Double = if (!lastPrice.isNaN() && System.currentTimeMillis() - lastPriceAt < 120_000) lastPrice + offNow() else Double.NaN
    private fun offNow() = if (!off.isNaN() && System.currentTimeMillis() - offAt < 12 * 3600_000L && abs(off) < 60) off else 0.0

    /** called from the service pulse (every 5 s); runs every 20 s on a background thread */
    fun tick(ctx: Context) {
        val now = System.currentTimeMillis(); if (busy || now - lastRun < 20_000) return
        lastRun = now; busy = true
        ex.execute { try { run(ctx.applicationContext) } catch (e: Throwable) { Health.log(ctx, "native", "Engine error: ${e.javaClass.simpleName}") } finally { busy = false } }
    }

    private fun run(ctx: Context) {
        val now = System.currentTimeMillis(); if (!goldOpen(now)) return
        // V50: the page counts as asleep when it is silent OR its price has not moved for 90 s (page alive but price stream dead)
        val pxStuck = stPxAt > 0 && now - stPxAt > 90_000
        val webAsleep = now - MonitorService.lastBeat > 45_000 || pxStuck
        if (pxStuck && now - lastStaleReload > 5 * 60_000L) { lastStaleReload = now; Health.log(ctx, "web", "Page ka price ${(now - stPxAt) / 1000} s se ruka — reload kiya")
            try { android.os.Handler(android.os.Looper.getMainLooper()).post { WebHolder.reload() } } catch (_: Throwable) { } }
        // price + 5m candles
        val c5 = try { klines("5m", 40) } catch (_: Exception) { emptyList() }
        if (c5.isNotEmpty()) { lastPrice = c5.last().c; lastPriceAt = now }
        val o = offNow()
        try { Bot.tick(ctx) } catch (_: Throwable) { }
        if (c5.size >= 23) { // big move: closed 5m candle ≥ $12 (or 2.5× normal), or ≥ $15 in 15 min
            val k = c5[c5.size - 2]; val avg = c5.subList(c5.size - 22, c5.size - 2).map { it.h - it.l }.average(); val rng = k.h - k.l
            val mv15 = k.c - c5[c5.size - 5].c
            if (now - k.t < 15 * 60_000L && now - (k.t + 300_000L) > 45_000 && !webRang("big", 10 * 60_000L) && (rng >= 12 || (avg > 0 && rng > 2.5 * avg) || abs(mv15) >= 15) && first(ctx, "big:${k.t}")) {
                val up = if (abs(mv15) >= 15) mv15 > 0 else k.c > k.o
                Notifier.post(ctx, "loud", "🚨 GOLD BARA MOVE ${if (up) "▲ UPAR" else "▼ NEECHE"}",
                    "5-min candle \$${"%.1f".format(rng)} · 15 min ${if (mv15 >= 0) "+" else ""}${"%.1f".format(mv15)} · abhi ${f(k.c + o)}. Peeche mat bhaagein — pullback ka intezar.\n(App ka background engine)", "native-big")
                Health.log(ctx, "native", "Bara move alert bheja") }
        }
        // V50: slow one-way move — \$20 in 1 h or \$30 in 2 h (closed 5m candles). Information, not a trade signal.
        if (c5.size >= 26) { val k = c5[c5.size - 2]; val m1 = k.c - c5[c5.size - 14].c; val m2 = k.c - c5[c5.size - 26].c
            val hit = if (abs(m1) >= 20) m1 else if (abs(m2) >= 30) m2 else 0.0
            if (hit != 0.0) { val up = hit > 0; val p = sp(ctx); val key = if (up) "slowU" else "slowD"
                if (now - p.getLong(key, 0L) > 60 * 60_000L) { p.edit().putLong(key, now).apply()
                    Notifier.post(ctx, "loud", if (up) "📈 GOLD LAMBI CHARHAI" else "📉 GOLD LAMBI GIRAWAT",
                        "1 ghante mein ${if (m1 >= 0) "+" else ""}${"%.1f".format(m1)} · 2 ghante mein ${if (m2 >= 0) "+" else ""}${"%.1f".format(m2)} · abhi ${f(k.c + o)}.\nMarket ek taraf chal rahi hai. ${if (up) "SELL" else "BUY"} trade ho to SL check karein. Maloomat — signal nahi.", "native-slow")
                    Health.log(ctx, "native", "Lambi ${if (up) "charhai" else "girawat"} alert bheja") } } }
        // 15m: scalp rule + trend, once per closed candle
        val closed = now / 900_000L * 900_000L - 900_000L
        if (closed != last15 && now - (closed + 900_000L) < 5 * 60_000L) try {
            val B = klines("15m", 400).filter { it.t + 900_000L <= now }
            if (B.size >= 330 && B.last().t == closed) {
                last15 = closed
                val c = B.map { it.c }.toDoubleArray(); val i = c.size - 1; val b = B[i]
                val e9 = ema(c, 9); val e21 = ema(c, 21); val e20 = ema(c, 20); val e50 = ema(c, 50); val e80 = ema(c, 80); val e320 = ema(c, 320); val ax = adx(B, 14)
                val trd = sign(e80[i] - e320[i]).toInt()
                val d = if (trd > 0 && e9[i] > e21[i] && b.l <= e21[i] && b.c > e9[i]) 1 else if (trd < 0 && e9[i] < e21[i] && b.h >= e21[i] && b.c < e9[i]) -1 else 0
                val need = if (nyOpen(b.t)) 25.0 else 30.0
                val slopeOk = d != 0 && sign(e80[i] - e80[i - 4]).toInt() == d // V42: 1h trend line still moving our way
                val tier = if (!slopeOk) 0 else if (ax[i] > need) 1 else if (ax[i] > need - 5) 2 else 0
                // V50: page gets 60 s to ring first; if it did not, native rings
                val scOk = tier > 0 && (webAsleep || (!webRang("sc", 10 * 60_000L) && run { Thread.sleep(60_000); !webRang("sc", 10 * 60_000L) }))
                if (scOk && first(ctx, "sc:${b.t}")) {
                    val dv = posDv()?.times(d); val aplus = tier == 1 && dv != null && dv > 1
                    val e = b.c + o; val buy = d > 0; val t2 = tier == 2 || (tier == 1 && dv != null && !aplus)
                    Notifier.post(ctx, if (t2) "alert" else "loud", "🟣 ${if (aplus) "A+ " else if (t2) "HALKA " else ""}SCALP ${if (buy) "BUY" else "SELL"} Gold ${f(e)}",
                        "ENTRY ${f(e)} · SL ${f(e - d * 10)} · TP1 ${f(e + d * 15)} · TP2 ${f(e + d * 30)}\nM15 pullback trend ke saath · ADX ${ax[i].toInt()} · entry \$2 se zyada door ho to na lein · max 3 ghante · test ~${if (aplus) "58" else if (t2) "46" else "52"}%${if (dv != null) " · bheed farq ${"%.1f".format(dv)}σ" else ""}\n(App ka background engine — page so raha tha)", "opp-native-sc-${b.t}")
                    try { Bot.signal(ctx, org.json.JSONObject().put("id", "N:SC:${b.t}").put("cat", "scalp").put("label", "🟣 Scalp").put("side", if (buy) "BUY" else "SELL").put("entry", e).put("sl", e - d * 10).put("tp", e + d * 15).put("p", if (aplus) 0.58 else if (t2) 0.47 else 0.52).put("validUntil", b.t + 900_000L + 5 * 60_000L).put("holdUntil", b.t + 900_000L + 3 * 3600_000L)) } catch (_: Throwable) { }
                    Health.log(ctx, "native", "🟣 Scalp ${if (buy) "BUY" else "SELL"} alert bheja") }
                val dir = sign(e20[i] - e50[i]).toInt(); val prev = sign(e20[i - 1] - e50[i - 1]).toInt(); val p = sp(ctx); val saved = p.getInt("trDir", 0)
                if (dir != 0 && dir == prev && dir != saved) { p.edit().putInt("trDir", dir).apply()
                    if (webAsleep && saved != 0 && ax[i] >= 20) Notifier.post(ctx, "alert", "📈 Naya trend: ${if (dir > 0) "UPAR ▲" else "NEECHE ▼"} (M15)",
                        "ADX ${ax[i].toInt()} (${if (ax[i] >= 25) "strong" else "ban raha"}) · price ${f(b.c + o)}. Maloomat — signal nahi.", "native-trend") }
            }
        } catch (_: Exception) { }
        // news calendar every 15 min; alerts 15 min before + at release (high impact USD)
        if (now - lastNews > 15 * 60_000L) try {
            val m = JSONObject(get("https://syedrahatalizaidi09-maker.github.io/metal-guardian/data/market.json?t=" + now / 600000))
            val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ENGLISH); val cal = m.optJSONArray("calendar") ?: JSONArray()
            events = (0 until cal.length()).mapNotNull { cal.optJSONObject(it) }.mapNotNull { e -> val tm = try { iso.parse(e.optString("date"))?.time ?: 0L } catch (_: Exception) { 0L }
                if (e.optString("country") == "USD" && e.optString("impact") == "High" && tm > now - 3600_000) tm to e.optString("title") else null }
            lastNews = now } catch (_: Exception) { }
        if (webAsleep) for ((t, title) in events) { val dt = t - now
            if (dt in 1..15 * 60_000L && first(ctx, "n15:$t:$title")) Notifier.post(ctx, "alert", "📰 ${dt / 60_000 + 1} min mein: $title", "Bari USD news ${hm(t)} par. 15 min pehle se 10 min baad tak nayi trade se bachein.", "native-news")
            if (dt <= 0 && dt > -5 * 60_000L && first(ctx, "nl:$t:$title")) Notifier.post(ctx, "loud", "🔴 LIVE: $title", "News abhi release hui. Pehle 5–10 min ka reaction dekhein.", "native-news") }
    }
}

/** V41: what happened in the background — shown in the app's 🩺 Health screen */
object Health {
    private fun sp(c: Context) = c.getSharedPreferences("mg_health", Context.MODE_PRIVATE)
    @Synchronized fun log(c: Context, kind: String, text: String) { try {
        val a = JSONArray(sp(c).getString("log", "[]")); a.put(JSONObject().put("t", System.currentTimeMillis()).put("k", kind).put("x", text))
        val keep = JSONArray(); val from = max(0, a.length() - 200); for (i in from until a.length()) keep.put(a.get(i))
        sp(c).edit().putString("log", keep.toString()).apply() } catch (_: Exception) { } }
    fun json(c: Context): String = sp(c).getString("log", "[]") ?: "[]"
}
