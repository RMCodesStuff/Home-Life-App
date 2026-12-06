package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.LocalDate

class VerseText(val ref: String, val text: String)

/** Same slot and special-day rules as data/verses.json describes (a leap-year calendar, Jan 1 = slot 0). */
object Verse {
    @Volatile private var cached: JSONObject? = null

    private fun load(c: Context): JSONObject? {
        cached?.let { return it }
        return try {
            val j = c.applicationContext.assets.open("verses.json").use { JSONObject(it.readBytes().toString(Charsets.UTF_8)) }
            cached = j
            j
        } catch (e: Exception) {
            null // asset missing or unreadable: the verse line hides
        }
    }

    fun easter(year: Int): LocalDate {
        val a = year % 19
        val b = year / 100
        val c = year % 100
        val d = b / 4
        val e = b % 4
        val f = (b + 8) / 25
        val g = (b - f + 1) / 3
        val h = (19 * a + b - d - g + 15) % 30
        val i = c / 4
        val k = c % 4
        val l = (32 + 2 * e + 2 * i - h - k) % 7
        val m = (a + 11 * h + 22 * l) / 451
        val month = (h + l - 7 * m + 114) / 31
        val day = (h + l - 7 * m + 114) % 31 + 1
        return LocalDate.of(year, month, day)
    }

    fun thanksgiving(year: Int): LocalDate {
        val first = LocalDate.of(year, 11, 1)
        val offset = (DayOfWeek.THURSDAY.value - first.dayOfWeek.value + 7) % 7
        return first.plusDays((offset + 21).toLong())
    }

    fun slot(date: LocalDate): Int = LocalDate.of(2024, date.monthValue, date.dayOfMonth).dayOfYear - 1

    fun forDate(c: Context, date: LocalDate): VerseText? {
        val j = load(c) ?: return null
        val easter = easter(date.year)
        val key = when (date) {
            easter.minusDays(7) -> "palm-sunday"
            easter.minusDays(2) -> "good-friday"
            easter -> "easter"
            thanksgiving(date.year) -> "thanksgiving"
            else -> null
        }
        val special = if (key != null) j.optJSONObject("special")?.optJSONObject(key) else null
        val o = special ?: j.optJSONArray("days")?.optJSONObject(slot(date)) ?: return null
        val ref = o.optString("ref")
        val text = o.optString("text")
        return if (ref.isBlank() || text.isBlank()) null else VerseText(ref, text)
    }
}
