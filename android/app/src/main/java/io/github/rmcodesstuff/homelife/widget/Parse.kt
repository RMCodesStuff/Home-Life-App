package io.github.rmcodesstuff.homelife.widget

import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.time.ZoneId
import java.util.zip.Inflater

class Parsed<T>(val value: T?, val error: String?)

private const val MAX_PLAN_JSON = 200 * 1024
private val DATE_RE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val TIME_RE = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")

private fun b64u(s: String): ByteArray = Base64.decode(s, Base64.URL_SAFE or Base64.NO_WRAP)

/** The web app's device link: `...#setup=<base64url JSON>` (see js/devicesetup.js). A bare payload also works. */
fun parseSetup(input: String): Parsed<Setup> {
    var t = input.filter { !it.isWhitespace() }
    val at = t.indexOf("#setup=")
    if (at >= 0) t = t.substring(at + 7)
    if (t.isEmpty()) return Parsed(null, "paste your setup link first.")
    val root: JSONObject
    try {
        root = JSONObject(String(b64u(t), Charsets.UTF_8))
    } catch (e: Exception) {
        return Parsed(null, "that setup link is damaged or cut off. copy it again.")
    }
    if (root.optString("app") != "home-life") return Parsed(null, "that link isn't from home life.")
    if (root.optInt("v", -1) != 1) return Parsed(null, "that link is from a different version of home life.")
    val s = root.optJSONObject("settings") ?: return Parsed(null, "that setup link has no settings in it.")
    val home = s.optJSONObject("home")
    val lat = home?.optDouble("lat", Double.NaN) ?: Double.NaN
    val lon = home?.optDouble("lon", Double.NaN) ?: Double.NaN
    if (home == null || lat.isNaN() || lon.isNaN()) {
        return Parsed(null, "that setup link has no home city. set a home city in home life first, then copy the link again.")
    }
    val cal = s.optJSONObject("calendar")
    var calUrl = cal?.optString("url", "")?.trim() ?: ""
    var calKey = cal?.optString("secret", "")?.trim() ?: ""
    if (calUrl.contains("?")) {
        // tolerate a url with the key still on it
        if (calKey.isEmpty()) calKey = Uri.parse(calUrl).getQueryParameter("key")?.trim() ?: ""
        calUrl = calUrl.substringBefore("?")
    }
    if (!calUrl.startsWith("https://")) { calUrl = ""; calKey = "" }
    val units = if (s.optString("units") == "metric") "metric" else "imperial"
    return Parsed(Setup(home.optString("name", "").ifBlank { "home" }, lat, lon, home.optString("timezone", ""), units, calUrl, calKey), null)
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
