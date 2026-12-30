package com.metalguardian.app

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.net.Uri
import android.provider.Settings
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.File

/** window.MGAndroid inside the web app. */
class Bridge(private val ctx: Context) {
    @JavascriptInterface fun isApp(): Boolean = true
    @JavascriptInterface fun notify(level: String, title: String, body: String, tag: String) { NativeEngine.fromWebNotify(title); Notifier.post(ctx, level, title, body, tag) }
    @JavascriptInterface fun status(text: String) { MonitorService.updateStatus(text); try { WatchLink.status(ctx, text) } catch (_: Throwable) { } }
    /** 🎤 in the AI chat: phone's speech-to-text, result goes back to the page. */
    @JavascriptInterface fun voice() { val a = WebHolder.activity ?: return; a.runOnUiThread { a.startVoice() } }
    /** ☀ button: keep the screen on while the app is open (off = phone's normal screen timeout). */
    @JavascriptInterface fun keepScreen(on: Boolean) {
        ctx.getSharedPreferences("mg_ui", android.content.Context.MODE_PRIVATE).edit().putBoolean("keepOn", on).apply()
        val a = WebHolder.activity ?: return
        a.runOnUiThread { if (on) a.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else a.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }

    /** V27: tap on the in-app popup stops every ringing alert (same as opening the app). */
    @JavascriptInterface fun silence() = Notifier.silenceAll(ctx)
    /** V41: background log for the 🩺 Health screen */
    @JavascriptInterface fun health(): String = Health.json(ctx)
    @JavascriptInterface fun nativeOk(): Boolean = MonitorService.running
    @JavascriptInterface fun appVersion(): Int = 52
    /* V51 bot step 1: MT5 screen map */
    @JavascriptInterface fun botAccessOk(): Boolean = MgAccess.instance != null
    @JavascriptInterface fun botOpenAccess() { try { ctx.startActivity(android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { } }
    @JavascriptInterface fun botMap(on: Boolean) = MgAccess.setMap(ctx, on)
    @JavascriptInterface fun botMapOn(): Boolean = MgAccess.mapOn(ctx)
    @JavascriptInterface fun botMapCount(): Int = MgAccess.count(ctx)
    @JavascriptInterface fun botMapText(): String = MgAccess.text(ctx)
    /* V52 bot brain */
    @JavascriptInterface fun botState(): String = Bot.state(ctx)
    @JavascriptInterface fun botSave(json: String) { try { Bot.save(ctx, org.json.JSONObject(json)) } catch (_: Exception) { } }
    @JavascriptInterface fun botStop() = Bot.stopAll(ctx)
    @JavascriptInterface fun botSignal(json: String) { try { Bot.signal(ctx, org.json.JSONObject(json)) } catch (_: Exception) { } }
    @JavascriptInterface fun botOpenMt5() { try { ctx.packageManager.getLaunchIntentForPackage(MgAccess.MT5)?.let { ctx.startActivity(it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } } catch (_: Exception) { } }
    /** V27: is the app allowed to run in the background without battery limits? */
    @JavascriptInterface fun batteryOk(): Boolean = try {
        Build.VERSION.SDK_INT < 23 || (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(ctx.packageName)
    } catch (_: Exception) { true }
    /** V27: open Android's "allow background" screen (asked again from the app's warning button). */
    @JavascriptInterface fun askBattery() {
        val a = WebHolder.activity ?: return
        a.runOnUiThread {
            try { a.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.packageName))) }
            catch (_: Exception) { try { a.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) { } }
        }
    }

    private fun safeName(name: String) = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(80).ifBlank { "MetalGuardian.txt" }

    /** V13 Export: the WebView cannot download blob: links, so the page hands the text here.
     *  Saved in the phone's Downloads folder. Returns where it went, or "ERR:<reason>". */
    @JavascriptInterface fun saveFile(name: String, mime: String, text: String): String = try {
        val n = safeName(name)
        if (Build.VERSION.SDK_INT >= 29) {
            val cv = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, n)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MetalGuardian")
            }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) ?: throw Exception("Downloads not available")
            ctx.contentResolver.openOutputStream(uri)!!.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            "Downloads/MetalGuardian/$n"
        } else {
            val dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: ctx.filesDir
            File(dir, n).writeText(text, Charsets.UTF_8)
            dir.absolutePath + "/" + n
        }
    } catch (e: Exception) { "ERR:" + (e.message ?: "unknown") }

    /** 📤 Share: opens Android's share sheet (Claude app, WhatsApp, Gmail, Drive…). */
    @JavascriptInterface fun shareFile(name: String, mime: String, text: String): String = try {
        val dir = File(ctx.cacheDir, "share").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val f = File(dir, safeName(name)); f.writeText(text, Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(ctx, "com.metalguardian.app.files", f)
        val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, f.name).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(send, "Share ${f.name}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val a = WebHolder.activity
        if (a != null) a.runOnUiThread { a.startActivity(chooser) } else ctx.startActivity(chooser)
        "OK"
    } catch (e: Exception) { "ERR:" + (e.message ?: "unknown") }
}
