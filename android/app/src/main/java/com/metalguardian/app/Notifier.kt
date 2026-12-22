package com.metalguardian.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import android.os.PowerManager
import java.util.concurrent.atomic.AtomicInteger

/** Posts phone notifications. Sounds are the phone's own default notification sound (changeable per channel in Android settings). */
object Notifier {
    const val CH_LOUD = "mg_loud_v1"     // signals, breakouts, close/extend, news release
    const val CH_SOFT = "mg_soft_v1"     // sessions, market changes, 15-min news warning
    const val CH_QUIET = "mg_quiet_v1"   // a loud alert after its sound has finished
    const val CH_STATUS = "mg_status_v1" // the permanent "monitoring" notification
    private val ids = AtomicInteger(1000)
    private val main = Handler(Looper.getMainLooper())

    fun createChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        nm.createNotificationChannel(NotificationChannel(CH_LOUD, "Trade signals & urgent alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Scalp / ★ signals, breakout, tezi-mandi, close or extend your trade, news release"
            setSound(sound, attrs); enableVibration(true); vibrationPattern = longArrayOf(0, 500, 200, 500, 200, 700)
            lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        })
        nm.createNotificationChannel(NotificationChannel(CH_SOFT, "Market updates", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Session open/close, market situation changes, level breaks, news in 15 minutes"
            setSound(sound, attrs); enableVibration(true); vibrationPattern = longArrayOf(0, 250)
        })
        nm.createNotificationChannel(NotificationChannel(CH_QUIET, "Alert (sound finished)", NotificationManager.IMPORTANCE_DEFAULT).apply {
            setSound(null, null); enableVibration(false)
        })
        nm.createNotificationChannel(NotificationChannel(CH_STATUS, "Monitoring (always on)", NotificationManager.IMPORTANCE_LOW).apply {
            setSound(null, null); enableVibration(false); setShowBadge(false)
        })
    }

    fun openApp(ctx: Context, note: String? = null, req: Int = 0): PendingIntent = PendingIntent.getActivity(
        ctx, req, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).apply { if (note != null) putExtra("note", note) },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun build(ctx: Context, ch: String, title: String, body: String, loud: Boolean) =
        NotificationCompat.Builder(ctx, ch)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openApp(ctx, title, title.hashCode()))
            .setAutoCancel(true)
            .setColor(0xFFE6B85C.toInt())
            .setCategory(if (loud) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_STATUS)
            .setPriority(if (loud) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

    private val loudIds = mutableMapOf<Int, Pair<String, String>>()
    private var lastCtx: Context? = null

    /** level: "loud" = alarm until you open the app (max 5 min) + full-screen alert on the lock screen,
     *  "alert" = heads-up with one sound (sessions, news, calibration), "soft" = normal notification. */
    fun post(ctx: Context, level: String, title: String, body: String, tag: String) {
        val nmc = NotificationManagerCompat.from(ctx)
        if (!nmc.areNotificationsEnabled()) return
        lastCtx = ctx.applicationContext
        val loud = level == "loud"; val alert = level == "alert"
        val id = if (tag.isNotEmpty() && !loud) tag.hashCode() else ids.incrementAndGet()
        // V28: trade signals + trade-monitor alerts also go to the Galaxy Watch app (big popup + vibration)
        val toWatch = tag.startsWith("opp-") || tag == "mytrade"
        if (toWatch) try { WatchLink.signal(ctx, title, body, tag) } catch (_: Throwable) { }
        // V31: news / big move / session / other important alerts also go to the watch app (it shows them itself)
        val toWatchNote = !toWatch && (loud || alert)
        if (toWatchNote) try { WatchLink.note(ctx, title, body, loud) } catch (_: Throwable) { }
        try {
            val b = build(ctx, if (loud || alert) CH_LOUD else CH_SOFT, title, body, loud)
            if ((toWatch || toWatchNote) && WatchLink.watchApp) b.setLocalOnly(true) // the watch app shows its own popup (no double alert)
            if (loud) {
                val fs = PendingIntent.getActivity(ctx, id, Intent(ctx, AlertActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
                    .putExtra("title", title).putExtra("body", body),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                b.setFullScreenIntent(fs, true)
            }
            val n = b.build()
            if (loud) n.flags = n.flags or android.app.Notification.FLAG_INSISTENT // repeats until opened
            nmc.notify(id, n)
            if (loud || alert) wakeScreen(ctx)
            if (loud) {
                loudIds[id] = title to body
                main.postDelayed({ quiet(ctx, id) }, 5 * 60_000L) // safety: stop the sound after 5 minutes
            }
        } catch (_: SecurityException) { }
    }

    private fun quiet(ctx: Context, id: Int) {
        val tb = loudIds.remove(id) ?: return
        try { NotificationManagerCompat.from(ctx).notify(id, build(ctx, CH_QUIET, tb.first, tb.second, false).setOnlyAlertOnce(true).build()) } catch (_: SecurityException) { }
    }

    /** App opened or alert acknowledged → every ringing alert goes silent (the text stays in the notification shade). */
    fun silenceAll(ctx: Context) { for (id in loudIds.keys.toList()) quiet(ctx, id) }

    @Suppress("DEPRECATION")
    private fun wakeScreen(ctx: Context) {
        try {
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
            if (pm.isInteractive) return
            pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "MetalGuardian:alert").acquire(10_000)
        } catch (_: Exception) { }
    }
}
