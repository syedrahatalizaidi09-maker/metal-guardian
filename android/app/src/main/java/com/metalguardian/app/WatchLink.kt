package com.metalguardian.app

import android.content.Context
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

/**
 * Sends BUY/SELL signals (and the short status line) to the Metal Guardian watch app on the
 * Galaxy Watch. Nothing is sent if no watch with the app is connected.
 */
object WatchLink {
    @Volatile var watchApp = false; private set
    @Volatile private var nodes: List<String> = emptyList()
    @Volatile private var checkedAt = 0L
    @Volatile private var statusAt = 0L

    private fun refresh(ctx: Context, then: (() -> Unit)? = null) {
        try {
            Wearable.getCapabilityClient(ctx).getCapability("mg_watch", CapabilityClient.FILTER_REACHABLE)
                .addOnSuccessListener { info ->
                    nodes = info.nodes.map { it.id }; watchApp = nodes.isNotEmpty(); checkedAt = System.currentTimeMillis(); then?.invoke()
                }
                .addOnFailureListener { watchApp = false; nodes = emptyList(); checkedAt = System.currentTimeMillis() }
        } catch (_: Throwable) { }
    }

    fun init(ctx: Context) = refresh(ctx.applicationContext)

    private fun send(ctx: Context, path: String, data: String) {
        val app = ctx.applicationContext
        val go = { for (n in nodes) try { Wearable.getMessageClient(app).sendMessage(n, path, data.toByteArray(Charsets.UTF_8)) } catch (_: Throwable) { } }
        if (System.currentTimeMillis() - checkedAt > 5 * 60_000 || nodes.isEmpty()) refresh(app, go) else go()
    }

    private fun num(re: String, s: String): String = Regex(re, RegexOption.IGNORE_CASE).find(s)?.groupValues?.get(1)?.trimEnd('.', ',') ?: ""

    /** Called for every trade signal / trade-monitor alert the phone shows. */
    fun signal(ctx: Context, title: String, body: String, tag: String) {
        val all = "$title\n$body"
        val side = when {
            Regex("\\bSELL\\b|▼", RegexOption.IGNORE_CASE).containsMatchIn(title) -> "SELL"
            Regex("\\bBUY\\b|▲", RegexOption.IGNORE_CASE).containsMatchIn(title) -> "BUY"
            Regex("\\bSELL\\b").containsMatchIn(body) -> "SELL"
            else -> "BUY"
        }
        val o = JSONObject()
            .put("side", side).put("title", title.take(120)).put("body", body.take(600))
            .put("entry", num("entry[^0-9]{0,12}([0-9][0-9,]*\\.?[0-9]*)", all))
            .put("sl", num("\\b(?:SL|stop(?:-loss)?)[^0-9]{0,6}([0-9][0-9,]*\\.?[0-9]*)", all))
            .put("tp1", num("\\b(?:TP1|T1|TP)[^0-9]{0,6}([0-9][0-9,]*\\.?[0-9]*)", all))
            .put("tp2", num("\\b(?:TP2|T2)[^0-9]{0,6}([0-9][0-9,]*\\.?[0-9]*)", all))
            .put("pct", num("([0-9]{2})\\s*%", all))
            .put("kind", if (tag == "mytrade") "trade" else "signal")
            .put("t", System.currentTimeMillis())
        send(ctx, "/mg/signal", o.toString())
    }

    /** V31: any other important alert (news, big move, session …) → normal watch notification */
    fun note(ctx: Context, title: String, body: String, loud: Boolean) {
        send(ctx, "/mg/note", JSONObject().put("title", title.take(120)).put("body", body.take(600)).put("loud", loud).toString())
    }

    /** The phone's status line (price, market state, open trade) – at most every 30 s. */
    fun status(ctx: Context, text: String) {
        val now = System.currentTimeMillis()
        if (now - statusAt < 30_000) return
        statusAt = now
        if (!watchApp && now - checkedAt < 5 * 60_000) return
        send(ctx, "/mg/status", text.take(160))
    }
}
