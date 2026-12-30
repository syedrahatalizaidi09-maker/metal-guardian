package com.metalguardian.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import kotlin.math.abs

/** V52 — MT5 bot brain (demo first). Takes every app signal, one trade at a time, switches only when the new
 *  signal's tested expectancy beats what is left of the open trade (or it is the priority type), SL always set.
 *  The hands are in MgAccess (taps MT5 through Accessibility). */
object Bot {
    private fun sp(c: Context) = c.getSharedPreferences("mg_bot", Context.MODE_PRIVATE)
    const val COST = 0.6 // spread + slippage per switch, $/oz

    fun settings(c: Context): JSONObject { val p = sp(c); return JSONObject()
        .put("on", p.getBoolean("on", false)).put("demo", p.getBoolean("demo", false)).put("prio", p.getString("prio", "scalp"))
        .put("lot", p.getFloat("lot", 1f).toDouble()).put("maxSL", p.getInt("maxSL", 5)).put("sym", p.getString("sym", "GO1OZ-"))
        .put("drift", p.getFloat("drift", 2f).toDouble()) }
    fun save(c: Context, j: JSONObject) { val e = sp(c).edit()
        if (j.has("on")) e.putBoolean("on", j.getBoolean("on")); if (j.has("demo")) e.putBoolean("demo", j.getBoolean("demo"))
        if (j.has("prio")) e.putString("prio", j.getString("prio")); if (j.has("lot")) e.putFloat("lot", j.getDouble("lot").toFloat().coerceIn(0.01f, 10f))
        if (j.has("maxSL")) e.putInt("maxSL", j.getInt("maxSL").coerceIn(0, 50)); if (j.has("sym")) e.putString("sym", j.getString("sym"))
        if (j.has("drift")) e.putFloat("drift", j.getDouble("drift").toFloat().coerceIn(0.5f, 10f)); e.apply()
        if (j.has("on")) log(c, if (j.getBoolean("on")) "▶ Bot ON" else "⏹ Bot OFF") }

