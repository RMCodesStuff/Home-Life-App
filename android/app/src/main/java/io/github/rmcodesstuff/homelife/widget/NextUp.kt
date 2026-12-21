package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.util.Locale

/** "9am", "10:30am", "4:35pm" (the web app's clock style). */
fun clock(h24: Int, m: Int): String {
    val h = if (h24 % 12 == 0) 12 else h24 % 12
    return h.toString() + (if (m == 0) "" else String.format(Locale.US, ":%02d", m)) + (if (h24 < 12) "am" else "pm")
}

/** One line of the "up next" list. `attention` rows open the setup screen when tapped. */
class Row(val text: String, val attention: Boolean = false, val muted: Boolean = false)

/** ISO with an offset or Z, or a bare local date-time (read in `zone`). Null when it is neither. */
private fun instant(s: String, zone: ZoneId): Instant? {
    if (s.isEmpty()) return null
    return try { OffsetDateTime.parse(s).toInstant() } catch (e: Exception) {
        try { LocalDateTime.parse(s).atZone(zone).toInstant() } catch (e2: Exception) { null }
    }
}

private fun dateOf(s: String): LocalDate? = try { LocalDate.parse(s.take(10)) } catch (e: Exception) { null }

/** The "up next" lines, from cached data only: plan stops on a plan day, then timed calendar events today and tomorrow. */
object NextUp {
    fun rows(c: Context, setup: Setup, now: Instant, max: Int): List<Row> {
        val out = ArrayList<Row>()
        planStops(c, now, max).forEach { out.add(Row(it)) }
        val cal = calendar(c, setup, now, max - out.size)
        cal.forEach { out.add(Row(it)) }
        if (out.isEmpty()) allDay(c, setup, now)?.let { out.add(Row(it)) }
        return out
    }

    private fun planStops(c: Context, now: Instant, max: Int): List<String> {
        val text = Store.str(c, Store.PLAN) ?: return emptyList()
        return try {
            val plan = JSONObject(text)
            val zdt = now.atZone(ZoneId.of(plan.getString("tz")))
            val date = zdt.toLocalDate().toString()
            val hm = String.format(Locale.US, "%02d:%02d", zdt.hour, zdt.minute)
            val days = plan.getJSONArray("days")
            val found = ArrayList<Pair<String, String>>()
            for (i in 0 until days.length()) {
                val d = days.getJSONObject(i)
                if (d.getString("date") != date) continue
                val items = d.optJSONArray("items") ?: break
                for (j in 0 until items.length()) {
                    val item = items.getJSONObject(j)
                    val t = item.getString("time")
                    if (t >= hm) found.add(Pair(t, item.getString("title").lowercase(Locale.US)))
                }
            }
            found.sortBy { it.first }
            found.take(max).map { clock(it.first.substring(0, 2).toInt(), it.first.substring(3, 5).toInt()) + " " + it.second }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun calendar(c: Context, setup: Setup, now: Instant, max: Int): List<String> {
        if (max <= 0) return emptyList()
        val text = Store.str(c, Store.CALENDAR) ?: return emptyList()
        return try {
            val arr = JSONArray(text)
            val zone = setup.zone
            val today = now.atZone(zone).toLocalDate()
            class Ev(val start: Instant, val title: String, val leaveBy: Instant?)
            val evs = ArrayList<Ev>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                if (o.optBoolean("a", false)) continue
                val st = instant(o.optString("s"), zone) ?: continue
                evs.add(Ev(st, o.optString("t"), instant(o.optString("lb"), zone)))
            }
            evs.sortBy { it.start }
            val out = ArrayList<String>()
            for (e in evs) {
                if (out.size >= max) break
                if (!e.start.isAfter(now)) continue
                val z = e.start.atZone(zone)
                val day = z.toLocalDate()
                val label = when (day) {
                    today -> "today"
                    today.plusDays(1) -> "tomorrow"
                    else -> day.dayOfWeek.name.take(3).lowercase(Locale.US)
                }
                var s = label + " " + clock(z.hour, z.minute) + " " + e.title.lowercase(Locale.US)
                val lb = e.leaveBy
                if (lb != null && lb.isAfter(now)) {
                    val l = lb.atZone(zone)
                    val h = if (l.hour % 12 == 0) 12 else l.hour % 12
                    s += String.format(Locale.US, " · leave %d:%02d", h, l.minute)
                }
                out.add(s)
            }
            out
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** One all-day event (a trip or a stay) covering today or tomorrow, shown only when nothing timed is left. */
    private fun allDay(c: Context, setup: Setup, now: Instant): String? {
        val text = Store.str(c, Store.CALENDAR) ?: return null
        return try {
            val arr = JSONArray(text)
            val today = now.atZone(setup.zone).toLocalDate()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                if (!o.optBoolean("a", false)) continue
                val s = dateOf(o.optString("s")) ?: continue
                val e = dateOf(o.optString("e")) ?: s.plusDays(1)
                if (!s.isAfter(today) && e.isAfter(today)) return "all day · " + o.optString("t").lowercase(Locale.US)
            }
            null
        } catch (ex: Exception) {
            null
        }
    }
}
