use orden_base::lane::waited;
use orden_base::paths::MOST_PICTURE;
use orden_base::trees::{trees_of, Trees};
use orden_base::Held as _;
use orden_notes::text_in;
use std::collections::{BTreeMap, HashSet};
use std::io::Write as _;
use std::net::{SocketAddr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION, COOKIE, LOCATION};
use reqwest::{redirect, Client, Method, StatusCode, Url};
use tauri::AppHandle;

use crate::approvals::{self, Asking};
use crate::grants::{Grant, Mode, Scope, SiteRule};
use crate::verbs::{bad, failed, Answer, Category, Code, Http, HttpDone};
use crate::{files, policy, stop, Caller};

const WAIT: u64 = 60_000;
const MOST_WAIT: u64 = 120_000;
const MOST_HOPS: usize = 10;
const MOST_BODY: usize = 1_000_000;
const MOST_SAVED: u64 = 1 << 30;
static REACHED: Mutex<Option<HashSet<(String, String)>>> = Mutex::new(None);
struct Request {
    method: Method,
    headers: HeaderMap,
    body: Option<Vec<u8>>,
    save: Option<(Trees, PathBuf)>,
    until: Instant,
    since: stop::Since,
    most: usize,
}
pub fn answer(app: &AppHandle, caller: &Caller, asked: &Http, since: stop::Since) -> Answer {
    fetched(app, caller, asked, since, MOST_BODY)
}
pub fn picture(app: &AppHandle, caller: &Caller, url: String) -> Answer {
    let asked = Http { url, ..Http::default() };
    let most = usize::try_from(MOST_PICTURE).unwrap_or(usize::MAX);
    fetched(app, caller, &asked, stop::since_for(caller), most)
}
fn fetched(
    app: &AppHandle,
    caller: &Caller,
    asked: &Http,
    since: stop::Since,
    most: usize,
) -> Answer {
    if !caller.holds(Scope::Network) {
        return Answer::error(
            Code::NotGranted,
            "requests need the network scope, which the reader grants in Settings > Agents",
        );
    }
    let check = |hop: &Url| {
        unless_stopped(since)?;
        reachable(app, caller.grant(), hop)
    };
    Answer::of(request(app, caller, asked, since, most).and_then(|request| {
        let url = Url::parse(asked.url.trim())
            .map_err(|_| bad(format!("{} is not an address", asked.url)))?;
        waited(|| sent(url, request, &check))
    }))
}
fn unless_stopped(since: stop::Since) -> Result<(), Answer> {
    if stop::cancelled(since) {
        return Err(Answer::error(Code::Stopped, "the reader pressed the stop"));
    }
    Ok(())
}
fn request(
    app: &AppHandle,
    caller: &Caller,
    asked: &Http,
    since: stop::Since,
    most: usize,
) -> Result<Request, Answer> {
    let method = asked.method.as_deref().unwrap_or("GET").trim().to_ascii_uppercase();
    let method = Method::from_bytes(method.as_bytes())
        .map_err(|_| bad(format!("{method} is not a method")))?;
    let mut headers = HeaderMap::new();
    for (name, value) in &asked.headers {
        let name = HeaderName::from_bytes(name.trim().as_bytes())
            .map_err(|_| bad(format!("{name} is not a header's name")))?;
        let value = HeaderValue::from_str(value)
            .map_err(|_| bad(format!("{name}'s value is not one a header may hold")))?;
        headers.append(name, value);
    }
    let body = match (&asked.body, asked.base64) {
        (None, _) => None,
        (Some(text), false) => Some(text.as_bytes().to_vec()),
        (Some(text), true) => {
            let bytes = STANDARD.decode(text.trim());
            Some(bytes.map_err(|why| bad(format!("body is not base64: {why}")))?)
        }
    };
    let save = asked
        .save_to
        .as_deref()
        .map(|path| files::writable(app, caller, path))
        .transpose()?
        .map(|path| (trees_of(app, &[&path]).inside_spaces(), path));
    let patience = Duration::from_millis(asked.timeout_ms.unwrap_or(WAIT).min(MOST_WAIT));
    let until = Instant::now() + patience;
    Ok(Request { method, headers, body, save, until, since, most })
}
async fn sent(
    start: Url,
    mut request: Request,
    check: &dyn Fn(&Url) -> Result<(), Answer>,
) -> Result<Answer, Answer> {
    let first = host(&start);
    let mut url = start;
    for _ in 0..=MOST_HOPS {
        check(&url)?;
        let left = request.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(too_long());
        }
        let address = address(&url).await?;
        if host(&url) != first {
            strip_credentials(&mut request.headers);
        }
        let response = once(&url, address, &request, left).await?;
        if response.status().is_redirection() {
            if let Some(next) = response
                .headers()
                .get(LOCATION)
                .and_then(|value| value.to_str().ok())
                .and_then(|value| url.join(value).ok())
            {
                (request.method, request.body) =
                    redirected(response.status(), &request.method, request.body.take());
                url = next;
                continue;
            }
        }
        let site = policy::site_of(&host(&url));
        let done = read(response, url.as_str(), &request).await?;
        return Ok(Answer::untrusted(format!("the answer from {site}"), done));
    }
    Err(failed(format!("more than {MOST_HOPS} redirects: not followed further")))
}
async fn once(
    url: &Url,
    address: SocketAddr,
    request: &Request,
    left: Duration,
) -> Result<reqwest::Response, Answer> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .redirect(redirect::Policy::none())
        .resolve(&pinned(url), address)
        .timeout(left)
        .build()
        .map_err(|why| failed(why.to_string()))?;
    let mut sending =
        client.request(request.method.clone(), url.clone()).headers(request.headers.clone());
    if let Some(body) = &request.body {
        sending = sending.body(body.clone());
    }
    sending.send().await.map_err(unanswered)
}
fn too_long() -> Answer {
    Answer::error(Code::Timeout, "it took longer than its time")
}
fn unanswered(why: reqwest::Error) -> Answer {
    if why.is_timeout() {
        too_long()
    } else {
        failed(why.to_string())
    }
}
async fn read(
    mut response: reqwest::Response,
    url: &str,
    request: &Request,
) -> Result<HttpDone, Answer> {
    let mut done = HttpDone {
        status: response.status().as_u16(),
        url: url.to_owned(),
        headers: headers_of(response.headers()),
        ..HttpDone::default()
    };
    if let Some((trees, path)) = &request.save {
        done.size = saved(&mut response, trees, path, request.since).await?;
        done.saved = Some(path.display().to_string());
        return Ok(done);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(unanswered)? {
        unless_stopped(request.since)?;
        bytes.extend_from_slice(&chunk);
        if bytes.len() > request.most {
            bytes.truncate(request.most);
            done.truncated = true;
            break;
        }
    }
    done.size = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
    let (body, base64) = body_of(&bytes, done.truncated);
    done.body = Some(body);
    done.base64 = base64;
    Ok(done)
}
fn body_of(bytes: &[u8], cut: bool) -> (String, bool) {
    text_in(bytes, cut).map_or_else(|| (STANDARD.encode(bytes), true), |text| (text, false))
}
async fn saved(
    response: &mut reqwest::Response,
    trees: &Trees,
    path: &Path,
    since: stop::Since,
) -> Result<u64, Answer> {
    let failing = |why: std::io::Error| failed(why.to_string());
    let part = orden_base::paths::Draft::beside(path).map_err(failed)?;
    let held = trees.taken().await.map_err(failed)?;
    let mut file = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| orden_base::paths::draft_file(&*part))
        .map_err(failing)?;
    drop(held);
    let written = async {
        let mut size = 0_u64;
        while let Some(chunk) = response.chunk().await.map_err(unanswered)? {
            unless_stopped(since)?;
            size += u64::try_from(chunk.len()).unwrap_or(u64::MAX);
            if size > MOST_SAVED {
                return Err(failed(format!("past {MOST_SAVED} bytes: not saved")));
            }
            file.write_all(&chunk).map_err(failing)?;
        }
        file.sync_all().map_err(failing)?;
        drop(file);
        let _held = trees.taken().await.map_err(failed)?;
        orden_base::carry::rename_new(&part, path)
            .map_err(|why| failed(orden_base::paths::cannot("save", path, &why)))?;
        Ok(size)
    }
    .await;
    if written.is_err() {
        let _held = trees.taken().await;
        drop(part);
    }
    written
}
fn headers_of(headers: &HeaderMap) -> BTreeMap<String, String> {
    let mut all: BTreeMap<String, String> = BTreeMap::new();
    for (name, value) in headers {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        all.entry(name.as_str().to_owned())
            .and_modify(|kept| {
                kept.push_str(", ");
                kept.push_str(&value);
            })
            .or_insert(value);
    }
    all
}
fn pinned(url: &Url) -> String {
    url.host_str().unwrap_or_default().to_owned()
}
fn host(url: &Url) -> String {
    crate::policy::host_key(url).unwrap_or_default()
}
#[derive(Debug, PartialEq, Eq)]
enum Reach {
    Go,
    Ask { site: String, always: String },
}
fn reachable(app: &AppHandle, grant: Option<&Grant>, url: &Url) -> Result<(), Answer> {
    if !orden_web_engine::from_a_site(url) {
        return Err(bad(format!("{url} is not an http or https address")));
    }
    let Some(grant) = grant else {
        return Ok(());
    };
    let before = reached(&grant.id, &policy::site_of(&host(url)));
    let Reach::Ask { site, always } = decided(grant, url, before)? else {
        return Ok(());
    };
    let key = approvals::key("http", &[&site]);
    let asking = Asking::of(grant, Category::Writing, format!("Send requests to {site}"), key);
    approvals::unless_allowed(app, Asking { site: Some(always), ..asking })?;
    remember(&grant.id, &site);
    Ok(())
}
fn decided(grant: &Grant, url: &Url, before: bool) -> Result<Reach, Answer> {
    let host = host(url);
    let site = policy::site_of(&host);
    let rule = policy::rule_for(grant, &host);
    if rule == Some(SiteRule::Deny) {
        return Err(Answer::error(Code::SiteDenied, format!("{site} is denied to this agent")));
    }
    if grant.mode != Mode::Confirm
        || !grant.asks(Category::Writing)
        || rule == Some(SiteRule::Allow)
    {
        return Ok(Reach::Go);
    }
    let always = format!("http:{site}");
    if grant.always(&always, Category::Writing) || before {
        return Ok(Reach::Go);
    }
    Ok(Reach::Ask { site, always })
}
fn reached(agent: &str, site: &str) -> bool {
    REACHED.held().as_ref().is_some_and(|all| all.contains(&(agent.to_owned(), site.to_owned())))
}
fn remember(agent: &str, site: &str) {
    REACHED.held().get_or_insert_with(HashSet::new).insert((agent.to_owned(), site.to_owned()));
}
async fn address(url: &Url) -> Result<SocketAddr, Answer> {
    let named = host(url);
    let port = url.port_or_known_default().ok_or_else(|| bad(format!("{url} has no port")))?;
    let looked = named.clone();
    let found: Vec<SocketAddr> = orden_base::lane::off_the_runtime(move || {
        (looked.as_str(), port).to_socket_addrs().map(Iterator::collect).unwrap_or_default()
    })
    .await;
    if found.iter().any(|one| own_endpoint(*one, crate::endpoint::own_port())) {
        return Err(Answer::error(
            Code::NotGranted,
            format!("{named}:{port} is Orden's own endpoint, which no agent's request reaches"),
        ));
    }
    let first = found.first().copied();
    first.ok_or_else(|| failed(format!("{named} is not a name that resolves")))
}
fn own_endpoint(address: SocketAddr, own: Option<u16>) -> bool {
    let ip = address.ip().to_canonical();
    own == Some(address.port()) && (ip.is_loopback() || ip.is_unspecified())
}
fn strip_credentials(headers: &mut HeaderMap) {
    headers.remove(AUTHORIZATION);
    headers.remove(COOKIE);
    headers.remove(reqwest::header::PROXY_AUTHORIZATION);
}
fn redirected(
    status: StatusCode,
    method: &Method,
    body: Option<Vec<u8>>,
) -> (Method, Option<Vec<u8>>) {
    let again = matches!(status, StatusCode::TEMPORARY_REDIRECT | StatusCode::PERMANENT_REDIRECT);
    if again
        || ((*method == Method::GET || *method == Method::HEAD) && status != StatusCode::SEE_OTHER)
    {
        (method.clone(), body)
    } else {
        (Method::GET, None)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufRead as _;

    #[test]
    fn the_address_looked_up_is_pinned_under_the_name_the_request_asks_for() {
        for (said, asked) in [
            ("http://x.rebind.example./", "x.rebind.example."),
            ("https://Example.COM/a", "example.com"),
        ] {
            assert_eq!(pinned(&url(said)), asked);
        }
    }
    #[test]
    fn the_apps_own_endpoint_is_never_reached() {
        let own = Some(4100);
        for address in [
            "127.0.0.1:4100",
            "127.0.0.2:4100",
            "0.0.0.0:4100",
            "[::1]:4100",
            "[::]:4100",
            "[::ffff:127.0.0.1]:4100",
        ] {
            let address: SocketAddr = address.parse().expect("an address");
            assert!(own_endpoint(address, own), "{address}");
        }
        for address in ["127.0.0.1:4101", "192.0.2.1:4100", "[2001:db8::1]:4100"] {
            let address: SocketAddr = address.parse().expect("an address");
            assert!(!own_endpoint(address, own), "{address}");
        }
        assert!(!own_endpoint("127.0.0.1:4100".parse().expect("an address"), None));
        for named in ["http://localhost:4100/", "http://127.1:4100/", "http://2130706433:4100/"] {
            let found: Vec<SocketAddr> = (host(&url(named)).as_str(), 4100)
                .to_socket_addrs()
                .map(Iterator::collect)
                .unwrap_or_default();
            assert!(found.iter().any(|one| own_endpoint(*one, own)), "{named}");
        }
    }
    #[test]
    fn a_host_is_named_as_a_rule_and_a_pin_name_it() {
        assert_eq!(host(&url("https://Bank.Example./x")), "bank.example");
        assert_eq!(host(&url("http://[::1]:8080/")), "::1");
    }
    #[test]
    fn a_credential_goes_to_its_own_site_alone() {
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, HeaderValue::from_static("Bearer t"));
        headers.insert(COOKIE, HeaderValue::from_static("a=b"));
        headers.insert("x-kept", HeaderValue::from_static("1"));
        strip_credentials(&mut headers);
        assert_eq!(headers.len(), 1);
        assert!(headers.contains_key("x-kept"));
    }
    #[test]
    fn a_redirect_goes_on_as_a_browser_follows_it() {
        let body = Some(b"x".to_vec());
        for (status, from, to) in [
            (StatusCode::FOUND, Method::POST, (Method::GET, None)),
            (StatusCode::SEE_OTHER, Method::PUT, (Method::GET, None)),
            (StatusCode::TEMPORARY_REDIRECT, Method::POST, (Method::POST, body.clone())),
            (StatusCode::MOVED_PERMANENTLY, Method::GET, (Method::GET, body.clone())),
        ] {
            assert_eq!(redirected(status, &from, body.clone()), to, "{status}");
        }
    }
    #[test]
    fn a_body_is_words_where_it_is_text_and_base64_where_not() {
        assert_eq!(body_of(b"hi", false), ("hi".into(), false));
        assert_eq!(body_of(&[0xff, 0x00], false), ("/wA=".into(), true));
        let mut cut = "gr\u{fc}".as_bytes().to_vec();
        cut.pop();
        assert_eq!(body_of(&cut, true), ("gr".into(), false));
    }
    #[test]
    fn headers_said_twice_are_joined() {
        let mut headers = HeaderMap::new();
        headers.append("set-cookie", HeaderValue::from_static("a=1"));
        headers.append("set-cookie", HeaderValue::from_static("b=2"));
        assert_eq!(headers_of(&headers)["set-cookie"], "a=1, b=2");
    }
    fn url(said: &str) -> Url {
        Url::parse(said).expect("an address")
    }
    #[test]
    fn a_hop_goes_asks_or_is_refused_as_the_grant_says() {
        let mut own = Grant::own("http-own".into(), "A");
        own.sites.insert("Bank.Example.".into(), SiteRule::Deny);
        let refused = |grant: &Grant, said: &str| {
            matches!(
                decided(grant, &url(said), false),
                Err(Answer::Error { code: Code::SiteDenied, .. })
            )
        };
        let goes = |grant: &Grant, said: &str| decided(grant, &url(said), false) == Ok(Reach::Go);
        assert!(refused(&own, "https://login.BANK.example./x"));
        assert!(goes(&own, "https://docs.example/"));
        let mut full = own.clone();
        full.mode = Mode::Autonomous;
        assert!(refused(&full, "https://bank.example/"));
        assert!(goes(&full, "https://docs.example/"));
        let mut confirm = Grant::third_party("http-third".into(), "B");
        confirm.sites.insert("bank.example".into(), SiteRule::Deny);
        assert!(refused(&confirm, "https://bank.example./"));
        assert_eq!(
            decided(&confirm, &url("https://api.docs.example/v1"), false),
            Ok(Reach::Ask { site: "docs.example".into(), always: "http:docs.example".into() })
        );
        assert_eq!(decided(&confirm, &url("https://api.docs.example/v1"), true), Ok(Reach::Go));
        let mut always = confirm.clone();
        always.always.insert("http:docs.example".into(), vec![Category::Writing]);
        assert!(goes(&always, "https://docs.example/"));
        let mut allowed = confirm.clone();
        allowed.sites.insert("docs.example".into(), SiteRule::Allow);
        assert!(goes(&allowed, "https://docs.example/"));
        let mut quiet = confirm;
        quiet.asks.insert(Category::Writing, false);
        assert!(goes(&quiet, "https://docs.example/"));
    }
    fn listening() -> (std::net::TcpListener, u16) {
        let there = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
        let port = there.local_addr().expect("its address").port();
        (there, port)
    }
    fn asked_at(there: &std::net::TcpListener) -> std::net::TcpStream {
        let (stream, _) = there.accept().expect("the request");
        let mut lines = std::io::BufReader::new(stream.try_clone().expect("its words")).lines();
        while lines.next().is_some_and(|line| !line.expect("the request").is_empty()) {}
        stream
    }
    fn asking(most: usize, save: Option<(Trees, PathBuf)>) -> Request {
        Request {
            method: Method::GET,
            headers: HeaderMap::new(),
            body: None,
            save,
            until: Instant::now() + Duration::from_secs(20),
            since: stop::generation(),
            most,
        }
    }
    fn saved_from(port: u16, path: &Path) -> Result<Answer, Answer> {
        let trees = orden_base::trees::trees_in(None, &[path]);
        let request = asking(MOST_BODY, Some((trees, path.to_path_buf())));
        let start = url(&format!("http://127.0.0.1:{port}/"));
        tauri::async_runtime::block_on(sent(start, request, &|_| Ok(())))
    }
    fn fetched_from(
        said: String,
        most: usize,
        check: &(dyn Fn(&Url) -> Result<(), Answer> + Sync),
    ) -> (u16, Result<Answer, Answer>) {
        let (there, port) = listening();
        let answering = orden_base::lane::beside(move || {
            asked_at(&there).write_all(said.as_bytes()).expect("the answer");
        });
        let request = asking(most, None);
        let start = url(&format!("http://127.0.0.1:{port}/"));
        let answer = tauri::async_runtime::block_on(sent(start, request, check));
        answering.join();
        (port, answer)
    }
    #[test]
    fn every_redirect_is_held_to_the_grant_before_it_is_sent() {
        let (there, there_port) = listening();
        there.set_nonblocking(true).expect("not blocking");
        let moved = format!(
            "HTTP/1.1 302 Found\r\nLocation: http://localhost:{there_port}/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        let mut grant = Grant::own("http-hops".into(), "A");
        grant.sites.insert("localhost".into(), SiteRule::Deny);
        let seen = Mutex::new(Vec::new());
        let check = |hop: &Url| {
            let mut all = seen.held();
            all.push(hop.to_string());
            decided(&grant, hop, false).map(|_| ())
        };
        let (first_port, answer) = fetched_from(moved, MOST_BODY, &check);
        assert!(matches!(answer, Err(Answer::Error { code: Code::SiteDenied, .. })), "{answer:?}");
        assert_eq!(
            *seen.held(),
            [format!("http://127.0.0.1:{first_port}/"), format!("http://localhost:{there_port}/"),]
        );
        assert!(there.accept().is_err(), "nothing reached the denied site");
    }
    #[test]
    fn a_body_past_what_its_request_may_hold_is_cut_there_and_says_so() {
        for (most, cut) in [(4, true), (6, false)] {
            let said = "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n123456";
            let (_, answer) = fetched_from(said.to_owned(), most, &|_| Ok(()));
            let Ok(Answer::Ok { result, .. }) = answer else {
                panic!("{answer:?}");
            };
            assert_eq!(result["body"], if cut { "1234" } else { "123456" });
            assert_eq!(result["truncated"].as_bool().unwrap_or(false), cut);
        }
    }
    #[test]
    fn two_downloads_to_one_place_leave_the_whole_of_the_first_that_came() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Report.pdf");
        let begun = dir.path().to_path_buf();
        let (whole, rest) = std::sync::mpsc::channel();
        let head = "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n";
        let (slow, slow_port) = listening();
        let (quick, quick_port) = listening();
        let slowly = orden_base::lane::beside(move || {
            let mut stream = asked_at(&slow);
            write!(stream, "{head}aa").expect("a beginning");
            rest.recv().expect("the other is whole");
            stream.write_all(b"aaaa").expect("the rest");
        });
        let quickly = orden_base::lane::beside(move || {
            let mut stream = asked_at(&quick);
            while std::fs::read_dir(&begun).expect("the folder").count() == 0 {
                std::thread::yield_now();
            }
            write!(stream, "{head}bbbbbb").expect("all of it");
        });
        let to = path.clone();
        let late = orden_base::lane::beside(move || saved_from(slow_port, &to).is_err());
        assert!(saved_from(quick_port, &path).is_ok());
        whole.send(()).expect("the slow one waits");
        assert!(late.join(), "the place is taken");
        slowly.join();
        quickly.join();
        assert_eq!(std::fs::read_to_string(&path).expect("the download"), "bbbbbb");
        assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
    }
}
