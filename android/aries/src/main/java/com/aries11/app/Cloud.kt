package com.aries11.app

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs

/** V60: MT5's own price → PMEX offset (bid − Binance) → Metal Guardian through the same Firebase account
 *  (Firestore users/{uid}/kv/pmex, the key Metal Guardian already syncs). Max once per hour and only when it moved ≥ $0.30,
 *  because Metal Guardian reloads its page when this key changes. */
object Cloud {
    private const val KEY = "AIzaSyC1-EUWJTLnsL3xARoRquNDclIg62xr0hg"
    private const val DOC = "https://firestore.googleapis.com/v1/projects/metal-guardian/databases/(default)/documents/users/"
    @Volatile private var busy = false
    fun maybePush(c: Context, off: Double, spread: Double) { val p = Store.sp(c); val now = System.currentTimeMillis()
        val last = p.getFloat("cloudOff", Float.NaN).toDouble(); val at = p.getLong("cloudAt", 0)
        if (busy || now - at < 3600_000L && !last.isNaN() && abs(last - off) < 0.30) return
        if (now - at < 15 * 60_000L) return
        val uid = p.getString("uid", null) ?: return; val rt = p.getString("rt", null) ?: return; busy = true
        Thread { try {
            val tok = JSONObject(post("https://securetoken.googleapis.com/v1/token?key=$KEY", "grant_type=refresh_token&refresh_token=" + java.net.URLEncoder.encode(rt, "UTF-8"), "application/x-www-form-urlencoded", null)).getString("id_token")
            val v = JSONObject().put("XAU", JSONObject().put("off", Math.round(off * 100) / 100.0).put("t", now).put("spread", if (spread.isNaN()) JSONObject.NULL else Math.round(spread * 100) / 100.0).put("src", "Aries11 MT5"))
            val body = JSONObject().put("fields", JSONObject().put("v", JSONObject().put("stringValue", v.toString())).put("at", JSONObject().put("integerValue", now.toString())).put("dev", JSONObject().put("stringValue", "aries11")))
            post(DOC + uid + "/kv/pmex", body.toString(), "application/json", tok, "PATCH")
            p.edit().putFloat("cloudOff", off.toFloat()).putLong("cloudAt", now).apply()
            Store.log(c, "☁ Metal Guardian ko MT5 farq bheja: ${if (off >= 0) "+" else ""}${"%.2f".format(off)}")
        } catch (e: Exception) { Store.log(c, "☁ Metal Guardian ko farq nahi bheja: ${e.message?.take(60)}") } finally { busy = false } }.start() }
    private fun post(url: String, body: String, type: String, tok: String?, method: String = "POST"): String {
        val h = URL(url).openConnection() as HttpURLConnection
        if (method == "PATCH") { h.requestMethod = "POST"; h.setRequestProperty("X-HTTP-Method-Override", "PATCH") } else h.requestMethod = method
        h.doOutput = true; h.connectTimeout = 15000; h.readTimeout = 20000; h.setRequestProperty("Content-Type", type); if (tok != null) h.setRequestProperty("Authorization", "Bearer $tok")
        h.outputStream.use { it.write(body.toByteArray()) }; val code = h.responseCode
        val t = (if (code in 200..299) h.inputStream else h.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""; h.disconnect()
        if (code !in 200..299) throw Exception("HTTP $code ${t.take(80)}"); return t }
}
