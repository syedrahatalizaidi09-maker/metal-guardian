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
        fun updateStatus(text: String) {
            val now = System.currentTimeMillis(); val gap = now - lastBeat
            instance?.let { s -> if (gap > 120_000) Health.log(s, "web", "Page ${gap / 60_000} min chup tha, ab wapas chal raha") }
            status = text; lastBeat = now; NativeEngine.fromStatus(text); instance?.let { s -> s.main.post { s.refresh() } } }
        /** V41: every ~10 min an alarm checks that the service still runs (restarts it if Android killed it) */
        fun scheduleKeepAlive(ctx: Context) { try {
            val am = ctx.getSystemService(android.app.AlarmManager::class.java)
            val pi = PendingIntent.getBroadcast(ctx, 7, Intent(ctx, KeepAlive::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            am.setAndAllowWhileIdle(android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP, android.os.SystemClock.elapsedRealtime() + 10 * 60_000L, pi) } catch (_: Exception) { } }
    }

    private val main = Handler(Looper.getMainLooper())
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private var lastPulse = 0L
    private val pulse = object : Runnable {
        override fun run() {
            try {
                val t0 = System.currentTimeMillis()
                if (lastPulse > 0 && t0 - lastPulse > 60_000) Health.log(this@MonitorService, "app", "Poori app ${(t0 - lastPulse) / 60_000} min ruki thi (phone ne roka)")
                lastPulse = t0
                NativeEngine.tick(this@MonitorService)
                WebHolder.get(this@MonitorService); WebHolder.pulse()
                // V18 watchdog: page silent for 2.5 min (JS frozen / renderer dead / page stuck) → reload it, at most once per 2 min
                val now = System.currentTimeMillis()
                if (now - lastBeat > 150_000 && now - lastReload > 120_000) { Health.log(this@MonitorService, "web", "Page ${(now - lastBeat) / 60_000} min chup — reload kiya"); lastReload = now; lastBeat = now; WebHolder.reload() }
            } catch (_: Exception) { }
            main.postDelayed(this, 5_000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        Health.log(this, "app", "Monitoring shuru")
        scheduleKeepAlive(this)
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
        scheduleKeepAlive(this)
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

/** V41 keep-alive alarm: restart the monitor if Android stopped it, then schedule the next check. */
class KeepAlive : android.content.BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val c = ctx.applicationContext
        if (Prefs.enabled(c)) { if (!MonitorService.running) { Health.log(c, "app", "Service band thi — alarm ne dobara chalaya"); MonitorService.start(c) } }
        MonitorService.scheduleKeepAlive(c)
    }
}
