package com.metalguardian.app.wear

import android.app.NotificationManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Big BUY / SELL popup on the watch. */
class SignalActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setShowWhenLocked(true); setTurnScreenOn(true)
        render()
    }

    override fun onNewIntent(intent: android.content.Intent) { super.onNewIntent(intent); render() }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()

    private fun render() {
        val s = Market.load(this).signal
        val buy = s?.side != "SELL"
        val col = if (buy) 0xFF2BD67B.toInt() else 0xFFFF4D5E.toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(22f), dp(26f), dp(22f), dp(40f))
        }
        fun tv(t: String, size: Float, c: Int, bold: Boolean = false) = TextView(this).apply {
            text = t; setTextColor(c); textSize = size; gravity = Gravity.CENTER
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }.also { root.addView(it) }

        val fmt = SimpleDateFormat("h:mm a", Locale.ENGLISH).apply { timeZone = TimeZone.getTimeZone("Asia/Karachi") }
        if (s == null) {
            tv("Abhi koi signal nahi", 15f, Color.WHITE, true)
        } else {
            tv("METAL GUARDIAN · ${fmt.format(Date(s.t))}", 10f, 0xFF8A8FA3.toInt())
            tv(if (buy) "▲ BUY GOLD" else "▼ SELL GOLD", 26f, col, true)
            if (s.title.isNotBlank()) tv(s.title, 12f, Color.WHITE)
            if (s.pct.isNotBlank()) tv("${s.pct}% tested", 12f, 0xFFF5C451.toInt(), true)
            fun row(k: String, v: String, c: Int) {
                if (v.isBlank()) return
                val r = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL; setPadding(dp(10f), dp(5f), dp(10f), dp(5f))
                    background = GradientDrawable().apply { cornerRadius = dp(8f).toFloat(); setColor(if (buy) 0xFF0E2418.toInt() else 0xFF2A1216.toInt()) }
                }
                r.addView(TextView(this).apply { text = k; setTextColor(0xFF8A8FA3.toInt()); textSize = 11f },
                    LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                r.addView(TextView(this).apply { text = v; setTextColor(c); textSize = 15f; typeface = Typeface.DEFAULT_BOLD })
                root.addView(r, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4f) })
            }
            row("ENTRY", s.entry, Color.WHITE); row("STOP LOSS", s.sl, 0xFFFF4D5E.toInt())
            row("TP1", s.tp1, 0xFF2BD67B.toInt()); row("TP2", s.tp2, 0xFF2BD67B.toInt())
            if (s.entry.isBlank() && s.body.isNotBlank()) tv(s.body, 12f, Color.WHITE)
            else if (s.body.isNotBlank()) tv(s.body.take(300), 10f, 0xFFB0B4C4.toInt())
        }
        val close = tv("Theek hai", 14f, 0xFF04120A.toInt(), true).apply {
            background = GradientDrawable().apply { cornerRadius = dp(18f).toFloat(); setColor(col) }
            setPadding(dp(18f), dp(8f), dp(18f), dp(8f))
            setOnClickListener { getSystemService(NotificationManager::class.java).cancel(77); finish() }
        }
        (close.layoutParams as? LinearLayout.LayoutParams)?.topMargin = dp(10f)
        val sv = ScrollView(this).apply { setBackgroundColor(if (buy) 0xFF06150D.toInt() else 0xFF180608.toInt()); addView(root) }
        setContentView(sv)
    }
}
