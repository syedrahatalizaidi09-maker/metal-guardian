package com.metalguardian.app.wear

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import java.time.ZonedDateTime
import java.util.Locale
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** Draws the "Trader Grid" dashboard (designed on a 450 × 450 round canvas, scaled to the screen). */
object GridPainter {
    private const val C = 225f
    private val G = 0xFF2BD67B.toInt(); private val R = 0xFFFF4D5E.toInt(); private val GOLD = 0xFFF5C451.toInt()
    private val DIM = 0xFF8A8FA3.toInt(); private val ORANGE = 0xFFFF9F43.toInt()

    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bold = Typeface.create("sans-serif", Typeface.BOLD)
    private val normal = Typeface.create("sans-serif", Typeface.NORMAL)
    private val light = Typeface.create("sans-serif-light", Typeface.NORMAL)

    private fun pol(r: Float, deg: Float): Pair<Float, Float> {
        val t = Math.toRadians((deg - 90).toDouble())
        return (C + r * cos(t)).toFloat() to (C + r * sin(t)).toFloat()
    }

    private fun arc(c: Canvas, r: Float, a1: Float, a2: Float, color: Int, w: Float, alpha: Int = 255) {
        var sweep = a2 - a1; if (sweep < 0) sweep += 360f
        p.style = Paint.Style.STROKE; p.strokeWidth = w; p.strokeCap = Paint.Cap.ROUND; p.color = color; p.alpha = alpha
        c.drawArc(RectF(C - r, C - r, C + r, C + r), a1 - 90, sweep, false, p)
        p.alpha = 255; p.style = Paint.Style.FILL
    }

    private fun text(c: Canvas, s: String, x: Float, y: Float, size: Float, color: Int, tf: Typeface = normal,
                     align: Paint.Align = Paint.Align.CENTER, spacing: Float = 0f, maxW: Float = 0f) {
        p.style = Paint.Style.FILL; p.typeface = tf; p.textSize = size; p.color = color; p.textAlign = align; p.letterSpacing = spacing
        var t = s
        if (maxW > 0) while (t.length > 3 && p.measureText(t) > maxW) t = t.dropLast(2) + "…"
        c.drawText(t, x, y, p); p.letterSpacing = 0f
    }

    private fun rrect(c: Canvas, l: Float, t: Float, r: Float, b: Float, rad: Float, fill: Int, stroke: Int? = null) {
        p.style = Paint.Style.FILL; p.color = fill; c.drawRoundRect(RectF(l, t, r, b), rad, rad, p)
        if (stroke != null) { p.style = Paint.Style.STROKE; p.strokeWidth = 1.5f; p.color = stroke; c.drawRoundRect(RectF(l, t, r, b), rad, rad, p); p.style = Paint.Style.FILL }
    }

    private fun hourAngle(h: Double) = (h / 24.0 * 360.0).toFloat()

    private fun fmtPrice(v: Double) = if (v.isNaN()) "—" else String.format(Locale.ENGLISH, "%,.2f", v)
    private fun fmtPct(v: Double) = if (v.isNaN()) "" else String.format(Locale.ENGLISH, "%+.2f%%", v)

