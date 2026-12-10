package io.github.rmcodesstuff.homelife.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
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
import java.text.DateFormat
import java.util.Date

/** Plain framework views, built in code. Colors come from res/values(-night)/colors.xml. */
class SetupActivity : Activity() {
    private lateinit var setupInput: EditText
    private lateinit var planInput: EditText
    private lateinit var setupFound: TextView
    private lateinit var planFound: TextView
    private lateinit var status: TextView
    private val handler = Handler(Looper.getMainLooper())

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun col(id: Int) = getColor(id)

    private fun text(s: String, sizeSp: Float, color: Int, bold: Boolean = false, serif: Boolean = false): TextView {
        val t = TextView(this)
        t.text = s
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        t.setTextColor(color)
        if (serif) t.typeface = Typeface.SERIF
        else if (bold) t.typeface = Typeface.DEFAULT_BOLD
        return t
    }

    private fun lp(top: Int = 0) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        .also { it.topMargin = dp(top) }

    private fun field(hint: String): EditText {
        val e = EditText(this)
        e.hint = hint
        e.setHintTextColor(col(R.color.muted))
        e.setTextColor(col(R.color.ink))
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        e.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        e.minLines = 2
        e.maxLines = 4
        e.gravity = Gravity.TOP or Gravity.START
        e.setPadding(dp(12), dp(10), dp(12), dp(10))
        e.background = GradientDrawable().also {
            it.setColor(col(R.color.card)); it.setStroke(dp(1), col(R.color.line)); it.cornerRadius = dp(12).toFloat()
        }
        return e
    }

    private fun button(label: String, primary: Boolean, onClick: () -> Unit): Button {
        val b = Button(this)
        b.text = label
        b.isAllCaps = false
        b.minHeight = dp(48)
        b.setTextColor(if (primary) getColor(android.R.color.white) else col(R.color.accent))
        b.background = GradientDrawable().also {
            it.cornerRadius = dp(24).toFloat()
            if (primary) it.setColor(col(R.color.accent)) else { it.setColor(col(R.color.bg)); it.setStroke(dp(1), col(R.color.accent)) }
        }
        b.stateListAnimator = null
        b.setOnClickListener { onClick() }
        return b
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = dp(20)
        val root = LinearLayout(this)
        root.orientation = LinearLayout.VERTICAL
        root.setPadding(pad, pad, pad, pad)

        root.addView(text("home life widget", 30f, col(R.color.ink), serif = true))
        root.addView(text("weather, what is next, and the daily verse on your home screen. tapping it opens home life.", 14f, col(R.color.muted)), lp(4))

        root.addView(text("1. your setup link", 16f, col(R.color.accent), bold = true), lp(24))
        root.addView(text("in home life on your phone: settings, other devices, copy setup link. then paste it here.", 13f, col(R.color.muted)), lp(2))
        setupInput = field("paste your setup link")
        root.addView(setupInput, lp(8))
        root.addView(button("save", true) { saveSetup() }, lp(8))
        setupFound = text("", 14f, col(R.color.ink))
        root.addView(setupFound, lp(8))

        root.addView(text("2. trip plan (optional)", 16f, col(R.color.accent), bold = true), lp(24))
        root.addView(text("paste a trip plan link and the widget shows your next stop on trip days.", 13f, col(R.color.muted)), lp(2))
        planInput = field("paste a trip plan link")
        root.addView(planInput, lp(8))
        val planRow = LinearLayout(this)
        planRow.orientation = LinearLayout.HORIZONTAL
        val half = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        planRow.addView(button("save trip plan", true) { savePlan() }, half)
        planRow.addView(button("clear plan", false) { clearPlan() }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).also { it.marginStart = dp(8) })
        root.addView(planRow, lp(8))
        planFound = text("", 14f, col(R.color.ink))
        root.addView(planFound, lp(8))

        root.addView(text("3. widget", 16f, col(R.color.accent), bold = true), lp(24))
        root.addView(button("add widget to home screen", true) { pinWidget() }, lp(8))
        root.addView(button("open home life", false) { openHome() }, lp(8))
        root.addView(button("refresh widget now", false) { refreshNow() }, lp(8))
        status = text("", 13f, col(R.color.muted))
        root.addView(status, lp(12))
        root.addView(text("or add it by hand: long-press an empty spot on your home screen, tap widgets, find home life, and drag it out. pull a corner to resize it.", 13f, col(R.color.muted)), lp(12))

