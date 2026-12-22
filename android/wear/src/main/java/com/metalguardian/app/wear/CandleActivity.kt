package com.metalguardian.app.wear

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** V32: candle screen — choose 5m / 15m / 30m / 1H / 4H, tap a candle → its full details (big text). */
class CandleActivity : ComponentActivity() {
    private lateinit var v: CandleView
    private var job: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Market.load(this)
        v = CandleView(this)
        setContentView(v)
        v.onTf = { load() }
        v.onCandle = { i -> v.data.getOrNull(i)?.let { k -> val (t, b) = info(v.data, i, v.tf); startActivity(DetailActivity.forAlert(this, t, b, 0)) } }
        load()
    }

    private fun load() {
        job?.cancel()
        job = lifecycleScope.launch {
            while (true) {
                val tf = v.tf
                val k = Market.klines(TFS[tf].second, 40)
                if (k.isNotEmpty() && tf == v.tf) { v.data = k; v.err = false } else if (k.isEmpty()) v.err = true
                v.invalidate()
                delay(20_000)
            }
        }
    }

    companion object {
        val TFS = listOf("5m" to "5m", "15m" to "15m", "30m" to "30m", "1H" to "1h", "4H" to "4h")
        private val MIN = longArrayOf(5, 15, 30, 60, 240)

        fun name(k: Market.Candle, p: Market.Candle?): String {
            val body = abs(k.c - k.o); val rng = k.h - k.l
            val up = k.h - max(k.o, k.c); val dn = min(k.o, k.c) - k.l
            return when {
                rng <= 0 -> "Flat candle"
                body <= 0.1 * rng -> "Doji — faisla nahi (buyers = sellers)"
                p != null && k.c > k.o && p.c < p.o && k.c >= p.o && k.o <= p.c -> "Bullish Engulfing — buyers ne pichli candle nigal li"
                p != null && k.c < k.o && p.c > p.o && k.c <= p.o && k.o >= p.c -> "Bearish Engulfing — sellers ne pichli candle nigal li"
                dn >= 2 * body && up <= body -> "Hammer — neeche se rad (buyers wapas aaye)"
                up >= 2 * body && dn <= body -> "Shooting Star — upar se rad (sellers wapas aaye)"
                body >= 0.85 * rng -> if (k.c > k.o) "Bullish Marubozu — buyers poori taqat se" else "Bearish Marubozu — sellers poori taqat se"
                k.c >= k.o -> "Bullish candle (hari)"
                else -> "Bearish candle (laal)"
            }
        }

        private fun px(v: Double) = String.format(Locale.ENGLISH, "%,.2f", v)

        fun when12(t: Long, tf: Int): String {
            val z = Instant.ofEpochMilli(t).atZone(Sessions.PKT)
            val day = z.dayOfWeek.name.take(3).lowercase().replaceFirstChar { it.uppercase() } + " " + z.dayOfMonth
            return if (tf >= 3) "$day · ${Panel.hm12(t)}" else Panel.hm12(t)
        }

        /** title + big text for one candle */
        fun info(cs: List<Market.Candle>, i: Int, tf: Int): Pair<String, String> {
            val k = cs[i]; val p = cs.getOrNull(i - 1)
            val s = Market.snap; val sh = if (s.pmex) s.off else 0.0
            val now = System.currentTimeMillis(); val end = k.t + MIN[tf] * 60_000
            val title = "${TFS[tf].first} · ${when12(k.t, tf)}"
            val b = StringBuilder()
            b.append(name(k, p)).append("\n\n")
            if (end > now) b.append("⏳ Abhi ban rahi hai · ${(end - now) / 60_000 + 1} min baqi\n\n")
            b.append("Open  ${px(k.o + sh)}\nHigh  ${px(k.h + sh)}\nLow   ${px(k.l + sh)}\nClose ${px(k.c + sh)}\n")
            b.append(String.format(Locale.ENGLISH, "Size $%.1f · %s $%.1f\n", k.h - k.l, if (k.c >= k.o) "▲" else "▼", abs(k.c - k.o)))
            if (k.vol > 0) { val bu = (k.buyVol / k.vol * 100).toInt(); b.append("Buyers $bu% · Sellers ${100 - bu}%\n") }
            b.append("\n")
            if (i >= 10) {
                val prev = cs.subList(i - 10, i); val ph = prev.maxOf { it.h }; val pl = prev.minOf { it.l }
                b.append(when {
                    k.c > ph -> "▲ BREAKOUT: pichli 10 candles ka high ${px(ph + sh)} tor kar upar band hui."
                    k.c < pl -> "▼ BREAKDOWN: pichli 10 candles ka low ${px(pl + sh)} tor kar neeche band hui."
                    k.h > ph -> "Upar ${px(ph + sh)} tak gayi magar andar band hui — breakout pakka nahi (fake ho sakta hai)."
                    k.l < pl -> "Neeche ${px(pl + sh)} tak gayi magar andar band hui — breakdown pakka nahi (fake ho sakta hai)."
                    else -> "Breakout nahi — pichli 10 candles ki range ${px(pl + sh)} – ${px(ph + sh)} ke andar."
                }).append("\n\n")
            }
            if (s.pmex) b.append("Prices PMEX (mobile wala farq laga hai).\n")
            b.append("Candle ka naam aur breakout sirf maloomat hai, signal nahi — akele in ka faida test mein sabit nahi hua.")
            return title to b.toString()
        }
    }
}

