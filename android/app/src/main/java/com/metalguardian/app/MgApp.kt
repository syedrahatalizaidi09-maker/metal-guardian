package com.metalguardian.app

import android.app.Application

class MgApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.createChannels(this)
        WatchLink.init(this)
    }
}
