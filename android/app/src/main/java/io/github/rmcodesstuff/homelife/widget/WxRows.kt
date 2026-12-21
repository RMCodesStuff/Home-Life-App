package io.github.rmcodesstuff.homelife.widget

import org.json.JSONObject
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.math.roundToInt

/** Muted weather rows that fill the middle of a tall widget: tonight, tomorrow, later today. Cached forecast only. */
object WxRows {
    private class Hour(val at: LocalDateTime, val temp: Double, val code: Int)

    fun rows(wx: JSONObject, now: Instant): List<Row> {
        return try {
            val deg = "\u00b0"
            if (!wx.has("off")) return emptyList()
            val local = LocalDateTime.ofEpochSecond(now.epochSecond + wx.getInt("off"), 0, ZoneOffset.UTC)
            val hours = ArrayList<Hour>()
            val arr = wx.optJSONArray("hrs")
            if (arr != null) for (i in 0 until arr.length()) {
                val h = arr.getJSONArray(i)
                hours.add(Hour(LocalDateTime.parse(h.getString(0)), h.getDouble(1), h.getInt(2)))
            }
            val out = ArrayList<Row>()

            // tonight: the overnight low from this evening (or now, if it is already night) to 8am
            val today = local.toLocalDate()
            val thisHour = local.withMinute(0).withSecond(0).withNano(0)
            val nightStart: LocalDateTime
            val nightEnd: LocalDateTime
            if (local.hour < 8) { nightStart = thisHour; nightEnd = today.atTime(8, 0) }
            else { nightStart = maxOf(today.atTime(18, 0), thisHour); nightEnd = today.plusDays(1).atTime(8, 0) }
            val night = hours.filter { !it.at.isBefore(nightStart) && it.at.isBefore(nightEnd) }
            if (night.size >= 3) {
                val low = night.minOf { it.temp }.roundToInt()
                val rep = night.firstOrNull { it.at.hour >= 21 } ?: night.first()
                val word = WidgetRender.weatherWord(rep.code, false)
                out.add(Row("tonight \u00b7 low $low$deg" + (if (word.isEmpty()) "" else " \u00b7 $word"), muted = true))
            }

            // tomorrow, from the daily forecast
            if (wx.has("d1hi")) {
                val word = WidgetRender.weatherWord(if (wx.has("d1code")) wx.getInt("d1code") else null, true)
                var s = "tomorrow \u00b7 ${wx.getDouble("d1hi").roundToInt()}$deg" + (if (word.isEmpty()) "" else " $word")
                if (wx.has("d1pop")) s += " \u00b7 ${wx.getInt("d1pop")}% rain"
                out.add(Row(s, muted = true))
            }

            // later today: up to three upcoming hours, three hours apart (3pm, 6pm, 9pm)
            val later = hours.filter { it.at.toLocalDate() == today && it.at.isAfter(local) && it.at.hour % 3 == 0 }.take(3)
            if (later.isNotEmpty()) {
                out.add(Row("later today \u00b7 " + later.joinToString(" \u00b7 ") { clock(it.at.hour, 0) + " " + it.temp.roundToInt() + deg }, muted = true))
            }
            out
        } catch (e: Exception) {
            emptyList()
        }
    }
}
