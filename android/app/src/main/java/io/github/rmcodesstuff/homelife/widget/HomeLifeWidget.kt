package io.github.rmcodesstuff.homelife.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan
import android.graphics.Typeface
import android.os.Build
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.DateFormat
import java.time.Instant
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

class HomeLifeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, WidgetRender.build(context, manager.getAppWidgetOptions(id)))
        Work.schedule(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: Bundle) {
        manager.updateAppWidget(id, WidgetRender.build(context, newOptions))
    }

    override fun onEnabled(context: Context) {
        Work.schedule(context)
        Work.refreshNow(context)
    }

    override fun onDisabled(context: Context) {
        Work.cancel(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == WidgetRender.ACTION_REFRESH) {
            Work.schedule(context)
            Work.refreshNow(context)
            WidgetRender.updateAll(context)
        }
    }
}

object WidgetRender {
    const val ACTION_REFRESH = "io.github.rmcodesstuff.homelife.widget.REFRESH"

    fun updateAll(c: Context) {
        val mgr = AppWidgetManager.getInstance(c)
        for (id in mgr.getAppWidgetIds(ComponentName(c, HomeLifeWidget::class.java))) {
            mgr.updateAppWidget(id, build(c, mgr.getAppWidgetOptions(id)))
        }
    }

    fun weatherWord(code: Int?, day: Boolean): String = when (code) {
        null -> ""
        0 -> if (day) "sunny" else "clear"
        1 -> if (day) "mostly sunny" else "mostly clear"
        2 -> "partly cloudy"
        3 -> "overcast"
        45, 48 -> "fog"
        in 51..57 -> "drizzle"
        66, 67 -> "freezing rain"
        in 61..65 -> "rain"
        in 71..77, 85, 86 -> "snow"
        in 80..82 -> "showers"
        in 95..99 -> "thunderstorms"
        else -> ""
    }

    private enum class Kind(val layout: Int, val rows: Int, val tempDp: Int) {
        SMALL(R.layout.widget_small, 1, 34),
        MEDIUM(R.layout.widget_medium, 2, 42),
        TALL(R.layout.widget_tall, 4, 62),
    }

    private val ROW_IDS = intArrayOf(R.id.n1, R.id.n2, R.id.n3, R.id.n4)

    /** Everything the widget shows, worked out once per update from the cache. */
    private class Model(
        val setup: Setup?, val place: String, val temp: String, val cond: String, val hilo: String, val updated: String,
        val rows: List<Row>, val verse: VerseText?,
    )

    private fun kindFor(wDp: Int, hDp: Int) = when {
        wDp >= 180 && hDp >= 230 -> Kind.TALL
        wDp >= 180 && hDp >= 150 -> Kind.MEDIUM
        else -> Kind.SMALL
    }

