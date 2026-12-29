import AppKit
import WebKit

final class Flipped: NSView {
    override var isFlipped: Bool { true }
    var through = false
    override func hitTest(_ point: NSPoint) -> NSView? {
        let hit = super.hitTest(point)
        return hit === self && through ? nil : hit
    }
}

final class Interface: WKWebView {
    weak var owner: Window?
    override func hitTest(_ point: NSPoint) -> NSView? { owner?.over == nil ? super.hitTest(point) : nil }
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) { menu.removeAllItems() }
    override var mouseDownCanMoveWindow: Bool { false }
}

struct Holder {
    let clip = Flipped()
    let scaled = Flipped()
}

final class Window: NSObject, NSWindowDelegate, WKScriptMessageHandler {
    let id: String
    let window: NSWindow
    let root = Flipped()
    let pages = Flipped()
    let ui: Interface
    unowned let app: App
    var over: String?
    var held: [NSEvent] = []
    var asked: Int?
    var started = false
    var arrivals: [Message] = []

    init(id: String, app: App) {
        self.id = id
        self.app = app
        let small = app.env["LAB_CHECK"] != nil || app.env["LAB_START"] != nil
        let size = small ? NSRect(x: 40, y: 80, width: 960, height: 620) : NSRect(x: 80, y: 80, width: 1280, height: 800)
        window = NSWindow(contentRect: size, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = app.uiStore
        setup.preferences.setValue(true, forKey: "developerExtrasEnabled")
        ui = Interface(frame: size, configuration: setup)
        super.init()
        setup.userContentController.add(self, name: "lab")
        ui.configuration.userContentController.removeScriptMessageHandler(forName: "lab")
        ui.configuration.userContentController.add(self, name: "lab")
        ui.owner = self
        ui.setValue(false, forKey: "drawsBackground")
        ui.isInspectable = true
        root.wantsLayer = true
        pages.wantsLayer = true
        window.contentView = root
        for view in [pages, ui] as [NSView] {
            view.frame = root.bounds
            view.autoresizingMask = [.width, .height]
            root.addSubview(view)
        }
        window.isReleasedWhenClosed = false
        window.acceptsMouseMovedEvents = true
        window.delegate = self
        window.title = "Web Lab"
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(ui)
        ui.load(URLRequest(url: URL(string: "http://localhost:\(app.port)/\(app.env["LAB_START"] ?? "")")!))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let text = message.body as? String, let value = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? Message else { return }
        app.hear(self, value)
    }

    func tell(_ message: Message) {
        guard JSONSerialization.isValidJSONObject(message), let data = try? JSONSerialization.data(withJSONObject: message) else {
            NSLog("not sent: %@", "\(message)")
            if let seq = message["seq"], message["value"] != nil { tell(["t": "reply", "seq": seq, "value": NSNull()]) }
            return
        }
        ui.evaluateJavaScript("labHear(\(String(decoding: data, as: UTF8.self)))")
    }

    func windowWillClose(_ notification: Notification) { app.closed(self) }
}

final class App: NSObject, NSApplicationDelegate {
    let env = ProcessInfo.processInfo.environment
    let uiStore = WKWebsiteDataStore.nonPersistent()
    let hidden = WKWebsiteDataStore.nonPersistent()
    let second = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "0B0B5EC0-0000-4000-8000-000000000002")!)
    var port: UInt16 = 0
    var server: Server?
    var windows: [String: Window] = [:]
    var pages: [String: PageView] = [:]
    var holders: [String: Holder] = [:]
    var shownIn: [String: String] = [:]
    var claims: [Message] = []
    var asks: [String: (Bool, String?) -> Void] = [:]
    var next = 0
    var monitor: Any?
    var grab: Grab?
    var extensions: Any?
    var probes: [Double] = []
    var probeAt = Date()
    lazy var data = URL(fileURLWithPath: env["LAB_DATA"] ?? NSTemporaryDirectory())

    let patches = [
        "The place, scale, clip, corners and opacity of every page element are measured after each layout and copied to a native view.",
        "The native view is moved in the callback of a private WebKit method that names the next frame of the interface.",
        "The background of every element behind a page is taken away, and the window paints it instead.",
        "The interface is made clear with a private setting of WebKit.",
        "Presses and the start of a scroll are held until the interface has said what lies under them.",
        "Pointer moves are kept from the page under a menu and from the interface over a page.",
        "The page's own context menu is emptied, and a script asks the page what was pressed.",
        "A script looks for the page's icon, because WebKit does not tell it.",
        "Focus calls in the interface are watched, because the interface and each page hold the keyboard separately.",
    ]

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenu()
        let root = Bundle.main.resourceURL!.appendingPathComponent("ui")
        server = try? Server(root: root)
        server?.start { [weak self] port in
            self?.port = port
            _ = self?.openWindow()
        }
        monitor = NSEvent.addLocalMonitorForEvents(matching: following.union([.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .keyDown])) { [weak self] event in
            guard let self else { return event }
            return self.route(event)
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func makeMenu() {
        let bar = NSMenu()
        let edit = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"), ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(action), keyEquivalent: key)
        }
        let first = NSMenu()
        first.addItem(withTitle: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        for menu in [first, edit] {
            let item = NSMenuItem()
            item.submenu = menu
            bar.addItem(item)
        }
        NSApp.mainMenu = bar
    }

    func openWindow() -> Window {
        next += 1
        let made = Window(id: "w\(next)", app: self)
        windows[made.id] = made
        if windows.count > 1 { made.window.setFrameOrigin(NSPoint(x: 160, y: 40)) }
        return made
    }

    func closed(_ window: Window) {
        for (id, home) in shownIn where home == window.id { close(id) }
        windows[window.id] = nil
    }

    func window(of page: PageView) -> Window? { shownIn[page.id].flatMap { windows[$0] } }

    func event(from page: PageView, _ event: Message) { window(of: page)?.tell(["t": "event", "event": event]) }

    func ask(_ page: PageView, _ what: Message, _ done: @escaping (Bool, String?) -> Void) {
        next += 1
        asks["ask\(next)"] = done
        event(from: page, ["on": "ask", "id": page.id, "ask": "ask\(next)", "what": what])
    }

    let following: NSEvent.EventTypeMask = [.leftMouseUp, .rightMouseUp, .otherMouseUp, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged]
    func follows(_ event: NSEvent) -> Bool { following.contains(NSEvent.EventTypeMask(rawValue: 1 << event.type.rawValue)) }

    func windowOf(_ event: NSEvent) -> Window? { windows.values.first { $0.window === event.window } }

    func route(_ event: NSEvent) -> NSEvent? {
        guard let home = windowOf(event) else { return event }
        if event.type == .keyDown { return claimed(event, home) ? nil : event }
        if follows(event) {
            if home.held.isEmpty { return event }
            home.held.append(event)
            return nil
        }
        guard NSPointInRect(home.root.convert(event.locationInWindow, from: nil), home.root.bounds) else { return event }
        if event.type == .scrollWheel && (event.phase == .changed || event.phase == .ended || !event.momentumPhase.isEmpty) && home.held.isEmpty { return event }
        if event.type == .mouseMoved, let last = home.held.last, last.type == .mouseMoved, home.held.count > (home.asked == nil ? 0 : 1) {
            home.held[home.held.count - 1] = event
            return nil
        }
        home.held.append(event)
        serve(home)
        return nil
    }

    func serve(_ home: Window) {
        guard home.asked == nil else { return }
        while let next = home.held.first, follows(next) {
            home.held.removeFirst()
            home.window.sendEvent(next)
        }
        guard let first = home.held.first else { return }
        next += 1
        home.asked = next
        probeAt = Date()
        let at = home.root.convert(first.locationInWindow, from: nil)
        home.tell(["t": "probe", "seq": next, "x": at.x, "y": at.y])
    }

    func answered(_ home: Window, _ m: Message) {
        guard let seq = m["seq"] as? Int, seq == home.asked, !home.held.isEmpty else { return }
        home.asked = nil
        probes.append(Date().timeIntervalSince(probeAt) * 1000)
        let old = home.over
        home.over = m["id"] as? String
        let event = home.held.removeFirst()
        if old != home.over { settle(home) }
        if event.type == .leftMouseDown || event.type == .rightMouseDown {
            home.window.makeFirstResponder(home.over.flatMap { pages[$0] } ?? home.ui)
        }
        home.window.sendEvent(event)
        serve(home)
    }

    func settle(_ home: Window) {
        for (id, page) in pages where shownIn[id] == home.id { track(page, id == home.over) }
        track(home.ui, home.over == nil)
    }

    var kept: [ObjectIdentifier: [NSTrackingArea]] = [:]
    func track(_ view: NSView, _ on: Bool) {
        let key = ObjectIdentifier(view)
        if on {
            for area in kept.removeValue(forKey: key) ?? [] where !view.trackingAreas.contains(area) { view.addTrackingArea(area) }
        } else if kept[key] == nil {
            kept[key] = view.trackingAreas
            if let leave = NSEvent.enterExitEvent(with: .mouseExited, location: NSPoint(x: -1, y: -1), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: view.window?.windowNumber ?? 0, context: nil, eventNumber: 0, trackingNumber: 0, userData: nil) {
                view.mouseExited(with: leave)
            }
            view.trackingAreas.forEach(view.removeTrackingArea)
        }
    }

    func claimed(_ event: NSEvent, _ home: Window) -> Bool {
        guard let page = home.window.firstResponder as? PageView, let typed = event.charactersIgnoringModifiers?.lowercased() else { return false }
        let special: [UInt16: String] = [53: "Escape", 48: "Tab", 36: "Enter", 123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp"]
        let name = special[event.keyCode] ?? typed
        let flags = event.modifierFlags
        let hit = claims.first { claim in
            let wants = { (k: String) in claim[k] as? Bool ?? false }
            let mod = flags.contains(.command) || (name == "Tab" && flags.contains(.control))
            return (claim["key"] as? String)?.lowercased() == name.lowercased() && wants("mod") == mod && wants("shift") == flags.contains(.shift) && wants("alt") == flags.contains(.option)
        }
        guard let hit else { return false }
        page.say("key", ["key": hit])
        return true
    }

    func close(_ id: String) {
        pages[id]?.removeFromSuperview()
        holders[id]?.clip.removeFromSuperview()
        pages[id] = nil
        holders[id] = nil
        shownIn[id] = nil
    }

    func create(_ home: Window, _ m: Message) {
        guard let id = m["id"] as? String, let url = URL(string: m["url"] as? String ?? "") else { return }
        let profile = m["profile"] as? String ?? ""
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = profile == "private" ? hidden : profile.isEmpty ? .default() : second
        setup.preferences.isElementFullscreenEnabled = true
        setup.preferences.setValue(true, forKey: "developerExtrasEnabled")
        setup.allowsAirPlayForMediaPlayback = true
        if env["LAB_START"] != nil || env["LAB_CHECK"] != nil { setup.mediaTypesRequiringUserActionForPlayback = [] }
        if #available(macOS 15.4, *) { setup.webExtensionController = controller() }
        let page = PageView(id: id, profile: profile, configuration: setup, app: self)
        let holder = Holder()
        for view in [holder.clip, holder.scaled] {
            view.wantsLayer = true
            view.through = true
        }
        holder.clip.layer?.masksToBounds = true
        holder.clip.isHidden = true
        holder.clip.addSubview(holder.scaled)
        holder.scaled.addSubview(page)
        home.pages.addSubview(holder.clip)
        pages[id] = page
        holders[id] = holder
        shownIn[id] = home.id
        page.load(URLRequest(url: url))
        home.tell(["t": "again"])
    }

    @available(macOS 15.4, *)
    func controller() -> WKWebExtensionController {
        if let made = extensions as? WKWebExtensionController { return made }
        let made = WKWebExtensionController(configuration: .nonPersistent())
        extensions = made
        return made
    }

    func layout(_ home: Window, _ m: Message) {
        let slots = m["slots"] as? [Message] ?? []
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for (id, holder) in holders where shownIn[id] == home.id {
            guard let slot = slots.first(where: { $0["id"] as? String == id }), let page = pages[id] else {
                holder.clip.isHidden = true
                continue
            }
            let n = { (k: String) in CGFloat((slot[k] as? NSNumber)?.doubleValue ?? 0) }
            let list = { (k: String) in (slot[k] as? [NSNumber] ?? []).map { CGFloat($0.doubleValue) } }
            let (clip, radii, scale) = (list("clip"), list("radii"), n("scale"))
            guard clip.count == 4, radii.count == 4 else { continue }
            holder.clip.frame = NSRect(x: clip[0], y: clip[1], width: clip[2] - clip[0], height: clip[3] - clip[1])
            holder.scaled.frame = NSRect(x: n("x") - clip[0], y: n("y") - clip[1], width: n("w") * scale, height: n("h") * scale)
            holder.scaled.bounds = NSRect(x: 0, y: 0, width: n("w"), height: n("h"))
            let size = NSRect(x: 0, y: 0, width: n("w"), height: n("h"))
            if page.frame != size { page.frame = size }
            holder.clip.layer?.cornerRadius = radii.max() ?? 0
            holder.clip.layer?.cornerCurve = .circular
            var corners: CACornerMask = []
            for (radius, corner) in zip(radii, [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMaxXMaxYCorner, .layerMinXMaxYCorner] as [CACornerMask]) where radius > 0 { corners.insert(corner) }
            holder.clip.layer?.maskedCorners = corners
            holder.clip.alphaValue = n("opacity")
            holder.clip.isHidden = false
        }
        CATransaction.commit()
    }

    func hear(_ home: Window, _ m: Message) {
        let id = m["id"] as? String ?? ""
        if env["LAB_START"] != nil, let kind = m["t"] as? String, !["layout", "over", "still"].contains(kind) { NSLog("%@", kind) }
        let reply = { (value: Any) in home.tell(["t": "reply", "seq": m["seq"] ?? 0, "value": value]) }
        switch m["t"] as? String {
        case "start":
            let first = windows.count == 1 && !home.started
            home.started = true
            let version = Bundle(for: WKWebView.self).infoDictionary?["CFBundleVersion"] as? String ?? "?"
            let system = ProcessInfo.processInfo.operatingSystemVersionString
            reply([
                "name": "D. The system's own engine", "engine": "WebKit \(version), macOS \(system)", "patches": patches, "samples": "http://127.0.0.1:\(port)/samples/",
                "check": env["LAB_CHECK"] as Any? ?? NSNull(), "window": home.id, "first": first,
            ] as Message)
            home.arrivals.forEach { home.tell(["t": "event", "event": $0]) }
            home.arrivals = []
        case "create": create(home, m)
        case "layout":
            let after = NSSelectorFromString("_doAfterNextPresentationUpdate:")
            if env["LAB_SYNC"] != "off", home.ui.responds(to: after) {
                let block: @convention(block) () -> Void = { [weak self] in self?.layout(home, m) }
                home.ui.perform(after, with: block)
            } else { layout(home, m) }
        case "over": answered(home, m)
        case "close": close(id)
        case "act": pages[id]?.act(m["act"] as? Message ?? [:])
        case "answer": asks.removeValue(forKey: m["ask"] as? String ?? "")?(m["yes"] as? Bool ?? false, m["value"] as? String)
        case "claim": claims = m["keys"] as? [Message] ?? []
        case "uiFocus": if home.window.firstResponder !== home.ui { home.window.makeFirstResponder(home.ui) }
        case "base":
            let parts = (m["color"] as? String ?? "").components(separatedBy: CharacterSet(charactersIn: "0123456789.").inverted).compactMap(Double.init)
            if parts.count >= 3 { home.root.layer?.backgroundColor = CGColor(srgbRed: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, alpha: 1) }
        case "newWindow": _ = openWindow()
        case "toWindow": reply(move(id, m["window"] as? String))
        case "fullWindow": if home.window.styleMask.contains(.fullScreen) != (m["full"] as? Bool ?? false) { home.window.toggleFullScreen(nil) }
        case "windows": reply(windows.values.filter { $0 !== home }.map { ["id": $0.id, "title": $0.window.title] })
        case "stats": reply(stats())
        case "idle":
            let ids = processes()
            let (before, ms) = (cpu(ids), m["ms"] as? Double ?? 5000)
            DispatchQueue.main.asyncAfter(deadline: .now() + ms / 1000) { reply(["cpuPercentOfOneCore": (cpu(ids) - before) / ms * 100]) }
        case "input": reply(play(home, m))
        case "grab":
            grab = Grab(window: home.window, row: m["y"] as? Int ?? 0)
            reply(true)
        case "grabbed": grab?.stop { reply($0) }
        case "shot": reply(shot(home.window, data.appendingPathComponent("\(m["name"] as? String ?? "shot").png")))
        case "resize": home.window.setContentSize(NSSize(width: m["w"] as? Int ?? 900, height: m["h"] as? Int ?? 600)); reply(true)
        case "script":
            pages[id]?.callAsyncJavaScript(m["code"] as? String ?? "", in: nil, in: m["world"] as? String == "own" ? .defaultClient : .page) { result in
                switch result {
                case .success(let value): reply(value)
                case .failure(let error): reply(["error": "\(error)"])
                }
            }
        case "picture": pages[id]?.takeSnapshot(with: nil) { image, _ in reply(image?.tiffRepresentation?.count ?? 0) }
        case "extension":
            if #available(macOS 15.4, *) {
                add(m["path"] as? String ?? "") { reply($0) }
            } else { reply(["error": "needs macOS 15.4"]) }
        case "done":
            NSLog("done")
            if let out = try? JSONSerialization.data(withJSONObject: m["result"] ?? [:], options: [.prettyPrinted, .sortedKeys]) { try? out.write(to: data.appendingPathComponent("result.json")) }
            exit(0)
        default: break
        }
    }

    @available(macOS 15.4, *)
    func add(_ path: String, _ done: @escaping (Message) -> Void) {
        let ready: @convention(block) (WKWebExtension?, NSError?) -> Void = { [weak self] made, error in
            guard let self, let made else { return done(["error": "\(String(describing: error))"]) }
            let context = WKWebExtensionContext(for: made)
            for permission in made.requestedPermissions { context.setPermissionStatus(.grantedExplicitly, for: permission) }
            for pattern in made.allRequestedMatchPatterns { context.setPermissionStatus(.grantedExplicitly, for: pattern) }
            do {
                try self.controller().load(context)
                done(["id": context.uniqueIdentifier, "name": made.displayName ?? "", "errors": made.errors.map { "\($0)" }])
            } catch { done(["error": "\(error)"]) }
        }
        let folder = Bundle.main.resourceURL!.appendingPathComponent("ui/\(path)", isDirectory: true)
        _ = (WKWebExtension.self as AnyObject).perform(NSSelectorFromString("extensionWithResourceBaseURL:completionHandler:"), with: folder, with: ready)
    }

    func move(_ id: String, _ to: String?) -> Bool {
        guard let page = pages[id], let holder = holders[id], let from = window(of: page) else { return false }
        guard let target = to.map({ windows[$0] }) ?? openWindow() else { return false }
        holder.clip.isHidden = true
        target.pages.addSubview(holder.clip)
        shownIn[id] = target.id
        let arrive: Message = ["on": "arrive", "page": ["id": id, "url": page.url?.absoluteString ?? "", "profile": page.profile, "title": page.title ?? "", "icon": page.iconSaid]]
        if target.started { target.tell(["t": "event", "event": arrive]) } else { target.arrivals.append(arrive) }
        if from.over == id { from.over = nil }
        settle(from)
        from.tell(["t": "event", "event": ["on": "depart", "id": id]])
        return true
    }

    func stats() -> Message {
        let ids = processes()
        let sorted = probes.sorted()
        let part = { (q: Double) -> Double in sorted.isEmpty ? 0 : sorted[min(sorted.count - 1, Int(Double(sorted.count) * q))] }
        return ["processes": ids.count, "memory": ids.reduce(UInt64(0)) { $0 + memory($1) },"probes": [Double(sorted.count), part(0.5), part(0.95), sorted.last ?? 0]]
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