    private fun countdown(ms: Long, seconds: Boolean): String {
        val s = ms / 1000; val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60
        return if (seconds) (if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec))
        else if (h > 0) "${h}h${"%02d".format(m)}m" else "${m}m"
    }

    private fun sessionRing(c: Canvas, now: ZonedDateTime, ambient: Boolean) {
        val pk = now.withZoneSameInstant(Sessions.PKT)
        if (!ambient) { p.style = Paint.Style.STROKE; p.strokeWidth = 22f; p.color = 0xFF1C2030.toInt(); c.drawCircle(C, C, 209f, p); p.style = Paint.Style.FILL }
        val radii = floatArrayOf(216f, 209f, 202f)
        Sessions.ALL.forEachIndexed { i, s ->
            val (o, cl) = Sessions.hoursPkt(s, pk.toLocalDate())
            arc(c, radii[i], hourAngle(o), hourAngle(cl % 24), if (ambient) 0xFF3A3F50.toInt() else s.color, if (ambient) 3f else 5f)
            if (!ambient) { val (x, y) = pol(226f, hourAngle((o + cl) / 2 % 24)); text(c, s.short, x, y + 3, 8.5f, s.color, bold) }
        }
        if (!ambient) for (h in 0 until 24 step 3) { val (x, y) = pol(189f, hourAngle(h.toDouble())); text(c, "$h", x, y + 3, 8f, 0xFF555B70.toInt()) }
        val (x, y) = pol(209f, hourAngle(pk.hour + pk.minute / 60.0))
        p.color = if (ambient) 0xFFBBBBBB.toInt() else Color.WHITE; c.drawCircle(x, y, if (ambient) 5f else 6f, p)
        if (!ambient) { p.style = Paint.Style.STROKE; p.strokeWidth = 2f; p.color = 0xFF0B0D14.toInt(); c.drawCircle(x, y, 6f, p); p.style = Paint.Style.FILL }
    }

    fun draw(c: Canvas, bounds: Rect, now: ZonedDateTime, ambient: Boolean, s: Market.Snap) {
        c.save()
        val sc = min(bounds.width(), bounds.height()) / 450f
        c.translate(bounds.left + (bounds.width() - 450f * sc) / 2, bounds.top + (bounds.height() - 450f * sc) / 2)
        c.scale(sc, sc)
        c.drawColor(Color.BLACK)
        if (ambient) drawAmbient(c, now, s) else drawSimple(c, now, s) // V40: no busy picture — numbers only; tap opens the app
        c.restore()
    }

    private fun timeStr(now: ZonedDateTime): Pair<String, String> {
        val pk = now.withZoneSameInstant(Sessions.PKT)
        val h = if (pk.hour % 12 == 0) 12 else pk.hour % 12
        val day = pk.dayOfWeek.name.take(3) + " " + pk.dayOfMonth + " " + pk.month.name.take(3)
        return "$h:${"%02d".format(pk.minute)}" to "$day · ${if (pk.hour < 12) "AM" else "PM"}"
    }

    private fun drawActive(c: Canvas, now: ZonedDateTime, s: Market.Snap) {
        val ms = now.toInstant().toEpochMilli()
        p.color = 0xFF0B0D14.toInt(); c.drawCircle(C, C, 225f, p)
        sessionRing(c, now, false)
        val (t, d) = timeStr(now)
        text(c, t, C, 92f, 50f, Color.WHITE, bold)
        text(c, d, C, 111f, 12f, DIM, normal, spacing = 0.15f)

        // gold price + %
        val up = !(s.chgPct < 0)
        val col = if (s.chgPct.isNaN()) DIM else if (up) G else R
        rrect(c, 108f, 122f, 342f, 156f, 17f, if (s.chgPct.isNaN()) 0xFF1A1D27.toInt() else if (up) 0xFF13261C.toInt() else 0xFF2A1216.toInt())
        text(c, "GOLD", 124f, 145f, 12f, GOLD, bold, Paint.Align.LEFT)
        text(c, fmtPrice(s.px), 214f, 146f, 17f, Color.WHITE, bold)
        if (!s.chgPct.isNaN()) {
            val path = Path()
            if (up) { path.moveTo(268f, 144f); path.lineTo(274f, 135f); path.lineTo(280f, 144f) } else { path.moveTo(268f, 135f); path.lineTo(274f, 144f); path.lineTo(280f, 135f) }
            path.close(); p.color = col; c.drawPath(path, p)
            text(c, fmtPct(s.chgPct), 332f, 145f, 13f, col, bold, Paint.Align.RIGHT)
        }
        if (s.priceAt > 0 && ms - s.priceAt > 5 * 60_000) text(c, "price ${countdown(ms - s.priceAt, false)} purani", C, 166f, 9f, ORANGE)

        // candles (5m)
        val x0 = 92f; val x1 = 358f; val y0 = 168f; val y1 = 262f
        rrect(c, x0 - 6, y0 - 4, x1 + 6, y1 + 4, 10f, 0xFF11141F.toInt())
        val cs = s.candles.takeLast(26)
        if (cs.size >= 2) {
            val lo = cs.minOf { it.l }; val hi = cs.maxOf { it.h }; val rng = max(hi - lo, 0.5)
            fun y(v: Double) = (y1 - 6 - (v - lo) / rng * (y1 - y0 - 12)).toFloat()
            val step = (x1 - x0 - 12) / max(cs.size - 1, 1)
            cs.forEachIndexed { i, k ->
                val x = x0 + 6 + i * step; val cc = if (k.c >= k.o) G else R
                p.color = cc; p.strokeWidth = 1.3f; c.drawLine(x, y(k.h), x, y(k.l), p)
                val top = min(y(k.o), y(k.c)); val bh = max(1.5f, kotlin.math.abs(y(k.o) - y(k.c)))
                c.drawRect(x - 3, top, x + 3, top + bh, p)
            }
            // last price line
            val ly = y(cs.last().c); p.color = GOLD; p.strokeWidth = 1f
            var xx = x0; while (xx < x1) { c.drawLine(xx, ly, min(xx + 3, x1), ly, p); xx += 6 }
            text(c, "5m", x0 + 2, y0 + 10, 9f, DIM, normal, Paint.Align.LEFT)
            text(c, "${"%.0f".format(hi)} / ${"%.0f".format(lo)}", x1 - 2, y0 + 10, 8f, DIM, normal, Paint.Align.RIGHT)
        } else text(c, "candles load ho rahi hain…", C, 218f, 11f, DIM)

        // speedometer: buyers vs sellers (taker volume, last hour)
        val b = s.buyers
        c.save(); c.translate(158f - C, 318f - C)
        arc(c, 40f, -90f, -31f, R, 8f); arc(c, 40f, -29f, 29f, 0xFF5A6075.toInt(), 8f); arc(c, 40f, 31f, 90f, G, 8f)
        if (b >= 0) {
            val (nx, ny) = pol(30f, -90f + b * 1.8f)
            p.color = Color.WHITE; p.strokeWidth = 3f; p.strokeCap = Paint.Cap.ROUND; c.drawLine(C, C, nx, ny, p); c.drawCircle(C, C, 4f, p)
        }
        c.restore()
        val bl = when { b < 0 -> "—"; b >= 55 -> "BUYERS $b"; b <= 45 -> "SELLERS ${100 - b}"; else -> "BARABAR $b" }
        text(c, bl, 158f, 333f, 11f, if (b >= 55) G else if (b in 0..45) R else DIM, bold)

        // news box
        val ev = s.nextEvent(ms)
        if (ev != null) {
            val live = ms >= ev.t
            val hiImp = ev.impact == "High"
            rrect(c, 214f, 276f, 354f, 334f, 12f, if (live) 0xFF3A1014.toInt() else 0xFF2A1A10.toInt(), if (live) R else ORANGE)
            text(c, if (live) "● LIVE NEWS · USD" else "NEWS · ${if (hiImp) "HIGH" else "MED"} · USD", 226f, 293f, 9f, if (live) R else ORANGE, bold, Paint.Align.LEFT)
            text(c, ev.title, 226f, 309f, 12f, Color.WHITE, bold, Paint.Align.LEFT, maxW = 120f)
            val pk = java.time.Instant.ofEpochMilli(ev.t).atZone(Sessions.PKT)
            val hh = if (pk.hour % 12 == 0) 12 else pk.hour % 12
            text(c, "$hh:${"%02d".format(pk.minute)} ${if (pk.hour < 12) "AM" else "PM"}", 226f, 326f, 11f, DIM, normal, Paint.Align.LEFT)
            text(c, if (live) "+" + countdown(ms - ev.t, true) else countdown(ev.t - ms, true), 342f, 326f, 13f, if (live) R else ORANGE, bold, Paint.Align.RIGHT)
        } else {
            rrect(c, 214f, 276f, 354f, 334f, 12f, 0xFF161A24.toInt())
            text(c, "NEWS", 226f, 293f, 9f, DIM, bold, Paint.Align.LEFT)
            text(c, if (s.newsAt == 0L) "load ho rahi hai…" else "Koi bari USD news", 226f, 312f, 11f, Color.WHITE, normal, Paint.Align.LEFT)
            if (s.newsAt > 0) text(c, "agle 7 din mein nahi", 226f, 327f, 10f, DIM, normal, Paint.Align.LEFT)
        }

        // signal badge (last 20 min) or session line
        val sig = s.signal
        if (sig != null && ms - sig.t < 20 * 60_000) {
            val buy = sig.side == "BUY"
            rrect(c, 110f, 344f, 340f, 368f, 12f, if (buy) G else R)
            text(c, "${if (buy) "▲ BUY" else "▼ SELL"} SIGNAL${if (sig.entry.isNotBlank()) " · " + sig.entry else ""} · ${countdown(ms - sig.t, false)}", C, 361f, 12f, 0xFF04120A.toInt(), bold)
        } else text(c, Sessions.line(now), C, 360f, 12f, GOLD, bold, maxW = 300f)
        val phoneFresh = s.phone.isNotBlank() && ms - s.phoneAt < 10 * 60_000
        text(c, if (phoneFresh) "📱 " + s.phone else s.robot.ifBlank { "Robot data aa raha hai…" }, C, 381f, 10f, DIM, normal, maxW = 260f)
        val mon = ms - s.monitorAt < 3 * 60_000L
        text(c, if (mon && s.monitorOk) "⌚ watch monitor ON · ${countdown(ms - s.monitorAt, false)} pehle" else if (mon) "⌚ internet nahi mila — dobara koshish" else "⌚ monitor band — app kholein",
            C, 398f, 9f, if (mon && s.monitorOk) 0xFF3FA86B.toInt() else ORANGE, normal)
    }

    /** V40 screen-on face: clock + the always-on numbers in bright colours, signal pill, tap hint. */
    private fun drawSimple(c: Canvas, now: ZonedDateTime, s: Market.Snap) {
        val ms = now.toInstant().toEpochMilli()
        sessionRing(c, now, false)
        val (tm, dt) = timeStr(now)
        text(c, tm, C, 92f, 54f, Color.WHITE, bold)
        text(c, dt, C, 116f, 15f, DIM, bold, spacing = 0.06f)
        text(c, if (s.pmex) "PMEX GOLD" else "GOLD", C, 148f, 17f, GOLD, bold, spacing = 0.08f)
        text(c, fmtPrice(s.px), C, 196f, 50f, Color.WHITE, bold)
        if (!s.chgPct.isNaN()) text(c, (if (s.chgPct >= 0) "▲ " else "▼ ") + fmtPct(s.chgPct), C, 224f, 22f, if (s.chgPct >= 0) G else R, bold)
        val sn = Sessions.now(now)
        if (sn != null) {
            text(c, if (sn.open) "${sn.name} · band ${Panel.hm12(sn.at)}" else "${sn.name} khulega ${Panel.hm12(sn.at)}", C, 258f, 19f, 0xFF8FB4FF.toInt(), bold, maxW = 330f)
            text(c, countdown(sn.at - ms, false) + if (sn.open) " baqi" else " mein", C, 286f, 25f, Color.WHITE, bold)
        } else text(c, "MARKET BAND", C, 272f, 22f, DIM, bold)
        val ev = s.nextEvent(ms)
        if (ev != null) {
            text(c, ev.title, C, 318f, 18f, ORANGE, bold, maxW = 290f)
            text(c, if (ms >= ev.t) "● LIVE abhi" else "${Panel.hm12(ev.t)} · ${countdown(ev.t - ms, false)}", C, 344f, 22f, Color.WHITE, bold, maxW = 280f)
        } else text(c, "Koi bari USD news nahi", C, 330f, 16f, DIM, maxW = 280f)
        val sig = s.signal
        if (sig != null && ms - sig.t < 20 * 60_000) {
            val buy = sig.side == "BUY"
            rrect(c, 110f, 362f, 340f, 394f, 16f, if (buy) G else R)
            text(c, "${if (buy) "▲ BUY" else "▼ SELL"}${if (sig.entry.isNotBlank()) " " + sig.entry else ""} · ${(ms - sig.t) / 60_000}m", C, 384f, 17f, 0xFF0B0D14.toInt(), bold, maxW = 220f)
        } else text(c, "tap → Metal Guardian", C, 386f, 14f, DIM, bold)
    }

    private fun drawAmbient(c: Canvas, now: ZonedDateTime, s: Market.Snap) {
        val ms = now.toInstant().toEpochMilli()
        sessionRing(c, now, true)
        // V31 always-on: big price, session (name, close time, timer), next big news (time + timer). Updates once a minute.
        text(c, if (s.pmex) "PMEX GOLD" else "GOLD", C, 96f, 20f, 0xFF8F7D4A.toInt(), bold)
        text(c, if (s.px.isNaN()) "—" else String.format(Locale.ENGLISH, "%,.2f", s.px), C, 158f, 62f, 0xFFDDDDDD.toInt(), bold)
        if (!s.chgPct.isNaN()) text(c, (if (s.chgPct >= 0) "▲ " else "▼ ") + fmtPct(s.chgPct), C, 192f, 26f, if (s.chgPct >= 0) 0xFF3FA86B.toInt() else 0xFFB8444F.toInt(), bold)
        val sn = Sessions.now(now)
        if (sn != null) {
            text(c, if (sn.open) "${sn.name} · band ${Panel.hm12(sn.at)}" else "${sn.name} khulega ${Panel.hm12(sn.at)}", C, 238f, 22f, 0xFF9AA8C8.toInt(), bold, maxW = 340f)
            text(c, countdown(sn.at - ms, false) + if (sn.open) " baqi" else " mein", C, 274f, 30f, 0xFFCCCCCC.toInt(), bold)
        } else text(c, "MARKET BAND", C, 256f, 24f, 0xFF888888.toInt(), bold)
        val ev = s.nextEvent(ms)
        if (ev != null) {
            text(c, ev.title, C, 318f, 21f, 0xFFC9A26A.toInt(), bold, maxW = 300f)
            text(c, if (ms >= ev.t) "● LIVE abhi" else "${Panel.hm12(ev.t)} · ${countdown(ev.t - ms, false)}", C, 352f, 26f, 0xFFCCCCCC.toInt(), bold, maxW = 280f)
        } else text(c, "Koi bari USD news nahi", C, 330f, 18f, 0xFF888888.toInt(), maxW = 280f)
    }
}
