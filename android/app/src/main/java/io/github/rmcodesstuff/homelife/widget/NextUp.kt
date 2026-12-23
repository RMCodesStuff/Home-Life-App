package io.github.rmcodesstuff.homelife.widget

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.TextStyle
import java.util.Locale

// What comes next, grouped by day, from cached data. Plain Kotlin so it can be tested.

/** "9am", "10:30am", "noon", "midnight". */
fun clock(h24: Int, m: Int): String {
    if (m == 0 && h24 == 12) return "noon"
    if (m == 0 && h24 == 0) return "midnight"
    val h = if (h24 % 12 == 0) 12 else h24 % 12
    return h.toString() + (if (m == 0) "" else String.format(Locale.US, ":%02d", m)) + (if (h24 < 12) "am" else "pm")
}

fun weekday(d: LocalDate): String = d.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.US).lowercase(Locale.US)
fun shortDay(d: LocalDate): String = weekday(d).take(3)

/** "today", "tomorrow", "friday", and further than a week out "friday, jan 8". */
fun dayName(d: LocalDate, today: LocalDate): String = when {
    d == today -> "today"
    d == today.plusDays(1) -> "tomorrow"
    d < today.plusDays(7) -> weekday(d)
    else -> weekday(d) + ", " + d.month.getDisplayName(TextStyle.SHORT, Locale.US).lowercase(Locale.US) + " " + d.dayOfMonth
}

/** A stop of a trip plan, already placed in time. */
data class Stop(val start: Instant, val title: String)

/** One event line: "7:45am" or "now", the title, and "leave 7:20" for the next departure only. */
data class EventRow(val time: String, val title: String, val leave: String? = null)

/** One day with something on it. `label` is "today" (or "today · plan title"); `allDay` sits beside it. */
data class DayGroup(val date: LocalDate, val label: String, val allDay: String, val rows: List<EventRow>)

object NextUp {
    private const val LOOK_AHEAD_DAYS = 14L

    /** `zoneFor` is the zone you will be in on a date (away dates read in that place's time). */
    fun groups(
        events: List<CalEvent>, planTitle: String, stops: List<Stop>, now: Instant,
        zoneFor: (LocalDate) -> ZoneId, homeZone: ZoneId,
    ): List<DayGroup> {
        val today = now.atZone(zoneFor(now.atZone(homeZone).toLocalDate())).toLocalDate()
        val last = today.plusDays(LOOK_AHEAD_DAYS)

        class Item(val at: ZonedDateTime, val date: LocalDate, val running: Boolean, val title: String, val leaveBy: Instant?)

        fun local(t: Instant): ZonedDateTime = t.atZone(zoneFor(t.atZone(homeZone).toLocalDate()))
        val items = ArrayList<Item>()
        for (e in events) {
            if (e.allDay) continue
            val start = parseInstant(e.start, homeZone) ?: continue
            val end = parseInstant(e.end, homeZone)?.takeIf { it.isAfter(start) } ?: start
            val running = !start.isAfter(now) && end.isAfter(now)
            if (!running && !start.isAfter(now)) continue // finished
            val at = local(start)
            val date = if (running) today else at.toLocalDate()
            if (date > last) continue
            items.add(Item(at, date, running, e.title.ifBlank { "busy" }, parseInstant(e.leaveBy, homeZone)))
        }
        var planDay: LocalDate? = null
        for (s in stops) {
            if (s.start.isBefore(now)) continue
            val at = local(s.start)
            if (at.toLocalDate() != today) continue
            planDay = today
            if (items.none { it.at.toInstant() == s.start && it.title.equals(s.title, true) }) {
                items.add(Item(at, today, false, s.title, null))
            }
        }
        items.sortWith(compareBy<Item> { !it.running }.thenBy { it.at.toInstant() })
        val leaver = items.firstOrNull { it.leaveBy != null && it.leaveBy.isAfter(now) }

        // all-day events by the days they cover (end is the day after the last)
        val allDay = HashMap<LocalDate, ArrayList<String>>()
        for (e in events) {
            if (!e.allDay) continue
            val s = parseDate(e.start) ?: continue
            val end = parseDate(e.end)?.takeIf { it > s } ?: s.plusDays(1)
            var d = maxOf(s, today)
            while (d < end && d <= last) {
                allDay.getOrPut(d) { ArrayList() }.add(e.title.ifBlank { "busy" })
                d = d.plusDays(1)
            }
        }

        // a day is listed when it has something timed; today also for an all-day event alone
        val days = items.map { it.date }.toMutableSet()
        if (today in allDay) days.add(today)
        if (items.isEmpty() && days.isEmpty()) allDay.keys.minOrNull()?.let { days.add(it) }

        val said = HashSet<String>()
        return days.sorted().map { d ->
            var label = dayName(d, today)
            if (d == planDay && planTitle.isNotBlank()) label += " · $planTitle"
            val extra = allDay[d].orEmpty().filter { said.add(it) }.joinToString(", ")
            DayGroup(d, label, extra, items.filter { it.date == d }.map {
                val leave = if (it === leaver) {
                    val l = local(it.leaveBy!!)
                    val h = if (l.hour % 12 == 0) 12 else l.hour % 12
                    String.format(Locale.US, "leave %d:%02d", h, l.minute)
                } else null
                EventRow(if (it.running) "now" else clock(it.at.hour, it.at.minute), it.title, leave)
            })
        }
    }
}
