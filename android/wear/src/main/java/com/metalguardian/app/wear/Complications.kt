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

private fun shortOrLong(type: ComplicationType, short: String, title: String, long: String, desc: String, ctx: Context, longTitle: String = title): ComplicationData? = when (type) {
    ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(txt(short), txt(desc)).setTitle(txt(title)).setTapAction(tap(ctx)).build()
    ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(txt(long), txt(desc)).setTitle(txt(longTitle)).setTapAction(tap(ctx)).build()
    else -> null
}

/** Gold price (phone/PMEX price when known) + 24h %. LONG_TEXT: text = price, title = arrow + %. */
class PriceComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "3,692", "+0.8%", "3,692.40", "Gold price", this, "▲ +0.84%")
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 4 * 60_000L)
        val s = Market.snap
        val p = if (s.px.isNaN()) "—" else String.format(Locale.ENGLISH, "%,.2f", s.px)
        val pct = if (s.chgPct.isNaN()) "" else (if (s.chgPct >= 0) "▲ " else "▼ ") + String.format(Locale.ENGLISH, "%+.2f%%", s.chgPct)
        return shortOrLong(request.complicationType, p.substringBefore("."), pct, p, "Gold $p $pct", this, pct)
    }
}

/** Next big USD news. LONG_TEXT: title = "6:30 PM · name", text = live countdown ("1h 28m"). */
class NewsComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "1h34", "NEWS", "1h 34m", "Next news", this, "6:30 PM · Core PCE")
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        Market.refreshIfOld(this, 30 * 60_000L)
        val now = System.currentTimeMillis()
        val ev = Market.snap.nextEvent(now) ?: return shortOrLong(request.complicationType, "—", "NEWS", "—", "No news", this, "Koi bari USD news nahi")
        val word = ev.title.split(' ').firstOrNull { it.length > 2 }?.take(5)?.uppercase() ?: "NEWS"
        val head = "${Panel.hm12(ev.t)} · ${ev.title}"
        if (now >= ev.t) return shortOrLong(request.complicationType, "LIVE", word, "● LIVE abhi", ev.title, this, head)
        val cd = TimeDifferenceComplicationText.Builder(TimeDifferenceStyle.SHORT_DUAL_UNIT, CountDownTimeReference(Instant.ofEpochMilli(ev.t))).build()
        return when (request.complicationType) {
            ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(cd, txt(ev.title)).setTitle(txt(word)).setTapAction(tap(this)).build()
            ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(cd, txt(ev.title)).setTitle(txt(head)).setTapAction(tap(this)).build()
            else -> null
        }
    }
}

/** Open session + when it closes. LONG_TEXT: title = "LONDON · band 10:00 PM", text = live countdown. */
class SessionComplication : SuspendingComplicationDataSourceService() {
    override fun getPreviewData(type: ComplicationType) = shortOrLong(type, "LDN", "4h59", "4h 59m", "Session", this, "LONDON · band 10:00 PM")
    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        val n = Sessions.now(ZonedDateTime.now()) ?: return shortOrLong(request.complicationType, "BAND", "", "Weekend", "Market band", this, "MARKET BAND")
        val head = if (n.open) "${n.name} · band ${Panel.hm12(n.at)}" else "${n.name} khulega ${Panel.hm12(n.at)}"
        val cd = TimeDifferenceComplicationText.Builder(TimeDifferenceStyle.SHORT_DUAL_UNIT, CountDownTimeReference(Instant.ofEpochMilli(n.at))).build()
        val short = n.name.split(" + ").first().take(4)
        return when (request.complicationType) {
            ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(cd, txt(head)).setTitle(txt(short)).setTapAction(tap(this)).build()
            ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(cd, txt(head)).setTitle(txt(head)).setTapAction(tap(this)).build()
            else -> null
        }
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
