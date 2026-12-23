package io.github.rmcodesstuff.homelife.widget

// Who gets the room in the tall widget. Plain numbers in, a plan out (no Android classes), so it can be tested.

/** A block's height: the least gap above it plus the block itself, in pixels. */
data class Sizes(
    val header: Int, val error: Int, val label: Int, val row: Int, val empty: Int,
    val more: Int, val five: Int, val hours: Int, val verse: Int,
)

data class Wanted(
    val error: Boolean,
    /** Events per listed day, soonest first. 0 = a day with only an all-day event. */
    val days: List<Int>,
    /** The "nothing on your calendar" line stands in for the list. */
    val empty: Boolean,
    val five: Boolean,
    val hours: Boolean,
)

data class Plan(
    val error: Boolean, val rows: List<Int>, val empty: Boolean, val five: Boolean,
    /** Index of the day the "+N" line talks about, or -1; `hidden` is N. */
    val moreDay: Int, val hidden: Int,
    val hours: Boolean, val verse: Boolean, val left: Int,
)

private const val MAX_ROWS = 5
private const val MAX_DAYS = 2

/** Hands out `avail` pixels in order of importance. */
fun allocate(avail: Int, s: Sizes, w: Wanted): Plan {
    var left = avail - s.header
    fun take(h: Int): Boolean = if (h <= left) { left -= h; true } else false

    val error = w.error && take(s.error)
    val rows = ArrayList<Int>()
    var empty = false
    val first = w.days.firstOrNull()
    if (first != null) {
        if (take(s.label + if (first > 0) s.row else 0)) rows.add(minOf(first, 1))
    } else if (w.empty) {
        empty = take(s.empty)
    }
    val five = w.five && take(s.five)

    var total = rows.sum()
    var day = 0
    while (rows.isNotEmpty() && day < minOf(w.days.size, MAX_DAYS)) {
        if (day >= rows.size) {
            val n = w.days[day]
            if (n > 0 && total >= MAX_ROWS) break
            if (!take(s.label + if (n > 0) s.row else 0)) break
            rows.add(minOf(n, 1))
            total += rows[day]
        }
        while (rows[day] < w.days[day] && total < MAX_ROWS && take(s.row)) {
            rows[day]++
            total++
        }
        if (rows[day] < w.days[day]) break
        day++
    }

    var moreDay = -1
    var hidden = 0
    if (rows.isNotEmpty()) {
        val last = rows.size - 1
        if (rows[last] < w.days[last]) {
            moreDay = last
            hidden = w.days[last] - rows[last]
        } else {
            for (i in rows.size until w.days.size) if (w.days[i] > 0) { moreDay = i; hidden = w.days[i]; break }
        }
        if (moreDay >= 0 && !take(s.more)) moreDay = -1
    }

    val noEvents = w.days.all { it == 0 }
    var hours = w.hours && noEvents && take(s.hours)
    val verse = s.verse > 0 && take(s.verse)
    // a sparse calendar on a tall widget would leave a big hole: the hours fill it
    if (w.hours && !hours && !noEvents && moreDay < 0) hours = take(s.hours)
    return Plan(error, rows, empty, five, moreDay, hidden, hours, verse, left)
}
