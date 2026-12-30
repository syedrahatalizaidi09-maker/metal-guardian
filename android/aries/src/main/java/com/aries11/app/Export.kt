package com.aries11.app

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.time.Instant

/** 📤 data extract: every trade (CSV) + log + settings (JSON) → Downloads/Aries11 and the share sheet */
object Export {
    fun run(c: Context): String = try {
        val tr = Store.arr(c, "trades"); val lg = Store.arr(c, "log"); val stamp = T.day(System.currentTimeMillis())
        val sb = StringBuilder("model,side,signal_entry,fill,sl_start,tp,exit,pnl_usd_x_lot,lot,result,why,open_pkt,close_pkt,minutes,ticket\n")
        for (i in 0 until tr.length()) { val o = tr.getJSONObject(i); val ot = o.optLong("openAt"); val ct = o.optLong("closeAt")
            sb.append(listOf(o.optString("model"), o.optString("side"), "%.2f".format(o.optDouble("entry")), "%.2f".format(o.optDouble("fill")), "%.2f".format(o.optDouble("slPx")), "%.2f".format(o.optDouble("tpPx")),
                "%.2f".format(o.optDouble("exit")), "%.2f".format(o.optDouble("pnl")), o.optDouble("lot").toString(), o.optString("res"), "\"" + o.optString("why").replace("\"", "'") + "\"",
                Instant.ofEpochMilli(ot).atZone(T.PK).toString().take(16), Instant.ofEpochMilli(ct).atZone(T.PK).toString().take(16), ((ct - ot) / 60000).toString(), o.optString("ticket")).joinToString(",")).append('\n') }
        val js = org.json.JSONObject().put("app", "Aries11").put("exported", System.currentTimeMillis()).put("settings", Brain.settings(c)).put("trades", tr).put("log", lg).put("dumps", Store.arr(c, "dumps")).put("open", Brain.open(c) ?: org.json.JSONObject.NULL).toString(1)
        val files = listOf("Aries11_trades_$stamp.csv" to sb.toString(), "Aries11_data_$stamp.json" to js)
        if (Build.VERSION.SDK_INT >= 29) for ((n, t) in files) { val v = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, n); put(MediaStore.Downloads.RELATIVE_PATH, "Download/Aries11") }
            c.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)?.let { u -> c.contentResolver.openOutputStream(u)?.use { it.write(t.toByteArray()) } } }
        val dir = File(c.cacheDir, "x").apply { mkdirs() }; val uris = ArrayList(files.map { (n, t) -> val f = File(dir, n); f.writeText(t); FileProvider.getUriForFile(c, "com.aries11.app.files", f) })
        c.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND_MULTIPLE).setType("*/*").putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Aries11 data").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        "Download/Aries11 mein save + share khula (${tr.length()} trades)"
    } catch (e: Exception) { "Export nakam: ${e.message}" }
}
