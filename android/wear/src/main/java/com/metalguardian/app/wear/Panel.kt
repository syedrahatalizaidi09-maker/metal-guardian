package com.metalguardian.app.wear

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import java.time.Instant
import java.time.ZonedDateTime
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * V30 "Trader Grid" panel — big, readable, no clock.
 * face = true  → top 125 px left empty (the watch face draws the real clock there).
 * face = false → the app: top shows the market mood instead of a clock.
 * Theme colour follows who is active: buyers = green, sellers = red, even = gold
 * (an active BUY/SELL signal overrides it).
 * Designed on 450 × 450.
 */
object Panel {
    private const val C = 225f
    val G = 0xFF2BD67B.toInt(); val R = 0xFFFF4D5E.toInt(); val GOLD = 0xFFF5C451.toInt()
    private val DIM = 0xFFA3A8BA.toInt(); private val ORANGE = 0xFFFF9F43.toInt()
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bold = Typeface.create("sans-serif-condensed", Typeface.BOLD)
    private val med = Typeface.create("sans-serif-medium", Typeface.NORMAL)

    data class Mood(val color: Int, val label: String, val dim: Int)

    fun mood(s: Market.Snap, ms: Long): Mood {
        val sig = s.signal
        if (sig != null && ms - sig.t < 20 * 60_000) return if (sig.side == "BUY") Mood(G, "▲ BUY SIGNAL", 0xFF0F2A1C.toInt()) else Mood(R, "▼ SELL SIGNAL", 0xFF2E1015.toInt())
        val b = s.buyers
        return when {
            b < 0 -> Mood(GOLD, "—", 0xFF2A2412.toInt())
            b >= 55 -> Mood(G, "▲ BUYERS $b%", 0xFF0F2A1C.toInt())
            b <= 45 -> Mood(R, "▼ SELLERS ${100 - b}%", 0xFF2E1015.toInt())
            else -> Mood(GOLD, "↔ BARABAR $b%", 0xFF2A2412.toInt())
        }
    }

    private fun text(c: Canvas, s: String, x: Float, y: Float, size: Float, color: Int, tf: Typeface = med,
                     align: Paint.Align = Paint.Align.CENTER, maxW: Float = 0f) {
        p.style = Paint.Style.FILL; p.typeface = tf; p.textSize = size; p.color = color; p.textAlign = align
        var t = s
        if (maxW > 0) while (t.length > 3 && p.measureText(t) > maxW) t = t.dropLast(2) + "…"
        c.drawText(t, x, y, p)
    }

    /** split into at most 2 lines that fit maxW */
    private fun wrap2(s: String, size: Float, tf: Typeface, maxW: Float): List<String> {
        p.typeface = tf; p.textSize = size
        if (p.measureText(s) <= maxW) return listOf(s)
        val w = s.split(" "); var a = ""; var i = 0
        while (i < w.size && p.measureText((a + " " + w[i]).trim()) <= maxW) { a = (a + " " + w[i]).trim(); i++ }
        if (a.isEmpty()) return listOf(s)
        return listOf(a, w.drop(i).joinToString(" "))
    }

    private fun box(c: Canvas, l: Float, t: Float, r: Float, b: Float, fill: Int, stroke: Int? = null, rad: Float = 14f) {
        p.style = Paint.Style.FILL; p.color = fill; c.drawRoundRect(RectF(l, t, r, b), rad, rad, p)
        if (stroke != null) { p.style = Paint.Style.STROKE; p.strokeWidth = 2f; p.color = stroke; c.drawRoundRect(RectF(l, t, r, b), rad, rad, p); p.style = Paint.Style.FILL }
    }

