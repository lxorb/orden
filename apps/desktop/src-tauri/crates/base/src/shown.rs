use std::ffi::OsStr;
use std::fs;
use std::io::{Read as _, Seek as _, SeekFrom};
use std::path::Path;

use tauri::http::{header, HeaderValue, Method, Request, Response, StatusCode};
use tauri::Manager as _;

use crate::Engine;

const MOST_AT_ONCE: u64 = 1000 * 1024;

pub fn served(builder: tauri::Builder<Engine>) -> tauri::Builder<Engine> {
    builder.register_asynchronous_uri_scheme_protocol("asset", |context, request, responder| {
        let app = context.app_handle().clone();
        tauri::async_runtime::spawn_blocking(move || {
            let scope = app.asset_protocol_scope();
            let mut answer = answered(&request, |path| scope.is_allowed(path));
            if let Ok(origin) = HeaderValue::from_str(&own_origin(&app)) {
                answer.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
            }
            responder.respond(answer);
        });
    })
}
fn own_origin(app: &tauri::AppHandle<Engine>) -> String {
    match &app.config().build.dev_url {
        Some(url) if tauri::is_dev() => url.origin().ascii_serialization(),
        _ if cfg!(target_os = "ios") => "tauri://localhost".to_owned(),
        _ => "http://tauri.localhost".to_owned(),
    }
}
fn answered(request: &Request<Vec<u8>>, allowed: impl Fn(&Path) -> bool) -> Response<Vec<u8>> {
    let mut answer = found(request, allowed).unwrap_or_else(|status| {
        let mut refused = Response::new(Vec::new());
        *refused.status_mut() = status;
        refused
    });
    for (name, said) in
        [(header::X_CONTENT_TYPE_OPTIONS, "nosniff"), (header::CONTENT_SECURITY_POLICY, "sandbox")]
    {
        answer.headers_mut().insert(name, HeaderValue::from_static(said));
    }
    answer
}
fn found(
    request: &Request<Vec<u8>>,
    allowed: impl Fn(&Path) -> bool,
) -> Result<Response<Vec<u8>>, StatusCode> {
    let asked = request.uri().path();
    let asked = percent_encoding::percent_decode_str(asked.strip_prefix('/').unwrap_or(asked));
    let asked = asked.decode_utf8().map_err(|_| StatusCode::BAD_REQUEST)?;
    let path = tauri::path::SafePathBuf::new(Path::new(asked.as_ref()).to_path_buf())
        .map_err(|_| StatusCode::FORBIDDEN)?;
    let real = fs::canonicalize(&path).map_err(|_| StatusCode::FORBIDDEN)?;
    if !allowed(&real) {
        return Err(StatusCode::FORBIDDEN);
    }
    let kind = media_kind(&real).ok_or(StatusCode::FORBIDDEN)?;
    let mut file = crate::paths::opened_file(&real).map_err(|_| StatusCode::NOT_FOUND)?;
    let len = file.metadata().map_err(|_| StatusCode::NOT_FOUND)?.len();
    let mut answer = Response::builder()
        .header(header::CONTENT_TYPE, kind)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_EXPOSE_HEADERS, "content-range");
    let (start, size) = match request.headers().get(header::RANGE) {
        None => (0, len),
        Some(said) => {
            let (start, end) = said
                .to_str()
                .ok()
                .and_then(|said| part_of(said, len))
                .ok_or(StatusCode::RANGE_NOT_SATISFIABLE)?;
            answer = answer
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"));
            (start, end + 1 - start)
        }
    };
    let mut body = Vec::new();
    if request.method() != Method::HEAD {
        file.seek(SeekFrom::Start(start))
            .and_then(|_| file.take(size).read_to_end(&mut body))
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }
    answer
        .header(header::CONTENT_LENGTH, size)
        .body(body)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}
