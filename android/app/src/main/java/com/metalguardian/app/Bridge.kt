package com.metalguardian.app

import android.content.Context
import android.webkit.JavascriptInterface

/** window.MGAndroid inside the web app. */
class Bridge(private val ctx: Context) {
    @JavascriptInterface fun isApp(): Boolean = true
    @JavascriptInterface fun notify(level: String, title: String, body: String, tag: String) = Notifier.post(ctx, level, title, body, tag)
    @JavascriptInterface fun status(text: String) = MonitorService.updateStatus(text)
}
