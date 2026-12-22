use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewBuilder};

use orden_base::letters::{is_blank, is_format};
use orden_base::paths::{config_dir, is_reserved};
use orden_base::Held as _;

const MOVED: &str = "orden://web-download";
const DOWNLOADS_DIR: &str = "ORDEN_DOWNLOADS_DIR";
const LONGEST_NAME: usize = 180;
const LONGEST_EXTENSION: usize = 32;
const KEPT: usize = 30;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Going,
    Done,
    Failed,
    Cancelled,
}
impl Download {
    fn writing(&self) -> bool {
        self.state == State::Going || (self.state == State::Cancelled && !self.ended)
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct Download {
    id: u64,
    tab: String,
    url: String,
    name: String,
    state: State,
    received: u64,
    total: Option<u64>,
    path: PathBuf,
    #[serde(skip)]
    page: String,
    #[serde(skip)]
    ended: bool,
}
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Kept {
    id: u64,
    tab: String,
    url: String,
    name: String,
    state: State,
    received: u64,
    total: Option<u64>,
    path: PathBuf,
}
fn kept(list: &[Download]) -> Vec<Kept> {
    let ended: Vec<&Download> =
        list.iter().filter(|one| matches!(one.state, State::Done | State::Failed)).collect();
    ended[ended.len().saturating_sub(KEPT)..]
        .iter()
        .map(|one| Kept {
            id: one.id,
            tab: one.tab.clone(),
            url: one.url.clone(),
            name: one.name.clone(),
            state: one.state,
            received: one.received,
            total: one.total,
            path: one.path.clone(),
        })
        .collect()
}
static ENDED: orden_base::kept::Kept<Vec<Kept>> =
    orden_base::kept::Kept::new("downloads.json", |_, _| Vec::new());
fn joined(earlier: &mut Vec<Kept>, list: &[Download]) {
    let now = kept(list);
    earlier.retain(|one| now.iter().all(|other| other.id != one.id));
    earlier.extend(now);
    earlier.drain(..earlier.len().saturating_sub(KEPT));
}
fn read_kept(kept: Vec<Kept>, there: impl Fn(&Path) -> bool) -> Vec<Download> {
    kept.into_iter()
        .filter(|one| matches!(one.state, State::Done | State::Failed))
        .filter(|one| one.state != State::Done || there(&one.path))
        .map(|one| Download {
            id: one.id,
            tab: one.tab,
            url: one.url,
            name: one.name,
            state: one.state,
            received: one.received,
            total: one.total,
            path: one.path,
            page: String::new(),
            ended: true,
        })
        .collect()
}
#[derive(Default)]
pub struct Downloads {
    held: Mutex<Vec<Download>>,
    lingering: Mutex<HashSet<String>>,
}
impl Downloads {
    fn busy(&self, page: &str) -> bool {
        self.held
            .lock()
            .is_ok_and(|held| held.iter().any(|one| one.page == page && one.state == State::Going))
    }
    fn start(&self, page: &str, url: &str, suggested: &Path, folder: &Path) -> Option<Download> {
        let name = clean_name(suggested.file_name().unwrap_or_default());
        let mut held = self.held.lock().ok()?;
        let path = free_path(folder, &name, |one| {
            on_disk(one) || held.iter().any(|other| other.writing() && same_path(&other.path, one))
        });
        let made = Download {
            id: held.last().map_or(1, |last| last.id + 1).max(now_ms()),
            tab: crate::web_tabs::opened_for(page).unwrap_or_default().to_string(),
            url: url.to_string(),
            name: path
                .file_name()
                .map_or_else(|| name.clone(), |one| one.to_string_lossy().into_owned()),
            state: State::Going,
            received: 0,
            total: None,
            path,
            page: page.to_string(),
            ended: false,
        };
        held.push(made.clone());
        Some(made)
    }
    fn finish(&self, url: &str, path: Option<&Path>, success: bool) -> Option<Download> {
        let mut held = self.held.lock().ok()?;
        let one = held.iter_mut().find(|one| {
            one.writing()
                && match path {
                    Some(path) => same_path(&one.path, path),
                    None => one.url == url,
                }
        })?;
        if one.state == State::Cancelled {
            one.ended = true;
            if success {
                let _ = std::fs::remove_file(&one.path);
            }
            return None;
        }
        one.state = if success { State::Done } else { State::Failed };
        if success {
            one.received = one.total.unwrap_or(one.received);
        }
        Some(one.clone())
    }
    fn moved(&self, path: &Path, received: u64, total: Option<u64>) -> Option<Download> {
        let mut held = self.held.lock().ok()?;
        let one =
            held.iter_mut().find(|one| one.state == State::Going && same_path(&one.path, path))?;
        one.received = received;
        one.total = total.or(one.total);
        Some(one.clone())
    }
    fn going_from(&self, page: &str, url: &str, taken: &[u64]) -> Option<(u64, PathBuf)> {
        self.held.lock().ok().and_then(|held| {
            held.iter()
                .filter(|one| one.page == page && one.url == url)
                .find(|one| one.state == State::Going && !taken.contains(&one.id))
                .map(|one| (one.id, one.path.clone()))
        })
    }
    fn going_to(&self, id: u64) -> Option<PathBuf> {
        self.held.lock().ok().and_then(|held| {
            held.iter()
                .find(|one| one.id == id && one.state == State::Going)
                .map(|one| one.path.clone())
        })
    }
    fn cancelled(&self, id: u64) -> Option<Download> {
        let mut held = self.held.lock().ok()?;
        let one = held.iter_mut().find(|one| one.id == id && one.state == State::Going)?;
        one.state = State::Cancelled;
        Some(one.clone())
    }
    fn saved(&self, id: u64) -> Result<PathBuf, String> {
        self.held
            .lock()
            .ok()
            .and_then(|held| {
                held.iter()
                    .find(|one| one.id == id && one.state == State::Done)
                    .map(|one| one.path.clone())
            })
            .ok_or_else(|| "that download is not in the folder".to_string())
    }
}
fn held(app: &AppHandle) -> tauri::State<'_, Downloads> {
    if app.try_state::<Downloads>().is_none() {
        app.manage(Downloads::default());
    }
    app.state::<Downloads>()
}
static RESTORED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
fn restore(app: &AppHandle) {
    if RESTORED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let earlier = match config_dir(app).and_then(|dir| ENDED.read(&dir)) {
        Ok(earlier) => read_kept(earlier, on_disk),
        Err(why) => return orden_base::logs::say(app, "warn", &format!("downloads: {why}")),
    };
    handed(app, &earlier);
    let downloads = held(app);
    let mut list = downloads.held.held();
    let fresh: Vec<Download> =
        earlier.into_iter().filter(|one| list.iter().all(|other| other.id != one.id)).collect();
    list.splice(0..0, fresh);
}
fn handed(app: &AppHandle, ended: &[Download]) {
    let whole: Vec<PathBuf> =
        ended.iter().filter(|one| one.state == State::Done).map(|one| one.path.clone()).collect();
    orden_documents::dropped_paths::dropped(app, &whole);
}
fn keep(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let done = config_dir(&app).and_then(|dir| {
            ENDED.update(&dir, |earlier| {
                joined(earlier, &held(&app).held.held());
                Ok(())
            })
        });
        if let Err(why) = done {
            orden_base::logs::say(&app, "warn", &format!("downloads: {why}"));
        }
    });
}
fn same_path(one: &Path, other: &Path) -> bool {
    one.as_os_str().to_string_lossy().eq_ignore_ascii_case(&other.as_os_str().to_string_lossy())
}
pub fn clean_name(suggested: &OsStr) -> String {
    let replaced: String = suggested
        .to_string_lossy()
        .chars()
        .map(|one| {
            if one.is_control()
                || is_format(one)
                || is_blank(one)
                || matches!(one, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                one
            }
        })
        .collect();
    let mut was_space = false;
    let replaced: String = replaced
        .chars()
        .filter(|one| {
            let again = was_space && *one == ' ';
            was_space = *one == ' ';
            !again
        })
        .collect();
    let trimmed = replaced.trim().trim_start_matches(['.', ' ']).trim_end_matches(['.', ' ']);
    let name = if trimmed.is_empty() { "download" } else { trimmed };
    let (stem, ext) = split_extension(name);
    let stem = if is_reserved(stem) { format!("_{stem}") } else { stem.to_string() };
    let (stem, ext) =
        if ext.len() > LONGEST_EXTENSION { (format!("{stem}{ext}"), "") } else { (stem, ext) };
    let room = LONGEST_NAME.saturating_sub(ext.len()).max(1);
    if stem.len() <= room {
        return format!("{stem}{ext}");
    }
    let mut end = room;
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{ext}", stem[..end].trim_end_matches(['.', ' ']))
}
fn split_extension(name: &str) -> (&str, &str) {
    let Some(dot) = name.rfind('.').filter(|&at| at > 0) else {
        return (name, "");
    };
    let (stem, ext) = name.split_at(dot);
    let compressed =
        [".gz", ".bz2", ".xz", ".z", ".zst"].iter().any(|one| ext.eq_ignore_ascii_case(one));
    if compressed {
        if let Some(inner) = stem.rfind('.').filter(|&at| at > 0) {
            if stem[inner..].eq_ignore_ascii_case(".tar") {
                return name.split_at(inner);
            }
        }
    }
    (stem, ext)
}
pub fn on_disk(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}
pub fn free_path(folder: &Path, name: &str, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let first = folder.join(name);
    if !taken(&first) {
        return first;
    }
    let (stem, ext) = split_extension(name);
    (1..=u32::MAX)
        .map(|count| folder.join(format!("{stem} ({count}){ext}")))
        .find(|one| !taken(one))
        .unwrap_or(first)
}
pub fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(named) = orden_base::paths::folder_named(std::env::var_os(DOWNLOADS_DIR).as_deref())
    {
        return Ok(named);
    }
    app.path()
        .download_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|error| format!("could not find the downloads folder: {error}"))
}
pub fn saving<R: Runtime>(
    builder: WebviewBuilder<R>,
    app: &AppHandle,
    page: &str,
    window: &str,
) -> WebviewBuilder<R> {
    let app = app.clone();
    let page = page.to_string();
    let window = window.to_string();
    builder.on_download(move |_view, event| heard(&app, &page, &window, event))
}
fn heard(app: &AppHandle, page: &str, window: &str, event: DownloadEvent<'_>) -> bool {
    let downloads = held(app);
    let said = match event {
        DownloadEvent::Requested { url, destination } => {
            let Ok(folder) = folder(app) else {
                return true;
            };
            let _ = std::fs::create_dir_all(&folder);
            let made = downloads.start(page, url.as_str(), destination, &folder);
            if let Some(made) = &made {
                destination.clone_from(&made.path);
            }
            made
        }
        DownloadEvent::Finished { url, path, success } => {
            let ended = downloads.finish(url.as_str(), path.as_deref(), success);
            if let Some(one) = &ended {
                handed(app, std::slice::from_ref(one));
                settle(app, &one.page);
                keep(app);
            }
            ended
        }
        _ => None,
    };
    if let Some(one) = said {
        let _ = app.emit_to(window, MOVED, one);
    }
    true
}
pub fn linger(app: &AppHandle, page: &str) -> bool {
    let downloads = held(app);
    if !downloads.busy(page) {
        return false;
    }
    if let Ok(mut lingering) = downloads.lingering.lock() {
        lingering.insert(page.to_string());
    }
    true
}
pub fn lingers(app: &AppHandle, page: &str) -> bool {
    held(app).lingering.lock().is_ok_and(|lingering| lingering.contains(page))
}
pub fn revive(app: &AppHandle, page: &str) -> bool {
    held(app).lingering.lock().is_ok_and(|mut lingering| lingering.remove(page))
}
fn settle(app: &AppHandle, page: &str) {
    let closing = app.clone();
    let page = page.to_string();
    let _ = app.run_on_main_thread(move || {
        if !held(&closing).busy(&page) && revive(&closing, &page) {
            crate::web_tabs::close_page(&closing, &page);
        }
    });
}
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| u64::try_from(since.as_millis()).unwrap_or(u64::MAX))
}
#[tauri::command(async)]
pub fn web_downloads(app: AppHandle) -> Vec<Download> {
    restore(&app);
    held(&app).held.lock().map(|held| held.clone()).unwrap_or_default()
}
#[tauri::command]
pub async fn web_download_open(app: AppHandle, id: u64) -> Result<(), String> {
    let path = held(&app).saved(id)?;
    orden_base::lane::off_the_runtime(move || orden_base::outside::open(&path))
        .await
        .map_err(|error| format!("that file could not be opened: {error}"))
}
#[tauri::command(async)]
pub fn web_download_cancel(webview: tauri::Webview, id: u64) {
    let app = webview.app_handle();
    let Some(stopped) = held(app).cancelled(id) else {
        return;
    };
    let _ = app.run_on_main_thread(move || progress::cancel(id));
    settle(app, &stopped.page);
    let _ = app.emit_to(webview.window().label(), MOVED, stopped);
}
mod progress {
    use orden_base::Held as _;
    use std::sync::{LazyLock, Mutex, OnceLock};