class CandleView(ctx: Context) : View(ctx) {
    var tf = 0
    var data: List<Market.Candle> = emptyList()
    var err = false
    var onTf: () -> Unit = {}
    var onCandle: (Int) -> Unit = {}
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bold = Typeface.create("sans-serif-condensed", Typeface.BOLD)
    private val med = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val C = 225f; private val SHOW = 18
    private var sc = 1f; private var ox = 0f; private var oy = 0f
    private val DIM = 0xFFA3A8BA.toInt()

    private fun t(c: Canvas, s: String, x: Float, y: Float, size: Float, col: Int, tf: Typeface = med, al: Paint.Align = Paint.Align.CENTER) {
        p.style = Paint.Style.FILL; p.typeface = tf; p.textSize = size; p.color = col; p.textAlign = al; c.drawText(s, x, y, p)
    }

    private fun shown(): List<Market.Candle> = data.takeLast(SHOW)

    override fun onDraw(c: Canvas) {
        sc = min(width, height) / 450f; ox = (width - 450f * sc) / 2; oy = (height - 450f * sc) / 2
        c.drawColor(Color.BLACK); c.save(); c.translate(ox, oy); c.scale(sc, sc)
        val s = Market.snap; val m = Panel.mood(s, System.currentTimeMillis())
        p.style = Paint.Style.STROKE; p.strokeWidth = 7f; p.color = m.color; c.drawCircle(C, C, 219f, p)
        t(c, "GOLD · ${CandleActivity.TFS[tf].first}", C, 70f, 24f, m.color, bold)
        t(c, m.label, C, 94f, 15f, DIM)
        // timeframe chips
        CandleActivity.TFS.forEachIndexed { i, (lab, _) ->
            val l = 62f + i * 66f; val r = RectF(l, 108f, l + 60f, 146f)
            p.style = Paint.Style.FILL; p.color = if (i == tf) m.color else 0xFF1A1E2A.toInt(); c.drawRoundRect(r, 18f, 18f, p)
            t(c, lab, r.centerX(), 134f, 19f, if (i == tf) Color.BLACK else Color.WHITE, bold)
        }
        // candles
        val x0 = 48f; val x1 = 402f; val y0 = 158f; val y1 = 352f
        p.style = Paint.Style.FILL; p.color = 0xFF10131C.toInt(); c.drawRoundRect(RectF(x0, y0, x1, y1), 14f, 14f, p)
        val cs = shown()
        if (cs.size >= 2) {
            val sh = if (s.pmex) s.off else 0.0
            val lo = cs.minOf { it.l }; val hi = cs.maxOf { it.h }; val rng = max(hi - lo, 0.5)
            fun y(v: Double) = (y1 - 26 - (v - lo) / rng * (y1 - y0 - 52)).toFloat()
            val step = (x1 - x0 - 40) / (cs.size - 1)
            cs.forEachIndexed { i, k ->
                val x = x0 + 20 + i * step; p.color = if (k.c >= k.o) Panel.G else Panel.R
                p.strokeWidth = 3f; c.drawLine(x, y(k.h), x, y(k.l), p)
                val top = min(y(k.o), y(k.c)); c.drawRect(x - 6f, top, x + 6f, top + max(3f, abs(y(k.o) - y(k.c))), p)
            }
            t(c, String.format(Locale.ENGLISH, "H %,.1f", hi + sh), x0 + 14, y0 + 18, 14f, DIM, med, Paint.Align.LEFT)
            t(c, String.format(Locale.ENGLISH, "L %,.1f", lo + sh), x0 + 14, y1 - 8, 14f, DIM, med, Paint.Align.LEFT)
        } else t(c, if (err) "data nahi mila — internet?" else "load ho raha hai…", C, 262f, 18f, DIM)
        t(c, "candle par tap karein → poori detail", C, 380f, 15f, Color.WHITE)
        c.restore()
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (e.actionMasked == MotionEvent.ACTION_DOWN) return true
        if (e.actionMasked != MotionEvent.ACTION_UP) return super.onTouchEvent(e)
        val x = (e.x - ox) / sc; val y = (e.y - oy) / sc
        if (y in 100f..154f) {
            val i = ((x - 62f) / 66f).toInt()
            if (i in 0..4 && i != tf) { tf = i; data = emptyList(); invalidate(); onTf() }
            return true
        }
        val cs = shown()
        if (y in 150f..360f && cs.size >= 2) {
            val step = (402f - 48f - 40f) / (cs.size - 1)
            val i = ((x - 68f) / step + 0.5f).toInt().coerceIn(0, cs.size - 1)
            onCandle(data.size - cs.size + i)
        }
        return true
    }
}
