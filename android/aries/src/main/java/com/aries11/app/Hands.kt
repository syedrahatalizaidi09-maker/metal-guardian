package com.aries11.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue
import kotlin.math.abs

/** Aries11 hands: taps MetaTrader 5 (Android) through Accessibility. One job at a time; every step is verified;
 *  anything unexpected → stop + loud alarm (never guesses). Ids come from his MT5 screen maps (30 Dec 2026). */
class Hands : AccessibilityService() {
    companion object { @Volatile var inst: Hands? = null; const val MT5 = "net.metaquotes.metatrader5" }
    private class Job(val kind: String, val data: JSONObject)
    private val q = LinkedBlockingQueue<Job>()
    @Volatile private var running = false
    fun busy() = running || q.isNotEmpty()
    fun enqueue(kind: String, data: JSONObject) { if (q.any { it.kind == kind && it.data.optString("id") == data.optString("id") }) return; q.put(Job(kind, data)) }
    private val worker = Thread {
        while (true) { val j = try { q.take() } catch (_: InterruptedException) { break }
            running = true
            try { when (j.kind) { "open" -> doOpen(j.data); "close" -> doClose(j.data); "check" -> doCheck(j.data); "modify" -> doModify(j.data); "test" -> doTest(j.data) } }
            catch (e: Exception) { Brain.failed(this, j.data, j.kind, "Ghalti: ${e.message ?: e.javaClass.simpleName}") }
            finally { running = false; try { backToApp() } catch (_: Exception) { } }
        }
    }.apply { isDaemon = true; name = "aries-hands" }
    override fun onServiceConnected() { inst = this; Store.log(this, "🤖 Accessibility ijazat ON"); worker.start() }
    override fun onDestroy() { inst = null; super.onDestroy() }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(e: AccessibilityEvent?) {}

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


