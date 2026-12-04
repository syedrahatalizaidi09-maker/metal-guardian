package com.metalguardian.app

import android.animation.ArgbEvaluator
import android.animation.ValueAnimator
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** Full-screen alert that lights up the phone on the lock screen and blinks until you look at it. */
class AlertActivity : AppCompatActivity() {
    private lateinit var title: TextView
    private lateinit var body: TextView
    private var blink: ValueAnimator? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
        @Suppress("DEPRECATION")
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        val dp = { v: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt() }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(22), dp(48), dp(22), dp(28)); gravity = Gravity.CENTER_HORIZONTAL }
        val kick = TextView(this).apply { text = "⚠  METAL GUARDIAN ALERT"; setTextColor(Color.parseColor("#E6B85C")); textSize = 14f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.08f }
        title = TextView(this).apply { setTextColor(Color.WHITE); textSize = 26f; typeface = Typeface.DEFAULT_BOLD; setPadding(0, dp(14), 0, dp(12)) }
        body = TextView(this).apply { setTextColor(Color.parseColor("#E1E9F4")); textSize = 19f; setLineSpacing(0f, 1.25f) }
        val scroll = ScrollView(this).apply { addView(body) }
        val open = Button(this).apply { text = "Open app"; textSize = 18f; setOnClickListener { Notifier.silenceAll(this@AlertActivity); startActivity(Intent(this@AlertActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("note", title.text.toString())); dismissKeyguard(); finish() } }
        val ok = Button(this).apply { text = "OK — stop alarm"; textSize = 16f; setOnClickListener { Notifier.silenceAll(this@AlertActivity); finish() } }
        root.addView(kick); root.addView(title)
        root.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(open, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(62)).apply { topMargin = dp(16) })
        root.addView(ok, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(54)).apply { topMargin = dp(8) })
        setContentView(root)
        show(intent)
        blink = ValueAnimator.ofObject(ArgbEvaluator(), Color.parseColor("#0B1626"), Color.parseColor("#5A1220")).apply {
            duration = 700; repeatMode = ValueAnimator.REVERSE; repeatCount = ValueAnimator.INFINITE
            addUpdateListener { root.setBackgroundColor(it.animatedValue as Int) }; start()
        }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); show(intent) }

    private fun show(i: Intent?) {
        title.text = i?.getStringExtra("title") ?: "Alert"
        body.text = i?.getStringExtra("body") ?: ""
        val good = Regex("BUY|TP|HOLD|✅|PROFIT", RegexOption.IGNORE_CASE).containsMatchIn(title.text)
        title.setTextColor(if (good) Color.parseColor("#3FCF9B") else Color.parseColor("#FF8A9A"))
    }

    private fun dismissKeyguard() {
        if (Build.VERSION.SDK_INT >= 26) (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).requestDismissKeyguard(this, null)
    }

    override fun onDestroy() { blink?.cancel(); super.onDestroy() }
}