        val sv = ScrollView(this)
        sv.isFillViewport = true
        sv.addView(root)
        setContentView(sv)
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacksAndMessages(null)
    }

    private fun describe(s: Setup): String =
        "${s.name.lowercase()} \u00b7 ${if (s.metric) "\u00b0C" else "\u00b0F"} \u00b7 calendar ${if (s.hasCalendar) "connected" else "not connected"}"

    private fun refreshStatus() {
        val s = Store.loadSetup(this)
        setupFound.text = if (s == null) "not set up yet." else "saved: ${describe(s)}"
        val plan = Store.str(this, Store.PLAN)
        planFound.text = if (plan == null) "no trip plan." else try {
            "plan: " + org.json.JSONObject(plan).optString("title").lowercase()
        } catch (e: Exception) { "no trip plan." }
        val tf = DateFormat.getTimeInstance(DateFormat.SHORT)
        val wAt = Store.long(this, Store.WEATHER_AT)
        val wErr = Store.str(this, Store.WEATHER_ERR)
        val cAt = Store.long(this, Store.CAL_AT)
        val cErr = Store.str(this, Store.CAL_ERR)
        val sb = StringBuilder()
        sb.append("weather: ").append(
            if (s == null) "not set up yet"
            else if (wErr != null) "$wErr" + (if (wAt > 0) " (last good update ${tf.format(Date(wAt)).lowercase()})" else "")
            else if (wAt > 0) "updated ${tf.format(Date(wAt)).lowercase()}" else "not fetched yet")
        sb.append("\ncalendar: ").append(
            if (s == null || !s.hasCalendar) "not connected"
            else if (cErr != null) cErr
            else if (cAt > 0) "${Store.long(this, Store.CAL_COUNT)} events \u00b7 ${tf.format(Date(cAt)).lowercase()}"
            else "not fetched yet")
        status.text = sb.toString()
    }

    private fun refreshSoon() {
        handler.removeCallbacksAndMessages(null)
        for (ms in longArrayOf(3000, 8000, 20000, 60000)) handler.postDelayed({ refreshStatus() }, ms)
    }

    private fun saveSetup() {
        val r = parseSetup(setupInput.text.toString())
        val s = r.value
        if (s == null) {
            setupFound.text = r.error ?: "couldn't read that link."
            return
        }
        Store.saveSetup(this, s)
        setupInput.setText("")
        setupFound.text = "found: ${describe(s)}"
        Work.schedule(this)
        Work.refreshNow(this)
        WidgetRender.updateAll(this)
        status.text = "refreshing\u2026"
        refreshSoon()
    }

    private fun savePlan() {
        val r = parsePlan(planInput.text.toString())
        val p = r.value
        if (p == null) {
            planFound.text = r.error ?: "couldn't read that plan."
            return
        }
        Store.put(this, Store.PLAN to p)
        planInput.setText("")
        refreshStatus()
        WidgetRender.updateAll(this)
    }

    private fun clearPlan() {
        Store.put(this, Store.PLAN to null)
        refreshStatus()
        WidgetRender.updateAll(this)
    }

    private fun refreshNow() {
        if (Store.loadSetup(this) == null) {
            Toast.makeText(this, "save your setup link first", Toast.LENGTH_SHORT).show()
            return
        }
        Work.schedule(this)
        Work.refreshNow(this)
        WidgetRender.updateAll(this)
        status.text = "refreshing\u2026"
        refreshSoon()
    }

    private fun openHome() {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(HOME_URL)))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "no browser found", Toast.LENGTH_SHORT).show()
        }
    }

    private fun pinWidget() {
        val mgr = getSystemService(Context.APPWIDGET_SERVICE) as AppWidgetManager
        if (mgr.isRequestPinAppWidgetSupported) {
            mgr.requestPinAppWidget(ComponentName(this, HomeLifeWidget::class.java), null, null)
        } else {
            Toast.makeText(this, "long-press the home screen, then widgets, then home life", Toast.LENGTH_LONG).show()
        }
    }
}
