import AppKit
import WebKit

typealias Message = [String: Any]

final class PageView: WKWebView {
    let id: String
    let profile: String
    weak var app: App?
    var watches: [NSKeyValueObservation] = []
    var downloads: [ObjectIdentifier: (String, String, NSKeyValueObservation?)] = [:]
    var iconSaid = ""

    init(id: String, profile: String, configuration: WKWebViewConfiguration, app: App) {
        self.id = id
        self.profile = profile
        self.app = app
        super.init(frame: NSRect(x: 0, y: 0, width: 800, height: 600), configuration: configuration)
        allowsMagnification = true
        allowsBackForwardNavigationGestures = true
        isInspectable = true
        uiDelegate = self
        navigationDelegate = self
        let place: (WKWebView) -> Void = { [weak self] web in
            self?.say("url", ["url": web.url?.absoluteString ?? "", "back": web.canGoBack, "forward": web.canGoForward])
        }
        watches = [
            observe(\.title) { page, _ in page.say("title", ["title": page.title ?? ""]) },
            observe(\.isLoading) { page, _ in page.say("loading", ["loading": page.isLoading]) },
            observe(\.url) { page, _ in place(page) },
            observe(\.canGoBack) { page, _ in place(page) },
            observe(\.canGoForward) { page, _ in place(page) },
        ]
    }

    required init?(coder: NSCoder) { nil }

    func say(_ on: String, _ more: Message = [:]) {
        app?.event(from: self, ["on": on, "id": id].merging(more) { _, new in new })
    }

    override func becomeFirstResponder() -> Bool {
        let yes = super.becomeFirstResponder()
        if yes { say("focus") }
        return yes
    }

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        menu.removeAllItems()
        let at = convert(event.locationInWindow, from: nil)
        let code = """
        const at = document.elementFromPoint(x / z, y / z)
        const link = at?.closest('a[href]'), image = at?.closest('img')
        return { link: link?.href, image: image?.currentSrc, selection: String(getSelection()) || undefined, editable: !!at?.closest('input,textarea,[contenteditable]') }
        """
        callAsyncJavaScript(code, arguments: ["x": at.x, "y": at.y, "z": pageZoom], in: nil, in: .defaultClient) { [weak self] result in
            var said = (try? result.get()) as? Message ?? [:]
            said["x"] = at.x
            said["y"] = at.y
            self?.say("menu", ["menu": said])
        }
    }

    func act(_ act: Message) {
        switch act["do"] as? String {
        case "back": goBack()
        case "forward": goForward()
        case "reload": reload()
        case "stop": stopLoading()
        case "focus": window?.makeFirstResponder(self)
        case "go": if let url = URL(string: act["url"] as? String ?? "") { load(URLRequest(url: url)) }
        case "zoom": pageZoom = act["factor"] as? Double ?? 1
        case "cut": NSApp.sendAction(#selector(NSText.cut(_:)), to: self, from: nil)
        case "copy": NSApp.sendAction(#selector(NSText.copy(_:)), to: self, from: nil)
        case "paste": NSApp.sendAction(#selector(NSText.paste(_:)), to: self, from: nil)
        case "selectAll": NSApp.sendAction(#selector(NSText.selectAll(_:)), to: self, from: nil)
        case "inspect": (value(forKey: "_inspector") as? NSObject)?.perform(NSSelectorFromString("show"))
        case "save": if let url = URL(string: act["url"] as? String ?? "") { startDownload(using: URLRequest(url: url)) { $0.delegate = self } }
        case "find":
            let how = WKFindConfiguration()
            how.backwards = act["back"] as? Bool ?? false
            find(act["text"] as? String ?? "", configuration: how) { [weak self] in self?.say("found", ["at": $0.matchFound ? 1 : 0, "of": $0.matchFound ? 1 : 0]) }
        case "findEnd": evaluateJavaScript("getSelection().empty()")
        default: break
        }
    }
}

extension PageView: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        say("open", ["url": action.request.url?.absoluteString ?? "about:blank"])
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        app?.ask(self, ["kind": "alert", "text": message]) { _, _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        app?.ask(self, ["kind": "confirm", "text": message]) { yes, _ in completionHandler(yes) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        app?.ask(self, ["kind": "prompt", "text": prompt, "value": defaultText ?? ""]) { yes, value in completionHandler(yes ? value ?? "" : nil) }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        app?.ask(self, ["kind": "permission", "origin": origin.host, "wants": "media"]) { yes, _ in decisionHandler(yes ? .grant : .deny) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        guard let window else { return completionHandler(nil) }
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }
}

extension PageView: WKNavigationDelegate, WKDownloadDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        evaluateJavaScript("document.querySelector('link[rel~=icon]')?.href ?? new URL('/favicon.ico', location.href).href") { [weak self] value, _ in
            if let icon = value as? String { self?.iconSaid = icon; self?.say("icon", ["icon": icon]) }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    private func failed(_ error: Error) {
        let code = (error as NSError).code
        if code != NSURLErrorCancelled && code != 102 { say("failed", ["reason": error.localizedDescription]) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { say("failed", ["reason": "The page has stopped."]) }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.shouldPerformDownload ? .download : .allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        var file = folder.appendingPathComponent(suggestedFilename)
        var n = 1
        while FileManager.default.fileExists(atPath: file.path) {
            n += 1
            file = folder.appendingPathComponent("\(n) \(suggestedFilename)")
        }
        let key = UUID().uuidString
        let watch = download.progress.observe(\.completedUnitCount) { [weak self] progress, _ in
            DispatchQueue.main.async { self?.tell(download, key, suggestedFilename, progress, "going") }
        }
        downloads[ObjectIdentifier(download)] = (key, suggestedFilename, watch)
        tell(download, key, suggestedFilename, download.progress, "going")
        completionHandler(file)
    }

    private func tell(_ download: WKDownload, _ key: String, _ name: String, _ progress: Progress, _ state: String) {
        say("download", ["download": ["key": key, "name": name, "received": progress.completedUnitCount, "total": progress.totalUnitCount, "state": state]])
    }

    func downloadDidFinish(_ download: WKDownload) { end(download, "done") }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { end(download, "failed") }
    private func end(_ download: WKDownload, _ state: String) {
        if let (key, name, _) = downloads.removeValue(forKey: ObjectIdentifier(download)) { tell(download, key, name, download.progress, state) }
    }
}
