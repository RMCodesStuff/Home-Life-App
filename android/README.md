# Home Life widget (Android)

A small native companion app whose only job is an Android home screen widget for the Home Life web app (Chrome cannot give a
web app a widget). The widget shows the temperature, what is next, and the days ahead. Tapping it opens
`https://rmcodesstuff.github.io/Home-Life-App/`.

Users get the APK from the install page, `android/index.html` (served at `/Home-Life-App/android/`).

## Setup

- **One tap:** the web app links to `homelife://setup?d=<payload>[&p=<plan payload>]`. `d` is the same base64url payload as a
  `#setup=` link (`js/devicesetup.js`), `p` a `#plan=` payload (`z.…`/`j.…`, `js/plan.js`). Any web page can send such a link,
  so the app shows what it found and applies nothing until "use this setup" is tapped.
- **By hand:** paste a setup link, its payload or the JSON.

Home, units, calendar url and key, the names of hidden calendars, the manual trip and hidden trips are kept in private
SharedPreferences only.

## How it works

- `FetchWorker` (WorkManager): seven days of weather from Open-Meteo every 30 min, 14 days of calendar (the same
  `?key=…&days=14&from=lat,lon` request as `js/calendar.js`) every 60 min, plus on setup and refresh. Results are cached and
  the widget renders only from the cache, so it shows the last data when offline. Errors are stored as a code, never as a
  message that could hold the url.
- `PhoneCalendar.kt`: the calendars already on the phone, for when there is no link or the script can't be read. It is off
  until "use this phone's calendar" is tapped and Android's calendar permission is allowed. The script wins whenever it
  answers, since it also knows leave-by times; otherwise the phone's events are shown with no error, and they are re-read
  with each weather update. The events stay on the phone.
- `Travel.kt`: where you are, from the flights on the calendar (the rules of `js/travel.js`), using `data/airports.json`. Away,
  the widget shows that place's weather, name and times. No airport match means home.
- `HomeLifeWidget` / `WidgetRender`: RemoteViews, resizable from one short row up. On Android 12+ each size the launcher
  reports gets its own views; before that, one for portrait and one for landscape.
  - `Space.kt` hands out the height: header, calendar problem, next event, five days, more events (up to 5 rows over 2 days),
    hours, verse. Hours show when there are no events, or to fill a tall widget with a sparse calendar.
  - Under 250dp wide: header and the next event. Too short for that: a single row.
- `SetupActivity`: not set up, set up (what was last fetched and what to do if it failed), or confirming a link.
- `Verse`: the slot and special day rules of `data/verses.json`. It is only shown when the whole verse fits.
- `data/` at the repo root is bundled as assets.
- Dependencies: Kotlin stdlib, `androidx.core:core-ktx`, `androidx.work:work-runtime-ktx`.
- Permissions: `INTERNET`, and `READ_CALENDAR`, asked for only when the person chooses the phone's calendar.

Plain Kotlin (no Android classes): `Travel.kt`, `NextUp.kt` (what comes next, by day) and `Space.kt`.

## Icons and preview

`node tools/build-widget-icons.mjs` writes the vector drawables (`res/drawable/wx_*.xml`, `ic_refresh.xml`) from `js/icons.js`.
Run it after changing those icons and commit the result. The widget picker shows `res/layout/widget_preview.xml`; older
launchers show `res/drawable-nodpi/widget_preview.png` (and `-night`), a picture of that layout.

## The signing keystore is committed on purpose

`keystore/sideload.jks` (password `homelife`, alias `sideload`) is **public and not a secret**. This is a personal,
sideloaded app; the point of the key is a stable signature so a newer APK installs over the old one. Do not reuse this
key for anything else, and never publish this app to a store with it.

## Build

There is no Gradle wrapper jar in the repo. CI uses Gradle 8.9 (`gradle/actions/setup-gradle`), JDK 17 and the Android SDK
on the GitHub runner:

```
gradle -p android assembleRelease
```

`versionCode` is `GITHUB_RUN_NUMBER` (1 locally), `versionName` is `1.<run>`.

- `.github/workflows/android.yml` builds on any push touching `android/**` or `data/verses.json` and uploads the APK as an artifact.
- `.github/workflows/pages.yml` builds the APK on every deploy and publishes it as `android/home-life-widget.apk`.
  If that build fails the site still deploys, just without the APK.
