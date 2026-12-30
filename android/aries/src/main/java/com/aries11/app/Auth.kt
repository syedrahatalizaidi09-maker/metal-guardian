package com.aries11.app

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Aries11 lock: the same Firebase account (email + password) as Metal Guardian. Firebase Auth REST API with the
 *  project's public web API key (the same key the website already ships). Session is re-checked every 12 h. */
object Auth {
    private const val KEY = "AIzaSyC1-EUWJTLnsL3xARoRquNDclIg62xr0hg"
    private fun sp(c: Context) = Store.sp(c)
    fun ok(c: Context) = sp(c).getString("uid", null) != null
    fun email(c: Context) = sp(c).getString("email", "") ?: ""
    private fun post(url: String, body: String, form: Boolean = false): JSONObject { val h = URL(url).openConnection() as HttpURLConnection
        h.requestMethod = "POST"; h.doOutput = true; h.connectTimeout = 15000; h.readTimeout = 20000
        h.setRequestProperty("Content-Type", if (form) "application/x-www-form-urlencoded" else "application/json")
        h.outputStream.use { it.write(body.toByteArray()) }
        val code = h.responseCode; val txt = (if (code in 200..299) h.inputStream else h.errorStream).bufferedReader().use { it.readText() }; h.disconnect()
        val j = try { JSONObject(txt) } catch (_: Exception) { JSONObject() }; if (code !in 200..299) throw Exception(j.optJSONObject("error")?.optString("message") ?: "HTTP $code"); return j }
    /** returns null on success, else an Urdu error */
    fun login(c: Context, email: String, pass: String): String? = try {
        val j = post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=$KEY", JSONObject().put("email", email.trim()).put("password", pass).put("returnSecureToken", true).toString())
        sp(c).edit().putString("uid", j.getString("localId")).putString("email", j.optString("email")).putString("rt", j.getString("refreshToken")).putLong("authAt", System.currentTimeMillis()).apply()
        Store.log(c, "🔐 Login: ${j.optString("email")}"); null
    } catch (e: Exception) { when { e.message?.contains("INVALID") == true || e.message?.contains("EMAIL_NOT_FOUND") == true -> "Email ya password ghalat hai"
        e.message?.contains("TOO_MANY") == true -> "Bohat koshishen — thori der baad"; else -> "Login nahi hua: ${e.message}" } }
    fun logout(c: Context) { sp(c).edit().remove("uid").remove("rt").remove("email").putBoolean("on", false).apply(); Store.log(c, "🔐 Logout") }
    /** every 12 h: refresh token must still be valid (account not deleted / password not changed) */
    fun recheck(c: Context) { val p = sp(c); val rt = p.getString("rt", null) ?: return; if (System.currentTimeMillis() - p.getLong("authAt", 0) < 12 * 3600_000L) return
        try { val j = post("https://securetoken.googleapis.com/v1/token?key=$KEY", "grant_type=refresh_token&refresh_token=" + java.net.URLEncoder.encode(rt, "UTF-8"), true)
            p.edit().putString("rt", j.optString("refresh_token", rt)).putLong("authAt", System.currentTimeMillis()).apply()
        } catch (e: Exception) { if (e.message?.contains("TOKEN") == true || e.message?.contains("USER") == true) { logout(c); Notif.post(c, true, "🔐 Aries11 lock", "Account ki tasdeeq nahi hui — dobara login karein. Bot band.") } } }
}
