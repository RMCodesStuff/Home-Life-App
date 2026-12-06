package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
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
            Store.put(c, Store.WEATHER to o.toString(), Store.WEATHER_AT to System.currentTimeMillis(), Store.WEATHER_ERR to null)
            true
        } catch (e: Exception) {
            Store.put(c, Store.WEATHER_ERR to "weather: ${e.message ?: e.javaClass.simpleName}")
            false
        }
    }

    /** Same request as the web app's bridge call (js/calendar.js), days=2. Only the fields the widget needs are cached. */
    fun calendar(c: Context): Boolean {
        val s = Store.loadSetup(c) ?: return false
        if (!s.hasCalendar) {
            Store.put(c, Store.CALENDAR to null, Store.CAL_ERR to null)
            return false
        }
        return try {
            val url = s.calUrl + (if (s.calUrl.contains("?")) "&" else "?") + "key=" + URLEncoder.encode(s.calKey, "UTF-8") + "&days=2"
            val j = JSONObject(get(url))
            if (!j.optBoolean("ok", true)) throw IOException(j.optString("error", "error"))
            val src = j.optJSONArray("events") ?: JSONArray()
            val out = JSONArray()
            for (i in 0 until minOf(src.length(), 200)) {
                val e = src.optJSONObject(i) ?: continue
                val start = e.optString("start")
                if (start.isEmpty()) continue
                val o = JSONObject()
                o.put("t", e.optString("title", "").take(120))
                o.put("s", start)
                o.put("e", e.optString("end", start))
                o.put("a", e.optBoolean("allDay", false))
                val lb = e.optJSONObject("travel")?.optString("leaveBy", "") ?: ""
                if (lb.isNotEmpty()) o.put("lb", lb)
                out.put(o)
            }
            Store.put(c, Store.CALENDAR to out.toString(), Store.CAL_AT to System.currentTimeMillis(), Store.CAL_ERR to null)
            true
        } catch (e: Exception) {
            Store.put(c, Store.CAL_ERR to "calendar: ${e.message ?: e.javaClass.simpleName}")
            false
        }
    }
}
