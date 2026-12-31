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

    /** 🔶 R1 — his 6-layer prompt (31 Dec), RESEARCH ONLY: tested negative (1m, Feb–Dec, $1.81 cost: −$1.2…−$2.4/trade).
     *  L4 last CLOSED 5m candle: range ≥ 0.8 ATR, close in top 30 % + lower wick ≥ 40 % (SELL mirror) · L3 this candle's
     *  taker buyers agree (> 53 % / < 47 %) and volume ≥ 1.3× of 20 · L1 headline tilt not strongly against (news window
     *  is blocked by Engine) · L2+L6 hard SL = 1.5 ATR5 × session (Asia 0.8 · London 1.0 · NY 1.2), $5–12. */
    fun r1(B5: List<C>, sess: String, tilt: Double): Sig? { if (B5.size < 22) return null
        val n = B5.size - 1; val k = B5[n]; val a = Ind.atr(B5, n, 14); val rng = k.h - k.l
        if (a <= 0 || rng < 0.8 * a || k.v <= 0) return null
        val v20 = B5.subList(n - 20, n).map { it.v }.average(); if (v20 <= 0) return null
        val cp = (k.c - k.l) / rng; val lw = (minOf(k.o, k.c) - k.l) / rng; val uw = (k.h - maxOf(k.o, k.c)) / rng; val t1 = k.tb / k.v
        val d = if (cp >= 0.7 && lw >= 0.4) 1 else if (cp <= 0.3 && uw >= 0.4) -1 else 0; if (d == 0) return null
        if ((t1 - 0.5) * d <= 0.03 || k.v < 1.3 * v20) return null
        if (tilt * d <= -1.0) return null
        val sl = (1.5 * a * (if (sess == "ASIA") 0.8 else if (sess == "NY") 1.2 else 1.0)).coerceIn(5.0, 12.0)
        return Sig("R1", d, k.c, sl, "R1: 5m ${if (d > 0) "neeche" else "upar"} ki wick ${"%.0f".format(100 * (if (d > 0) lw else uw))}% · close ${"%.0f".format(100 * (if (d > 0) cp else 1 - cp))}% · buyers ${"%.0f".format(100 * t1)}% · volume ${"%.1f".format(k.v / v20)}× · $sess SL \$${"%.1f".format(sl)}", 0.0) }

    /** 🔶 R1-15m (V64, his "every 15m candle" ask) — RESEARCH ONLY. Last CLOSED 15m: trend = EMA20 vs EMA50 (15m);
     *  buyers/sellers momentum agrees (this candle's taker share AND last 4 candles' share on the trend side);
     *  volume ≥ avg of 20; candle closes with the trend OR has a ≥ 40 % rejection wick against it. SL behind the candle + $0.5 ($5–12).
     *  Test 1m Feb–Dec at $1.81: 7–10 trades/day, 70–74 % wins, −$1.0…−$1.4 per trade (lock+trail exit). */
    fun r15(B15: List<C>): Sig? { if (B15.size < 60) return null
        val cl = B15.map { it.c }.toDoubleArray(); val i = cl.size - 1; val k = B15[i]; val e20 = Ind.ema(cl, 20); val e50 = Ind.ema(cl, 50)
        val d = if (e20[i] > e50[i]) 1 else -1; if (k.v <= 0) return null
        val v20 = B15.subList(i - 20, i).map { it.v }.average(); val t1 = k.tb / k.v
        val L4 = B15.subList(i - 3, i + 1); val vv = L4.sumOf { it.v }; val t4 = if (vv > 0) L4.sumOf { it.tb } / vv else 0.5
        if ((t1 - 0.5) * d <= 0 || (t4 - 0.5) * d <= 0 || k.v < v20) return null
        val rg = maxOf(k.h - k.l, 1e-6); val wick = (if (d > 0) minOf(k.o, k.c) - k.l else k.h - maxOf(k.o, k.c)) / rg
        if (!((k.c - k.o) * d > 0 || wick >= 0.4)) return null
        val sl = ((if (d > 0) k.c - k.l else k.h - k.c) + 0.5).coerceIn(5.0, 12.0)
        return Sig("R15", d, k.c, sl, "R1-15m: trend ${if (d > 0) "upar" else "neeche"} (EMA20/50) · ${if (d > 0) "buyers" else "sellers"} ${"%.0f".format(100 * (if (d > 0) t1 else 1 - t1))}% (4 candle ${"%.0f".format(100 * (if (d > 0) t4 else 1 - t4))}%) · volume ${"%.1f".format(k.v / v20)}× · ${if ((k.c - k.o) * d > 0) "candle trend ki taraf band" else "wick ${"%.0f".format(wick * 100)}%"} · SL \$${"%.1f".format(sl)}", 0.0) }

    /** Market Mode from closed 15m candles (V44 table) */
    fun mode(B15: List<C>, nyHour: Int): Pair<String, Int> { val a16 = B15.takeLast(16).map { it.h - it.l }.average(); val q = Ind.VM_EDGES.count { a16 > it }; val p = Ind.VM_TAB[q][nyHour]
        return (if (p >= 35) "VOLATILE" else if (p >= 25) "ACTIVE" else if (p >= 15) "NORMAL" else "QUIET") to p }

    /** V58 Auto: sessions exactly as in the 31 Dec test (UTC): ASIA 22–07, LONDON 07–12:30, NY 12:30–22 */
    fun sess(t: Long): String { val z = java.time.Instant.ofEpochMilli(t).atZone(java.time.ZoneOffset.UTC); val h = z.hour + z.minute / 60.0
        return if (h < 7 || h >= 22) "ASIA" else if (h < 12.5) "LONDON" else "NY" }
    /** tested 1m, Feb–Dec 2026: SCALP in Asia lost in both halves (−$1.95 / −$2.44 per trade) → not traded */
    fun allowed(model: String, sess: String) = !(model == "SCALP" && sess == "ASIA")
    const val SC_TP = 30.0; const val BU_TP = 40.0; const val R1_TP = 20.0; const val R1_LOCK = 3.0
    /** where the stop should be now (never behind the current one). best = best favourable move since fill ($). */
    fun stopTarget(model: String, d: Int, fill: Double, slD: Double, cur: Double, best: Double, atr5: Double, atr15: Double, strong: Boolean = false): Double {
        if (model == "R1" || model == "R15") { var t = cur   // L5: +$3 (500 PKR cost covered) → SL entry+$2, then trail by market (strong 5m slope+flow = loose); +$15 → lock $13.5
            fun up(x: Double) { if ((x - t) * d > 0) t = x }
            if (best >= R1_LOCK) { up(fill + d * 2.0); up(fill + d * (best - (if (strong) max(2.0, atr5) else max(1.2, 0.4 * atr5)))) }
            if (best >= 15) up(fill + d * max(13.5, best - max(1.5, 0.5 * atr15)))
            return t }
        val t = if (model == "SCALP") { if (best >= 15) fill + d * max(13.5, best - max(1.5, 0.5 * atr15)) else cur }
                else { if (best >= 0.6 * slD) fill + d * max(0.3, best - max(1.0, atr5)) else cur }
        return if ((t - cur) * d > 0) t else cur }
    fun maxHoldMs(model: String, extended: Boolean) = if (model == "R1" || model == "R15") 3 * 3600_000L else if (model == "SCALP") (if (extended) 6 * 3600_000L else 3 * 3600_000L) else 2 * 3600_000L
    fun tpOf(model: String) = when (model) { "SCALP" -> SC_TP; "R1", "R15" -> R1_TP; else -> BU_TP }
    fun isR1(model: String) = model == "R1" || model == "R1B" || model == "R15"
}
