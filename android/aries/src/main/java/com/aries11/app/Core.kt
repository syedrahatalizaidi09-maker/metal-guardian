package com.aries11.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max

data class C(val t: Long, val o: Double, val h: Double, val l: Double, val c: Double, val v: Double, val tb: Double = 0.0)

object Net {
    fun get(url: String): String { val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000; c.readTimeout = 20000; c.setRequestProperty("User-Agent", "Mozilla/5.0 (Aries11 app)")
        try { if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode}"); return c.inputStream.bufferedReader().use { it.readText() } } finally { c.disconnect() } }
    fun klines(iv: String, n: Int, start: Long? = null): List<C> {
        val k = JSONArray(get("https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=$iv&limit=$n" + (if (start != null) "&startTime=$start" else "")))
        return (0 until k.length()).map { i -> val a = k.getJSONArray(i); C(a.getLong(0), a.getString(1).toDouble(), a.getString(2).toDouble(), a.getString(3).toDouble(), a.getString(4).toDouble(), a.getString(5).toDouble(), if (a.length() > 9) a.getString(9).toDouble() else 0.0) } }
    fun price(): Double = JSONObject(get("https://fapi.binance.com/fapi/v1/ticker/price?symbol=XAUUSDT")).getString("price").toDouble()
}

object Ind {
    fun ema(x: DoubleArray, k: Int): DoubleArray { val a = 2.0 / (k + 1); val o = DoubleArray(x.size); if (x.isEmpty()) return o; o[0] = x[0]; for (i in 1 until x.size) o[i] = o[i - 1] + (x[i] - o[i - 1]) * a; return o }
    fun adx(B: List<C>, k: Int = 14): DoubleArray { val n = B.size; val o = DoubleArray(n); if (n < k * 3) return o
        var tr = 0.0; var pd = 0.0; var nd = 0.0; var ax = 0.0; val a = 1.0 / k
        for (i in 1 until n) { val b = B[i]; val p = B[i - 1]; val up = b.h - p.h; val dn = p.l - b.l
            val t = maxOf(b.h - b.l, abs(b.h - p.c), abs(b.l - p.c)); val pdm = if (up > dn && up > 0) up else 0.0; val ndm = if (dn > up && dn > 0) dn else 0.0
            tr += (t - tr) * a; pd += (pdm - pd) * a; nd += (ndm - nd) * a
            val pdi = 100 * pd / max(tr, 1e-9); val ndi = 100 * nd / max(tr, 1e-9); ax += (100 * abs(pdi - ndi) / max(pdi + ndi, 1e-9) - ax) * a; o[i] = ax }
        return o }
    /** mean true range of the n candles ending at index i (inclusive) */
    fun atr(B: List<C>, i: Int, n: Int): Double { var s = 0.0; var k = 0; for (j in maxOf(1, i - n + 1)..i) { val b = B[j]; val p = B[j - 1]; s += maxOf(b.h - b.l, abs(b.h - p.c), abs(b.l - p.c)); k++ }; return if (k > 0) s / k else 0.0 }
    /** V44 Market Mode table (ATR16 quintile × New-York hour → expected 2-hour range $) */
    val VM_EDGES = doubleArrayOf(6.01, 7.9, 10.03, 13.66)
    val VM_TAB: Array<IntArray> = arrayOf(intArrayOf(18,17,16,15,13,14,18,26,29,20,9,7,11,9,9,9,9,12,16,22,21,8,4,4),intArrayOf(19,21,19,18,16,17,25,34,36,28,17,12,13,14,14,11,11,16,20,32,29,23,17,17),intArrayOf(23,24,23,20,20,21,25,34,40,35,25,19,17,17,16,15,16,26,29,41,32,21,18,18),intArrayOf(27,27,30,29,24,28,37,41,45,39,28,20,18,20,22,23,23,28,31,41,33,27,23,24),intArrayOf(49,47,51,45,44,50,57,63,66,56,38,30,30,35,40,31,31,37,57,75,57,35,30,34))
}

object T {
    val PK: ZoneId = ZoneId.of("Asia/Karachi"); val NY: ZoneId = ZoneId.of("America/New_York")
    fun nyHour(t: Long) = Instant.ofEpochMilli(t).atZone(NY).hour
    fun nyOpen(t: Long): Boolean { val z = Instant.ofEpochMilli(t).atZone(NY); return z.hour in 8..15 && z.dayOfWeek.value <= 5 }
    fun goldOpen(t: Long): Boolean { val z = Instant.ofEpochMilli(t).atZone(NY); val d = z.dayOfWeek.value; val h = z.hour; return when (d) { 6 -> false; 7 -> h >= 18; 5 -> h < 17; else -> h != 17 } }
    fun day(t: Long) = Instant.ofEpochMilli(t).atZone(PK).toLocalDate().toString()
    fun hm(t: Long): String { val z = Instant.ofEpochMilli(t).atZone(PK); val h = if (z.hour % 12 == 0) 12 else z.hour % 12; return "$h:${"%02d".format(z.minute)} ${if (z.hour < 12) "AM" else "PM"}" }
    fun session(t: Long): String { val h = Instant.ofEpochMilli(t).atZone(ZoneId.of("UTC")).hour
        return when { h in 13..20 -> "NEW YORK"; h in 7..12 -> "LONDON"; else -> "ASIA" } }
    fun f(v: Double) = String.format(Locale.ENGLISH, "%,.2f", v)
}

object Notif {
    private var made = false
    private fun ch(c: Context) { if (made || Build.VERSION.SDK_INT < 26) return; val m = c.getSystemService(NotificationManager::class.java)
        m.createNotificationChannel(NotificationChannel("loud", "Aries11 zaroori", NotificationManager.IMPORTANCE_HIGH))
        m.createNotificationChannel(NotificationChannel("info", "Aries11 trades", NotificationManager.IMPORTANCE_DEFAULT))
        m.createNotificationChannel(NotificationChannel("svc", "Aries11 chal raha", NotificationManager.IMPORTANCE_LOW)); made = true }
    fun post(c: Context, loud: Boolean, title: String, body: String) { try { ch(c)
        val pi = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = (if (Build.VERSION.SDK_INT >= 26) android.app.Notification.Builder(c, if (loud) "loud" else "info") else @Suppress("DEPRECATION") android.app.Notification.Builder(c))
            .setSmallIcon(android.R.drawable.star_big_on).setContentTitle(title).setContentText(body).setStyle(android.app.Notification.BigTextStyle().bigText(body)).setContentIntent(pi).setAutoCancel(true)
        c.getSystemService(NotificationManager::class.java).notify((System.currentTimeMillis() % 100000).toInt(), b.build()) } catch (_: Exception) { } }
    fun service(c: Context, text: String): android.app.Notification { ch(c)
        val pi = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return (if (Build.VERSION.SDK_INT >= 26) android.app.Notification.Builder(c, "svc") else @Suppress("DEPRECATION") android.app.Notification.Builder(c))
            .setSmallIcon(android.R.drawable.star_big_on).setContentTitle("Aries11").setContentText(text).setContentIntent(pi).setOngoing(true).build() }
}

/** small JSON-array stores in SharedPreferences */
object Store {
    fun sp(c: Context) = c.getSharedPreferences("aries", Context.MODE_PRIVATE)
    fun arr(c: Context, k: String): JSONArray = try { JSONArray(sp(c).getString(k, "[]")) } catch (_: Exception) { JSONArray() }
    @Synchronized fun push(c: Context, k: String, o: JSONObject, keep: Int) { val a = arr(c, k); a.put(o); val n = JSONArray(); for (i in maxOf(0, a.length() - keep) until a.length()) n.put(a.get(i)); sp(c).edit().putString(k, n.toString()).apply() }
    fun log(c: Context, x: String) = push(c, "log", JSONObject().put("t", System.currentTimeMillis()).put("x", x), 200)
}
