import XCTest

@testable import ReminderPlan

final class PlanTests: XCTestCase {
  private func zone(_ name: String) -> TimeZone { TimeZone(identifier: name)! }

  private func at(_ name: String, _ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0) -> Double {
    let calendar = Times.calendar(in: zone(name))
    let date = calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    return date.timeIntervalSince1970 * 1000
  }

  private func fires(_ alarm: Alarm, in name: String) -> Date? {
    let parts = Times.components(of: alarm, in: zone(name))
    return parts.calendar?.date(from: parts)
  }

  func testAOnceReminderFiresAtItsOwnMomentInEveryZone() {
    for name in ["Europe/Zurich", "America/New_York", "Asia/Kolkata", "America/St_Johns", "Pacific/Auckland", "UTC"] {
      let ms = at(name, 2026, 12, 3, 9)
      let alarm = Alarm(id: "a", at: ms)
      let parts = Times.components(of: alarm, in: zone(name))
      XCTAssertEqual([parts.year, parts.month, parts.day, parts.hour, parts.minute], [2026, 12, 3, 9, 0], name)
      XCTAssertEqual(fires(alarm, in: name)!.timeIntervalSince1970 * 1000, ms, name)
    }
  }

  func testTheComponentsCarryAGregorianCalendarWhateverThePhoneUses() {
    let parts = Times.components(of: Alarm(id: "a", at: at("Asia/Tokyo", 2026, 5, 1, 9)), in: zone("Asia/Tokyo"))
    XCTAssertEqual(parts.calendar?.identifier, .gregorian)
    XCTAssertEqual(parts.timeZone, zone("Asia/Tokyo"))
    XCTAssertEqual(parts.year, 2026)
  }

  func testNineOClockStaysNineAcrossTheDaylightSavingChanges() {
    let cases: [(String, Int, Int, Int)] = [
      ("Europe/Zurich", 2026, 3, 29), ("Europe/Zurich", 2026, 10, 25),
      ("America/New_York", 2026, 3, 8), ("America/New_York", 2026, 11, 1),
      ("Pacific/Auckland", 2026, 4, 5), ("America/St_Johns", 2026, 11, 1),
    ]
    for (name, year, month, day) in cases {
      let ms = at(name, year, month, day, 9)
      let parts = Times.components(of: Alarm(id: "a", at: ms), in: zone(name))
      XCTAssertEqual([parts.day, parts.hour, parts.minute], [day, 9, 0], "\(name) \(month)/\(day)")
      XCTAssertEqual(fires(Alarm(id: "a", at: ms), in: name)!.timeIntervalSince1970 * 1000, ms)
    }
    let before = at("Europe/Zurich", 2026, 3, 28, 9)
    let after = at("Europe/Zurich", 2026, 3, 29, 9)
    XCTAssertEqual(after - before, 23 * 3_600_000)
  }

  func testTheSameMomentIsAnotherDayAcrossTheDateLine() {
    let ms = at("UTC", 2026, 12, 3, 22)
    XCTAssertEqual(Times.components(of: Alarm(id: "a", at: ms), in: zone("Pacific/Auckland")).day, 4)
    XCTAssertEqual(Times.components(of: Alarm(id: "a", at: ms), in: zone("America/Los_Angeles")).day, 3)
  }

  func testARepeatingReminderMatchesOnlyWhatRepeats() {
    let name = "Europe/Zurich"
    let ms = at(name, 2026, 12, 3, 9, 30)
    let day = Times.components(of: Alarm(id: "a", at: ms, every: .day), in: zone(name))
    XCTAssertNil(day.year)
    XCTAssertNil(day.day)
    XCTAssertEqual([day.hour, day.minute], [9, 30])
    let week = Times.components(of: Alarm(id: "a", at: ms, every: .week), in: zone(name))
    XCTAssertEqual(week.weekday, 5)
    XCTAssertNil(week.day)
    let month = Times.components(of: Alarm(id: "a", at: ms, every: .month), in: zone(name))
    XCTAssertEqual([month.day, month.hour], [3, 9])
    XCTAssertNil(month.month)
    let year = Times.components(of: Alarm(id: "a", at: ms, every: .year), in: zone(name))
    XCTAssertEqual([year.month, year.day], [12, 3])
    XCTAssertNil(year.year)
    let calendar = Times.calendar(in: zone(name))
    let summer = calendar.date(from: DateComponents(year: 2027, month: 6, day: 10))!
    let next = calendar.nextDate(after: summer, matching: day, matchingPolicy: .nextTime)!
    XCTAssertEqual(calendar.dateComponents([.day, .hour, .minute], from: next), DateComponents(day: 10, hour: 9, minute: 30))
  }

