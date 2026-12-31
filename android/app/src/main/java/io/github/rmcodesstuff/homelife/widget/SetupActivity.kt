package io.github.rmcodesstuff.homelife.widget

import android.Manifest
import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.time.Instant
import java.util.Locale

/**
 * One screen that says where things stand: not set up, set up, or "use this setup?" for a link from the web app.
 * Plain framework views built in code; colors come from res/values(-night)/colors.xml. Nothing here shows or logs the key.
 */
class SetupActivity : Activity() {
    /** A homelife:// link waiting for a yes or no. */
    private var link: String? = null
    /** Which paste field is unfolded: "setup", "plan" or none. */
    private var open: String? = null
    private var draft = ""
    private var message = ""
    /** Fetches still running. */
    private var fetching = 0
    private val busy get() = fetching > 0
    /** Android won't ask for the calendar again, so the button opens the app's settings page. */
    private var blocked = false
    private var placed = false
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) {
            link = savedInstanceState.getString("link")
            open = savedInstanceState.getString("open")
            draft = savedInstanceState.getString("draft") ?: ""
            message = savedInstanceState.getString("message") ?: ""
            blocked = savedInstanceState.getBoolean("blocked")
        } else if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
            take(intent)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        take(intent)
        render()
    }

    private fun take(i: Intent) {
        val data = i.data ?: return
        if (i.action != Intent.ACTION_VIEW) return
        message = ""
        open = null
        val r = parseDeepLink(data.toString())
        if (r.value != null) link = data.toString() else { link = null; message = r.error ?: "" }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("link", link)
        outState.putString("open", open)
        outState.putString("draft", draft)
        outState.putString("message", message)
        outState.putBoolean("blocked", blocked)
    }

    override fun onResume() {
        super.onResume()
        val setup = Store.loadSetup(this)
        when {
            // back from the settings page with the calendar allowed
            blocked && PhoneCalendar.allowed(this) -> phoneOn()
            // the permission was taken away: ask the script again, so the screen says where things really stand
            setup != null && setup.hasCalendar && !busy && Store.str(this, Store.CAL_FROM) == Store.FROM_PHONE &&
                Store.calProblem(this) == null && !PhoneCalendar.on(this) -> refresh()
            else -> render()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != ASK_CALENDAR || grantResults.isEmpty()) return
        if (grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            phoneOn()
            return
        }
        blocked = !shouldShowRequestPermissionRationale(Manifest.permission.READ_CALENDAR)
        message = "the phone didn't allow it." + if (!blocked) "" else
            " in the phone's settings open apps, home life widget, permissions, calendar, and choose allow."
        render()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // the "add widget" dialog doesn't pause the screen, so look again when it closes
        if (hasFocus && Store.loadSetup(this) != null && placed != isPlaced()) render()
    }

    // ---------- pieces ----------

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun text(s: String, sizeSp: Float, color: Int = R.color.ink, serif: Boolean = false): TextView {
        val t = TextView(this)
        t.text = s
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        t.setTextColor(getColor(color))
        if (serif) t.typeface = Typeface.SERIF
        return t
    }

    private fun lp(top: Int = 0) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        .also { it.topMargin = dp(top) }

    private fun shape(fill: Int, radius: Int, stroke: Int? = null) = GradientDrawable().also {
        it.setColor(fill)
        it.cornerRadius = dp(radius).toFloat()
        if (stroke != null) it.setStroke(dp(1), stroke)
    }

    private fun button(label: String, primary: Boolean = false, onClick: () -> Unit): Button {
        val b = Button(this)
        b.text = label
        b.isAllCaps = false
        b.typeface = Typeface.DEFAULT
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        b.minHeight = dp(48)
        b.minimumHeight = dp(48)
        b.stateListAnimator = null
        b.setTextColor(getColor(if (primary) R.color.on_accent else R.color.accent))
        val fill = shape(if (primary) getColor(R.color.accent) else 0, 24)
        val pressed = getColor(if (primary) R.color.on_accent else R.color.accent) and 0x40ffffff
        b.background = RippleDrawable(ColorStateList.valueOf(pressed), fill, shape(-1, 24))
        b.setOnClickListener { onClick() }
        return b
    }

    private fun card(rows: List<Pair<String, String>>): LinearLayout {
        val card = LinearLayout(this)
        card.orientation = LinearLayout.VERTICAL
        card.background = shape(getColor(R.color.card), 18)
        card.setPadding(dp(16), dp(12), dp(16), dp(12))
        for ((name, value) in rows) {
            val row = LinearLayout(this)
            row.orientation = LinearLayout.HORIZONTAL
            row.isBaselineAligned = true
            row.addView(text(name, 14f, R.color.muted), LinearLayout.LayoutParams(dp((84 * fontScale()).toInt()), ViewGroup.LayoutParams.WRAP_CONTENT))
            row.addView(text(value, 15f), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).also { it.marginStart = dp(8) })
            row.isFocusable = true
            card.addView(row, lp(if (card.childCount == 0) 0 else 10))
        }
        return card
    }

    private fun fontScale() = resources.configuration.fontScale.coerceIn(1f, 1.4f)

    private fun field(root: LinearLayout, hint: String, primary: Boolean = true, save: () -> Unit) {
        val e = EditText(this)
        e.hint = hint
        e.setHintTextColor(getColor(R.color.muted))
        e.setTextColor(getColor(R.color.ink))
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        e.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        e.minLines = 2
        e.maxLines = 4
        e.gravity = Gravity.TOP or Gravity.START
        e.setPadding(dp(12), dp(10), dp(12), dp(10))
        e.background = shape(getColor(R.color.card), 12, getColor(R.color.line))
        e.setText(draft)
        e.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) { draft = s?.toString() ?: "" }
        })
        root.addView(e, lp(8))
        root.addView(button("save", primary, save), lp(8))
    }

    private fun unfold(which: String) {
        open = if (open == which) null else which
        draft = ""
        message = ""
        render()
    }

    // ---------- screens ----------

    private fun render() {
        val root = LinearLayout(this)
        root.orientation = LinearLayout.VERTICAL
        root.setPadding(dp(20), dp(28), dp(20), dp(28))
        root.addView(text("home life widget", 30f, serif = true))

        val pending = link?.let { parseDeepLink(it).value }
        val setup = Store.loadSetup(this)
        when {
            pending != null -> confirm(root, pending, setup)
            setup == null -> welcome(root)
            else -> status(root, setup)
        }

        val frame = LinearLayout(this)
        frame.orientation = LinearLayout.VERTICAL
        frame.gravity = Gravity.CENTER_HORIZONTAL
        val width = minOf(resources.displayMetrics.widthPixels, dp(520))
        frame.addView(root, LinearLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT))
        val scroll = ScrollView(this)
        scroll.addView(frame)
        setContentView(scroll)
    }

    private fun note(root: LinearLayout) {
        if (message.isEmpty()) return
        val t = text(message, 14f, R.color.accent)
        t.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        root.addView(t, lp(10))
    }

    private fun welcome(root: LinearLayout) {
        root.addView(text("it takes one tap from the app.", 15f, R.color.muted), lp(6))
        note(root)
        root.addView(button("open home life", true) { browse("$HOME_URL?open=settings/widget") }, lp(20))
        root.addView(button("paste a setup link instead") { unfold("setup") }, lp(4))
        if (open == "setup") field(root, "paste your setup link") { saveSetup() }
    }

    private fun confirm(root: LinearLayout, d: DeepLink, current: Setup?) {
        val s = d.setup
        root.addView(text(if (current == null) "found your setup." else "this replaces what the widget uses now.", 15f, R.color.muted), lp(6))
        // a link can come from anywhere: say where the calendar is read from when it isn't Google
        val host = Uri.parse(s.calUrl).host ?: ""
        val calendar = if (!s.hasCalendar) { if (PhoneCalendar.on(this)) "from this phone" else "not connected" } else if (host == "script.google.com") "connected" else "connected, at $host"
        val kept = planTitle()
        val plan = d.plan?.let { title(it) } ?: kept?.let { "keeping $it" } ?: "none"
        root.addView(card(listOf("home" to s.name.lowercase(Locale.US), "calendar" to calendar, "trip plan" to plan)), lp(16))
        root.addView(button("use this setup", true) {
            link = null
            if (d.plan != null) Store.put(this, Store.PLAN to d.plan)
            apply(s)
        }, lp(16))
        root.addView(button("cancel") { link = null; finish() }, lp(4))
    }

    private fun status(root: LinearLayout, s: Setup) {
        note(root)
        val now = Instant.now()
        val away = Store.away(this, s, now)
        val home = s.name.lowercase(Locale.US) + (away?.let { "\nnow in ${it.city.lowercase(Locale.US)}" } ?: "")
        root.addView(card(listOf(
            "home" to home, "weather" to weatherStatus(now), "calendar" to calendarStatus(s, now), "trip plan" to (planTitle() ?: "none"),
        )), lp(16))

        val onPhone = PhoneCalendar.on(this)
        val offer = !onPhone && (!s.hasCalendar || Store.calProblem(this) != null)
        if (offer) {
            root.addView(button("use this phone's calendar", true) { usePhone() }, lp(16))
            root.addView(text("the widget can read the calendar that's already on this phone. no link needed, and your events stay on the phone.",
                14f, R.color.muted), lp(6))
        }

        placed = isPlaced()
        val mgr = AppWidgetManager.getInstance(this)
        if (!placed && mgr.isRequestPinAppWidgetSupported) {
            root.addView(button("add to home screen", !offer) {
                mgr.requestPinAppWidget(ComponentName(this, HomeLifeWidget::class.java), null, null)
            }, lp(16))
        } else {
            val how = if (placed) "it's on your home screen. hold it to move or resize it."
            else "to add it, hold an empty spot on your home screen, tap widgets, then drag home life out."
            root.addView(text(how, 14f, R.color.muted), lp(16))
        }
        val refresh = button(if (busy) "checking\u2026" else "refresh now", placed && !offer) { refresh() }
        refresh.isEnabled = !busy
        root.addView(refresh, lp(8))

        root.addView(button("change setup") { unfold("setup") }, lp(12))
        if (open == "setup") field(root, "paste your setup link", !offer) { saveSetup() }
        root.addView(button("trip plan") { unfold("plan") })
        if (open == "plan") {
            field(root, "paste a trip plan link", !offer) { savePlan() }
            if (Store.str(this, Store.PLAN) != null) root.addView(button("remove trip plan") {
                Store.put(this, Store.PLAN to null)
                unfold("plan")
                WidgetRender.updateAll(this)
            }, lp(4))
        }
        if (onPhone) root.addView(button("stop using this phone's calendar") { phoneOff() })
        root.addView(button("open home life") { browse(HOME_URL) })
    }

    private fun title(plan: String): String? =
        try { org.json.JSONObject(plan).optString("title").take(80).ifBlank { null } } catch (e: Exception) { null }

    private fun planTitle(): String? = Store.str(this, Store.PLAN)?.let { title(it) }

    private fun weatherStatus(now: Instant): String {
        val at = WidgetRender.timeLabel(Store.long(this, Store.WEATHER_AT), now)
        return when {
            busy -> "checking\u2026"
            Store.str(this, Store.WEATHER_ERR) != null ->
                "couldn't reach the weather. check your connection, then tap refresh now." + (if (at.isEmpty()) "" else " showing $at.")
            at.isEmpty() -> "not checked yet. tap refresh now."
            else -> at
        }
    }

    private fun calendarStatus(s: Setup, now: Instant): String {
        val onPhone = PhoneCalendar.on(this)
        if (!s.hasCalendar && !onPhone) return "not connected. connect it in home life, then set up the widget again."
        // what is still to come: finished events stay cached, because past flights say where you are
        val n = Store.events(this).count {
            (if (it.allDay) parseDate(it.end)?.atStartOfDay(s.zone)?.toInstant() else parseInstant(it.end, s.zone))?.isAfter(now) ?: true
        }
        // the phone's answer is there long before the script's
        if (busy && !(onPhone && n > 0)) return "checking\u2026"
        val at = WidgetRender.timeLabel(Store.long(this, Store.CAL_AT), now)
        val showing = if (at.isEmpty()) "" else " showing $at."
        val events = "$n ${if (n == 1) "event" else "events"}"
        return when (Store.calProblem(this)) {
            CalProblem.KEY -> "the key doesn't match.$showing"
            CalProblem.LINK -> "the calendar link didn't send your calendar.$showing"
            CalProblem.DOWN -> "it isn't answering. tap refresh now in a minute.$showing"
            CalProblem.EMPTY -> "this phone has no calendar to read. turn on calendar sync for your google account in the phone's settings, then tap refresh now."
            else -> when {
                at.isEmpty() -> "not checked yet. tap refresh now."
                !onPhone || Store.str(this, Store.CAL_FROM) != Store.FROM_PHONE -> "$events, $at"
                n == 0 -> "nothing on this phone's calendar for the next two weeks. if that's wrong, turn on calendar sync for your google account in the phone's settings."
                else -> "$events from this phone, $at"
            }
        }
    }

    // ---------- actions ----------

    private fun isPlaced() =
        AppWidgetManager.getInstance(this).getAppWidgetIds(ComponentName(this, HomeLifeWidget::class.java)).isNotEmpty()

    private fun apply(s: Setup) {
        Store.saveSetup(this, s)
        open = null
        draft = ""
        message = ""
        Work.schedule(this)
        WidgetRender.updateAll(this)
        refresh()
    }

    private fun saveSetup() {
        val r = parseSetup(draft)
        val s = r.value
        if (s == null) {
            message = r.error ?: "couldn't read that link."
            render()
        } else {
            apply(s)
        }
    }

    private fun savePlan() {
        val r = parsePlan(draft)
        val p = r.value
        if (p == null) {
            message = r.error ?: "couldn't read that plan."
        } else {
            Store.put(this, Store.PLAN to p)
            open = null
            draft = ""
            message = ""
            WidgetRender.updateAll(this)
        }
        render()
    }

    private fun usePhone() {
        when {
            PhoneCalendar.allowed(this) -> phoneOn()
            blocked -> appSettings()
            else -> requestPermissions(arrayOf(Manifest.permission.READ_CALENDAR), ASK_CALENDAR)
        }
    }

    private fun phoneOn() {
        Store.put(this, Store.PHONE_CAL to "on")
        blocked = false
        message = ""
        refresh()
    }

    private fun phoneOff() {
        Store.put(this, Store.PHONE_CAL to null)
        if (Store.str(this, Store.CAL_FROM) == Store.FROM_PHONE) {
            Store.put(this, Store.CALENDAR to null, Store.CAL_AT to null, Store.CAL_FROM to null)
        }
        if (Store.calProblem(this) == CalProblem.EMPTY) Store.put(this, Store.CAL_ERR to null)
        message = ""
        WidgetRender.updateAll(this)
        refresh()
    }

    private fun appSettings() {
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "couldn't open the phone's settings", Toast.LENGTH_SHORT).show()
        }
    }

    /** Fetches right here (not through WorkManager) so the rows can say how it went. */
    private fun refresh() {
        fetching++
        render()
        val app = applicationContext
        Thread {
            Fetch.run(app, weather = true, calendar = true) {
                WidgetRender.updateAll(app)
                // show what has arrived so far, but never rebuild the screen under someone's typing
                handler.post { if (!isDestroyed && open == null) render() }
            }
            handler.post {
                fetching--
                if (!isDestroyed) render()
            }
        }.start()
    }

    private fun browse(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "no browser found", Toast.LENGTH_SHORT).show()
        }
    }

    private companion object {
        const val ASK_CALENDAR = 1
    }
}
