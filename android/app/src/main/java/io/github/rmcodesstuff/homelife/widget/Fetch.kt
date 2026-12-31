package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import org.json.JSONException
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.util.Locale

/** Network calls and the phone's calendar (call from a background thread only). Results go to the cache; failures only set an error string. */
object Fetch {
    private const val TIMEOUT_MS = 90_000
    private const val MAX_BYTES = 2_000_000
    const val MAX_EVENTS = 250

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

    private fun spot(lat: Double, lon: Double) = String.format(Locale.US, "%.4f,%.4f", lat, lon)

    /** True when the cached forecast is not for where you are now (a flight landed, a trip ended). */
    fun moved(c: Context, now: Instant = Instant.now()): Boolean {
        val s = Store.loadSetup(c) ?: return false
        val away = Store.away(c, s, now)
        val cached = Store.json(c, Store.WEATHER) ?: return true
        return cached.optString("for") != spot(away?.lat ?: s.lat, away?.lon ?: s.lon)
    }

    /** Seven days for where you are: home, or the place a flight took you. */
    fun weather(c: Context, now: Instant = Instant.now()): Boolean {
        val s = Store.loadSetup(c) ?: return false
        val away = Store.away(c, s, now)
        val lat = away?.lat ?: s.lat
        val lon = away?.lon ?: s.lon
        return try {
            val url = String.format(Locale.US,
                "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f" +
                    "&current=temperature_2m,weather_code,is_day" +
                    "&hourly=temperature_2m,weather_code,is_day,precipitation_probability" +
                    "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
                    "&temperature_unit=%s&timezone=auto&forecast_days=7",
                lat, lon, if (s.metric) "celsius" else "fahrenheit")
            val j = JSONObject(get(url))
            val cur = j.getJSONObject("current")
            val off = j.optInt("utc_offset_seconds")
            val o = JSONObject()
            o.put("for", spot(lat, lon))
            o.put("place", (away?.city ?: s.name).lowercase(Locale.US))
            if (away != null) {
                o.put("zone", j.optString("timezone"))
                o.put("until", away.returnDate.toString())
            }
            o.put("off", off)
            if (!cur.isNull("temperature_2m")) o.put("temp", cur.getDouble("temperature_2m"))
            if (!cur.isNull("weather_code")) o.put("code", cur.getInt("weather_code"))
            o.put("isDay", cur.optInt("is_day", 1) == 1)

            val daily = j.getJSONObject("daily")
            val dates = daily.getJSONArray("time")
            val days = JSONArray()
            for (i in 0 until minOf(dates.length(), 7)) {
                val code = num(daily.optJSONArray("weather_code"), i) ?: continue
                val hi = num(daily.optJSONArray("temperature_2m_max"), i) ?: continue
                val lo = num(daily.optJSONArray("temperature_2m_min"), i) ?: continue
                days.put(JSONArray().put(dates.getString(i)).put(code.toInt()).put(hi).put(lo))
            }
            o.put("daily", days)

            // the next 36 hours, in the place's wall-clock time
            val hourly = j.getJSONObject("hourly")
            val times = hourly.getJSONArray("time")
            val from = LocalDateTime.ofEpochSecond(now.epochSecond + off, 0, ZoneOffset.UTC).withMinute(0).withSecond(0)
            val hours = JSONArray()
            for (i in 0 until times.length()) {
                if (hours.length() >= 36) break
                if (LocalDateTime.parse(times.getString(i)) < from) continue
                val temp = num(hourly.optJSONArray("temperature_2m"), i) ?: continue
                val code = num(hourly.optJSONArray("weather_code"), i) ?: continue
                hours.put(JSONArray().put(times.getString(i)).put(temp).put(code.toInt())
                    .put(num(hourly.optJSONArray("is_day"), i)?.toInt() ?: 1)
                    .put(num(hourly.optJSONArray("precipitation_probability"), i)?.toInt() ?: 0))
            }
            o.put("hrs", hours)
            Store.put(c, Store.WEATHER to o.toString(), Store.WEATHER_AT to System.currentTimeMillis(), Store.WEATHER_ERR to null)
            true
        } catch (e: Exception) {
            Store.put(c, Store.WEATHER_ERR to "down")
            false
        }
    }

    private class CalError(val problem: String) : Exception(problem)

