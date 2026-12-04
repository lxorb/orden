import Foundation
import UserNotifications
let c = UNUserNotificationCenter.current()
let s = DispatchSemaphore(value: 0)
print("bundle", Bundle.main.bundleIdentifier ?? "none")
c.getNotificationSettings { st in print("status before", st.authorizationStatus.rawValue); s.signal() }
_ = s.wait(timeout: .now() + 5)
c.requestAuthorization(options: [.alert, .sound]) { ok, err in print("auth", ok, String(describing: err)); s.signal() }
_ = s.wait(timeout: .now() + 60)
c.getNotificationSettings { st in print("status after", st.authorizationStatus.rawValue, "alert", st.alertSetting.rawValue, "style", st.alertStyle.rawValue); s.signal() }
_ = s.wait(timeout: .now() + 5)
let ct = UNMutableNotificationContent()
ct.title = "Probe notice"
ct.body = "hi"
c.add(UNNotificationRequest(identifier: "p1", content: ct, trigger: nil)) { err in print("add", String(describing: err)); s.signal() }
_ = s.wait(timeout: .now() + 5)
Thread.sleep(forTimeInterval: 8)
c.getDeliveredNotifications { list in print("delivered", list.map { $0.request.identifier }); s.signal() }
_ = s.wait(timeout: .now() + 5)
