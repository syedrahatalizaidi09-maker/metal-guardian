package com.aries11.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max

/**
 * Aries11 brain: one trade at a time. Takes every tested signal unless a block applies. Manages the open trade:
 *  🟣 SCALP  — MT5 SL $10 / TP $30; at +$15 profit lock +$13.5 and trail (½ ATR15, min $1.5); no +$15 in 3 h → close.
 *  🧪 BURST  — SL behind the candle; at +60 % of SL move SL to entry (+$0.30), then trail by max($1, ATR5); 2 h → close.
 *  Opposite tested signal → close and reverse. US High news in ≤ 5 min → close. SL only moves forward, ≥ $1 steps, ≤ 1/min.
 */
object Brain {
    private fun sp(c: Context) = Store.sp(c)
    fun settings(c: Context): JSONObject { val p = sp(c); return JSONObject().put("on", p.getBoolean("on", false)).put("demo", p.getBoolean("demo", false))
        .put("lot", p.getFloat("lot", 1f).toDouble()).put("maxSL", p.getInt("maxSL", 5)).put("sym", p.getString("sym", "GO1OZ-"))
        .put("scalp", p.getBoolean("m_scalp", true)).put("burst", p.getBoolean("m_burst", true)) }
    fun save(c: Context, j: JSONObject) { val e = sp(c).edit()
        if (j.has("on")) e.putBoolean("on", j.getBoolean("on")); if (j.has("demo")) e.putBoolean("demo", j.getBoolean("demo"))
        if (j.has("lot")) e.putFloat("lot", j.getDouble("lot").toFloat().coerceIn(0.01f, 10f)); if (j.has("maxSL")) e.putInt("maxSL", j.getInt("maxSL").coerceIn(0, 50))
        if (j.has("scalp")) e.putBoolean("m_scalp", j.getBoolean("scalp")); if (j.has("burst")) e.putBoolean("m_burst", j.getBoolean("burst")); e.apply()
        if (j.has("on")) Store.log(c, if (j.getBoolean("on")) "▶ Aries11 ON" else "⏹ Aries11 OFF") }
    fun open(c: Context): JSONObject? = sp(c).getString("open", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    fun setOpen(c: Context, o: JSONObject?) { sp(c).edit().putString("open", o?.toString()).apply() }
    private fun slToday(c: Context): Int { val a = Store.arr(c, "trades"); val d = T.day(System.currentTimeMillis()); var n = 0
        for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optDouble("pnl") < 0 && T.day(o.optLong("closeAt")) == d) n++ }; return n }

    fun signal(c: Context, s: JSONObject) {
        val st = settings(c); val name = "${if (s.getString("model") == "SCALP") "🟣" else "🧪"} ${s.getString("model")} ${s.getString("side")} @ ${T.f(s.getDouble("entry"))}"
        fun skip(why: String) { Store.log(c, "⏭ $name — $why") }
        Notif.post(c, false, "Aries11 signal: $name", s.optString("why"))
        if (!Auth.ok(c)) return skip("login nahi")
        if (!st.getBoolean("on")) return skip("Aries11 OFF")
        if (!st.getBoolean("demo")) return skip("DEMO ka tick nahi")
        if (Hands.inst == null) return skip("Accessibility ijazat band")
        if (!st.getBoolean(if (s.getString("model") == "SCALP") "scalp" else "burst")) return skip("ye model band hai")
        val mx = st.getInt("maxSL"); if (mx > 0 && slToday(c) >= mx) return skip("aaj $mx nuksaan wali trade ho chuki — din ki had")
        val pm = Engine.pmex(); if (!pm.isNaN() && abs(pm - s.getDouble("entry")) > 2) return skip("price \$${"%.1f".format(abs(pm - s.getDouble("entry")))} hil gayi")
        val cur = open(c)
        if (cur != null) { if (cur.getInt("d") == s.getInt("d")) return skip("usi taraf trade pehle se chal rahi")
            Store.log(c, "🔁 Ulta tested signal — ${cur.optString("name")} band karke $name"); Hands.inst?.enqueue("close", cur.put("why", "ulta signal")) }
        val d = s.getInt("d"); val e = s.getDouble("entry"); val sl = s.getDouble("sl"); val tpD = if (s.getString("model") == "SCALP") 30.0 else 40.0
        s.put("name", name).put("lot", st.getDouble("lot")).put("sym", st.getString("sym")).put("slD", sl).put("tpD", tpD)
            .put("slPx", e - d * sl).put("tpPx", e + d * tpD).put("hold", if (s.getString("model") == "SCALP") 3 * 3600_000L else 2 * 3600_000L)
        Hands.inst?.enqueue("open", s)
    }

    /** from Hands after a confirmed fill */
    fun opened(c: Context, s: JSONObject, ticket: String, fill: Double, slPx: Double, tpPx: Double) {
        val now = System.currentTimeMillis(); if (!Engine.px.isNaN()) { Engine.offF = fill - Engine.px; Engine.offFAt = now }
        s.put("ticket", ticket).put("fill", fill).put("curSl", slPx).put("tpPx", tpPx).put("openAt", now).put("best", 0.0).put("ext", false).put("be", false).put("modAt", now).put("chkAt", now); setOpen(c, s)
        Store.log(c, "✅ Lagi: ${s.optString("name")} · fill ${T.f(fill)} · SL ${T.f(slPx)} · TP ${T.f(tpPx)} · #$ticket")
        Notif.post(c, false, "✅ Aries11: ${s.getString("side")} lagi @ ${T.f(fill)}", "${s.optString("name")}\nSL ${T.f(slPx)} · TP ${T.f(tpPx)} · lot ${s.optDouble("lot")} · #$ticket")
    }
    fun moved(c: Context, newSl: Double) { val o = open(c) ?: return; o.put("curSl", newSl).put("modAt", System.currentTimeMillis()); setOpen(c, o); Store.log(c, "↗ SL khiska: ${T.f(newSl)} (${o.optString("name")})") }
    fun failed(c: Context, s: JSONObject, what: String, why: String) { Store.log(c, "⚠️ $what nakam: ${s.optString("name")} — $why"); Notif.post(c, true, "⚠️ Aries11 ruk gaya", "$what: ${s.optString("name")}\n$why\nMT5 khud check karein.") }
    fun closed(c: Context, res: String, exitPx: Double, why: String) {
        val o = open(c) ?: return; val d = o.getInt("d"); val fill = o.optDouble("fill", o.optDouble("entry"))
        val px = if (!exitPx.isNaN()) exitPx else if (res == "SL") o.optDouble("curSl") else if (res == "TP") o.optDouble("tpPx") else Engine.pmex().let { if (it.isNaN()) fill else it }
        val pnl = (px - fill) * d * o.optDouble("lot", 1.0) - 0.0
        o.put("closeAt", System.currentTimeMillis()).put("exit", px).put("pnl", pnl).put("res", res).put("why", why); Store.push(c, "trades", o, 400); setOpen(c, null)
        Store.log(c, "${if (pnl >= 0) "🟢" else "🔴"} Band: ${o.optString("name")} · ${if (pnl >= 0) "+" else ""}\$${"%.2f".format(pnl)} · $why")
        Notif.post(c, false, "${if (pnl >= 0) "🟢" else "🔴"} Aries11 band: ${if (pnl >= 0) "+" else ""}\$${"%.2f".format(pnl)}", "${o.optString("name")} · $why")
        decay(c, o.optString("model"))
    }
    /** model watchdog: last 15 live trades losing (< −$15 total and < 40 % wins) → switch that model off */
    private fun decay(c: Context, model: String) { val a = Store.arr(c, "trades"); val L = (0 until a.length()).map { a.getJSONObject(it) }.filter { it.optString("model") == model }.takeLast(15)
        if (L.size < 15) return; val sum = L.sumOf { it.optDouble("pnl") }; val w = L.count { it.optDouble("pnl") > 0 }
        if (sum < -15 && w < 6) { save(c, JSONObject().put(if (model == "SCALP") "scalp" else "burst", false)); Store.log(c, "🛑 $model khud band — aakhri 15 trade: ${"%.0f".format(sum)}\$, jeet $w/15")
            Notif.post(c, true, "🛑 Aries11: $model band", "Aakhri 15 live trade ghaate mein (\$${"%.0f".format(sum)}, jeet $w/15). Test se bohat neeche — model khud band kiya.") } }

    /** every 20 s: manage the open trade */
    fun tick(c: Context) {
        val o = open(c) ?: return; val h = Hands.inst ?: return; if (h.busy() || o.optString("model") == "TEST") return
        val now = System.currentTimeMillis(); val pm = Engine.pmex(); if (pm.isNaN()) return
        val d = o.getInt("d"); val fill = o.getDouble("fill"); val slD = o.getDouble("slD"); var best = o.optDouble("best", 0.0)
        best = max(best, (pm - fill) * d); o.put("best", best)
        val cur = o.getDouble("curSl"); val scalp = o.getString("model") == "SCALP"
        if (scalp && !o.optBoolean("ext") && best >= 15) { o.put("ext", true); Store.log(c, "🎯 +\$15 pahuncha — trade band nahi, faida lock (${o.optString("name")})") }
        if (!scalp && !o.optBoolean("be") && best >= 0.6 * slD) o.put("be", true)
        val target = Rules.stopTarget(o.getString("model"), d, fill, slD, cur, best, Engine.atr5, Engine.atr15)
        setOpen(c, o)
        val age = now - o.getLong("openAt"); val news = Engine.newsBlock(now, 5 * 60_000L, 0)
        when {
            (pm - cur) * d <= 0.2 || (pm - o.getDouble("tpPx")) * d >= 0 -> if (now - o.optLong("chkAt") > 60_000L) { o.put("chkAt", now); setOpen(c, o); h.enqueue("check", o) }
            news != null -> h.enqueue("close", o.put("why", "news aa rahi: $news"))
            age > Rules.maxHoldMs(o.getString("model"), o.optBoolean("ext")) -> h.enqueue("close", o.put("why", "waqt khatam"))
            (target - cur) * d >= 1.0 && now - o.optLong("modAt") >= 60_000L -> h.enqueue("modify", JSONObject(o.toString()).put("newSl", target))
            now - o.optLong("chkAt") > 15 * 60_000L -> { o.put("chkAt", now); setOpen(c, o); h.enqueue("check", o) }
        }
    }
    /** 🧪 hands test on DEMO: BUY 1 order with SL/TP → move SL $1 → close. Every step logged. */
    fun testCycle(c: Context): String { if (!Auth.ok(c)) return "Pehle login"; if (!settings(c).getBoolean("demo")) return "Pehle DEMO ka tick"; if (Hands.inst == null) return "Accessibility ijazat band"
        if (open(c) != null) return "Pehle chalti trade band ho"; val pm = Engine.pmex(); if (pm.isNaN()) return "Price abhi nahi mili — 1 min baad"
        val st = settings(c); val s = JSONObject().put("id", "TEST:${System.currentTimeMillis()}").put("model", "TEST").put("side", "BUY").put("d", 1).put("entry", pm).put("why", "Hands test")
            .put("name", "🧪 TEST BUY @ ${T.f(pm)}").put("lot", st.getDouble("lot")).put("sym", st.getString("sym")).put("slD", 10.0).put("tpD", 30.0).put("slPx", pm - 10).put("tpPx", pm + 30).put("hold", 600_000L)
        Store.log(c, "🧪 Test shuru: BUY → SL khiskana → band"); Hands.inst?.enqueue("test", s); return "Test shuru — MT5 khulega, haath mat lagayein" }
    fun stopAll(c: Context) { save(c, JSONObject().put("on", false)); open(c)?.let { Hands.inst?.enqueue("close", it.put("why", "🛑 aap ne band kiya")) } }

    fun state(c: Context): String { val tr = Store.arr(c, "trades"); val today = T.day(System.currentTimeMillis())
        val L = (0 until tr.length()).map { tr.getJSONObject(it) }.filter { it.optString("model") != "TEST" }
        fun rec(f: (JSONObject) -> Boolean): JSONObject { val x = L.filter(f); return JSONObject().put("n", x.size).put("w", x.count { it.optDouble("pnl") > 0 }).put("pnl", x.sumOf { it.optDouble("pnl") }) }
        val o = open(c); val pm = Engine.pmex()
        return JSONObject().put("s", settings(c)).put("ctx", Engine.ctx).put("open", o ?: JSONObject.NULL).put("pm", if (pm.isNaN()) JSONObject.NULL else pm)
            .put("today", rec { T.day(it.optLong("closeAt")) == today }).put("all", rec { true }).put("sc", rec { it.optString("model") == "SCALP" }).put("bu", rec { it.optString("model") == "BURST" })
            .put("trades", JSONArray(L.takeLast(20).reversed())).put("log", Store.arr(c, "log").let { lg -> JSONArray((0 until lg.length()).map { lg.get(it) }.takeLast(40).reversed()) })
            .put("auth", Auth.ok(c)).put("email", Auth.email(c)).put("keepOn", sp(c).getBoolean("keepOn", true)).put("acc", Hands.inst != null).put("busy", Hands.inst?.busy() ?: false).toString() }
}
