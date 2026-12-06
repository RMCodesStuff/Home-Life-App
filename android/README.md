# Home Life widget (Android)

A small native companion app whose only job is an Android home-screen widget for the Home Life web app
(Chrome cannot give a web app a widget). The widget shows the weather at home, the next trip-plan stop or calendar
event, and the daily verse. Tapping it opens `https://rmcodesstuff.github.io/Home-Life-App/`.

Users get the APK from the install page, `android/index.html` (served at `/Home-Life-App/android/`).

## How it works

- `SetupActivity`: paste the web app's device link (`#setup=<base64url JSON>`, see `js/devicesetup.js`) and optionally a
  trip plan link (`#plan=z.…`/`j.…`, see `js/plan.js`). Home, units and calendar url/key are kept in private
  SharedPreferences only.
- `FetchWorker` (WorkManager): weather from Open-Meteo every 30 min, calendar (same `?key=…&days=2` request as
  `js/calendar.js`) every 60 min, plus on save/refresh. Network constraint, 90 s timeouts. Results are cached; the widget
  renders only from the cache, so it shows the last data when offline.
- `HomeLifeWidget` / `WidgetRender`: RemoteViews, resizable (2x2 to 4x3). Layout adapts to the size reported by the launcher.
- `Verse`: the same slot/special-day rules as `data/verses.json` (leap-year slots, Palm Sunday, Good Friday, Easter,
  Thanksgiving). `data/verses.json` at the repo root is bundled as an asset; if it is missing the verse line hides.
- Dependencies: Kotlin stdlib, `androidx.core:core-ktx`, `androidx.work:work-runtime-ktx`. Permission: `INTERNET` only.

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
