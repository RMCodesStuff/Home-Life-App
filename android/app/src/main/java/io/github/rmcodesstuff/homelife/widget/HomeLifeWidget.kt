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
import android.util.TypedValue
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

    private fun weatherWord(code: Int?, day: Boolean): String = when (code) {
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

    fun build(c: Context, opts: Bundle?): RemoteViews {
        val rv = RemoteViews(c.packageName, R.layout.widget)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val refresh = Intent(c, HomeLifeWidget::class.java).setAction(ACTION_REFRESH)
        rv.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 1, refresh, flags))

        val setup = Store.loadSetup(c)
        if (setup == null) {
            rv.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 2, Intent(c, SetupActivity::class.java), flags))
            rv.setTextViewText(R.id.place, "home life")
            rv.setTextViewText(R.id.updated, "")
            rv.setTextViewText(R.id.temp, "")
            rv.setTextViewText(R.id.cond, "open the widget app to set up")
            rv.setTextViewText(R.id.hilo, "")
            rv.setTextViewText(R.id.next, "")
            rv.setViewVisibility(R.id.verse, View.GONE)
            return rv
        }
        val open = Intent(Intent.ACTION_VIEW, Uri.parse(HOME_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        rv.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 3, open, flags))

        val wDp = opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)?.takeIf { it > 0 } ?: 250
        val hDp = opts?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)?.takeIf { it > 0 } ?: 110
        val narrow = wDp < 180

        val now = Instant.now()
        rv.setTextViewText(R.id.place, setup.name.lowercase(Locale.US))
        val wx = try { Store.str(c, Store.WEATHER)?.let { JSONObject(it) } } catch (e: Exception) { null }
        val weatherAt = Store.long(c, Store.WEATHER_AT)
        val deg = if (setup.metric) "°" else "°"
        if (wx == null) {
            rv.setTextViewText(R.id.temp, "--$deg")
            rv.setTextViewText(R.id.cond, if (Store.str(c, Store.WEATHER_ERR) != null) "offline" else "loading…")
            rv.setTextViewText(R.id.hilo, "")
            rv.setTextViewText(R.id.updated, "")
        } else {
            rv.setTextViewText(R.id.temp, if (wx.has("temp")) "${wx.getDouble("temp").roundToInt()}$deg" else "--$deg")
            rv.setTextViewText(R.id.cond, weatherWord(if (wx.has("code")) wx.getInt("code") else null, wx.optBoolean("isDay", true)))
            val hilo = StringBuilder()
            if (wx.has("hi")) hilo.append("H ").append(wx.getDouble("hi").roundToInt()).append(deg)
            if (wx.has("lo")) hilo.append(if (hilo.isEmpty()) "" else " · ").append("L ").append(wx.getDouble("lo").roundToInt()).append(deg)
            if (wx.optInt("pop", 0) >= 30 && wDp >= 250) hilo.append(" · ").append(wx.getInt("pop")).append("% rain")
            rv.setTextViewText(R.id.hilo, hilo.toString())
            var upd = if (weatherAt > 0) DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(weatherAt)).lowercase(Locale.US) else ""
            if (Store.str(c, Store.WEATHER_ERR) != null) upd = (upd + " · offline").trim()
            rv.setTextViewText(R.id.updated, upd)
        }
        rv.setViewVisibility(R.id.updated, if (narrow) View.GONE else View.VISIBLE)
        rv.setViewVisibility(R.id.wx_col, if (narrow) View.GONE else View.VISIBLE)
        rv.setTextViewTextSize(R.id.temp, TypedValue.COMPLEX_UNIT_SP, if (hDp < 135 || narrow) 32f else 40f)

        val next = NextUp.line(c, setup, now)
        rv.setTextViewText(R.id.next, next ?: "nothing else on today")

        val verse = Verse.forDate(c, now.atZone(setup.zone).toLocalDate())
        if (verse == null || hDp < 135) {
            rv.setViewVisibility(R.id.verse, View.GONE)
        } else {
            val sb = SpannableStringBuilder(verse.ref)
            sb.setSpan(StyleSpan(Typeface.BOLD), 0, verse.ref.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            sb.append("  ").append(verse.text)
            rv.setTextViewText(R.id.verse, sb)
            rv.setInt(R.id.verse, "setMaxLines", if (hDp < 170) 2 else if (hDp < 230) 4 else 7)
            rv.setViewVisibility(R.id.verse, View.VISIBLE)
        }
        return rv
    }
}
