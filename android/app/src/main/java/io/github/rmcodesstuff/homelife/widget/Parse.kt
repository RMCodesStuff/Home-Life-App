package io.github.rmcodesstuff.homelife.widget

import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.time.LocalDate
import java.time.ZoneId
import java.util.zip.Inflater

class Parsed<T>(val value: T?, val error: String?)

private const val MAX_PLAN_JSON = 200 * 1024
private val DATE_RE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val TIME_RE = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")

private fun b64u(s: String): ByteArray = Base64.decode(s, Base64.URL_SAFE or Base64.NO_WRAP)

/** Characters; real setups are 1 to 4 KB. */
const val MAX_LINK = 60_000

/** The web app's device link (`...#setup=<base64url JSON>`, see js/devicesetup.js), the payload alone, or the JSON. */
fun parseSetup(input: String): Parsed<Setup> {
    if (input.length > MAX_LINK) return Parsed(null, "that setup link is too big to be one of ours.")
    var t = input.trim()
    if (!t.startsWith("{")) {
        t = t.filter { !it.isWhitespace() }
        val at = t.indexOf("#setup=")
        if (at >= 0) t = t.substring(at + 7)
    }
    if (t.isEmpty()) return Parsed(null, "paste your setup link first.")
    val root: JSONObject
    try {
        root = JSONObject(if (t.startsWith("{")) t else String(b64u(t), Charsets.UTF_8))
    } catch (e: Exception) {
        return Parsed(null, "that setup link is damaged or cut off. copy it again.")
    }
    if (root.optString("app") != "home-life") return Parsed(null, "that link isn't from home life.")
    if (root.optInt("v", -1) != 1) return Parsed(null, "that link is from a different version of home life.")
    val s = root.optJSONObject("settings") ?: return Parsed(null, "that setup link has no settings in it.")
    val home = s.optJSONObject("home")
    val lat = home?.optDouble("lat", Double.NaN) ?: Double.NaN
    val lon = home?.optDouble("lon", Double.NaN) ?: Double.NaN
    if (home == null || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) {
        return Parsed(null, "that setup link has no home city. set one in home life, then try again.")
    }
    val cal = s.optJSONObject("calendar")
    var calUrl = cal?.optString("url", "")?.trim() ?: ""
    var calKey = cal?.optString("secret", "")?.trim() ?: ""
    if (calUrl.contains("?")) {
        // tolerate a url with the key still on it
        if (calKey.isEmpty()) calKey = Uri.parse(calUrl).getQueryParameter("key")?.trim() ?: ""
        calUrl = calUrl.substringBefore("?")
    }
    if (!calUrl.startsWith("https://") || calUrl.length > 500) { calUrl = ""; calKey = "" }
    val units = if (s.optString("units") == "metric") "metric" else "imperial"
    val trip = s.optJSONObject("trip")
    val name = home.optString("name", "").take(80).ifBlank { "home" }
    return Parsed(Setup(name, lat, lon, home.optString("timezone", "").take(60), units, calUrl, calKey,
        trip?.optJSONObject("manual")?.let { manualTripOf(it) },
        ignoreList(trip?.optJSONArray("ignore")?.toString(), LocalDate.now().minusDays(1)),
        hiddenCalendars(s.optJSONObject("calendars"))), null)
}

/** The app keeps `{calendar name: {show: false}}` for the ones switched off there. */
private fun hiddenCalendars(o: JSONObject?): Set<String> =
    o?.keys()?.asSequence()?.filter { o.optJSONObject(it)?.optBoolean("show", true) == false }?.take(60)?.toSet() ?: emptySet()

/** What `homelife://setup?d=<setup payload>[&p=<plan payload>]` carries. */
class DeepLink(val setup: Setup, val plan: String?)