    /** Trade sheet → position card → Modify position. Returns when the SL/TP inputs are on screen. */
    private fun openModify(ticket: String) { val mine = positions().firstOrNull { it.first == ticket } ?: throw Stop("position #$ticket nahi mili")
        tap(mine.third); nap(1200); byText(Regex("^Modify position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Modify position nahi mila"); nap(1200)
        waitFor(5000, "SL ka khana") { byId("sl_input").isNotEmpty() } }
    private fun submitModify() { byId("sltp_modify_btn").firstOrNull()?.let { tap(it) } ?: throw Stop("Modify button nahi")
        var err = ""; waitFor(12_000, "modify ka jawab") { val bad = byText(Regex("(?i)invalid|reject|error|disabled|off quotes")); if (bad.isNotEmpty()) { err = txt(bad.first()); true } else byText(Regex("^Done$")).isNotEmpty() }
        if (err.isNotEmpty()) throw Stop("MT5 ne SL/TP mana kiya: ${err.take(80)}"); nap(600); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) } }
    private fun setStops(sl: Double, tp: Double?) { byId("stops_mode_price").firstOrNull()?.let { tap(it); nap(400) }
        val s = byId("sl_input").firstOrNull() ?: throw Stop("SL input nahi"); setText(s, fp(sl)); nap(250)
        if (tp != null) byId("tp_input").firstOrNull()?.let { setText(it, fp(tp)); nap(250) }
        val v = num(txt(byId("sl_input").firstOrNull())); if (v == null || abs(v - tk(sl)) > 0.06) throw Stop("SL sahi nahi bhara ($v)") }

    private fun doOpen(s: JSONObject) {
        val buy = s.getString("side") == "BUY"; val d = if (buy) 1 else -1; val lot = s.optDouble("lot", 1.0); val sym = s.optString("sym", "GO1OZ-")
        try {
            launchMt5(); ensureMain(); val before = positions().map { it.first }.toSet(); back(); ensureMain()
            byId("bottom_bar_quotes").firstOrNull()?.let { tap(it) } ?: throw Stop("Quotes tab nahi mila")
            waitFor(5000, "Quotes list") { byId("symbolName").isNotEmpty() }
            val row = byId("symbolName").firstOrNull { txt(it).startsWith(sym) } ?: throw Stop("$sym Quotes mein nahi"); tap(row); nap(1200)
            if (byId("nav_order").isEmpty()) byText(Regex("^(New [Oo]rder|Trade)$")).firstOrNull()?.let { tap(it) }
            waitFor(5000, "New Order page") { byId("nav_order").isNotEmpty() && byId("button_buy").isNotEmpty() }
            val title = txt(byId("left_title").firstOrNull()); if (!title.startsWith(sym)) throw Stop("galat symbol: $title")
            if (!txt(byId("param_title").firstOrNull()).contains("Execution")) throw Stop("market order nahi")
            val amt = byId("amount_edit").firstOrNull() ?: throw Stop("Volume khana nahi"); setText(amt, f2(lot)); nap(300)
            val slE = byId("price_edit").firstOrNull { e -> byId("sl").any { isInside(e, it) } } ?: throw Stop("SL khana nahi")
            val tpE = byId("price_edit").firstOrNull { e -> byId("tp").any { isInside(e, it) } } ?: throw Stop("TP khana nahi")
            setText(slE, fp(s.getDouble("slPx"))); nap(250); setText(tpE, fp(s.getDouble("tpPx"))); nap(400)
            val vLot = num(txt(byId("amount_edit").firstOrNull())); val vSl = num(txt(byId("price_edit").firstOrNull { e -> byId("sl").any { isInside(e, it) } }))
            if (vLot == null || abs(vLot - lot) > 0.001) throw Stop("lot sahi nahi bhara ($vLot)")
            if (vSl == null || abs(vSl - tk(s.getDouble("slPx"))) > 0.06) throw Stop("SL sahi nahi bhara ($vSl) — order nahi lagaya")
            val pm = Engine.pmex(); if (!pm.isNaN() && abs(pm - s.getDouble("entry")) > 2) throw Stop("price \$${"%.1f".format(abs(pm - s.getDouble("entry")))} hil gayi — order nahi lagaya")
            byId(if (buy) "button_buy" else "button_sell").firstOrNull()?.let { tap(it) } ?: throw Stop("BUY/SELL button nahi")
            var res = ""; waitFor(15_000, "order ka jawab") { val ok = byText(Regex("^Done$")).isNotEmpty(); val bad = byText(Regex("(?i)invalid|reject|no money|not enough|market (is )?closed|off quotes|requote|disabled|timeout|error"))
                if (bad.isNotEmpty()) { res = "ERR:" + txt(bad.first()); true } else ok }
            if (res.startsWith("ERR:")) throw Stop("MT5 ne mana kiya: ${res.removePrefix("ERR:").take(80)}")
            nap(800); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(500) }; back()
            val mine = positions().firstOrNull { it.first !in before && (it.second.isEmpty() || it.second.startsWith(if (buy) "Buy" else "Sell")) } ?: throw Stop("order bheja, magar nayi position nazar nahi aayi")
            // exact fill price: Modify sheet in Pips mode shows SL distance from the open price (1 pip = $0.01)
            tap(mine.third); nap(1200); byText(Regex("^Modify position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Modify position nahi mila"); nap(1200)
            var fill = s.getDouble("entry")
            byId("stops_mode_pips").firstOrNull()?.let { tap(it); nap(700); val pips = num(txt(byId("sl_input").firstOrNull()))
                if (pips != null && pips > 0) fill = s.getDouble("slPx") + d * pips / 100.0 }
            val sl = fill - d * s.getDouble("slD"); val tp = fill + d * s.getDouble("tpD")
            setStops(sl, tp); submitModify(); back()
            Brain.opened(this, s, mine.first, fill, sl, tp)
        } catch (e: Stop) { dump("Order: ${e.message}"); Brain.failed(this, s, "Order", e.message ?: "") }
    }
    private fun doModify(o: JSONObject) { val nsl = o.getDouble("newSl")
        try { launchMt5(); openModify(o.getString("ticket")); setStops(nsl, null); submitModify(); back(); Brain.moved(this, nsl) }
        catch (e: Stop) { if (e.message?.contains("nahi mili") == true) Brain.closed(this, "CLOSED", Double.NaN, "MT5 mein pehle hi band") else { dump("Modify: ${e.message}"); Store.log(this, "SL khiskana nakam: ${e.message}") } } }
    private fun doClose(o: JSONObject) { val ticket = o.optString("ticket")
        try { launchMt5(); val mine = positions().firstOrNull { it.first == ticket }
            if (mine == null) { Brain.closed(this, "CLOSED", Double.NaN, "MT5 mein pehle hi band"); return }
            tap(mine.third); nap(1200); byText(Regex("^Close position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Close position nahi mila"); nap(1200)
            byId("close_btn").firstOrNull()?.let { tap(it) } ?: throw Stop("Close button nahi mila")
            waitFor(10_000, "band ka jawab") { byId("button1").isNotEmpty() || byText(Regex("^Done$")).isNotEmpty() }
            byId("button1").firstOrNull()?.let { if (txt(it) == "OK") tap(it) }
            waitFor(10_000, "Done") { byText(Regex("^Done$")).isNotEmpty() || byId("button1").isEmpty() }; nap(800)
            byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) }; back()
            if (positions().any { it.first == ticket }) throw Stop("band dabaya magar position ab bhi khuli")
            Brain.closed(this, "CLOSE", Engine.pmex(), o.optString("why", "band ki"))
        } catch (e: Stop) { dump("Close: ${e.message}"); Brain.failed(this, o, "Band karna", e.message ?: "") } }
    private fun doCheck(o: JSONObject) { try { launchMt5(); if (positions().none { it.first == o.optString("ticket") }) {
            val d = o.getInt("d"); val pm = Engine.pmex(); val res = if (!pm.isNaN() && (pm - o.optDouble("tpPx")) * d >= -0.5) "TP" else "SL"
            Brain.closed(this, res, Double.NaN, if (res == "TP") "MT5 ne TP par band ki" else "MT5 ne SL par band ki") } }
        catch (e: Stop) { Store.log(this, "Check nahi ho saka: ${e.message}") } }
    private fun doTest(s: JSONObject) { doOpen(s); val o = Brain.open(this) ?: run { Store.log(this, "🧪 Test: order wala qadam nakam (upar log dekhein)"); return }
        Store.log(this, "🧪 1/3 ✅ order + SL/TP + fill price"); nap(2000)
        doModify(JSONObject(o.toString()).put("newSl", o.getDouble("curSl") + 1.0)); val o2 = Brain.open(this)
        Store.log(this, if (o2 != null && abs(o2.getDouble("curSl") - (o.getDouble("curSl") + 1.0)) < 0.05) "🧪 2/3 ✅ SL \$1 khiska" else "🧪 2/3 ⚠️ SL khiskana nakam"); nap(2000)
        doClose(Brain.open(this) ?: o); Store.log(this, if (Brain.open(this) == null) "🧪 3/3 ✅ band — TEST KAMYAB" else "🧪 3/3 ⚠️ band nahi hui — MT5 mein khud band karein") }
    /** V57: on any failure save what MT5 showed (ids/text/bounds) — goes into 📤 Data export so the fix can be exact */
    private fun dump(why: String) { try { val sb = StringBuilder("$why\n")
        fun walk(n: AccessibilityNodeInfo?, d: Int) { if (n == null || d > 40 || sb.length > 20000) return; val r = Rect(); n.getBoundsInScreen(r)
            sb.append("  ".repeat(d)).append(n.className?.toString()?.substringAfterLast('.') ?: "?"); n.viewIdResourceName?.substringAfter(":id/")?.let { sb.append(" #").append(it) }
            n.text?.toString()?.take(50)?.let { if (it.isNotEmpty()) sb.append(" \"").append(it).append('"') }; sb.append(" ").append(r.toShortString()).append('\n')
            for (i in 0 until n.childCount) walk(n.getChild(i), d + 1) }
        for (r in roots()) walk(r, 0); Store.push(this, "dumps", JSONObject().put("t", System.currentTimeMillis()).put("x", sb.toString()), 4) } catch (_: Exception) { } }
    private fun backToApp() { packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) } }
}
