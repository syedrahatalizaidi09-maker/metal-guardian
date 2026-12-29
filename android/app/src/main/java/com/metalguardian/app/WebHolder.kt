package com.metalguardian.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.*

/**
 * One WebView for the whole app. The monitoring service keeps it alive (and running) when the
 * screen is off; the activity only borrows it for display.
 */
@SuppressLint("StaticFieldLeak", "SetJavaScriptEnabled")
object WebHolder {
    const val URL = "https://syedrahatalizaidi09-maker.github.io/metal-guardian/?app=1"
    private const val HOST = "syedrahatalizaidi09-maker.github.io"
    var web: WebView? = null
        private set
    var activity: MainActivity? = null
    private val main = Handler(Looper.getMainLooper())

    fun get(ctx: Context): WebView = web ?: create(ctx.applicationContext).also { web = it }

    private fun create(app: Context): WebView {
        val w = WebView(MutableContextWrapper(app))
        w.setBackgroundColor(0xFF0B1626.toInt())
        with(w.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            textZoom = 100
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            setSupportZoom(true)          // pinch to zoom
            builtInZoomControls = true
            displayZoomControls = false
        }
        w.addJavascriptInterface(Bridge(app), "MGAndroid")
        // V41: keep the page's renderer at high priority even when the screen is off / app not visible
        if (android.os.Build.VERSION.SDK_INT >= 26) try { w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false) } catch (_: Exception) { }
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.host == HOST) return false
                try { app.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
                return true
            }
            override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (req.isForMainFrame) main.postDelayed({ view.loadUrl(URL) }, 15_000) // offline → keep retrying
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Health.log(app, "web", if (detail.didCrash()) "Page crash hua — naya khola" else "Phone ne page band kiya (memory) — naya khola")
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy(); web = null
                main.post { val nw = get(app); activity?.attach(nw) }
                return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean =
                activity?.openChooser(cb, params) ?: run { cb.onReceiveValue(null); true }
        }
        w.loadUrl(URL)
        return w
    }

    /** Called by the service every few seconds: runs the web app's scheduler even if WebView timers are throttled. */
    fun pulse() {
        val w = web ?: return
        w.resumeTimers(); w.onResume()
        w.evaluateJavascript("window.__mgPulse&&window.__mgPulse()", null)
    }

    fun reload() { web?.loadUrl(URL) }
}
