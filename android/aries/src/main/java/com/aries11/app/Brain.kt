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
 * V58: the truth about "is a position open" comes only from MT5's Trade page (margin line + trade rows):
 *  ⏳ doubt after sending → no new orders, loud alarm, re-check every 30 s; never "failed" without MT5 confirming;
 *  any MT5 position not ours → no new trade (✋ watch only); our unfinished one after a restart → adopted (♻️).
 *  Auto sessions (31 Dec test): SCALP not in Asia; each model × session auto-off when its live record goes bad.
 */
object Brain {
    private fun sp(c: Context) = Store.sp(c)
    const val VER = 64
    fun settings(c: Context): JSONObject { val p = sp(c); return JSONObject().put("on", p.getBoolean("on", false)).put("demo", p.getBoolean("demo", false))
        .put("lot", p.getFloat("lot", 1f).toDouble()).put("maxSL", p.getInt("maxSL", 5)).put("sym", p.getString("sym", "GO1OZ-"))
        .put("scalp", p.getBoolean("m_scalp", true)).put("burst", p.getBoolean("m_burst", true))
        .put("pkr", p.getFloat("pkr", 276f).toDouble()).put("dpOn", p.getBoolean("dpOn", false)).put("dp", p.getInt("dp", 1800)).put("eeOn", p.getBoolean("eeOn", false))
        .put("tgt", p.getInt("tgt", 15000)).put("tgtStop", p.getBoolean("tgtStop", false)).put("test", p.getInt("testOk", 0) >= VER).put("noMod", p.getBoolean("noMod", false))
        .put("r1", p.getBoolean("r1", false)).put("costPkr", p.getInt("costPkr", 500)) }
    fun save(c: Context, j: JSONObject) { val e = sp(c).edit()
        if (j.has("on")) { if (j.getBoolean("on") && sp(c).getInt("testOk", 0) < VER) { Store.log(c, "⛔ ON nahi — pehle 🧪 Test 3/3 pass karein (naya build)"); return }; e.putBoolean("on", j.getBoolean("on")) }
        if (j.has("demo")) e.putBoolean("demo", j.getBoolean("demo"))
        if (j.has("lot")) e.putFloat("lot", j.getDouble("lot").toFloat().coerceIn(0.01f, 10f)); if (j.has("maxSL")) e.putInt("maxSL", j.getInt("maxSL").coerceIn(0, 50))
        if (j.has("scalp")) e.putBoolean("m_scalp", j.getBoolean("scalp")); if (j.has("burst")) e.putBoolean("m_burst", j.getBoolean("burst"))
        if (j.has("dpOn")) e.putBoolean("dpOn", j.getBoolean("dpOn")); if (j.has("dp")) e.putInt("dp", j.getInt("dp").coerceIn(500, 10000))
        if (j.has("eeOn")) e.putBoolean("eeOn", j.getBoolean("eeOn")); if (j.has("tgt")) e.putInt("tgt", j.getInt("tgt").coerceIn(0, 500000))
        if (j.has("tgtStop")) e.putBoolean("tgtStop", j.getBoolean("tgtStop")); if (j.has("pkr")) e.putFloat("pkr", j.getDouble("pkr").toFloat().coerceIn(100f, 1000f))
        if (j.has("r1")) e.putBoolean("r1", j.getBoolean("r1")); if (j.has("costPkr")) e.putInt("costPkr", j.getInt("costPkr").coerceIn(0, 5000))
        if (j.optBoolean("sessReset")) for (m in listOf("SCALP", "BURST")) for (s in listOf("ASIA", "LONDON", "NY")) e.remove("off_${m}_$s")
        e.apply()
        if (j.has("on")) Store.log(c, if (j.getBoolean("on")) "▶ Aries11 ON" else "⏹ Aries11 OFF")
        if (j.has("r1")) Store.log(c, if (j.getBoolean("r1")) "🔶 R1 ON — research: tested signal pehle, warna R1 zyada se zyada trades (DEMO)" else "🔶 R1 OFF — sirf tested models") }
    fun open(c: Context): JSONObject? = sp(c).getString("open", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    fun setOpen(c: Context, o: JSONObject?) { sp(c).edit().putString("open", o?.toString()).apply() }
    private fun list(c: Context) = Store.arr(c, "trades").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private fun slToday(c: Context): Int { val d = T.day(System.currentTimeMillis()); return list(c).count { it.optDouble("pnl") < 0 && T.day(it.optLong("closeAt")) == d && it.optString("model") != "TEST" && !Rules.isR1(it.optString("model")) } }
    private fun pkr(c: Context) = sp(c).getFloat("pkr", 276f).toDouble()
    fun todayPkr(c: Context): Double { val d = T.day(System.currentTimeMillis()); return list(c).filter { T.day(it.optLong("closeAt")) == d && it.optString("model") != "TEST" }.sumOf { it.optDouble("pnl") } * pkr(c) }
    private fun sessOff(c: Context, model: String, sess: String) = sp(c).getBoolean("off_${model}_$sess", false)

    fun signal(c: Context, s: JSONObject) {
        val st = settings(c); val m = s.getString("model"); val r1 = Rules.isR1(m)
        val name = "${when (m) { "SCALP" -> "🟣"; "R1", "R1B" -> "🔶"; else -> "🧪" }} ${when (m) { "R1B" -> "R1-Burst"; "R15" -> "R1-15m"; else -> m }} ${s.getString("side")} @ ${T.f(s.getDouble("entry"))}"
        val sess = Rules.sess(System.currentTimeMillis()); s.put("sess", sess)
        fun skip(why: String) { Store.log(c, "⏭ $name — $why") }
        Notif.post(c, false, "Aries11 signal: $name", s.optString("why"))
        if (!Auth.ok(c)) return skip("login nahi")
        if (!st.getBoolean("on")) return skip("Aries11 OFF")
        if (!st.getBoolean("demo")) return skip("DEMO ka tick nahi")
        if (!st.getBoolean("test")) return skip("naye build ka 🧪 Test 3/3 abhi pass nahi")
        val h = Hands.inst ?: return skip("Accessibility ijazat band")
        if (r1 && !st.getBoolean("r1")) return skip("🔶 R1 band")
        if (m == "BURST" && st.getBoolean("r1")) return skip("🔶 R1 ON — Burst R1 ke andar alag hisaab mein")
        if (!r1 && !st.getBoolean(if (m == "SCALP") "scalp" else "burst")) return skip("ye model band hai")
        if (!r1 && sessOff(c, m, sess)) return skip("$sess mein ye model live record ki wajah se band")
        val mx = st.getInt("maxSL"); if (!r1 && mx > 0 && slToday(c) >= mx) return skip("aaj $mx nuksaan wali trade ho chuki — din ki had")
        if (!r1 && st.getBoolean("tgtStop") && st.getInt("tgt") > 0 && todayPkr(c) >= st.getInt("tgt")) return skip("🎯 aaj ka target poora — aap ki setting: ruk jao")
        val pm = Engine.pmex(); if (!pm.isNaN() && abs(pm - s.getDouble("entry")) > 2) return skip("price \$${"%.1f".format(abs(pm - s.getDouble("entry")))} hil gayi")
        if (h.queued("open")) return skip("pichla order abhi qatar mein")
        val cur = open(c)
        if (cur != null) {
            if (cur.optBoolean("doubt")) return skip("⏳ pichle order ki tasdeeq baqi — naya order band")
            if (cur.optString("model") == "EXTERNAL") return skip("✋ MT5 mein pehle se ek position khuli hai — nayi nahi")
            if (cur.optString("model") == "TEST") return skip("🧪 test chal raha hai")
            val curR1 = Rules.isR1(cur.optString("model"))
            if (r1 && !curR1) return skip("tested trade (${cur.optString("name")}) chal rahi — R1 intezar karega")
            if (!r1 && curR1) { Store.log(c, "🔁 Tested signal ko tarjeeh — ${cur.optString("name")} (R1) band karke $name"); closeNow(c, cur, "tested signal aaya", "tested: ${s.optString("why")}") }
            else { if (cur.getInt("d") == s.getInt("d")) return skip("usi taraf trade pehle se chal rahi")
            Store.log(c, "🔁 Ulta tested signal — ${cur.optString("name")} band karke $name"); closeNow(c, cur, "ulta signal", "naya ulta signal: ${s.optString("why")}") } }
        val d = s.getInt("d"); val e = s.getDouble("entry"); val sl = s.getDouble("sl"); val tpD = Rules.tpOf(m)
        s.put("name", name).put("lot", st.getDouble("lot")).put("sym", st.getString("sym")).put("slD", sl).put("tpD", tpD)
            .put("slPx", e - d * sl).put("tpPx", e + d * tpD).put("sigAt", System.currentTimeMillis())
        h.enqueue("open", s)
    }

    /** closing decision: remember what the bot saw and the price at that moment (for slippage / speed in the export) */
    private fun closeNow(c: Context, o: JSONObject, why: String, snap: String) { val now = System.currentTimeMillis()
        o.put("why", why).put("dec", snap).put("decAt", now).put("decPx", Engine.pmex().let { if (it.isNaN()) JSONObject.NULL else it })
        if (open(c)?.optString("id") == o.optString("id")) setOpen(c, o); Hands.inst?.enqueue("close", o) }

    // ---------- from Hands ----------
    fun sending(c: Context, s: JSONObject) { sp(c).edit().putString("sent", JSONObject(s.toString()).put("sentAt", System.currentTimeMillis()).toString()).apply() }
    private fun sent(c: Context): JSONObject? = sp(c).getString("sent", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    fun opened(c: Context, s: JSONObject, ticket: String, fill: Double, slPx: Double, tpPx: Double, a: Hands.Acct, note: String) {
        val now = System.currentTimeMillis(); if (!Engine.px.isNaN() && now - Engine.pxAt < 30_000 && s.optString("model") != "EXTERNAL") { val sp0 = if (Engine.spread.isNaN()) 0.5 else Engine.spread
            Engine.offF = fill - Engine.px - (if (s.optInt("d") > 0) sp0 else 0.0); Engine.offFAt = now; Cloud.maybePush(c, Engine.offF, Engine.spread) }   // BUY fills at the ask
        s.put("ticket", ticket).put("fill", fill).put("curSl", slPx).put("tpPx", tpPx).put("openAt", now).put("best", 0.0).put("worst", 0.0).put("ext", false).put("be", false)
            .put("modAt", now).put("chkAt", now).put("doubt", false).put("margin", a.margin).put("note", note)
        if (!a.bal.isNaN() && a.bal > 0) { s.put("bal", a.bal); sp(c).edit().putFloat("bal", a.bal.toFloat()).apply() }
        s.put("fillSec", (now - s.optLong("sigAt", now)) / 1000); setOpen(c, s)
        Store.log(c, "✅ Lagi (MT5 Trade page par tasdeeq): ${s.optString("name")} · fill ${T.f(fill)} · SL ${T.f(slPx)} · TP ${T.f(tpPx)}${if (ticket.isNotEmpty()) " · #$ticket" else " · ticket nahi parha"}${if (note.isNotEmpty()) " · ⚠ $note" else ""}")
        Notif.post(c, note.isNotEmpty(), "✅ Aries11: ${s.getString("side")} lagi @ ${T.f(fill)}", "${s.optString("name")}\nSL ${T.f(slPx)} · TP ${T.f(tpPx)} · lot ${s.optDouble("lot")}${if (note.isNotEmpty()) "\n⚠ $note" else ""}")
    }
    fun doubt(c: Context, s: JSONObject, why: String) { val now = System.currentTimeMillis()
        s.put("doubt", true).put("ticket", "").put("fill", s.optDouble("entry")).put("curSl", s.optDouble("slPx")).put("openAt", now).put("best", 0.0).put("worst", 0.0)
            .put("modAt", now).put("chkAt", now).put("vChk", now).put("vFail", 0).put("doubtWhy", why); setOpen(c, s)
        Store.log(c, "⏳ Tasdeeq baqi: ${s.optString("name")} — $why. Naye order BAND; har 30 s MT5 Trade page check.")
        Notif.post(c, true, "⏳ Aries11: order ki tasdeeq baqi", "${s.optString("name")}\n$why\nNaye order band. Har 30 second MT5 check ho raha hai — MT5 khud bhi dekh lein.") }
    fun confirmed(c: Context, p: Hands.Pos?, a: Hands.Acct) { val o = open(c) ?: return foundOpen(c, p, a, "check")
        if (!o.optBoolean("doubt")) { if (p != null && o.optString("ticket").isEmpty()) { o.put("ticket", p.ticket); setOpen(c, o) }; return }
        val d = o.getInt("d"); val pm = Engine.pmex(); val lot = o.optDouble("lot", 1.0)
        if (p != null && p.d != 0 && p.d != d) { Store.log(c, "⚠ MT5 ki position ulti taraf (${if (p.d > 0) "Buy" else "Sell"}) — Aries ki nahi, haath nahi lagayega"); setOpen(c, null); return foundOpen(c, p, a, "check") }
        val fill = if (p != null && !p.pkr.isNaN() && !pm.isNaN()) pm - d * p.pkr / (pkr(c) * lot) else o.optDouble("entry")
        o.put("doubt", false).put("ticket", p?.ticket ?: "").put("fill", fill).put("margin", a.margin).put("note", "tasdeeq der se hui — fill andaza (P/L se)"); setOpen(c, o)
        Store.log(c, "✅ Tasdeeq ho gayi: MT5 mein ${o.optString("name")} khuli hai (margin ${a.margin.toInt()}${if (p != null) ", #${p.ticket}" else ""}) — ab Aries11 sambhal raha hai")
        Notif.post(c, true, "✅ Aries11: trade MT5 mein mil gayi", "${o.optString("name")} — ab bot sambhal raha hai.") }
    fun verifyEmpty(c: Context, a: Hands.Acct) { val o = open(c) ?: return; if (!o.optBoolean("doubt")) return
        val n = o.optInt("vFail") + 1; o.put("vFail", n).put("vChk", System.currentTimeMillis())
        if (n < 3) { setOpen(c, o); Store.log(c, "⏳ Check $n/3: MT5 Trade page par position nahi (margin line nahi)"); return }
        setOpen(c, null); Store.log(c, "✔ MT5 ne 3 baar tasdeeq ki: koi position nahi — ${o.optString("name")} nahi laga. Naye order phir chalu.")
        Notif.post(c, false, "✔ Aries11: order nahi laga (MT5 tasdeeq)", "${o.optString("name")} — Trade page 3 baar khaali.")
        retry(c, o, "MT5 ne tasdeeq ki ke pehla order nahi laga") }
    /** V60: one more try for the same signal — only after MT5 confirmed nothing is open, signal ≤ 5 min old, price still within $2 */
    private fun retry(c: Context, s0: JSONObject, why: String) { val s = JSONObject(s0.toString()); val now = System.currentTimeMillis()
        if (s.optString("model") == "TEST" || s.optInt("retry") >= 1) return
        val age = now - s.optLong("sigAt", 0); val pm = Engine.pmex()
        if (age > 5 * 60_000L) { Store.log(c, "↩ Dobara nahi: signal ${age / 60000} min purana"); return }
        if (pm.isNaN() || abs(pm - s.optDouble("entry")) > 2) { Store.log(c, "↩ Dobara nahi: price \$2 se zyada hil gayi"); return }
        if (!settings(c).getBoolean("on") || open(c) != null) return
        for (k in listOf("doubt", "ticket", "fill", "curSl", "openAt", "best", "worst", "modAt", "chkAt", "vChk", "vFail", "doubtWhy")) s.remove(k)
        s.put("retry", 1).put("id", s.optString("id") + ":r"); Store.log(c, "🔁 Dobara order: ${s.optString("name")} ($why)")
        Hands.inst?.enqueue("open", s) }
    /** an MT5 position exists that Aries is not managing yet */
    fun foundOpen(c: Context, p: Hands.Pos?, a: Hands.Acct, where: String) { val o = open(c); val now = System.currentTimeMillis()
        if (o != null && o.optBoolean("doubt")) return confirmed(c, p, a)
        if (o != null) { if (o.optString("model") != "EXTERNAL") Store.log(c, "⏭ MT5 mein trade ab bhi khuli — nayi nahi ($where)"); return }
        val sn = sent(c); val pm = Engine.pmex()
        if (sn != null && now - sn.optLong("sentAt") < 12 * 3600_000L && (p == null || p.d == 0 || p.d == sn.getInt("d")) && sn.optString("model") != "TEST") {
            val d = sn.getInt("d"); val lot = sn.optDouble("lot", 1.0)
            val fill = if (p != null && !p.pkr.isNaN() && !pm.isNaN()) pm - d * p.pkr / (pkr(c) * lot) else sn.optDouble("entry")
            sn.put("ticket", p?.ticket ?: "").put("fill", fill).put("curSl", sn.optDouble("slPx")).put("openAt", sn.optLong("sentAt")).put("best", max(0.0, if (pm.isNaN()) 0.0 else (pm - fill) * d)).put("worst", 0.0)
                .put("ext", false).put("be", false).put("modAt", now).put("chkAt", now).put("doubt", false).put("adopted", true).put("margin", a.margin).put("note", "app dobara chali — khud pehchani, fill andaza")
            setOpen(c, sn); sp(c).edit().remove("sent").apply()
            Store.log(c, "♻️ MT5 mein Aries ki khuli trade pehchani: ${sn.optString("name")} — ab sambhal raha hai (SL/waqt/news)")
            Notif.post(c, true, "♻️ Aries11: khuli trade pehchani", "${sn.optString("name")} — ab bot sambhal raha hai."); return }
        val x = JSONObject().put("id", "EXT:$now").put("model", "EXTERNAL").put("name", "✋ MT5 ki apni trade${if (p != null && p.d != 0) " (${if (p.d > 0) "Buy" else "Sell"} ${p.vol})" else ""}")
            .put("d", p?.d ?: 0).put("ticket", p?.ticket ?: "").put("openAt", now).put("lot", p?.vol ?: 0.0)
        setOpen(c, x); Store.log(c, "✋ MT5 mein pehle se position khuli (${x.optString("name")}, margin ${a.margin.toInt()}) — Aries11 nayi trade nahi lagayega aur is ko haath nahi lagayega")
        Notif.post(c, true, "✋ Aries11: MT5 mein pehle se position", "Jab tak ye band nahi hoti, bot nayi trade nahi lagayega.") }
    fun scanEmpty(c: Context) { val o = open(c) ?: return; if (o.optString("model") == "EXTERNAL") { setOpen(c, null); Store.log(c, "✋ MT5 wali apni trade band ho gayi — bot phir tayyar") } }
    fun notSent(c: Context, s: JSONObject, why: String) { Store.log(c, "⚠️ Order NAHI bheja (BUY/SELL dabane se pehle ruka): ${s.optString("name")} — $why")
        Notif.post(c, true, "⚠️ Aries11: order nahi bheja", "${s.optString("name")}\n$why")
        if (!why.contains("hil gayi") && !why.contains("lot")) retry(c, s, "pehli koshish button dabane se pehle ruki") }
    fun rejected(c: Context, s: JSONObject, why: String) { sp(c).edit().remove("sent").apply(); Store.log(c, "❌ ${s.optString("name")} — $why")
        Notif.post(c, true, "❌ Aries11: MT5 ne order mana kiya", "${s.optString("name")}\n$why") }
    fun moved(c: Context, newSl: Double) { val o = open(c) ?: return; o.put("curSl", newSl).put("modAt", System.currentTimeMillis()); setOpen(c, o); Store.log(c, "↗ SL khiska: ${T.f(newSl)} (${o.optString("name")})") }
    fun failed(c: Context, s: JSONObject, what: String, why: String) { Store.log(c, "⚠️ $what nahi ho saka: ${s.optString("name")} — $why (MT5 Trade page dekhein)"); Notif.post(c, true, "⚠️ Aries11: $what nahi hua", "${s.optString("name")}\n$why\nMT5 khud check karein.") }
    fun closedByMt5(c: Context, why: String, balAfter: Double = Double.NaN) { val o = open(c) ?: return
        when { o.optString("model") == "EXTERNAL" -> return scanEmpty(c); o.optBoolean("doubt") -> return }
        val d = o.getInt("d"); val pm = Engine.pmex(); val res = if (!pm.isNaN() && (pm - o.optDouble("tpPx")) * d >= -0.5) "TP" else "SL"
        closed(c, res, Double.NaN, why.ifEmpty { if (res == "TP") "MT5 ne TP par band ki" else "MT5 ne band ki (SL ${T.f(o.optDouble("curSl"))} / ya haath se)" }, false, balAfter) }
    fun closed(c: Context, res: String, exitPx: Double, why: String, real: Boolean = false, balAfter: Double = Double.NaN) {
        val o = open(c) ?: return; val d = o.getInt("d"); val fill = o.optDouble("fill", o.optDouble("entry")); val now = System.currentTimeMillis(); val lot = o.optDouble("lot", 1.0)
        // V59: real result from MT5's balance (before the order → after the close) when both are known
        val b0 = o.optDouble("bal", Double.NaN); val balOk = !b0.isNaN() && !balAfter.isNaN() && b0 > 1000 && abs(balAfter - b0) < 0.2 * b0
        var px = if (!exitPx.isNaN()) exitPx else if (res == "SL") o.optDouble("curSl") else if (res == "TP") o.optDouble("tpPx") else Engine.pmex().let { if (it.isNaN()) fill else it }
        var pnl = (px - fill) * d * lot
        if (balOk) { pnl = (balAfter - b0) / pkr(c); if (exitPx.isNaN()) px = fill + d * pnl / lot; o.put("balAfter", balAfter).put("pnlFromBalance", true); sp(c).edit().putFloat("bal", balAfter.toFloat()).apply() }
        o.put("closeAt", now).put("exit", px).put("exitReal", real).put("pnl", pnl).put("pkr", pnl * pkr(c)).put("res", res).put("why", why)
        if (real && o.has("decPx") && !o.isNull("decPx")) o.put("slip", (px - o.getDouble("decPx")) * d).put("closeSec", (now - o.optLong("decAt", now)) / 1000)
        Store.push(c, "trades", o, 400); setOpen(c, null); if (o.optString("model") != "TEST") sp(c).edit().remove("sent").apply()
        val pk = pnl * pkr(c)
        Store.log(c, "${if (pnl >= 0) "🟢" else "🔴"} Band: ${o.optString("name")} · ${if (pnl >= 0) "+" else ""}\$${"%.2f".format(pnl)} (${"%,.0f".format(pk)} PKR) · $why${if (o.has("slip")) " · ${o.optLong("closeSec")} s · slippage \$${"%.2f".format(o.optDouble("slip"))}" else ""}")
        Notif.post(c, false, "${if (pnl >= 0) "🟢" else "🔴"} Aries11 band: ${"%,.0f".format(pk)} PKR", "${o.optString("name")} · $why")
        if (o.optString("model") == "TEST") return
        decay(c, o.optString("model")); decaySess(c, o.optString("model"), o.optString("sess"))
        val st = settings(c); val tg = st.getInt("tgt"); val day = T.day(now)
        if (tg > 0 && todayPkr(c) >= tg && sp(c).getString("tgtDay", "") != day) { sp(c).edit().putString("tgtDay", day).apply()
            Store.log(c, "🎯 Aaj ka target ${"%,d".format(tg)} PKR poora (${"%,.0f".format(todayPkr(c))})${if (st.getBoolean("tgtStop")) " — setting: aaj nayi trade nahi" else " — setting: bot chalta rahega"}")
            Notif.post(c, true, "🎯 Aries11: aaj ka target poora", "${"%,.0f".format(todayPkr(c))} PKR · ${if (st.getBoolean("tgtStop")) "aaj nayi trade nahi" else "bot chalta rahega"}") }
    }
    /** model watchdog: last 15 live trades losing (< −$15 total and < 40 % wins) → switch that model off */
    private fun decay(c: Context, model: String) { if (Rules.isR1(model)) return; val L = list(c).filter { it.optString("model") == model }.takeLast(15)
        if (L.size < 15) return; val sum = L.sumOf { it.optDouble("pnl") }; val w = L.count { it.optDouble("pnl") > 0 }
        if (sum < -15 && w < 6) { save(c, JSONObject().put(if (model == "SCALP") "scalp" else "burst", false)); Store.log(c, "🛑 $model khud band — aakhri 15 trade: ${"%.0f".format(sum)}\$, jeet $w/15")
            Notif.post(c, true, "🛑 Aries11: $model band", "Aakhri 15 live trade ghaate mein (\$${"%.0f".format(sum)}, jeet $w/15). Test se bohat neeche — model khud band kiya.") } }
    /** V58 Auto: model × session watchdog — last 12 live trades in that session < −$12 and < 40 % wins → off in that session only */
    private fun decaySess(c: Context, model: String, sess: String) { if (sess.isEmpty() || Rules.isR1(model)) return
        val L = list(c).filter { it.optString("model") == model && it.optString("sess") == sess }.takeLast(12); if (L.size < 12) return
        val sum = L.sumOf { it.optDouble("pnl") }; val w = L.count { it.optDouble("pnl") > 0 }
        if (sum < -12 && w < 5) { sp(c).edit().putBoolean("off_${model}_$sess", true).apply(); Store.log(c, "🛑 $model sirf $sess mein band — aakhri 12: ${"%.0f".format(sum)}\$, jeet $w/12")
            Notif.post(c, true, "🛑 Aries11: $model $sess mein band", "Is session ka live record kharab. Baqi sessions mein chalta rahega.") } }

    private var lastScan = 0L
    /** every 20 s (and every 3 s while a trade is open): manage the open trade */
    fun tick(c: Context) {
        val h = Hands.inst ?: return; val now = System.currentTimeMillis(); val o = open(c)
        if (o == null) { if (settings(c).getBoolean("on") && Auth.ok(c) && !h.busy() && now - lastScan > 10 * 60_000L) { lastScan = now; h.enqueue("scan", JSONObject().put("id", "scan")) }; return }
        if (h.busy()) return
        if (o.optBoolean("doubt")) { if (now - o.optLong("vChk") >= 30_000L) { o.put("vChk", now); setOpen(c, o); h.enqueue("verify", JSONObject().put("id", "verify")) }; return }
        if (o.optString("model") == "EXTERNAL") { if (now - lastScan > 2 * 60_000L) { lastScan = now; h.enqueue("scan", JSONObject().put("id", "scan")) }; return }
        if (o.optString("model") == "TEST") { if (now - o.optLong("chkAt") > 30_000L) { o.put("chkAt", now); setOpen(c, o); h.enqueue("check", o) }; return }
        val pm = Engine.pmex(); if (pm.isNaN()) return
        val st = settings(c); val d = o.getInt("d"); val fill = o.getDouble("fill"); val slD = o.getDouble("slD"); val lot = o.optDouble("lot", 1.0)
        var best = max(o.optDouble("best", 0.0), (pm - fill) * d); o.put("best", best); o.put("worst", minOf(o.optDouble("worst", 0.0), (pm - fill) * d))
        val cur = o.getDouble("curSl"); val scalp = o.getString("model") == "SCALP"
        if (scalp && !o.optBoolean("ext") && best >= 15) { o.put("ext", true); Store.log(c, "🎯 +\$15 pahuncha — trade band nahi, faida lock (${o.optString("name")})") }
        if (!scalp && !o.optBoolean("be") && best >= 0.6 * slD) o.put("be", true)
        val strong = Engine.sl21 * d > 0.35 * Engine.atr5 && (Engine.tbr - 0.5) * d > 0
        var target = Rules.stopTarget(o.getString("model"), d, fill, slD, cur, best, Engine.atr5, Engine.atr15, strong)
        // Hissa 2 (optional, default OFF — tested worse than the normal exit): decision point in PKR
        val snap = "5m EMA21 dhalwan ${"%.2f".format(Engine.sl21 * d)} (had ${"%.2f".format(0.35 * Engine.atr5)}) · taker flow ${"%.0f".format(Engine.tbr * 100)}% buyers · ADX ${"%.0f".format(Engine.adx15)} · best +\$${"%.2f".format(best)}"
        if (st.getBoolean("dpOn") && !o.optBoolean("dpDone") && best * lot * pkr(c) >= st.getInt("dp")) { o.put("dpDone", true).put("dpBest", best)
            val hold = Engine.sl21 * d > 0.35 * Engine.atr5 && (Engine.tbr - 0.5) * d > 0
            o.put("dpDec", (if (hold) "HOLD: " else "CLOSE: ") + snap); Store.log(c, "⚖️ Faisle ka point (${st.getInt("dp")} PKR): ${if (hold) "HOLD — 60% faida lock + trailing" else "CLOSE"} · $snap")
            if (hold) o.put("dpHold", true) else { setOpen(c, o); return closeNow(c, o, "faisle ka point: analysis ne hold nahi kaha", snap) } }
        if (o.optBoolean("dpHold")) { val lock = fill + d * 0.6 * o.optDouble("dpBest"); val trail = fill + d * (best - max(2.0, Engine.atr5))
            for (x in listOf(lock, trail)) if ((x - target) * d > 0) target = x }
        setOpen(c, o)
        val age = now - o.getLong("openAt"); val news = Engine.newsBlock(now, 5 * 60_000L, 0)
        val eeHit = st.getBoolean("eeOn") && (pm - fill) * d < 0 && Engine.c5t > o.getLong("openAt") && Engine.c5t != o.optLong("eeK") && (Engine.c5 - Engine.e21v) * d < 0
        if (st.getBoolean("eeOn")) { o.put("eeK", Engine.c5t); setOpen(c, o) }
        when {
            (pm - cur) * d <= 0.2 || (pm - o.getDouble("tpPx")) * d >= 0 -> if (now - o.optLong("chkAt") > 20_000L) { o.put("chkAt", now); setOpen(c, o); h.enqueue("check", o) }
            news != null -> closeNow(c, o, "news aa rahi: $news", snap)
            (o.getString("model") == "R1" || o.getString("model") == "R15") && (target - cur) * d > 0 && (pm - target) * d <= 0.3 -> closeNow(c, o, "R1: price lock level (${T.f(target)}) tak wapas — faida bachane ke liye band", snap)
            eeHit -> closeNow(c, o, "ghalat trade: 5m close EMA21 ke ulti taraf aur nuksaan mein", snap)
            age > Rules.maxHoldMs(o.getString("model"), o.optBoolean("ext")) -> closeNow(c, o, "waqt khatam", snap)
            (target - cur) * d >= 1.0 && now - o.optLong("modAt") >= 60_000L && !sp(c).getBoolean("noMod", false) -> h.enqueue("modify", JSONObject(o.toString()).put("newSl", target))
            now - o.optLong("chkAt") > 10 * 60_000L -> { o.put("chkAt", now); setOpen(c, o); h.enqueue("check", o) }
        }
    }
    /** 🧪 hands test on DEMO: BUY 1 order with SL/TP → move SL $1 → close. Every step logged; 3/3 unlocks ON for this build. */
    fun testCycle(c: Context): String { if (!Auth.ok(c)) return "Pehle login"; if (!settings(c).getBoolean("demo")) return "Pehle DEMO ka tick"; if (Hands.inst == null) return "Accessibility ijazat band"
        if (open(c) != null) return "Pehle chalti / ✋ / ⏳ trade khatam ho"; val pm = Engine.pmex(); if (pm.isNaN()) return "Price abhi nahi mili — 1 min baad"
        val st = settings(c); val s = JSONObject().put("id", "TEST:${System.currentTimeMillis()}").put("model", "TEST").put("side", "BUY").put("d", 1).put("entry", pm).put("why", "Hands test")
            .put("name", "🧪 TEST BUY @ ${T.f(pm)}").put("lot", st.getDouble("lot")).put("sym", st.getString("sym")).put("slD", 10.0).put("tpD", 30.0).put("slPx", pm - 10).put("tpPx", pm + 30).put("sigAt", System.currentTimeMillis())
        Store.log(c, "🧪 Test shuru: BUY → Trade page tasdeeq → SL khiskana → band"); Hands.inst?.enqueue("test", s); return "Test shuru — MT5 khulega, haath mat lagayein" }
    /** V62: order + close passing is enough to trade (MT5 holds the SL/TP); if only "SL khiskana" failed, trailing stays off (noMod) */
    fun testDone(c: Context, ok: Boolean, modOk: Boolean = true) { sp(c).edit().putInt("testOk", if (ok) VER else 0).putBoolean("noMod", ok && !modOk).apply()
        Store.log(c, if (ok && modOk) "🧪 TEST 3/3 KAMYAB — ab ▶ ON kar sakte hain" else if (ok) "🧪 Test 2/3: order ✅ band ✅, SL khiskana ❌ — ON ho sakta hai, magar SL trailing band rahegi (MT5 ka SL/TP aur waqt/news exit chalenge). Export bhejein." else "🧪 Test poora nahi — ON band rahega. Log dekhein / MT5 check karein.")
        Notif.post(c, !ok, if (ok) "🧪 Aries11 test kamyab" else "🧪 Aries11 test nakam", if (ok) "3/3 — ab ON kar sakte hain." else "Log dekhein; MT5 mein koi trade khuli ho to khud band karein.") }
    fun stopAll(c: Context) { sp(c).edit().putBoolean("on", false).apply(); Store.log(c, "⏹ Aries11 OFF (🛑)"); open(c)?.let { if (it.optString("model") != "EXTERNAL" && !it.optBoolean("doubt")) closeNow(c, it, "🛑 aap ne band kiya", "") } }

    fun state(c: Context): String { val today = T.day(System.currentTimeMillis()); val pk = pkr(c)
        val L = list(c).filter { it.optString("model") != "TEST" }
        fun rec(f: (JSONObject) -> Boolean): JSONObject { val x = L.filter(f); val lot = x.sumOf { it.optDouble("lot", 1.0) }
            return JSONObject().put("n", x.size).put("w", x.count { it.optDouble("pnl") > 0 }).put("pnl", x.sumOf { it.optDouble("pnl") }).put("pkr", x.sumOf { it.optDouble("pnl") } * pk).put("cost", lot * sp(c).getInt("costPkr", 500)) }
        val ss = JSONObject(); for (m in listOf("SCALP", "BURST")) for (s in listOf("ASIA", "LONDON", "NY"))
            ss.put("${m}_$s", rec { it.optString("model") == m && it.optString("sess") == s }.put("off", sessOff(c, m, s)).put("rule", Rules.allowed(m, s)))
        val o = open(c); val pm = Engine.pmex()
        return JSONObject().put("s", settings(c)).put("ctx", Engine.ctx).put("open", o ?: JSONObject.NULL).put("pm", if (pm.isNaN()) JSONObject.NULL else pm)
            .put("today", rec { T.day(it.optLong("closeAt")) == today }).put("all", rec { true }).put("sc", rec { it.optString("model") == "SCALP" }).put("bu", rec { it.optString("model") == "BURST" })
            .put("r1", rec { it.optString("model") == "R1" }).put("r1b", rec { it.optString("model") == "R1B" }).put("r15", rec { it.optString("model") == "R15" }).put("core", rec { !Rules.isR1(it.optString("model")) })
            .put("sess", ss).put("nowSess", Rules.sess(System.currentTimeMillis())).put("todayPkr", todayPkr(c)).put("ver", VER)
            .put("trades", JSONArray(L.takeLast(20).reversed())).put("log", Store.arr(c, "log").let { lg -> JSONArray((0 until lg.length()).map { lg.get(it) }.takeLast(40).reversed()) })
            .put("auth", Auth.ok(c)).put("email", Auth.email(c)).put("keepOn", sp(c).getBoolean("keepOn", true)).put("acc", Hands.inst != null).put("busy", Hands.inst?.busy() ?: false).toString() }
}
