import Foundation
import Network

private let kinds = [
    "html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "mp4": "video/mp4",
    "webm": "video/webm", "m4a": "audio/mp4", "mp3": "audio/mpeg", "txt": "text/plain; charset=utf-8", "json": "application/json",
]

final class Server {
    private let listener: NWListener
    private let root: URL
    private let queue = DispatchQueue(label: "serve")

    init(root: URL) throws {
        self.root = root.standardizedFileURL
        listener = try NWListener(using: .tcp, on: .any)
    }

    func start(_ ready: @escaping (UInt16) -> Void) {
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { return }
            connection.start(queue: self.queue)
            self.read(connection, Data())
        }
        listener.stateUpdateHandler = { [listener] state in
            if case .ready = state, let port = listener.port?.rawValue { DispatchQueue.main.async { ready(port) } }
        }
        listener.start(queue: queue)
    }

    private func read(_ connection: NWConnection, _ before: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, done, error in
            guard let self, let data, error == nil else { return connection.cancel() }
            var all = before + data
            while let end = all.range(of: Data("\r\n\r\n".utf8)) {
                self.answer(connection, String(decoding: all[..<end.lowerBound], as: UTF8.self))
                all = Data(all[end.upperBound...])
            }
            if done { connection.cancel() } else { self.read(connection, all) }
        }
    }

    private func answer(_ connection: NWConnection, _ request: String) {
        let lines = request.components(separatedBy: "\r\n")
        let target = lines[0].split(separator: " ").dropFirst().first.map(String.init) ?? "/"
        var name = target.split(whereSeparator: { "?#".contains($0) }).first.map(String.init) ?? "/"
        if name.hasSuffix("/") { name += "index.html" }
        let file = root.appendingPathComponent(name.removingPercentEncoding ?? name).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let body = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            return connection.send(content: Data("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".utf8), completion: .idempotent)
        }
        var (from, to, status, more) = (0, body.count - 1, "200 OK", "")
        if let range = lines.first(where: { $0.lowercased().hasPrefix("range: bytes=") }) {
            let ends = range.dropFirst(13).split(separator: "-", omittingEmptySubsequences: false).map { Int($0.trimmingCharacters(in: .whitespaces)) }
            if let a = ends.first ?? nil { from = a; to = min((ends.count > 1 ? ends[1] : nil) ?? to, to) } else if ends.count > 1, let n = ends[1] { from = max(0, body.count - n) }
            status = "206 Partial Content"
            more = "Content-Range: bytes \(from)-\(to)/\(body.count)\r\n"
        }
        let part = from <= to ? body[from...to] : Data()
        let head = "HTTP/1.1 \(status)\r\nContent-Type: \(kinds[file.pathExtension] ?? "application/octet-stream")\r\nContent-Length: \(part.count)\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\n\(more)\r\n"
        connection.send(content: Data(head.utf8) + part, completion: .contentProcessed { _ in })
    }
}
