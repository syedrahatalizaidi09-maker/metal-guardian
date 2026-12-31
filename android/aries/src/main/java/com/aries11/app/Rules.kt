package com.aries11.app

import kotlin.math.max
import kotlin.math.sign

/** Pure trading rules (no Android) — the live app and the JVM replay test use exactly these functions. */
object Rules {
    data class Sig(val model: String, val d: Int, val entry: Double, val sl: Double, val why: String, val ev: Double)

    /** 🟣 SCALP on the last CLOSED 15m candle of B15 (needs ≥ 330 candles). dv = crowd value or null. */
    fun scalp(B15: List<C>, ny: Boolean, dv: Double?): Sig? { if (B15.size < 330) return null
        val cl = B15.map { it.c }.toDoubleArray(); val i = cl.size - 1; val b = B15[i]
        val e9 = Ind.ema(cl, 9); val e21 = Ind.ema(cl, 21); val e80 = Ind.ema(cl, 80); val e320 = Ind.ema(cl, 320); val ax = Ind.adx(B15)
        val trd = sign(e80[i] - e320[i]).toInt(); val slope = sign(e80[i] - e80[i - 4]).toInt()
        val d = if (trd > 0 && e9[i] > e21[i] && b.l <= e21[i] && b.c > e9[i]) 1 else if (trd < 0 && e9[i] < e21[i] && b.h >= e21[i] && b.c < e9[i]) -1 else 0
        val need = if (ny) 25.0 else 30.0
        if (d == 0 || slope != d || ax[i] <= need) return null
        val ap = dv != null && dv * d > 1
        return Sig("SCALP", d, b.c, 10.0, "15m pullback trend ke saath · ADX ${ax[i].toInt()}${if (ap) " · 🏅 A+ bheed" else ""}", if (ap) 3.5 else 1.5) }

    /** 🧪 BURST on the last CLOSED 5m candle of B5 (≥ 22), trend/ADX from the 15m candles closed before it. */
    fun burst(B5: List<C>, B15: List<C>): Sig? { if (B5.size < 22 || B15.size < 100) return null
        val n = B5.size - 1; val k = B5[n]; val a20 = Ind.atr(B5, n - 1, 20); val v20 = B5.subList(n - 20, n).map { it.v }.average(); val rng = k.h - k.l
        if (a20 <= 0 || v20 <= 0 || rng < 2 * a20 || k.v < 2 * v20) return null
        val pos = (k.c - k.l) / rng; val d = if (pos >= 0.75) 1 else if (pos <= 0.25) -1 else 0; if (d == 0) return null
        val cl = B15.map { it.c }.toDoubleArray(); val i = cl.size - 1; val e80 = Ind.ema(cl, 80); val ax = Ind.adx(B15)
        if (sign(e80[i] - e80[i - 4]).toInt() != d || ax[i] <= 25) return null
        val sl = ((if (d > 0) k.c - k.l else k.h - k.c) + 0.5).coerceIn(3.0, 15.0)
        return Sig("BURST", d, k.c, sl, "5m candle ${"%.1f".format(rng / a20)}× bari · volume ${"%.1f".format(k.v / v20)}× · trend ke saath · ADX ${ax[i].toInt()}", 0.7) }

    /** Market Mode from closed 15m candles (V44 table) */
    fun mode(B15: List<C>, nyHour: Int): Pair<String, Int> { val a16 = B15.takeLast(16).map { it.h - it.l }.average(); val q = Ind.VM_EDGES.count { a16 > it }; val p = Ind.VM_TAB[q][nyHour]
        return (if (p >= 35) "VOLATILE" else if (p >= 25) "ACTIVE" else if (p >= 15) "NORMAL" else "QUIET") to p }

    /** V58 Auto: sessions exactly as in the 31 Dec test (UTC): ASIA 22–07, LONDON 07–12:30, NY 12:30–22 */
    fun sess(t: Long): String { val z = java.time.Instant.ofEpochMilli(t).atZone(java.time.ZoneOffset.UTC); val h = z.hour + z.minute / 60.0
        return if (h < 7 || h >= 22) "ASIA" else if (h < 12.5) "LONDON" else "NY" }
    /** tested 1m, Feb–Dec 2026: SCALP in Asia lost in both halves (−$1.95 / −$2.44 per trade) → not traded */
    fun allowed(model: String, sess: String) = !(model == "SCALP" && sess == "ASIA")
    const val SC_TP = 30.0; const val BU_TP = 40.0
    /** where the stop should be now (never behind the current one). best = best favourable move since fill ($). */
    fun stopTarget(model: String, d: Int, fill: Double, slD: Double, cur: Double, best: Double, atr5: Double, atr15: Double): Double {
        val t = if (model == "SCALP") { if (best >= 15) fill + d * max(13.5, best - max(1.5, 0.5 * atr15)) else cur }
                else { if (best >= 0.6 * slD) fill + d * max(0.3, best - max(1.0, atr5)) else cur }
        return if ((t - cur) * d > 0) t else cur }
    fun maxHoldMs(model: String, extended: Boolean) = if (model == "SCALP") (if (extended) 6 * 3600_000L else 3 * 3600_000L) else 2 * 3600_000L
}