    private fun price(v: Double) = if (v.isNaN()) "—" else String.format(Locale.ENGLISH, "%,.2f", v)
    fun hm12(t: Long): String { val z = Instant.ofEpochMilli(t).atZone(Sessions.PKT); val h = if (z.hour % 12 == 0) 12 else z.hour % 12; return "$h:${"%02d".format(z.minute)} ${if (z.hour < 12) "AM" else "PM"}" }
    fun countdown(ms: Long): String { val s = max(0L, ms / 1000); val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec) }

    /** active session(s): name, since when, how long left (sessions are 9 h long) */
    fun sessionInfo(now: ZonedDateTime): Triple<String, String, Int> {
        val st = Sessions.status(now); val open = st.filter { it.open }.sortedByDescending { it.minutes }
        if (open.isEmpty()) {
            val n = st.filter { !it.open }.minByOrNull { it.minutes } ?: return Triple("MARKET BAND", "Weekend", DIM)
            return Triple("${n.s.name} khulega", "${Sessions.dur(n.minutes)} mein · ${hm12(System.currentTimeMillis() + n.minutes * 60_000)}", n.s.color)
        }
        val a = open.first(); val since = 9 * 60 - a.minutes
        val more = if (open.size > 1) " + " + open.drop(1).joinToString(" + ") { it.s.short } else ""
        return Triple("${a.s.name}$more", "${Sessions.dur(since)} se · ${Sessions.dur(a.minutes)} baqi", a.s.color)
    }

    @Volatile var alertsOn = true // set by the app (notification permission)

    fun draw(c: Canvas, bounds: Rect, now: ZonedDateTime, s: Market.Snap, face: Boolean) {
        c.save()
        val sc = min(bounds.width(), bounds.height()) / 450f
        c.translate(bounds.left + (bounds.width() - 450f * sc) / 2, bounds.top + (bounds.height() - 450f * sc) / 2)
        c.scale(sc, sc)
        c.drawColor(Color.BLACK)
        val ms = now.toInstant().toEpochMilli(); val m = mood(s, ms)

        // theme rim + session progress
        p.style = Paint.Style.STROKE; p.strokeWidth = 7f; p.color = m.color; p.alpha = 210; c.drawCircle(C, C, 219f, p); p.alpha = 255
        val pk = now.withZoneSameInstant(Sessions.PKT)
        Sessions.ALL.forEachIndexed { i, ss ->
            val (o, cl) = Sessions.hoursPkt(ss, pk.toLocalDate()); val r = 207f - i * 7f
            p.strokeWidth = 4f; p.color = ss.color; p.strokeCap = Paint.Cap.ROUND
            var sweep = ((cl - o) / 24.0 * 360).toFloat()
            c.drawArc(RectF(C - r, C - r, C + r, C + r), (o / 24.0 * 360).toFloat() - 90, sweep, false, p)
        }
        p.style = Paint.Style.FILL
        val ang = Math.toRadians((pk.hour + pk.minute / 60.0) / 24.0 * 360 - 90)
        p.color = Color.WHITE; c.drawCircle(C + 200f * kotlin.math.cos(ang).toFloat(), C + 200f * kotlin.math.sin(ang).toFloat(), 7f, p)

        if (face) { drawFace(c, now, s, m, ms); c.restore(); return }

        // top (app only — the face puts its clock here)
        if (!face) {
            text(c, m.label, C, 92f, 34f, m.color, bold)
            text(c, "tap karein → detail", C, 118f, 16f, DIM)
        }

        // gold price + % (green up / red down)
        val up = !(s.chgPct < 0); val pc = if (s.chgPct.isNaN()) DIM else if (up) G else R
        box(c, 70f, 128f, 380f, 172f, if (s.chgPct.isNaN()) 0xFF1A1D27.toInt() else if (up) 0xFF102A1C.toInt() else 0xFF2E1016.toInt(), pc, 22f)
        text(c, if (s.pmex) "PMEX" else "GOLD", 84f, 157f, 16f, GOLD, bold, Paint.Align.LEFT)
        text(c, price(s.px), 136f, 160f, 25f, Color.WHITE, bold, Paint.Align.LEFT)
        if (!s.chgPct.isNaN()) text(c, (if (up) "▲" else "▼") + String.format(Locale.ENGLISH, "%+.2f%%", s.chgPct), 368f, 158f, 18f, pc, bold, Paint.Align.RIGHT)

        // 5-min candles
        val x0 = 58f; val x1 = 392f; val y0 = 178f; val y1 = 258f
        box(c, x0, y0, x1, y1, 0xFF10131C.toInt(), null, 12f)
        val cs = s.candles.takeLast(24)
        if (cs.size >= 2) {
            val lo = cs.minOf { it.l }; val hi = cs.maxOf { it.h }; val rng = max(hi - lo, 0.5)
            fun y(v: Double) = (y1 - 8 - (v - lo) / rng * (y1 - y0 - 16)).toFloat()
            val step = (x1 - x0 - 46) / max(cs.size - 1, 1)
            cs.forEachIndexed { i, k ->
                val x = x0 + 34 + i * step; p.color = if (k.c >= k.o) G else R
                p.strokeWidth = 2f; c.drawLine(x, y(k.h), x, y(k.l), p)
                val top = min(y(k.o), y(k.c)); c.drawRect(x - 4.5f, top, x + 4.5f, top + max(2f, abs(y(k.o) - y(k.c))), p)
            }
            text(c, "5m", x0 + 10, y0 + 20, 14f, DIM, med, Paint.Align.LEFT)
        } else text(c, "candles load ho rahi hain…", C, 224f, 16f, DIM)

        // session box
        val (sn, sl, scol) = sessionInfo(now)
        box(c, 66f, 264f, 222f, 350f, 0xFF161A26.toInt(), scol)
        text(c, "SESSION", 80f, 282f, 13f, DIM, bold, Paint.Align.LEFT)
        text(c, sn, 80f, 304f, 18f, scol, bold, Paint.Align.LEFT, maxW = 136f)
        val sp = sl.split(" · ")
        text(c, sp[0], 80f, 324f, 15f, Color.WHITE, med, Paint.Align.LEFT, maxW = 136f)
        if (sp.size > 1) text(c, sp[1], 80f, 342f, 15f, Color.WHITE, med, Paint.Align.LEFT, maxW = 136f)

        // news box (most important upcoming USD news, 12-hour time + live countdown)
        val ev = s.nextEvent(ms)
        if (ev != null) {
            val live = ms >= ev.t; val col = if (live) R else ORANGE
            box(c, 228f, 264f, 384f, 350f, if (live) 0xFF3A1014.toInt() else 0xFF2A1A10.toInt(), col)
            text(c, if (live) "● LIVE NEWS" else "NEWS · ${if (ev.impact == "High") "HIGH" else "MED"}", 242f, 282f, 13f, col, bold, Paint.Align.LEFT)
            val tl = wrap2(ev.title, 15f, bold, 134f)
            tl.forEachIndexed { i, t -> text(c, t, 242f, 300f + i * 17f, 15f, Color.WHITE, bold, Paint.Align.LEFT, maxW = 134f) }
            text(c, hm12(ev.t), 242f, 342f, 14f, DIM, med, Paint.Align.LEFT)
            text(c, if (live) "+" + countdown(ms - ev.t) else countdown(ev.t - ms), 374f, 342f, 16f, col, bold, Paint.Align.RIGHT)
        } else {
            box(c, 228f, 264f, 384f, 350f, 0xFF161A26.toInt())
            text(c, "NEWS", 242f, 286f, 13f, DIM, bold, Paint.Align.LEFT)
            text(c, if (s.newsAt == 0L) "load ho rahi hai…" else "Koi bari USD news", 242f, 310f, 15f, Color.WHITE, med, Paint.Align.LEFT)
            if (s.newsAt > 0) text(c, "agle 7 din nahi", 242f, 330f, 14f, DIM, med, Paint.Align.LEFT)
        }

        // bottom: active signal, else who is in control
        val sig = s.signal
        if (sig != null && ms - sig.t < 20 * 60_000) {
            val buy = sig.side == "BUY"
            box(c, 92f, 356f, 358f, 394f, if (buy) G else R, null, 20f)
            text(c, "${if (buy) "▲ BUY" else "▼ SELL"}${if (sig.entry.isNotBlank()) " " + sig.entry else ""} · ${(ms - sig.t) / 60_000}m", C, 382f, 19f, 0xFF04120A.toInt(), bold, maxW = 250f)
        } else {
            box(c, 92f, 356f, 358f, 394f, m.dim, m.color, 20f)
            val td = WatchEngine.trDir
            if (!face && td != 0 && ms - WatchEngine.trAt < 40 * 60_000L) text(c, "M15 ${if (td > 0) "▲ UP" else "▼ DOWN"} · ${if (WatchEngine.trAdx >= 25) "STRONG" else "weak"} · ADX ${WatchEngine.trAdx.toInt()}", C, 381f, 16f, if (td > 0) G else R, bold, maxW = 250f)
            else text(c, if (face) m.label else Sessions.line(now), C, 381f, if (face) 19f else 13f, m.color, bold, maxW = 250f)
        }
        val (sl2, sc2) = statusLine(s, ms, alertsOn)
        text(c, sl2, C, 414f, 13f, sc2)
        c.restore()
    }

    /** V31 watch face picture: only gold price (big) + candles + who is in control.
     *  Clock (top), session and news (with live timers) are drawn by the watch face itself. */
    private fun drawFace(c: Canvas, now: ZonedDateTime, s: Market.Snap, m: Mood, ms: Long) {
        val up = !(s.chgPct < 0); val pc = if (s.chgPct.isNaN()) DIM else if (up) G else R
        box(c, 52f, 120f, 398f, 186f, if (s.chgPct.isNaN()) 0xFF1A1D27.toInt() else if (up) 0xFF102A1C.toInt() else 0xFF2E1016.toInt(), pc, 26f)
        text(c, if (s.pmex) "PMEX GOLD" else "GOLD", 72f, 142f, 14f, GOLD, bold, Paint.Align.LEFT)
        text(c, price(s.px), 70f, 177f, 40f, Color.WHITE, bold, Paint.Align.LEFT, maxW = 210f)
        if (!s.chgPct.isNaN()) {
            text(c, if (up) "▲" else "▼", 384f, 148f, 20f, pc, bold, Paint.Align.RIGHT)
            text(c, String.format(Locale.ENGLISH, "%+.2f%%", s.chgPct), 384f, 174f, 21f, pc, bold, Paint.Align.RIGHT)
        }
        // candles (last 14 × 5m, wider bodies) + mood label
        val x0 = 50f; val x1 = 400f; val y0 = 192f; val y1 = 262f
        box(c, x0, y0, x1, y1, 0xFF10131C.toInt(), null, 12f)
        val cs = s.candles.takeLast(14)
        if (cs.size >= 2) {
            val lo = cs.minOf { it.l }; val hi = cs.maxOf { it.h }; val rng = max(hi - lo, 0.5)
            fun y(v: Double) = (y1 - 6 - (v - lo) / rng * (y1 - y0 - 30)).toFloat()
            val step = (x1 - x0 - 40) / max(cs.size - 1, 1)
            cs.forEachIndexed { i, k ->
                val x = x0 + 20 + i * step; p.color = if (k.c >= k.o) G else R
                p.strokeWidth = 3f; c.drawLine(x, y(k.h), x, y(k.l), p)
                val top = min(y(k.o), y(k.c)); c.drawRect(x - 7f, top, x + 7f, top + max(3f, abs(y(k.o) - y(k.c))), p)
            }
        }
        text(c, m.label, C, y0 + 20f, 18f, m.color, bold)
    }

    /** bottom status line: data age, phone link, alerts on/off */
    fun statusLine(s: Market.Snap, ms: Long, alertsOn: Boolean): Pair<String, Int> {
        val age = if (s.priceAt > 0) (ms - s.priceAt) / 1000 else -1
        return when {
            !alertsOn -> "⚠ alerts band — tap" to R
            age < 0 -> "data aa raha hai…" to ORANGE
            age > 300 -> "⚠ price ${age / 60}m purani" to ORANGE
            else -> ("✓ live" + if (s.phoneLinked) " · 📱 link" else " · 📱 nahi") to (if (s.phoneLinked) 0xFF3FA86B.toInt() else ORANGE)
        }
    }

    /** which box was tapped (450-space) */
    fun hit(x: Float, y: Float, w: Int, h: Int): String? {
        val sc = min(w, h) / 450f; val px = (x - (w - 450f * sc) / 2) / sc; val py = (y - (h - 450f * sc) / 2) / sc
        return when {
            py in 40f..124f -> "mood"
            py in 124f..176f -> "price"
            py in 176f..262f -> "candles"
            py in 262f..352f -> if (px < 225f) "session" else "news"
            py in 352f..400f -> "mood"
            py in 400f..440f -> "status"
            else -> null
        }
    }

    /** big readable text for one box */
    fun detail(what: String, s: Market.Snap, now: ZonedDateTime): Pair<String, String> {
        val ms = now.toInstant().toEpochMilli()
        return when (what) {
            "price", "candles" -> {
                val cs = s.candles.takeLast(12)
                val hi = cs.maxOfOrNull { it.h }; val lo = cs.minOfOrNull { it.l }
                val mv = if (cs.size >= 2) cs.last().c - cs.first().o else Double.NaN
                "GOLD ${price(s.px)}" to buildString {
                    if (!s.chgPct.isNaN()) append("24 ghante: ${String.format(Locale.ENGLISH, "%+.2f%%", s.chgPct)}\n")
                    if (!mv.isNaN()) append("Pichla 1 ghanta: ${String.format(Locale.ENGLISH, "%+.1f", mv)} $\n")
                    val sh = if (s.pmex) s.off else 0.0
                    if (hi != null && lo != null) append("1 ghante ka high ${price(hi + sh)}\nlow ${price(lo + sh)}\n")
                    append(if (s.pmex) String.format(Locale.ENGLISH, "\nPMEX price: mobile wala farq %+.2f $ laga hai (Binance %s).", s.off, price(s.price))
                           else "\nYe Binance price hai. Mobile app khuli ho to watch PMEX wala farq khud laga leti hai.")
                    append("\nCandles: 5-minute.")
                }
            }
            "session" -> { val (n, l, _) = sessionInfo(now); "SESSION" to "$n\n$l\n\n${Sessions.line(now)}" }
            "news" -> {
                val evs = s.events.filter { it.t > ms - 15 * 60_000 }.take(5)
                "NEWS (USD)" to if (evs.isEmpty()) "Agle 7 din koi bari USD news nahi." else evs.joinToString("\n\n") {
                    "${it.title}\n${hm12(it.t)} · ${if (it.impact == "High") "BARI" else "darmiyani"}" + if (ms >= it.t) " · LIVE" else " · ${countdown(it.t - ms)} baqi"
                } + "\n\nNews se 15 min pehle aur 10 min baad nayi trade se bachein."
            }
            "status" -> "ALERTS & LINK" to buildString {
                append(if (alertsOn) "Watch notifications: ON ✓\n" else "Watch notifications: BAND ✗\nNeeche button se ON karein.\n")
                append(if (s.phoneLinked) "Mobile app: link ✓ (${(ms - s.phoneAt) / 1000}s pehle)\n" else "Mobile app: link nahi.\nMobile par Metal Guardian khulein aur naya APK lagayein.\n")
                append("\nWatch khud: bari USD news (15 min pehle + LIVE), bara move (\$12+ / 5 min), London/NY open, naya M15 trend, 🟣 Scalp signal.\nMobile se: signals, trade, news aur bare alerts.")
            }
            else -> {
                val m = mood(s, ms); val sig = s.signal
                m.label to buildString {
                    if (sig != null && ms - sig.t < 60 * 60_000) {
                        append("${sig.title}\nENTRY ${sig.entry}\nSL ${sig.sl}\nTP1 ${sig.tp1}  TP2 ${sig.tp2}\n${if (sig.pct.isNotBlank()) sig.pct + "% tested\n" else ""}${(ms - sig.t) / 60_000} min pehle\n\n")
                    }
                    val b = s.buyers
                    append(if (b < 0) "Buyers/sellers ka data abhi nahi." else "Pichle 1 ghante ka volume: buyers $b% · sellers ${100 - b}%.\n" +
                        when { b >= 55 -> "Khareedar haavi — BUY side mazboot."; b <= 45 -> "Bechne wale haavi — SELL side mazboot."; else -> "Barabar — saaf rukh nahi." })
                    val td = WatchEngine.trDir
                    if (td != 0) append("\n\nTrend (M15): ${if (td > 0) "UPAR ▲" else "NEECHE ▼"} · ADX ${WatchEngine.trAdx.toInt()} (${if (WatchEngine.trAdx >= 25) "strong" else if (WatchEngine.trAdx >= 20) "ban raha" else "dheema"}). EMA20/50 se — maloomat, signal nahi.")
                    append("\n\nWatch khud 🟣 Scalp rule check karti hai (har 15 min) — phone soye tab bhi BUY/SELL popup aayega.")
                    if (s.robot.isNotBlank()) append("\n\n${s.robot}")
                }
            }
        }
    }
}
