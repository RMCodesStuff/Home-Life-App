package io.github.rmcodesstuff.homelife.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.style.ForegroundColorSpan
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.roundToInt

class HomeLifeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, WidgetRender.build(context, manager.getAppWidgetOptions(id)))
        Work.schedule(context)
        // right after an update from an older version the cache has no five days yet
        val cached = Store.json(context, Store.WEATHER)
        if (cached != null && !cached.has("daily")) Work.refreshNow(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: Bundle) {
        manager.updateAppWidget(id, WidgetRender.build(context, newOptions))
    }

    override fun onEnabled(context: Context) {
        Work.schedule(context)
        Work.refreshNow(context)
    }

    override fun onDisabled(context: Context) {
        Work.cancel(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == WidgetRender.ACTION_REFRESH) {
            Work.schedule(context)
            Work.refreshNow(context)
            WidgetRender.updateAll(context)
        }
    }
}

object WidgetRender {
    const val ACTION_REFRESH = "io.github.rmcodesstuff.homelife.widget.REFRESH"

    fun updateAll(c: Context) {
        val mgr = AppWidgetManager.getInstance(c)
        for (id in mgr.getAppWidgetIds(ComponentName(c, HomeLifeWidget::class.java))) {
            mgr.updateAppWidget(id, build(c, mgr.getAppWidgetOptions(id)))
        }
    }

    fun weatherWord(code: Int?, day: Boolean): String = when (code) {
        null -> ""
        0 -> if (day) "sunny" else "clear"
        1 -> if (day) "mostly sunny" else "mostly clear"
        2 -> "partly cloudy"
        3 -> "overcast"
        45, 48 -> "fog"
        in 51..55 -> "drizzle"
        56, 57, 66, 67 -> "freezing rain"
        in 61..65 -> "rain"
        in 71..77, 85, 86 -> "snow"
        in 80..82 -> "showers"
        in 95..99 -> "thunderstorms"
        else -> ""
    }

    /** "9:48pm" on the phone's clock, with the weekday when it isn't from today. */
    fun timeLabel(at: Long, now: Instant): String {
        if (at <= 0) return ""
        val zone = ZoneId.systemDefault()
        val t = Instant.ofEpochMilli(at).atZone(zone)
        val time = clock(t.hour, t.minute)
        return if (t.toLocalDate() == now.atZone(zone).toLocalDate()) time else shortDay(t.toLocalDate()) + " " + time
    }

    /** Everything the widget shows, worked out once per update from the cache. */
    private class Model(
        val place: String, val temp: String, val cond: String, val hi: Int?, val lo: Int?, val updated: String,
        val problem: String?, val groups: List<DayGroup>, val empty: String?,
        val five: List<Column>, val hours: List<Column>, val verse: VerseText?,
    )

