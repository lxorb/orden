import Foundation

public enum Every: String, Codable, Equatable {
  case day, week, month, year
}

public struct Alarm: Codable, Equatable {
  public let id: String
  public let key: String
  public let at: Double
  public var title: String
  public var body: String
  public var space: String
  public var path: String
  public var hash: String
  public var line: Int
  public var every: Every?

  public init(
    id: String, key: String = "", at: Double, title: String = "", body: String = "", space: String = "",
    path: String = "", hash: String = "", line: Int = 0, every: Every? = nil
  ) {
    self.id = id
    self.key = key
    self.at = at
    self.title = title
    self.body = body
    self.space = space
    self.path = path
    self.hash = hash
    self.line = line
    self.every = every
  }

  public init(from decoder: Decoder) throws {
    let held = try decoder.container(keyedBy: CodingKeys.self)
    id = try held.decode(String.self, forKey: .id)
    at = try held.decode(Double.self, forKey: .at)
    title = try held.decodeIfPresent(String.self, forKey: .title) ?? ""
    body = try held.decodeIfPresent(String.self, forKey: .body) ?? ""
    space = try held.decodeIfPresent(String.self, forKey: .space) ?? ""
    path = try held.decodeIfPresent(String.self, forKey: .path) ?? ""
    hash = try held.decodeIfPresent(String.self, forKey: .hash) ?? ""
    key = try held.decodeIfPresent(String.self, forKey: .key) ?? "\(path) \(hash)"
    line = try held.decodeIfPresent(Int.self, forKey: .line) ?? 0
    every = try held.decodeIfPresent(Every.self, forKey: .every)
  }
}

public struct Press: Decodable {
  public let act: String
  public let path: String
  public let hash: String?
}

public struct Words: Codable, Equatable {
  public var done: String
  public var snooze: String

  public init(done: String = "Done", snooze: String = "Snooze") {
    self.done = done
    self.snooze = snooze
  }

  public init(from decoder: Decoder) throws {
    let held = try decoder.container(keyedBy: CodingKeys.self)
    done = try held.decodeIfPresent(String.self, forKey: .done) ?? "Done"
    snooze = try held.decodeIfPresent(String.self, forKey: .snooze) ?? "Snooze"
  }
}

public struct Plan: Decodable {
  public let reminders: [Alarm]
  public let words: Words
  public let asked: [String]
  public let late: [Alarm]

  public init(from decoder: Decoder) throws {
    let held = try decoder.container(keyedBy: CodingKeys.self)
    reminders = try held.decodeIfPresent([Alarm].self, forKey: .reminders) ?? []
    words = try held.decodeIfPresent(Words.self, forKey: .words) ?? Words()
    asked = try held.decodeIfPresent([String].self, forKey: .asked) ?? []
    late = try held.decodeIfPresent([Alarm].self, forKey: .late) ?? []
  }

  enum CodingKeys: String, CodingKey {
    case reminders, words, asked, late
  }
}

public enum Times {
  public static let most = 64
  public static let snooze: TimeInterval = 15 * 60
  public static let planned = "reminder:"
  public static let snoozed = "snoozed:"

  public static func wanted(_ plan: [Alarm], now: Date) -> [Alarm] {
    let after = now.timeIntervalSince1970 * 1000
    var seen = Set<String>()
    return
      plan
      .filter { !$0.id.isEmpty && ($0.every != nil || $0.at > after) && seen.insert($0.id).inserted }
      .sorted { $0.at < $1.at }
      .prefix(most)
      .map { $0 }
  }

  public static func idOf(_ identifier: String) -> String? {
    for prefix in [planned, snoozed] where identifier.hasPrefix(prefix) {
      return String(identifier.dropFirst(prefix.count))
    }
    return nil
  }

  public static func gone(
    held: [(identifier: String, alarm: Alarm?)], wanted: [Alarm], asked: [String], now: Date
  ) -> [String] {
    let after = now.timeIntervalSince1970 * 1000
    let set = Set(wanted.map { planned + $0.id })
    let keys = Set(asked)
    return
      held
      .filter { one in
        guard idOf(one.identifier) != nil, !set.contains(one.identifier) else { return false }
        return one.alarm.map { $0.at > after || !keys.contains($0.key) } ?? true
      }
      .map { $0.identifier }
  }

  public static func calendar(in zone: TimeZone) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar
  }

  public static func components(of alarm: Alarm, in zone: TimeZone) -> DateComponents {
    let calendar = calendar(in: zone)
    let units: Set<Calendar.Component>
    switch alarm.every {
    case nil: units = [.year, .month, .day, .hour, .minute, .second]
    case .day: units = [.hour, .minute, .second]
    case .week: units = [.weekday, .hour, .minute, .second]
    case .month: units = [.day, .hour, .minute, .second]
    case .year: units = [.month, .day, .hour, .minute, .second]
    }
    var parts = calendar.dateComponents(units, from: Date(timeIntervalSince1970: alarm.at / 1000))
    parts.calendar = calendar
    parts.timeZone = zone
    return parts
  }

  private static func listed(_ waiting: String?) -> [[String: Any]] {
    let read = waiting.flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) }
    return (read as? [[String: Any]]) ?? []
  }

  private static func text(_ presses: [[String: Any]]) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: presses) else { return "[]" }
    return String(decoding: data, as: UTF8.self)
  }

  public static func without(_ waiting: String?, _ press: Press) -> String {
    text(
      listed(waiting).filter {
        $0["act"] as? String != press.act || $0["path"] as? String != press.path || $0["hash"] as? String != press.hash
      })
  }

  public static func pressed(_ waiting: String?, act: String, alarm: Alarm) -> String {
    var presses = listed(waiting)
    presses.append([
      "act": act, "space": alarm.space, "path": alarm.path, "hash": alarm.hash, "line": alarm.line,
    ])
    return text(presses)
  }
}
