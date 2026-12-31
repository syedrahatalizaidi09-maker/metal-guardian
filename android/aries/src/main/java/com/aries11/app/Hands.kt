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
    fun queued(kind: String) = q.any { it.kind == kind }
    private val worker = Thread {
        while (true) { val j = try { q.take() } catch (_: InterruptedException) { break }
            running = true
            try { when (j.kind) { "open" -> doOpen(j.data); "close" -> doClose(j.data); "check" -> doCheck(j.data); "modify" -> doModify(j.data); "test" -> doTest(j.data); "verify" -> doVerify(j.data); "scan" -> doScan(j.data) } }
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

    /** V58: MT5 Trade page (full screen). His 31 Dec map: no position → no "Margin" line at all; 1 lot GO1OZ ≈ 62,300 PKR margin;
     *  every position is a text-less View #trade_record. Three independent signs → count. Ticket/side/P&L come from the position sheet. */
    data class Acct(val n: Int, val margin: Double, val bal: Double, val eq: Double)
    data class Pos(val ticket: String, val d: Int, val vol: Double, val pkr: Double)
    private fun gtap(n: AccessibilityNodeInfo) { val r = Rect(); n.getBoundsInScreen(r); val y = if (r.height() > 0) r.exactCenterY() else r.top + 40f
        dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(Path().apply { moveTo(r.exactCenterX(), y) }, 0, 80)).build(), null, null) }
    private fun acct(): Acct { ensureMain(); byId("bottom_bar_trade").firstOrNull()?.let { tap(it) } ?: throw Stop("Trade tab nahi mila")
        waitFor(6000, "Trade page (Balance)") { byId("balance").isNotEmpty() || byId("position_id").isNotEmpty() }; nap(900)
        val m = byId("margin").firstOrNull()?.let { num(txt(it)) } ?: 0.0
        val n = maxOf(byId("trade_record").size, if (byId("balance").isEmpty()) byId("position_id").size else 0, if (m > 1000) Math.round(m / 62300.0).toInt().coerceAtLeast(1) else 0)
        return Acct(n, m, num(txt(byId("balance").firstOrNull())) ?: Double.NaN, num(txt(byId("equity").firstOrNull())) ?: Double.NaN) }
    private fun sub(n: AccessibilityNodeInfo?, id: String, d: Int = 0): AccessibilityNodeInfo? { if (n == null || d > 12) return null; if (n.viewIdResourceName?.endsWith(":id/$id") == true) return n
        for (i in 0 until n.childCount) sub(n.getChild(i), id, d + 1)?.let { return it }; return null }
    private fun readSheet(): Pos? { val idn = byId("position_id").firstOrNull() ?: return null
        val card = generateSequence(idn) { it.parent }.firstOrNull { it.viewIdResourceName?.endsWith(":id/position_card") == true } ?: idn.parent
        val tv = txt(sub(card, "position_type_volume")); val d = if (tv.startsWith("Buy")) 1 else if (tv.startsWith("Sell")) -1 else 0
        return Pos(txt(idn).trim('#', ' '), d, num(tv.substringAfter(' ', ""))?: 0.0, num(txt(sub(card, "position_profit")).replace("PKR", "")) ?: Double.NaN) }
    /** position sheet with text: already open → tap the row on the Trade page → Charts tab (sheet shows there after a trade) */
    private fun details(): Pos? { readSheet()?.let { return it }
        byId("trade_record").firstOrNull()?.let { gtap(it); val end = System.currentTimeMillis() + 3500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(300) }
        readSheet()?.let { return it }
        byId("bottom_bar_chart").firstOrNull()?.let { tap(it); val end = System.currentTimeMillis() + 3500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(300) }
        return readSheet() }
    private fun isInside(n: AccessibilityNodeInfo, box: AccessibilityNodeInfo): Boolean { val a = Rect(); val b = Rect(); n.getBoundsInScreen(a); box.getBoundsInScreen(b); return b.contains(a.centerX(), a.centerY()) }

    /** sheet → Modify position (→ Add Stop Levels if no stops yet). Returns when the SL/TP inputs exist. */
    private fun openModify() { if (details() == null) throw Stop("position ki sheet nahi khuli")
        byText(Regex("^Modify position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Modify position nahi mila"); nap(1200)
        byId("add_stops_btn").firstOrNull()?.let { tap(it); nap(1000) }
        waitFor(5000, "SL ka khana") { byId("sl_input").isNotEmpty() } }
    private fun submitModify() { byId("sltp_modify_btn").firstOrNull()?.let { tap(it) } ?: throw Stop("Modify button nahi")
        var err = ""; waitFor(12_000, "modify ka jawab") { val bad = byText(Regex("(?i)invalid|reject|error|disabled|off quotes")); if (bad.isNotEmpty()) { err = txt(bad.first()); true } else byText(Regex("^Done$")).isNotEmpty() }
        if (err.isNotEmpty()) throw Stop("MT5 ne SL/TP mana kiya: ${err.take(80)}"); nap(600); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) } }
    private fun setStops(sl: Double, tp: Double?) { byId("stops_mode_price").firstOrNull()?.let { tap(it); nap(400) }
        val s = byId("sl_input").firstOrNull() ?: throw Stop("SL input nahi"); setText(s, fp(sl)); nap(250)
        if (tp != null) byId("tp_input").firstOrNull()?.let { setText(it, fp(tp)); nap(250) }
        val v = num(txt(byId("sl_input").firstOrNull())); if (v == null || abs(v - tk(sl)) > 0.06) throw Stop("SL sahi nahi bhara ($v)") }
    private fun statusPrice(): Double? = Regex("at ([0-9  ,]+\\.[0-9]+)").find(txt(byId("process_status_text").firstOrNull()))?.groupValues?.get(1)?.let { num(it) }

    private fun doOpen(s: JSONObject) {
        val buy = s.getString("side") == "BUY"; val d = if (buy) 1 else -1; val lot = s.optDouble("lot", 1.0); val sym = s.optString("sym", "GO1OZ-")
        var sent = false; val a0: Acct
        try {
            launchMt5(); a0 = acct()
            if (a0.n > 0) { val p = details(); back(); Brain.foundOpen(this, p, a0, "nayi trade se pehle"); return }   // never stack a second position
            back(); ensureMain()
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
            if (vSl == null || abs(vSl - tk(s.getDouble("slPx"))) > 0.06) throw Stop("SL sahi nahi bhara ($vSl)")
            val pm = Engine.pmex(); if (!pm.isNaN() && abs(pm - s.getDouble("entry")) > 2) throw Stop("price \$${"%.1f".format(abs(pm - s.getDouble("entry")))} hil gayi")
            val btn = byId(if (buy) "button_buy" else "button_sell").firstOrNull() ?: throw Stop("BUY/SELL button nahi")
            Brain.sending(this, s); sent = true; tap(btn)
            var res = ""; try { waitFor(15_000, "order ka jawab") { val ok = byText(Regex("^Done$")).isNotEmpty(); val bad = byText(Regex("(?i)invalid|reject|no money|not enough|market (is )?closed|off quotes|requote|disabled|timeout|error"))
                if (bad.isNotEmpty()) { res = "ERR:" + txt(bad.first()); true } else ok } } catch (_: Stop) { res = "?" }
            if (res.startsWith("ERR:")) { nap(500); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) }; back()
                // MT5 said no — still confirm on the Trade page before saying so
                val a1 = acct(); if (a1.n <= a0.n) { Brain.rejected(this, s, "MT5 ne mana kiya: ${res.removePrefix("ERR:").take(80)} (Trade page: koi nayi position nahi)"); return } }
            else { nap(800); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(500) }; back() }
            // V58: confirm by margin / trade rows (no ticket needed)
            var a1 = acct(); var k = 0; while (a1.n <= a0.n && a1.margin <= a0.margin + 1000 && k++ < 3) { nap(2000); a1 = acct() }
            if (a1.n <= a0.n && a1.margin <= a0.margin + 1000) { dump("Order: tasdeeq nahi"); Brain.doubt(this, s, "order bheja, Trade page par abhi nayi position nahi dikhi (margin ${a1.margin})"); return }
            val p = details()
            var fill = s.getDouble("entry"); val slD = s.getDouble("slD"); var sl = s.getDouble("slPx"); var tp = s.getDouble("tpPx"); var note = ""
            try { // exact fill: Modify sheet in Pips mode shows the SL distance from the open price (1 pip = $0.01)
                byText(Regex("^Modify position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Modify position nahi mila"); nap(1200)
                byId("add_stops_btn").firstOrNull()?.let { tap(it); nap(1000) }
                byId("stops_mode_pips").firstOrNull()?.let { tap(it); nap(700); val pips = num(txt(byId("sl_input").firstOrNull()))
                    if (pips != null && pips > 0) fill = s.getDouble("slPx") + d * pips / 100.0 }
                sl = fill - d * slD; tp = fill + d * s.getDouble("tpD"); setStops(sl, tp); submitModify()
            } catch (e: Stop) { note = "fill/SL reset nahi ho saka (${e.message}) — order wala SL laga hai"; sl = s.getDouble("slPx"); tp = s.getDouble("tpPx") }
            back(); Brain.opened(this, s, p?.ticket ?: "", fill, sl, tp, a1, note)
        } catch (e: Stop) { dump("Order: ${e.message}")
            if (sent) Brain.doubt(this, s, "order bhejne ke baad: ${e.message}") else Brain.notSent(this, s, e.message ?: "") }
    }
    /** ⏳ doubt: is there a position now? (every 30 s from Brain) */
    private fun doVerify(o: JSONObject) { try { launchMt5(); val a = acct()
            if (a.n > 0) { val p = details(); back(); Brain.confirmed(this, p, a) } else Brain.verifyEmpty(this, a) }
        catch (e: Stop) { Store.log(this, "⏳ Tasdeeq ka check nahi ho saka: ${e.message}") } }
    /** idle scan (start-up / every 10 min): MT5 position without an Aries trade → adopt or watch */
    private fun doScan(o: JSONObject) { try { launchMt5(); val a = acct(); if (a.n > 0) { val p = details(); back(); Brain.foundOpen(this, p, a, "scan") } else Brain.scanEmpty(this) }
        catch (e: Stop) { Store.log(this, "Scan nahi ho saka: ${e.message}") } }
    private fun doModify(o: JSONObject) { val nsl = o.getDouble("newSl")
        try { launchMt5(); val a = acct(); if (a.n == 0) { Brain.closedByMt5(this, "MT5 mein pehle hi band"); return }
            openModify(); setStops(nsl, null); submitModify(); back(); Brain.moved(this, nsl) }
        catch (e: Stop) { dump("Modify: ${e.message}"); Store.log(this, "SL khiskana nakam: ${e.message}") } }
    private fun doClose(o: JSONObject) {
        try { launchMt5(); val a = acct()
            if (a.n == 0) { Brain.closedByMt5(this, "MT5 mein pehle hi band"); return }
            if (details() == null) throw Stop("position ki sheet nahi khuli")
            byText(Regex("^Close position$")).firstOrNull()?.let { tap(it); nap(1000) }
            (byId("close_btn").firstOrNull() ?: byId("btn_header_close").firstOrNull())?.let { tap(it) } ?: throw Stop("Close button nahi mila")
            waitFor(10_000, "band ka jawab") { byId("button1").isNotEmpty() || byText(Regex("^Done$")).isNotEmpty() || byId("process_status_text").isNotEmpty() }
            byId("button1").firstOrNull()?.let { if (txt(it) == "OK") tap(it) }
            try { waitFor(10_000, "Done") { byText(Regex("^Done$")).isNotEmpty() } } catch (_: Stop) { }
            nap(500); val px = statusPrice(); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(400) }; back()
            var a2 = acct(); var k = 0; while (a2.n >= a.n && k++ < 3) { nap(2000); a2 = acct() }
            if (a2.n >= a.n) throw Stop("band dabaya magar Trade page par position ab bhi khuli")
            Brain.closed(this, "CLOSE", px ?: Engine.pmex(), o.optString("why", "band ki"), px != null)
        } catch (e: Stop) { dump("Close: ${e.message}"); Brain.failed(this, o, "Band karna", e.message ?: "") } }
    private fun doCheck(o: JSONObject) { try { launchMt5(); if (acct().n == 0) Brain.closedByMt5(this, "") }
        catch (e: Stop) { Store.log(this, "Check nahi ho saka: ${e.message}") } }
    private fun doTest(s: JSONObject) { doOpen(s); val o = Brain.open(this)
        if (o == null || o.optBoolean("doubt") || o.optString("model") != "TEST") { Store.log(this, "🧪 Test: order wala qadam poora nahi hua (upar log dekhein)"); Brain.testDone(this, false); return }
        Store.log(this, "🧪 1/3 ✅ order + Trade page par tasdeeq + SL/TP"); nap(2000)
        doModify(JSONObject(o.toString()).put("newSl", o.getDouble("curSl") + 1.0)); val o2 = Brain.open(this)
        val ok2 = o2 != null && abs(o2.getDouble("curSl") - (o.getDouble("curSl") + 1.0)) < 0.05
        Store.log(this, if (ok2) "🧪 2/3 ✅ SL \$1 khiska" else "🧪 2/3 ⚠️ SL khiskana nakam"); nap(2000)
        doClose((Brain.open(this) ?: o).put("why", "test")); val ok3 = Brain.open(this) == null
        Store.log(this, if (ok3) "🧪 3/3 ✅ band — Trade page par tasdeeq" else "🧪 3/3 ⚠️ band nahi hui — MT5 mein khud band karein")
        Brain.testDone(this, ok2 && ok3) }
    /** V57: on any failure save what MT5 showed (ids/text/bounds) — goes into 📤 Data export so the fix can be exact */
    private fun dump(why: String) { try { val sb = StringBuilder("$why\n")
        fun walk(n: AccessibilityNodeInfo?, d: Int) { if (n == null || d > 40 || sb.length > 20000) return; val r = Rect(); n.getBoundsInScreen(r)
            sb.append("  ".repeat(d)).append(n.className?.toString()?.substringAfterLast('.') ?: "?"); n.viewIdResourceName?.substringAfter(":id/")?.let { sb.append(" #").append(it) }
            n.text?.toString()?.take(50)?.let { if (it.isNotEmpty()) sb.append(" \"").append(it).append('"') }; sb.append(" ").append(r.toShortString()).append('\n')
            for (i in 0 until n.childCount) walk(n.getChild(i), d + 1) }
        for (r in roots()) walk(r, 0); Store.push(this, "dumps", JSONObject().put("t", System.currentTimeMillis()).put("x", sb.toString()), 4) } catch (_: Exception) { } }
    private fun backToApp() { packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) } }
}
