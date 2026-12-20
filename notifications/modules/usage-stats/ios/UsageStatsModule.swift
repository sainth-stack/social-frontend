import ExpoModulesCore

public class UsageStatsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UsageStats")

    AsyncFunction("getUsageAccessStatus") {
      return [
        "supported": false,
        "granted": false,
        "sdkInt": 0,
        "platform": "ios"
      ]
    }

    AsyncFunction("openUsageAccessSettings") {
      throw Exception(name: "UNSUPPORTED", description: "Screen time tracking is available on Android.", code: "UNSUPPORTED")
    }

    AsyncFunction("openBatteryOptimizationSettings") {
      throw Exception(name: "UNSUPPORTED", description: "Screen time tracking is available on Android.", code: "UNSUPPORTED")
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      return true
    }

    AsyncFunction("queryDailyUsage") { (_: String) in
      throw Exception(name: "UNSUPPORTED", description: "Screen time tracking is available on Android.", code: "UNSUPPORTED")
    }

    AsyncFunction("getAppMetadata") { (_: [String], _: Bool) in
      return [] as [Any]
    }
  }
}
