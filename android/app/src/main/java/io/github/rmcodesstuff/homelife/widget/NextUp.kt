package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

/** "9am", "10:30am", "4:35pm" (the web app's clock style). */
fun clock(h24: Int, m: Int): String {
    val h = if (h24 % 12 == 0) 12 else h24 % 12
    return h.toString() + (if (m == 0) "" else String.format(Locale.US, ":%02d", m)) + (if (h24 < 12) "am" else "pm")
}

private fun instant(s: String): Instant? = try { OffsetDateTime.parse(s).toInstant() } catch (e: Exception) { null }

/** The "next up" line from cached data only. Plan stop on a plan day, else the next timed calendar event, else tomorrow's first. */
object NextUp {
    fun line(c: Context, setup: Setup, now: Instant): String? = planStop(c, now) ?: calendarEvent(c, setup, now)

    private fun planStop(c: Context, now: Instant): String? {
        val text = Store.str(c, Store.PLAN) ?: return null
        return try {
            val plan = JSONObject(text)
            val zdt = now.atZone(ZoneId.of(plan.getString("tz")))
            val date = zdt.toLocalDate().toString()
            val hm = String.format(Locale.US, "%02d:%02d", zdt.hour, zdt.minute)
            val days = plan.getJSONArray("days")
            for (i in 0 until days.length()) {
                val d = days.getJSONObject(i)
                if (d.getString("date") != date) continue
                val items = d.optJSONArray("items") ?: return null
                var best: JSONObject? = null
                for (j in 0 until items.length()) {
                    val item = items.getJSONObject(j)
                    val t = item.getString("time")
                    if (t >= hm && (best == null || t < best.getString("time"))) best = item
                }
                val b = best ?: return null
                val t = b.getString("time")
                return clock(t.substring(0, 2).toInt(), t.substring(3, 5).toInt()) + " " + b.getString("title").lowercase(Locale.US)
            }
            null
        } catch (e: Exception) {
            null
        }
    }

    private fun calendarEvent(c: Context, setup: Setup, now: Instant): String? {
        val text = Store.str(c, Store.CALENDAR) ?: return null
        return try {
            val arr = JSONArray(text)
            val zone = setup.zone
            val today = now.atZone(zone).toLocalDate()
            val tomorrow = today.plusDays(1)
            class Ev(val start: Instant, val title: String, val leaveBy: Instant?)
            val evs = ArrayList<Ev>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                if (o.optBoolean("a", false)) continue
                val st = instant(o.optString("s")) ?: continue
                evs.add(Ev(st, o.optString("t"), instant(o.optString("lb"))))
            }
            evs.sortBy { it.start }
            fun fmt(e: Ev): String {
                val z = e.start.atZone(zone)
                var s = clock(z.hour, z.minute) + " " + e.title.lowercase(Locale.US)
                val lb = e.leaveBy
                if (lb != null && lb.isAfter(now)) {
                    val l: ZonedDateTime = lb.atZone(zone)
                    val h = if (l.hour % 12 == 0) 12 else l.hour % 12
                    s += String.format(Locale.US, " · leave %d:%02d", h, l.minute)
                }
                return s
            }
            evs.firstOrNull { it.start.isAfter(now) && it.start.atZone(zone).toLocalDate() == today }?.let { return fmt(it) }
            evs.firstOrNull { it.start.atZone(zone).toLocalDate() == tomorrow }?.let { return "tomorrow " + fmt(it) }
            null
        } catch (e: Exception) {
            null
        }
    }
}
