package com.metalguardian.app.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.time.Instant
import java.time.ZonedDateTime
import java.util.Locale

/** Watch-side alerts (work without the phone). Each alert fires only once. */
object Alerts {
    private const val CH = "mg_watch_updates"
    private fun sp(ctx: Context) = ctx.getSharedPreferences("mg_watch_alerts", Context.MODE_PRIVATE)

    /** true the first time a key is seen (keys kept 3 days) */
    @Synchronized
    private fun first(ctx: Context, key: String): Boolean {
        val p = sp(ctx); val now = System.currentTimeMillis()
        if (p.contains(key)) return false
        val e = p.edit().putLong(key, now)
        p.all.forEach { (k, v) -> if (v is Long && now - v > 3 * 86400_000L) e.remove(k) }
        e.apply(); return true
    }

    fun note(ctx: Context, id: Int, title: String, text: String, strong: Boolean) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, "Market updates", NotificationManager.IMPORTANCE_HIGH).apply {
            enableVibration(true); vibrationPattern = longArrayOf(0, 300, 150, 300)
        })
        val pi = PendingIntent.getActivity(ctx, id, DetailActivity.forAlert(ctx, title, text, id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) // V30: tap → read the message
        val n = NotificationCompat.Builder(ctx, CH).setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(if (strong) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true).setContentIntent(pi).build()
        try { NotificationManagerCompat.from(ctx).notify(id, n) } catch (_: SecurityException) { }
    }

    /** A BUY/SELL signal (from the robot or the phone) → big popup, unless the same one was just shown. */
    fun signal(ctx: Context, s: Market.Signal) {
        val last = Market.snap.signal
        if (last != null && last.side == s.side && kotlin.math.abs(last.t - s.t) < 20 * 60_000L && last.t != s.t) return
        if (!first(ctx, "sig:${s.side}:${s.t / 60_000}")) return
        Market.setSignal(ctx, s)
        SignalListener.show(ctx, s)
    }

    private fun hm(t: Long): String {
        val z = Instant.ofEpochMilli(t).atZone(Sessions.PKT); val h = if (z.hour % 12 == 0) 12 else z.hour % 12
        return "$h:${"%02d".format(z.minute)} ${if (z.hour < 12) "AM" else "PM"}"
    }

    fun check(ctx: Context, s: Market.Snap) {
        if (s.phoneLinked) return // V31: the phone sends its own news / big move / session alerts → no double alerts
        val now = System.currentTimeMillis()
        // news: 15 min before + when it is released (high impact USD)
        for (e in s.events) {
            if (e.impact != "High") continue
            val dt = e.t - now
            if (dt in 1..15 * 60_000L && first(ctx, "n15:${e.t}:${e.title}"))
                note(ctx, 51, "📰 ${(dt / 60_000) + 1} min mein: ${e.title}", "Bari USD news ${hm(e.t)} par. 15 min pehle se 10 min baad tak nayi trade se bachein.", true)
            if (dt <= 0 && dt > -5 * 60_000L && first(ctx, "nlive:${e.t}:${e.title}"))
                note(ctx, 52, "🔴 LIVE: ${e.title}", "News abhi release hui. Pehle 5–10 min ka reaction dekhein.", true)
        }
        // big move: last closed 5m candle range > 2.5× the average of the 20 before it
        val c = s.candles
        if (c.size >= 23) {
            val k = c[c.size - 2]; val avg = c.subList(c.size - 22, c.size - 2).map { it.h - it.l }.average()
            val rng = k.h - k.l
            if (avg > 0 && (rng > 2.5 * avg || rng >= 12) && now - k.t < 15 * 60_000L && first(ctx, "big:${k.t}")) {
                val up = k.c > k.o
                note(ctx, 53, "⚡ GOLD BIG MOVE ${if (up) "UP ▲" else "DOWN ▼"}", String.format(Locale.ENGLISH, "5-min candle $%.1f (%.1f× normal) · price %,.2f", rng, rng / avg, k.c), true)
            }
        }
        // session opens (London, New York)
        for (l in Sessions.status(ZonedDateTime.now())) {
            if (l.s.short == "ASIA") continue
            val d = ZonedDateTime.now(Sessions.PKT).toLocalDate()
            if (!l.open && l.minutes in 0..5 && first(ctx, "ses:${l.s.short}:$d"))
                note(ctx, 54, "🕐 ${l.s.name} session ${l.minutes} min mein khulega", "Session open par tezi aa sakti hai. Trader Grid par candles aur buyers meter dekhein.", false)
        }
    }
}