    private fun model(c: Context, setup: Setup, now: Instant): Model {
        val json = Store.json(c, Store.WEATHER)
        val wx = json?.let { Weather(it, now) }
        val offline = Store.str(c, Store.WEATHER_ERR) != null

        // away dates read in that place's time, like the web app
        val awayZone = try { json?.optString("zone")?.takeIf { it.isNotEmpty() }?.let { ZoneId.of(it) } } catch (e: Exception) { null }
        val until = json?.let { parseDate(it.optString("until")) }
        val zoneFor = { d: LocalDate -> if (awayZone != null && until != null && d <= until) awayZone else setup.zone }

        var planTitle = ""
        val stops = ArrayList<Stop>()
        Store.json(c, Store.PLAN)?.let { plan ->
            try {
                planTitle = plan.getString("title")
                val zone = ZoneId.of(plan.getString("tz"))
                val days = plan.getJSONArray("days")
                for (i in 0 until days.length()) {
                    val d = days.getJSONObject(i)
                    val items = d.optJSONArray("items") ?: continue
                    for (j in 0 until items.length()) {
                        val item = items.getJSONObject(j)
                        val at = parseInstant(d.getString("date") + "T" + item.getString("time"), zone) ?: continue
                        stops.add(Stop(at, item.getString("title")))
                    }
                }
            } catch (e: Exception) {
                // a damaged plan simply shows nothing
            }
        }
        val groups = NextUp.groups(Store.events(c), planTitle, stops, now, zoneFor, setup.zone)

        val calAt = Store.long(c, Store.CAL_AT)
        val problem = if (!setup.hasCalendar && !PhoneCalendar.on(c)) "connect your calendar" else when (Store.calProblem(c)) {
            null -> null
            CalProblem.KEY -> "calendar key didn't match \u00b7 tap to fix"
            CalProblem.LINK -> "calendar link isn't working \u00b7 tap to fix"
            CalProblem.EMPTY -> "no calendar on this phone \u00b7 tap to fix"
            else -> "calendar isn't answering" + (if (calAt > 0) " \u00b7 showing ${timeLabel(calAt, now)}" else "")
        }
        val empty = if (problem != null || groups.isNotEmpty()) null
        else if (calAt == 0L) "loading your calendar\u2026" else "nothing on your calendar"

        val deg = "\u00b0"
        val today = now.atZone(zoneFor(now.atZone(setup.zone).toLocalDate())).toLocalDate()
        return Model(
            place = json?.optString("place")?.takeIf { it.isNotEmpty() } ?: setup.name.lowercase(Locale.US),
            temp = wx?.temp?.let { "$it$deg" } ?: "--$deg",
            cond = wx?.let { weatherWord(it.code, it.day) } ?: if (offline) "offline" else "loading\u2026",
            hi = wx?.hi, lo = wx?.lo,
            updated = timeLabel(Store.long(c, Store.WEATHER_AT), now),
            problem = problem, groups = groups, empty = empty,
            five = wx?.fiveDays() ?: emptyList(), hours = wx?.hours() ?: emptyList(),
            verse = Verse.forDate(c, today),
        )
    }

    // ---------- drawing ----------

