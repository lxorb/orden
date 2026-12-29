import AppKit
import Darwin

private let responsible: (@convention(c) (pid_t) -> pid_t)? = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid").map { unsafeBitCast($0, to: (@convention(c) (pid_t) -> pid_t).self) }

func processes() -> [pid_t] {
    var ids = [pid_t](repeating: 0, count: 8192)
    let count = Int(proc_listallpids(&ids, Int32(ids.count * MemoryLayout<pid_t>.size)))
    let own = getpid()
    return ids.prefix(max(0, count)).filter { $0 == own || ($0 > 0 && responsible?($0) == own) }
}

private func usage(_ id: pid_t) -> rusage_info_v4 {
    var info = rusage_info_v4()
    _ = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(id, RUSAGE_INFO_V4, $0) } }
    return info
}

func memory(_ id: pid_t) -> UInt64 { usage(id).ri_phys_footprint }

func cpu(_ ids: [pid_t]) -> Double {
    var base = mach_timebase_info_data_t()
    mach_timebase_info(&base)
    var ticks: Double = 0
    for id in ids {
        let used = usage(id)
        ticks += Double(used.ri_user_time) + Double(used.ri_system_time)
    }
    return ticks * Double(base.numer) / Double(base.denom) / 1_000_000
}

private typealias Picture = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
private let picture: Picture? = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage").map { unsafeBitCast($0, to: Picture.self) }

func shot(_ window: NSWindow, _ file: URL) -> Bool {
    guard let image = picture?(.null, 8, UInt32(window.windowNumber), 1)?.takeRetainedValue(), let data = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { return false }
    return (try? data.write(to: file)) != nil
}

final class Grab {
    private var running = true
    private var frames: [[String: Any]] = []
    private let done = DispatchSemaphore(value: 0)

    init(window: NSWindow, row: Int) {
        let content = window.contentRect(forFrameRect: window.frame)
        let screen = window.screen ?? NSScreen.main!
        let scale = screen.backingScaleFactor
        let line = CGRect(x: content.minX, y: screen.frame.maxY - content.maxY + CGFloat(row) / scale, width: content.width, height: 1)
        let number = UInt32(window.windowNumber)
        Thread.detachNewThread { [self] in
            let start = Date()
            var before: [UInt32] = []
            while running && Date().timeIntervalSince(start) < 20 {
                guard let image = picture?(line, 8, number, 1)?.takeRetainedValue() else { usleep(2000); continue }
                var pixels = [UInt32](repeating: 0, count: image.width)
                let space = CGColorSpace(name: CGColorSpace.sRGB)!
                CGContext(data: &pixels, width: image.width, height: 1, bitsPerComponent: 8, bytesPerRow: image.width * 4, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)?
                    .draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
                if pixels == before { continue }
                before = pixels
                var runs: [[UInt32]] = []
                for p in pixels {
                    let colour = p & 0xffffff
                    if let last = runs.last, last[0] == colour { runs[runs.count - 1][1] += 1 } else { runs.append([colour, 1]) }
                }
                frames.append(["at": Date().timeIntervalSince(start) * 1000, "merged": 1, "runs": runs])
            }
            done.signal()
        }
    }

    func stop(_ ready: @escaping ([String: Any]) -> Void) {
        running = false
        DispatchQueue.global().async { [self] in
            done.wait()
            DispatchQueue.main.async { ready(["adapter": "window server", "frames": self.frames]) }
        }
    }
}

var pointer = NSPoint.zero

func play(_ home: Window, _ m: [String: Any]) -> Bool {
    let window = home.window
    let scale = window.backingScaleFactor
    let now = ProcessInfo.processInfo.systemUptime
    func mouse(_ type: NSEvent.EventType) {
        guard let event = NSEvent.mouseEvent(with: type, location: pointer, modifierFlags: [], timestamp: now, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: type == .mouseMoved ? 0 : 1, pressure: 1) else { return }
        NSApp.postEvent(event, atStart: false)
    }
    switch m["kind"] as? String {
    case "move":
        let at = NSPoint(x: (m["x"] as? Double ?? 0) / scale, y: (m["y"] as? Double ?? 0) / scale)
        pointer = home.root.convert(at, to: nil)
        let place = window.convertPoint(toScreen: pointer)
        CGWarpMouseCursorPosition(CGPoint(x: place.x, y: (NSScreen.screens.first?.frame.maxY ?? 0) - place.y))
        mouse(.mouseMoved)
    case "down": mouse(.leftMouseDown)
    case "up": mouse(.leftMouseUp)
    case "wheel":
        guard let raw = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: Int32((m["by"] as? Double ?? 0)), wheel2: 0, wheel3: 0) else { return false }
        let place = window.convertPoint(toScreen: pointer)
        raw.location = CGPoint(x: place.x, y: (NSScreen.screens.first?.frame.maxY ?? 0) - place.y)
        raw.setIntegerValueField(CGEventField(rawValue: 91)!, value: Int64(window.windowNumber))
        raw.setIntegerValueField(CGEventField(rawValue: 92)!, value: Int64(window.windowNumber))
        if let event = NSEvent(cgEvent: raw) { NSApp.postEvent(event, atStart: false) }
    case "text":
        for character in m["text"] as? String ?? "" {
            for type in [NSEvent.EventType.keyDown, .keyUp] {
                if let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: now, windowNumber: window.windowNumber, context: nil, characters: String(character), charactersIgnoringModifiers: String(character), isARepeat: false, keyCode: 0) { NSApp.postEvent(event, atStart: false) }
            }
        }
    default: return false
    }
    return true
}
