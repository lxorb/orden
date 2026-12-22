use std::path::PathBuf;

use serde_json::Value;
use tauri::webview::{PlatformWebview, WebviewBuilder};
use tauri::{AppHandle, Runtime, Webview};

use orden_base::paths::{config_dir, made};
use orden_base::Held as _;
use orden_web_engine::{NativeWindow, StoreName};

pub use orden_web_engine::internal;

pub const ROOT: &str = orden_web_engine::ROOT;
const STORE_PROFILE: &str = orden_web_engine::STORE_PROFILE;
pub type Heard = Box<dyn Fn(&str, Option<&str>, &Value) + Send + Sync>;
pub type Call =
    fn(&Webview, Option<&str>, &str, &Value, std::time::Duration) -> Result<Value, String>;
pub type Tell = fn(&Webview, Option<&str>, Vec<(&'static str, Value)>);
pub type Zooms = Box<dyn Fn(crate::web_page::Step) + Send + Sync>;
pub type Menus = Box<dyn Fn(serde_json::Value) -> bool + Send + Sync>;
pub type Dialogs = Box<dyn Fn(serde_json::Value) -> bool + Send + Sync>;
pub type Permissions = Box<dyn Fn(serde_json::Value) -> bool + Send + Sync>;
pub type Fails = Box<dyn Fn(&str, i32) + Send + Sync>;
pub type Page = WebviewBuilder<orden_base::Engine>;
pub type ChromePage = Box<dyn Fn(&str, std::time::Duration) -> Option<Value> + Send>;
pub type Entries = (Vec<String>, usize);
pub struct Engine {
    pub page_id: fn(&PlatformWebview) -> Option<NativeWindow>,
    pub call: Call,
    pub tell: Tell,
    pub hear: fn(&Webview, Heard) -> Result<(), String>,
    pub let_go_of: fn(&str),
    pub mute: fn(&Webview, bool) -> Result<(), String>,
    pub wear: fn(&PlatformWebview, crate::page_scheme::Scheme),
    pub served: fn(&PlatformWebview) -> Option<crate::web_certificate::Served>,
    pub zooms: fn(Page, Zooms) -> Page,
    pub menus: fn(Page, Menus) -> Page,
    pub menu_pick: fn(u64, Option<i32>) -> bool,
    pub dialogs: fn(Page, Dialogs) -> Page,
    pub dialog_answer: fn(u64, bool, Option<String>) -> bool,
    pub permissions: fn(Page, Permissions) -> Page,
    pub permission_answer: fn(u64, bool) -> bool,
    pub fails: fn(Page, Fails) -> Page,
    pub chrome_page: fn(&PlatformWebview, &str, &str) -> Option<ChromePage>,
    pub pick_folder: fn(&str, Option<&std::path::Path>),
    pub history: fn(&PlatformWebview) -> Option<Entries>,
}
static ENGINE: std::sync::OnceLock<Engine> = std::sync::OnceLock::new();
pub fn hand(engine: Engine) {
    let _ = ENGINE.set(engine);
}
pub fn menus(page: Page, menus: Menus) -> Page {
    match engine() {
        Ok(engine) => (engine.menus)(page, menus),
        Err(_) => page,
    }
}
pub fn dialogs(page: Page, dialogs: Dialogs) -> Page {
    match engine() {
        Ok(engine) => (engine.dialogs)(page, dialogs),
        Err(_) => page,
    }
}
pub fn permissions(page: Page, permissions: Permissions) -> Page {
    match engine() {
        Ok(engine) => (engine.permissions)(page, permissions),
        Err(_) => page,
    }
}
pub fn chrome_page(
    beside: &Webview,
    label: &str,
    address: &str,
    patience: std::time::Duration,
) -> Option<ChromePage> {
    let open = engine().ok()?.chrome_page;
    let (label, address) = (label.to_owned(), address.to_owned());
    let (made, waiting) = std::sync::mpsc::sync_channel(1);
    let then = move |platform: PlatformWebview| {
        once_built(move || {
            let page = one_at_a_time(|| Ok(open(&platform, &label, &address)));
            let _ = made.try_send(page.ok().flatten());
        });
    };
    handed_out(|f| beside.with_webview(f), then).ok()?;
    waiting.recv_timeout(patience).ok().flatten()
}
pub fn pick_folder(label: &str, folder: Option<&std::path::Path>) -> Result<(), String> {
    (engine()?.pick_folder)(label, folder);
    Ok(())
}
pub fn history(platform: &PlatformWebview) -> Option<Entries> {
    (engine().ok()?.history)(platform)
}
pub fn engine() -> Result<&'static Engine, String> {
    ENGINE.get().ok_or_else(|| "the engine has not started".to_owned())
}
pub fn fails(page: Page, fails: Fails) -> Page {
    match engine() {
        Ok(engine) => (engine.fails)(page, fails),
        Err(_) => page,
    }
}
pub fn zooms(page: Page, zooms: Zooms) -> Page {
    match engine() {
        Ok(engine) => (engine.zooms)(page, zooms),
        Err(_) => page,
    }
}
pub mod devtools {
    use std::time::Duration;

    use serde_json::Value;
    use tauri::Webview;

    pub fn call(
        view: &Webview,
        session: Option<&str>,
        method: &str,
        params: &Value,
        patience: Duration,
    ) -> Result<Value, String> {
        (super::engine()?.call)(view, session, method, params, patience)
    }
    pub fn tell(view: &Webview, session: Option<&str>, said: Vec<(&'static str, Value)>) {
        if let Ok(engine) = super::engine() {
            (engine.tell)(view, session, said);
        }
    }
    pub fn hear(
        view: &Webview,
        heard: impl Fn(&str, Option<&str>, &Value) + Send + Sync + 'static,
    ) -> Result<(), String> {
        (super::engine()?.hear)(view, Box::new(heard))
    }
    pub fn let_go_of(label: &str) {
        if let Ok(engine) = super::engine() {
            (engine.let_go_of)(label);
        }
    }
}
pub fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = config_dir(app)?.join(ROOT);
    made(&dir)?;
    Ok(dir)
}
const PAGES_WAIT: std::time::Duration = std::time::Duration::from_secs(8);
pub async fn web_store<R: Runtime>(
    builder: WebviewBuilder<R>,
    app: &AppHandle,
    data: &WebData,
) -> Result<WebviewBuilder<R>, String> {
    let mut pages = opened(data);
    if pages.has_changed().is_ok() {
        let began = std::time::Instant::now();
        let let_go = tokio::time::timeout(PAGES_WAIT, pages.changed()).await.is_ok();
        let said = format!(
            "web data {}: a page waited {:?} for its extensions, let go: {let_go}",
            data.store().unwrap_or("global"),
            began.elapsed()
        );
        orden_base::logs::say(app, if let_go { "info" } else { "warn" }, &said);
    }
    own_page_in(builder, app, data)
}
pub fn own_page_in<R: Runtime>(
    builder: WebviewBuilder<R>,
    app: &AppHandle,
    data: &WebData,
) -> Result<WebviewBuilder<R>, String> {
    Ok(builder.data_directory(profile(app, data)?))
}
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct WebData(Option<StoreName>);
impl WebData {
    pub const GLOBAL: Self = Self(None);
    pub fn named(store: Option<&str>) -> Result<Self, String> {
        StoreName::parse(store).map(Self).map_err(|refused| refused.message)
    }
    #[must_use]
    pub fn store(&self) -> Option<&str> {
        self.0.as_ref().map(StoreName::as_str)
    }
}
type Pages = tokio::sync::watch::Receiver<()>;
pub type PagesHeld = tokio::sync::watch::Sender<()>;
pub enum Missed {
    TooEarly,
    Failed,
}
static OPENED: std::sync::Mutex<std::collections::BTreeMap<WebData, Result<Pages, Missed>>> =
    std::sync::Mutex::new(std::collections::BTreeMap::new());
type Opens = Box<dyn Fn(&WebData, Option<PagesHeld>) -> Result<(), Missed> + Send + Sync>;
static OPENS: std::sync::OnceLock<Opens> = std::sync::OnceLock::new();
pub fn when_a_web_data_opens(
    each: impl Fn(&WebData, Option<PagesHeld>) -> Result<(), Missed> + Send + Sync + 'static,
) {
    let _ = OPENS.set(Box::new(each));
}
pub fn opened(data: &WebData) -> Pages {
    let mut all = OPENED.held();
    let failed = match all.get(data) {
        Some(Ok(pages)) => return pages.clone(),
        missed => matches!(missed, Some(Err(Missed::Failed))),
    };
    let (held, pages) = tokio::sync::watch::channel(());
    let held = (!failed).then_some(held);
    all.insert(data.clone(), Ok(pages.clone()));
    let data = data.clone();
    std::thread::spawn(move || {
        if let Some(Err(missed)) = OPENS.get().map(|each| each(&data, held)) {
            OPENED.held().insert(data, Err(missed));
        }
    });
    pages
}
pub fn web_data_open() -> Vec<WebData> {
    let open = OPENED.held();
    let others = open.keys().filter(|one| **one != WebData::GLOBAL).cloned();
    std::iter::once(WebData::GLOBAL).chain(others).collect()
}
pub fn profile(app: &AppHandle, data: &WebData) -> Result<PathBuf, String> {
    let dir = folder_of(root(app)?, data);
    made(&dir)?;
    Ok(dir)
}
fn folder_of(root: PathBuf, data: &WebData) -> PathBuf {
    match data.store() {
        None => root,
        Some(name) => root.join(format!("{STORE_PROFILE}{name}")),
    }
}
pub fn profile_of_an_agent_s_page(app: &AppHandle, store: Option<&str>) -> Result<PathBuf, String> {
    let name =
        store.filter(|name| an_agent_s(name)).ok_or("that is not a store a web tab can be in")?;
    let dir = root(app)?.join(format!("{STORE_PROFILE}{name}"));
    made(&dir)?;
    Ok(dir)
}
fn an_agent_s(name: &str) -> bool {
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_');
    name.starts_with("agent_") && name.bytes().all(plain)
}
pub fn add_child<R: Runtime>(
    window: &tauri::Window<R>,
    builder: WebviewBuilder<R>,
    position: impl Into<tauri::Position>,
    size: impl Into<tauri::Size>,
) -> tauri::Result<tauri::Webview<R>> {
    one_at_a_time(|| window.add_child(builder.position(position).size(size)))
}
pub fn one_at_a_time<T>(build: impl FnOnce() -> tauri::Result<T>) -> tauri::Result<T> {
    orden_web_engine::one_at_a_time(|| tauri::Error::FailedToReceiveMessage, build)
}
pub use orden_web_engine::{handed_out, once_built};

macro_rules! with_platform {
    ($page:expr, $then:expr) => {
        $crate::engine::handed_out(|f| $page.with_webview(f), $then)
    };
}
pub(crate) use with_platform;

#[cfg(test)]
mod tests {
    #[test]
    fn a_web_data_a_page_was_opened_in_is_listed_once_after_the_global_one() {
        let note = Some("note_00aa11bb22cc33dd");
        for store in [None, note, note] {
            super::opened(&super::WebData::named(store).expect("a name"));
        }
        let open = super::web_data_open();
        assert_eq!(open[0], super::WebData::GLOBAL);
        assert!(open[1..].iter().all(|one| *one != super::WebData::GLOBAL));
        assert_eq!(open.iter().filter(|one| one.store() == note).count(), 1);
    }
    #[test]
    fn a_page_waits_until_its_web_data_lets_pages_go_but_not_again_where_that_failed() {
        use std::sync::mpsc::channel;
        use std::time::Duration;

        use super::Missed;

        const PATIENCE: Duration = Duration::from_secs(10);
        let web_data = |name: &str| super::WebData::named(Some(name)).expect("a name");
        let (slow, unreached, early) = (
            web_data("note_a1a1a1a1a1a1a1a1"),
            web_data("note_b2b2b2b2b2b2b2b2"),
            web_data("note_c3c3c3c3c3c3c3c3"),
        );
        let (ready, waits) = channel::<()>();
        let (answers, answered) = channel::<bool>();
        let waits = std::sync::Mutex::new(waits);
        let of = (slow.clone(), unreached.clone(), early.clone());
        super::when_a_web_data_opens(move |data, held| {
            if *data == of.0 {
                let _ = waits.lock().expect("the only one").recv_timeout(PATIENCE);
            }
            let missed = match data {
                one if *one == of.1 => Missed::Failed,
                one if *one == of.2 => Missed::TooEarly,
                _ => return Ok(()),
            };
            let _ = answers.send(held.is_some());
            Err(missed)
        });
        let mut first = super::opened(&slow);
        assert!(first.has_changed().is_ok() && super::opened(&slow).has_changed().is_ok());
        ready.send(()).expect("still waiting");
        let let_go = tauri::async_runtime::block_on(async {
            tokio::time::timeout(PATIENCE, first.changed()).await
        });
        assert!(let_go.is_ok() && super::opened(&slow).has_changed().is_err());
        for (data, waits_again) in [(&unreached, false), (&early, true)] {
            super::opened(data);
            assert_eq!(answered.recv_timeout(PATIENCE), Ok(true));
            let again = (0..1000).find_map(|_| {
                super::opened(data);
                answered.recv_timeout(PATIENCE / 1000).ok()
            });
            assert_eq!(again, Some(waits_again));
            assert!(super::web_data_open().contains(data));
        }
    }
    #[test]
    fn every_page_put_in_a_web_data_waits_for_it_but_the_page_that_readies_it() {
        let source = include_str!("engine.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("pub async fn web_store<").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        let waits = body.find("timeout(PAGES_WAIT, pages.changed())").expect("a bounded wait");
        assert!(waits < body.find("own_page_in(").expect("the page"), "{body}");
        assert_eq!(code.matches(".data_directory(").count(), 1);
    }
    #[test]
    fn no_store_s_name_reaches_the_profile_orden_s_own_window_has() {
        let root = std::path::PathBuf::from("engine");
        let own = orden_web_engine::APP_PROFILE;
        let app = root.join(own);
        assert_ne!(super::folder_of(root.clone(), &super::WebData::GLOBAL), app);
        assert_eq!(super::WebData::named(Some("")), Ok(super::WebData::GLOBAL));
        for name in [own, "../app", "x/../app", "note_x/../app", "agent_x/../app"] {
            assert!(super::WebData::named(Some(name)).is_err(), "{name}");
            assert!(!super::an_agent_s(name), "{name}");
        }
        for name in ["agent_7f3a", "agent__twin", "agent__twin_site_0_ethz.ch"] {
            assert!(super::an_agent_s(name), "{name}");
        }
    }
    #[test]
    fn a_page_asked_for_while_another_is_built_waits_for_it_and_never_builds_inside_it() {
        use std::cell::RefCell;
        use std::rc::Rc;

        let order = Rc::new(RefCell::new(Vec::new()));
        let seen = Rc::clone(&order);
        let built = super::one_at_a_time(|| {
            seen.borrow_mut().push("outer begins");
            let inner = Rc::clone(&seen);
            super::once_built(move || {
                let nested = super::one_at_a_time(|| {
                    inner.borrow_mut().push("waited");
                    Ok(())
                });
                assert!(nested.is_ok());
            });
            assert!(super::one_at_a_time(|| Ok(())).is_err());
            seen.borrow_mut().push("outer ends");
            Ok(7)
        });
        assert_eq!(built.ok(), Some(7));
        assert_eq!(*order.borrow(), ["outer begins", "outer ends", "waited"]);
        let now = Rc::new(RefCell::new(false));
        let ran = Rc::clone(&now);
        super::once_built(move || *ran.borrow_mut() = true);
        assert!(*now.borrow());
    }
}