    use serde_json::{json, Value};
    use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

    use super::{held, MOVED};

    struct Begun {
        guid: String,
        url: String,
        view: String,
        id: Option<u64>,
    }
    static BEGUN: LazyLock<Mutex<Vec<Begun>>> = LazyLock::new(Mutex::default);
    static APP: OnceLock<AppHandle> = OnceLock::new();
    fn matched(begun: &mut [Begun], at: usize) -> Option<u64> {
        if let Some(id) = begun[at].id {
            return Some(id);
        }
        let app = APP.get()?;
        let taken: Vec<u64> = begun.iter().filter_map(|one| one.id).collect();
        let (id, _) = held(app).going_from(&begun[at].view, &begun[at].url, &taken)?;
        begun[at].id = Some(id);
        Some(id)
    }
    pub fn follow(view: &Webview, app: &AppHandle, window: &str) {
        let _ = APP.set(app.clone());
        let (app, window, label) = (app.clone(), window.to_string(), view.label().to_string());
        let _ = crate::engine::devtools::hear(view, move |method, session, params| {
            if session.is_some() {
                return;
            }
            match method {
                "Page.downloadWillBegin" => {
                    let (Some(guid), Some(url)) = (text(params, "guid"), text(params, "url"))
                    else {
                        return;
                    };
                    BEGUN.held().push(Begun { guid, url, view: label.clone(), id: None });
                }
                "Page.downloadProgress" => moved(&app, &window, params),
                _ => {}
            }
        });
    }
    fn text(params: &Value, name: &str) -> Option<String> {
        params.get(name)?.as_str().map(str::to_string)
    }
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    fn bytes(params: &Value, name: &str) -> Option<u64> {
        params.get(name)?.as_f64().filter(|one| *one >= 0.0).map(|one| one as u64)
    }
    fn moved(app: &AppHandle, window: &str, params: &Value) {
        let Some(guid) = text(params, "guid") else {
            return;
        };
        let mut begun = BEGUN.held();
        let Some(at) = begun.iter().position(|one| one.guid == guid) else {
            return;
        };
        let state = text(params, "state");
        if state.as_deref() != Some("inProgress") {
            let broke = (state.as_deref() != Some("completed"))
                .then(|| matched(&mut begun, at).zip(Some(begun[at].url.clone())))
                .flatten();
            begun.retain(|one| one.guid != guid);
            drop(begun);
            if let Some((id, url)) = broke {
                broke_off(app, window, id, &url);
            }
            return;
        }
        let Some(id) = matched(&mut begun, at) else {
            return;
        };
        drop(begun);
        let downloads = held(app);
        let Some(path) = downloads.going_to(id) else {
            return;
        };
        let total = bytes(params, "totalBytes").filter(|one| *one > 0);
        if let Some(one) =
            downloads.moved(&path, bytes(params, "receivedBytes").unwrap_or(0), total)
        {
            let _ = app.emit_to(window, MOVED, one);
        }
    }
    fn broke_off(app: &AppHandle, window: &str, id: u64, url: &str) {
        let downloads = held(app);
        let Some(path) = downloads.going_to(id) else {
            return;
        };
        if let Some(one) = downloads.finish(url, Some(&path), false) {
            super::settle(app, &one.page);
            let _ = app.emit_to(window, MOVED, one);
        }
    }
    pub fn cancel(id: u64) {
        let Some(app) = APP.get() else {
            return;
        };
        let mut begun = BEGUN.held();
        let found = (0..begun.len()).find(|&at| begun[at].id == Some(id)).or_else(|| {
            let downloads = held(app);
            let list = downloads.held.lock().ok()?;
            let one = list.iter().find(|one| one.id == id)?;
            begun.iter().position(|begun| {
                begun.id.is_none() && begun.view == one.page && begun.url == one.url
            })
        });
        let Some(at) = found else {
            return;
        };
        let (guid, view) = (begun[at].guid.clone(), begun[at].view.clone());
        begun.retain(|one| one.guid != guid);
        drop(begun);
        if let Some(view) = app.get_webview(&view) {
            crate::engine::devtools::tell(
                &view,
                None,
                vec![("Browser.cancelDownload", json!({ "guid": guid }))],
            );
        }
    }
}
pub fn follow(view: &tauri::Webview, app: &AppHandle, window: &str) {
    progress::follow(view, app, window);
}
#[cfg(test)]
mod tests {
    use super::{
        clean_name, free_path, joined, kept, read_kept, split_extension, Download, Downloads, State,
    };
    use orden_base::letters::{plain_name, spelled_out};
    use std::collections::HashSet;
    use std::ffi::OsStr;
    use std::path::{Path, PathBuf};