/** Any web page can send one of these, so nothing is applied here; the screen asks first. */
fun parseDeepLink(link: String): Parsed<DeepLink> {
    val bad = Parsed<DeepLink>(null, "that link didn't work. go back to home life and tap set up the widget again.")
    if (link.length > MAX_LINK) return bad
    val uri = try { Uri.parse(link) } catch (e: Exception) { return bad }
    if (uri.scheme != "homelife" || uri.host != "setup" || !uri.isHierarchical) return bad
    val d = uri.getQueryParameter("d") ?: return bad
    if (d.isEmpty() || !d.all { it.isLetterOrDigit() || it == '-' || it == '_' }) return bad
    val setup = parseSetup(d)
    val value = setup.value ?: return Parsed(null, setup.error)
    val plan = uri.getQueryParameter("p")?.takeIf { it.isNotEmpty() }?.let { parsePlan(it).value }
    return Parsed(DeepLink(value, plan), null)
}

private fun inflateRaw(bytes: ByteArray, cap: Int): ByteArray {
    val inf = Inflater(true)
    try {
        inf.setInput(bytes)
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (!inf.finished()) {
            val n = inf.inflate(buf)
            if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break
            out.write(buf, 0, n)
            if (out.size() > cap) throw IllegalStateException("too big")
        }
        if (!inf.finished()) throw IllegalStateException("cut off")
        return out.toByteArray()
    } finally {
        inf.end()
    }
}

/** A trip plan link (`#plan=z.<deflate-raw>` or `j.<json>`), a bare payload, or the raw JSON. Returns the plan JSON text. */
fun parsePlan(input: String): Parsed<String> {
    val t0 = input.trim()
    if (t0.isEmpty()) return Parsed(null, "paste a plan link first.")
    val text: String
    try {
        if (t0.startsWith("{")) {
            text = t0
        } else {
            var p = t0.filter { !it.isWhitespace() }
            val at = p.indexOf("#plan=")
            if (at >= 0) p = p.substring(at + 6)
            val kind = p.take(2)
            if (kind != "z." && kind != "j.") return Parsed(null, "that doesn't look like a trip plan link.")
            var bytes = b64u(p.substring(2))
            if (kind == "z.") bytes = inflateRaw(bytes, MAX_PLAN_JSON * 4)
            text = String(bytes, Charsets.UTF_8)
        }
    } catch (e: Exception) {
        return Parsed(null, "couldn't read that plan link. it may be cut off.")
    }
    if (text.length > MAX_PLAN_JSON) return Parsed(null, "that plan is too big.")
    try {
        val o = JSONObject(text)
        if (o.optInt("v", -1) != 1 || o.optString("kind") != "home-life-plan") return Parsed(null, "that isn't a home life trip plan.")
        if (o.optString("title").isBlank()) return Parsed(null, "the plan needs a title.")
        try { ZoneId.of(o.optString("tz")) } catch (e: Exception) { return Parsed(null, "the plan's time zone isn't valid.") }
        val days = o.optJSONArray("days")
        if (days == null || days.length() < 1 || days.length() > 31) return Parsed(null, "the plan needs 1 to 31 days.")
        for (i in 0 until days.length()) {
            val d = days.optJSONObject(i) ?: return Parsed(null, "a day in the plan is malformed.")
            if (!DATE_RE.matches(d.optString("date"))) return Parsed(null, "every day needs a date like 2027-03-06.")
            val items = d.optJSONArray("items") ?: continue
            for (j in 0 until items.length()) {
                val stop = items.optJSONObject(j) ?: return Parsed(null, "a stop on ${d.optString("date")} is malformed.")
                if (!TIME_RE.matches(stop.optString("time")) || stop.optString("title").isBlank()) {
                    return Parsed(null, "a stop on ${d.optString("date")} needs a time like 09:00 and a title.")
                }
            }
        }
        return Parsed(text, null)
    } catch (e: Exception) {
        return Parsed(null, "couldn't read that plan link. it may be cut off.")
    }
}
