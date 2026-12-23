package io.github.rmcodesstuff.homelife.widget

import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

// Where you are, worked out from the flights on the calendar. The same rules as js/travel.js, cut down to what the
// widget needs: away now or not, where, and until when. Plain Kotlin (no Android classes) so it can be tested.

/** One calendar event as the script sends it. `start`/`end` are ISO date-times, or dates for all-day events. */
data class CalEvent(
    val title: String, val location: String, val start: String, val end: String, val allDay: Boolean, val leaveBy: String = "",
)

/** A row of data/airports.json: [code, city, US state, country, lat, lon, large]. */
data class Airport(
    val code: String, val city: String, val state: String, val country: String, val lat: Double, val lon: Double, val large: Boolean,
)

data class ManualTrip(val city: String, val lat: Double, val lon: Double, val departDate: LocalDate, val returnDate: LocalDate)
data class Ignore(val id: String, val city: String, val until: String)

/** Away from home right now. `open` = no flight home yet, so `returnDate` must not be shown as fact. */
data class Away(
    val city: String, val lat: Double, val lon: Double, val departDate: LocalDate, val returnDate: LocalDate,
    val id: String, val open: Boolean = false,
)

/** ISO with an offset or Z, or a bare local date-time (read in `zone`). Null when it is neither. */
fun parseInstant(s: String, zone: ZoneId): Instant? {
    if (s.isEmpty()) return null
    return try { OffsetDateTime.parse(s).toInstant() } catch (e: Exception) {
        try { LocalDateTime.parse(s).atZone(zone).toInstant() } catch (e2: Exception) { null }
    }
}

fun parseDate(s: String): LocalDate? = try { LocalDate.parse(s.take(10)) } catch (e: Exception) { null }

fun miles(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val dLat = Math.toRadians(lat2 - lat1)
    val dLon = Math.toRadians(lon2 - lon1)
    val s = sin(dLat / 2) * sin(dLat / 2) + cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2) * sin(dLon / 2)
    return 2 * 3958.8 * asin(sqrt(s))
}

object Travel {
    private const val HOME_MILES = 100.0
    private const val CONNECTION_SECONDS = 10 * 3600L
    private const val HOMEWARD_DAYS = 10L
    private const val WINDOW_DAYS = 14L

    private val SHORT = mapOf("st" to "saint", "ft" to "fort", "mt" to "mount")

