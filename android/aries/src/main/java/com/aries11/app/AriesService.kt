package com.aries11.app

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/** keeps Aries11 alive: foreground + partial wake lock, loop every 1 s: Engine.tick (runs every 20 s) + Engine.fast (3 s price while a trade is open) */
class AriesService : Service() {
    companion object { fun start(c: Context) { val i = Intent(c, AriesService::class.java); if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i) } }
    private var wl: PowerManager.WakeLock? = null
    @Volatile private var alive = true
    override fun onBind(i: Intent?): IBinder? = null
    override fun onCreate() { super.onCreate()
        val n = Notif.service(this, "Market dekh raha hai")
        if (Build.VERSION.SDK_INT >= 34) startForeground(11, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(11, n)
        wl = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aries:engine").apply { setReferenceCounted(false); acquire() }
        Thread { while (alive) { try { Engine.tick(this); Engine.fast(this); Auth.recheck(this); screen() } catch (_: Throwable) { }; try { Thread.sleep(1000) } catch (_: InterruptedException) { break } } }.apply { isDaemon = true }.start() }
    private var sw: PowerManager.WakeLock? = null
    /** ☀ always-on: a screen wake lock held by the service, so the screen stays on even while MT5 is in front */
    @Suppress("DEPRECATION") private fun screen() { val on = Store.sp(this).getBoolean("keepOn", true)
        if (on && sw?.isHeld != true) sw = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "aries:screen").apply { setReferenceCounted(false); acquire() }
        else if (!on && sw?.isHeld == true) { sw?.release(); sw = null } }
    override fun onStartCommand(i: Intent?, f: Int, id: Int) = START_STICKY
    override fun onDestroy() { alive = false; try { sw?.release() } catch (_: Exception) { }; try { wl?.release() } catch (_: Exception) { }; super.onDestroy() }
}

class Boot : android.content.BroadcastReceiver() { override fun onReceive(c: Context, i: Intent?) { try { AriesService.start(c) } catch (_: Exception) { } } }
