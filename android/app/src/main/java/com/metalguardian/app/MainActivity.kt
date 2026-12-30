package com.metalguardian.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.MutableContextWrapper
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
    private lateinit var box: FrameLayout
    private var fileCb: ValueCallback<Array<Uri>>? = null

    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data)); fileCb = null
    }
    private val voiceIn = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val t = r.data?.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        val js = if (t != null) "window.__mgVoiceResult&&window.__mgVoiceResult(" + org.json.JSONObject.quote(t) + ")" else "window.__mgVoiceErr&&window.__mgVoiceErr('Awaaz nahi suni — dobara koshish karein')"
        WebHolder.web?.evaluateJavascript(js, null)
    }

    fun startVoice() {
        val i = Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "ur-PK")
            .putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Apna sawal bolein…")
        try { voiceIn.launch(i) } catch (_: Exception) { WebHolder.web?.evaluateJavascript("window.__mgVoiceErr&&window.__mgVoiceErr('Phone mein Google voice typing nahi mili')", null) }
    }

    private val askNotif = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askBattery() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        box = FrameLayout(this); setContentView(box)
        WebHolder.activity = this
        attach(WebHolder.get(this))
        MonitorService.start(this)
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            askNotif.launch(Manifest.permission.POST_NOTIFICATIONS) else askBattery()
        openNote(intent)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { val w = WebHolder.web; if (w != null && w.canGoBack()) w.goBack() else moveTaskToBack(true) }
        })
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); openNote(intent) }

    /** Tapped a phone notification → show that alert in full inside the app. */
    private fun openNote(i: Intent?) {
        val t = i?.getStringExtra("note") ?: return
        i.removeExtra("note")
        val js = "window.__mgOpenNote&&window.__mgOpenNote(" + org.json.JSONObject.quote(t) + ")"
        box.postDelayed({ WebHolder.web?.evaluateJavascript(js, null) }, 1200)
    }

    fun attach(w: WebView) {
        (w.parent as? ViewGroup)?.removeView(w)
        (w.context as? MutableContextWrapper)?.baseContext = this
        box.removeAllViews()
        box.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    /** Screen-off alerts need the app excluded from battery optimisation (Doze would cut the internet). */
    @SuppressLint("BatteryLife")
    private var battAskAt = 0L
    /** V41c: keeps asking (every open, max once per 20 min) until the app is Unrestricted — Android lets only the user press Allow. */
    private fun askBattery() {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        val restricted = Build.VERSION.SDK_INT >= 28 && try { (getSystemService(ACTIVITY_SERVICE) as android.app.ActivityManager).isBackgroundRestricted } catch (_: Exception) { false }
        val ok = pm.isIgnoringBatteryOptimizations(packageName)
        if (ok && !restricted) return
        val now = System.currentTimeMillis(); if (now - battAskAt < 20 * 60_000L) return; battAskAt = now
        AlertDialog.Builder(this)
            .setTitle("⚠ Battery: Unrestricted zaroori hai")
            .setMessage(if (!ok) "Agle screen par sirf \"Allow\" dabayein. Is se Metal Guardian screen band hone par bhi bina ruke chalegi (Unrestricted)."
                else "Phone ne app ko background mein rok rakha hai. Agle screen par Battery → \"Unrestricted\" chunein.")
            .setPositiveButton("Theek hai") { _, _ ->
                if (!ok) try { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))); return@setPositiveButton } catch (_: Exception) { }
                try { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (_: Exception) { }
            }
            .setNegativeButton("Baad mein", null).show()
    }

    fun openChooser(cb: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams): Boolean {
        fileCb?.onReceiveValue(null); fileCb = cb
        return try { pickFile.launch(p.createIntent()); true } catch (_: Exception) { fileCb = null; false }
    }

    override fun onResume() {
        super.onResume()
        Notifier.silenceAll(this) // opening the app stops every ringing alert
        if (getSharedPreferences("mg_ui", MODE_PRIVATE).getBoolean("keepOn", false)) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // V50: ☀ remembered
        WebHolder.web?.let { it.onResume(); it.resumeTimers(); it.evaluateJavascript("window.__mgSilence&&window.__mgSilence()", null) }
        askFullScreen()
        askBattery()
    }

    /** Android 14+: lock-screen alerts need "full screen notifications" permission (asked once). */
    private fun askFullScreen() {
        if (Build.VERSION.SDK_INT < 34) return
        val nm = getSystemService(android.app.NotificationManager::class.java)
        if (nm.canUseFullScreenIntent() || Prefs.askedFsi(this)) return
        Prefs.setAskedFsi(this)
        AlertDialog.Builder(this)
            .setTitle("Lock screen par alert")
            .setMessage("Screen band ho to bhi zaroori alert (signal, breakout, trade band karo) poori screen par chamke — is ke liye agle page par Metal Guardian ko ON karein.")
            .setPositiveButton("OK") { _, _ ->
                try { startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName"))) } catch (_: Exception) { }
            }
            .setNegativeButton("Later", null).show()
    }
    // NOTE: no onPause() → the WebView keeps running in the background.

    override fun onDestroy() {
        WebHolder.web?.let { w -> box.removeView(w); (w.context as? MutableContextWrapper)?.baseContext = applicationContext }
        if (WebHolder.activity === this) WebHolder.activity = null
        super.onDestroy()
    }
}
