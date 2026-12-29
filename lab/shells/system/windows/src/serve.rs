use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    net::{TcpListener, TcpStream},
    path::{Component, Path, PathBuf},
    thread,
};

pub fn start(root: PathBuf) -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("a free port");
    let port = listener.local_addr().expect("an address").port();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let root = root.clone();
            thread::spawn(move || {
                let _ = answer(stream, &root);
            });
        }
    });
    port
}

fn kind(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}

fn answer(stream: TcpStream, root: &Path) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut out = stream;
    loop {
        let mut first = String::new();
        if reader.read_line(&mut first)? == 0 {
            return Ok(());
        }
        let mut range = None;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
                break;
            }
            if let Some(r) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                let (a, b) = r.trim().split_once('-').unwrap_or(("0", ""));
                range = Some((a.parse::<u64>().ok(), b.parse::<u64>().ok()));
            }
        }
        let target = first.split_whitespace().nth(1).unwrap_or("/");
        let name = target.split(['?', '#']).next().unwrap_or("/").trim_start_matches('/');
        let name = if name.is_empty() || name.ends_with('/') { format!("{name}index.html") } else { name.to_string() };
        let path = root.join(&name);
        let inside = Path::new(&name).components().all(|c| matches!(c, Component::Normal(_)));
        let Some(mut file) = inside.then(|| File::open(&path).ok()).flatten() else {
            out.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")?;
            continue;
        };
        let size = file.metadata()?.len();
        let (from, to, status) = match range {
            Some((Some(a), b)) if a < size => (a, b.unwrap_or(size - 1).min(size - 1), "206 Partial Content"),
            Some((None, Some(n))) => (size.saturating_sub(n), size - 1, "206 Partial Content"),
            _ => (0, size.saturating_sub(1), "200 OK"),
        };
        let length = if size == 0 { 0 } else { to - from + 1 };
        let part = if status.starts_with("206") { format!("Content-Range: bytes {from}-{to}/{size}\r\n") } else { String::new() };
        write!(out, "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\n{part}\r\n", kind(&path))?;
        file.seek(SeekFrom::Start(from))?;
        if !first.starts_with("HEAD") {
            std::io::copy(&mut file.take(length), &mut out)?;
        }
    }
}