fn part_of(said: &str, len: u64) -> Option<(u64, u64)> {
    let last = len.checked_sub(1)?;
    let (from, to) = said.strip_prefix("bytes=")?.split(',').next()?.trim().split_once('-')?;
    let (start, end) = if from.is_empty() {
        (len.saturating_sub(to.parse().ok()?), last)
    } else {
        (from.parse().ok()?, if to.is_empty() { last } else { to.parse().ok()? })
    };
    let end = end.min(last).min(start.saturating_add(MOST_AT_ONCE - 1));
    (start <= end).then_some((start, end))
}
#[must_use]
pub fn media_kind(path: &Path) -> Option<&'static str> {
    let ending = path.extension().and_then(OsStr::to_str)?.to_ascii_lowercase();
    Some(match ending.as_str() {
        "png" => "image/png",
        "apng" => "image/apng",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "tif" | "tiff" => "image/tiff",
        "svg" => "image/svg+xml",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "weba" => "audio/webm",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "ogv" => "video/ogg",
        "pdf" => "application/pdf",
        _ => return None,
    })
}
#[cfg(test)]
mod tests {
    use super::{answered, media_kind};
    use std::fs;
    use std::path::Path;
    use tauri::http::{Request, Response, StatusCode};

    fn asked(path: &Path, range: Option<&str>) -> Response<Vec<u8>> {
        let said = percent_encoding::utf8_percent_encode(
            path.to_str().expect("a plain name"),
            percent_encoding::NON_ALPHANUMERIC,
        );
        let mut request = Request::builder().uri(format!("asset://localhost/{said}"));
        if let Some(range) = range {
            request = request.header("range", range);
        }
        let request = request.body(Vec::new()).expect("a request");
        answered(&request, |path| !path.ends_with("beyond.png"))
    }
    #[test]
    fn a_picture_is_served_whole_or_in_part_and_the_words_of_a_note_never() {
        let dir = tempfile::tempdir().expect("a temp folder");
        for name in ["Plan.md", "Board.canvas", "words", "a b.png", "beyond.png"] {
            fs::write(dir.path().join(name), "0123456789").expect("a file");
        }
        for name in ["Plan.md", "Board.canvas", "words", "beyond.png"] {
            let refused = asked(&dir.path().join(name), None);
            assert_eq!(refused.status(), StatusCode::FORBIDDEN, "{name}");
            assert!(refused.body().is_empty(), "{name}");
            assert_eq!(refused.headers()["content-security-policy"], "sandbox");
            assert_eq!(refused.headers()["x-content-type-options"], "nosniff");
        }
        #[cfg(unix)]
        {
            let link = dir.path().join("link.png");
            std::os::unix::fs::symlink(dir.path().join("Plan.md"), &link).expect("a link");
            assert_eq!(asked(&link, None).status(), StatusCode::FORBIDDEN);
        }
        let picture = dir.path().join("a b.png");
        assert_eq!(asked(&picture, None).body(), b"0123456789");
        for (range, part, said) in [
            ("bytes=2-4", "234", "bytes 2-4/10"),
            ("bytes=7-", "789", "bytes 7-9/10"),
            ("bytes=-2", "89", "bytes 8-9/10"),
            ("bytes=8-99", "89", "bytes 8-9/10"),
        ] {
            let answer = asked(&picture, Some(range));
            assert_eq!(answer.status(), StatusCode::PARTIAL_CONTENT, "{range}");
            assert_eq!(answer.body(), part.as_bytes(), "{range}");
            assert_eq!(answer.headers()["content-range"], said, "{range}");
        }
        for range in ["bytes=10-", "bytes=4-2", "lines=1-2"] {
            let refused = asked(&picture, Some(range));
            assert_eq!(refused.status(), StatusCode::RANGE_NOT_SATISFIABLE, "{range}");
        }
    }
    #[test]
    fn every_kind_a_note_can_show_is_served() {
        let shown =
            "png apng jpg jpeg jfif heic heif tif tiff gif webp avif bmp ico svg mp3 m4a aac wav ogg oga opus flac \
                     weba mp4 m4v webm mov ogv mkv avi pdf PNG";
        for ending in shown.split_whitespace() {
            assert!(media_kind(Path::new(&format!("a.{ending}"))).is_some(), "{ending}");
        }
    }
}
