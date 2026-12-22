use orden_base::Held as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter as _, LogicalSize, Manager as _, PhysicalPosition, PhysicalSize,
    Rect as Bounds, Url, Webview, WebviewBuilder, WebviewUrl,
};

static SHOWN: Mutex<Option<String>> = Mutex::new(None);
static WANTED: Mutex<Option<String>> = Mutex::new(None);
static PLACED: Mutex<Option<(String, PhysicalPosition<f64>)>> = Mutex::new(None);
fn place_at(label: &str, at: PhysicalPosition<f64>) {
    *PLACED.held() = Some((label.to_owned(), at));
}
fn placed_at(label: &str) -> Option<PhysicalPosition<f64>> {
    PLACED.held().as_ref().filter(|(one, _)| one == label).map(|(_, at)| *at)
}
fn laid(rect: &Rect) -> bool {
    [rect.x, rect.y, rect.width, rect.height].iter().all(|one| one.is_finite())
        && rect.width > 0.0
        && rect.height > 0.0
}
fn bounds(at: PhysicalPosition<f64>, size: PhysicalSize<u32>) -> Bounds {
    Bounds { position: at.into(), size: size.into() }
}
fn want(label: Option<String>) {
    *WANTED.held() = label;
}
fn is_wanted(label: &str) -> bool {
    WANTED.held().as_deref() == Some(label)
}
const KIND: &str = "extension-popup";
fn taken() -> Option<String> {
    SHOWN.held().take()
}
fn is_shown(label: &str) -> bool {
    SHOWN.held().as_deref() == Some(label)
}
fn answering(app: &AppHandle) -> Option<Webview> {
    let label = SHOWN.held().clone()?;
    let view = app.get_webview(&label)?;
    let _doing = orden_crashes::stall::doing("extension popup: asked");
    if orden_web::web_answers::answers(&view) {
        Some(view)
    } else {
        orden_web::web_answers::said(app);
        None
    }
}
const SAID: &str = "orden://extension-popup";
const SMALLEST: f64 = 25.0;
const WIDEST: f64 = 800.0;
const TALLEST: f64 = 600.0;
const FLUID: f64 = 380.0;
const NO_WIDTH: f64 = 100.0;
const ASKED_AT: [u64; 4] = [0, 150, 500, 1200];
const AGAIN_EVERY: u64 = 1000;
static MEASURING: AtomicU64 = AtomicU64::new(0);
fn wait_before(ask: usize) -> u64 {
    match (ask.checked_sub(1).and_then(|at| ASKED_AT.get(at)), ASKED_AT.get(ask)) {
        (_, None) => AGAIN_EVERY,
        (None, Some(&first)) => first,
        (Some(&before), Some(&at)) => at - before,
    }
}
fn measuring() -> u64 {
    MEASURING.fetch_add(1, Ordering::SeqCst) + 1
}
fn still(which: u64) -> bool {
    MEASURING.load(Ordering::SeqCst) == which
}
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Said {
    Size { width: u32, height: u32 },
    Failed { problem: String },
    Closed,
}
#[tauri::command]
pub async fn extension_popup_open(
    webview: Webview,
    id: String,
    tab: String,
    store: Option<String>,
    rect: Rect,
) -> Result<Option<String>, String> {
    if !laid(&rect) {
        return Ok(None);
    }
    let store = orden_web::web_stores::named(store.as_deref())?.map(str::to_owned);
    let label = orden_web::web_tabs::own_page(KIND);
    want(Some(label.clone()));
    let app = webview.app_handle().clone();
    let (finding, which) = (app.clone(), id.clone());
    let address: Url =
        tauri::async_runtime::spawn_blocking(move || super::page_of(&finding, &which, false))
            .await
            .map_err(|error| error.to_string())??
            .parse()
            .map_err(|_| "that extension's popup has no address".to_string())?;
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(blank()?))
        .focused(orden_placement::placement::away().is_none())
        .disable_drag_drop_handler()
        .on_navigation(orden_web::web_tabs::tab_may_open);
    let builder = orden_web::engine::web_store(builder, &app, store.as_deref())?;
    let measuring = app.clone();
    let builder = builder.on_page_load(move |view, payload| {
        if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            return;
        }
        let (app, view) = (measuring.clone(), view.clone());
        if refused(payload.url()) {
            let (id, elsewhere) = (id.clone(), store.is_some());
            std::thread::spawn(move || failed(&app, &view, &id, elsewhere));
        } else if orden_web::extension_ids::ours(payload.url()) {
            std::thread::spawn(move || measure(&app, &view));
        }
    });
    let holder = webview.window().label().to_string();
    let (opening, asking, going) = (app.clone(), tab.clone(), label.clone());
    let builder = builder.on_new_window(move |url: Url, _| {
        if orden_web::web_tabs::tab_may_open(&url) {
            orden_web::web_tabs::open_as_tab(&opening, &holder, &asking, &url);
        }
        let (app, label) = (opening.clone(), going.clone());
        let _ = opening.run_on_main_thread(move || went(&app, &label));
        tauri::webview::NewWindowResponse::Deny
    });
    let window = webview.window();
    let (sending, mut waiting) = tauri::async_runtime::channel::<Result<Option<String>, String>>(1);
    let building = app.clone();
    app.run_on_main_thread(move || {
        let _doing = orden_crashes::stall::doing("extension_popup_open: building the popup");
        if !is_wanted(&label) {
            let _ = sending.try_send(Ok(None));
            return;
        }
        closed(&building);
        let mut over = None;
        if let Some(page) = building.get_webview(&orden_web::web_tabs::label_of(&tab)) {
            if !orden_web::web_answers::answers(&page) {
                orden_web::web_answers::said(&building);
                let _ = sending.try_send(Err(orden_web::web_answers::NOT_ANSWERING.to_owned()));
                return;
            }
            if !orden_web::web_tabs::is_private(page.label()) {
                over = page.url().ok().map(|url| (page, String::from(url)));
            }
        }
        let scale = orden_web::page_scale::of(&window).unwrap_or(1.0);
        let at = PhysicalPosition::new(rect.x * scale, rect.y * scale);
        place_at(&label, at);
        let made = orden_web::engine::add_child(
            &window,
            builder,
            at,
            LogicalSize::new(SMALLEST, SMALLEST),
        )
        .map_err(|error| format!("that popup could not be opened: {error}"));
        let made = made.map(|view| {
            *SHOWN.held() = Some(label.clone());
            sent(&building, &view, &address, over);
            Some(label)
        });
        let _ = sending.try_send(made);
    })
    .map_err(|error| error.to_string())?;
    waiting.recv().await.unwrap_or_else(|| Err("that popup was never built".into()))
}
#[tauri::command]
pub fn extension_popup_place(app: AppHandle, rect: Rect) {
    if !laid(&rect) {
        return;
    }
    if let Some(view) = answering(&app) {
        let _doing = orden_crashes::stall::doing("extension_popup_place");
        let scale = orden_web::page_scale::of(&view.window()).unwrap_or(1.0);
        let at = PhysicalPosition::new(rect.x * scale, rect.y * scale);
        place_at(view.label(), at);
        let size = PhysicalSize::new(
            pixels(rect.width.max(1.0) * scale),
            pixels(rect.height.max(1.0) * scale),
        );
        let _ = view.set_bounds(bounds(at, size));
    }
}
#[tauri::command]
#[allow(clippy::unused_async)]
pub async fn extension_popup_close(app: AppHandle, label: Option<String>) {
    if label.is_none() {
        want(None);
    }
    let closing = app.clone();
    let _ = app.run_on_main_thread(move || {
        if label.as_deref().is_none_or(is_shown) {
            closed(&closing);
        }
    });
}
pub fn app_reloaded(app: &AppHandle, window: &str) {
    let shown = SHOWN.held().clone();
    let view = shown.and_then(|label| app.get_webview(&label));
    if view.is_some_and(|view| view.window().label() == window) {
        want(None);
        closed(app);
    }
}
fn closed(app: &AppHandle) {
    let Some(label) = taken() else {
        return;
    };
    orden_web::engine::devtools::let_go_of(&label);
    let Some(view) = app.get_webview(&label) else {
        return;
    };
    let _doing = orden_crashes::stall::doing("extension popup: closing");
    if orden_web::web_answers::answers(&view) {
        let _ = view.close();
    } else {
        orden_web::web_answers::said(app);
        orden_web::web_answers::put_away(&view);
        orden_web::web_answers::close_when_answering(app, label);
    }
}
fn went(app: &AppHandle, label: &str) {
    if is_shown(label) {
        closed(app);
        let _ = app.emit(SAID, Said::Closed);
    }
}
fn refused(url: &Url) -> bool {
    url.scheme() == "chrome-error"
}
const NOT_HERE: &str = "ERR_BLOCKED_BY_CLIENT";
const STARTS_HERE: &str = "It starts in this tab's web data when Orden next opens";
fn why(code: Option<&str>, elsewhere: bool) -> String {
    match code.map(str::trim).filter(|code| !code.is_empty()) {
        Some(NOT_HERE) if elsewhere => STARTS_HERE.to_owned(),
        Some(code) => format!("Chromium would not open this extension's popup: {code}"),
        None => "Chromium would not open this extension's popup".to_owned(),
    }
}
const CODE: &str = "(() => { const one = document.querySelector('.error-code'); return one ? one.textContent : '' })()";
fn failed(app: &AppHandle, view: &Webview, id: &str, elsewhere: bool) {
    let code = orden_web::engine::devtools::call(
        view,
        None,
        "Runtime.evaluate",
        &serde_json::json!({ "expression": CODE, "returnByValue": true }),
        Duration::from_secs(2),
    )
    .ok()
    .and_then(|said| said.get("result")?.get("value")?.as_str().map(str::to_owned));
    let problem = why(code.as_deref(), elsewhere);
    if problem != STARTS_HERE {
        super::went(id, Some(problem.clone()));
        super::changed(app);
    }
    let _ = app.emit(SAID, Said::Failed { problem });
    let (closing, label) = (app.clone(), view.label().to_owned());
    let _ = app.run_on_main_thread(move || went(&closing, &label));
}
fn blank() -> Result<Url, String> {
    "about:blank".parse().map_err(|_| "no blank page to start from".to_string())
}
const CLOSES: &str = "__ordenPopupCloses";
const TARGET: &str = include_str!("popup_target.js");
fn targeting(origin: &str, window: Option<i64>, over: Option<&str>) -> String {
    let said = |value: serde_json::Value| value.to_string();
    TARGET
        .replace("ORDEN_CLOSES", &said(CLOSES.into()))
        .replace("ORDEN_ORIGIN", &said(origin.into()))
        .replace("ORDEN_WINDOW", &said(window.into()))
        .replace("ORDEN_WANTED", &said(window.map_or(over, |_| None).unwrap_or_default().into()))
}
fn origin_of(address: &Url) -> String {
    format!("{}://{}", address.scheme(), address.host_str().unwrap_or_default())
}
fn closes_itself(name: Option<&str>) -> bool {
    name == Some(CLOSES)
}
fn window_of(page: &Webview, patience: Duration) -> Option<i64> {
    orden_web::engine::devtools::call(
        page,
        None,
        "Browser.getWindowForTarget",
        &serde_json::json!({}),
        patience,
    )
    .ok()?
    .get("windowId")?
    .as_i64()
}
fn sent(app: &AppHandle, view: &Webview, address: &Url, over: Option<(Webview, String)>) {
    let (app, view, address) = (app.clone(), view.clone(), address.clone());
    std::thread::spawn(move || {
        let patience = Duration::from_secs(2);
        let call = |method: &str, params: serde_json::Value| {
            orden_web::engine::devtools::call(&view, None, method, &params, patience)
        };
        let window = over.as_ref().and_then(|(page, _)| window_of(page, patience));
        let source =
            targeting(&origin_of(&address), window, over.as_ref().map(|(_, url)| url.as_str()));
        let label = view.label().to_owned();
        let _ = orden_web::engine::devtools::hear(&view, move |method, _, params| {
            if method == "Runtime.bindingCalled"
                && closes_itself(params.get("name").and_then(serde_json::Value::as_str))
            {
                let (closing, label) = (app.clone(), label.clone());
                let _ = app.run_on_main_thread(move || went(&closing, &label));
            }
        });
        if !is_shown(view.label()) {
            orden_web::engine::devtools::let_go_of(view.label());
            return;
        }
        let _ = call("Runtime.enable", serde_json::json!({}));
        let _ = call("Runtime.addBinding", serde_json::json!({ "name": CLOSES }));
        let _ = call("Page.enable", serde_json::json!({}));
        let _ =
            call("Page.addScriptToEvaluateOnNewDocument", serde_json::json!({ "source": source }));
        let _ = view.navigate(address);
        if !is_shown(view.label()) {
            orden_web::engine::devtools::let_go_of(view.label());
        }
    });
}
fn measure(app: &AppHandle, view: &Webview) {
    let mine = measuring();
    let mut shown = (pixels(SMALLEST), pixels(SMALLEST));
    for ask in 0.. {
        std::thread::sleep(Duration::from_millis(wait_before(ask)));
        if !is_shown(view.label()) || !still(mine) {
            return;
        }
        let Some((width, _, ratio)) = laid_out(view) else {
            continue;
        };
        let width = if width < NO_WIDTH { FLUID } else { width };
        let width = physical(width.clamp(SMALLEST, WIDEST), ratio).max(shown.0);
        if width != shown.0 {
            resized(app, view.label(), PhysicalSize::new(width, shown.1));
            std::thread::sleep(Duration::from_millis(30));
        }
        let Some((_, height, ratio)) = laid_out(view) else {
            continue;
        };
        let wanted = (width, physical(height.clamp(SMALLEST, TALLEST), ratio).max(shown.1));
        if wanted == shown {
            continue;
        }
        shown = wanted;
        resized(app, view.label(), PhysicalSize::new(shown.0, shown.1));
        let ui = orden_web::page_scale::of(&view.window()).unwrap_or(1.0);
        let (width, height) = panel(shown, ui);
        let _ = app.emit(SAID, Said::Size { width, height });
    }
}
fn physical(css: f64, ratio: f64) -> u32 {
    pixels(css * sane(ratio))
}
fn panel((width, height): (u32, u32), ui: f64) -> (u32, u32) {
    let ui = sane(ui);
    (pixels(f64::from(width) / ui), pixels(f64::from(height) / ui))
}
fn sane(ratio: f64) -> f64 {
    if ratio.is_finite() && ratio > 0.0 {
        ratio
    } else {
        1.0
    }
}
fn resized(app: &AppHandle, label: &str, size: PhysicalSize<u32>) {
    let (sizing, label) = (app.clone(), label.to_owned());
    let _ = app.run_on_main_thread(move || {
        if let Some(view) = answering(&sizing).filter(|view| view.label() == label) {
            match placed_at(&label) {
                Some(at) => {
                    let _ = view.set_bounds(bounds(at, size));
                }
                None => {
                    let _ = view.set_size(size);
                }
            }
        }
    });
}
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn pixels(length: f64) -> u32 {
    length.ceil().max(0.0) as u32
}
const ASK: &str = "(() => { const root = document.documentElement, body = document.body, own = root.getAttribute('style'); root.removeAttribute('style'); const size = [Math.max(root.scrollWidth, body ? body.scrollWidth : 0), Math.max(root.scrollHeight, body ? body.scrollHeight : 0)]; if (own !== null) root.setAttribute('style', own); return JSON.stringify([...size, devicePixelRatio]) })()";
fn laid_out(view: &Webview) -> Option<(f64, f64, f64)> {
    let said = evaluated(view)?;
    serde_json::from_str(&said).ok()
}
fn evaluated(view: &Webview) -> Option<String> {
    let said = orden_web::engine::devtools::call(
        view,
        None,
        "Runtime.evaluate",
        &serde_json::json!({ "expression": ASK, "returnByValue": true }),
        Duration::from_secs(2),
    )
    .ok()?;
    said.get("result")?.get("value")?.as_str().map(str::to_owned)
}
#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_label() -> String {
        orden_web::web_tabs::own_page(KIND)
    }

    #[test]
    fn a_popup_is_asked_its_size_for_as_long_as_it_is_open() {
        assert_eq!((0..4).map(wait_before).collect::<Vec<_>>(), [0, 150, 350, 700]);
        assert!((4..1000).all(|ask| wait_before(ask) == AGAIN_EVERY));
    }
    #[test]
    fn every_popup_has_a_name_of_its_own_that_is_never_a_tab_s() {
        let (first, second) = (fresh_label(), fresh_label());
        assert_ne!(first, second);
        assert!(!orden_web::web_tabs::is_page(&first) && !orden_web::web_tabs::is_page(&second));
    }
    #[test]
    fn the_popup_that_is_open_is_closed_once() {
        let (open, other) = (fresh_label(), fresh_label());
        *SHOWN.held() = Some(open.clone());
        assert!(is_shown(&open));
        assert!(!is_shown(&other));
        assert_eq!(taken().as_deref(), Some(open.as_str()));
        assert_eq!(taken(), None);
        assert!(!is_shown(&open));
    }
    #[test]
    fn a_reload_of_the_window_closes_the_popup_open_over_it() {
        let source = include_str!("popup.rs").replace('\r', "");
        let reloaded = &source[source.find("pub fn app_reloaded(").expect("app_reloaded")..];
        let reloaded = &reloaded[..reloaded.find("\n}\n").expect("its end")];
        assert!(reloaded.contains("view.window().label() == window"));
        assert!(reloaded.contains("want(None);") && reloaded.contains("closed(app);"));
        let lib = include_str!("../../../../src/lib.rs").replace('\r', "");
        let orphans = lib.find("orden_web::web_orphans::app_reloaded(").expect("the reload");
        let after = &lib[orphans..orphans + 300];
        assert!(after.contains("orden_extensions::extensions::popup::app_reloaded("));
    }
    #[test]
    fn nothing_reaches_the_popup_without_asking_its_browser_first() {
        let source = include_str!("popup.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let calls = ["add_child(", ".set_position(", ".set_size(", ".set_bounds(", ".close()"];
        let mut checked = 0;
        let starts = ["\nfn ", "\npub fn ", "\npub async fn "];
        for body in starts.iter().flat_map(|start| code.split(start).skip(1)) {
            let body = body.split("\n}\n").next().unwrap_or(body);
            if calls.iter().any(|call| body.contains(call)) {
                checked += 1;
                assert!(
                    body.contains("answering(") || body.contains("answers("),
                    "a call into the popup's browser that does not ask it first: {}",
                    body.lines().next().unwrap_or_default()
                );
            }
        }
        assert!(checked >= 4, "the scan found the calls it is about ({checked})");
    }
    #[test]
    fn a_popup_closed_or_opened_again_before_it_was_built_is_never_built() {
        let first = fresh_label();
        want(Some(first.clone()));
        assert!(is_wanted(&first));
        let second = fresh_label();
        want(Some(second.clone()));
        assert!(!is_wanted(&first) && is_wanted(&second));
        want(None);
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
            why(Some("ERR_BLOCKED_BY_CLIENT"), false),
            "Chromium would not open this extension's popup: ERR_BLOCKED_BY_CLIENT"
        );
        assert_eq!(why(Some(" ERR_BLOCKED_BY_CLIENT "), true), STARTS_HERE);
        assert_eq!(
            why(Some("ERR_FILE_NOT_FOUND"), true),
            "Chromium would not open this extension's popup: ERR_FILE_NOT_FOUND"
        );
        assert_eq!(why(Some("  "), true), "Chromium would not open this extension's popup");
        assert_eq!(why(None, false), "Chromium would not open this extension's popup");
        let said = serde_json::to_value(Said::Failed { problem: why(None, false) }).expect("said");
        assert_eq!(said["kind"], "failed");
        assert_eq!(said["problem"], "Chromium would not open this extension's popup");
    }
    #[test]
    fn a_popup_opens_in_the_web_data_of_the_tab_it_was_opened_from() {
        let source = include_str!("popup.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert_eq!(code.matches("web_store(").count(), 1);
        assert!(code.contains("web_store(builder, &app, store.as_deref())"));
        assert!(!code.contains("let _ = store;"));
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
        assert_eq!(origin_of(&address), origin);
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
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert!(code.contains("\"Browser.getWindowForTarget\""));
        let opening = code.split("pub async fn extension_popup_open(").nth(1).unwrap_or_default();
        let opening = opening.split("\n}\n").next().unwrap_or_default();
        let private =
            opening.find("is_private(page.label())").expect("a private page is told nothing");
        let told = opening.find("over = page.url()").expect("the page under the popup");
        assert!(private < told);
    }
    #[test]
    fn a_popup_that_closes_itself_closes_its_panel_instead_of_leaving_it_black() {
        assert!(closes_itself(Some(CLOSES)));
        assert!(!closes_itself(Some("__ordenOther")) && !closes_itself(None));
        let source = include_str!("popup.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("\nfn sent(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or(body);
        let heard = body.find("devtools::hear(").expect("the popup's own close is heard");
        let gone =
            body.find("if !is_shown(view.label())").expect("a popup closed meanwhile is let go");
        let kept = body.find("\"Runtime.enable\"").expect("its close outlives the page's process");
        let bound = body.find("\"Runtime.addBinding\"").expect("the popup is given its close");
        let scripted = body.find("Page.addScriptToEvaluateOnNewDocument").expect("its script");
        let navigated = body.find("view.navigate(address)").expect("its page");
        assert!(
            heard < gone && gone < kept && kept < bound && bound < scripted && scripted < navigated
        );
        let after = &body[navigated..];
        let again = after.find("if !is_shown(view.label())").expect("closed while it was told");
        let freed = after.find("devtools::let_go_of(view.label())").expect("its agent is let go");
        assert!(again < freed, "{after}");
        assert!(body.contains("went(&closing, &label)"));
        let closing = code.split("\nfn closed(").nth(1).unwrap_or_default();
        let closing = closing.split("\n}\n").next().unwrap_or_default();
        let taken = closing.find("taken()").expect("the popup shown");
        let released = closing.find("devtools::let_go_of(&label)").expect("its agent is let go");
        assert!(taken < released);
    }
    #[test]
    fn the_panel_under_the_button_is_as_large_as_the_popup_at_every_scale_the_two_can_have() {
        for ratio in [1.0, 1.25, 1.5, 1.75, 2.0, 3.0] {
            for ui in [1.0, 1.1, 1.25, 1.5, 1.875, 2.0, 2.5, 3.0] {
                for css in [25.0, 99.5, 380.0, 417.3, 600.0, 800.0] {
                    let drawn = physical(css, ratio);
                    let (width, height) = panel((drawn, drawn), ui);
                    assert_eq!(width, height);
                    let under = f64::from(width) * ui;
                    assert!(
                        under >= f64::from(drawn) && under < f64::from(drawn) + ui,
                        "a {css} px popup at {ratio} under a panel at {ui}: {drawn} drawn, {under} held"
                    );
                }
            }
        }
        assert_eq!(physical(100.0, f64::NAN), 100);
        assert_eq!(panel((100, 50), 0.0), (100, 50));
    }
    #[test]
    fn a_popup_is_never_moved_or_sized_by_half_so_where_its_window_was_never_wins() {
        let source = include_str!("popup.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert!(!code.contains(".set_position("));
        assert_eq!(code.matches(".set_size(").count(), 1);
        assert!(code.contains("match placed_at(&label)"));
        assert!(code.contains("place_at(&label, at);"));
        assert!(code.contains("place_at(view.label(), at);"));
        let (one, other) = (fresh_label(), fresh_label());
        place_at(&one, PhysicalPosition::new(10.0, 20.0));
        assert_eq!(placed_at(&one), Some(PhysicalPosition::new(10.0, 20.0)));
        assert_eq!(placed_at(&other), None);
    }
    #[test]
    fn a_popup_is_never_put_where_its_panel_is_not_drawn() {
        let rect = |x: f64, y: f64, width: f64, height: f64| Rect { x, y, width, height };
        assert!(laid(&rect(640.0, 75.0, 25.0, 25.0)));
        assert!(laid(&rect(0.0, 0.0, 1.0, 1.0)));
        for hidden in [
            rect(0.0, 0.0, 0.0, 0.0),
            rect(640.0, 75.0, 0.0, 25.0),
            rect(640.0, 75.0, 25.0, -1.0),
            rect(f64::NAN, 75.0, 25.0, 25.0),
            rect(640.0, 75.0, f64::INFINITY, 25.0),
        ] {
            assert!(!laid(&hidden), "{hidden:?}");
        }
        let source = include_str!("popup.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        for name in ["pub async fn extension_popup_open(", "pub fn extension_popup_place("] {
            let body = code.split(name).nth(1).unwrap_or_default();
            let start = body.split_once(") ").map(|(_, rest)| rest).unwrap_or_default();
            assert!(start.lines().nth(1).unwrap_or_default().contains("if !laid(&rect)"), "{name}");
        }
    }
    #[test]
    fn a_newer_measuring_ends_the_older() {
        let first = measuring();
        assert!(still(first));
        let second = measuring();
        assert!(!still(first) && still(second));
    }
}