  func testOnlyWhatIsStillAheadIsWantedAtMostSixtyFour() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let ms = now.timeIntervalSince1970 * 1000
    let plan = [
      Alarm(id: "late", at: ms + 2000), Alarm(id: "past", at: ms - 1), Alarm(id: "soon", at: ms + 1000),
      Alarm(id: "daily", at: ms - 5000, every: .day), Alarm(id: "", at: ms + 10), Alarm(id: "soon", at: ms + 9000),
    ]
    XCTAssertEqual(Times.wanted(plan, now: now).map(\.id), ["daily", "soon", "late"])
    let many = (0..<100).map { Alarm(id: "a\($0)", at: ms + Double(100 - $0) * 1000) }
    let kept = Times.wanted(many, now: now)
    XCTAssertEqual(kept.count, Times.most)
    XCTAssertEqual(kept.first?.id, "a99")
  }

  func testOnlyOwnRequestsThatAreNoLongerPlannedAreTakenAway() {
    let now = Date(timeIntervalSince1970: 1)
    let rang = Alarm(id: "b", key: "nine", at: 500)
    let held: [(identifier: String, alarm: Alarm?)] = [
      ("reminder:a", Alarm(id: "a", key: "ten", at: 2000)), ("reminder:b", rang), ("snoozed:b", rang),
      ("reminder:c", Alarm(id: "c", key: "nine", at: 3000)), ("snoozed:d", nil), ("chat:1", nil),
    ]
    let gone = { (wanted: [Alarm], asked: [String]) in
      Times.gone(held: held, wanted: wanted, asked: asked, now: now)
    }
    XCTAssertEqual(gone([Alarm(id: "a", at: 2000)], ["ten"]), ["reminder:b", "snoozed:b", "reminder:c", "snoozed:d"])
    XCTAssertEqual(gone([Alarm(id: "moved", key: "nine", at: 4000)], ["nine"]), ["reminder:a", "reminder:c", "snoozed:d"])
    XCTAssertEqual(Times.idOf("snoozed:x"), "x")
    XCTAssertNil(Times.idOf("chat:1"))
  }

  func testAPressIsAddedToTheOnesWaitingInTheShapeAndroidHandsOver() throws {
    let alarm = Alarm(id: "t1", at: 1, path: "t1", line: 2)
    let first = Times.pressed(nil, act: "done", alarm: alarm)
    let both = Times.pressed(first, act: "open", alarm: alarm)
    let read = try JSONSerialization.jsonObject(with: Data(both.utf8)) as! [[String: Any]]
    XCTAssertEqual(read.map { $0["act"] as? String }, ["done", "open"])
    XCTAssertEqual(read.first?["path"] as? String, "t1")
    XCTAssertEqual(read.first?["line"] as? Int, 2)
    XCTAssertEqual(Times.pressed("not json", act: "done", alarm: alarm).hasPrefix("[{"), true)
    let done = try JSONDecoder().decode(Press.self, from: JSONSerialization.data(withJSONObject: read[0]))
    let left = try JSONSerialization.jsonObject(with: Data(Times.without(both, done).utf8)) as! [[String: Any]]
    XCTAssertEqual(left.map { $0["act"] as? String }, ["open"])
  }

  func testThePlanThePageSendsIsRead() throws {
    let json = """
      {"asked":["t0 2026-12-03 "],"late":[{"id":"t0","key":"t0 2026-12-03 ","at":3,"title":"Call the bank"}],"reminders":[{"id":"t1","at":1764748800000,"title":"Pay rent","body":"Due today","space":"","path":"t1","hash":"","line":0},{"id":"t2","at":5,"every":"week"}],"words":{"done":"Done","snooze":"Later","channel":"Reminders"}}
      """
    let plan = try JSONDecoder().decode(Plan.self, from: Data(json.utf8))
    XCTAssertEqual(plan.late.map(\.key), plan.asked)
    XCTAssertEqual(plan.reminders.map(\.id), ["t1", "t2"])
    XCTAssertEqual(plan.reminders.first?.key, "t1 ")
    XCTAssertEqual(plan.reminders.first?.at, 1_764_748_800_000)
    XCTAssertEqual(plan.reminders.last?.every, .week)
    XCTAssertEqual(plan.words, Words(done: "Done", snooze: "Later"))
    XCTAssertEqual(try JSONDecoder().decode(Plan.self, from: Data("{}".utf8)).reminders, [])
  }
}
