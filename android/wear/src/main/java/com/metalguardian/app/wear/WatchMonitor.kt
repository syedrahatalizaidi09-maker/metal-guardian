package com.metalguardian.app.wear

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Runs on the WATCH all the time, using the watch's own internet (phone not needed):
 * live price every 20 s, robot signals every 2 min, news/robot data every 10 min,
 * and watch-side alerts (news, big move, session open, robot signals).
 */
class WatchMonitor : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_STATUS, "Monitoring (always on)", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        val n = statusNote("Metal Guardian monitoring shuru…")
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(ID, n)
        wake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MetalGuardian:watch").apply { setReferenceCounted(false); acquire() }
        running = true
        scope.launch { loop() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() {
        running = false
        scope.cancel()
        try { wake?.release() } catch (_: Exception) { }
        super.onDestroy()
    }

    private suspend fun loop() {
        val ctx = applicationContext
        Market.load(ctx)
        var lastSig = 0L; var lastNews = 0L; var lastStatus = ""
        while (scope.isActive) {
            val now = System.currentTimeMillis()
            val okPrice = Market.refreshPrice(ctx)
            if (now - lastNews > 10 * 60_000L) { if (Market.refreshNews(ctx)) lastNews = now }
            if (now - lastSig > 2 * 60_000L) {
                lastSig = now
                for (s in Market.refreshRobotSignals(ctx)) Alerts.signal(ctx, s)
            }
            Alerts.check(ctx, Market.snap)
            Market.setMonitor(ctx, okPrice)
            Market.updateComplications(ctx)
            val st = statusText()
            if (st != lastStatus) { lastStatus = st; try { getSystemService(NotificationManager::class.java).notify(ID, statusNote(st)) } catch (_: Exception) { } }
            delay(if (okPrice) 20_000L else 45_000L)
        }
    }

    private fun statusText(): String {
        val s = Market.snap
        val p = if (s.price.isNaN()) "—" else String.format(Locale.ENGLISH, "%,.2f", s.price)
        val pct = if (s.chgPct.isNaN()) "" else String.format(Locale.ENGLISH, " %+.2f%%", s.chgPct)
        return "Gold $p$pct · ${Sessions.status(java.time.ZonedDateTime.now()).filter { it.open }.joinToString("+") { it.s.short }.ifBlank { "market band" }}"
    }

    private fun statusNote(text: String): Notification {
        val pi = PendingIntent.getActivity(this, 0, Intent(this, DashActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CH_STATUS)
            .setSmallIcon(R.drawable.ic_launcher).setContentTitle("Metal Guardian ⌚").setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setContentIntent(pi)
            .setCategory(NotificationCompat.CATEGORY_SERVICE).build()
    }

    companion object {
        const val CH_STATUS = "mg_watch_status"
        const val ID = 41
        @Volatile var running = false; private set

        fun start(ctx: Context) {
            try {
                val i = Intent(ctx, WatchMonitor::class.java)
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            } catch (_: Exception) { }
            scheduleWatchdog(ctx)
        }

        /** every ~15 min: restart the monitor if Android stopped it */
        fun scheduleWatchdog(ctx: Context) {
            try {
                val am = ctx.getSystemService(AlarmManager::class.java)
                val pi = PendingIntent.getBroadcast(ctx, 9, Intent(ctx, Watchdog::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 15 * 60_000L, pi)
            } catch (_: Exception) { }
        }
    }
}

/** Boot + watchdog alarm → keep the monitor running. */
class Watchdog : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) { WatchMonitor.start(ctx.applicationContext) }
}
