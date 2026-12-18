package com.metalguardian.app.wear

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import androidx.wear.ambient.AmbientLifecycleObserver
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.ZonedDateTime

/** Full-screen Trader Grid as an app (works on every watch face; stays on in always-on mode). */
class DashActivity : ComponentActivity() {
    private lateinit var view: GridView

    private val ambientCb = object : AmbientLifecycleObserver.AmbientLifecycleCallback {
        override fun onEnterAmbient(ambientDetails: AmbientLifecycleObserver.AmbientDetails) { view.ambient = true; view.invalidate() }
        override fun onExitAmbient() { view.ambient = false; view.invalidate() }
        override fun onUpdateAmbient() { view.invalidate() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Market.load(this)
        view = GridView(this)
        setContentView(view)
        lifecycle.addObserver(AmbientLifecycleObserver(this, ambientCb))
        view.setOnClickListener {
            Toast.makeText(this, "Refresh…", Toast.LENGTH_SHORT).show()
            lifecycleScope.launch { Market.refreshPrice(this@DashActivity); Market.refreshNews(this@DashActivity); Market.updateComplications(this@DashActivity); view.invalidate() }
        }
        WatchMonitor.start(applicationContext)
        askBattery()
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        lifecycleScope.launch {
            while (true) {
                if (!view.ambient) view.invalidate()
                delay(1000)
            }
        }
        lifecycleScope.launch {
            while (true) {
                if (Market.refreshIfOld(this@DashActivity, if (view.ambient) 5 * 60_000L else 60_000L)) view.invalidate()
                delay(20_000)
            }
        }
    }
}

private fun DashActivity.askBattery() {
    try {
        val pm = getSystemService(android.os.PowerManager::class.java)
        if (!pm.isIgnoringBatteryOptimizations(packageName))
            startActivity(android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:$packageName")))
    } catch (_: Exception) { }
}

class GridView(ctx: Context) : View(ctx) {
    var ambient = false
    private val r = Rect()
    override fun onDraw(canvas: Canvas) {
        r.set(0, 0, width, height)
        GridPainter.draw(canvas, r, ZonedDateTime.now(), ambient, Market.snap)
    }
}
