package com.aries11.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var web: WebView
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) { super.onCreate(b)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        AriesService.start(this)
        web = WebView(this); web.webChromeClient = android.webkit.WebChromeClient() /* V55: without this JS alert/confirm never show (Test, Stop, Logout did nothing) */; web.settings.javaScriptEnabled = true; web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Api(), "AR"); web.loadUrl("file:///android_asset/aries.html"); setContentView(web) }
    override fun onBackPressed() { moveTaskToBack(true) }
    inner class Api {
        @JavascriptInterface fun state(): String = Brain.state(this@MainActivity)
        @JavascriptInterface fun save(j: String) { try { Brain.save(this@MainActivity, JSONObject(j)) } catch (_: Exception) { } }
        @JavascriptInterface fun stop() = Brain.stopAll(this@MainActivity)
        @JavascriptInterface fun openAccess() { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        @JavascriptInterface fun batteryOk(): Boolean = (getSystemService(POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(packageName)
        @SuppressLint("BatteryLife") @JavascriptInterface fun askBattery() { try { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { } }
        @JavascriptInterface fun login(e: String, p: String): String = Auth.login(this@MainActivity, e, p) ?: ""
        @JavascriptInterface fun logout() = Auth.logout(this@MainActivity)
        @JavascriptInterface fun keepOn(on: Boolean) { Store.sp(this@MainActivity).edit().putBoolean("keepOn", on).apply() }
        @JavascriptInterface fun test(): String = Brain.testCycle(this@MainActivity)
        @JavascriptInterface fun export(): String = Export.run(this@MainActivity)
        @JavascriptInterface fun openMt5() { packageManager.getLaunchIntentForPackage(Hands.MT5)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }
}
