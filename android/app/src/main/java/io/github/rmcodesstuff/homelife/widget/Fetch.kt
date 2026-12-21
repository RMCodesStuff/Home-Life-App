package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import org.json.JSONException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.net.URL
import java.net.URLEncoder
import java.util.Locale

/** Network calls (call from a background thread only). Results go to the cache; failures only set an error string. */
object Fetch {
    private const val TIMEOUT_MS = 90_000
    private const val MAX_BYTES = 2_000_000

    private fun get(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            conn.instanceFollowRedirects = true
            conn.setRequestProperty("User-Agent", "HomeLifeWidget")
            conn.setRequestProperty("Accept", "application/json")
            val code = conn.responseCode
            if (code !in 200..299) throw IOException("http $code")
            val bytes = conn.inputStream.use { it.readBytes() }
            if (bytes.size > MAX_BYTES) throw IOException("response too big")
            return String(bytes, Charsets.UTF_8)
        } finally {
            conn.disconnect()
        }
    }

    private fun num(a: JSONArray?, i: Int): Double? =
        if (a == null || a.isNull(i)) null else a.optDouble(i).takeIf { !it.isNaN() }

    fun weather(c: Context): Boolean {
        val s = Store.loadSetup(c) ?: return false
        return try {
            val url = String.format(Locale.US,
                "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f" +
                    "&current=temperature_2m,apparent_temperature,weather_code,is_day" +
                    "&hourly=temperature_2m,weather_code" +
                    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
                    "&temperature_unit=%s&timezone=auto&forecast_days=2",
                s.lat, s.lon, if (s.metric) "celsius" else "fahrenheit")
            val j = JSONObject(get(url))
            val cur = j.getJSONObject("current")
            val daily = j.optJSONObject("daily")
            val o = JSONObject()
            if (!cur.isNull("temperature_2m")) o.put("temp", cur.getDouble("temperature_2m"))
            if (!cur.isNull("apparent_temperature")) o.put("feels", cur.getDouble("apparent_temperature"))
            if (!cur.isNull("weather_code")) o.put("code", cur.getInt("weather_code"))
            o.put("isDay", cur.optInt("is_day", 1) == 1)
            num(daily?.optJSONArray("temperature_2m_max"), 0)?.let { o.put("hi", it) }
            num(daily?.optJSONArray("temperature_2m_min"), 0)?.let { o.put("lo", it) }
            num(daily?.optJSONArray("precipitation_probability_max"), 0)?.let { o.put("pop", it.toInt()) }
            // tomorrow, and the next ~48 hours (local wall-clock times), for the widget's weather rows
            num(daily?.optJSONArray("temperature_2m_max"), 1)?.let { o.put("d1hi", it) }
            daily?.optJSONArray("weather_code")?.let { if (it.length() > 1 && !it.isNull(1)) o.put("d1code", it.optInt(1)) }
            num(daily?.optJSONArray("precipitation_probability_max"), 1)?.let { o.put("d1pop", it.toInt()) }
            if (j.has("utc_offset_seconds")) o.put("off", j.optInt("utc_offset_seconds"))
            val ht = j.optJSONObject("hourly")
            val times = ht?.optJSONArray("time")
            val temps = ht?.optJSONArray("temperature_2m")
            val codes = ht?.optJSONArray("weather_code")
            if (times != null && temps != null && codes != null) {
                val hrs = JSONArray()
                for (i in 0 until minOf(times.length(), temps.length(), codes.length(), 48)) {
                    if (temps.isNull(i) || codes.isNull(i)) continue
                    hrs.put(JSONArray().put(times.getString(i)).put(temps.getDouble(i)).put(codes.getInt(i)))
                }
                o.put("hrs", hrs)
            }
            Store.put(c, Store.WEATHER to o.toString(), Store.WEATHER_AT to System.currentTimeMillis(), Store.WEATHER_ERR to null)
            true
        } catch (e: Exception) {
            Store.put(c, Store.WEATHER_ERR to (e.message ?: e.javaClass.simpleName))
            false
        }
    }

    private class CalError(msg: String) : Exception(msg)

    private fun calendarMessage(e: Exception): String = when {
        e is CalError -> e.message ?: "calendar error"
        e is SocketTimeoutException -> "the google script took longer than 90 seconds to answer. it is usually quicker on the next try."
        e is UnknownHostException || e is ConnectException -> "couldn't reach the calendar link. check your connection."
        e is JSONException -> "the calendar link didn't return calendar data. check that the url is the full web app url (it ends in /exec)."
        e.message?.startsWith("http 40") == true -> "the calendar link answered ${e.message?.removePrefix("http ")}. redeploy the web app with \"who has access\" set to anyone."
        e.message?.startsWith("http ") == true -> "the calendar link answered ${e.message?.removePrefix("http ")}. check the url and redeploy."
        else -> "something went wrong reaching your calendar (${e.message ?: e.javaClass.simpleName})."
    }

    /** Same request as the web app's bridge call (js/calendar.js), days=2. Only the fields the widget needs are cached. */
    fun calendar(c: Context): Boolean {
        val s = Store.loadSetup(c) ?: return false
        if (!s.hasCalendar) {
            Store.put(c, Store.CALENDAR to null, Store.CAL_ERR to null, Store.CAL_COUNT to null, Store.CAL_AT to null)
            return false
        }
        return try {
            val url = s.calUrl + (if (s.calUrl.contains("?")) "&" else "?") + "key=" + URLEncoder.encode(s.calKey, "UTF-8") + "&days=2"
            val j = JSONObject(get(url))
            if (!j.optBoolean("ok", true)) {
                if (j.optString("error") == "unauthorized") {
                    throw CalError("your calendar key didn't match. in home life on a device where your day shows events, copy the setup link again and paste it here.")
                }
                throw CalError("the calendar link answered with an error (${j.optString("error", "unknown")}).")
            }
            val src = j.optJSONArray("events") ?: JSONArray()
            val out = JSONArray()
            var timed = 0
            for (i in 0 until minOf(src.length(), 60)) {
                val e = src.optJSONObject(i) ?: continue
                val start = e.optString("start")
                if (start.isEmpty()) continue
                val o = JSONObject()
                o.put("t", e.optString("title", "").take(120))
                o.put("s", start)
                o.put("e", e.optString("end", start))
                val allDay = e.optBoolean("allDay", false)
                o.put("a", allDay)
                if (!allDay) timed++
                val lb = e.optJSONObject("travel")?.optString("leaveBy", "") ?: ""
                if (lb.isNotEmpty()) o.put("lb", lb)
                out.put(o)
            }
            Store.put(c, Store.CALENDAR to out.toString(), Store.CAL_AT to System.currentTimeMillis(),
                Store.CAL_COUNT to out.length().toLong(), Store.CAL_ERR to null)
            true
        } catch (e: Exception) {
            Store.put(c, Store.CAL_ERR to calendarMessage(e))
            false
        }
    }
}
