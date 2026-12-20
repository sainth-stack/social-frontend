package expo.modules.usagestats

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Process
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.util.Calendar
import kotlin.math.max
import kotlin.math.min

internal object UsageStatsReader {
  private val IGNORED_PACKAGES = setOf(
    "android",
    "com.android.systemui",
    "com.android.launcher",
    "com.android.launcher3",
    "com.google.android.apps.nexuslauncher",
    "com.sec.android.app.launcher",
    "com.miui.home",
    "com.huawei.android.launcher",
    "com.oppo.launcher",
    "com.android.permissioncontroller",
    "com.google.android.permissioncontroller",
  )

  fun hasUsageAccess(context: Context): Boolean {
    val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      appOps.unsafeCheckOpNoThrow(
        AppOpsManager.OPSTR_GET_USAGE_STATS,
        Process.myUid(),
        context.packageName,
      )
    } else {
      @Suppress("DEPRECATION")
      appOps.checkOpNoThrow(
        AppOpsManager.OPSTR_GET_USAGE_STATS,
        Process.myUid(),
        context.packageName,
      )
    }

    if (mode == AppOpsManager.MODE_ALLOWED) {
      return true
    }

    // Some OEMs report MODE_DEFAULT even after the user grants access.
    if (mode == AppOpsManager.MODE_DEFAULT) {
      val end = System.currentTimeMillis()
      val start = end - 60_000L
      val stats = usageStatsManager(context).queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end)
      return !stats.isNullOrEmpty()
    }

    return false
  }

  fun queryDailyUsage(context: Context, dateKey: String): Map<String, Any> {
    if (!hasUsageAccess(context)) {
      throw UsageAccessDeniedException()
    }

    val (start, exclusiveEnd) = dayBounds(dateKey)
    val now = System.currentTimeMillis()
    val end = min(exclusiveEnd, now)
    if (end <= start) {
      return mapOf(
        "date" to dateKey,
        "totalForegroundMs" to 0L,
        "eventsSupported" to true,
        "apps" to emptyList<Map<String, Any?>>(),
      )
    }

    val manager = usageStatsManager(context)
    val eventSummary = summarizeEvents(manager, start, end)
    val statsSummary = summarizeUsageStats(manager, start, end)
    val packages = linkedSetOf<String>().apply {
      addAll(eventSummary.durations.keys)
      addAll(statsSummary.durations.keys)
    }

    val apps = mutableListOf<Map<String, Any?>>()
    var totalForegroundMs = 0L

    for (packageName in packages) {
      if (shouldSkip(packageName, context.packageName)) continue

      val eventDuration = eventSummary.durations[packageName] ?: 0L
      val statsDuration = statsSummary.durations[packageName] ?: 0L
      val duration = when {
        eventDuration > 0L -> eventDuration
        else -> statsDuration
      }
      if (duration <= 0L) continue

      val lastUsed = max(
        eventSummary.lastUsed[packageName] ?: 0L,
        statsSummary.lastUsed[packageName] ?: 0L,
      )
      val launchCount = eventSummary.launches[packageName] ?: 0
      val resolvedDuration = duration

      totalForegroundMs += resolvedDuration
      apps.add(
        mapOf(
          "packageName" to packageName,
          "appName" to resolveAppName(context, packageName),
          "totalForegroundMs" to resolvedDuration,
          "lastUsedAt" to lastUsed,
          "launchCount" to launchCount,
        ),
      )
    }

    apps.sortByDescending { (it["totalForegroundMs"] as Long) }

    return mapOf(
      "date" to dateKey,
      "totalForegroundMs" to totalForegroundMs,
      "eventsSupported" to eventSummary.hasEvents,
      "apps" to apps,
    )
  }

  fun getAppMetadata(context: Context, packageNames: List<String>, includeIcons: Boolean): List<Map<String, Any?>> {
    return packageNames.map { packageName ->
      mapOf(
        "packageName" to packageName,
        "appName" to resolveAppName(context, packageName),
        "iconBase64" to if (includeIcons) resolveAppIcon(context, packageName) else null,
      )
    }
  }

  private fun usageStatsManager(context: Context): UsageStatsManager {
    return context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
  }

  private fun shouldSkip(packageName: String, selfPackage: String): Boolean {
    if (packageName == selfPackage) return true
    if (IGNORED_PACKAGES.contains(packageName)) return true
    return packageName.endsWith(".launcher") || packageName.contains("inputmethod")
  }

  private fun dayBounds(dateKey: String): Pair<Long, Long> {
    val parts = dateKey.split("-")
    require(parts.size == 3) { "Date must be yyyy-MM-dd" }
    val calendar = Calendar.getInstance()
    calendar.set(Calendar.YEAR, parts[0].toInt())
    calendar.set(Calendar.MONTH, parts[1].toInt() - 1)
    calendar.set(Calendar.DAY_OF_MONTH, parts[2].toInt())
    calendar.set(Calendar.HOUR_OF_DAY, 0)
    calendar.set(Calendar.MINUTE, 0)
    calendar.set(Calendar.SECOND, 0)
    calendar.set(Calendar.MILLISECOND, 0)
    val start = calendar.timeInMillis
    calendar.add(Calendar.DAY_OF_MONTH, 1)
    return start to calendar.timeInMillis
  }

  private fun summarizeUsageStats(
    manager: UsageStatsManager,
    start: Long,
    end: Long,
  ): StatsSummary {
    val durations = mutableMapOf<String, Long>()
    val lastUsed = mutableMapOf<String, Long>()
    val stats = manager.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end).orEmpty()

    for (item in stats) {
      val packageName = item.packageName ?: continue
      val foreground = item.totalTimeInForeground
      if (foreground <= 0L && item.lastTimeUsed < start) continue
      durations[packageName] = (durations[packageName] ?: 0L) + max(foreground, 0L)
      lastUsed[packageName] = max(lastUsed[packageName] ?: 0L, item.lastTimeUsed)
    }

    return StatsSummary(durations, lastUsed)
  }

  private fun summarizeEvents(manager: UsageStatsManager, start: Long, end: Long): EventSummary {
    val events = manager.queryEvents(start, end)
    val event = UsageEvents.Event()
    val durations = mutableMapOf<String, Long>()
    val launches = mutableMapOf<String, Int>()
    val lastUsed = mutableMapOf<String, Long>()
    val sessionStartedAt = mutableMapOf<String, Long>()
    var lastResumedPackage: String? = null
    var sawEvent = false

    val resumeType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      UsageEvents.Event.ACTIVITY_RESUMED
    } else {
      @Suppress("DEPRECATION")
      UsageEvents.Event.MOVE_TO_FOREGROUND
    }
    val pauseType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      UsageEvents.Event.ACTIVITY_PAUSED
    } else {
      @Suppress("DEPRECATION")
      UsageEvents.Event.MOVE_TO_BACKGROUND
    }

    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      val packageName = event.packageName ?: continue
      val timestamp = event.timeStamp
      if (timestamp < start || timestamp > end) continue
      sawEvent = true

      when (event.eventType) {
        resumeType -> {
          lastUsed[packageName] = timestamp
          val alreadyOpen = sessionStartedAt.containsKey(packageName)
          if (!alreadyOpen) {
            sessionStartedAt[packageName] = timestamp
            if (lastResumedPackage != packageName) {
              launches[packageName] = (launches[packageName] ?: 0) + 1
            }
          }
          lastResumedPackage = packageName
        }
        pauseType, UsageEvents.Event.ACTIVITY_STOPPED -> {
          val started = sessionStartedAt.remove(packageName)
          if (started != null) {
            durations[packageName] = (durations[packageName] ?: 0L) + max(0L, timestamp - started)
          }
          if (lastResumedPackage == packageName) {
            lastResumedPackage = null
          }
        }
        UsageEvents.Event.DEVICE_SHUTDOWN, UsageEvents.Event.DEVICE_STARTUP -> {
          closeOpenSessions(sessionStartedAt, durations, timestamp)
          lastResumedPackage = null
        }
      }
    }

    closeOpenSessions(sessionStartedAt, durations, end)
    return EventSummary(sawEvent, durations, launches, lastUsed)
  }

  private fun closeOpenSessions(
    sessionStartedAt: MutableMap<String, Long>,
    durations: MutableMap<String, Long>,
    end: Long,
  ) {
    for ((packageName, started) in sessionStartedAt) {
      durations[packageName] = (durations[packageName] ?: 0L) + max(0L, end - started)
    }
    sessionStartedAt.clear()
  }

  private fun resolveAppName(context: Context, packageName: String): String {
    return try {
      val pm = context.packageManager
      val info = pm.getApplicationInfo(packageName, 0)
      pm.getApplicationLabel(info).toString()
    } catch (_: PackageManager.NameNotFoundException) {
      packageName.substringAfterLast('.')
    }
  }

  private fun resolveAppIcon(context: Context, packageName: String): String? {
    return try {
      val drawable = context.packageManager.getApplicationIcon(packageName)
      drawableToBase64(drawable)
    } catch (_: Exception) {
      null
    }
  }

  private fun drawableToBase64(drawable: Drawable, size: Int = 96): String {
    val bitmap = if (drawable is BitmapDrawable && drawable.bitmap != null) {
      Bitmap.createScaledBitmap(drawable.bitmap, size, size, true)
    } else {
      val created = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(created)
      drawable.setBounds(0, 0, canvas.width, canvas.height)
      drawable.draw(canvas)
      created
    }
    val stream = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
    return Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
  }

  private data class StatsSummary(
    val durations: Map<String, Long>,
    val lastUsed: Map<String, Long>,
  )

  private data class EventSummary(
    val hasEvents: Boolean,
    val durations: Map<String, Long>,
    val launches: Map<String, Int>,
    val lastUsed: Map<String, Long>,
  )
}

internal class UsageAccessDeniedException : Exception("USAGE_ACCESS_DENIED")
