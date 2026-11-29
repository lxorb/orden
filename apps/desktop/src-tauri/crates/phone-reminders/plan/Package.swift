// swift-tools-version:5.7
import PackageDescription

let package = Package(
  name: "ReminderPlan",
  platforms: [.macOS(.v12), .iOS(.v13)],
  products: [.library(name: "ReminderPlan", type: .static, targets: ["ReminderPlan"])],
  targets: [
    .target(name: "ReminderPlan", path: "Sources/ReminderPlan"),
    .testTarget(name: "ReminderPlanTests", dependencies: ["ReminderPlan"], path: "Tests/ReminderPlanTests"),
  ]
)
