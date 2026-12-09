package com.metalguardian.app

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Foreground service: keeps the market engine running with the screen off. */
class MonitorService : Service() {
    companion object {
        private const val NID = 1
        const val ACTION_STOP = "com.metalguardian.app.STOP"
        @Volatile var status = "Market data aa raha hai…"
        /** last time the web app reported (heartbeat every ~10 s). If it goes silent, the WebView is reloaded. */
        @Volatile var lastBeat = System.currentTimeMillis()
        @Volatile private var lastReload = 0L
        @Volatile private var instance: MonitorService? = null
        val running get() = instance != null

        fun start(ctx: Context) {
            Prefs.setEnabled(ctx, true)
            try { ContextCompat.startForegroundService(ctx, Intent(ctx, MonitorService::class.java)) } catch (_: Exception) { }
        }
        fun updateStatus(text: String) { status = text; lastBeat = System.currentTimeMillis(); instance?.let { s -> s.main.post { s.refresh() } } }
    }

    private val main = Handler(Looper.getMainLooper())
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private val pulse = object : Runnable {
        override fun run() {
            try {
                WebHolder.get(this@MonitorService); WebHolder.pulse()
                // V18 watchdog: page silent for 2.5 min (JS frozen / renderer dead / page stuck) → reload it, at most once per 2 min
                val now = System.currentTimeMillis()
                if (now - lastBeat > 150_000 && now - lastReload > 120_000) { lastReload = now; lastBeat = now; WebHolder.reload() }
            } catch (_: Exception) { }
            main.postDelayed(this, 5_000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MetalGuardian:monitor").apply { setReferenceCounted(false); acquire() }
        val wm = applicationContext.getSystemService(WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        wifi = wm.createWifiLock(if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF, "MetalGuardian:wifi").apply { setReferenceCounted(false); acquire() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            Prefs.setEnabled(this, false)
            stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
            return START_NOT_STICKY
        }
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, NID, notif(), type)
        main.removeCallbacks(pulse); main.post(pulse)
        return START_STICKY
    }

    private fun notif() = NotificationCompat.Builder(this, Notifier.CH_STATUS)
        .setSmallIcon(R.drawable.ic_stat)
        .setContentTitle("Metal Guardian — live monitoring")
        .setContentText(status)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(Notifier.openApp(this))
        .addAction(0, "Stop", PendingIntent.getService(this, 1,
            Intent(this, MonitorService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE))
        .build()

    fun refresh() { try { (getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager).notify(NID, notif()) } catch (_: Exception) { } }

    override fun onDestroy() {
        main.removeCallbacks(pulse)
        try { wake?.release() } catch (_: Exception) { }
        try { wifi?.release() } catch (_: Exception) { }
        instance = null
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // App swiped away from recents: keep monitoring if the user had it on.
        if (Prefs.enabled(this)) start(applicationContext)
        super.onTaskRemoved(rootIntent)
    }
}

object Prefs {
    private fun p(c: Context) = c.getSharedPreferences("mg", Context.MODE_PRIVATE)
    fun enabled(c: Context) = p(c).getBoolean("enabled", true)
    fun setEnabled(c: Context, v: Boolean) = p(c).edit().putBoolean("enabled", v).apply()
    fun askedBattery(c: Context) = p(c).getBoolean("askedBattery", false)
    fun setAskedBattery(c: Context) = p(c).edit().putBoolean("askedBattery", true).apply()
    fun askedFsi(c: Context) = p(c).getBoolean("askedFsi", false)
    fun setAskedFsi(c: Context) = p(c).edit().putBoolean("askedFsi", true).apply()
}
