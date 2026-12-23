use std::future::Future;
use std::pin::pin;
use std::time::Duration;

use orden_base::lane::waited;
use reqwest::header::{ACCEPT, CONTENT_LENGTH, CONTENT_TYPE};
use reqwest::{redirect, Client, Method, RequestBuilder, Response};
use tokio::time::timeout;

use crate::env::USERNAME;

const WITHIN: Duration = Duration::from_secs(5);
pub struct Said {
    pub status: u16,
    pub body: String,
}
pub fn get(port: u16, path: &str, password: Option<&str>) -> Result<Said, String> {
    request(port, ("GET", path), None, password, WITHIN)
}
fn told(why: reqwest::Error) -> String {
    why.to_string()
}
fn opened(
    port: u16,
    (method, path): (&str, &str),
    password: Option<&str>,
) -> Result<RequestBuilder, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .no_proxy()
        .redirect(redirect::Policy::none())
        .http1_title_case_headers()
        .connect_timeout(WITHIN)
        .build()
        .map_err(told)?;
    let method = Method::from_bytes(method.as_bytes()).map_err(|why| why.to_string())?;
    let opened = client.request(method, format!("http://127.0.0.1:{port}{path}"));
    Ok(match password {
        Some(password) => opened.basic_auth(USERNAME, Some(password)),
        None => opened,
    })
}
pub fn request(
    port: u16,
    asked: (&str, &str),
    body: Option<&str>,
    password: Option<&str>,
    within: Duration,
) -> Result<Said, String> {
    waited(move || async move {
        let opened = opened(port, asked, password)?.timeout(within);
        let said = match body {
            Some(body) => opened.header(CONTENT_TYPE, "application/json").body(body.to_owned()),
            None if asked.0 == "GET" => opened,
            None => opened.header(CONTENT_LENGTH, 0),
        };
        let said = said.send().await.map_err(told)?;
        Ok(Said { status: said.status().as_u16(), body: said.text().await.map_err(told)? })
    })
    .unwrap_or_else(|| Err("the request broke off".to_owned()))
}
async fn ticking<T>(
    work: impl Future<Output = T>,
    tick: Duration,
    heard: &mut impl FnMut(Option<&str>) -> bool,
) -> Option<T> {
    let mut work = pin!(work);
    loop {
        if let Ok(done) = timeout(tick, work.as_mut()).await {
            return Some(done);
        }
        if !heard(None) {
            return None;
        }
    }
}
pub fn stream(
    port: u16,
    path: &str,
    password: &str,
    tick: Duration,
    mut heard: impl FnMut(Option<&str>) -> bool + Send,
) {
    waited(move || async move {
        let asked = opened(port, ("GET", path), Some(password)).ok()?;
        let asked = asked.header(ACCEPT, "text/event-stream").send();
        let said = ticking(asked, tick, &mut heard).await?;
        let mut said = said.and_then(Response::error_for_status).ok()?;
        let mut text = Vec::new();
        loop {
            let piece = ticking(said.chunk(), tick, &mut heard).await?.ok()??;
            text.extend(piece.iter().filter(|one| **one != b'\r'));
            while let Some(end) = text.windows(2).position(|one| one == b"\n\n") {
                let block: Vec<u8> = text.drain(..end + 2).collect();
                let block = String::from_utf8_lossy(&block);
                let data: Vec<&str> = block
                    .lines()
                    .filter_map(|line| line.strip_prefix("data:"))
                    .map(|data| data.strip_prefix(' ').unwrap_or(data))
                    .collect();
                if !data.is_empty() && !heard(Some(&data.join("\n"))) {
                    return None::<()>;
                }
            }
        }
    });
}