    private class Screen(val c: Context, val widthDp: Int, val heightDp: Int) {
        private val metrics = c.resources.displayMetrics
        fun dp(v: Number): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), metrics).roundToInt()
        fun sp(v: Number): Int = ceil(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, v.toFloat(), metrics)).toInt()
        val inner = dp(widthDp) - 2 * dp(18)

        fun paint(px: Float, face: Typeface = Typeface.DEFAULT) = TextPaint().also {
            it.isAntiAlias = true
            it.textSize = px
            it.typeface = face
        }
        fun width(text: String, sp: Number): Float =
            paint(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp.toFloat(), metrics)).measureText(text)
        fun serifWidth(text: String, dp: Number): Float = paint(dp(dp).toFloat(), Typeface.SERIF).measureText(text)

        fun views(layout: Int) = RemoteViews(c.packageName, layout)
    }

    private fun flags() = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    private fun browse(c: Context, code: Int, url: String): PendingIntent = PendingIntent.getActivity(c, code,
        Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags())

    private fun setupIntent(c: Context): PendingIntent =
        PendingIntent.getActivity(c, 2, Intent(c, SetupActivity::class.java), flags())

    private fun RemoteViews.line(id: Int, text: String?) {
        setViewVisibility(id, if (text.isNullOrEmpty()) View.GONE else View.VISIBLE)
        setTextViewText(id, text ?: "")
    }

    private fun gap(s: Screen, px: Int): RemoteViews = s.views(R.layout.w_gap).also { it.setViewPadding(R.id.root_gap, 0, px, 0, 0) }

    private fun describe(m: Model): String {
        val parts = arrayListOf("${m.temp.removeSuffix("\u00b0")} degrees", m.cond)
        m.hi?.let { parts.add("high $it") }
        m.lo?.let { parts.add("low $it") }
        parts.add(m.place)
        return parts.joinToString(", ")
    }

    /** Temperature and today, plus place and time where there is room. */
    private fun header(s: Screen, m: Model, narrow: Boolean): RemoteViews {
        val deg = "\u00b0"
        val long = listOfNotNull(m.hi?.let { "high $it$deg" }, m.lo?.let { "low $it$deg" }).joinToString(" \u00b7 ")
        val short = listOfNotNull(m.hi, m.lo).joinToString(" / ") { "$it$deg" }
        if (!narrow) {
            val rv = s.views(R.layout.w_header)
            rv.setTextViewText(R.id.temp, m.temp)
            rv.setTextViewText(R.id.cond, m.cond)
            val right = maxOf(s.dp(48).toFloat(), minOf(s.width(m.place, 13), s.dp(112).toFloat()), s.width(m.updated, 12) + s.dp(17))
            val room = s.inner - s.serifWidth(m.temp, 44) - s.dp(12) - s.dp(8) - right
            rv.setTextViewText(R.id.hilo, if (s.width(long, 13) <= room) long else short)
            rv.setTextViewText(R.id.place, m.place)
            rv.setTextViewText(R.id.updated, m.updated)
            rv.setContentDescription(R.id.now, describe(m))
            rv.setContentDescription(R.id.refresh, "refresh. ${m.place}, updated ${m.updated}")
            rv.setOnClickPendingIntent(R.id.refresh,
                PendingIntent.getBroadcast(s.c, 1, Intent(s.c, HomeLifeWidget::class.java).setAction(ACTION_REFRESH), flags()))
            return rv
        }
        val rv = s.views(R.layout.w_header_narrow)
        fitNarrow(s, rv, m, s.inner.toFloat(), short)
        return rv
    }

    /** Shrinks the temperature until the condition's longest word fits beside it; drops the column if it never does. */
    private fun fitNarrow(s: Screen, rv: RemoteViews, m: Model, avail: Float, short: String) {
        // one long word won't wrap: use the short one
        val cond = if (m.cond == "thunderstorms" && s.serifWidth(m.temp, 32) + s.dp(10) + s.width(m.cond, 14) > avail) "storms" else m.cond
        val words = cond.split(" ")
        val widest = maxOf(words.maxOf { s.width(it, 14) }, s.width(short, 13))
        val size = listOf(40, 36, 32, 28).firstOrNull { s.serifWidth(m.temp, it) + s.dp(10) + widest <= avail }
        val px = size ?: 36
        rv.setTextViewTextSize(R.id.temp, TypedValue.COMPLEX_UNIT_DIP, px.toFloat())
        rv.setTextViewText(R.id.temp, m.temp)
        if (size == null) rv.setViewVisibility(R.id.column, View.GONE)
        val wraps = s.width(cond, 14) > avail - s.serifWidth(m.temp, px) - s.dp(10)
        rv.setTextViewText(R.id.cond, cond)
        // two lines for the condition take the place of high and low
        if (wraps) {
            rv.setInt(R.id.cond, "setMaxLines", 2)
        }
        rv.line(R.id.hilo, if (wraps) null else short)
        rv.setContentDescription(R.id.now, describe(m))
    }

    private fun strip(s: Screen, cols: List<Column>, layout: Int): RemoteViews {
        val rv = s.views(layout)
        rv.removeAllViews(R.id.cells)
        for (col in cols) {
            val cell = s.views(R.layout.w_cell)
            cell.setTextViewText(R.id.label, col.label)
            cell.setImageViewResource(R.id.icon, col.icon)
            cell.setTextViewText(R.id.value, "${col.temp}\u00b0")
            cell.setContentDescription(R.id.block, "${col.label} ${col.word} ${col.temp} degrees")
            rv.addView(R.id.cells, cell)
        }
        return rv
    }

    private fun verseText(v: VerseText) = v.ref + "\u2002" + v.text

    /** The verse's height, or 0 when the whole of it doesn't fit in three lines. */
    private fun verseHeight(s: Screen, v: VerseText?): Int {
        if (v == null) return 0
        val text = verseText(v)
        val paint = s.paint(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 13f, s.c.resources.displayMetrics), Typeface.SERIF)
        // a hair narrower than the view, so rounding can never cost a fourth line
        val l = StaticLayout.Builder.obtain(text, 0, text.length, paint, maxOf(1, s.inner - s.dp(2)))
            .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(true)
            .setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE).setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE).build()
        return if (l.lineCount <= 3) l.height else 0
    }

    private fun verse(s: Screen, v: VerseText): RemoteViews {
        val rv = s.views(R.layout.w_verse)
        val text = verseText(v)
        fun hiding(from: Int, to: Int) = SpannableString(text).also {
            it.setSpan(ForegroundColorSpan(Color.TRANSPARENT), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        rv.setTextViewText(R.id.text, hiding(0, v.ref.length))
        rv.setTextViewText(R.id.ref, hiding(v.ref.length, text.length))
        rv.setContentDescription(R.id.text, "${v.ref}. ${v.text}")
        return rv
    }

    private fun eventRow(s: Screen, row: EventRow, widest: String): RemoteViews {
        val rv = s.views(R.layout.w_row)
        rv.setTextViewText(R.id.sizer, widest)
        rv.setTextViewText(R.id.time, row.time)
        rv.setTextViewText(R.id.title, row.title)
        rv.line(R.id.leave, row.leave)
        rv.setContentDescription(R.id.block, listOfNotNull(row.time, row.title, row.leave).joinToString(", "))
        return rv
    }

    private fun problemLine(s: Screen, text: String, lines: Int): RemoteViews {
        val rv = s.views(R.layout.w_error)
        rv.setTextViewText(R.id.line, text)
        rv.setInt(R.id.line, "setMaxLines", lines)
        rv.setOnClickPendingIntent(R.id.line, setupIntent(s.c))
        return rv
    }

    /** The normal widget: blocks from the top, what `allocate` found room for. */
    private fun tall(s: Screen, m: Model, content: MutableList<RemoteViews>) {
        val verseH = verseHeight(s, m.verse)
        val sizes = Sizes(
            header = maxOf(s.dp(50), s.sp(20) + s.sp(18)),
            error = s.dp(9) + s.sp(16),
            label = s.dp(9) + s.sp(16) + s.dp(1),
            row = s.sp(24),
            empty = s.dp(9) + s.sp(20),
            more = s.dp(2) + s.sp(16),
            five = s.dp(8) + s.dp(1) + s.dp(4) + s.sp(16) + s.dp(24) + s.sp(18),
            hours = s.dp(8) + s.sp(16) + s.dp(24) + s.sp(18),
            verse = if (verseH > 0) s.dp(8) + verseH else 0,
        )
        val plan = allocate(s.dp(s.heightDp) - 2 * s.dp(14), sizes, Wanted(
            error = m.problem != null, days = m.groups.map { it.rows.size }, empty = m.empty != null,
            five = m.five.isNotEmpty(), hours = m.hours.isNotEmpty(),
        ))

        // one time column, as wide as the longest time even with large text
        val widest = m.groups.flatMap { it.rows }.maxByOrNull { s.width(it.time, 15) }?.time ?: ""

        // each block with the least space above it
        val blocks = ArrayList<Pair<Int, List<RemoteViews>>>()
        if (plan.error) blocks.add(s.dp(9) to listOf(problemLine(s, m.problem!!, 1)))
        plan.rows.forEachIndexed { i, n ->
            val group = m.groups[i]
            val label = s.views(R.layout.w_label)
            label.setTextViewText(R.id.label, group.label)
            label.line(R.id.allday, group.allDay)
            blocks.add(s.dp(9) to listOf(label) + group.rows.take(n).map { eventRow(s, it, widest) })
        }
        if (plan.empty) {
            val line = s.views(R.layout.w_empty)
            line.setTextViewText(R.id.line, m.empty)
            blocks.add(s.dp(9) to listOf(line))
        }
        if (plan.moreDay >= 0) {
            val line = s.views(R.layout.w_more)
            val day = m.groups[plan.moreDay].label.substringBefore(" \u00b7 ")
            line.setTextViewText(R.id.line, "+${plan.hidden}" + (if (plan.moreDay < plan.rows.size) " more " else " ") + day)
            blocks.add(s.dp(2) to listOf(line))
        }
        val bottomFrom = blocks.size
        if (plan.hours) blocks.add(s.dp(8) to listOf(strip(s, m.hours, R.layout.w_hours)))
        if (plan.five) {
            val five = strip(s, m.five, R.layout.w_strip)
            five.setOnClickPendingIntent(R.id.block, browse(s.c, 4, "$HOME_URL?jump=week"))
            blocks.add(s.dp(8) to listOf(five))
        }
        if (plan.verse) blocks.add(s.dp(8) to listOf(verse(s, m.verse!!)))

        // spare room goes evenly between blocks, at most 10dp each; the rest goes above what sits at the bottom
        val extra = if (blocks.isEmpty()) 0 else minOf(s.dp(10), plan.left / blocks.size)
        content.add(header(s, m, s.widthDp < 250))
        // a sparse day leaves a lot over: share it out rather than leave one big hole
        val roomy = plan.left - extra * blocks.size > s.dp(48)
        blocks.forEachIndexed { i, (min, views) ->
            if (i == bottomFrom || (roomy && i > bottomFrom)) content.add(s.views(R.layout.w_flex))
            content.add(gap(s, min + extra))
            content.addAll(views)
        }
    }

    /** "tomorrow 7:45am", or just "now". */
    private fun whenLabel(group: DayGroup, row: EventRow) =
        if (row.time == "now") "now" else group.label.substringBefore(" \u00b7 ") + " " + row.time

    /** Under 250dp wide: header, the next event on two lines (more if there is room), leave-by at the bottom. */
    private fun narrow(s: Screen, m: Model, content: MutableList<RemoteViews>) {
        content.add(header(s, m, true))
        var left = s.dp(s.heightDp) - 2 * s.dp(14) - maxOf(s.dp(50), s.sp(20) + s.sp(18))
        val all = m.groups.flatMap { g -> g.rows.map { g to it } }
        val leave = all.firstOrNull()?.second?.leave
        val leaveH = if (leave != null) s.dp(4) + s.sp(16) else 0
        if (m.problem != null) {
            val lines = if (s.width(m.problem, 12) > s.inner) 2 else 1
            val h = s.dp(9) + s.sp(16) * lines
            if (h <= left) {
                left -= h
                content.add(gap(s, s.dp(9)))
                content.add(problemLine(s, m.problem, lines))
            }
        }
        var shown = 0
        for ((group, row) in all) {
            val titleLines = if (s.width(row.title, 15) > s.inner) 2 else 1
            var h = s.dp(9) + s.sp(16) + s.sp(20) * titleLines
            var lines = titleLines
            // on the first one, give up the second title line before giving up the event
            if (h + leaveH > left && shown == 0) { h -= s.sp(20) * (titleLines - 1); lines = 1 }
            if (h + leaveH > left) break
            left -= h
            val next = s.views(R.layout.w_next)
            next.setTextViewText(R.id.`when`, whenLabel(group, row))
            next.setTextViewText(R.id.title, row.title)
            next.setInt(R.id.title, "setMaxLines", lines)
            next.setContentDescription(R.id.block, listOfNotNull(group.label, row.time, row.title, row.leave).joinToString(", "))
            content.add(gap(s, s.dp(9)))
            content.add(next)
            if (++shown == 3) break
        }
        val day = m.groups.firstOrNull()
        if (shown == 0 && day != null && day.allDay.isNotEmpty() && s.dp(9) + s.sp(16) + s.sp(20) <= left) {
            val next = s.views(R.layout.w_next)
            next.setTextViewText(R.id.`when`, day.label.substringBefore(" \u00b7 "))
            next.setTextViewText(R.id.title, day.allDay)
            content.add(gap(s, s.dp(9)))
            content.add(next)
        } else if (shown == 0 && m.empty != null && s.dp(9) + s.sp(20) <= left) {
            val line = s.views(R.layout.w_empty)
            line.setTextViewText(R.id.line, m.empty)
            line.setInt(R.id.line, "setMaxLines", 2)
            content.add(gap(s, s.dp(9)))
            content.add(line)
        }
        if (shown > 0 && leave != null && leaveH <= left) {
            val line = s.views(R.layout.w_leave)
            line.setTextViewText(R.id.line, leave)
            content.add(s.views(R.layout.w_flex))
            content.add(line)
        }
    }

    /** Too short for an event under the header: one row. */
    private fun oneRow(s: Screen, m: Model, content: MutableList<RemoteViews>) {
        val rv = s.views(R.layout.w_oneline)
        val deg = "\u00b0"
        val short = listOfNotNull(m.hi, m.lo).joinToString(" / ") { "$it$deg" }
        rv.setContentDescription(R.id.now, describe(m))
        if (s.widthDp < 250) {
            fitNarrow(s, rv, m, s.inner.toFloat(), short)
            rv.setViewVisibility(R.id.rule, View.GONE)
            rv.setViewVisibility(R.id.next, View.GONE)
        } else {
            rv.setTextViewText(R.id.temp, m.temp)
            rv.setTextViewText(R.id.cond, m.cond)
            rv.setTextViewText(R.id.hilo, short)
            // what is left for the event: when it gets tight, the condition steps aside
            var room = s.inner - s.serifWidth(m.temp, 38) - s.dp(10) - maxOf(s.width(m.cond, 14), s.width(short, 13)) - s.dp(29)
            if (room < s.dp(110)) {
                rv.setViewVisibility(R.id.column, View.GONE)
                room = s.inner - s.serifWidth(m.temp, 38) - s.dp(29)
            }
            val group = m.groups.firstOrNull { it.rows.isNotEmpty() }
            val row = group?.rows?.first()
            val fix = m.problem != null && (row == null || Store.calProblem(s.c) == CalProblem.KEY)
            if (!fix && row != null) {
                // the longest of these that fits: day, time and leave-by; day and time; short day and time
                val start = whenLabel(group, row)
                val choices = listOfNotNull(row.leave?.let { "$start \u00b7 $it" }, start, "${shortDay(group.date)} ${row.time}")
                rv.line(R.id.`when`, choices.firstOrNull { s.width(it, 12) <= room } ?: row.time)
                rv.line(R.id.title, row.title)
                rv.line(R.id.line, null)
                rv.setContentDescription(R.id.next, listOfNotNull(group.label, row.time, row.title, row.leave).joinToString(", "))
            } else {
                val day = m.groups.firstOrNull()?.takeIf { !fix && it.allDay.isNotEmpty() }
                rv.line(R.id.`when`, day?.label?.substringBefore(" \u00b7 "))
                rv.line(R.id.title, day?.allDay)
                rv.line(R.id.line, if (!fix && day == null) m.empty else null)
                if (fix) {
                    rv.line(R.id.fix, m.problem)
                    rv.setOnClickPendingIntent(R.id.next, setupIntent(s.c))
                }
            }
        }
        content.add(rv)
    }

    private fun render(c: Context, setup: Setup?, m: Model?, widthDp: Int, heightDp: Int): RemoteViews {
        val s = Screen(c, widthDp, heightDp)
        val rv = s.views(R.layout.widget)
        rv.removeAllViews(R.id.content)
        val root = android.R.id.background
        if (setup == null || m == null) {
            rv.setOnClickPendingIntent(root, setupIntent(c))
            rv.addView(R.id.content, s.views(R.layout.w_setup))
            return rv
        }
        rv.setOnClickPendingIntent(root, browse(c, 3, HOME_URL))
        val pad = s.dp(if (heightDp < 80) 6 else 14)
        rv.setViewPadding(root, s.dp(18), pad, s.dp(18), pad)
        val content = ArrayList<RemoteViews>()
        // header, one event and the padding need this much
        val oneEvent = 2 * s.dp(14) + maxOf(s.dp(50), s.sp(20) + s.sp(18)) + s.dp(10) + s.sp(16) + s.sp(24)
        when {
            s.dp(heightDp) < oneEvent -> oneRow(s, m, content)
            widthDp < 250 -> narrow(s, m, content)
            else -> tall(s, m, content)
        }
        content.forEach { rv.addView(R.id.content, it) }
        return rv
    }

    /** The views for a widget with these options: one per size the launcher reports, else portrait and landscape. */
    fun build(c: Context, opts: Bundle?, now: Instant = Instant.now()): RemoteViews {
        fun opt(k: String, fallback: Int) = opts?.getInt(k, 0)?.takeIf { it > 0 } ?: fallback
        val setup = Store.loadSetup(c)
        val m = setup?.let { model(c, it, now) }
        if (Build.VERSION.SDK_INT >= 31) {
            @Suppress("DEPRECATION")
            val sizes = opts?.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
            if (!sizes.isNullOrEmpty()) {
                return RemoteViews(sizes.distinct().take(16).associateWith { render(c, setup, m, it.width.toInt(), it.height.toInt()) })
            }
        }
        val minW = opt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
        val minH = opt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180)
        val maxW = opt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, minW)
        val maxH = opt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, minH)
        return RemoteViews(render(c, setup, m, maxW, minH), render(c, setup, m, minW, maxH))
    }
}
