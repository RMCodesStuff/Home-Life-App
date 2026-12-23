package io.github.rmcodesstuff.homelife.widget

import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.math.roundToInt

/** One column of a weather strip: "wed" or "11pm", the icon, the temperature. */
class Column(val label: String, val icon: Int, val temp: Int, val word: String)

/** The cached forecast, read for one moment in the time of the place it is for. */
class Weather(private val wx: JSONObject, now: Instant) {
    private val local: LocalDateTime = LocalDateTime.ofEpochSecond(now.epochSecond + wx.optInt("off"), 0, ZoneOffset.UTC)

    val temp: Int? = if (wx.has("temp")) wx.optDouble("temp").roundToInt() else null
    val code: Int? = if (wx.has("code")) wx.optInt("code") else null
    val day: Boolean = wx.optBoolean("isDay", true)

    private class Day(val date: LocalDate, val code: Int, val hi: Int, val lo: Int)

    private val days: List<Day> = try {
        val a = wx.getJSONArray("daily")
        (0 until a.length()).map { i ->
            val d = a.getJSONArray(i)
            Day(LocalDate.parse(d.getString(0)), d.getInt(1), d.getDouble(2).roundToInt(), d.getDouble(3).roundToInt())
        }
    } catch (e: Exception) {
        emptyList()
    }

    private val today = days.firstOrNull { it.date == local.toLocalDate() }

    // `hi`/`lo` alone is what the previous version of the app cached
    val hi: Int? = today?.hi ?: if (wx.has("hi")) wx.optDouble("hi").roundToInt() else null
    val lo: Int? = today?.lo ?: if (wx.has("lo")) wx.optDouble("lo").roundToInt() else null

    /** Five days starting tomorrow, or none when the cache no longer reaches that far. */
    fun fiveDays(): List<Column> = days.filter { it.date > local.toLocalDate() }.take(5)
        .map { Column(shortDay(it.date), weatherIcon(it.code, true), it.hi, WidgetRender.weatherWord(it.code, true)) }
        .takeIf { it.size == 5 } ?: emptyList()

    /** Five hours, three apart, from the next full hour. */
    fun hours(): List<Column> = try {
        val a = wx.getJSONArray("hrs")
        val byTime = HashMap<LocalDateTime, Int>()
        for (i in 0 until a.length()) byTime[LocalDateTime.parse(a.getJSONArray(i).getString(0))] = i
        val first = local.withMinute(0).withSecond(0).withNano(0).plusHours(1)
        (0 until 5).mapNotNull { n ->
            val t = first.plusHours(n * 3L)
            val h = byTime[t]?.let { a.getJSONArray(it) } ?: return@mapNotNull null
            val isDay = h.optInt(3, if (t.hour in 7..18) 1 else 0) == 1
            val label = if (t.hour == 0) "12am" else if (t.hour == 12) "12pm" else clock(t.hour, 0)
            Column(label, weatherIcon(h.getInt(2), isDay), h.getDouble(1).roundToInt(), WidgetRender.weatherWord(h.getInt(2), isDay))
        }.takeIf { it.size == 5 } ?: emptyList()
    } catch (e: Exception) {
        emptyList()
    }
}

/** The same mapping as weatherIconName in js/icons.js. */
fun weatherIcon(code: Int?, day: Boolean): Int = when (code) {
    0 -> if (day) R.drawable.wx_sun else R.drawable.wx_moon
    1, 2 -> if (day) R.drawable.wx_partly_day else R.drawable.wx_partly_night
    45, 48 -> R.drawable.wx_fog
    51, 52, 53, 54, 55 -> R.drawable.wx_drizzle
    56, 57, 66, 67 -> R.drawable.wx_sleet
    in 61..65, in 80..82 -> R.drawable.wx_rain
    in 71..77, 85, 86 -> R.drawable.wx_snow
    else -> if (code != null && code >= 95) R.drawable.wx_thunder else R.drawable.wx_cloud
}
