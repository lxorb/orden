// swift-tools-version:5.7
import PackageDescription

let package = Package(
  name: "orden-phone-reminders",
  platforms: [.macOS(.v12), .iOS(.v13)],
  products: [.library(name: "orden-phone-reminders", type: .static, targets: ["orden-phone-reminders"])],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api"),
    .package(path: "../plan"),
  ],
  targets: [
    .target(
      name: "orden-phone-reminders",
      dependencies: [.byName(name: "Tauri"), .product(name: "ReminderPlan", package: "plan")],
      path: "Sources/orden-phone-reminders")
  ]
)
