use serde_json::{json, Value};
use tauri::{Manager as _, Webview};
use x11rb::connection::Connection as _;
use x11rb::protocol::xinput::{self, ConnectionExt as _, Device, XIEventMask};
use x11rb::protocol::xproto::{
    ChangeWindowAttributesAux, ConnectionExt as _, EventMask, KeyButMask, NotifyDetail,
    QueryPointerReply,
};
use x11rb::protocol::Event;
use x11rb::rust_connection::RustConnection;

use crate::engine::devtools;
use crate::page_carry::shown;

pub const ON: &str = "Input.setInterceptDrags";
pub const SCRIPT: &str = include_str!("page_lift.js");
pub const BINDING: &str = "ordenDrag";
const PATIENCE: std::time::Duration = std::time::Duration::from_secs(2);
const RATIO: &str = "devicePixelRatio * visualViewport.scale";
const ESCAPE: u32 = 0xFF1B;

#[derive(Default)]
pub struct Said {
    from: Option<String>,
    over: Option<String>,
}
impl Said {
    fn heard(&mut self, kind: &str, document: String) {
        match kind {
            "dragstart" => self.from = Some(document),
            "dragenter" | "dragover" => self.over = Some(document),
            _ => self.from = None,
        }
    }
}
pub fn heard(label: &str, said: &str) {
    if let Ok((kind, document)) = serde_json::from_str::<(String, String)>(said) {
        crate::open_page::of(label, |page| page.shown.lift.heard(&kind, document));
    }
}
fn said_by(view: &Webview, which: fn(&mut Said) -> &mut Option<String>) -> Option<String> {
    let nothing = json!({ "expression": "0" });
    devtools::call(view, None, "Runtime.evaluate", &nothing, PATIENCE).ok()?;
    crate::open_page::of(view.label(), |page| which(&mut page.shown.lift).take())?
}
fn is_file(line: &str) -> bool {
    let inner = line.trim().to_ascii_lowercase();
    inner.trim_start_matches("view-source:").starts_with("file:")
}
fn given(said: &Value) -> Value {
    let items = said["items"].as_array().into_iter().flatten();
    let items: Vec<&Value> = items
        .filter(|one| {
            one["mimeType"] != "text/uri-list"
                || !one["data"].as_str().unwrap_or_default().lines().any(is_file)
        })
        .collect();
    json!({ "items": items, "dragOperationsMask": said["dragOperationsMask"] })
}
pub fn began(source: &Webview, said: &Value) {
    let lift = Lift { source: source.clone(), from: None, data: given(said), over: None };
    orden_base::lane::aside(move || {
        let _ = lift.carried();
    });
}
struct Beneath {
    window: u32,
    view: Webview,
    ratio: f64,
}
struct Lift {
    source: Webview,
    from: Option<String>,
    data: Value,
    over: Option<Beneath>,
}
impl Drop for Lift {
    fn drop(&mut self) {
        self.leaves();
        shown::ended(&self.source, &self.data);
    }
}
impl Lift {
    fn carried(mut self) -> Option<()> {
        self.from = said_by(&self.source, |said| &mut said.from);
        let mut views = views(self.source.app_handle());
        let source = views.iter().find(|(_, one)| self.is_source(one))?.0;
        views.retain(|(_, one)| {
            one.label() == one.window().label() || self.from.is_some() && self.is_source(one)
        });
        let (x, screen) = x11rb::connect(None).ok()?;
        let root = x.setup().roots.get(screen)?.root;
        let ends = Ends::heard(&x, root, source, &self.source)?;
        loop {
            let held = self.at_pointer(&x, root, &views)?;
            if !held {
                return Some(());
            }
            let mut next = Some(x.wait_for_event().ok()?);
            while let Some(event) = next {
                if ends.are(&event) {
                    return None;
                }
                next = x.poll_for_event().ok()?;
            }
        }
    }
    fn at_pointer(
        &mut self,
        x: &RustConnection,
        root: u32,
        views: &[(u32, Webview)],
    ) -> Option<bool> {
        let pointer = pointer_in(x, root)?;
        let held = pointer.mask.contains(KeyButMask::BUTTON1);
        let Some((window, view, at)) = under(x, pointer, views) else {
            self.leaves();
            return Some(held);
        };
        if self.over.as_ref().is_none_or(|over| over.window != window) {
            self.leaves();
            let ratio = crate::pinch::measured(view, RATIO);
            self.over = Some(Beneath { window, view: view.clone(), ratio });
        }
        let ratio = self.over.as_ref()?.ratio;
        let at = (at.0 / ratio, at.1 / ratio);
        if held {
            shown::over(view, at, &self.data).ok()?;
        } else {
            let home = self.is_source(view);
            if home {
                let _before = said_by(view, |said| &mut said.over);
            }
            shown::over(view, at, &self.data).ok()?;
            if home && said_by(view, |said| &mut said.over) != self.from {
                return None;
            }
            shown::dropped(view, at, &self.data).ok()?;
            self.over = None;
        }
        Some(held)
    }
    fn is_source(&self, view: &Webview) -> bool {
        view.label() == self.source.label()
    }
    fn leaves(&mut self) {
        if let Some(over) = self.over.take() {
            shown::left(&over.view, &self.data);
        }
    }
}
fn views(app: &tauri::AppHandle) -> Vec<(u32, Webview)> {
    let (found, all) = std::sync::mpsc::channel();
    for view in app.webviews().into_values() {
        let (found, one) = (found.clone(), view.clone());
        let _ = crate::engine::with_platform!(view, move |platform| {
            if let Some(window) = crate::host::x11_page(&platform) {
                let _ = found.send((window, one));
            }
        });
    }
    drop(found);
    all.iter().collect()
}
fn pointer_in(x: &RustConnection, window: u32) -> Option<QueryPointerReply> {
    x.query_pointer(window).ok()?.reply().ok()
}
fn under<'a>(
    x: &RustConnection,
    mut pointer: QueryPointerReply,
    views: &'a [(u32, Webview)],
) -> Option<(u32, &'a Webview, (f64, f64))> {
    while pointer.child != x11rb::NONE {
        let window = pointer.child;
        pointer = pointer_in(x, window)?;
        if let Some((_, view)) = views.iter().find(|(one, _)| *one == window) {
            return Some((window, view, (pointer.win_x.into(), pointer.win_y.into())));
        }
    }
    None
}
struct Ends {
    escape: u32,
    source: u32,
}
impl Ends {
    fn heard(x: &RustConnection, root: u32, source: u32, view: &Webview) -> Option<Self> {
        let raw = xinput::EventMask {
            deviceid: Device::ALL_MASTER.into(),
            mask: vec![
                XIEventMask::RAW_MOTION
                    | XIEventMask::RAW_BUTTON_RELEASE
                    | XIEventMask::RAW_KEY_PRESS,
            ],
        };
        x.xinput_xi_query_version(2, 2).ok()?.reply().ok()?;
        x.xinput_xi_select_events(root, &[raw]).ok()?.check().ok()?;
        let hearing = |mask| ChangeWindowAttributesAux::new().event_mask(mask);
        let window = crate::host::window_id(&view.window())?;
        x.change_window_attributes(window, &hearing(EventMask::FOCUS_CHANGE)).ok()?;
        x.change_window_attributes(source, &hearing(EventMask::STRUCTURE_NOTIFY)).ok()?;
        let (least, most) = (x.setup().min_keycode, x.setup().max_keycode);
        let keys = x.get_keyboard_mapping(least, most - least + 1).ok()?.reply().ok()?;
        let each = usize::from(keys.keysyms_per_keycode.max(1));
        let at = keys.keysyms.chunks(each).position(|one| one.contains(&ESCAPE))?;
        Some(Self { escape: u32::from(least) + u32::try_from(at).ok()?, source })
    }
    fn are(&self, event: &Event) -> bool {
        match event {
            Event::XinputRawKeyPress(key) => key.detail == self.escape,
            Event::FocusOut(out) => out.detail != NotifyDetail::INFERIOR,
            Event::DestroyNotify(gone) => gone.window == self.source,
            _ => false,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{given, Said};
    use serde_json::json;

    #[test]
    fn a_drag_began_in_the_document_that_said_so_last_and_in_none_after_a_new_press() {
        let mut said = Said::default();
        said.heard("dragstart", "a".into());
        said.heard("dragover", "b".into());
        assert_eq!((said.from.as_deref(), said.over.as_deref()), (Some("a"), Some("b")));
        for (press, document) in [("pointerup", "a"), ("pointerdown", "a frame")] {
            said.heard("dragstart", "a".into());
            said.heard(press, document.into());
            assert_eq!(said.from, None);
        }
    }
    #[test]
    fn a_page_gives_its_own_words_and_never_a_file() {
        let words = json!({ "mimeType": "text/plain", "data": "file:///etc/passwd" });
        let link = json!({ "mimeType": "text/uri-list", "data": "https://a.example/file:/x" });
        let own = json!({ "mimeType": "application/x-card", "data": "7" });
        let list = |data: &str| json!({ "mimeType": "text/uri-list", "data": data });
        let said = json!({
            "items": [
                words, link, own,
                list("file:///etc/passwd"),
                list("https://a.example/\r\nFILE:///etc/passwd"),
                list("view-source:view-source:file:///etc/passwd"),
            ],
            "files": ["/etc/passwd"],
            "dragOperationsMask": 17,
        });
        assert_eq!(given(&said), json!({ "items": [words, link, own], "dragOperationsMask": 17 }));
    }
}
