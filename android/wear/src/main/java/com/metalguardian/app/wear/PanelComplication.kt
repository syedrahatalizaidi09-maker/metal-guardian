package com.metalguardian.app.wear

import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.drawable.Icon
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.PhotoImageComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.SmallImage
import androidx.wear.watchface.complications.data.SmallImageComplicationData
import androidx.wear.watchface.complications.data.SmallImageType
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingComplicationDataSourceService
import java.time.ZonedDateTime

/**
 * V30: the whole Trader Grid panel as ONE picture, for the "MG Trader Grid" watch face (Watch Face Format),
 * which draws the real clock on top. Updated by WatchMonitor after every price refresh.
 */
class PanelComplication : SuspendingComplicationDataSourceService() {
    private fun bitmap(s: Market.Snap): Bitmap {
        val n = 400; val b = Bitmap.createBitmap(n, n, Bitmap.Config.RGB_565) // ~320 KB, fits the system's data limit
        Panel.draw(Canvas(b), Rect(0, 0, n, n), ZonedDateTime.now(), s, face = true)
        return b
    }

    private fun data(type: ComplicationType, s: Market.Snap): ComplicationData? {
        val icon = Icon.createWithBitmap(bitmap(s))
        val desc = PlainComplicationText.Builder("Gold Trader Grid").build()
        val tap = PendingIntent.getActivity(this, 5, Intent(this, DashActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return when (type) {
            ComplicationType.PHOTO_IMAGE -> PhotoImageComplicationData.Builder(icon, desc).setTapAction(tap).build()
            ComplicationType.SMALL_IMAGE -> SmallImageComplicationData.Builder(SmallImage.Builder(icon, SmallImageType.PHOTO).build(), desc).setTapAction(tap).build()
            else -> null
        }
    }

    override fun getPreviewData(type: ComplicationType): ComplicationData? = data(type, Market.snap)

    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 3 * 60_000L)
        return data(request.complicationType, Market.snap)
    }
}
