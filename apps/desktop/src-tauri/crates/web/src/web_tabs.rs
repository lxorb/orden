use orden_base::Held as _;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Url, Webview, WebviewBuilder,
    WebviewUrl,
};

use crate::engine::WebData;

const LABEL: &str = "web-";
const OWN: &str = "own-";
const PRIVATE: &str = "private";
const GLOBAL: &str = "global";
static STANDING: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());
fn page_label_of(tab: &str, data: &WebData, private: bool) -> String {
    let home = if private { PRIVATE } else { data.store().unwrap_or(GLOBAL) };
    format!("{LABEL}{tab}/{}", home.replace('.', ":"))
}
pub fn data_of(label: &str) -> Result<WebData, String> {
    match label.rsplit_once('/') {
        Some((_, PRIVATE | GLOBAL)) => Ok(WebData::GLOBAL),
        Some((_, store)) => WebData::named(Some(&store.replace(':', "."))),
        None => Err("that is not a tab's page".to_string()),
    }
}
fn stand(tab: &str, label: &str) {
    let before = STANDING.held().insert(tab.to_string(), label.to_string());
    if before.is_some_and(|before| before != label) {
        crate::web_steady::forget(tab);
        crate::web_pass::forget(tab);
    }
}
pub fn label_of(tab: &str) -> Option<String> {
    STANDING.held().get(tab).cloned()
}
pub fn tab_of(label: &str) -> Option<String> {
    let tab = opened_for(label)?;
    (label_of(tab)? == label).then(|| tab.to_string())
}
pub fn opened_for(label: &str) -> Option<&str> {
    Some(label.strip_prefix(LABEL)?.rsplit_once('/')?.0)
}
pub fn is_page(label: &str) -> bool {
    label.starts_with(LABEL)
}
pub fn is_private(label: &str) -> bool {
    is_page(label) && label.rsplit_once('/').is_some_and(|(_, home)| home == PRIVATE)
}
pub fn own_page(kind: &str) -> String {
    static MADE: AtomicU64 = AtomicU64::new(0);
    format!("{OWN}{kind}-{}", MADE.fetch_add(1, Ordering::Relaxed))
}
const CHOSEN: &str = "orden://web-chosen";
pub fn page_chosen(app: &AppHandle, window: &str, page: &str) {
    if let Some(tab) = tab_of(page) {
        let _ = app.emit_to(window, CHOSEN, serde_json::json!({ "tab": tab }));
    }
}
const MOVED: &str = "orden://web-tab";
const OPENED: &str = "orden://web-open";
const BLOCKED: &str = "orden://web-blocked";
const LONGEST_PAGE: usize = 4_000_000;
const BLANK: &str = "about:blank";
const PLACE: &str = r"(function () {
  var want = __PLACE__
  if (!want || window.top !== window) return

  function put() {
    try {
      if (location.href !== want.url) return
      window.scrollTo(want.x, want.y)
    } catch (error) {
      // A page that will not be scrolled is a page that opens at the top.
    }
  }

  if (document.readyState !== 'loading') put()
  else document.addEventListener('DOMContentLoaded', put, { once: true })
  window.addEventListener('load', function () {
    put()
    setTimeout(put, 400)
  }, { once: true })
})()";
const LOOKED: &str = r"(function () {
  try {
    var edited = Array.prototype.some.call(document.querySelectorAll('input, textarea'), function (one) {
      return /^(text|search|email|url|tel|password|number|textarea)$/.test(one.type) && one.value !== one.defaultValue
    })
    return { url: location.href, x: window.scrollX || 0, y: window.scrollY || 0, edited: edited }
  } catch (error) {
    return { url: '', x: 0, y: 0, edited: false }
  }
})()";
const READER: &str = include_str!("web_tabs/reader.js");
#[cfg(any(windows, test))]
const BARS: &str = include_str!("web_bars.js");
#[cfg(any(windows, test))]
fn bars() -> &'static str {
    BARS.trim().trim_start_matches(';')
}
struct Kept {
    urls: Vec<String>,
    at: usize,
}
#[derive(Debug, Default, PartialEq)]
struct Steps {
    urls: Vec<String>,
    at: usize,
    kept: bool,
}
impl Steps {
    fn back(&self) -> bool {
        self.at > 0
    }
    fn forward(&self) -> bool {
        self.at + 1 < self.urls.len()
    }
    fn to(&self, by: isize) -> Option<usize> {
        self.at.checked_add_signed(by).filter(|there| *there < self.urls.len())
    }
}
fn seed(url: &str) -> bool {
    url.is_empty() || url == BLANK || crate::engine::internal(url)
}
fn steps_of(engine: Option<crate::engine::Entries>, kept: Option<&Kept>) -> Steps {
    let (mut urls, at) = engine.unwrap_or_default();
    let seeds = urls.iter().take_while(|one| seed(one)).count();
    urls.drain(..seeds);
    match kept {
        Some(kept) if urls.len() <= 1 => Steps { urls: kept.urls.clone(), at: kept.at, kept: true },
        _ => {
            let at = at.saturating_sub(seeds).min(urls.len().saturating_sub(1));
            Steps { urls, at, kept: false }
        }
    }
}
pub fn managed(builder: tauri::Builder<orden_base::Engine>) -> tauri::Builder<orden_base::Engine> {
    let builder = builder.on_window_event(crate::web_cookies::leaving);
    builder.on_window_event(crate::web_follow::heard).manage(WebTabs::default())
}
struct Onward<T> {
    tabs: HashMap<String, Option<T>>,
}
impl<T> Default for Onward<T> {
    fn default() -> Self {
        Self { tabs: HashMap::new() }
    }
}
impl<T> Onward<T> {
    fn waits(&mut self, tab: &str, first: T) {
        self.tabs.insert(tab.to_string(), Some(first));
    }
    fn asked(&mut self, tab: &str, url: T) -> Option<T> {
        match self.tabs.get_mut(tab) {
            Some(next) => {
                *next = Some(url);
                None
            }
            None => Some(url),
        }
    }
    fn next(&mut self, tab: &str) -> Option<T> {
        let next = self.tabs.get_mut(tab)?.take();
        if next.is_none() {
            self.tabs.remove(tab);
        }
        next
    }
}
static ONWARD: std::sync::LazyLock<Mutex<Onward<Url>>> = std::sync::LazyLock::new(Mutex::default);
struct GoingOn {
    view: Webview,
}
impl Drop for GoingOn {
    fn drop(&mut self) {
        loop {
            let next = ONWARD.held().next(self.view.label());
            let Some(url) = next else {
                return;
            };
            let _ = self.view.navigate(url);
        }
    }
}
#[derive(Default)]
pub struct WebTabs {
    kept: Mutex<HashMap<String, Kept>>,
    opening: Mutex<HashSet<String>>,
}
struct Claim<'a> {
    tabs: &'a WebTabs,
    tab: &'a str,
}
impl Drop for Claim<'_> {
    fn drop(&mut self) {
        self.tabs.built(self.tab);
    }
}
impl WebTabs {
    fn claim(&self, tab: &str) -> bool {
        self.opening.held().insert(tab.to_string())
    }
    fn claimed<'a>(&'a self, tab: &'a str) -> Option<Claim<'a>> {
        self.claim(tab).then(|| Claim { tabs: self, tab })
    }
    fn built(&self, tab: &str) {
        self.opening.held().remove(tab);
    }
    fn restore(&self, tab: &str, urls: Vec<String>, at: usize) {
        let mut kept = self.kept.held();
        if urls.len() < 2 {
            kept.remove(tab);
        } else {
            let at = at.min(urls.len() - 1);
            kept.insert(tab.to_string(), Kept { urls, at });
        }
    }
    fn steps(&self, tab: &str, engine: Option<crate::engine::Entries>) -> Steps {
        let mut kept = self.kept.held();
        let steps = steps_of(engine, kept.get(tab));
        if !steps.kept {
            kept.remove(tab);
        }
        steps
    }
    fn stepped(&self, tab: &str, at: usize) {
        if let Some(one) = self.kept.held().get_mut(tab) {
            one.at = at;
        }
    }
    fn forget(&self, tab: &str) {
        self.kept.held().remove(tab);
    }
}
fn engine_history_now(view: &Webview) -> Option<crate::engine::Entries> {
    let (sending, said) = std::sync::mpsc::channel();
    view.with_webview(move |platform| {
        let _ = sending.send(crate::engine::history(&platform));
    })
    .ok()?;
    said.recv_timeout(std::time::Duration::from_secs(2)).ok().flatten()
}
async fn engine_history(view: &Webview) -> Option<crate::engine::Entries> {
    let view = view.clone();
    tauri::async_runtime::spawn_blocking(move || engine_history_now(&view)).await.ok().flatten()
}
struct Telling {
    app: AppHandle,
    view: Webview,
    url: String,
    title: Option<String>,
    loading: bool,
}
fn in_order(telling: Telling) {
    static TELLING: std::sync::OnceLock<Mutex<std::sync::mpsc::Sender<Telling>>> =
        std::sync::OnceLock::new();
    let sender = TELLING.get_or_init(|| {
        let (sender, told) = std::sync::mpsc::channel::<Telling>();
        let _ = std::thread::Builder::new().name("web steps".into()).spawn(move || {
            for one in told {
                tell(one);
            }
        });
        Mutex::new(sender)
    });
    let _ = sender.held().send(telling);
}
fn tell(told: Telling) {
    let Telling { app, view, url, title, loading } = told;
    if app.get_webview(view.label()).is_none() {
        return;
    }
    let engine = engine_history_now(&view);
    let Some(tab) = tab_of(view.label()) else {
        return;
    };
    let steps = app.try_state::<WebTabs>().map(|tabs| tabs.steps(&tab, engine)).unwrap_or_default();
    let payload = Moved {
        tab: tab.clone(),
        url,
        title: title.unwrap_or_default(),
        back: steps.back(),
        forward: steps.forward(),
        loading,
    };
    let Ok(payload) = serde_json::to_value(payload) else {
        return;
    };
    crate::web_steady::say(&app, view.window().label(), MOVED, &tab, loading, payload);
}
#[derive(Deserialize)]
pub struct Pane {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
#[derive(Clone, Serialize)]
struct Moved {
    tab: String,
    url: String,
    title: String,
    back: bool,
    forward: bool,
    loading: bool,
}
#[derive(Clone, Serialize)]
struct Opening {
    tab: String,
    url: String,
    behind: bool,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Place {
    x: f64,
    y: f64,
}
#[derive(Deserialize)]
pub struct Revived {
    place: Option<Place>,
    trail: Vec<String>,
    at: usize,
}
#[derive(Deserialize)]
struct Looked {
    url: String,
    x: f64,
    y: f64,
    #[serde(default)]
    edited: bool,
}
#[derive(Serialize)]
pub struct Look {
    url: String,
    x: f64,
    y: f64,
    trail: Vec<String>,
    at: usize,
    edited: bool,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Clipped {
    url: String,
    title: String,
    html: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Back,
    Forward,
    Reload,
    Fresh,
    Stop,
}
pub use orden_web_engine::allowed;

pub fn tab_may_open(url: &Url) -> bool {
    orden_web_engine::tab_may_open(url, &crate::extension_ids::ours)
}
pub fn open_as_tab(app: &AppHandle, window: &str, tab: &str, url: &Url) {
    let payload = Opening { tab: tab.to_string(), url: url.to_string(), behind: false };
    let _ = app.emit_to(window, OPENED, payload);
}
pub fn opened_beside(app: &AppHandle, window: &str, tab: &str, url: &str, behind: bool) {
    let Some(address) = Url::parse(url).ok().as_ref().and_then(handed_over) else {
        return;
    };
    let payload = Opening { tab: tab.to_string(), url: address, behind };
    let _ = app.emit_to(window, OPENED, payload);
}
fn handed_over(url: &Url) -> Option<String> {
    tab_may_open(url).then(|| url.to_string())
}
pub use orden_web_engine::Becomes;

pub fn becomes(url: &Url, sized: bool) -> Becomes {
    orden_web_engine::becomes(url, sized, &crate::extension_ids::ours)
}
pub fn popup_blocked(app: &AppHandle, window: &str, tab: &str, url: &str) {
    let Some(address) = Url::parse(url).ok().as_ref().and_then(handed_over) else {
        return;
    };
    let payload = Opening { tab: tab.to_string(), url: address, behind: false };
    let _ = app.emit_to(window, BLOCKED, payload);
}
fn address(url: &str) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|error| format!("that is not an address: {error}"))?;
    if tab_may_open(&parsed) || orden_web_engine::local_page(&parsed) {
        Ok(parsed)
    } else {
        Err("a web tab only opens web pages and HTML files".into())
    }
}
pub fn reader(selection: bool) -> String {
    READER
        .replace("__SELECTION__", if selection { "yes" } else { "no" })
        .replace("__LONGEST__", &LONGEST_PAGE.to_string())
}
fn opening(place: Option<Place>, url: &str, pass: bool) -> String {
    let want = place.and_then(|one| {
        serde_json::to_string(&serde_json::json!({ "url": url, "x": one.x, "y": one.y })).ok()
    });
    let mut scripts = vec![
        crate::web_opens::script(),
        crate::web_swipe::script().to_string(),
        crate::web_pointer::script().to_string(),
        crate::web_painted::script().to_string(),
        crate::web_media::script().to_string(),
    ];
    #[cfg(windows)]
    scripts.push(bars().to_string());
    if pass {
        scripts.push(crate::web_pass::script().to_string());
    }
    if let Some(one) = want {
        scripts.push(PLACE.replace("__PLACE__", &one));
    }
    scripts.iter().flat_map(|one| [one.as_str(), ";\n"]).collect()
}
fn page_built(
    window: &tauri::Window,
    builder: WebviewBuilder<orden_base::Engine>,
    pane: &Pane,
) -> Result<(), String> {
    let _doing = orden_crashes::stall::doing("web_open: building the page");
    let bounds = crate::web_follow::Bounds::from(pane);
    let scale = crate::page_scale::of(window).unwrap_or(1.0);
    let (left, top, width, height) = crate::web_follow::edges(bounds, scale);
    let view = crate::engine::add_child(
        window,
        builder,
        PhysicalPosition::new(left, top),
        PhysicalSize::new(width, height),
    )
    .map_err(|error| format!("that page could not be opened: {error}"))?;
    crate::page_style::worn(&view);
    crate::page_scheme::wear(&view);
    let zoom = crate::page_scale::web(1.0);
    if (zoom - 1.0).abs() > 0.01 {
        let _ = view.set_zoom(zoom);
    }
    crate::web_follow::put(&view, bounds, scale)
        .map_err(|error| format!("that page could not be placed: {error}"))?;
    Ok(())
}
pub fn warm(_app: &AppHandle) {}
#[derive(Debug, Default, Deserialize)]
pub struct Profile {
    store: Option<String>,
    #[serde(default)]
    private: bool,
    #[serde(default)]
    pass: bool,
}
impl Profile {
    fn checked(&self) -> Result<(WebData, bool), String> {
        if self.private {
            return Ok((WebData::GLOBAL, true));
        }
        Ok((WebData::named(self.store.as_deref())?, false))
    }
}
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn web_open(
    webview: Webview,
    tabs: tauri::State<'_, WebTabs>,
    tab: String,
    url: String,
    pane: Pane,
    revived: Revived,
    profile: Profile,
    ground: Option<String>,
) -> Result<crate::web_cut::Layering, String> {
    let address = address(&url)?;
    let (data, private) = profile.checked()?;
    let label = page_label_of(&tab, &data, private);
    let app = webview.app_handle().clone();
    if let Some(other) = label_of(&tab).filter(|other| *other != label) {
        let closing = app.clone();
        let _ = app.run_on_main_thread(move || close_page(&closing, &other));
    }
    if app.get_webview(&label).is_some() {
        if crate::downloads::revive(&app, &label) || crate::web_orphans::claim(&label) {
            stand(&tab, &label);
            return Ok(crate::web_cut::layering(&label));
        }
        return Err("that tab already has a page".into());
    }
    let Some(claim) = tabs.claimed(&tab) else {
        return Err("that tab is already opening a page".into());
    };
    stand(&tab, &label);
    tabs.restore(&tab, revived.trail, revived.at);
    let scripts = crate::page_style::with(opening(revived.place, &url, profile.pass));
    let (built_on, onward) = (
        Url::parse(BLANK).map_err(|error| format!("that page could not be opened: {error}"))?,
        Some((address, scripts)),
    );
    let starting = (app.clone(), label.clone());
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(built_on))
        .focused(orden_placement::placement::away().is_none())
        .on_navigation(move |to| {
            let going = tab_may_open(to) || orden_web_engine::local_page(to);
            if going {
                started(&starting.0, &starting.1);
            }
            going
        })
        .disable_drag_drop_handler();
    let builder = match crate::page_style::ground_for(webview.window().label(), ground.as_deref()) {
        Some(colour) => builder.background_color(colour),
        None => builder,
    };
    let builder = crate::engine::web_store(builder, &app, &data).await?;
    let builder = builder.incognito(private);
    let builder = windows_asked(builder, &app, &label, webview.window().label());
    let builder = crate::downloads::saving(builder, &app, &label, webview.window().label());
    let builder = reporting(builder, &app, &label, private);
    let builder = crate::web_menu::asking(builder, &app, &label, webview.window().label());
    let builder = crate::web_dialog::asking(builder, &app, &label, webview.window().label());
    let builder = crate::web_permission::asking(builder, &app, &label, webview.window().label());
    let stepping = (app.clone(), label.clone());
    let builder = crate::engine::zooms(
        builder,
        Box::new(move |step| crate::web_page::stepped(&stepping.0, &stepping.1, step)),
    );
    let window = webview.window();
    let (sending, mut waiting) = tauri::async_runtime::channel::<Result<(), String>>(1);
    let posted = app.run_on_main_thread(move || {
        let _ = sending.try_send(page_built(&window, builder, &pane));
    });
    let made = match posted {
        Err(error) => Err(format!("that page could not be opened: {error}")),
        Ok(()) => {
            waiting.recv().await.unwrap_or_else(|| Err("that page was never built".to_string()))
        }
    };
    drop(claim);
    made?;
    listening(&app, &label, onward);
    Ok(crate::web_cut::layering(&label))
}
fn windows_asked(
    builder: WebviewBuilder<orden_base::Engine>,
    app: &AppHandle,
    label: &str,
    holder: &str,
) -> WebviewBuilder<orden_base::Engine> {
    let opening = app.clone();
    let asking = label.to_string();
    let holder = holder.to_string();
    builder.on_new_window(move |url: Url, features| {
        let Some(tab) = tab_of(&asking) else {
            return NewWindowResponse::Deny;
        };
        let sized = features.size().is_some() || features.position().is_some();
        let address = match becomes(&url, sized) {
            Becomes::Nothing => {
                eprintln!("web tab: a {} window it asked for was refused", url.scheme());
                return NewWindowResponse::Deny;
            }
            Becomes::Tab(address) => address,
            Becomes::Window => return NewWindowResponse::Allow,
        };
        let payload = Opening { tab, url: address, behind: false };
        let _ = opening.emit_to(&holder, OPENED, payload);
        NewWindowResponse::Deny
    })
}
fn reporting(
    builder: WebviewBuilder<orden_base::Engine>,
    app: &AppHandle,
    label: &str,
    private: bool,
) -> WebviewBuilder<orden_base::Engine> {
    let sending = app.clone();
    let seen = std::sync::Arc::new(Mutex::new(String::new()));
    let noting = seen.clone();
    let builder = builder.on_page_load(move |view, payload| {
        let loading = matches!(payload.event(), PageLoadEvent::Started);
        payload.url().as_str().clone_into(&mut noting.held());
        say(&sending, &view, payload.url().as_str(), None, loading);
        if loading {
            return;
        }
        crate::page_style::worn(&view);
        if !private {
            crate::web_cookies::keep(&view, || ());
        }
        {
            let asking = view.clone();
            std::thread::spawn(move || {
                let declaring = crate::web_worlds::value(&asking, crate::web_icons::ASK)
                    .and_then(|said| serde_json::from_value(said).ok())
                    .unwrap_or_default();
                let Some(icon) = crate::web_icons::best(&declaring) else {
                    return;
                };
                crate::web_icons::said(&asking, &icon);
                if let Some(drawing) = crate::web_icons::drawing(&icon) {
                    let said = crate::web_worlds::value(&asking, &drawing);
                    let worn = crate::web_icons::drawn(said.as_ref(), icon.clone());
                    if worn != icon {
                        crate::web_icons::said(&asking, &worn);
                    }
                }
            });
        }
    });
    let failing = (app.clone(), label.to_string());
    let builder = crate::engine::fails(
        builder,
        Box::new(move |url, code| crate::web_page::failed(&failing.0, &failing.1, url, code)),
    );
    let naming = app.clone();
    builder.on_document_title_changed(move |view, title| {
        let url = address_now(&view, &seen);
        say(&naming, &view, &url, Some(title), false);
    })
}
fn address_now(view: &Webview, seen: &Mutex<String>) -> String {
    {
        let _ = view;
        seen.held().clone()
    }
}
fn listening(app: &AppHandle, label: &str, onward: Option<(Url, String)>) {
    let Some(view) = app.get_webview(label) else {
        return;
    };
    if let Some((address, scripts)) = onward.clone() {
        ONWARD.held().waits(label, address);
        let going = GoingOn { view: view.clone() };
        let clearing = view.clone();
        let (hearing, holder) = (app.clone(), view.window().label().to_string());
        std::thread::spawn(move || {
            crate::web_worlds::asking(&clearing, &hearing, &holder);
            crate::downloads::follow(&clearing, &hearing, &holder);
            crate::web_dialog::signing_in(&clearing, &hearing, &holder);
            let sent = crate::web_worlds::sent(&clearing, &scripts, move || drop(going));
            orden_base::trace::mark(&format!("web tab: {}", sent.said()));
        });
    }
    let window = view.window().label().to_string();
    let named = label.to_string();
    let asking = app.clone();
    let _ = on_the_page(app, label, move |view| {
        let _ = crate::engine::with_platform!(view, move |platform| {
            crate::web_keys::listen(&platform, asking.clone(), window.clone());
            crate::keyboard::page(&asking, &platform, &named, &window);
            crate::pinch::web_page(&platform, &asking, &named);
        });
    });
}
fn started(app: &AppHandle, label: &str) {
    if let Some(view) = app.get_webview(label) {
        say(app, &view, "", None, true);
    }
}
fn say(app: &AppHandle, view: &Webview, url: &str, title: Option<String>, loading: bool) {
    if url == BLANK || crate::engine::internal(url) {
        return;
    }
    in_order(Telling {
        app: app.clone(),
        view: view.clone(),
        url: url.to_string(),
        title,
        loading,
    });
}
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn web_place(
    app: AppHandle,
    tab: String,
    pane: Pane,
    visible: bool,
    frame: Option<crate::web_follow::Frame>,
    cut: Option<crate::web_cut::Cut>,
    corner: Option<crate::web_cut::Foot>,
    opacity: Option<f64>,
) -> Result<crate::web_cut::Layering, String> {
    let view = found(&app, &tab)?;
    let answering = {
        let _doing = orden_crashes::stall::doing("web_place: asked");
        crate::web_answers::answers(&view)
    };
    if !answering {
        crate::web_answers::said(&app);
        if visible {
            return Err(crate::web_answers::NOT_ANSWERING.to_owned());
        }
        let _doing = orden_crashes::stall::doing("web_place: put away");
        crate::web_answers::put_away(&view);
        return Ok(crate::web_cut::layering(view.label()));
    }
    let window = view.window();
    let bounds = crate::web_follow::placed(
        &window,
        view.label(),
        crate::web_follow::Bounds::from(&pane),
        frame,
        visible,
    );
    let scale = crate::page_scale::of(&window)
        .map_err(|error| format!("that page could not be placed: {error}"))?;
    let (left, top, width, height) = crate::web_follow::edges(bounds, scale);
    let seen = window
        .inner_size()
        .ok()
        .is_none_or(|inside| on_screen((left, top, width, height), (inside.width, inside.height)));
    if !visible {
        let _doing = orden_crashes::stall::doing("web_place: hidden");
        crate::page_hide::out_of_sight(&view);
        view.hide().map_err(|error| format!("that page could not be hidden: {error}"))?;
    }
    {
        let _doing = orden_crashes::stall::doing("web_place: bounds");
        crate::web_follow::put(&view, bounds, scale)
            .map_err(|error| format!("that page could not be placed: {error}"))?;
    }
    let _ = opacity;
    if visible {
        let _doing = orden_crashes::stall::doing("web_place: cut");
        crate::web_cut::apply(
            &view,
            cut.clone(),
            width,
            height,
            scale,
            corner.unwrap_or(crate::web_cut::Foot::Even(0.0)),
        );
    }
    if visible {
        let _doing = orden_crashes::stall::doing("web_place: shown");
        crate::page_hide::no_ground(&view);
        view.show().map_err(|error| format!("that page could not be shown: {error}"))?;
    }
    let _doing = orden_crashes::stall::doing("web_place: keyboard");
    let covered = cut.is_some() || !seen;
    if visible && covered {
        crate::keyboard::hold_for_layer(&app, window.label());
    }
    crate::keyboard::placed(&app, &view, visible && !covered);
    Ok(crate::web_cut::layering(view.label()))
}
fn on_screen(page: (i32, i32, u32, u32), window: (u32, u32)) -> bool {
    let (left, top, width, height) = page;
    let right = i64::from(left) + i64::from(width);
    let bottom = i64::from(top) + i64::from(height);
    right > 0
        && bottom > 0
        && i64::from(left) < i64::from(window.0)
        && i64::from(top) < i64::from(window.1)
}
impl From<&Pane> for crate::web_follow::Bounds {
    fn from(pane: &Pane) -> Self {
        Self { x: pane.x, y: pane.y, width: pane.width, height: pane.height }
    }
}
#[tauri::command]
pub fn web_navigate(app: AppHandle, tab: String, url: String) -> Result<(), String> {
    let at = address(&url)?;
    let view = found(&app, &tab)?;
    let Some(at) = ONWARD.held().asked(view.label(), at) else {
        return Ok(());
    };
    view.navigate(at).map_err(|error| format!("that address could not be opened: {error}"))
}
#[tauri::command]
pub async fn web_step(
    app: AppHandle,
    tabs: tauri::State<'_, WebTabs>,
    tab: String,
    step: Step,
    by: Option<u32>,
) -> Result<(), String> {
    let view = found(&app, &tab)?;
    let steps = isize::try_from(by.unwrap_or(1).max(1)).unwrap_or(1);
    let by = match step {
        Step::Reload => return view.reload().map_err(|error| error.to_string()),
        Step::Fresh => {
            crate::web_reload::fresh(&view);
            return Ok(());
        }
        Step::Stop => return crate::web_reload::stop(&view),
        Step::Back => -steps,
        Step::Forward => steps,
    };
    let steps = tabs.steps(&tab, engine_history(&view).await);
    let Some(there) = steps.to(by) else {
        return Ok(());
    };
    let going = if steps.kept {
        let url = address(&steps.urls[there])?;
        tabs.stepped(&tab, there);
        format!("location.replace({})", serde_json::Value::String(url.to_string()))
    } else {
        format!("history.go({by})")
    };
    view.eval(going).map_err(|error| format!("that page could not be stepped: {error}"))
}
#[tauri::command]
pub async fn web_trail(app: AppHandle, tab: String) -> (Vec<String>, usize) {
    let engine = match found(&app, &tab) {
        Ok(view) => engine_history(&view).await,
        Err(_) => None,
    };
    let steps = app.state::<WebTabs>().steps(&tab, engine);
    (steps.urls, steps.at)
}
#[tauri::command]
pub async fn web_look(
    app: AppHandle,
    tabs: tauri::State<'_, WebTabs>,
    tab: String,
) -> Result<Look, String> {
    let view = found(&app, &tab)?;
    let (sending, mut waiting) = tauri::async_runtime::channel::<String>(1);
    view.eval_with_callback(LOOKED, move |answer| {
        let _ = sending.try_send(answer);
    })
    .map_err(|error| format!("that page could not be read: {error}"))?;
    let answer = waiting.recv().await.ok_or_else(|| "that page said nothing".to_string())?;
    let said = serde_json::from_str::<Looked>(&answer)
        .map_err(|error| format!("that page could not be read: {error}"))?;
    let steps = tabs.steps(&tab, engine_history(&view).await);
    Ok(Look {
        url: said.url,
        x: said.x,
        y: said.y,
        trail: steps.urls,
        at: steps.at,
        edited: said.edited,
    })
}
#[tauri::command]
pub fn web_scroll(app: AppHandle, tab: String, x: f64, y: f64) -> Result<(), String> {
    found(&app, &tab)?
        .eval(format!("window.scrollTo({x}, {y})"))
        .map_err(|error| format!("that page could not be scrolled: {error}"))
}
#[tauri::command]
pub fn web_zoom(app: AppHandle, tab: String, factor: f64) -> Result<(), String> {
    found(&app, &tab)?
        .set_zoom(crate::page_scale::web(factor))
        .map_err(|error| format!("that page could not be zoomed: {error}"))
}
#[tauri::command]
#[allow(clippy::unused_async)]
pub async fn web_print(app: AppHandle, tab: String) -> Result<(), String> {
    let view = found(&app, &tab)?;
    view.eval("window.print()").map_err(|error| format!("that page could not be printed: {error}"))
}
#[tauri::command]
pub fn web_devtools(app: AppHandle, tab: String) -> Result<(), String> {
    found(&app, &tab)?.open_devtools();
    Ok(())
}
#[tauri::command]
pub async fn web_clip(app: AppHandle, tab: String, selection: bool) -> Result<Clipped, String> {
    let view = found(&app, &tab)?;
    let script = reader(selection);
    if let Some(said) = in_our_world(&view, &script).await {
        if let Ok(clipped) = serde_json::from_value::<Clipped>(said) {
            return Ok(clipped);
        }
    }
    in_the_page(&view, script).await
}
async fn in_our_world(view: &Webview, script: &str) -> Option<serde_json::Value> {
    let (view, script) = (view.clone(), script.to_string());
    tauri::async_runtime::spawn_blocking(move || crate::web_worlds::value(&view, &script))
        .await
        .ok()
        .flatten()
}
async fn in_the_page(view: &Webview, script: String) -> Result<Clipped, String> {
    let (sending, mut waiting) = tauri::async_runtime::channel::<String>(1);
    view.eval_with_callback(script, move |answer| {
        let _ = sending.try_send(answer);
    })
    .map_err(|error| format!("that page could not be read: {error}"))?;
    let answer = waiting.recv().await.ok_or_else(|| "that page said nothing".to_string())?;
    serde_json::from_str::<Clipped>(&answer)
        .map_err(|error| format!("that page could not be read: {error}"))
}
#[tauri::command]
pub async fn web_close(
    app: AppHandle,
    tabs: tauri::State<'_, WebTabs>,
    tab: String,
    keep: bool,
) -> Result<(), String> {
    let label = label_of(&tab).unwrap_or_default();
    if keep {
        if let Some(view) = app.get_webview(&label) {
            let steps = tabs.steps(&tab, engine_history(&view).await);
            tabs.restore(&tab, steps.urls, steps.at);
        }
    }
    let (sending, mut waiting) = tauri::async_runtime::channel::<()>(1);
    let closing = app.clone();
    let posted = app.run_on_main_thread(move || {
        let _doing = orden_crashes::stall::doing("web_close");
        close_page(&closing, &label);
        let _ = sending.try_send(());
    });
    if posted.is_ok() {
        let _ = waiting.recv().await;
    }
    if !keep {
        tabs.forget(&tab);
    }
    Ok(())
}
#[tauri::command]
pub async fn web_shot(
    app: AppHandle,
    tab: String,
    quick: Option<bool>,
) -> Result<Option<String>, String> {
    photographed(found(&app, &tab)?, quick.unwrap_or(false)).await
}
const QUICK_QUALITY: u8 = 60;
fn shot_asked(quick: bool) -> (serde_json::Value, &'static str) {
    if quick {
        let asked =
            serde_json::json!({ "format": "jpeg", "quality": QUICK_QUALITY, "fromSurface": true });
        (asked, "image/jpeg")
    } else {
        (serde_json::json!({ "format": "png", "fromSurface": true }), "image/png")
    }
}
async fn photographed(view: Webview, quick: bool) -> Result<Option<String>, String> {
    let taken = tauri::async_runtime::spawn_blocking(move || {
        let (asked, kind) = shot_asked(quick);
        let patience = std::time::Duration::from_secs(2);
        crate::engine::devtools::call(&view, None, "Page.captureScreenshot", &asked, patience)
            .map(|shot| (shot, kind))
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(match taken {
        Ok((shot, kind)) => shot["data"].as_str().map(|data| format!("data:{kind};base64,{data}")),
        Err(error) => {
            eprintln!("web_shot: {error}");
            None
        }
    })
}
pub fn close_page(app: &AppHandle, label: &str) {
    let Some(view) = app.get_webview(label) else {
        return;
    };
    if let Some(tab) = tab_of(label) {
        crate::web_steady::forget(&tab);
        crate::web_pass::forget(&tab);
    }
    crate::keyboard::closed(label);
    crate::web_follow::unfollow(label);
    crate::web_cut::uncut(label);
    crate::web_drawing::forget(label);
    crate::engine::devtools::let_go_of(label);
    if !crate::web_answers::answers(&view) {
        crate::web_answers::said(app);
        crate::web_answers::put_away(&view);
        crate::web_answers::close_when_answering(app, label.to_owned());
    } else if crate::downloads::linger(app, label) {
        let _ = view.hide();
    } else {
        let _ = view.close();
    }
}
pub fn found(app: &AppHandle, tab: &str) -> Result<Webview, String> {
    label_of(tab)
        .and_then(|label| app.get_webview(&label))
        .ok_or_else(|| "that tab has no page open".to_string())
}
pub fn on_the_page(
    app: &AppHandle,
    label: &str,
    then: impl FnOnce(Webview) + Send + 'static,
) -> tauri::Result<()> {
    let (asking, label) = (app.clone(), label.to_owned());
    app.run_on_main_thread(move || {
        if let Some(view) = asking.get_webview(&label) {
            then(view);
        }
    })
}
#[cfg(test)]
mod tests {
    use super::{
        address, allowed, becomes, handed_over, is_page, label_of, on_screen, opened_for, opening,
        own_page, page_label_of, reader, steps_of, tab_of, Becomes, Onward, Place, Profile, Steps,
        WebData, WebTabs, BLANK,
    };
    use orden_base::Held as _;
    use tauri::Url;

    #[test]
    fn an_address_asked_before_a_new_page_goes_to_its_first_is_where_it_ends() {
        let mut onward = Onward::default();
        onward.waits("t", "first");
        assert_eq!(onward.asked("t", "walked"), None);
        assert_eq!(onward.next("t"), Some("walked"));
        assert_eq!(onward.next("t"), None);
        assert_eq!(onward.asked("t", "later"), Some("later"));
    }
    #[test]
    fn an_address_asked_while_the_first_is_sent_goes_after_it() {
        let mut onward = Onward::default();
        onward.waits("t", "first");
        assert_eq!(onward.next("t"), Some("first"));
        assert_eq!(onward.asked("t", "walked"), None);
        assert_eq!(onward.asked("u", "elsewhere"), Some("elsewhere"));
        assert_eq!(onward.next("t"), Some("walked"));
        assert_eq!(onward.next("t"), None);
        assert_eq!(onward.asked("t", "later"), Some("later"));
    }

    #[test]
    fn what_reads_a_page_from_a_command_thread_goes_by_the_windows_own() {
        let tabs = include_str!("web_tabs.rs").replace('\r', "");
        let listening = tabs
            .split("fn listening(")
            .nth(1)
            .and_then(|rest| rest.split("\n}\n").next())
            .unwrap_or_default();
        let (before, after) =
            listening.split_once("on_the_page(").expect("`listening` reaches the page directly");
        assert!(!before.contains("with_webview("), "asked before going over");
        assert!(after.contains("with_platform!("));
        for (file, source) in [
            ("web_certificate.rs", include_str!("web_certificate.rs")),
            ("web_pause.rs", include_str!("web_pause.rs")),
        ] {
            assert!(source.contains("on_the_page("), "{file} reaches the page directly");
        }
    }
    #[test]
    fn a_window_a_page_asks_for_becomes_what_it_needs() {
        let at = |text: &str| Url::parse(text).expect("an address");
        let site = "https://accounts.example/o/oauth2/auth?client_id=1";
        let web = |text: &str| Becomes::Tab(text.to_string());
        assert_eq!(becomes(&at(site), true), Becomes::Window);
        assert_eq!(becomes(&at(BLANK), false), Becomes::Window);
        assert_eq!(becomes(&at("about:blank#x"), false), Becomes::Window);
        assert_eq!(becomes(&at(site), false), Becomes::Window);
        for opens_a_tab in [
            "https://docs.google.com/document/d/1/edit",
            "https://example.com/a",
            "https://drive.example/file/d/2/view?usp=drive_web",
            "https://blog.example/author/jane",
            "https://example.com/authors",
        ] {
            assert_eq!(becomes(&at(opens_a_tab), false), web(opens_a_tab), "{opens_a_tab}");
        }
        for signs_in in [
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=1",
            "https://github.com/login/oauth/authorize?client_id=1",
            "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            "https://appleid.apple.com/auth/authorize",
            "https://bank.example/3ds/challenge",
            "https://example.com/signin",
            "https://example.com/sign-in",
            "https://sso.example.com/start",
        ] {
            assert_eq!(becomes(&at(signs_in), false), Becomes::Window, "{signs_in}");
        }
        for refused in ["orden://open?x", "file:///etc/passwd", "javascript:alert(1)"] {
            assert_eq!(becomes(&at(refused), false), Becomes::Nothing, "{refused}");
        }
    }
    #[test]
    fn a_window_of_the_page_s_own_content_opens_where_its_address_lives() {
        let at = |text: &str| Url::parse(text).expect("an address");
        for own in [
            "blob:https://shop.example/1b4e28ba-2fa1-11d2-883f-0016d3cca427",
            "data:text/html,<p>receipt</p>",
            "data:application/pdf;base64,JVBERi0=",
        ] {
            for sized in [false, true] {
                assert_eq!(becomes(&at(own), sized), Becomes::Window, "{own}");
            }
        }
        for refused in [
            "blob:http://tauri.localhost/1b4e28ba-2fa1-11d2-883f-0016d3cca427",
            "blob:null/1b4e28ba-2fa1-11d2-883f-0016d3cca427",
            "data:text/html,<p data-tauri-cef-internal></p>",
        ] {
            assert_eq!(becomes(&at(refused), false), Becomes::Nothing, "{refused}");
        }
    }
    #[test]
    fn an_extension_s_own_page_becomes_a_tab() {
        let id = "abcdefghijklmnopabcdefghijklmnop";
        crate::extension_ids::known(id);
        let page = format!("chrome-extension://{id}/dashboard.html");
        let tab = Becomes::Tab(page.clone());
        assert_eq!(becomes(&at(&page), false), tab);
        assert_eq!(becomes(&at(&page), true), tab);
        let other = "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/dashboard.html";
        assert_eq!(becomes(&at(other), false), Becomes::Nothing);
    }
    fn at(url: &str) -> Url {
        Url::parse(url).expect("an address")
    }
    #[test]
    fn a_page_is_found_by_its_tab_and_its_web_data_together() {
        let home = |name| WebData::named(name).expect("a name");
        let own = page_label_of("t", &home(Some("site_0_a.b-c_d.ch")), false);
        let shared = page_label_of("t", &WebData::GLOBAL, false);
        let private = page_label_of("t", &WebData::GLOBAL, true);
        let note = page_label_of("t", &home(Some("note_1")), false);
        let all = [&own, &shared, &private, &note];
        assert_eq!(all.iter().collect::<std::collections::BTreeSet<_>>().len(), 4);
        for label in all {
            assert!(label.chars().all(|one| one.is_alphanumeric() || "-/:_".contains(one)));
            assert_eq!(opened_for(label), Some("t"));
            assert!(is_page(label));
            assert_eq!(super::is_private(label), *label == private);
            let data = super::data_of(label).expect("its web data");
            assert_eq!(page_label_of("t", &data, *label == private), *label);
        }
    }
    #[test]
    fn only_the_page_that_stands_for_a_tab_speaks_for_it() {
        let old = page_label_of("stood", &WebData::GLOBAL, false);
        let new = page_label_of("stood", &WebData::named(Some("note_1")).expect("a name"), false);
        assert_eq!((label_of("stood"), tab_of(&old)), (None, None));
        for (stands, silent) in [(&old, &new), (&new, &old), (&old, &new)] {
            super::STANDING.held().insert("stood".to_string(), stands.clone());
            assert_eq!(label_of("stood").as_ref(), Some(stands));
            assert_eq!(tab_of(stands).as_deref(), Some("stood"));
            assert_eq!(tab_of(silent), None);
        }
    }
    #[test]
    fn a_private_page_is_in_no_space_s_store() {
        let read = |said: &str| serde_json::from_str::<Profile>(said).expect("a profile");
        let space = WebData::named(Some("space_s1")).expect("a name");
        assert_eq!(read(r#"{"store":null}"#).checked(), Ok((WebData::GLOBAL, false)));
        assert_eq!(read(r#"{"store":"space_s1"}"#).checked(), Ok((space, false)));
        assert_eq!(
            read(r#"{"store":"space_s1","private":true}"#).checked(),
            Ok((WebData::GLOBAL, true))
        );
        assert!(read(r#"{"store":"../web"}"#).checked().is_err());
    }
    #[test]
    fn only_the_web_and_its_source_are_allowed_and_the_app_is_not_a_page() {
        for (url, fine) in [
            ("https://example.com/a", true),
            ("http://example.com/a", true),
            ("view-source:https://example.com/a?b=1", true),
            ("file:///C:/notes/Idea.md", false),
            ("mailto:someone@example.com", false),
            ("data:text/html,<p>hi", false),
            ("http://tauri.localhost/index.html", false),
            ("https://TAURI.localhost/", false),
            ("http://ipc.localhost/notes", false),
            ("http://asset.localhost/a.png", false),
            ("view-source:file:///C:/notes/Idea.md", false),
            ("view-source:http://tauri.localhost/", false),
            ("view-source:view-source:https://example.com/", false),
            ("view-source:", false),
        ] {
            assert_eq!(allowed(&at(url)), fine, "{url}");
        }
        assert_eq!(
            handed_over(&at("view-source:https://example.com/a")),
            Some("view-source:https://example.com/a".to_string())
        );
    }
    #[test]
    fn the_app_opens_an_html_file_in_a_tab_and_a_page_cannot() {
        assert!(super::address("file:///home/me/Site/index.html").is_ok());
        assert!(super::address("file:///etc/passwd").is_err());
        assert!(handed_over(&at("file:///home/me/Site/index.html")).is_none());
    }
    #[test]
    fn a_window_the_page_asked_for_is_a_page_or_is_nothing() {
        assert_eq!(
            handed_over(&at("https://example.com/a")),
            Some("https://example.com/a".to_string())
        );
        for url in [
            "orden://command?id=record",
            "file:///C:/notes/Idea.md",
            "smb://example.com/share",
            "ms-officecmd:x",
            "http://tauri.localhost/index.html",
            BLANK,
        ] {
            assert!(handed_over(&at(url)).is_none(), "{url}");
        }
    }
    fn engine(urls: &[&str], at: usize) -> crate::engine::Entries {
        (urls.iter().map(|one| (*one).to_string()).collect(), at)
    }
    fn owned(urls: &[&str]) -> Vec<String> {
        urls.iter().map(|one| (*one).to_string()).collect()
    }
    #[test]
    fn the_steps_are_the_engine_s_own_entries_without_the_blank_page_the_tab_was_built_on() {
        let a = "https://a.example/";
        let b = "https://b.example/hop";
        let first = steps_of(Some(engine(&[BLANK, a], 1)), None);
        assert_eq!(first, Steps { urls: owned(&[a]), at: 0, kept: false });
        assert!(!first.back());
        assert!(!first.forward());
        assert_eq!(first.to(-1), None);
        let replaced = steps_of(Some(engine(&[BLANK, a, b], 2)), None);
        assert_eq!(replaced.urls, owned(&[a, b]));
        assert!(replaced.back() && !replaced.forward());
        assert_eq!(replaced.to(-1), Some(0));
        assert_eq!(replaced.to(-2), None);
        let back = steps_of(Some(engine(&[BLANK, a, b], 1)), None);
        assert!(!back.back() && back.forward());
        assert_eq!(back.to(1), Some(1));
        assert_eq!(back.to(2), None);
        let seeded = steps_of(Some(engine(&[BLANK, "about:blank", a], 2)), None);
        assert_eq!((seeded.urls.len(), seeded.at), (1, 0));
        assert_eq!(steps_of(None, None), Steps::default());
        assert_eq!(steps_of(Some(engine(&[BLANK], 0)), None), Steps::default());
    }
    #[test]
    fn a_revived_trail_steps_by_address_until_the_page_goes_somewhere_of_its_own() {
        let urls = owned(&["https://a.example/", "https://b.example/", "https://c.example/"]);
        let tabs = WebTabs::default();
        tabs.restore("t", urls.clone(), 2);
        let revived = tabs.steps("t", Some(engine(&[BLANK, "https://c.example/"], 1)));
        assert_eq!(revived, Steps { urls: urls.clone(), at: 2, kept: true });
        assert_eq!(revived.to(-2), Some(0));
        tabs.stepped("t", 0);
        let stepped = tabs.steps("t", Some(engine(&[BLANK, "https://a.example/"], 1)));
        assert_eq!((stepped.at, stepped.kept, stepped.forward()), (0, true, true));
        let elsewhere =
            tabs.steps("t", Some(engine(&[BLANK, "https://a.example/", "https://d.example/"], 2)));
        assert_eq!(elsewhere.urls, owned(&["https://a.example/", "https://d.example/"]));
        assert!(!elsewhere.kept);
        assert!(!tabs.steps("t", Some(engine(&[BLANK, "https://a.example/"], 1))).kept);
        tabs.restore("u", owned(&["https://a.example/"]), 0);
        assert!(!tabs.steps("u", None).kept);
        assert!(tabs.kept.held().get("u").is_none());
    }
    #[test]
    fn orden_s_page_scripts_leave_the_page_s_world_alone() {
        for scripts in [
            opening(None, "https://a.example/page", true),
            opening(Some(Place { x: 0.0, y: 940.0 }), "https://a.example/page", true),
        ] {
            for script in scripts.split(";\n").filter(|one| !one.is_empty()) {
                assert!(script.starts_with("(function () {"), "{script}");
                assert!(script.ends_with("})()"), "{script}");
            }
            for written in [
                "window.__",
                "window.ipc",
                "__TAURI",
                "isTauri",
                "defineProperty",
                "delete window",
                "prototype",
                "window.open =",
                "chrome.webview",
            ] {
                assert!(!scripts.contains(written), "{written}");
            }
        }
    }
    #[test]
    fn a_quick_shot_is_a_jpeg_of_the_page_as_drawn_with_no_clip_that_would_rescale_the_live_page() {
        let (plain, kind) = super::shot_asked(false);
        assert_eq!(plain, serde_json::json!({ "format": "png", "fromSurface": true }));
        assert_eq!(kind, "image/png");
        let (quick, kind) = super::shot_asked(true);
        assert_eq!(
            quick,
            serde_json::json!({ "format": "jpeg", "quality": 60, "fromSurface": true })
        );
        assert_eq!(kind, "image/jpeg");
    }
    #[test]
    fn a_page_on_chromium_is_handed_the_keys_script_and_nothing_else() {
        assert_eq!(
            opening(None, "https://a.example/page", true),
            format!(
                "{};\n{};\n{};\n{};\n{};\n{}{};\n",
                crate::web_opens::script(),
                crate::web_swipe::script(),
                crate::web_pointer::script(),
                crate::web_painted::script(),
                crate::web_media::script(),
                if cfg!(windows) { format!("{};\n", super::bars()) } else { String::new() },
                crate::web_pass::script()
            )
        );
    }
    #[test]
    fn a_page_s_own_bars_keep_clear_of_the_pane_s_rounded_corners() {
        let script = super::bars();
        assert!(script.starts_with("(function () {") && script.ends_with("})()"));
        assert!(script.contains("html::-webkit-scrollbar-track:horizontal{margin:0 18px}"));
        assert!(script.contains("html::-webkit-scrollbar-track:vertical{margin:0 0 18px}"));
        assert!(script.contains("html::-webkit-scrollbar-corner{background:transparent}"));
        assert_eq!(opening(None, "https://a.example/page", false).contains(script), cfg!(windows));
    }
    #[test]
    fn a_page_opened_while_pass_is_off_is_handed_none_of_pass_s_script() {
        for place in [None, Some(Place { x: 0.0, y: 940.0 })] {
            let opened = opening(place, "https://a.example/page", false);
            assert!(!opened.contains(crate::web_pass::script()));
            assert!(!opened.contains("__ordenPass"));
        }
    }
    #[test]
    fn nobody_opens_a_tab_on_the_blank_page() {
        assert!(address(BLANK).is_err());
    }
    #[test]
    fn a_revived_page_carries_the_place_it_was_left_at() {
        let opened = opening(None, "https://a.example/page", true);
        assert!(!opened.contains("__PLACE__"));
        assert!(!opened.contains("scrollTo"));
        let revived = opening(Some(Place { x: 0.0, y: 940.0 }), "https://a.example/page", true);
        assert!(revived.contains("window.scrollTo"));
        assert!(revived.contains("\"url\":\"https://a.example/page\""));
        assert!(revived.contains("940"));
        assert!(revived.contains("})();"));
        assert!(!revived.contains("})()\n(function"));
    }
    #[test]
    fn one_tab_builds_one_page_at_a_time() {
        let tabs = WebTabs::default();
        assert!(tabs.claim("a"));
        assert!(!tabs.claim("a"));
        assert!(tabs.claim("b"));
        tabs.built("a");
        assert!(tabs.claim("a"));
    }
    #[test]
    fn a_build_given_up_on_the_way_gives_the_tab_back() {
        fn build(tabs: &WebTabs) -> Result<(), String> {
            let _claim = tabs.claimed("a").ok_or("busy")?;
            assert!(tabs.claimed("a").is_none());
            assert!(!tabs.claim("a"));
            Err("the store could not be had".to_string())
        }
        let tabs = WebTabs::default();
        assert!(build(&tabs).is_err());
        assert!(tabs.claim("a"));
    }
    #[test]
    fn a_page_orden_opens_for_itself_is_never_taken_for_a_tab() {
        for kind in ["extensions-control", "extension-popup", "state", "clearing", "web"] {
            let own = own_page(kind);
            assert_eq!(tab_of(&own), None, "{own}");
            assert!(!is_page(&own), "{own}");
        }
        assert_ne!(own_page("state"), own_page("state"));
    }
    #[test]
    fn a_kept_trail_belongs_to_its_own_tab() {
        let tabs = WebTabs::default();
        tabs.restore("a", vec!["https://a.example/".into(), "https://b.example/".into()], 1);
        assert!(tabs.steps("a", None).back());
        assert!(!tabs.steps("b", None).back());
        tabs.forget("a");
        assert!(!tabs.steps("a", None).back());
    }
    #[test]
    fn a_page_put_out_of_the_way_is_not_on_screen_and_one_in_the_window_is() {
        let window = (1200, 800);
        assert!(on_screen((100, 80, 600, 400), window));
        assert!(on_screen((-500, 0, 600, 400), window));
        assert!(!on_screen((-20_000, -20_000, 600, 400), window));
        assert!(!on_screen((1200, 0, 600, 400), window));
        assert!(!on_screen((0, 800, 600, 400), window));
        assert!(!on_screen((-600, 0, 600, 400), window));
    }
    #[test]
    fn the_reader_says_whether_it_wants_the_selection() {
        assert!(reader(true).contains("'yes' === 'yes'"));
        assert!(reader(false).contains("'no' === 'yes'"));
        assert!(!reader(false).contains("__LONGEST__"));
        assert!(!reader(true).contains("__SELECTION__"));
    }
    #[test]
    fn the_reader_writes_the_marks_the_window_reads_it_by() {
        let said = reader(true);
        assert!(said.contains("`<!DOCTYPE html>${root.outerHTML}`"));
        assert!(said.contains("data-orden-selection"));
        assert!(said.contains("input[type=password]"));
        assert!(said.contains("removeAttribute('value')"));
    }
}
