use std::path::Path;

use tauri::http::{header, HeaderValue, Response};
use tauri::utils::config::WindowConfig;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

use crate::Engine;

type Building<'a, M> = WebviewWindowBuilder<'a, Engine, M>;

pub fn named<M: Manager<Engine>>(
    app: &M,
    label: impl Into<String>,
    url: WebviewUrl,
) -> Building<'_, M> {
    typed_by_name(WebviewWindowBuilder::new(app, label, url))
}
pub fn configured<'a, M: Manager<Engine>>(
    app: &'a M,
    config: &WindowConfig,
) -> tauri::Result<Building<'a, M>> {
    WebviewWindowBuilder::from_config(app, config).map(typed_by_name)
}
fn typed_by_name<M: Manager<Engine>>(building: Building<'_, M>) -> Building<'_, M> {
    if tauri::is_dev() {
        return building;
    }
    building.on_web_resource_request(|request, answer| typed(request.uri().path(), answer))
}
fn typed<T>(path: &str, answer: &mut Response<T>) {
    let page = answer.headers().contains_key(header::CONTENT_SECURITY_POLICY);
    let kind = if page { "text/html" } else { kind_of(Path::new(path)) };
    answer.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
}
fn kind_of(path: &Path) -> &'static str {
    match path.extension().and_then(|ending| ending.to_str()) {
        Some("js" | "mjs") => "text/javascript",
        Some("css") => "text/css",
        Some("html") => "text/html",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        Some("woff2") => "font/woff2",
        _ => crate::shown::media_kind(path).unwrap_or("application/octet-stream"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kind_said(path: &str, sniffed: &str, page: bool) -> String {
        let mut answer = Response::builder().header(header::CONTENT_TYPE, sniffed);
        if page {
            answer = answer.header(header::CONTENT_SECURITY_POLICY, "default-src 'self'");
        }
        let mut answer = answer.body(()).expect("an answer");
        typed(path, &mut answer);
        answer.headers()[header::CONTENT_TYPE].to_str().expect("a kind").to_owned()
    }

    #[test]
    fn a_file_of_the_app_is_what_its_name_says_whatever_its_first_bytes_look_like() {
        for (words, sniffed) in [
            ("let a=[/^%PDF-/]", "application/pdf"),
            ("PK\u{3}\u{4}", "application/zip"),
            ("GIF89a=1", "image/gif"),
            ("<!-- a", "text/html"),
        ] {
            let taken = tauri::utils::mime_type::MimeType::parse(words.as_bytes(), "a.js");
            assert_eq!(taken, sniffed, "Tauri tells {words:?} by its bytes");
            assert_eq!(kind_said("/assets/a-9f.js", &taken, false), "text/javascript");
        }
        for (path, kind) in [
            ("/assets/a.css", "text/css"),
            ("/assets/a.woff2", "font/woff2"),
            ("/assets/a.wasm", "application/wasm"),
            ("/icon-256.png", "image/png"),
            ("/pass.svg", "image/svg+xml"),
            ("/demo/spec.pdf", "application/pdf"),
            ("/demo/LICENSE", "application/octet-stream"),
        ] {
            assert_eq!(kind_said(path, "text/x-guessed", false), kind, "{path}");
        }
        for path in ["/", "/quick-add.html", "/assets/gone-9f.js"] {
            assert_eq!(kind_said(path, "text/x-guessed", true), "text/html", "{path}");
        }
    }
}