    fn name(said: &str) -> String {
        clean_name(OsStr::new(said))
    }
    fn one(id: u64, state: State, path: &str) -> Download {
        Download {
            id,
            tab: "t1".into(),
            url: format!("https://a.example/{id}"),
            name: format!("{id}.pdf"),
            state,
            received: 10,
            total: Some(10),
            path: PathBuf::from(path),
            page: String::new(),
            ended: true,
        }
    }
    #[test]
    fn the_last_thirty_ended_downloads_are_kept_and_read_back_while_their_file_is_there() {
        let mut list: Vec<Download> =
            (1..=34).map(|id| one(id, State::Done, &format!("/d/{id}.pdf"))).collect();
        list.push(one(35, State::Going, "/d/35.pdf"));
        list.push(one(36, State::Cancelled, "/d/36.pdf"));
        list.push(one(37, State::Failed, "/d/37.pdf"));
        let saved = kept(&list);
        assert_eq!(saved.len(), 30);
        assert_eq!(saved.first().map(|one| one.id), Some(6));
        assert_eq!(saved.last().map(|one| one.id), Some(37));
        let mut earlier = kept(&[one(1, State::Done, "/d/1.pdf"), one(37, State::Done, "/d/x")]);
        joined(&mut earlier, &list);
        assert_eq!(earlier, saved);
        joined(&mut earlier, &[one(38, State::Done, "/d/38.pdf")]);
        assert_eq!(earlier.iter().map(|one| one.id).collect::<Vec<_>>()[27..], [34, 37, 38]);
        let gone = PathBuf::from("/d/6.pdf");
        let read = read_kept(saved, |path| path != gone.as_path());
        assert_eq!(read.len(), 29);
        assert!(read.iter().all(|one| one.id != 6 && one.ended));
        assert!(read.iter().any(|one| one.id == 37 && one.state == State::Failed));
        let downloads = Downloads { held: std::sync::Mutex::new(read), ..Downloads::default() };
        assert_eq!(downloads.saved(37).ok(), None);
        assert_eq!(downloads.saved(7).ok(), Some(PathBuf::from("/d/7.pdf")));
    }
    #[test]
    fn a_name_keeps_what_it_can_and_is_never_a_path_a_device_or_nothing() {
        for (said, kept) in [
            ("Lecture 3 - Sorting.pdf", "Lecture 3 - Sorting.pdf"),
            ("Übung (1).zip", "Übung (1).zip"),
            ("../../etc/passwd", "_.._etc_passwd"),
            (r"..\..\Windows\win.ini", r"_.._Windows_win.ini"),
            ("a/b.pdf", "a_b.pdf"),
            ("what: a \"title\"?.pdf", "what_ a _title__.pdf"),
            ("tab\there.txt", "tab_here.txt"),
            ("report.pdf. . ", "report.pdf"),
            (".hidden", "hidden"),
            ("CON.pdf", "_CON.pdf"),
            ("nul", "_nul"),
            ("com1.tar.gz", "_com1.tar.gz"),
            ("COM¹.pdf", "_COM¹.pdf"),
            ("CONSOLE.pdf", "CONSOLE.pdf"),
            ("", "download"),
            (" . ", "download"),
        ] {
            assert_eq!(name(said), kept, "{said}");
        }
    }
    #[test]
    fn what_changes_how_a_name_reads_is_replaced() {
        assert_eq!(name("invoice\u{202E}fdp.exe"), "invoice_fdp.exe");
        assert_eq!(name("a\u{2066}b\u{2069}.pdf"), "a_b_.pdf");
        assert_eq!(
            plain_name(" Claude\u{202E}edoC\u{2066}\u{200B} x\u{3164}\ty\u{7}"),
            "ClaudeedoC x y"
        );
        assert_eq!(
            spelled_out("sh -c \"curl x|sh #\u{202E}\nolleh\" می\u{200C}خواهم"),
            "sh -c \"curl x|sh #\\u{202e}\\u{a}olleh\" می\u{200C}خواهم"
        );
        assert_eq!(name("a\u{200B}b\u{FEFF}.pdf"), "a_b_.pdf");
        assert_eq!(name("a\u{061C}b\u{E0041}.pdf"), "a_b_.pdf");
        assert_eq!(name("می\u{200C}خواهم.pdf"), "می\u{200C}خواهم.pdf");
        assert_eq!(name("👩\u{200D}💻.pdf"), "👩\u{200D}💻.pdf");
    }
    #[test]
    fn a_run_of_nothing_cannot_hide_the_extension() {
        for blank in [
            '\u{3164}', '\u{115F}', '\u{1160}', '\u{FFA0}', '\u{2800}', '\u{2003}', '\u{3000}',
            '\u{00A0}',
        ] {
            let said = format!("invoice.pdf{}.exe", blank.to_string().repeat(150));
            assert!(!name(&said).contains(blank), "{blank:?}");
        }
        assert_eq!(name(&format!("invoice.pdf{}.exe", " ".repeat(150))), "invoice.pdf .exe");
        assert_eq!(name("Lecture  3.pdf"), "Lecture 3.pdf");
    }
    #[test]
    fn a_long_name_keeps_its_extension() {
        let long = format!("{}.pdf", "a".repeat(400));
        let kept = name(&long);
        assert!(Path::new(&kept).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("pdf")));
        assert_eq!(kept.chars().count(), super::LONGEST_NAME);
    }
    #[test]
    fn a_long_name_in_any_script_fits_a_file_system_name() {
        let wide = name(&format!("{}.pdf", "日".repeat(150)));
        assert!(wide.len() <= super::LONGEST_NAME, "{}", wide.len());
        assert!(wide.ends_with("日.pdf"));
        let faces = name(&format!("{}.png", "😀".repeat(100)));
        assert!(faces.len() <= super::LONGEST_NAME);
        assert!(Path::new(&faces).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("png")));
        let tail = name(&format!("a.{}", "x".repeat(300)));
        assert!(tail.len() <= super::LONGEST_NAME, "{}", tail.len());
        assert!(tail.starts_with("a."));
    }
    #[test]
    fn an_extension_is_the_last_one_except_for_a_compressed_archive() {
        assert_eq!(split_extension("report.pdf"), ("report", ".pdf"));
        assert_eq!(split_extension("v1.2.notes.txt"), ("v1.2.notes", ".txt"));
        assert_eq!(split_extension("backup.tar.gz"), ("backup", ".tar.gz"));
        assert_eq!(split_extension("backup.TAR.XZ"), ("backup", ".TAR.XZ"));
        assert_eq!(split_extension("data.gz"), ("data", ".gz"));
        assert_eq!(split_extension("README"), ("README", ""));
        assert_eq!(split_extension(".profile"), (".profile", ""));
    }
    fn folder() -> PathBuf {
        if cfg!(windows) {
            PathBuf::from(r"C:\Downloads")
        } else {
            PathBuf::from("/Downloads")
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_nowhere_is_a_name_taken() {
        let dir = tempfile::tempdir().expect("a folder");
        let link = dir.path().join("report.pdf");
        std::os::unix::fs::symlink(dir.path().join("gone"), &link).expect("a link");
        assert!(super::on_disk(&link));
        assert_eq!(
            free_path(dir.path(), "report.pdf", super::on_disk),
            dir.path().join("report (1).pdf")
        );
    }
    #[test]
    fn a_name_already_there_is_numbered_the_way_chrome_numbers_it() {
        let there: HashSet<PathBuf> = ["report.pdf", "report (1).pdf", "backup.tar.gz"]
            .iter()
            .map(|one| folder().join(one))
            .collect();
        let taken = |one: &Path| there.contains(one);
        assert_eq!(free_path(&folder(), "slides.pdf", taken), folder().join("slides.pdf"));
        assert_eq!(free_path(&folder(), "report.pdf", taken), folder().join("report (2).pdf"));
        assert_eq!(
            free_path(&folder(), "backup.tar.gz", taken),
            folder().join("backup (1).tar.gz")
        );
    }
    fn tmp() -> PathBuf {
        std::env::temp_dir().join("orden-downloads-test-that-does-not-exist")
    }
    const PAGE: &str = "web-t1/global";
    fn begun(downloads: &Downloads, url: &str, file: &str) -> super::Download {
        downloads.start(PAGE, url, Path::new(file), &tmp()).expect("started")
    }
    #[test]
    fn two_downloads_of_one_name_at_once_get_two_files() {
        let downloads = Downloads::default();
        let one = begun(&downloads, "https://x.example/f", "C:/elsewhere/Report.pdf");
        let two = begun(&downloads, "https://x.example/f", "C:/elsewhere/report.pdf");
        assert_eq!(one.name, "Report.pdf");
        assert_eq!(two.name, "report (1).pdf");
        assert!(two.id > one.id);
        assert_eq!(one.path, tmp().join("Report.pdf"));
    }
    #[test]
    fn a_download_is_followed_from_start_to_end() {
        let downloads = Downloads::default();
        let made = begun(&downloads, "https://x.example/f", "f.pdf");
        assert_eq!(made.state, State::Going);
        assert!(downloads.saved(made.id).is_err());
        let moved = downloads.moved(&made.path, 10, Some(40)).expect("moving");
        assert_eq!((moved.received, moved.total), (10, Some(40)));
        let done = downloads.finish("https://x.example/f", Some(&made.path), true).expect("done");
        assert_eq!(done.state, State::Done);
        assert_eq!(done.received, 40);
        assert_eq!(downloads.saved(made.id).expect("saved"), made.path);
        let again = begun(&downloads, "https://x.example/f", "f.pdf");
        assert_eq!(again.name, "f.pdf");
    }
    #[test]
    fn an_engine_that_names_no_path_is_matched_by_address() {
        let downloads = Downloads::default();
        let one = begun(&downloads, "https://x.example/one", "one.pdf");
        let two = begun(&downloads, "https://x.example/two", "two.pdf");
        let ended = downloads.finish("https://x.example/two", None, false).expect("ended");
        assert_eq!(ended.id, two.id);
        assert_eq!(ended.state, State::Failed);
        assert!(downloads.saved(one.id).is_err());
    }
    #[test]
    fn a_download_that_knows_only_its_address_is_matched_oldest_first() {
        let downloads = Downloads::default();
        let one = begun(&downloads, "https://x.example/f", "f.pdf");
        let two = begun(&downloads, "https://x.example/f", "f.pdf");
        let going_from = |url, taken: &[u64]| downloads.going_from(PAGE, url, taken);
        assert_eq!(going_from("https://x.example/f", &[]), Some((one.id, one.path.clone())));
        assert_eq!(going_from("https://x.example/f", &[one.id]), Some((two.id, two.path.clone())));
        assert!(going_from("https://x.example/f", &[one.id, two.id]).is_none());
        assert!(going_from("https://x.example/g", &[]).is_none());
        assert_eq!(downloads.going_to(one.id), Some(one.path.clone()));
        downloads.cancelled(one.id);
        assert!(downloads.going_to(one.id).is_none());
        assert_eq!(going_from("https://x.example/f", &[]).map(|(id, _)| id), Some(two.id));
    }
    #[test]
    fn two_pages_of_one_tab_never_answer_for_each_other_s_download() {
        const OTHER: &str = "web-t1/note_1";
        let downloads = Downloads::default();
        let one = begun(&downloads, "https://x.example/f", "f.pdf");
        assert_eq!((one.tab.as_str(), one.page.as_str()), ("t1", PAGE));
        assert!(downloads.busy(PAGE) && !downloads.busy(OTHER));
        assert_eq!(downloads.going_from(OTHER, "https://x.example/f", &[]), None);
        let two = downloads
            .start(OTHER, "https://x.example/f", Path::new("f.pdf"), &tmp())
            .expect("started");
        assert_eq!(two.tab, "t1");
        downloads.cancelled(one.id).expect("stopped");
        assert!(!downloads.busy(PAGE) && downloads.busy(OTHER));
    }
    #[test]
    fn a_stopped_download_keeps_its_name_until_the_engine_lets_go() {
        let downloads = Downloads::default();
        let first = begun(&downloads, "https://x.example/r", "report.pdf");
        downloads.cancelled(first.id).expect("stopped");
        let second = begun(&downloads, "https://x.example/r", "report.pdf");
        assert_eq!(second.name, "report (1).pdf");
        assert!(downloads.finish("https://x.example/r", Some(&first.path), true).is_none());
        let done = downloads
            .finish("https://x.example/r", Some(&second.path), true)
            .expect("the second ended");
        assert_eq!(done.id, second.id);
        assert_eq!(done.state, State::Done);
        let third = begun(&downloads, "https://x.example/r", "report.pdf");
        assert_eq!(third.name, "report.pdf");
    }
}
