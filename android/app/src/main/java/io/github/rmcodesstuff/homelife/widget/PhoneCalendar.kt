package io.github.rmcodesstuff.homelife.widget

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import org.json.JSONArray
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** The calendars already on the phone, read straight from Android's calendar storage. Needs no link and no key. */
object PhoneCalendar {
    private val COLUMNS = arrayOf(
        Instances.TITLE, Instances.EVENT_LOCATION, Instances.BEGIN, Instances.END, Instances.ALL_DAY,
        Instances.STATUS, Instances.SELF_ATTENDEE_STATUS, Instances.CALENDAR_DISPLAY_NAME,
    )

    fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED

    /** Switched on by the person, and still allowed. */
    fun on(c: Context) = Store.str(c, Store.PHONE_CAL) != null && allowed(c)

    /** The next two weeks in the cached shape, or null when the phone has no calendar to read. */
    fun events(c: Context, s: Setup, now: Instant = Instant.now()): JSONArray? = try {
        if (hasCalendars(c)) read(c, s, now) else null
    } catch (e: Exception) {
        null
    }

    private fun hasCalendars(c: Context): Boolean =
        c.contentResolver.query(Calendars.CONTENT_URI, arrayOf(Calendars._ID), "${Calendars.VISIBLE} = 1", null, null)
            ?.use { it.count > 0 } ?: false

    private fun read(c: Context, s: Setup, now: Instant): JSONArray? {
        // UTC midnights, with a day to spare on each side: all-day events are stored that way
        val today = now.atZone(s.zone).toLocalDate()
        fun utc(d: LocalDate) = d.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        val uri = Instances.CONTENT_URI.buildUpon()
        ContentUris.appendId(uri, utc(today.minusDays(1)))
        ContentUris.appendId(uri, utc(today.plusDays(15)))
        val rows = c.contentResolver.query(uri.build(), COLUMNS, "${Instances.VISIBLE} = 1", null, "${Instances.BEGIN} ASC")
        return rows?.use {
            val out = JSONArray()
            val seen = HashSet<Pair<String, Long>>()
            while (out.length() < Fetch.MAX_EVENTS && it.moveToNext()) {
                val title = it.getString(0) ?: ""
                val begin = it.getLong(2)
                if (it.getInt(5) == Events.STATUS_CANCELED || it.getInt(6) == Attendees.ATTENDEE_STATUS_DECLINED) continue
                if ((it.getString(7) ?: "") in s.hidden || !seen.add(title to begin)) continue
                val allDay = it.getInt(4) == 1
                val (start, end) = times(begin, it.getLong(3), allDay, s.zone)
                out.put(Fetch.event(title, it.getString(1) ?: "", start, end, allDay))
            }
            out
        }
    }

    /**
     * Start and end as the script writes them. All-day events are UTC midnights, so they are read as dates there
     * (in any other zone they would slide a day), with the end on the day after the last.
     */
    fun times(begin: Long, end: Long, allDay: Boolean, zone: ZoneId): Pair<String, String> {
        if (!allDay) {
            fun at(t: Long) = DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(Instant.ofEpochMilli(t).atZone(zone))
            return at(begin) to at(end)
        }
        fun date(t: Long) = Instant.ofEpochMilli(t).atZone(ZoneOffset.UTC).toLocalDate()
        val first = date(begin)
        return first.toString() to maxOf(date(end), first.plusDays(1)).toString()
    }
}
