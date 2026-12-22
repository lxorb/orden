mod oauth;

use orden_base::Held as _;
use std::collections::HashMap;
use std::io::{BufRead as _, BufReader, Write as _};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tauri::{AppHandle, Manager, Webview};

use oauth::{Attempt, Callback, Tokens};

const EARLIER: &str = "refresh";
const KEPT: &str = "chatgpt.installation";
const PORT: u16 = 1455;
const SIGNING_IN: Duration = Duration::from_secs(300);
const EARLY: Duration = Duration::from_secs(120);
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Installation {
    host: String,
    #[serde(default)]
    client: Option<String>,
    #[serde(default)]
    email: Option<String>,
}
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Login {
    refresh: Option<String>,
    client: String,
    email: Option<String>,
}
type Access = (String, Instant);
#[derive(Default)]
pub struct ChatGpt {
    access: tokio::sync::Mutex<HashMap<String, Access>>,
    made: std::sync::Mutex<Option<(String, Login, Access)>>,
    signing: std::sync::Mutex<Option<Arc<AtomicBool>>>,
}
#[derive(Serialize)]
pub struct Account {
    email: Option<String>,
}
fn owner(webview: &Webview) -> Result<(), String> {
    orden_base::labels::own_window(webview).map(drop)
}
fn installation_file(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_local_data_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder.join("chatgpt.json"))
}
fn read_in<T: DeserializeOwned>(bytes: &[u8]) -> Option<T> {
    serde_json::from_slice(bytes).ok()
}
fn known(
    file: &Path,
    secret: impl FnOnce() -> Result<Option<String>, String>,
) -> Result<Option<Installation>, String> {
    let read = |bytes: &[u8]| read_in(bytes).filter(|found: &Installation| !found.host.is_empty());
    if let Some(found) = std::fs::read(file).ok().and_then(|bytes| read(&bytes)) {
        return Ok(Some(found));
    }
    let found = secret()?.and_then(|text| read(text.as_bytes()));
    if let Some(found) = &found {
        let _ = std::fs::write(file, serde_json::to_vec(found).unwrap_or_default());
    }
    Ok(found)
}
fn installation(app: &AppHandle) -> Result<Installation, String> {
    let file = installation_file(app)?;
    if let Some(found) = known(&file, || crate::secrets::get(app, KEPT))? {
        return Ok(found);
    }
    let mut random = [0_u8; 16];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let made = Installation { host: oauth::host_id(&random), ..Installation::default() };
    keep(app, &made)?;
    Ok(made)
}
fn keep(app: &AppHandle, installation: &Installation) -> Result<(), String> {
    let text = serde_json::to_vec(installation).map_err(|error| error.to_string())?;
    if let Ok(words) = std::str::from_utf8(&text) {
        let _ = crate::secrets::set(app, KEPT, words);
    }
    std::fs::write(installation_file(app)?, text).map_err(|error| error.to_string())
}
fn filed(name: &str) -> Result<String, String> {
    let made = name.len() == 36 && name.bytes().all(|one| one.is_ascii_hexdigit() || one == b'-');
    if made || name == EARLIER {
        Ok(format!("chatgpt.{name}"))
    } else {
        Err("that is not a sign-in".to_owned())
    }
}
fn login_in(
    text: String,
    earlier: impl FnOnce() -> Result<Installation, String>,
) -> Result<Option<Login>, String> {
    if let Some(login) = read_in(text.as_bytes()) {
        return Ok(Some(login));
    }
    let Installation { client, email, .. } = earlier()?;
    Ok(client.map(|client| Login { refresh: Some(text), client, email }))
}
fn login(app: &AppHandle, name: &str) -> Result<Option<Login>, String> {
    match crate::secrets::get(app, &filed(name)?)? {
        Some(text) => login_in(text, || installation(app)),
        None => Ok(None),
    }
}
fn keep_login(app: &AppHandle, name: &str, login: &Login) -> Result<(), String> {
    let text = serde_json::to_string(login).map_err(|error| error.to_string())?;
    crate::secrets::set(app, &filed(name)?, &text)?;
    let _ = earlier_gone(app, name);
    Ok(())
}
fn earlier_gone(app: &AppHandle, name: &str) -> Result<(), String> {
    if name != EARLIER {
        return Ok(());
    }
    let Installation { host, client, email } = installation(app)?;
    if client.is_none() && email.is_none() {
        return Ok(());
    }
    keep(app, &Installation { host, ..Installation::default() })
}
fn client() -> Result<reqwest::Client, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| error.to_string())
}
async fn tokens(form: &[(&str, &str)]) -> Result<Tokens, String> {
    let answer = client()?
        .post(oauth::TOKEN)
        .header("content-type", "application/x-www-form-urlencoded")
        .body(oauth::form(form))
        .send()
        .await
        .map_err(|error| format!("could not reach OpenAI: {error}"))?;
    let status = answer.status();
    let body = answer.bytes().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        let code = oauth::token_error(&body).unwrap_or_else(|| status.as_u16().to_string());
        return Err(if oauth::grant_gone(&code) { "signed out".to_owned() } else { code });
    }
    serde_json::from_slice(&body).map_err(|error| error.to_string())
}
fn wait_for_callback(
    listener: &TcpListener,
    state: &str,
    stop: &AtomicBool,
) -> Result<(String, Option<String>), String> {
    listener.set_nonblocking(true).map_err(|error| error.to_string())?;
    let started = Instant::now();
    while started.elapsed() < SIGNING_IN {
        if stop.load(Ordering::SeqCst) {
            return Err("stopped".to_owned());
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(result) = answer_callback(stream, state) {
                    return result;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("timed out".to_owned())
}
fn answer_callback(
    mut stream: TcpStream,
    state: &str,
) -> Option<Result<(String, Option<String>), String>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).ok()?;
    let (status, words, result) = match oauth::callback(&line, state) {
        Callback::Code { code, client } => (
            "200 OK",
            "Orden is signed in to ChatGPT. This tab can be closed.",
            Some(Ok((code, client))),
        ),
        Callback::Refused(why) => ("200 OK", "Orden was not signed in to ChatGPT.", Some(Err(why))),
        Callback::Other => ("404 Not Found", "", None),
    };
    let page = format!(
        "<!doctype html><meta charset=utf-8><title>Orden</title>\
         <p style=\"font:16px system-ui;margin:3em;text-align:center\">{words}</p>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{page}",
        page.len()
    );
    result
}
#[tauri::command]
pub async fn chatgpt_sign_in(webview: Webview, name: String) -> Result<Account, String> {
    owner(&webview)?;
    let app = webview.app_handle().clone();
    let state = app.state::<ChatGpt>();
    let known = login(&app, &name)?.map(|found| found.client);
    let stop = Arc::new(AtomicBool::new(false));
    let earlier = state.signing.held().replace(Arc::clone(&stop));
    if let Some(earlier) = earlier {
        earlier.store(true, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    let host = installation(&app)?.host;
    let mut random = [0_u8; 96];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let attempt = Attempt::from_random(&random);
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, PORT)))
        .or_else(|_| TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))))
        .map_err(|error| error.to_string())?;
    let port = listener.local_addr().map_err(|error| error.to_string())?.port();
    let url = oauth::authorize_url(&attempt, port, &host, known.as_deref());
    orden_base::lane::off_the_runtime(move || orden_base::outside::open(url))
        .await
        .map_err(|error| error.to_string())?;
    let expected = attempt.state.clone();
    let waiting = Arc::clone(&stop);
    let (code, issued) = tauri::async_runtime::spawn_blocking(move || {
        wait_for_callback(&listener, &expected, &waiting)
    })
    .await
    .map_err(|error| error.to_string())??;
    let client = issued.or(known).ok_or_else(|| "OpenAI issued no client".to_owned())?;
    let redirect = oauth::redirect(port);
    let got = tokens(&[
        ("grant_type", "authorization_code"),
        ("client_id", &client),
        ("code", &code),
        ("code_verifier", &attempt.verifier),
        ("redirect_uri", &redirect),
        ("resource", oauth::RESOURCE),
    ])
    .await?;
    let refresh =
        got.refresh_token.clone().ok_or_else(|| "OpenAI sent no refresh token".to_owned())?;
    let email = got.id_token.as_deref().and_then(oauth::email_in);
    let login = Login { refresh: Some(refresh), client, email: email.clone() };
    *state.made.held() = Some((name, login, fresh(&got)));
    Ok(Account { email })
}
#[tauri::command]
pub async fn chatgpt_keep(webview: Webview, name: String) -> Result<(), String> {
    owner(&webview)?;
    let app = webview.app_handle().clone();
    let state = app.state::<ChatGpt>();
    let mut access = state.access.lock().await;
    let made = state.made.held().take_if(|(its, ..)| *its == name);
    let (_, made, token) = made.ok_or_else(|| "stopped".to_owned())?;
    let before = login(&app, &name)?;
    keep_login(&app, &name, &made)?;
    access.insert(name, token);
    ended(before);
    Ok(())
}
fn ended(login: Option<Login>) {
    if let Some(Login { refresh: Some(refresh), client, .. }) = login {
        tauri::async_runtime::spawn(async move { revoke(&refresh, &client).await });
    }
}
fn fresh(got: &Tokens) -> Access {
    let lasts = Duration::from_secs(got.expires_in.unwrap_or(3600)).saturating_sub(EARLY);
    (got.access_token.clone(), Instant::now() + lasts)
}
#[tauri::command(async)]
pub fn chatgpt_account(webview: Webview, name: String) -> Result<Option<Account>, String> {
    owner(&webview)?;
    let found = login(webview.app_handle(), &name)?.filter(|found| found.refresh.is_some());
    Ok(found.map(|found| Account { email: found.email }))
}
#[tauri::command]
pub async fn chatgpt_token(webview: Webview, name: String) -> Result<String, String> {
    owner(&webview)?;
    let app = webview.app_handle().clone();
    let state = app.state::<ChatGpt>();
    let mut access = state.access.lock().await;
    if let Some((token, until)) = access.get(&name) {
        if Instant::now() < *until {
            return Ok(token.clone());
        }
    }
    let mut found = login(&app, &name)?.ok_or_else(|| "signed out".to_owned())?;
    let refresh = found.refresh.take().ok_or_else(|| "signed out".to_owned())?;
    let got = tokens(&[
        ("grant_type", "refresh_token"),
        ("client_id", &found.client),
        ("refresh_token", &refresh),
        ("resource", oauth::RESOURCE),
    ])
    .await;
    if got.as_ref().is_err_and(|error| error == "signed out") {
        let _ = keep_login(&app, &name, &found);
    }
    let got = got?;
    if got.refresh_token.is_some() {
        found.refresh.clone_from(&got.refresh_token);
        keep_login(&app, &name, &found)?;
    }
    let (token, until) = fresh(&got);
    access.insert(name, (token.clone(), until));
    Ok(token)
}
#[tauri::command]
pub async fn chatgpt_sign_out(webview: Webview, name: String) -> Result<(), String> {
    owner(&webview)?;
    let app = webview.app_handle().clone();
    let state = app.state::<ChatGpt>();
    let mut access = state.access.lock().await;
    let found = login(&app, &name)?;
    crate::secrets::delete_with_copies(&app, &filed(&name)?)?;
    access.remove(&name);
    ended(found);
    earlier_gone(&app, &name)
}
async fn revoke(refresh: &str, client_id: &str) -> Result<(), String> {
    let http = client()?;
    let configuration: serde_json::Value = serde_json::from_slice(
        &http
            .get(oauth::CONFIGURATION)
            .send()
            .await
            .map_err(|error| error.to_string())?
            .bytes()
            .await
            .map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())?;
    let endpoint = configuration
        .get("revocation_endpoint")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "no revocation endpoint".to_owned())?;
    http.post(endpoint)
        .header("content-type", "application/x-www-form-urlencoded")
        .body(oauth::form(&[
            ("token", refresh),
            ("token_type_hint", "refresh_token"),
            ("client_id", client_id),
        ]))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::{filed, known, login_in, Installation, Login};

    #[test]
    fn a_sign_in_is_filed_only_under_a_name_made_for_it_or_the_one_there_was_before() {
        let made = "0b9f2c1e-7a53-4c1d-9e0f-5a6b7c8d9e0f";
        assert_eq!(filed(made), Ok(format!("chatgpt.{made}")));
        assert_eq!(filed("refresh").as_deref(), Ok("chatgpt.refresh"));
        for bad in ["", "installation", "chatgpt", "../refresh", &made.replace('0', "x")] {
            assert!(filed(bad).is_err(), "{bad:?}");
        }
    }
    #[test]
    fn a_sign_in_carries_its_own_client_and_email_and_an_earlier_one_takes_them_from_beside_it() {
        let login = |email: &str| Login {
            refresh: Some("rt".to_owned()),
            client: "app".to_owned(),
            email: Some(email.to_owned()),
        };
        let beside = || {
            let (client, email) = (Some("app".to_owned()), Some("beside@example.com".to_owned()));
            Ok(Installation { host: "h".to_owned(), client, email })
        };
        let text = serde_json::to_string(&login("own@example.com")).unwrap();
        assert_eq!(login_in(text, beside), Ok(Some(login("own@example.com"))));
        assert_eq!(login_in("rt".to_owned(), beside), Ok(Some(login("beside@example.com"))));
        assert_eq!(login_in("rt".to_owned(), || Ok(Installation::default())), Ok(None));
    }
    #[test]
    fn secrets_that_cannot_be_read_are_never_taken_for_an_account_that_is_not_there() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("chatgpt.json");
        assert!(known(&file, || Ok(None)).unwrap().is_none());
        assert_eq!(known(&file, || Err("locked".to_owned())).err().as_deref(), Some("locked"));
        std::fs::write(&file, "{").unwrap();
        assert!(known(&file, || Err("locked".to_owned())).is_err());
        let found = known(&file, || Ok(Some(r#"{"host":"h"}"#.to_owned()))).unwrap().unwrap();
        assert_eq!(found.host, "h");
        assert_eq!(known(&file, || Err("locked".to_owned())).unwrap().unwrap().host, "h");
    }
}