    fun open(c: Context): JSONObject? = sp(c).getString("open", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    private fun setOpen(c: Context, o: JSONObject?) { sp(c).edit().putString("open", o?.toString()).apply() }
    fun trades(c: Context): JSONArray = try { JSONArray(sp(c).getString("trades", "[]")) } catch (_: Exception) { JSONArray() }
    private fun addTrade(c: Context, o: JSONObject) { val a = trades(c); a.put(o); val k = JSONArray(); for (i in maxOf(0, a.length() - 200) until a.length()) k.put(a.get(i)); sp(c).edit().putString("trades", k.toString()).apply() }
    fun events(c: Context): JSONArray = try { JSONArray(sp(c).getString("ev", "[]")) } catch (_: Exception) { JSONArray() }
    @Synchronized fun log(c: Context, x: String) { val a = events(c); a.put(JSONObject().put("t", System.currentTimeMillis()).put("x", x)); val k = JSONArray(); for (i in maxOf(0, a.length() - 150) until a.length()) k.put(a.get(i)); sp(c).edit().putString("ev", k.toString()).apply() }

    fun priceNow(): Double = NativeEngine.pmexPrice()
    private fun day(t: Long) = Instant.ofEpochMilli(t).atZone(ZoneId.of("Asia/Karachi")).toLocalDate().toString()
    private fun slToday(c: Context): Int { val a = trades(c); var n = 0; val d = day(System.currentTimeMillis()); for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optString("res") == "SL" && day(o.optLong("closeAt")) == d) n++ }; return n }
    private fun ev(p: Double, tpD: Double, slD: Double) = p * tpD - (1 - p) * slD

    /** a new app signal: {id, cat: scalp|intra|long|big, side, entry, sl, tp, p, validUntil, holdUntil, label} */
    fun signal(c: Context, s: JSONObject) {
        val st = settings(c); if (!st.getBoolean("on")) return
        val id = s.optString("id"); val seen = sp(c).getString("seen", "") ?: ""
        if (id.isEmpty() || seen.split('|').contains(id)) return
        sp(c).edit().putString("seen", (seen.split('|').takeLast(60) + id).joinToString("|")).apply()
        val name = "${s.optString("label", s.optString("cat"))} ${s.optString("side")} @ ${"%.2f".format(s.optDouble("entry"))}"
        fun skip(why: String) { log(c, "⏭ $name — $why") }
        if (!st.getBoolean("demo")) return skip("'Ye DEMO account hai' ka tick nahi")
        if (MgAccess.instance == null) return skip("Accessibility ijazat band")
        if (s.optBoolean("limit") || s.optString("cat") == "big") return skip("LIMIT order — bot sirf market order leta hai")
        val now = System.currentTimeMillis(); if (s.optLong("validUntil", now + 1) < now) return skip("entry ka waqt khatam")
        val e = s.optDouble("entry"); val sl = s.optDouble("sl"); val tp = s.optDouble("tp"); val d = if (s.optString("side") == "BUY") 1 else -1
        if (e.isNaN() || sl.isNaN() || tp.isNaN() || (e - sl) * d <= 0 || (tp - e) * d <= 0) return skip("SL/TP theek nahi")
        val px = priceNow(); if (!px.isNaN() && abs(px - e) > st.getDouble("drift")) return skip("price entry se \$${"%.1f".format(abs(px - e))} door")
        val maxSL = st.getInt("maxSL"); if (maxSL > 0 && slToday(c) >= maxSL) return skip("aaj $maxSL SL lag chuke — din ki had")
        val p = s.optDouble("p", 0.45); val newEv = ev(p, abs(tp - e), abs(e - sl))
        val cur = open(c)
        if (cur != null) {
            val cd = if (cur.optString("side") == "BUY") 1 else -1; val ref = if (px.isNaN()) cur.optDouble("entry") else px
            val curEv = ev(cur.optDouble("p", 0.45), maxOf(0.0, (cur.optDouble("tp") - ref) * cd), maxOf(0.0, (ref - cur.optDouble("sl")) * cd))
            val prio = st.getString("prio"); val prioWin = s.optString("cat") == prio && cur.optString("cat") != prio && newEv > 0
            if (!(prioWin || newEv > curEv + COST)) return skip("chalti trade behtar (bacha faida \$${"%.2f".format(curEv)} vs naya \$${"%.2f".format(newEv)})")
            log(c, "🔁 Switch: ${cur.optString("name")} band → $name (${if (prioWin) "priority" else "\$${"%.2f".format(newEv)} > \$${"%.2f".format(curEv)}"})")
            s.put("switchFrom", cur.optString("name"))
            MgAccess.instance?.enqueue(MgAccess.Job("close", cur.put("why", "switch")))
        }
        s.put("name", name).put("lot", st.getDouble("lot")).put("sym", st.getString("sym")).put("ev", newEv).put("drift", st.getDouble("drift"))
        MgAccess.instance?.enqueue(MgAccess.Job("open", s))
    }

    /** MgAccess callbacks */
    fun opened(c: Context, s: JSONObject, ticket: String, slSet: Boolean) {
        s.put("ticket", ticket).put("openAt", System.currentTimeMillis()).put("slSet", slSet); setOpen(c, s)
        log(c, "✅ Trade lagi: ${s.optString("name")} · SL ${"%.2f".format(s.optDouble("sl"))} TP ${"%.2f".format(s.optDouble("tp"))} · #$ticket")
        Notifier.post(c, "alert", "🤖 Bot trade: ${s.optString("side")} Gold", "${s.optString("name")}\nSL ${"%.2f".format(s.optDouble("sl"))} · TP ${"%.2f".format(s.optDouble("tp"))} · lot ${s.optDouble("lot")} · #$ticket", "bot")
    }
    fun failed(c: Context, s: JSONObject, what: String, why: String) {
        log(c, "⚠️ $what nakam: ${s.optString("name")} — $why")
        Notifier.post(c, "loud", "🤖 Bot ruk gaya", "$what nakam: ${s.optString("name")}\n$why\nMT5 khud check karein.", "bot")
    }
    fun closed(c: Context, res: String, exitPx: Double, why: String) {
        val o = open(c) ?: return; val d = if (o.optString("side") == "BUY") 1 else -1
        val px = if (exitPx.isNaN()) when (res) { "TP" -> o.optDouble("tp"); "SL" -> o.optDouble("sl"); else -> priceNow() } else exitPx
        val pnl = (px - o.optDouble("entry")) * d * o.optDouble("lot", 1.0)
        o.put("closeAt", System.currentTimeMillis()).put("res", res).put("exit", px).put("pnl", pnl).put("why", why); addTrade(c, o); setOpen(c, null)
        log(c, "${if (pnl >= 0) "🟢" else "🔴"} Band: ${o.optString("name")} · $res · ${if (pnl >= 0) "+" else ""}\$${"%.2f".format(pnl)} ($why)")
    }

    /** every ~20 s from the native pulse: watch the open trade (TP/SL crossed → check MT5, time over → close) */
    fun tick(c: Context) {
        val o = open(c) ?: return; val acc = MgAccess.instance ?: return; if (acc.busy()) return
        val px = priceNow(); val d = if (o.optString("side") == "BUY") 1 else -1; val now = System.currentTimeMillis()
        val hitTp = !px.isNaN() && (px - o.optDouble("tp")) * d >= -0.1; val hitSl = !px.isNaN() && (px - o.optDouble("sl")) * d <= 0.6
        val lastChk = o.optLong("chkAt", 0)
        if ((hitTp || hitSl) && now - lastChk > 60_000) { o.put("chkAt", now).put("hint", if (hitTp) "TP" else "SL"); setOpen(c, o); acc.enqueue(MgAccess.Job("check", o)) }
        else if (o.optLong("holdUntil", Long.MAX_VALUE) < now && now - lastChk > 120_000) { o.put("chkAt", now).put("why", "waqt khatam"); setOpen(c, o); acc.enqueue(MgAccess.Job("close", o)) }
        else if (now - lastChk > 15 * 60_000L) { o.put("chkAt", now); setOpen(c, o); acc.enqueue(MgAccess.Job("check", o)) }
    }
    fun stopAll(c: Context) { save(c, JSONObject().put("on", false)); open(c)?.let { MgAccess.instance?.enqueue(MgAccess.Job("close", it.put("why", "🛑 aap ne band kiya"))) } }
    fun state(c: Context): String = JSONObject().put("s", settings(c)).put("open", open(c) ?: JSONObject.NULL).put("trades", trades(c)).put("ev", events(c))
        .put("acc", MgAccess.instance != null).put("busy", MgAccess.instance?.busy() ?: false).put("px", priceNow().let { if (it.isNaN()) JSONObject.NULL else it }).toString()
}
