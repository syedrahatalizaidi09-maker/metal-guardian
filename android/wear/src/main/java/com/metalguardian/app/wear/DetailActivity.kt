package com.metalguardian.app.wear

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import java.time.ZonedDateTime

/** V30: big, readable text — an alert message or the detail of a tapped box. Rotate the bezel / swipe to scroll. */
class DetailActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); render(intent) }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); render(intent) }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()

    private fun render(i: Intent) {
        val s = Market.load(this)
        val box = i.getStringExtra(EXTRA_BOX)
        val (title, body) = if (box != null) Panel.detail(box, s, ZonedDateTime.now())
            else (i.getStringExtra(EXTRA_TITLE) ?: "Metal Guardian") to (i.getStringExtra(EXTRA_TEXT) ?: "")
        val nid = i.getIntExtra(EXTRA_NID, 0); if (nid != 0) getSystemService(NotificationManager::class.java).cancel(nid)
        val col = Panel.mood(s, System.currentTimeMillis()).color
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24f), dp(30f), dp(24f), dp(48f))
        }
        root.addView(TextView(this).apply { text = title; textSize = 20f; setTextColor(col); typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER })
        root.addView(TextView(this).apply { text = body; textSize = 17f; setTextColor(Color.WHITE); setLineSpacing(0f, 1.15f); setPadding(0, dp(8f), 0, dp(10f)) })
        if (box == "status") root.addView(TextView(this).apply { // V31: fix / test the watch alerts
            text = if (Panel.alertsOn) "🔔 Test alert" else "Alerts ON karein"; textSize = 16f; typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE); gravity = Gravity.CENTER; setPadding(dp(20f), dp(8f), dp(20f), dp(8f))
            background = GradientDrawable().apply { cornerRadius = dp(20f).toFloat(); setColor(0xFF2A3350.toInt()) }
            (layoutParams as? LinearLayout.LayoutParams)?.bottomMargin = dp(10f)
            setOnClickListener {
                if (Panel.alertsOn) Alerts.note(this@DetailActivity, 59, "🔔 Test alert", "Watch alerts kaam kar rahe hain ✓", true)
                else if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
                    requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 2)
                else try { startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)) } catch (_: Exception) { }
            }
        })
        root.addView(TextView(this).apply {
            text = "Theek hai"; textSize = 16f; typeface = Typeface.DEFAULT_BOLD; setTextColor(Color.BLACK); gravity = Gravity.CENTER
            setPadding(dp(20f), dp(8f), dp(20f), dp(8f))
            background = GradientDrawable().apply { cornerRadius = dp(20f).toFloat(); setColor(col) }
            setOnClickListener { finish() }
        })
        val sv = ScrollView(this).apply { setBackgroundColor(Color.BLACK); isFocusable = true; isFocusableInTouchMode = true; addView(root) }
        setContentView(sv); sv.requestFocus() // bezel / crown scrolls the text
    }

    companion object {
        const val EXTRA_BOX = "box"; const val EXTRA_TITLE = "title"; const val EXTRA_TEXT = "text"; const val EXTRA_NID = "nid"
        fun forBox(ctx: Context, box: String) = Intent(ctx, DetailActivity::class.java).putExtra(EXTRA_BOX, box)
        fun forAlert(ctx: Context, title: String, text: String, nid: Int) = Intent(ctx, DetailActivity::class.java)
            .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_NID, nid)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
}
