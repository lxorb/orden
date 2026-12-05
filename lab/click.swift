import AppKit
import UserNotifications
let mode = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "lsapp"
func note(_ s: String) {
  let line = "\(Date().timeIntervalSince1970) pid=\(getpid()) ppid=\(getppid()) mode=\(mode) \(s)\n"
  if let h = FileHandle(forWritingAtPath: "/tmp/clicklog") { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
  else { FileManager.default.createFile(atPath: "/tmp/clicklog", contents: line.data(using: .utf8)) }
}
final class D: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler h: @escaping (UNNotificationPresentationOptions) -> Void) { note("willPresent"); h([.banner, .list]) }
  func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler h: @escaping () -> Void) { note("DIDRECEIVE \(r.notification.request.identifier) main=\(Thread.isMainThread)"); h() }
}
note("start")
let d = D()
if mode == "hold" || mode == "holdun" {
  if mode == "holdun" { let c2 = UNUserNotificationCenter.current(); c2.delegate = d; note("holdun delegate set") }
  Thread.sleep(forTimeInterval: 60); note("end"); exit(0)
}
let c = UNUserNotificationCenter.current()
if mode != "dies" && mode != "posta" && mode != "postb" && mode != "askdies" { c.delegate = d }
if mode == "ls" || mode == "lsapp" {
  if mode == "lsapp" { _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory); DispatchQueue.main.asyncAfter(deadline: .now() + 20) { exit(0) }; NSApp.run() }
  Thread.sleep(forTimeInterval: 20); note("end"); exit(0)
}
let s = DispatchSemaphore(value: 0)
c.requestAuthorization(options: [.alert]) { ok, e in note("auth \(ok)"); s.signal() }
_ = s.wait(timeout: .now() + (mode == "askdies" ? 1 : 30))
let ct = UNMutableNotificationContent(); ct.title = "Click probe \(mode)"; ct.body = "press me"
c.add(UNNotificationRequest(identifier: "probe-\(mode)", content: ct, trigger: nil)) { e in note("add \(String(describing: e))") }
Thread.sleep(forTimeInterval: mode == "alive" ? 30 : 1.5)
note("end")