    private fun problem(e: Exception): String = when {
        e is CalError -> e.problem
        e is JSONException -> CalProblem.LINK
        e is FileNotFoundException || e.message?.startsWith("http 4") == true -> CalProblem.LINK
        else -> CalProblem.DOWN
    }

    /** One event as it is cached, whichever calendar it came from. */
    fun event(title: String, location: String, start: String, end: String, allDay: Boolean): JSONObject =
        JSONObject().put("t", title.take(120)).put("l", location.take(200)).put("s", start).put("e", end).put("a", allDay)

    /** The phone's own calendar into the cache. When it can't be read, the events shown before stay. */
    private fun phone(c: Context, s: Setup, now: Instant): Boolean {
        val events = PhoneCalendar.events(c, s, now)
        if (events == null) {
            Store.put(c, Store.CAL_ERR to CalProblem.EMPTY)
            return false
        }
        Store.put(c, Store.CALENDAR to events.toString(), Store.CAL_AT to System.currentTimeMillis(), Store.CAL_ERR to null,
            Store.CAL_FROM to Store.FROM_PHONE)
        return true
    }

    /**
     * Same request as the web app's (js/calendar.js): key, days, and from for leave-by. Only what the widget needs is kept.
     * Without a link, or when the script can't be read, the phone's calendar stands in if it is switched on.
     */
    fun calendar(c: Context, now: Instant = Instant.now()): Boolean {
        val s = Store.loadSetup(c) ?: return false
        if (!s.hasCalendar) {
            if (PhoneCalendar.on(c)) return phone(c, s, now)
            if (Store.str(c, Store.CAL_FROM) == null) Store.put(c, Store.CALENDAR to null, Store.CAL_AT to null)
            Store.put(c, Store.CAL_ERR to null)
            return false
        }
        return try {
            val away = Store.away(c, s, now)
            val url = s.calUrl + "?key=" + URLEncoder.encode(s.calKey, "UTF-8") + "&days=14&from=" +
                spot(away?.lat ?: s.lat, away?.lon ?: s.lon)
            val j = JSONObject(get(url))
            if (!j.optBoolean("ok", true)) {
                throw CalError(if (j.optString("error") == "unauthorized") CalProblem.KEY else CalProblem.LINK)
            }
            val src = j.getJSONArray("events")
            val out = JSONArray()
            for (i in 0 until src.length()) {
                if (out.length() >= MAX_EVENTS) break
                val e = src.optJSONObject(i) ?: continue
                val start = e.optString("start")
                if (start.isEmpty() || e.optString("calendar") in s.hidden) continue
                val o = event(e.optString("title", ""), e.optString("location", ""), start, e.optString("end", start),
                    e.optBoolean("allDay", false))
                val lb = e.optJSONObject("travel")?.optString("leaveBy", "") ?: ""
                if (lb.isNotEmpty()) o.put("lb", lb)
                out.put(o)
            }
            Store.put(c, Store.CALENDAR to out.toString(), Store.CAL_AT to System.currentTimeMillis(), Store.CAL_ERR to null,
                Store.CAL_FROM to null)
            true
        } catch (e: Exception) {
            if (PhoneCalendar.on(c)) return phone(c, s, now)
            Store.put(c, Store.CAL_ERR to problem(e))
            false
        }
    }

    /** True when what is cached is the script's answer and the last request worked. */
    private fun scriptWorks(c: Context) =
        Store.str(c, Store.CALENDAR) != null && Store.str(c, Store.CAL_FROM) == null && Store.str(c, Store.CAL_ERR) == null

    /** Weather and/or calendar, then weather once more if the calendar says you are somewhere else. */
    fun run(c: Context, weather: Boolean, calendar: Boolean, after: () -> Unit = {}) {
        // the phone answers at once and the script can take over a minute. A weather run keeps the phone's events fresh.
        val s = Store.loadSetup(c)
        val phoneFirst = if (calendar) !scriptWorks(c) else Store.str(c, Store.CAL_FROM) == Store.FROM_PHONE
        if (s != null && phoneFirst && PhoneCalendar.on(c)) {
            phone(c, s, Instant.now())
            after()
        }
        if (weather) { weather(c); after() }
        if (calendar) {
            calendar(c)
            if (Store.str(c, Store.WEATHER_ERR) == null && moved(c)) weather(c)
            after()
        }
    }
}
