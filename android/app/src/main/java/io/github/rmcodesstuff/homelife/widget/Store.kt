package io.github.rmcodesstuff.homelife.widget

import android.content.Context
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
) {
    val metric get() = units == "metric"
    val hasCalendar get() = calUrl.isNotBlank() && calKey.isNotBlank()
    val zone: ZoneId get() = try { ZoneId.of(tz) } catch (e: Exception) { ZoneId.systemDefault() }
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
    const val CAL_COUNT = "calCount"

    private fun sp(c: Context) = c.applicationContext.getSharedPreferences("hl", Context.MODE_PRIVATE)

    fun str(c: Context, k: String): String? = sp(c).getString(k, null)
    fun long(c: Context, k: String): Long = sp(c).getLong(k, 0L)

    fun put(c: Context, vararg kv: Pair<String, Any?>) {
        val e = sp(c).edit()
        for ((k, v) in kv) when (v) {
            null -> e.remove(k)
            is String -> e.putString(k, v)
            is Long -> e.putLong(k, v)
            is Double -> e.putString(k, v.toString())
            else -> e.putString(k, v.toString())
        }
        e.apply()
    }

    fun saveSetup(c: Context, s: Setup) {
        put(c, "name" to s.name, "lat" to s.lat, "lon" to s.lon, "tz" to s.tz, "units" to s.units,
            "calUrl" to s.calUrl, "calKey" to s.calKey,
            WEATHER to null, CALENDAR to null, WEATHER_AT to null, CAL_AT to null, WEATHER_ERR to null, CAL_ERR to null, CAL_COUNT to null)
    }

    fun loadSetup(c: Context): Setup? {
        val lat = str(c, "lat")?.toDoubleOrNull() ?: return null
        val lon = str(c, "lon")?.toDoubleOrNull() ?: return null
        return Setup(str(c, "name") ?: "", lat, lon, str(c, "tz") ?: "", str(c, "units") ?: "imperial",
            str(c, "calUrl") ?: "", str(c, "calKey") ?: "")
    }
}
