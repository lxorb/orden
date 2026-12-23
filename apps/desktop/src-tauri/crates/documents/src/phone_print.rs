use objc2::{AllocAnyThread, MainThreadMarker};
use objc2_foundation::NSString;
use objc2_ui_kit::{UIMarkupTextPrintFormatter, UIPrintInfo, UIPrintInteractionController};

#[tauri::command]
pub fn print_page(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let (_, bytes) =
        orden_base::sent::raw_sent::<serde_json::Value>(request.headers(), request.body())?;
    let html = String::from_utf8(bytes.into_owned())
        .map_err(|_| "the page to print is not text".to_owned())?;
    app.run_on_main_thread(move || {
        if let Some(main) = MainThreadMarker::new() {
            shown(main, &html);
        }
    })
    .map_err(|error| error.to_string())
}
#[allow(unsafe_code)]
fn shown(main: MainThreadMarker, html: &str) {
    let page = UIMarkupTextPrintFormatter::initWithMarkupText(
        UIMarkupTextPrintFormatter::alloc(),
        &NSString::from_str(html),
    );
    let info = UIPrintInfo::printInfo(main);
    info.setJobName(&NSString::from_str(&title_of(html)));
    let controller = UIPrintInteractionController::sharedPrintController(main);
    controller.setPrintInfo(Some(&info));
    controller.setPrintFormatter(Some(&page));
    unsafe { controller.presentAnimated_completionHandler(true, std::ptr::null_mut()) };
}
fn title_of(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    lower
        .find("<title>")
        .map(|at| at + "<title>".len())
        .and_then(|from| html.get(from..from + lower.get(from..)?.find("</title>")?))
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or("Orden")
        .to_owned()
}
#[cfg(test)]
mod tests {
    use super::title_of;
    #[test]
    fn a_print_is_named_after_its_page() {
        assert_eq!(title_of("<html><head><TITLE> Trip </TITLE></head>"), "Trip");
        assert_eq!(title_of("<p>no title</p>"), "Orden");
        assert_eq!(title_of("<title></title>"), "Orden");
    }
}
