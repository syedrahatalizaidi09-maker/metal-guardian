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
            finally { running = false; try { val o = Brain.open(this); if (o == null || o.optString("model") == "EXTERNAL") backToApp() } catch (_: Exception) { } }   // V59: with a trade open MT5 stays on Charts (the sheet lives there)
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
    private fun quote() { val b = num(txt(byId("bid_price").firstOrNull())); val a = num(txt(byId("ask_price").firstOrNull())); if (b != null && a != null) Engine.mt5Quote(this, b, a) }
    private fun readSheet(): Pos? { quote(); val idn = byId("position_id").firstOrNull() ?: return null
        val card = generateSequence(idn) { it.parent }.firstOrNull { it.viewIdResourceName?.endsWith(":id/position_card") == true } ?: idn.parent
        val tv = txt(sub(card, "position_type_volume")); val d = if (tv.startsWith("Buy")) 1 else if (tv.startsWith("Sell")) -1 else 0
        return Pos(txt(idn).trim('#', ' '), d, num(tv.substringAfter(' ', ""))?: 0.0, num(txt(sub(card, "position_profit")).replace("PKR", "")) ?: Double.NaN) }
    // ---------- V59: the position sheet lives on the Charts tab. His 31 Dec 13:05 map: a ONE-CLICK trade on Charts opens the sheet
    // (#trade_dialog_*) by itself and it stays while MT5 stays on Charts. So: trade from Charts, never leave Charts while a position is open.
    private fun onCharts() { ensureMain(); if (byId("chart_info").isEmpty()) { byId("bottom_bar_chart").firstOrNull()?.let { tap(it) } ?: throw Stop("Charts tab nahi mila")
            waitFor(6000, "Charts") { byId("chart_info").isNotEmpty() } }; nap(500) }
    /** bottom bar "Trade" label: P/L while a position is open, the balance when flat */
    private fun labelVal(): Double? { val t = byId("bottom_bar_trade").firstOrNull() ?: return null
        return num(txt(sub(t, "navigation_bar_item_small_label_view") ?: sub(t, "navigation_bar_item_large_label_view"))) }
    /** true = open, false = flat (label = balance), null = can't tell. Never leaves Charts. */
    private fun chartOpen(bal: Double): Boolean? { onCharts(); val end = System.currentTimeMillis() + 1500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(250)
        if (byId("position_id").isNotEmpty()) return true; val v = labelVal() ?: return null
        if (bal > 1000 && abs(v - bal) < 0.2 * bal) return false; if (bal > 1000 && abs(v) < 0.2 * bal) return true; return null }
    private fun longPress(n: AccessibilityNodeInfo) { val r = Rect(); n.getBoundsInScreen(r)
        dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()) }, 0, 1000)).build(), null, null) }
    /** make sure the sheet (with Close/Modify) is on screen; tries every known way, saves the screen after each failed try */
    private fun ensureSheet(): Boolean {
        onCharts(); var end = System.currentTimeMillis() + 2500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(250); if (byId("position_id").isNotEmpty()) return true
        dump("Sheet: Charts par nahi")
        try { ensureMain(); byId("bottom_bar_trade").firstOrNull()?.let { tap(it) }; waitFor(5000, "Trade page") { byId("balance").isNotEmpty() || byId("position_id").isNotEmpty() }; nap(700)
            byId("trade_record").firstOrNull()?.let { gtap(it) }; end = System.currentTimeMillis() + 2500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(250)
            if (byId("position_id").isNotEmpty()) return true; dump("Sheet: Trade row tap ke baad")
            byId("trade_record").firstOrNull()?.let { longPress(it) }; nap(2000); dump("Sheet: Trade row lamba dabane ke baad")
            if (byId("position_id").isNotEmpty()) return true; back()
            onCharts(); end = System.currentTimeMillis() + 2500; while (byId("position_id").isEmpty() && System.currentTimeMillis() < end) nap(250)
        } catch (_: Stop) { }
        return byId("position_id").isNotEmpty() }
    private fun details(): Pos? = if (ensureSheet()) readSheet() else null
    private fun isInside(n: AccessibilityNodeInfo, box: AccessibilityNodeInfo): Boolean { val a = Rect(); val b = Rect(); n.getBoundsInScreen(a); box.getBoundsInScreen(b); return b.contains(a.centerX(), a.centerY()) }
    private fun closeOverlay() { nap(400); byId("process_close_btn").firstOrNull()?.let { tap(it); nap(500) } }

    /** sheet → Modify position (→ Add Stop Levels) → Price mode. Returns when the SL/TP inputs exist. */
    private fun openModify() { if (!ensureSheet()) throw Stop("position ki patti nahi khuli")
        byText(Regex("^Modify position$")).firstOrNull()?.let { tap(it) } ?: throw Stop("Modify position nahi mila"); nap(1000); quote()
        byId("add_stops_btn").firstOrNull()?.let { tap(it); nap(900) }
        waitFor(5000, "SL ka khana") { byId("sl_input").isNotEmpty() }
        byId("stops_mode_price").firstOrNull()?.let { if (!it.isChecked) { tap(it); nap(500) } } }
    private fun submitModify() { byId("sltp_modify_btn").firstOrNull()?.let { tap(it) } ?: throw Stop("Modify button nahi")
        var err = ""; waitFor(12_000, "modify ka jawab") { val bad = byText(Regex("(?i)invalid|reject|error|disabled|off quotes")); if (bad.isNotEmpty()) { err = txt(bad.first()); true } else byText(Regex("^Done$")).isNotEmpty() }
        if (err.isNotEmpty()) throw Stop("MT5 ne SL/TP mana kiya: ${err.take(80)}"); closeOverlay() }
    private fun setStops(sl: Double, tp: Double?) {
        val s = byId("sl_input").firstOrNull() ?: throw Stop("SL input nahi"); setText(s, fp(sl)); nap(250)
        if (tp != null) byId("tp_input").firstOrNull()?.let { setText(it, fp(tp)); nap(250) }
        val v = num(txt(byId("sl_input").firstOrNull())); if (v == null || abs(v - tk(sl)) > 0.06) throw Stop("SL sahi nahi bhara ($v)") }
    private fun statusPrice(): Double? = Regex("at ([0-9  ,]+\\.[0-9]+)").find(txt(byId("process_status_text").firstOrNull()))?.groupValues?.get(1)?.let { num(it) }

    /** V59 order: one-click on Charts (sheet opens by itself) → SL/TP set at once from MT5's own bid/ask → exact fill from Pips distance */
    private fun doOpen(s: JSONObject) {
        val buy = s.getString("side") == "BUY"; val d = if (buy) 1 else -1; val lot = s.optDouble("lot", 1.0); val sym = s.optString("sym", "GO1OZ-")
        val slD = s.getDouble("slD"); val tpD = s.getDouble("tpD"); var sent = false
        try {
            launchMt5(); val a0 = acct()
            if (a0.n > 0) { val p = details(); Brain.foundOpen(this, p, a0, "nayi trade se pehle"); return }   // never stack a second position
            onCharts()
            val ci = txt(byId("chart_info").firstOrNull()); if (!ci.startsWith(sym)) throw Stop("Charts par $sym nahi khula (\"${ci.take(20)}\") — MT5 mein GO1OZ ka chart kholein")
            if (byId("buy_button_bg").isEmpty()) { byId("menu_chart_one_click_order").firstOrNull()?.let { tap(it); nap(1000) } }
            if (byId("buy_button_bg").isEmpty()) throw Stop("One-click BUY/SELL nahi mila")
            val ve = byId("volume_edit").firstOrNull() ?: throw Stop("lot ka khana nahi"); if (num(txt(ve)) != lot) { setText(ve, if (lot == Math.floor(lot)) lot.toInt().toString() else f2(lot)); nap(400) }
            val vl = num(txt(byId("volume_edit").firstOrNull())); if (vl == null || abs(vl - lot) > 0.001) throw Stop("lot sahi nahi bhara ($vl)")
            val pm = Engine.pmex(); if (!pm.isNaN() && abs(pm - s.getDouble("entry")) > 2) throw Stop("price \$${"%.1f".format(abs(pm - s.getDouble("entry")))} hil gayi")
            val btn = byId(if (buy) "buy_button_bg" else "sell_button_bg").firstOrNull() ?: throw Stop("BUY/SELL button nahi")
            Brain.sending(this, s); sent = true; tap(btn)
            var err = ""; try { waitFor(12_000, "order ka jawab") { val bad = byText(Regex("(?i)invalid|reject|no money|not enough|market (is )?closed|off quotes|requote|disabled|timeout"))
                    if (bad.isNotEmpty()) { err = txt(bad.first()); true } else byId("position_id").isNotEmpty() } } catch (_: Stop) { }
            if (err.isNotEmpty() && byId("position_id").isEmpty()) { nap(1500); if (chartOpen(a0.bal) != true) { Brain.rejected(this, s, "MT5 ne mana kiya: ${err.take(80)} (koi position nahi)"); return } }
            if (byId("position_id").isEmpty() && chartOpen(a0.bal) != true) { dump("Order: tasdeeq nahi"); Brain.doubt(this, s, "order bheja, Charts par patti / P&L nahi dikhi"); return }
            val p = readSheet()
            // SL/TP right away (one-click has none): price mode from MT5's own bid/ask in the expanded sheet
            var fill = s.getDouble("entry"); var sl = Double.NaN; var tp = Double.NaN; var note = ""
            for (k in 1..2) { try { openModify()
                    quote(); val px = num(txt(byId(if (buy) "ask_price" else "bid_price").firstOrNull())); if (px != null && abs(px - fill) < 5) fill = px
                    sl = fill - d * slD; tp = fill + d * tpD; setStops(sl, tp); submitModify(); break
                } catch (e: Stop) { note = "SL lagane ki koshish $k nakam: ${e.message}"; sl = Double.NaN; nap(800) } }
            if (sl.isNaN()) { dump("Order: SL nahi laga")   // no SL in MT5 → never keep the trade
                Store.log(this, "⛔ SL nahi lag saka — trade foran band kar raha hun"); val px = closeOnSheet()
                Brain.opened(this, s, p?.ticket ?: "", fill, fill - d * slD, fill + d * tpD, a0, note)
                Brain.closed(this, "CLOSE", px ?: Engine.pmex(), "SL nahi lag saka — hifazat ke liye band", px != null, labelVal() ?: Double.NaN); return }
            // exact fill: Pips mode shows the SL distance from the open price (1 point = $0.01); used only if it makes sense
            try { openModify(); byId("stops_mode_pips").firstOrNull()?.let { tap(it); nap(700); val pips = num(txt(byId("sl_input").firstOrNull()))
                    if (pips != null && abs(pips / 100.0 - slD) < 3) fill = sl + d * pips / 100.0 }
                byId("stops_mode_price").firstOrNull()?.let { tap(it); nap(300) } } catch (_: Stop) { }   // no BACK: it can close the sheet
            Brain.opened(this, s, p?.ticket ?: "", fill, sl, tp, a0, note)
        } catch (e: Stop) { dump("Order: ${e.message}")
            if (sent) Brain.doubt(this, s, "order bhejne ke baad: ${e.message}") else Brain.notSent(this, s, e.message ?: "") }
    }
    /** on the sheet: Close position → CLOSE button → Done; returns MT5's close price (or null) */
    private fun closeOnSheet(): Double? { if (!ensureSheet()) throw Stop("position ki patti nahi khuli")
        byText(Regex("^Close position$")).firstOrNull()?.let { tap(it); nap(900) }
        (byId("close_btn").firstOrNull() ?: byId("btn_header_close").firstOrNull())?.let { tap(it) } ?: throw Stop("Close button nahi mila")
        waitFor(10_000, "band ka jawab") { byId("button1").isNotEmpty() || byText(Regex("^Done$")).isNotEmpty() || byId("process_status_text").isNotEmpty() }
        byId("button1").firstOrNull()?.let { if (txt(it) == "OK") tap(it) }
        try { waitFor(10_000, "Done") { byText(Regex("^Done$")).isNotEmpty() } } catch (_: Stop) { }
        nap(400); val px = statusPrice(); closeOverlay(); return px }
    /** ⏳ doubt: is there a position now? (every 30 s from Brain) */
    private fun doVerify(o: JSONObject) { try { launchMt5(); val bal = o.optDouble("bal", Store.sp(this).getFloat("bal", 0f).toDouble())
            if (chartOpen(bal) == true) { Brain.confirmed(this, readSheet(), Acct(1, 0.0, bal, Double.NaN)); return }
            val a = acct(); if (a.n > 0) { Brain.confirmed(this, details(), a) } else Brain.verifyEmpty(this, a) }
        catch (e: Stop) { Store.log(this, "⏳ Tasdeeq ka check nahi ho saka: ${e.message}") } }
    /** idle scan (start-up / every 10 min): MT5 position without an Aries trade → adopt or watch */
    private fun doScan(o: JSONObject) { try { launchMt5(); val a = acct(); if (a.n > 0) { val p = details(); Brain.foundOpen(this, p, a, "scan") } else Brain.scanEmpty(this) }
        catch (e: Stop) { Store.log(this, "Scan nahi ho saka: ${e.message}") } }
    private fun doModify(o: JSONObject) { val nsl = o.getDouble("newSl")
        try { launchMt5(); if (chartOpen(o.optDouble("bal")) == false) { Brain.closedByMt5(this, "", labelVal() ?: Double.NaN); return }
            openModify(); setStops(nsl, null); submitModify(); Brain.moved(this, nsl) }
        catch (e: Stop) { dump("Modify: ${e.message}"); Store.log(this, "SL khiskana nakam: ${e.message}") } }
    private fun doClose(o: JSONObject) {
        try { launchMt5(); val bal = o.optDouble("bal")
            if (chartOpen(bal) == false) { Brain.closedByMt5(this, "MT5 mein pehle hi band", labelVal() ?: Double.NaN); return }
            val px = closeOnSheet()
            var st = chartOpen(bal); var k = 0; while (st != false && k++ < 3) { nap(2000); st = chartOpen(bal) }
            if (st != false) { val a = acct(); if (a.n > 0) throw Stop("band dabaya magar position ab bhi khuli"); Brain.closed(this, "CLOSE", px ?: Engine.pmex(), o.optString("why", "band ki"), px != null, a.bal); return }
            Brain.closed(this, "CLOSE", px ?: Engine.pmex(), o.optString("why", "band ki"), px != null, labelVal() ?: Double.NaN)
        } catch (e: Stop) { dump("Close: ${e.message}"); Brain.failed(this, o, "Band karna", "${e.message} — MT5 mein SL/TP lage hain; khud band kar sakte hain") } }
    private fun doCheck(o: JSONObject) { try { launchMt5(); when (chartOpen(o.optDouble("bal"))) { false -> Brain.closedByMt5(this, "", labelVal() ?: Double.NaN); true -> {}
            null -> { if (!ensureSheet()) { val a = acct(); if (a.n == 0) Brain.closedByMt5(this, "", a.bal) } } } }
        catch (e: Stop) { Store.log(this, "Check nahi ho saka: ${e.message}") } }
    private fun doTest(s: JSONObject) { doOpen(s); val o = Brain.open(this)
        if (o == null || o.optBoolean("doubt") || o.optString("model") != "TEST") { Store.log(this, "🧪 Test: order wala qadam poora nahi hua (upar log dekhein)"); Brain.testDone(this, false); return }
        Store.log(this, "🧪 1/3 ✅ one-click order + patti + SL/TP"); nap(2000)
        doModify(JSONObject(o.toString()).put("newSl", o.getDouble("curSl") + 1.0)); val o2 = Brain.open(this)
        val ok2 = o2 != null && abs(o2.getDouble("curSl") - (o.getDouble("curSl") + 1.0)) < 0.05
        Store.log(this, if (ok2) "🧪 2/3 ✅ SL \$1 khiska" else "🧪 2/3 ⚠️ SL khiskana nakam"); nap(2000)
        doClose((Brain.open(this) ?: o).put("why", "test")); val ok3 = Brain.open(this) == null
        Store.log(this, if (ok3) "🧪 3/3 ✅ band — MT5 tasdeeq" else "🧪 3/3 ⚠️ band nahi hui — MT5 mein khud band karein")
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
