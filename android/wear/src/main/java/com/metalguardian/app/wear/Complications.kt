package com.metalguardian.app.wear

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationText
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.CountDownTimeReference
import androidx.wear.watchface.complications.data.LongTextComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.data.TimeDifferenceComplicationText
import androidx.wear.watchface.complications.data.TimeDifferenceStyle
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingComplicationDataSourceService
import java.time.Instant
import java.time.ZonedDateTime
import java.util.Locale

private fun txt(s: String): ComplicationText = PlainComplicationText.Builder(s).build()
private fun tap(ctx: Context): PendingIntent = PendingIntent.getActivity(ctx, 3,
    Intent(ctx, DashActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

private fun shortOrLong(type: ComplicationType, short: String, title: String, long: String, desc: String, ctx: Context): ComplicationData? = when (type) {
    ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(txt(short), txt(desc)).setTitle(txt(title)).setTapAction(tap(ctx)).build()
    ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(txt(long), txt(desc)).setTitle(txt(title)).setTapAction(tap(ctx)).build()
    else -> null
}

/** Gold price + 24h % (e.g. "3692" / "+0.84%"). */
class PriceComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "3692", "+0.8%", "Gold 3,692.40 ▲ +0.84%", "Gold price", this)
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 4 * 60_000L)
        val s = Market.snap
        val p = if (s.price.isNaN()) "—" else String.format(Locale.ENGLISH, "%.0f", s.price)
        val pct = if (s.chgPct.isNaN()) "" else String.format(Locale.ENGLISH, "%+.2f%%", s.chgPct)
        return shortOrLong(request.complicationType, p, pct, "Gold $p ${if (s.chgPct >= 0) "▲" else "▼"} $pct", "Gold $p $pct", this)
    }
}

/** Countdown to the next USD news (updates by itself every minute). */
class NewsComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "1h34", "NEWS", "Fed speech in 1h34m", "Next news", this)
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 30 * 60_000L)
        val now = System.currentTimeMillis()
        val ev = Market.snap.nextEvent(now) ?: return shortOrLong(request.complicationType, "—", "NEWS", "Koi bari USD news nahi", "No news", this)
        val word = ev.title.split(' ').firstOrNull { it.length > 2 }?.take(5)?.uppercase() ?: "NEWS"
        if (now >= ev.t) return shortOrLong(request.complicationType, "LIVE", word, "LIVE: ${ev.title}", ev.title, this)
        val cd = TimeDifferenceComplicationText.Builder(TimeDifferenceStyle.SHORT_DUAL_UNIT, CountDownTimeReference(Instant.ofEpochMilli(ev.t))).build()
        return when (request.complicationType) {
            ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(cd, txt(ev.title)).setTitle(txt(word)).setTapAction(tap(this)).build()
            ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(cd, txt(ev.title)).setTitle(txt(ev.title.take(24))).setTapAction(tap(this)).build()
            else -> null
        }
    }
}

/** Which market session is open now (ASIA / LDN / NY) and time left. */
class SessionComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "NY", "2h05", "NEW YORK OPEN · LONDON band 1h05m", "Session", this)
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        val now = ZonedDateTime.now()
        val st = Sessions.status(now); val open = st.filter { it.open }.maxByOrNull { it.minutes }
        val short = open?.s?.short ?: "BAND"
        val title = open?.let { Sessions.dur(it.minutes) } ?: (st.filter { !it.open }.minByOrNull { it.minutes }?.let { it.s.short + " " + Sessions.dur(it.minutes) } ?: "")
        return shortOrLong(request.complicationType, short, title, Sessions.line(now), "Market session", this)
    }
}

/** Buyers vs sellers meter (share of buying volume, last hour). */
class BuyersComplication : SuspendingComplicationDataSourceService() {
    private fun data(type: ComplicationType, b: Int): ComplicationData? = when (type) {
        ComplicationType.RANGED_VALUE -> RangedValueComplicationData.Builder(b.coerceAtLeast(0).toFloat(), 0f, 100f, txt("Buyers $b%"))
            .setText(txt(if (b < 0) "—" else "$b")).setTitle(txt(if (b >= 50) "BUY" else "SELL")).setTapAction(tap(this)).build()
        ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(txt(if (b < 0) "—" else "$b%"), txt("Buyers")).setTitle(txt(if (b >= 50) "BUY" else "SELL")).setTapAction(tap(this)).build()
        else -> null
    }
    override fun getPreviewData(type: ComplicationType) = data(type, 62)
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 4 * 60_000L)
        return data(request.complicationType, Market.snap.buyers)
    }
}
