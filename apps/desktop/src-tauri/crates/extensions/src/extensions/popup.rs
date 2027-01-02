use orden_base::wire::Wire;
use orden_base::Held as _;
use std::ops::ControlFlow;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use orden_web::engine::{self, devtools, WebData};
use orden_web::web_tabs;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager as _, Url, Webview, WebviewBuilder, WebviewUrl,
};

use super::chromium::{evaluated, origin_of};

static SHOWN: Mutex<Option<String>> = Mutex::new(None);
static WANTED: Mutex<Option<String>> = Mutex::new(None);
fn is_wanted(label: &str) -> bool {
    WANTED.held().as_deref() == Some(label)
}
const KIND: &str = "extension-popup";
fn is_shown(label: &str) -> bool {
    SHOWN.held().as_deref() == Some(label)
}
fn shown(app: &AppHandle) -> Option<Webview> {
    let label = SHOWN.held().clone()?;
    app.get_webview(&label)
}
const POPUP: Wire<Said> = Wire::new("orden://extension-popup");
const SMALLEST: f64 = 25.0;
const WIDEST: f64 = 800.0;
const TALLEST: f64 = 600.0;
const FLUID: f64 = 380.0;
const NO_WIDTH: f64 = 100.0;
const FIRST_WAITS: [u64; 4] = [0, 150, 350, 700];
const AGAIN_EVERY: u64 = 1000;
const FRAME: Duration = Duration::from_millis(16);
const GROWS_IN: u32 = 60;
static MEASURING: AtomicU64 = AtomicU64::new(0);
#[derive(Serialize)]
pub struct Opened {
    label: String,
    surface: String,
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Said {
    Size { width: u32, height: Option<u32> },
    Failed { problem: String },
    Closed,
}
#[tauri::command]
pub async fn extension_popup_open(
    webview: Webview,
    id: String,
    tab: String,
) -> Result<Option<Opened>, String> {
    let label = web_tabs::own_page(KIND);
    *WANTED.held() = Some(label.clone());
    let built = loop {
        let trying = opened(webview.clone(), id.clone(), tab.clone(), label.clone());
        if let ControlFlow::Break(built) = trying.await? {
            break built;
        }
    };
    let Some(view) = built else {
        return Ok(None);
    };
    match engine::surface(&webview, &view).await {
        Ok(surface) => Ok(Some(Opened { label, surface })),
        Err(problem) => {
            extension_popup_close(webview.app_handle().clone(), Some(label)).await;
            Err(problem)
        }
    }
}
async fn opened(
    webview: Webview,
    id: String,
    tab: String,
    label: String,
) -> Result<ControlFlow<Option<Webview>>, String> {
    let under = web_tabs::label_of(&tab);
    let data = under.as_deref().map_or(Ok(WebData::GLOBAL), web_tabs::data_of)?;
    let app = webview.app_handle().clone();
    let (finding, which) = (app.clone(), id.clone());
    let address: Url =
        orden_base::lane::off_the_runtime(move || super::page_of(&finding, &which, false))
            .await?
            .parse()
            .map_err(|_| "that extension's popup has no address")?;
    let blank = "about:blank".parse().map_err(|_| "no blank page to start from")?;
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(blank))
        .disable_drag_drop_handler()
        .on_navigation(web_tabs::tab_may_open);
    let builder = engine::in_element(engine::web_store(builder, &app, &data).await?)?;
    let measuring = app.clone();
    let builder = builder.on_page_load(move |view, payload| {
        if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            return;
        }
        let (app, view) = (measuring.clone(), view.clone());
        if refused(payload.url()) {
            let (id, data) = (id.clone(), data.clone());
            orden_base::lane::aside(move || failed(&app, &view, &id, &data));
        } else if orden_web::extension_ids::ours(payload.url()) {
            orden_base::lane::aside(move || measure(&app, &view));
        }
    });
    let holder = webview.window().label().to_string();
    let (opening, asking, going) = (app.clone(), tab.clone(), label.clone());
    let builder = builder.on_new_window(move |url: Url, _| {
        if web_tabs::tab_may_open(&url) {
            web_tabs::open_as_tab(&opening, &holder, &asking, &url);
        }
        let (app, label) = (opening.clone(), going.clone());
        let _ = opening.run_on_main_thread(move || went(&app, &label, Said::Closed));
        tauri::webview::NewWindowResponse::Deny
    });
    let window = webview.window();
    let (sending, mut waiting) = tauri::async_runtime::channel(1);
    let building = app.clone();
    let built = move || {
        if !is_wanted(&label) {
            return Ok(ControlFlow::Break(None));
        }
        if web_tabs::label_of(&tab) != under {
            return Ok(ControlFlow::Continue(()));
        }
        closed(&building);
        let over = under
            .and_then(|page| building.get_webview(&page))
            .filter(|page| !web_tabs::is_private(page.label()))
            .and_then(|page| page.url().ok().map(|url| (page, String::from(url))));
        let (at, size) = (LogicalPosition::new(0.0, 0.0), LogicalSize::new(SMALLEST, SMALLEST));
        engine::add_child(&window, builder, at, size)
            .map(|view| {
                *SHOWN.held() = Some(label);
                sent(&building, &view, &address, over);
                ControlFlow::Break(Some(view))
            })
            .map_err(|error| format!("that popup could not be opened: {error}"))
    };
    app.run_on_main_thread(move || {
        let _doing = orden_crashes::stall::doing("extension_popup_open: building the popup");
        let _ = sending.try_send(built());
    })
    .map_err(|error| error.to_string())?;
    waiting.recv().await.unwrap_or_else(|| Err("that popup was never built".into()))
}
#[tauri::command]
#[allow(clippy::unused_async)]
pub async fn extension_popup_close(app: AppHandle, label: Option<String>) {
    if label.is_none() {
        *WANTED.held() = None;
    }
    let closing = app.clone();
    let _ = app.run_on_main_thread(move || {
        if label.as_deref().is_none_or(is_shown) {
            closed(&closing);
        }
    });
}
pub fn app_reloaded(app: &AppHandle, window: &str) {
    if shown(app).is_some_and(|view| view.window().label() == window) {
        *WANTED.held() = None;
        closed(app);
    }
}
fn closed(app: &AppHandle) {
    let Some(label) = SHOWN.held().take() else {
        return;
    };
    if let Some(view) = app.get_webview(&label) {
        let _doing = orden_crashes::stall::doing("extension popup: closing");
        let _ = view.close();
    }
}
pub fn gone(app: &AppHandle, label: &str) {
    went(app, label, Said::Closed);
    devtools::let_go_of(label);
}
fn went(app: &AppHandle, label: &str, said: Said) {
    if is_shown(label) {
        closed(app);
        let _ = POPUP.tell_all(app, &said);
    }
}
fn refused(url: &Url) -> bool {
    url.scheme() == "chrome-error"
}
fn why(code: Option<&str>) -> String {
    let code = code.map(str::trim).filter(|code| !code.is_empty());
    let code = code.map(|code| format!(": {code}")).unwrap_or_default();
    format!("Chromium would not open this extension's popup{code}")
}
const PATIENCE: Duration = Duration::from_secs(2);
const CODE: &str = "(() => { const one = document.querySelector('.error-code'); return one ? one.textContent : '' })()";
fn failed(app: &AppHandle, view: &Webview, id: &str, data: &WebData) {
    let code = evaluated(view, CODE, PATIENCE);
    let problem = why(code.as_ref().and_then(Value::as_str));
    super::went(id, data, Some(problem.clone()));
    super::changed(app);
    let (closing, label) = (app.clone(), view.label().to_owned());
    let _ = app.run_on_main_thread(move || went(&closing, &label, Said::Failed { problem }));
}
const CLOSES: &str = "__ordenPopupCloses";
const TARGET: &str = include_str!("popup_target.js");
fn targeting(origin: &str, window: Option<i64>, over: Option<&str>) -> String {
    let said = |value: Value| value.to_string();
    TARGET
        .replace("ORDEN_CLOSES", &said(CLOSES.into()))
        .replace("ORDEN_ORIGIN", &said(origin.into()))
        .replace("ORDEN_WINDOW", &said(window.into()))
        .replace("ORDEN_WANTED", &said(window.map_or(over, |_| None).unwrap_or_default().into()))
}
fn sent(app: &AppHandle, view: &Webview, address: &Url, over: Option<(Webview, String)>) {
    let (app, view, address) = (app.clone(), view.clone(), address.clone());
    orden_base::lane::aside(move || {
        let call = |view: &Webview, method: &str, params: Value| {
            devtools::call(view, None, method, &params, PATIENCE).ok()
        };
        let window = over.as_ref().and_then(|(page, _)| {
            call(page, "Browser.getWindowForTarget", json!({}))?["windowId"].as_i64()
        });
        let origin = origin_of(address.as_str());
        let source = targeting(&origin, window, over.as_ref().map(|(_, url)| url.as_str()));
        let label = view.label().to_owned();
        let hearing = app.clone();
        let _ = devtools::hear(&view, move |method, _, params| {
            if method == "Runtime.bindingCalled" && params["name"] == CLOSES {
                let (closing, label) = (hearing.clone(), label.clone());
                let _ = hearing.run_on_main_thread(move || went(&closing, &label, Said::Closed));
            }
        });
        if is_shown(view.label()) {
            for (method, params) in [
                ("Runtime.enable", json!({})),
                ("Runtime.addBinding", json!({ "name": CLOSES })),
                ("Page.enable", json!({})),
                ("Page.addScriptToEvaluateOnNewDocument", json!({ "source": source })),
            ] {
                call(&view, method, params);
            }
        }
        let _ = app.run_on_main_thread(move || {
            if is_shown(view.label()) {
                engine::go(&view, &address);
            }
        });
    });
}
#[derive(serde::Deserialize)]
struct Laid {
    width: f64,
    height: f64,
    ratio: f64,
    room: f64,
}
impl Laid {
    fn fills(&self, wide: u32) -> bool {
        (self.room + 1.0) * sane(self.ratio) >= f64::from(wide)
    }
}
fn measure(app: &AppHandle, view: &Webview) {
    let mine = MEASURING.fetch_add(1, Ordering::SeqCst) + 1;
    let (mut wide, mut high) = (pixels(SMALLEST), None);
    for wait in FIRST_WAITS.into_iter().chain(std::iter::repeat(AGAIN_EVERY)) {
        std::thread::sleep(Duration::from_millis(wait));
        if !is_shown(view.label()) || MEASURING.load(Ordering::SeqCst) != mine {
            return;
        }
        let Some(Laid { width, ratio, .. }) = laid_out(view) else {
            continue;
        };
        let width = if width < NO_WIDTH { FLUID } else { width };
        let width = physical(width.clamp(SMALLEST, WIDEST), ratio).max(wide);
        if width != wide {
            wide = width;
            said(app, view, wide, high);
        }
        let Some(Laid { height, ratio, .. }) = grown(view, wide) else {
            continue;
        };
        let height = physical(height.clamp(SMALLEST, TALLEST), ratio).max(high.unwrap_or(0));
        if high != Some(height) {
            high = Some(height);
            said(app, view, wide, high);
        }
    }
}
fn grown(view: &Webview, wide: u32) -> Option<Laid> {
    (0..GROWS_IN).find_map(|_| {
        std::thread::sleep(FRAME);
        laid_out(view).filter(|laid| laid.fills(wide))
    })
}
fn physical(css: f64, ratio: f64) -> u32 {
    pixels(css * sane(ratio))
}
fn panel(length: u32, ui: f64) -> u32 {
    pixels(f64::from(length) / sane(ui))
}
fn sane(ratio: f64) -> f64 {
    if ratio.is_finite() && ratio > 0.0 {
        ratio
    } else {
        1.0
    }
}
fn said(app: &AppHandle, view: &Webview, wide: u32, high: Option<u32>) {
    let ui = orden_web::page_scale::of(&view.window());
    let said = Said::Size { width: panel(wide, ui), height: high.map(|high| panel(high, ui)) };
    let (telling, label) = (app.clone(), view.label().to_owned());
    let _ = app.run_on_main_thread(move || {
        if is_shown(&label) {
            let _ = POPUP.tell_all(&telling, &said);
        }
    });
}
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn pixels(length: f64) -> u32 {
    length.ceil().max(0.0) as u32
}
const ASK: &str = "(() => { const root = document.documentElement, body = document.body, own = root.getAttribute('style'); root.removeAttribute('style'); const size = [Math.max(root.scrollWidth, body ? body.scrollWidth : 0), Math.max(root.scrollHeight, body ? body.scrollHeight : 0)]; if (own !== null) root.setAttribute('style', own); return { width: size[0], height: size[1], ratio: devicePixelRatio, room: innerWidth } })()";
fn laid_out(view: &Webview) -> Option<Laid> {
    serde_json::from_value(evaluated(view, ASK, PATIENCE)?).ok()
}
#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_label() -> String {
        web_tabs::own_page(KIND)
    }

    #[test]
    fn every_popup_has_a_name_of_its_own_that_is_never_a_tab_s() {
        let (first, second) = (fresh_label(), fresh_label());
        assert_ne!(first, second);
        assert!(!web_tabs::is_page(&first) && !web_tabs::is_page(&second));
    }
    #[test]
    fn the_popup_that_is_open_is_closed_once() {
        let (open, other) = (fresh_label(), fresh_label());
        *SHOWN.held() = Some(open.clone());
        assert!(is_shown(&open));
        assert!(!is_shown(&other));
        assert_eq!(SHOWN.held().take(), Some(open.clone()));
        assert!(!is_shown(&open));
    }
    #[test]
    fn a_popup_closed_or_opened_again_before_it_was_built_is_never_built() {
        let first = fresh_label();
        *WANTED.held() = Some(first.clone());
        assert!(is_wanted(&first));
        let second = fresh_label();
        *WANTED.held() = Some(second.clone());
        assert!(!is_wanted(&first) && is_wanted(&second));
        *WANTED.held() = None;
        assert!(!is_wanted(&second));
    }
    #[test]
    fn a_popup_chromium_refused_closes_saying_why_and_any_other_page_stays() {
        let address = |said: &str| said.parse::<Url>().expect("an address");
        assert!(refused(&address("chrome-error://chromewebdata/")));
        for fine in [
            "chrome-extension://ghmbeldphafepmbegfdlkpapadhbakde/popup.html",
            "about:blank",
            "https://account.proton.me/login",
        ] {
            assert!(!refused(&address(fine)), "{fine}");
        }
        assert_eq!(
            why(Some(" ERR_BLOCKED_BY_CLIENT ")),
            "Chromium would not open this extension's popup: ERR_BLOCKED_BY_CLIENT"
        );
        assert_eq!(why(Some("  ")), "Chromium would not open this extension's popup");
        assert_eq!(why(None), "Chromium would not open this extension's popup");
        let said = serde_json::to_value(Said::Failed { problem: why(None) }).expect("said");
        assert_eq!(said["kind"], "failed");
        assert_eq!(said["problem"], "Chromium would not open this extension's popup");
    }
    #[test]
    fn a_popup_is_told_which_tab_it_was_opened_over_and_nothing_else_can_be_written_into_it() {
        let origin = "chrome-extension://ddkjiahejlhfcafbddmgiahcphecmpfh";
        let told = targeting(origin, None, Some("https://example.com/a?b=\"c\"</script>"));
        assert!(told.contains(r#"want = "https://example.com/a?b=\"c\"</script>""#), "{told}");
        assert!(told.contains(
            r#"location.origin !== "chrome-extension://ddkjiahejlhfcafbddmgiahcphecmpfh""#
        ));
        assert!(told.contains(r#"globalThis["__ordenPopupCloses"]"#));
        assert!(!told.contains("ORDEN_"), "{told}");
        assert!(told.contains("const over = null,"), "{told}");
        assert!(targeting(origin, None, None).contains(r#"want = """#));
        let address: Url = format!("{origin}/popup.html").parse().expect("an address");
        assert_eq!(origin_of(address.as_str()), origin);
    }
    #[test]
    fn a_popup_over_a_tab_chromium_has_is_given_that_tab_by_its_window_and_never_its_address() {
        let told =
            targeting("chrome-extension://x", Some(1_613_048_573), Some("https://a.example/"));
        assert!(
            told.contains("const over = 1613048573,") && told.contains("want = \"\""),
            "{told}"
        );
        assert!(!told.contains("a.example"));
        let source = include_str!("popup.rs").replace('\r', "");
        let opening = source.split("pub async fn extension_popup_open(").nth(1).unwrap_or_default();
        let private =
            opening.find("is_private(page.label())").expect("a private page is told nothing");
        assert!(private < opening.find("page.url()").expect("the page under the popup"));
    }
    #[test]
    fn the_panel_under_the_button_is_as_large_as_the_popup_at_every_scale_the_two_can_have() {
        for ratio in [1.0, 1.25, 1.5, 1.75, 2.0, 3.0] {
            for ui in [1.0, 1.1, 1.25, 1.5, 1.875, 2.0, 2.5, 3.0] {
                for css in [25.0, 99.5, 380.0, 417.3, 600.0, 800.0] {
                    let drawn = physical(css, ratio);
                    let under = f64::from(panel(drawn, ui)) * ui;
                    assert!(
                        under >= f64::from(drawn) && under < f64::from(drawn) + ui,
                        "a {css} px popup at {ratio} under a panel at {ui}: {drawn} drawn, {under} held"
                    );
                    let laid = |under: f64| Laid {
                        width: css,
                        height: css,
                        ratio,
                        room: (under / ratio).floor(),
                    };
                    assert!(laid(under).fills(drawn), "{css} at {ratio} in {under} at {ui}");
                    assert_eq!(laid(25.0 * ratio).fills(drawn), css <= 25.0);
                }
            }
        }
        assert_eq!(physical(100.0, f64::NAN), 100);
        assert_eq!(panel(100, 0.0), 100);
    }
}
