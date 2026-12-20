package expo.modules.usagestats

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class UsageStatsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("UsageStats")

    AsyncFunction("getUsageAccessStatus") {
      val current = context
      mapOf(
        "supported" to true,
        "granted" to UsageStatsReader.hasUsageAccess(current),
        "sdkInt" to Build.VERSION.SDK_INT,
        "platform" to "android",
      )
    }

    AsyncFunction("openUsageAccessSettings") {
      val current = context
      val packageUri = Uri.parse("package:${current.packageName}")
      val candidates = listOf(
        Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply { data = packageUri },
        Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS),
      )
      startFirstAvailable(current, candidates)
    }

    AsyncFunction("openBatteryOptimizationSettings") {
      val current = context
      startFirstAvailable(
        current,
        listOf(
          Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${current.packageName}")
          },
        ),
      )
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
        return@AsyncFunction true
      }
      val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      powerManager.isIgnoringBatteryOptimizations(context.packageName)
    }

    AsyncFunction("queryDailyUsage") { dateKey: String ->
      UsageStatsReader.queryDailyUsage(context, dateKey)
    }

    AsyncFunction("getAppMetadata") { packageNames: List<String>, includeIcons: Boolean ->
      UsageStatsReader.getAppMetadata(context, packageNames, includeIcons)
    }
  }

  private fun startFirstAvailable(context: Context, intents: List<Intent>) {
    for (intent in intents) {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (intent.resolveActivity(context.packageManager) != null) {
        context.startActivity(intent)
        return
      }
    }
    val fallback = Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(fallback)
  }
}
