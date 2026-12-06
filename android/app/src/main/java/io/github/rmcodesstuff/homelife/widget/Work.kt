package io.github.rmcodesstuff.homelife.widget

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/** kind = "weather", "calendar" or "all". Never throws: failures are cached as an error string and the widget keeps its last data. */
class FetchWorker(private val ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        val kind = inputData.getString("kind") ?: "all"
        if (kind != "calendar") {
            Fetch.weather(ctx)
            WidgetRender.updateAll(ctx)
        }
        if (kind != "weather") {
            Fetch.calendar(ctx)
            WidgetRender.updateAll(ctx)
        }
        return Result.success()
    }
}

object Work {
    private val net = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Weather every 30 minutes, calendar every 60. KEEP, so calling this again is harmless. */
    fun schedule(c: Context) {
        val wm = WorkManager.getInstance(c.applicationContext)
        wm.enqueueUniquePeriodicWork("weather", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<FetchWorker>(30, TimeUnit.MINUTES).setConstraints(net)
                .setInputData(workDataOf("kind" to "weather")).build())
        wm.enqueueUniquePeriodicWork("calendar", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<FetchWorker>(60, TimeUnit.MINUTES).setConstraints(net)
                .setInputData(workDataOf("kind" to "calendar")).build())
    }

    fun refreshNow(c: Context) {
        WorkManager.getInstance(c.applicationContext).enqueueUniqueWork("now", ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<FetchWorker>().setConstraints(net)
                .setInputData(workDataOf("kind" to "all")).build())
    }

    fun cancel(c: Context) {
        val wm = WorkManager.getInstance(c.applicationContext)
        wm.cancelUniqueWork("weather")
        wm.cancelUniqueWork("calendar")
    }
}
