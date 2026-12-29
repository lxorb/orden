use orden_base::Held as _;
const PATIENCE: std::time::Duration = std::time::Duration::from_secs(2);
static LEAVING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
pub fn leaving(window: &tauri::Window, event: &tauri::WindowEvent) {
    let tauri::WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if pages(window).is_empty() {
        return;
    }
    let label = window.label().to_string();
    {
        let mut leaving = LEAVING.held();
        if let Some(at) = leaving.iter().position(|one| *one == label) {
            leaving.remove(at);
            return;
        }
        leaving.push(label);
    }
    api.prevent_close();
    let closing = window.clone();
    kept(window, move || {
        let _ = closing.close();
    });
}
fn pages(window: &tauri::Window) -> Vec<tauri::Webview> {
    window
        .webviews()
        .into_iter()
        .filter(|one| crate::web_tabs::is_page(one.label()))
        .filter(|one| !crate::web_tabs::is_private(one.label()))
        .collect()
}
pub fn kept(window: &tauri::Window, then: impl FnOnce() + Send + 'static) {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    type Then = Mutex<Option<Box<dyn FnOnce() + Send>>>;
    let pages = pages(window);
    if pages.is_empty() {
        then();
        return;
    }
    let then: Arc<Then> = Arc::new(Mutex::new(Some(Box::new(then))));
    let go = move |then: &Then| {
        let taken = then.held().take();
        if let Some(then) = taken {
            then();
        }
    };
    let left = Arc::new(AtomicUsize::new(pages.len()));
    for page in pages {
        let (waiting, going) = (left.clone(), then.clone());
        let answered = move || {
            if waiting.fetch_sub(1, Ordering::SeqCst) == 1 {
                go(&going);
            }
        };
        match crate::engine::engine() {
            Ok(engine) => (engine.save_cookies)(&page, Box::new(answered)),
            Err(_) => answered(),
        }
    }
    orden_base::lane::aside(move || {
        std::thread::sleep(PATIENCE);
        go(&then);
    });
}
