package com.aries11.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.util.zip.GZIPInputStream
import kotlin.math.abs

/** Replays Binance XAUUSDT 1-minute history through the SAME Rules the app uses (signals, Market Mode block,
 *  one trade at a time, reverse on opposite signal, stop/TP on 1m bars stop-first, SL steps ≥ $1, time limits, $0.60 cost). */
class ReplayTest {
    data class Tr(val model: String, val d: Int, val t: Long, val fill: Double, val slD: Double, var sl: Double, val tp: Double, var best: Double = 0.0, var ext: Boolean = false)
    @Test fun replay() {
        val path = System.getenv("XAU_CSV") ?: ""; if (path.isEmpty() || !File(path).exists()) { println("XAU_CSV nahi — replay skip"); return }
        val m = GZIPInputStream(File(path).inputStream()).bufferedReader().readLines().drop(1).map { val a = it.split(","); C(a[0].toLong(), a[1].toDouble(), a[2].toDouble(), a[3].toDouble(), a[4].toDouble(), a[5].toDouble()) }
            .filter { Instant.ofEpochMilli(it.t).atZone(ZoneId.of("UTC")).dayOfWeek.value <= 5 }
        fun agg(ms: Long): List<C> { val out = ArrayList<C>(); for (x in m) { val t = x.t / ms * ms; val l = out.lastOrNull()
            if (l != null && l.t == t) out[out.size - 1] = C(t, l.o, maxOf(l.h, x.h), minOf(l.l, x.l), x.c, l.v + x.v) else out.add(C(t, x.o, x.h, x.l, x.c, x.v)) }; return out }
        val B15 = agg(900_000L); val B5 = agg(300_000L); var i15 = 0; var i5 = 0
        val res = ArrayList<Triple<String, Long, Double>>(); var cur: Tr? = null; var pend: Pair<Rules.Sig, Long>? = null; var blocked = 0; var rev = 0; var asia = 0
        fun close(px: Double, t: Long) { val c = cur ?: return; res.add(Triple(c.model, c.t, (px - c.fill) * c.d - 0.6)); cur = null }
        for (k in m.indices) { val b = m[k]
            // a signal from the previous candle close enters at this minute's open
            pend?.let { (g, _) -> if (cur != null && cur!!.d != g.d) { close(b.o, b.t); rev++ }
                if (cur == null) cur = Tr(g.model, g.d, b.t, b.o, g.sl, b.o - g.d * g.sl, b.o + g.d * (if (g.model == "SCALP") Rules.SC_TP else Rules.BU_TP)) }
            pend = null
            cur?.let { c -> val adv = if (c.d > 0) b.l else b.h; val fav = if (c.d > 0) b.h else b.l
                if ((adv - c.sl) * c.d <= 0) close(c.sl, b.t) else if ((fav - c.tp) * c.d >= 0) close(c.tp, b.t) else {
                    c.best = maxOf(c.best, (fav - c.fill) * c.d); if (c.model == "SCALP" && c.best >= 15) c.ext = true
                    val n15 = B15.subList(maxOf(0, i15 - 15), i15); val n5 = B5.subList(maxOf(0, i5 - 21), i5)
                    val a15 = if (n15.size > 2) Ind.atr(n15, n15.size - 1, 14) else 6.0; val a5 = if (n5.size > 2) Ind.atr(n5, n5.size - 1, 20) else 3.0
                    val tg = Rules.stopTarget(c.model, c.d, c.fill, c.slD, c.sl, c.best, a5, a15); if ((tg - c.sl) * c.d >= 1.0) c.sl = tg
                    if (b.t + 60_000 - c.t > Rules.maxHoldMs(c.model, c.ext)) close(b.c, b.t) } }
            val end = b.t + 60_000
            while (i15 < B15.size && B15[i15].t + 900_000L <= end) i15++
            while (i5 < B5.size && B5[i5].t + 300_000L <= end) i5++
            if (i15 < 400) continue
            val w15 = B15.subList(i15 - 400, i15); val quiet = Rules.mode(w15, Instant.ofEpochMilli(end).atZone(ZoneId.of("America/New_York")).hour).first == "QUIET"
            var g: Rules.Sig? = null
            if (end % 900_000L == 0L) g = Rules.scalp(w15, Instant.ofEpochMilli(w15.last().t).atZone(ZoneId.of("America/New_York")).let { it.hour in 8..15 }, null)
            if (g == null && end % 300_000L == 0L && i5 >= 30) g = Rules.burst(B5.subList(i5 - 30, i5), w15)
            if (g != null && !Rules.allowed(g.model, Rules.sess(end))) { g = null; asia++ }
            if (g != null) { if (quiet) blocked++ else if (cur == null || cur!!.d != g.d) pend = g to end }
        }
        val split = Instant.parse("2026-09-01T00:00:00Z").toEpochMilli(); val days = { L: List<Triple<String, Long, Double>> -> L.map { it.second / 86400000 }.toSet().size.coerceAtLeast(1) }
        val sb = StringBuilder("ARIES11 REPLAY (Binance 1m, \$0.60/trade, 1 oz)\n")
        for (mo in listOf("SCALP", "BURST", "ALL")) for ((nm, L) in listOf("Feb-Aug" to res.filter { it.second < split }, "Sep-Dec" to res.filter { it.second >= split })) {
            val x = if (mo == "ALL") L else L.filter { it.first == mo }; if (x.isEmpty()) continue
            sb.append("%-6s %-8s n=%4d  %.1f/din  jeet=%2.0f%%  \$/trade=%+.2f  kul=\$%+.0f\n".format(mo, nm, x.size, x.size.toDouble() / days(x), 100.0 * x.count { it.third > 0 } / x.size, x.map { it.third }.average(), x.sumOf { it.third })) }
        sb.append("QUIET ki wajah se roke: $blocked · Asia SCALP roke: $asia · ulte signal par palte: $rev\n")
        println(sb); File(System.getProperty("user.dir"), "build/replay.txt").apply { parentFile.mkdirs() }.writeText(sb.toString())
        assertTrue("replay mein trade hi nahi", res.size > 50)
    }