    private fun model(c: Context, wDp: Int): Model {
        val setup = Store.loadSetup(c) ?: return Model(null, "home life", "", "open the widget app to set up", "", "", emptyList(), null)
        val now = Instant.now()
        val deg = "\u00b0"
        val wx = try { Store.str(c, Store.WEATHER)?.let { JSONObject(it) } } catch (e: Exception) { null }
        val weatherAt = Store.long(c, Store.WEATHER_AT)
        val weatherErr = Store.str(c, Store.WEATHER_ERR) != null
        var temp = "--$deg"
        var cond = if (weatherErr) "offline" else "loading\u2026"
        val hilo = StringBuilder()
        var updated = ""
        if (wx != null) {
            if (wx.has("temp")) temp = "${wx.getDouble("temp").roundToInt()}$deg"
            cond = weatherWord(if (wx.has("code")) wx.getInt("code") else null, wx.optBoolean("isDay", true))
            if (wx.has("hi")) hilo.append("H ").append(wx.getDouble("hi").roundToInt()).append(deg)
            if (wx.has("lo")) hilo.append(if (hilo.isEmpty()) "" else " \u00b7 ").append("L ").append(wx.getDouble("lo").roundToInt()).append(deg)
            if (wx.optInt("pop", 0) >= 30 && wDp >= 250) hilo.append(" \u00b7 ").append(wx.getInt("pop")).append("% rain")
            if (weatherAt > 0) updated = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(weatherAt)).lowercase(Locale.US)
            if (weatherErr) updated = (updated + " \u00b7 offline").trim()
        }
        val rows = ArrayList(NextUp.rows(c, setup, now, 4))
        val calErr = Store.str(c, Store.CAL_ERR)
        if (setup.hasCalendar) {
            if (calErr != null) rows.add(Row(attentionText(calErr), attention = true))
            else if (rows.isEmpty() && Store.long(c, Store.CAL_AT) == 0L) rows.add(Row("loading calendar\u2026"))
        }
        if (rows.isEmpty()) rows.add(Row("nothing else on today"))
        if (wx != null) rows.addAll(WxRows.rows(wx, now))
        val verse = Verse.forDate(c, now.atZone(setup.zone).toLocalDate())
        return Model(setup, setup.name.lowercase(Locale.US), temp, cond, hilo.toString(), updated, rows, verse)
    }

    /** A few words on why the calendar failed (the full message is on the setup screen). */
    private fun attentionText(err: String): String = when {
        err.contains("key didn't match") -> "calendar key didn't match \u00b7 tap to fix"
        err.contains("took longer") -> "calendar timed out \u00b7 tap to retry"
        err.contains("couldn't reach") -> "calendar offline \u00b7 tap to retry"
        err.contains("didn't return calendar data") -> "calendar link isn't right \u00b7 tap to fix"
        err.contains("answered") -> "calendar link error \u00b7 tap to fix"
        else -> "calendar needs attention \u00b7 tap to fix"
    }

    /** Verse lines that fit under `nRows` list rows at this height (estimates in dp; a layout is never taller than the widget). */
    private fun verseLines(kind: Kind, hDp: Int, nRows: Int): Int {
        val rowsDp = if (nRows > 0) 8 + nRows * 20 + (if (kind == Kind.SMALL) 14 else 0) else 0
        val avail = hDp - 24 - 24 - kind.tempDp - rowsDp - 6
        return (avail / 17).coerceAtMost(if (kind == Kind.TALL) 9 else 4)
    }

    /** How many list rows to show: as many as fit while still leaving two lines of verse (always at least one row). */
    private fun rowsToShow(kind: Kind, hDp: Int, m: Model): Int {
        var n = minOf(m.rows.size, kind.rows)
        while (n > 1 && verseLines(kind, hDp, n) < 2) n--
        return n
    }

    private fun render(c: Context, kind: Kind, hDp: Int, m: Model): RemoteViews {
        val rv = RemoteViews(c.packageName, kind.layout)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        rv.setOnClickPendingIntent(R.id.refresh,
            PendingIntent.getBroadcast(c, 1, Intent(c, HomeLifeWidget::class.java).setAction(ACTION_REFRESH), flags))
        val setupIntent = PendingIntent.getActivity(c, 2, Intent(c, SetupActivity::class.java), flags)
        rv.setTextViewText(R.id.place, m.place)
        if (m.setup == null) {
            rv.setOnClickPendingIntent(R.id.root, setupIntent)
            rv.setTextViewText(R.id.temp, "")
            rv.setTextViewText(R.id.cond, m.cond)
            for (i in 0 until kind.rows) rv.setViewVisibility(ROW_IDS[i], View.GONE)
            rv.setViewVisibility(R.id.verse, View.GONE)
            return rv
        }
        val open = PendingIntent.getActivity(c, 3,
            Intent(Intent.ACTION_VIEW, Uri.parse(HOME_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
        rv.setOnClickPendingIntent(R.id.root, open)
        rv.setTextViewText(R.id.temp, m.temp)
        rv.setTextViewText(R.id.cond, m.cond)
        if (kind != Kind.SMALL) {
            rv.setTextViewText(R.id.hilo, m.hilo)
            rv.setTextViewText(R.id.updated, m.updated)
        }
        val shown = rowsToShow(kind, hDp, m)
        for (i in 0 until kind.rows) {
            val id = ROW_IDS[i]
            val row = if (i < shown) m.rows.getOrNull(i) else null
            if (row == null) {
                rv.setViewVisibility(id, View.GONE)
                continue
            }
            rv.setViewVisibility(id, View.VISIBLE)
            rv.setTextViewText(id, row.text)
            rv.setTextColor(id, c.getColor(if (row.attention || row.muted) R.color.muted else R.color.ink))
            rv.setOnClickPendingIntent(id, if (row.attention) setupIntent else open)
        }
        val lines = verseLines(kind, hDp, shown)
        val verse = m.verse
        if (verse == null || lines < 1) {
            rv.setViewVisibility(R.id.verse, View.GONE)
        } else {
            val sb = SpannableStringBuilder(verse.ref)
            sb.setSpan(StyleSpan(Typeface.BOLD), 0, verse.ref.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            sb.append("  ").append(verse.text)
            rv.setTextViewText(R.id.verse, sb)
            rv.setInt(R.id.verse, "setMaxLines", lines)
            rv.setViewVisibility(R.id.verse, View.VISIBLE)
        }
        return rv
    }

    fun build(c: Context, opts: Bundle?): RemoteViews {
        val wNow = opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)?.takeIf { it > 0 } ?: 250
        val hNow = opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)?.takeIf { it > 0 } ?: 110
        if (Build.VERSION.SDK_INT >= 31) {
            // The launcher picks the best fit for the current size itself, so resizing needs no update from us.
            val m = model(c, 250)
            val map = HashMap<SizeF, RemoteViews>()
            map[SizeF(110f, 110f)] = render(c, Kind.SMALL, 110, m)
            map[SizeF(180f, 150f)] = render(c, Kind.MEDIUM, 150, m)
            map[SizeF(180f, 230f)] = render(c, Kind.TALL, 230, m)
            map[SizeF(180f, 320f)] = render(c, Kind.TALL, 320, m)
            return RemoteViews(map)
        }
        val m = model(c, wNow)
        return render(c, kindFor(wNow, hNow), hNow, m)
    }
}
