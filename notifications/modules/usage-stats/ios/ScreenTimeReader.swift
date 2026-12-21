import DeviceActivity
import ExpoModulesCore
import FamilyControls
import Foundation
import ManagedSettings
import SwiftUI
import UIKit

enum ScreenTimeReader {
  static var isSupported: Bool {
    if #available(iOS 26.4, *) { return true }
    return false
  }

  static var isGranted: Bool {
    if #available(iOS 26.4, *) {
      return AuthorizationCenter.shared.authorizationStatus == .approvedWithDataAccess
    }
    return false
  }

  static func requestAccess() async {
    guard #available(iOS 26.4, *) else { return }
    let before = AuthorizationCenter.shared.authorizationStatus
    do {
      try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
    } catch {
      // Cancelling the system sheet throws; the status check below decides what happens next.
    }
    // iOS does not show the prompt again after a refusal, so the person has to re-enable access in Settings.
    if before == .denied && !isGranted {
      await openAppSettings()
    }
  }

  @MainActor
  static func openAppSettings() {
    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
    UIApplication.shared.open(url)
  }

  static func queryDailyUsage(dateKey: String) async throws -> [String: Any] {
    guard #available(iOS 26.4, *) else {
      throw Exception(name: "UNSUPPORTED", description: "Screen time needs iOS 26.4 or newer.", code: "UNSUPPORTED")
    }
    guard isGranted else { throw UsageAccessDenied() }

    let (start, dayEnd) = try dayBounds(dateKey)
    let end = min(dayEnd, Date())
    guard end > start else { return emptyDay(dateKey) }

    let isToday = dayEnd > Date()
    do {
      return try await summarize(dateKey: dateKey, interval: DateInterval(start: start, end: end), policy: isToday ? .live : .cached)
    } catch let error as DeviceActivityData.Error {
      switch error {
      case .unauthorized:
        throw UsageAccessDenied()
      case .missingData:
        return emptyDay(dateKey)
      case .unavailable:
        if isToday {
          return try await summarize(dateKey: dateKey, interval: DateInterval(start: start, end: end), policy: .cached)
        }
        throw error
      @unknown default:
        throw error
      }
    }
  }

  @available(iOS 26.4, *)
  private static func summarize(
    dateKey: String,
    interval: DateInterval,
    policy: DeviceActivityData.Policy
  ) async throws -> [String: Any] {
    // Screen Time can merge usage from the person's other devices; this app reports the phone it runs on.
    let model: DeviceActivityData.Device.Model = await MainActor.run {
      UIDevice.current.userInterfaceIdiom == .pad ? .iPad : .iPhone
    }
    let filter = DeviceActivityFilter(segment: .daily(during: interval), users: .all, devices: .init([model]))

    var apps: [String: AppTotal] = [:]
    for try await data in DeviceActivityData.activityData(filteredBy: filter, using: policy) {
      for await segment in data.activitySegments {
        for await category in segment.categories {
          // Website time is already part of the browser app's time, so only applications are summed.
          for await activity in category.applications {
            guard let bundleId = activity.application.bundleIdentifier else { continue }
            var total = apps[bundleId] ?? AppTotal(name: activity.application.localizedDisplayName ?? bundleId)
            total.durationMs += Int64((activity.totalActivityDuration * 1000).rounded())
            total.pickups += activity.numberOfPickups
            apps[bundleId] = total
          }
        }
      }
    }

    let ordered = apps.filter { $0.value.durationMs > 0 }.sorted { $0.value.durationMs > $1.value.durationMs }
    return [
      "date": dateKey,
      "totalForegroundMs": ordered.reduce(Int64(0)) { $0 + $1.value.durationMs },
      "eventsSupported": true,
      "apps": ordered.map { bundleId, total in
        [
          "packageName": bundleId,
          "appName": total.name,
          "totalForegroundMs": total.durationMs,
          // iOS does not expose per-app last-use times; 0 means unknown.
          "lastUsedAt": 0,
          "launchCount": total.pickups,
        ] as [String: Any]
      },
    ]
  }

  private static func dayBounds(_ dateKey: String) throws -> (Date, Date) {
    let parts = dateKey.split(separator: "-").compactMap { Int($0) }
    let calendar = Calendar.current
    guard parts.count == 3,
          let start = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
          let end = calendar.date(byAdding: .day, value: 1, to: start)
    else {
      throw Exception(name: "INVALID_DATE", description: "Date must be yyyy-MM-dd", code: "INVALID_DATE")
    }
    return (start, end)
  }

  private static func emptyDay(_ dateKey: String) -> [String: Any] {
    ["date": dateKey, "totalForegroundMs": 0, "eventsSupported": true, "apps": [[String: Any]]()]
  }

  private struct AppTotal {
    let name: String
    var durationMs: Int64 = 0
    var pickups = 0
  }
}

final class UsageAccessDenied: Exception, @unchecked Sendable {
  override var reason: String { "USAGE_ACCESS_DENIED" }
}
