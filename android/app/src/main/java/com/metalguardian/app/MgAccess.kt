package com.metalguardian.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.Bundle
import org.json.JSONObject
import java.util.concurrent.LinkedBlockingQueue
import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs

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

    override fun onServiceConnected() { instance = this; Health.log(this, "app", "🤖 Bot ki ijazat ON (Accessibility)"); worker.start() }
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

    /* ===================== V52: the hands — one job at a time on a worker thread ===================== */
    class Job(val kind: String, val data: JSONObject)
    private val q = LinkedBlockingQueue<Job>()
    @Volatile private var running = false
    fun busy() = running || q.isNotEmpty()
    fun enqueue(j: Job) { q.put(j) }
    private val worker = Thread {
        while (true) { val j = try { q.take() } catch (_: InterruptedException) { break }
            running = true
            try { when (j.kind) { "open" -> doOpen(j.data); "close" -> doClose(j.data); "check" -> doCheck(j.data) } }
            catch (e: Exception) { Bot.failed(this, j.data, j.kind, "Ghalti: ${e.message ?: e.javaClass.simpleName}") }
            finally { running = false; try { backToApp() } catch (_: Exception) { } }
        }
    }.apply { isDaemon = true; name = "mg-bot" }

    private class Stop(msg: String) : Exception(msg)
    private fun nap(ms: Long) = Thread.sleep(ms)
    private fun roots(): List<AccessibilityNodeInfo> { val out = mutableListOf<AccessibilityNodeInfo>()
        try { for (w in windows) w.root?.let { if (it.packageName?.toString() == MT5) out.add(it) } } catch (_: Exception) { }
        if (out.isEmpty()) rootInActiveWindow?.let { if (it.packageName?.toString() == MT5) out.add(it) }; return out }
    private fun all(pred: (AccessibilityNodeInfo) -> Boolean): List<AccessibilityNodeInfo> { val out = mutableListOf<AccessibilityNodeInfo>()
        fun walk(n: AccessibilityNodeInfo?, d: Int) { if (n == null || d > 45) return; if (pred(n)) out.add(n); for (i in 0 until n.childCount) walk(n.getChild(i), d + 1) }
        for (r in roots()) walk(r, 0); return out }
    private fun byId(id: String) = all { it.viewIdResourceName?.endsWith(":id/$id") == true }
    private fun byText(re: Regex) = all { n -> (n.text?.toString() ?: "").let { re.containsMatchIn(it) } }
    private fun txt(n: AccessibilityNodeInfo?) = n?.text?.toString() ?: ""
    private fun waitFor(ms: Long, what: String, f: () -> Boolean) { val end = System.currentTimeMillis() + ms; while (System.currentTimeMillis() < end) { if (f()) return; nap(250) }; throw Stop("$what nahi mila (${ms / 1000} s)") }
    private fun tap(n: AccessibilityNodeInfo) { var x: AccessibilityNodeInfo? = n
        while (x != null && !x.isClickable) x = x.parent
        if (x != null && x.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return
        val r = Rect(); n.getBoundsInScreen(r); val path = Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()) }
        dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, 80)).build(), null, null) }
    private fun setText(n: AccessibilityNodeInfo, v: String) { n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, v) }) }
    private fun num(s: String) = s.replace(" ", "").replace(",", "").replace("\u00a0", "").toDoubleOrNull()
    private fun f2(v: Double) = String.format(Locale.ENGLISH, "%.2f", v)
    /** V56: GO1OZ price tick is 0.1 — MT5 rounds what we type (3559.88 → 3559.8), so round first and compare to the rounded value */
    private fun tk(v: Double) = Math.round(v * 10) / 10.0
    private fun fp(v: Double) = String.format(Locale.ENGLISH, "%.1f", tk(v))

    private fun launchMt5() { val i = packageManager.getLaunchIntentForPackage(MT5) ?: throw Stop("MT5 install nahi")
        startActivity(i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)); waitFor(10_000, "MT5 screen") { roots().isNotEmpty() && byId("bottom_bar").isNotEmpty() || byId("nav_order").isNotEmpty() }
        nap(600); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(500) } }
    private fun backToApp() { packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) } }
    private fun back() { performGlobalAction(GLOBAL_ACTION_BACK); nap(700); if (roots().isEmpty()) launchMt5() }
    private fun ensureMain() { var k = 0; while (byId("bottom_bar").isEmpty() && k++ < 4) { if (roots().isEmpty()) launchMt5() else { performGlobalAction(GLOBAL_ACTION_BACK); nap(700) } }; if (byId("bottom_bar").isEmpty()) throw Stop("MT5 ka main page nahi khula") }

    /** opens the Trade tab sheet and returns the position cards: (ticket, "Buy 1.00", card) */
    private fun positions(): List<Triple<String, String, AccessibilityNodeInfo>> {
        ensureMain(); byId("bottom_bar_trade").firstOrNull()?.let { tap(it) } ?: throw Stop("Trade tab nahi mila"); nap(1500)
        // V57: wait up to 4 s for the sheet; read the card's own children (in the collapsed sheet they sit off-screen with zero height, so a bounds test missed them)
        val end = System.currentTimeMillis() + 4000; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(300)
        fun sub(n: AccessibilityNodeInfo?, id: String, d: Int = 0): AccessibilityNodeInfo? { if (n == null || d > 12) return null; if (n.viewIdResourceName?.endsWith(":id/$id") == true) return n
            for (i in 0 until n.childCount) sub(n.getChild(i), id, d + 1)?.let { return it }; return null }
        return byId("position_id").map { idn -> val card = generateSequence(idn) { it.parent }.firstOrNull { it.viewIdResourceName?.endsWith(":id/position_card") == true } ?: idn
            Triple(txt(idn).trim('#', ' '), txt(sub(card, "position_type_volume")), card) } }
    private fun isInside(n: AccessibilityNodeInfo, box: AccessibilityNodeInfo): Boolean { val a = Rect(); val b = Rect(); n.getBoundsInScreen(a); box.getBoundsInScreen(b); return b.contains(a.centerX(), a.centerY()) }

    private fun doOpen(s: JSONObject) {
        val side = s.getString("side"); val buy = side == "BUY"; val lot = s.optDouble("lot", 1.0); val sym = s.optString("sym", "GO1OZ-")
        val sl = s.getDouble("sl"); val tp = s.getDouble("tp")
        try {
            launchMt5(); ensureMain()
            val before = positions().map { it.first }.toSet(); back(); ensureMain()
            byId("bottom_bar_quotes").firstOrNull()?.let { tap(it) } ?: throw Stop("Quotes tab nahi mila")
            waitFor(5000, "Quotes list") { byId("symbolName").isNotEmpty() }
            val row = byId("symbolName").firstOrNull { txt(it).startsWith(sym) } ?: throw Stop("$sym symbol Quotes mein nahi")
            tap(row); nap(1200)
            if (byId("nav_order").isEmpty()) byText(Regex("^(New [Oo]rder|Trade)$")).firstOrNull()?.let { tap(it) }
            waitFor(5000, "New Order page") { byId("nav_order").isNotEmpty() && byId("button_buy").isNotEmpty() }
            val title = txt(byId("left_title").firstOrNull()); if (!title.startsWith(sym)) throw Stop("galat symbol khula: $title")
            val type = txt(byId("param_title").firstOrNull()); if (!type.contains("Execution")) throw Stop("order type '$type' — market order nahi")
            val amt = byId("amount_edit").firstOrNull() ?: throw Stop("Volume ka khana nahi"); setText(amt, f2(lot)); nap(300)
            val slE = byId("price_edit").firstOrNull { e -> byId("sl").any { isInside(e, it) } } ?: throw Stop("SL ka khana nahi")
            val tpE = byId("price_edit").firstOrNull { e -> byId("tp").any { isInside(e, it) } } ?: throw Stop("TP ka khana nahi")
            setText(slE, fp(sl)); nap(250); setText(tpE, fp(tp)); nap(400)
            val vLot = num(txt(byId("amount_edit").firstOrNull())); val vSl = num(txt(byId("price_edit").firstOrNull { e -> byId("sl").any { isInside(e, it) } }))
            if (vLot == null || abs(vLot - lot) > 0.001) throw Stop("lot sahi nahi bhara (${vLot})")
            if (vSl == null || abs(vSl - tk(sl)) > 0.06) throw Stop("SL sahi nahi bhara (${vSl}) — order nahi lagaya")
            val px = Bot.priceNow(); if (!px.isNaN() && abs(px - s.getDouble("entry")) > s.optDouble("drift", 2.0)) throw Stop("price \$${"%.1f".format(abs(px - s.getDouble("entry")))} hil gayi — order nahi lagaya")
            byId(if (buy) "button_buy" else "button_sell").firstOrNull()?.let { tap(it) } ?: throw Stop("$side button nahi")
            var res = ""; waitFor(15_000, "order ka jawab") { val ok = byText(Regex("^Done$")).isNotEmpty(); val bad = byText(Regex("(?i)invalid|reject|no money|not enough|market (is )?closed|off quotes|requote|disabled|timeout|error"))
                if (bad.isNotEmpty()) { res = "ERR:" + txt(bad.first()); true } else if (ok) { res = txt(byId("process_status_text").firstOrNull()); true } else false }
            if (res.startsWith("ERR:")) throw Stop("MT5 ne mana kiya: ${res.removePrefix("ERR:").take(80)}")
            nap(800); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(500) }; back()
            val now = positions(); val mine = now.firstOrNull { it.first !in before && (it.second.isEmpty() || it.second.startsWith(if (buy) "Buy" else "Sell")) }
                ?: throw Stop("order bheja, magar Trade tab mein nayi position nazar nahi aayi")
            // verify SL in the position sheet; set it if missing
            tap(mine.third); nap(1200); var slOk = false
            val modify = byText(Regex("^Modify position$")).firstOrNull(); if (modify != null) { tap(modify); nap(1200)
                val slIn = byId("sl_input").firstOrNull(); val cur = num(txt(slIn)) ?: 0.0
                if (cur > 0 && abs(cur - sl) < 0.5) slOk = true else if (slIn != null) { byId("stops_mode_price").firstOrNull()?.let { tap(it); nap(300) }
                    setText(slIn, fp(sl)); byId("tp_input").firstOrNull()?.let { setText(it, fp(tp)) }; nap(300); byId("sltp_modify_btn").firstOrNull()?.let { tap(it) }
                    waitFor(10_000, "SL modify ka jawab") { byText(Regex("^Done$")).isNotEmpty() }; slOk = true } }
            Bot.opened(this, s, mine.first, slOk)
            if (!slOk) Bot.failed(this, s, "SL check", "Trade lag gayi magar SL pakka nahi kar saka — MT5 mein SL foran check karein")
        } catch (e: Stop) { Bot.failed(this, s, "Order", e.message ?: "") }
    }

    private fun doClose(o: JSONObject) {
        val ticket = o.optString("ticket")
        try {
            launchMt5(); val pos = positions(); val mine = pos.firstOrNull { it.first == ticket }
            if (mine == null) { Bot.closed(this, o.optString("hint", "CLOSED"), Double.NaN, "MT5 mein pehle hi band thi"); return }
            tap(mine.third); nap(1200)
            byText(Regex("^Close position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Close position nahi mila"); nap(1200)
            byId("close_btn").firstOrNull()?.let { tap(it) } ?: throw Stop("Close button nahi mila")
            waitFor(10_000, "band karne ka jawab") { byId("button1").isNotEmpty() || byText(Regex("^Done$")).isNotEmpty() }
            byId("button1").firstOrNull()?.let { if (txt(it) == "OK") tap(it) }
            waitFor(10_000, "Done") { byText(Regex("^Done$")).isNotEmpty() || byId("button1").isEmpty() }; nap(800)
            byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) }; back()
            if (positions().any { it.first == ticket }) throw Stop("band dabaya magar position ab bhi khuli hai")
            Bot.closed(this, "CLOSE", Bot.priceNow(), o.optString("why", "bot ne band ki"))
        } catch (e: Stop) { Bot.failed(this, o, "Band karna", e.message ?: "") }
    }

    private fun doCheck(o: JSONObject) {
        try { launchMt5(); val still = positions().any { it.first == o.optString("ticket") }
            if (!still) Bot.closed(this, o.optString("hint", "CLOSED"), Double.NaN, "MT5 ne TP/SL par band ki")
        } catch (e: Stop) { Bot.log(this, "Check nahi ho saka: ${e.message}") }
    }
}