    /** V63 🔶 R1 ON mode exactly like the app: 🟣 SCALP has priority (closes an R1 trade), else R1-Burst / R1 (6-layer), $1.81 cost (500 PKR). */
    @Test fun replayR1() {
        val path = System.getenv("XAU_CSV") ?: ""; if (path.isEmpty() || !File(path).exists()) { println("XAU_CSV nahi — R1 replay skip"); return }
        val m = GZIPInputStream(File(path).inputStream()).bufferedReader().readLines().drop(1).map { val a = it.split(","); C(a[0].toLong(), a[1].toDouble(), a[2].toDouble(), a[3].toDouble(), a[4].toDouble(), a[5].toDouble(), if (a.size > 6) a[6].toDouble() else 0.0) }
            .filter { Instant.ofEpochMilli(it.t).atZone(ZoneId.of("UTC")).dayOfWeek.value <= 5 }
        fun agg(ms: Long): List<C> { val out = ArrayList<C>(); for (x in m) { val t = x.t / ms * ms; val l = out.lastOrNull()
            if (l != null && l.t == t) out[out.size - 1] = C(t, l.o, maxOf(l.h, x.h), minOf(l.l, x.l), x.c, l.v + x.v, l.tb + x.tb) else out.add(C(t, x.o, x.h, x.l, x.c, x.v, x.tb)) }; return out }
        val B15 = agg(900_000L); val B5 = agg(300_000L); var i15 = 0; var i5 = 0; val COST = 1.81
        val res = ArrayList<Triple<String, Long, Double>>(); var cur: Tr? = null; var pend: Rules.Sig? = null
        fun close(px: Double) { val c = cur ?: return; res.add(Triple(c.model, c.t, (px - c.fill) * c.d - COST)); cur = null }
        for (k in m.indices) { val b = m[k]
            pend?.let { g -> val cr = cur; if (cr != null && (cr.d != g.d || (g.model == "SCALP" && Rules.isR1(cr.model)))) close(b.o)
                if (cur == null) cur = Tr(g.model, g.d, b.t, b.o, g.sl, b.o - g.d * g.sl, b.o + g.d * Rules.tpOf(g.model)) }
            pend = null
            cur?.let { c -> val adv = if (c.d > 0) b.l else b.h; val fav = if (c.d > 0) b.h else b.l
                if ((adv - c.sl) * c.d <= 0) close(c.sl) else if ((fav - c.tp) * c.d >= 0) close(c.tp) else {
                    c.best = maxOf(c.best, (fav - c.fill) * c.d); if (c.model == "SCALP" && c.best >= 15) c.ext = true
                    val n15 = B15.subList(maxOf(0, i15 - 15), i15); val n5 = B5.subList(maxOf(0, i5 - 25), i5)
                    val a15 = if (n15.size > 2) Ind.atr(n15, n15.size - 1, 14) else 6.0; val a5 = if (n5.size > 2) Ind.atr(n5, n5.size - 1, 20) else 3.0
                    var strong = false; if (n5.size >= 25) { val e = Ind.ema(n5.map { it.c }.toDoubleArray(), 21); val L = n5.takeLast(12); val v = L.sumOf { it.v }
                        strong = (e[e.size - 1] - e[e.size - 4]) * c.d > 0.35 * a5 && ((if (v > 0) L.sumOf { it.tb } / v else 0.5) - 0.5) * c.d > 0 }
                    val tg = Rules.stopTarget(c.model, c.d, c.fill, c.slD, c.sl, c.best, a5, a15, strong)
                    if (c.model == "R1" && (tg - c.sl) * c.d > 0 && (b.c - tg) * c.d <= 0.3) close(b.c) else { if ((tg - c.sl) * c.d >= 1.0) c.sl = tg
                        if (b.t + 60_000 - c.t > Rules.maxHoldMs(c.model, c.ext)) close(b.c) } } }
            val end = b.t + 60_000
            while (i15 < B15.size && B15[i15].t + 900_000L <= end) i15++
            while (i5 < B5.size && B5[i5].t + 300_000L <= end) i5++
            if (i15 < 400) continue
            val w15 = B15.subList(i15 - 400, i15); val quiet = Rules.mode(w15, Instant.ofEpochMilli(end).atZone(ZoneId.of("America/New_York")).hour).first == "QUIET"
            var g: Rules.Sig? = null
            if (end % 900_000L == 0L) g = Rules.scalp(w15, Instant.ofEpochMilli(w15.last().t).atZone(ZoneId.of("America/New_York")).let { it.hour in 8..15 }, null)
            if (g != null && (quiet || !Rules.allowed("SCALP", Rules.sess(end)))) g = null
            if (g == null && end % 900_000L == 0L) g = Rules.r15(w15)
            if (g == null && end % 300_000L == 0L && i5 >= 30) { val w5 = B5.subList(i5 - 30, i5); g = Rules.burst(w5, w15)?.copy(model = "R1B") ?: Rules.r1(w5, Rules.sess(end), 0.0) }
            if (g != null) { val cr = cur
                if (cr == null || cr.d != g.d || (g.model == "SCALP" && Rules.isR1(cr.model))) { if (!(cr != null && !Rules.isR1(cr.model) && Rules.isR1(g.model))) pend = g } }
        }
        val split = Instant.parse("2026-09-01T00:00:00Z").toEpochMilli(); val days = { L: List<Triple<String, Long, Double>> -> L.map { it.second / 86400000 }.toSet().size.coerceAtLeast(1) }
        val sb = StringBuilder("ARIES11 R1-ON REPLAY (Binance 1m, \$1.81/trade = 500 PKR, 1 oz)\n")
        for (mo in listOf("SCALP", "R15", "R1B", "R1", "ALL")) for ((nm, L) in listOf("Feb-Aug" to res.filter { it.second < split }, "Sep-Dec" to res.filter { it.second >= split })) {
            val x = if (mo == "ALL") L else L.filter { it.first == mo }; if (x.isEmpty()) continue
            sb.append("%-6s %-8s n=%4d  %.1f/din  jeet=%2.0f%%  \$/trade=%+.2f  kul=\$%+.0f\n".format(mo, nm, x.size, x.size.toDouble() / days(x), 100.0 * x.count { it.third > 0 } / x.size, x.map { it.third }.average(), x.sumOf { it.third })) }
        println(sb); File(System.getProperty("user.dir"), "build/replay_r1.txt").apply { parentFile.mkdirs() }.writeText(sb.toString())
        assertTrue("R1 replay mein trade hi nahi", res.size > 50)
    }
}
