package com.metalguardian.app.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject

/** Receives BUY/SELL signals and the status line from the Metal Guardian phone app. */
class SignalListener : WearableListenerService() {
    override fun onMessageReceived(e: MessageEvent) {
        val text = try { String(e.data, Charsets.UTF_8) } catch (_: Exception) { return }
        when (e.path) {
            "/mg/status" -> { Market.setPhone(this, text.take(120)) }
            "/mg/note" -> { // V31: important phone alert → watch notification (tap = full message)
                val o = try { JSONObject(text) } catch (_: Exception) { return }
                val t = o.optString("title"); Market.load(this)
                Alerts.note(this, 60 + (t.hashCode() and 0xF), t, o.optString("body"), o.optBoolean("loud"))
            }
            "/mg/signal" -> {
                val s = try { Market.signalFromJson(JSONObject(text)) } catch (_: Exception) { return }
                if (s.kind == "trade") { Market.setSignal(this, s); show(this, s) } else Alerts.signal(this, s)
            }
        }
    }

    companion object {
        const val CH = "mg_watch_signals"

        fun vibrate(ctx: Context) {
            try {
                val v = if (android.os.Build.VERSION.SDK_INT >= 31) (ctx.getSystemService(VibratorManager::class.java)).defaultVibrator
                else @Suppress("DEPRECATION") ctx.getSystemService(Vibrator::class.java)
                v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 400, 150, 400, 150, 700), -1))
            } catch (_: Exception) { }
        }

        fun show(ctx: Context, s: Market.Signal) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CH, "Trade signals", NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true); vibrationPattern = longArrayOf(0, 400, 150, 400, 150, 700)
            })
            val open = Intent(ctx, SignalActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            val pi = PendingIntent.getActivity(ctx, 7, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val title = s.title.ifBlank { "${s.side} GOLD" }
            val line = listOfNotNull(
                s.entry.takeIf { it.isNotBlank() }?.let { "Entry $it" }, s.sl.takeIf { it.isNotBlank() }?.let { "SL $it" },
                s.tp1.takeIf { it.isNotBlank() }?.let { "TP1 $it" }, s.tp2.takeIf { it.isNotBlank() }?.let { "TP2 $it" },
            ).joinToString(" · ").ifBlank { s.body }
            val n = NotificationCompat.Builder(ctx, CH)
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle(title).setContentText(line)
                .setStyle(NotificationCompat.BigTextStyle().bigText(line + "\n" + s.body))
                .setColor(if (s.side == "SELL") 0xFFFF4D5E.toInt() else 0xFF2BD67B.toInt())
                .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX)
                .setContentIntent(pi).setFullScreenIntent(pi, true).setAutoCancel(true)
                .build()
            try { NotificationManagerCompat.from(ctx).notify(77, n) } catch (_: SecurityException) { }
            try { ctx.startActivity(open) } catch (_: Exception) { }   // shows the big popup at once when allowed
            vibrate(ctx)
            Market.updateComplications(ctx)
        }
    }
}
