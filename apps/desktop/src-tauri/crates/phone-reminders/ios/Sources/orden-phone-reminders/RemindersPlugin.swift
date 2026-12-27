import Foundation
import ReminderPlan
import SwiftRs
import Tauri
import UIKit
import UserNotifications
import WebKit

private let category = "orden.reminder"
private let pressesKey = "orden.reminders.presses"
private let wordsKey = "orden.reminders.words"
private let alarmKey = "alarm"

struct Cancelled: Decodable {
  let ids: [String]
}

struct Pending: Encodable {
  let id: String
  let at: Double
  let repeats: Bool
  let snoozed: Bool
}

struct PendingList: Encodable {
  let zone: String
  let reminders: [Pending]
}

class RemindersPlugin: Plugin, UNUserNotificationCenterDelegate {
  private let center = UNUserNotificationCenter.current()
  private let kept = UserDefaults.standard
  private let keeping = NSLock()
  private var turn = 0

  override init() {
    super.init()
    center.delegate = self
    categories(words())
  }

  override func load(webview: WKWebView) {
    NotificationCenter.default.addObserver(
      forName: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil, queue: .main
    ) { [weak webview] _ in
      webview?.evaluateJavaScript("dispatchEvent(new Event('orden-left'))")
    }
  }

  private func words() -> Words {
    guard let data = kept.data(forKey: wordsKey), let read = try? JSONDecoder().decode(Words.self, from: data)
    else { return Words() }
    return read
  }

  private func categories(_ words: Words) {
    let done = UNNotificationAction(identifier: "done", title: words.done, options: [])
    let snooze = UNNotificationAction(identifier: "snooze", title: words.snooze, options: [])
    center.setNotificationCategories([
      UNNotificationCategory(identifier: category, actions: [done, snooze], intentIdentifiers: [], options: [])
    ])
  }

  private func content(_ alarm: Alarm) -> UNMutableNotificationContent {
    let content = UNMutableNotificationContent()
    content.title = alarm.title
    content.body = alarm.body
    content.sound = .default
    content.categoryIdentifier = category
    if let data = try? JSONEncoder().encode(alarm) {
      content.userInfo = [alarmKey: String(decoding: data, as: UTF8.self)]
    }
    return content
  }

  private func alarmOf(_ request: UNNotificationRequest) -> Alarm? {
    guard Times.idOf(request.identifier) != nil, let text = request.content.userInfo[alarmKey] as? String else {
      return nil
    }
    return try? JSONDecoder().decode(Alarm.self, from: Data(text.utf8))
  }

  private func press(_ act: String, _ alarm: Alarm) {
    keeping.lock()
    kept.set(Times.pressed(kept.string(forKey: pressesKey), act: act, alarm: alarm), forKey: pressesKey)
    keeping.unlock()
  }

  @objc public func schedule(_ invoke: Invoke) throws {
    let plan = try invoke.parseArgs(Plan.self)
    if let data = try? JSONEncoder().encode(plan.words) { kept.set(data, forKey: wordsKey) }
    categories(plan.words)
    let wanted = Times.wanted(plan.reminders, now: Date())
    keeping.lock()
    turn += 1
    let mine = turn
    keeping.unlock()
    guard !wanted.isEmpty else { return place(wanted, plan, mine, invoke) }
    let ask: UNAuthorizationOptions = probing ? [.alert, .sound, .provisional] : [.alert, .sound]
    center.requestAuthorization(options: ask) { _, _ in self.place(wanted, plan, mine, invoke) }
  }

  private func add(
    _ alarms: [Alarm], trigger: (Alarm) -> UNNotificationTrigger?, then: @escaping (String?) -> Void
  ) {
    let group = DispatchGroup()
    let failing = NSLock()
    var failed: String?
    for alarm in alarms {
      group.enter()
      center.add(
        UNNotificationRequest(
          identifier: Times.planned + alarm.id, content: content(alarm), trigger: trigger(alarm))
      ) { error in
        if let error {
          failing.lock()
          failed = failed ?? "\(alarm.id): \(error.localizedDescription)"
          failing.unlock()
        }
        group.leave()
      }
    }
    group.notify(queue: .global()) { then(failed) }
  }

  private func place(_ wanted: [Alarm], _ plan: Plan, _ mine: Int, _ invoke: Invoke) {
    keeping.lock()
    let stale = mine != turn
    keeping.unlock()
    if stale { return invoke.reject("a newer plan came first") }
    center.getPendingNotificationRequests { held in
      self.center.removePendingNotificationRequests(
        withIdentifiers: Times.gone(
          held: held.map { ($0.identifier, self.alarmOf($0)) }, wanted: wanted, asked: plan.asked, now: Date()))
      let answer = { (failed: String?) in
        if let failed { invoke.reject("a reminder could not be scheduled: \(failed)") } else { invoke.resolve() }
      }
      let calendar = { (alarm: Alarm) in
        UNCalendarNotificationTrigger(
          dateMatching: Times.components(of: alarm, in: .current), repeats: alarm.every != nil)
      }
      self.add(wanted, trigger: calendar) { failed in
        if failed != nil { return answer(failed) }
        self.add(plan.late, trigger: { _ in nil }, then: answer)
      }
    }
  }

  @objc public func cancel(_ invoke: Invoke) throws {
    let ids = try invoke.parseArgs(Cancelled.self).ids.flatMap { [Times.planned + $0, Times.snoozed + $0] }
    center.removePendingNotificationRequests(withIdentifiers: ids)
    center.removeDeliveredNotifications(withIdentifiers: ids)
    invoke.resolve()
  }

  @objc public func pending(_ invoke: Invoke) {
    center.getPendingNotificationRequests { held in
      let ours = held.compactMap { one -> Pending? in
        guard let id = Times.idOf(one.identifier) else { return nil }
        let next =
          (one.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate()
          ?? (one.trigger as? UNTimeIntervalNotificationTrigger)?.nextTriggerDate()
        return Pending(
          id: id, at: (next?.timeIntervalSince1970 ?? 0) * 1000, repeats: one.trigger?.repeats ?? false,
          snoozed: one.identifier.hasPrefix(Times.snoozed))
      }
      invoke.resolve(PendingList(zone: TimeZone.current.identifier, reminders: ours.sorted { $0.at < $1.at }))
    }
  }

  @objc public func presses(_ invoke: Invoke) {
    invoke.resolve(kept.string(forKey: pressesKey) ?? "[]")
  }

  @objc public func answered(_ invoke: Invoke) throws {
    let press = try invoke.parseArgs(Press.self)
    keeping.lock()
    kept.set(Times.without(kept.string(forKey: pressesKey), press), forKey: pressesKey)
    keeping.unlock()
    invoke.resolve()
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if #available(iOS 14.0, *) {
      done([.banner, .list, .sound])
    } else {
      done([.alert, .sound])
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let request = response.notification.request
    guard let alarm = alarmOf(request) else {
      done()
      return
    }
    switch response.actionIdentifier {
    case "done":
      press("done", alarm)
      center.removeDeliveredNotifications(withIdentifiers: [request.identifier])
    case "snooze":
      center.removeDeliveredNotifications(withIdentifiers: [request.identifier])
      center.add(
        UNNotificationRequest(
          identifier: Times.snoozed + alarm.id, content: content(alarm),
          trigger: UNTimeIntervalNotificationTrigger(timeInterval: Times.snooze, repeats: false)))
    case UNNotificationDefaultActionIdentifier:
      press("open", alarm)
    default:
      break
    }
    done()
  }
}

@_cdecl("init_plugin_orden_reminders")
func initPlugin() -> Plugin {
  return RemindersPlugin()
}
