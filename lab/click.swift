import AppKit
import UserNotifications
let mode = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "plain"
final class D: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler h: @escaping (UNNotificationPresentationOptions) -> Void) { print("willPresent", Thread.isMainThread); fflush(stdout); h([.banner, .list]) }
  func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler h: @escaping () -> Void) { print("DIDRECEIVE", r.notification.request.identifier, Thread.isMainThread); fflush(stdout); h() }
}
if mode != "plain" { _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory); print("app made") }
let d = D()
let c = UNUserNotificationCenter.current()
c.delegate = d
let s = DispatchSemaphore(value: 0)
c.requestAuthorization(options: [.alert]) { ok, e in print("auth", ok, String(describing: e)); s.signal() }
_ = s.wait(timeout: .now() + 30)
let ct = UNMutableNotificationContent(); ct.title = "Click probe \(mode)"; ct.body = "press me"
c.add(UNNotificationRequest(identifier: "probe-\(mode)", content: ct, trigger: nil)) { e in print("add", String(describing: e)); fflush(stdout) }
if mode == "loop" { DispatchQueue.main.asyncAfter(deadline: .now() + 40) { exit(0) }; NSApp.run() } else { Thread.sleep(forTimeInterval: 40) }
