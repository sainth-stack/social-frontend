import ExpoModulesCore

public class UsageStatsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UsageStats")

    AsyncFunction("getUsageAccessStatus") { () -> [String: Any] in
      return [
        "supported": ScreenTimeReader.isSupported,
        "granted": ScreenTimeReader.isGranted,
        "sdkInt": ProcessInfo.processInfo.operatingSystemVersion.majorVersion,
        "platform": "ios"
      ]
    }

    // iOS grants Screen Time access through an in-app system sheet rather than a settings page.
    AsyncFunction("openUsageAccessSettings") { () async in
      await ScreenTimeReader.requestAccess()
    }

    AsyncFunction("openBatteryOptimizationSettings") { () async in
      await ScreenTimeReader.openAppSettings()
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      return true
    }

    AsyncFunction("queryDailyUsage") { (dateKey: String) async throws -> [String: Any] in
      try await ScreenTimeReader.queryDailyUsage(dateKey: dateKey)
    }

    AsyncFunction("getAppMetadata") { (_: [String], _: Bool) in
      return [] as [Any]
    }
  }
}
