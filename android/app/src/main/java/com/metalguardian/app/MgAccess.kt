package com.metalguardian.app

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** V51 — Bot step 1: reads (only) the MetaTrader 5 screens and saves their layout ("naqsha") so the order-tapping part
 *  can be built on real button names. Mapping runs only while the user switches it ON in More → 🤖 Bot. No taps yet. */
class MgAccess : AccessibilityService() {
    companion object {
        @Volatile var instance: MgAccess? = null
        const val MT5 = "net.metaquotes.metatrader5"
        private fun sp(c: Context) = c.getSharedPreferences("mg_bot", Context.MODE_PRIVATE)
        fun mapOn(c: Context) = sp(c).getBoolean("map", false)
        fun setMap(c: Context, on: Boolean) { sp(c).edit().putBoolean("map", on).apply(); if (on) { file(c).writeText("MT5 naqsha — ${Date()}\n"); sp(c).edit().putInt("n", 0).putString("sigs", "").apply() } }
        fun count(c: Context) = sp(c).getInt("n", 0)
        fun file(c: Context) = File(c.filesDir, "mt5_map.txt")
        fun text(c: Context): String = try { file(c).readText() } catch (_: Exception) { "" }
    }
    private var lastDump = 0L
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val dumpRun = Runnable { dump() }

    override fun onServiceConnected() { instance = this; Health.log(this, "app", "🤖 Bot ki ijazat ON (Accessibility)") }
    override fun onDestroy() { instance = null; super.onDestroy() }
    override fun onInterrupt() {}

    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e == null || e.packageName?.toString() != MT5 || !mapOn(this)) return
        main.removeCallbacks(dumpRun); main.postDelayed(dumpRun, 900) // wait until the screen settles
    }

    private fun dump() { try {
        val root = rootInActiveWindow ?: return
        if (root.packageName?.toString() != MT5) return
        val sb = StringBuilder(); val ids = sortedSetOf<String>()
        fun walk(n: AccessibilityNodeInfo?, d: Int) { if (n == null || d > 40) return
            val r = Rect(); n.getBoundsInScreen(r)
            val id = n.viewIdResourceName?.substringAfter(":id/") ?: ""; if (id.isNotEmpty()) ids.add(id)
            val t = n.text?.toString()?.replace("\n", " ")?.take(60) ?: ""; val cd = n.contentDescription?.toString()?.take(60) ?: ""
            val fl = (if (n.isClickable) "C" else "") + (if (n.isEditable) "E" else "") + (if (n.isScrollable) "S" else "") + (if (n.isCheckable) "K" else "") + (if (!n.isEnabled) "x" else "")
            sb.append("  ".repeat(d)).append(n.className?.toString()?.substringAfterLast('.') ?: "?")
            if (id.isNotEmpty()) sb.append(" #").append(id); if (t.isNotEmpty()) sb.append(" \"").append(t).append('"'); if (cd.isNotEmpty()) sb.append(" [").append(cd).append(']')
            if (fl.isNotEmpty()) sb.append(" {").append(fl).append('}'); sb.append(" ").append(r.toShortString()).append('\n')
            for (i in 0 until n.childCount) walk(n.getChild(i), d + 1) }
        walk(root, 0)
        val sig = ids.joinToString(",").hashCode().toString()
        val p = getSharedPreferences("mg_bot", Context.MODE_PRIVATE); val seen = p.getString("sigs", "") ?: ""
        if (seen.split('|').contains(sig) || seen.split('|').size > 40) return
        val n = p.getInt("n", 0) + 1; p.edit().putString("sigs", "$seen|$sig").putInt("n", n).apply()
        val tm = SimpleDateFormat("HH:mm:ss", Locale.ENGLISH).format(Date())
        file(this).appendText("\n===== SCREEN $n · $tm =====\n$sb")
        lastDump = System.currentTimeMillis()
    } catch (e: Exception) { Health.log(this, "app", "Naqsha error: ${e.javaClass.simpleName}") } }
}
