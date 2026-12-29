package com.metalguardian.app.wear

import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/** Market sessions in Pakistan time (daylight-saving changes in London / New York handled automatically). */
object Sessions {
    val PKT: ZoneId = ZoneId.of("Asia/Karachi")
    data class S(val name: String, val short: String, val color: Int, val zone: String, val open: Int, val close: Int)
    val ALL = listOf(
        S("ASIA", "ASIA", 0xFF9B7BFF.toInt(), "Asia/Tokyo", 9, 18),
        S("LONDON", "LDN", 0xFF4DA3FF.toInt(), "Europe/London", 8, 17),
        S("NEW YORK", "NY", 0xFFF5C451.toInt(), "America/New_York", 8, 17),
    )

    /** open/close as PKT hours (0..24, close may be > 24 when it ends after midnight) */
    fun hoursPkt(s: S, day: LocalDate): Pair<Double, Double> {
        val z = ZoneId.of(s.zone)
        val o = ZonedDateTime.of(day, LocalTime.of(s.open, 0), z).withZoneSameInstant(PKT)
        val c = ZonedDateTime.of(day, LocalTime.of(s.close, 0), z).withZoneSameInstant(PKT)
        val oh = o.hour + o.minute / 60.0
        var ch = c.hour + c.minute / 60.0
        if (ch <= oh) ch += 24
        return oh to ch
    }

    data class Live(val s: S, val open: Boolean, val minutes: Long) // minutes to close (open) or to open (closed)

    fun status(now: ZonedDateTime): List<Live> {
        val pk = now.withZoneSameInstant(PKT)
        val out = mutableListOf<Live>()
        for (s in ALL) {
            var best: Live? = null
            for (d in -1L..1L) {
                val z = ZoneId.of(s.zone)
                val day = pk.withZoneSameInstant(z).toLocalDate().plusDays(d)
                val o = ZonedDateTime.of(day, LocalTime.of(s.open, 0), z)
                val c = ZonedDateTime.of(day, LocalTime.of(s.close, 0), z)
                if (day.dayOfWeek.value >= 6) continue // markets closed on Sat/Sun
                if (!now.isBefore(o) && now.isBefore(c)) { best = Live(s, true, java.time.Duration.between(now, c).toMinutes()); break }
                if (now.isBefore(o)) { val m = java.time.Duration.between(now, o).toMinutes(); if (best == null || (!best.open && m < best.minutes)) best = Live(s, false, m) }
            }
            if (best != null) out += best
        }
        return out
    }

    /** V30: gold trades Sun 18:00 → Fri 17:00 New York time (closed daily 17:00–18:00) */
    fun goldOpen(now: ZonedDateTime): Boolean {
        val ny = now.withZoneSameInstant(ZoneId.of("America/New_York")); val d = ny.dayOfWeek.value; val h = ny.hour
        if (d == 6) return false
        if (d == 7) return h >= 18
        if (d == 5) return h < 17
        return h != 17
    }

    /** V31: open session name(s), when the first one closes, or the next opening */
    data class Now(val name: String, val open: Boolean, val at: Long, val color: Int)
    fun now(now: ZonedDateTime): Now? {
        val st = status(now); val ms = now.toInstant().toEpochMilli()
        val open = st.filter { it.open }
        if (open.isNotEmpty()) {
            val main = open.maxBy { it.minutes }; val first = open.minBy { it.minutes }
            val name = open.sortedByDescending { it.minutes }.joinToString(" + ") { if (open.size > 1) it.s.short else it.s.name }
            return Now(name, true, (ms + first.minutes * 60_000L + 59_999L) / 60_000L * 60_000L, main.s.color)
        }
        val n = st.filter { !it.open }.minByOrNull { it.minutes } ?: return null
        return Now(n.s.name, false, (ms + n.minutes * 60_000L + 59_999L) / 60_000L * 60_000L, n.s.color)
    }

    fun dur(min: Long): String = if (min >= 60) "${min / 60}h${"%02d".format(min % 60)}m" else "${min}m"

    /** e.g. "NEW YORK OPEN · LONDON band 1h05m" */
    fun line(now: ZonedDateTime): String {
        val st = status(now)
        val open = st.filter { it.open }.sortedByDescending { it.minutes }
        if (open.isEmpty()) {
            val n = st.filter { !it.open }.minByOrNull { it.minutes } ?: return "Market band (weekend)"
            return "Market band · ${n.s.name} khulega ${dur(n.minutes)}"
        }
        val first = open.first()
        val closing = open.drop(1).minByOrNull { it.minutes }
        return "${first.s.name} OPEN" + (closing?.let { " · ${it.s.name} band ${dur(it.minutes)}" } ?: " · band ${dur(first.minutes)}")
    }
}