    /** City names compared without case, accents or punctuation ("St. Louis" = "Saint Louis"). */
    fun cityKey(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "").lowercase().replace(Regex("['\u2019.]"), "")
        .split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }.joinToString(" ") { SHORT[it] ?: it }

    /**
     * The airport for a city name. Exact names first, else one name being the leading words of the other.
     * Several matches: a code in `prefer`, then large in `country`, large anywhere, medium in `country`, the rest.
     */
    fun airportByCity(list: List<Airport>, city: String, country: String = "", prefer: Set<String> = emptySet()): Airport? {
        val want = cityKey(city)
        if (want.isEmpty()) return null
        val keyed = list.map { it to cityKey(it.city) }.filter { it.second.isNotEmpty() }
        var hits = keyed.filter { it.second == want }
        if (hits.isEmpty()) hits = keyed.filter { it.second.startsWith("$want ") || want.startsWith("${it.second} ") }
        return hits.map { it.first }.minByOrNull {
            when {
                it.code in prefer -> 0
                it.large && it.country == country -> 1
                it.large -> 2
                it.country == country -> 3
                else -> 4
            }
        }
    }

    /** What a timed event says about a flight ("" when unsaid). */
    data class Flight(val toText: String, val toCode: String, val fromCode: String, val fromText: String)

    private const val NUMBER = "\\b(?:[A-Z]{2}|[A-Z]\\d|\\d[A-Z]) ?\\d{1,4}\\b"
    private val FLIGHT_NO = Regex(NUMBER)
    private val FLIGHT_WORD = Regex("\\b(?:flight|fly|flying)\\b|\u2708|\uD83D\uDEEB|\uD83D\uDEEC", RegexOption.IGNORE_CASE)
    private val CODE_PAIR = Regex("(?<![A-Za-z])([A-Z]{3})\\s*(?:-|\u2013|\u2014|\u2192|>|/|\\bto\\b)\\s*([A-Z]{3})(?![A-Za-z])")
    private val CODE_ONLY = Regex("^[A-Z]{3}$")
    private val FLIGHT_TO = Regex("^[^\\p{L}]*flight to\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val PAREN = Regex("\\s*\\(([^)]*)\\)\\s*$")
    private val PLACE_CODE = Regex("^([^\\d,]*?)\\s*\\(?\\b([A-Z]{3})\\)?$")
    private val NOT_A_PLACE = Regex("^https?:|zoom\\.us|meet\\.google|teams\\.microsoft|webex|^online$", RegexOption.IGNORE_CASE)

    /** The same reading as parseFlight in js/travel.js. */
    fun parseFlight(ev: CalEvent): Flight? {
        if (ev.allDay) return null
        val title = ev.title.trim()
        val loc = ev.location.trim()
        var toText = ""
        var toCode = ""
        var fromCode = ""
        var fromText = ""
        val pair = CODE_PAIR.find(title) ?: CODE_PAIR.find(loc)
        val looks = FLIGHT_WORD.containsMatchIn(title) || FLIGHT_WORD.containsMatchIn(loc) || FLIGHT_NO.containsMatchIn(title)
        if (pair != null && looks) {
            fromCode = pair.groupValues[1]
            toCode = pair.groupValues[2]
        }
        val to = FLIGHT_TO.find(title)
        if (to != null) {
            var text = to.groupValues[1].trim()
            val paren = PAREN.find(text)
            if (paren != null) {
                text = text.substring(0, paren.range.first)
                if (CODE_ONLY.matches(paren.groupValues[1])) toCode = paren.groupValues[1]
            }
            text = text.replace(Regex("\\s+$NUMBER$"), "").trim()
            if (CODE_ONLY.matches(text)) toCode = text else if (!CODE_PAIR.containsMatchIn(text)) toText = text
        }
        if (toText.isEmpty() && toCode.isEmpty()) return null
        if (fromCode.isEmpty() && loc.isNotEmpty() && !NOT_A_PLACE.containsMatchIn(loc)) {
            val at = PLACE_CODE.find(loc)
            if (at != null) {
                fromText = at.groupValues[1]
                fromCode = at.groupValues[2]
            } else {
                fromText = loc
            }
        }
        return Flight(toText, toCode, fromCode, fromText)
    }

    private class End(val airport: Airport, val city: String, val home: Boolean)
    private class Leg(val date: LocalDate, val dep: Instant, val arr: Instant, val from: End?, val to: End)
    private class Stop(val place: End, val origin: Boolean, val arr: Instant?, val leave: Leg?)
    private class Trip(
        val city: String, val lat: Double, val lon: Double, val departDate: LocalDate, val returnDate: LocalDate,
        val id: String, val outAt: Instant? = null, val homeAt: Instant? = null, val open: Boolean = false,
    ) {
        val overnight get() = returnDate > departDate
    }

    /** Where you are now, or null for home. `airports` is only loaded when something looks like a flight. */
    fun where(
        events: List<CalEvent>, airports: () -> List<Airport>, homeLat: Double, homeLon: Double,
        zone: ZoneId, now: Instant, manual: ManualTrip? = null, ignore: List<Ignore> = emptyList(),
    ): Away? {
        val today = now.atZone(zone).toLocalDate()
        var trips = flightTrips(legs(events, airports, homeLat, homeLon, zone), today).filter { t ->
            ignore.none { it.id == t.id || (it.until == t.returnDate.toString() && cityKey(it.city) == cityKey(t.city)) }
        }
        if (manual != null) {
            val m = manual
            trips = trips.filter { it.returnDate < m.departDate || it.departDate > m.returnDate } +
                Trip(m.city, m.lat, m.lon, m.departDate, m.returnDate, "${m.city.lowercase()}|${m.departDate}")
        }
        val t = current(trips, today, now) ?: return null
        return Away(t.city, t.lat, t.lon, t.departDate, t.returnDate, t.id, t.open)
    }

    /** dayInfo(today) from js/travel.js, keeping only the "away" answers. */
    private fun current(trips: List<Trip>, today: LocalDate, now: Instant): Trip? {
        fun landed(at: Instant?) = at != null && !now.isBefore(at)
        fun isHome(t: Trip) = today == t.returnDate && landed(t.homeAt)
        trips.filter { it.overnight && today == it.departDate && !isHome(it) && landed(it.outAt) }
            .maxByOrNull { it.outAt!! }?.let { return it }
        return trips.firstOrNull {
            !isHome(it) && if (it.overnight) today > it.departDate && today <= it.returnDate else today == it.departDate
        }
    }

    /** The flights on the calendar with both ends placed, in order. */
    private fun legs(
        events: List<CalEvent>, airports: () -> List<Airport>, homeLat: Double, homeLon: Double, zone: ZoneId,
    ): List<Leg> {
        val read = events.mapNotNull { e ->
            val f = parseFlight(e) ?: return@mapNotNull null
            val dep = parseInstant(e.start, zone) ?: return@mapNotNull null
            Triple(e, f, dep)
        }.sortedBy { it.third }
        if (read.isEmpty()) return emptyList()
        val list = airports()
        if (list.isEmpty()) return emptyList()
        val byCode = list.associateBy { it.code }
        val country = list.minByOrNull { miles(homeLat, homeLon, it.lat, it.lon) }?.country ?: ""
        fun end(a: Airport?, text: String): End? =
            a?.let { End(it, text.ifBlank { it.city }, miles(homeLat, homeLon, it.lat, it.lon) <= HOME_MILES) }

        return read.mapIndexedNotNull { i, (e, f, dep) ->
            val others = read.filterIndexed { j, _ -> j != i }.map { it.second }
            val from = byCode[f.fromCode]
                ?: airportByCity(list, f.fromText, country, others.map { it.toCode }.filter { it.isNotEmpty() }.toSet())
            val to = byCode[f.toCode] ?: airportByCity(
                list, f.toText, from?.country ?: country, others.map { it.fromCode }.filter { it.isNotEmpty() }.toSet(),
            )
            val date = parseDate(e.start) ?: return@mapIndexedNotNull null
            val dest = end(to, f.toText) ?: return@mapIndexedNotNull null
            Leg(date, dep, parseInstant(e.end, zone) ?: dep, end(from, f.fromText), dest)
        }.distinctBy { it.dep to it.to.airport.code }
    }

    private fun flightTrips(legs: List<Leg>, today: LocalDate): List<Trip> {
        // split into journeys away: each ends on landing at home, or when the next one leaves from home
        class Tour(val legs: List<Leg>, val back: Leg?, val leftBy: Leg?)
        val tours = ArrayList<Tour>()
        var run = ArrayList<Leg>()
        legs.forEachIndexed { i, f ->
            run.add(f)
            val next = legs.getOrNull(i + 1)
            if (f.to.home) tours.add(Tour(run, f, null))
            else if (next == null || next.from?.home == true) tours.add(Tour(run, null, next))
            else return@forEachIndexed
            run = ArrayList()
        }

        fun trip(e: End, depart: LocalDate, ret: LocalDate, outAt: Instant?, homeAt: Instant?, known: Boolean = true, open: Boolean = false) =
            Trip(e.city, e.airport.lat, e.airport.lon, depart, ret, "${e.city.lowercase()}|${if (known) depart else ret}", outAt, homeAt, open)

        val trips = ArrayList<Trip>()
        tours.forEachIndexed { n, tour ->
            val first = tour.legs.first()
            val from = first.from
            val startsAway = from != null && !from.home
            val stops = ArrayList<Stop>()
            // only the flight home is left on the calendar: you are there now, since some day we can't see
            if (from != null && startsAway && n == 0 && first.date <= today.plusDays(HOMEWARD_DAYS)) {
                stops.add(Stop(from, true, null, first))
            }
            tour.legs.forEachIndexed { i, leg ->
                if (!leg.to.home) stops.add(Stop(leg.to, false, leg.arr, tour.legs.getOrNull(i + 1) ?: tour.leftBy))
            }
            fun stay(s: Stop): Long = if (s.leave != null && s.arr != null) s.leave.dep.epochSecond - s.arr.epochSecond else Long.MAX_VALUE
            val back = tour.back
            if (!startsAway && back != null && stops.isNotEmpty() && first.date == back.date) {
                val s = stops.maxByOrNull { stay(it) }!!
                trips.add(trip(s.place, first.date, first.date, s.arr, back.arr))
                return@forEachIndexed
            }
            val real = stops.filter { it.origin || stay(it) >= CONNECTION_SECONDS }
            var depart = first.date
            real.forEachIndexed { i, s ->
                if (s.origin) depart = today.minusDays(2)
                val open = s.leave == null
                var ret = s.leave?.date ?: today.plusDays(WINDOW_DAYS)
                if (open && ret <= depart) ret = depart.plusDays(1)
                val homeAt = if (i == real.size - 1) back?.arr else null
                trips.add(trip(s.place, depart, ret, s.arr, homeAt, !s.origin, open))
                depart = ret
            }
        }
        return trips
    }
}
