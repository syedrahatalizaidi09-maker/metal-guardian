package com.metalguardian.app

import android.content.Context
import android.webkit.JavascriptInterface

/** window.MGAndroid inside the web app. */
class Bridge(private val ctx: Context) {
    @JavascriptInterface fun isApp(): Boolean = true
    @JavascriptInterface fun notify(level: String, title: String, body: String, tag: String) = Notifier.post(ctx, level, title, body, tag)
    @JavascriptInterface fun status(text: String) = MonitorService.updateStatus(text)
    /** 🎤 in the AI chat: phone's speech-to-text, result goes back to the page. */
    @JavascriptInterface fun voice() { val a = WebHolder.activity ?: return; a.runOnUiThread { a.startVoice() } }
    /** ☀ button: keep the screen on while the app is open (off = phone's normal screen timeout). */
    @JavascriptInterface fun keepScreen(on: Boolean) {
        val a = WebHolder.activity ?: return
        a.runOnUiThread { if (on) a.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else a.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
}
