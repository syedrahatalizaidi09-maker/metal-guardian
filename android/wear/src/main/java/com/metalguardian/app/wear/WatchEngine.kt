package com.metalguardian.app.wear

import android.content.Context
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

/**
 * V40: the watch's own checks on 15-min candles, so alerts still come when the phone app is asleep.
 *  - 🟣 Scalp rule (same as the phone engine `scalp15`, tested: 300 days, ~50% win, +0.16R): 1h trend (EMA80/320 on 15m),
 *    EMA9/21 with it, candle touched EMA21 and closed back past EMA9, ADX14 > 25 (NY 08–16) / > 30 (other) → BUY/SELL popup.
 *  - M15 trend change (EMA20/50 + ADX ≥ 20, two closed candles agree) → vibration note (info, not a signal).
 * Runs once per closed 15-min candle (first 4 minutes after the close).
 */
object WatchEngine {
    private var lastBar = 0L
    /** latest M15 trend for the panel: dir +1/-1/0, ADX, when */
    @Volatile var trDir = 0; @Volatile var trAdx = 0.0; @Volatile var trAt = 0L
    private fun sp(ctx: Context) = ctx.getSharedPreferences("mg_watch_engine", Context.MODE_PRIVATE)

    private fun ema(x: DoubleArray, k: Int): DoubleArray { val a = 2.0 / (k + 1); val o = DoubleArray(x.size); o[0] = x[0]; for (i in 1 until x.size) o[i] = o[i - 1] + (x[i] - o[i - 1]) * a; return o }
    private fun adx(B: List<Market.Candle>, k: Int): DoubleArray {
        val n = B.size; val o = DoubleArray(n); if (n < k * 3) return o
        var tr = 0.0; var pd = 0.0; var nd = 0.0; var ax = 0.0; val a = 1.0 / k
        for (i in 1 until n) { val b = B[i]; val p = B[i - 1]; val up = b.h - p.h; val dn = p.l - b.l
            val t = maxOf(b.h - b.l, abs(b.h - p.c), abs(b.l - p.c)); val pdm = if (up > dn && up > 0) up else 0.0; val ndm = if (dn > up && dn > 0) dn else 0.0
            tr += (t - tr) * a; pd += (pdm - pd) * a; nd += (ndm - nd) * a
            val pdi = 100 * pd / max(tr, 1e-9); val ndi = 100 * nd / max(tr, 1e-9); val dx = 100 * abs(pdi - ndi) / max(pdi + ndi, 1e-9); ax += (dx - ax) * a; o[i] = ax }
        return o
    }
    private fun nyOpen(t: Long): Boolean { val z = Instant.ofEpochMilli(t).atZone(ZoneId.of("America/New_York")); val d = z.dayOfWeek.value; return z.hour in 8..15 && d <= 5 }
    private fun f(v: Double) = String.format(Locale.ENGLISH, "%,.2f", v)

    suspend fun check(ctx: Context) {
        val now = System.currentTimeMillis(); val closed = now / 900_000L * 900_000L - 900_000L // start of the last closed 15m candle
        val fresh = now - (closed + 900_000L) <= 4 * 60_000L
        if (closed == lastBar || (!fresh && lastBar != 0L)) return
        val all = Market.klines("15m", 400); val B = all.filter { it.t + 900_000L <= now }
        if (B.size < 330 || B.last().t != closed) return
        lastBar = closed
        val c = B.map { it.c }.toDoubleArray(); val i = c.size - 1; val b = B[i]
        val e9 = ema(c, 9); val e21 = ema(c, 21); val e20 = ema(c, 20); val e50 = ema(c, 50); val e80 = ema(c, 80); val e320 = ema(c, 320); val ax = adx(B, 14)
        val off = Market.snap.let { if (it.pmex) it.off else 0.0 }
        // 🟣 scalp rule
        val trd = sign(e80[i] - e320[i]).toInt()
        val d = if (trd > 0 && e9[i] > e21[i] && b.l <= e21[i] && b.c > e9[i]) 1 else if (trd < 0 && e9[i] < e21[i] && b.h >= e21[i] && b.c < e9[i]) -1 else 0
        val need = if (nyOpen(b.t)) 25.0 else 30.0
        val dir0 = sign(e20[i] - e50[i]).toInt(); trDir = dir0; trAdx = ax[i]; trAt = now
        val slopeOk = d != 0 && sign(e80[i] - e80[i - 4]).toInt() == d // V42 slope filter (tier 1 only on the watch)
        if (fresh && slopeOk && ax[i] > need) {
            val e = b.c + off; val buy = d > 0
            Alerts.signal(ctx, Market.Signal(if (buy) "BUY" else "SELL", "🟣 SCALP ${if (buy) "BUY" else "SELL"} (watch)",
                "M15 pullback trend ke saath · ADX ${ax[i].toInt()} · entry abhi, \$2 se zyada door ho to na lein · max 3 ghante",
                f(e), f(e - d * 10), f(e + d * 15), f(e + d * 30), "52", "sc15", now))
        }
        // M15 trend change
        val dir = sign(e20[i] - e50[i]).toInt(); val prevDir = sign(e20[i - 1] - e50[i - 1]).toInt()
        val p = sp(ctx); val saved = p.getInt("dir", 0)
        if (dir != 0 && dir == prevDir && dir != saved) {
            p.edit().putInt("dir", dir).apply()
            if (saved != 0 && ax[i] >= 20 && !Market.snap.phoneLinked)
                Alerts.note(ctx, 55, "📈 Naya trend: ${if (dir > 0) "UPAR ▲" else "NEECHE ▼"} (M15)",
                    "EMA20 ${if (dir > 0) "upar" else "neeche"} EMA50 · ADX ${ax[i].toInt()} (${if (ax[i] >= 25) "strong" else "ban raha"}) · price ${f(b.c + off)}. Maloomat — signal nahi.", false)
        }
    }
}
