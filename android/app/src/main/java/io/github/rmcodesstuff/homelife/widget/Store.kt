package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

const val HOME_URL = "https://rmcodesstuff.github.io/Home-Life-App/"

/** What the setup link carries that the widget needs. */
data class Setup(
    val name: String,
    val lat: Double,
    val lon: Double,
    val tz: String,
    val units: String,
    val calUrl: String,
    val calKey: String,
    val tripManual: ManualTrip? = null,
    val tripIgnore: List<Ignore> = emptyList(),
    /** Names of the calendars switched off in the app. */
    val hidden: Set<String> = emptySet(),
) {
    val metric get() = units == "metric"
    val hasCalendar get() = calUrl.isNotBlank() && calKey.isNotBlank()
    val zone: ZoneId get() = try { ZoneId.of(tz) } catch (e: Exception) { ZoneId.systemDefault() }
}

/** Why the last calendar request failed (stored instead of the message, which could hold the url and key). */
object CalProblem {
    const val KEY = "key"
    const val DOWN = "down"
    const val LINK = "link"
    /** The phone calendar is on, but there is nothing on the phone to read. */
    const val EMPTY = "empty"
}

/** Everything lives in private SharedPreferences. The widget only ever renders from this cache. */
object Store {
    const val WEATHER = "weather"
    const val CALENDAR = "calendar"
    const val PLAN = "plan"
    const val WEATHER_AT = "weatherAt"
    const val CAL_AT = "calAt"
    const val WEATHER_ERR = "weatherErr"
    const val CAL_ERR = "calErr"
    /** Set when the person turned the phone's calendar on. */
    const val PHONE_CAL = "phoneCal"
    /** "phone" when the cached events came from the phone, absent when they came from the script. */
    const val CAL_FROM = "calFrom"
    const val FROM_PHONE = "phone"

    private fun sp(c: Context) = c.applicationContext.getSharedPreferences("hl", Context.MODE_PRIVATE)

    fun str(c: Context, k: String): String? = sp(c).getString(k, null)
    fun long(c: Context, k: String): Long = sp(c).getLong(k, 0L)

    fun put(c: Context, vararg kv: Pair<String, Any?>) {
        val e = sp(c).edit()
        for ((k, v) in kv) when (v) {
            null -> e.remove(k)
            is String -> e.putString(k, v)
            is Long -> e.putLong(k, v)
            else -> e.putString(k, v.toString())
        }
        e.apply()
    }

    fun saveSetup(c: Context, s: Setup) {
        val manual = s.tripManual?.let {
            JSONObject().put("city", it.city).put("lat", it.lat).put("lon", it.lon)
                .put("departDate", it.departDate.toString()).put("returnDate", it.returnDate.toString()).toString()
        }
        val ignore = JSONArray()
        s.tripIgnore.forEach { ignore.put(JSONObject().put("id", it.id).put("city", it.city).put("until", it.until)) }
        put(c, "name" to s.name, "lat" to s.lat, "lon" to s.lon, "tz" to s.tz, "units" to s.units,
            "calUrl" to s.calUrl, "calKey" to s.calKey, "tripManual" to manual, "tripIgnore" to ignore.toString(), "hidden" to JSONArray(s.hidden).toString(),
            WEATHER to null, CALENDAR to null, WEATHER_AT to null, CAL_AT to null, WEATHER_ERR to null, CAL_ERR to null, CAL_FROM to null)
    }

    fun loadSetup(c: Context): Setup? {
        val lat = str(c, "lat")?.toDoubleOrNull() ?: return null
        val lon = str(c, "lon")?.toDoubleOrNull() ?: return null
        return Setup(str(c, "name") ?: "", lat, lon, str(c, "tz") ?: "", str(c, "units") ?: "imperial",
            str(c, "calUrl") ?: "", str(c, "calKey") ?: "",
            json(c, "tripManual")?.let { manualTripOf(it) }, ignoreList(str(c, "tripIgnore")), names(str(c, "hidden")))
    }

    private fun names(text: String?): Set<String> = try {
        val a = JSONArray(text ?: "[]")
        (0 until a.length()).map { a.getString(it) }.toSet()
    } catch (e: Exception) {
        emptySet()
    }

    fun json(c: Context, k: String): JSONObject? = try { str(c, k)?.let { JSONObject(it) } } catch (e: Exception) { null }

    /** Why the calendar failed, or null. Older versions stored a sentence. */
    fun calProblem(c: Context): String? {
        val e = str(c, CAL_ERR) ?: return null
        return when {
            e == CalProblem.KEY || e.contains("key didn't match") -> CalProblem.KEY
            e == CalProblem.LINK -> CalProblem.LINK
            e == CalProblem.EMPTY -> CalProblem.EMPTY
            else -> CalProblem.DOWN
        }
    }

    fun events(c: Context): List<CalEvent> = try {
        val a = JSONArray(str(c, CALENDAR) ?: "[]")
        (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            CalEvent(o.optString("t"), o.optString("l"), o.optString("s"), o.optString("e"), o.optBoolean("a"), o.optString("lb"))
        }
    } catch (e: Exception) {
        emptyList()
    }

    @Volatile private var airportCache: List<Airport>? = null

    /** assets/airports.json; empty when it is missing or unreadable, which just means "at home". */
    fun airports(c: Context): List<Airport> {
        airportCache?.let { return it }
        return try {
            val j = c.applicationContext.assets.open("airports.json").use { JSONObject(it.readBytes().toString(Charsets.UTF_8)) }
            val a = j.getJSONArray("a")
            val out = ArrayList<Airport>(a.length())
            for (i in 0 until a.length()) {
                val r = a.getJSONArray(i)
                out.add(Airport(r.getString(0), r.getString(1), r.getString(2), r.getString(3), r.getDouble(4), r.getDouble(5), r.getInt(6) == 1))
            }
            airportCache = out
            out
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** Away from home right now, from the cached calendar and the setup. */
    fun away(c: Context, s: Setup, now: Instant): Away? = try {
        Travel.where(events(c), { airports(c) }, s.lat, s.lon, s.zone, now, s.tripManual, s.tripIgnore)
    } catch (e: Exception) {
        null
    }
}

fun manualTripOf(o: JSONObject): ManualTrip? {
    val city = o.optString("city").take(80)
    val lat = o.optDouble("lat", Double.NaN)
    val lon = o.optDouble("lon", Double.NaN)
    val depart = parseDate(o.optString("departDate"))
    val ret = parseDate(o.optString("returnDate"))
    if (city.isBlank() || lat.isNaN() || lon.isNaN() || depart == null || ret == null || ret < depart) return null
    return ManualTrip(city, lat, lon, depart, ret)
}

/** Up to 20 hidden trips; ones that are over are dropped. */
fun ignoreList(text: String?, today: LocalDate? = null): List<Ignore> = try {
    val a = JSONArray(text ?: "[]")
    val all = (0 until a.length()).mapNotNull { i ->
        val o = a.optJSONObject(i) ?: return@mapNotNull null
        val until = o.optString("until")
        val id = o.optString("id").take(80)
        val city = o.optString("city").take(80)
        val date = parseDate(until)
        if (date == null || until.length != 10 || (id.isBlank() && city.isBlank()) || (today != null && date < today)) null
        else Ignore(id, city, until)
    }
    all.takeLast(20)
} catch (e: Exception) {
    emptyList()
}
