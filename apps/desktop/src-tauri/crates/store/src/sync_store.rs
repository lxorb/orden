pub mod chats;
mod passing;
mod store;
mod tables;
mod wire;

use orden_base::Slow;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, MutexGuard};
use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Manager};

use chats::accounts_in;
use orden_base::clock::{iso, now};
use orden_base::paths::{cannot, data_dir};
use orden_base::words::is_id;
use passing::{Passing, Piece};
use store::{device_of, files_of, moved, nobody_reads, set_aside, Failed, Opened, Store};
use wire::Query;

#[derive(Default)]
pub struct Stores(Slow<Option<Held>>, chats::ChatStores);
struct Held {
    account: String,
    path: PathBuf,
    store: Store,
    led: bool,
}
impl Held {
    fn opened_for(&mut self, lead: bool) -> Result<Opened, String> {
        self.store.passing = Passing::default();
        if lead && self.led {
            let was_clean = self.store.mark_clean(false).map_err(|failed| failed.to_string())?;
            return Ok(Opened { was_clean, ..self.store.opened.clone() });
        }
        self.led |= lead;
        Ok(self.store.opened.clone())
    }
}
impl Stores {
    fn lock(&self) -> MutexGuard<'_, Option<Held>> {
        self.0.slowly()
    }
}
const FORMAT: usize = 2;
fn stores_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("sync"))
}
fn stores_in(dir: &Path, account: &str) -> Result<[PathBuf; FORMAT], String> {
    if !is_id(account, 64) {
        return Err(format!("{account} is not an account id"));
    }
    Ok(std::array::from_fn(|older| match FORMAT - older {
        1 => dir.join(format!("{account}.db")),
        format => dir.join(format!("{account}.{format}.db")),
    }))
}
fn store_in(dir: &Path, account: &str) -> Result<PathBuf, String> {
    let [path, former @ ..] = stores_in(dir, account)?;
    let stands = |one: &Path| fs::symlink_metadata(one).is_ok();
    for one in former.iter().filter(|one| stands(one)) {
        if stands(&path) {
            nobody_reads(one)?;
            set_aside(one).map_err(|refused| refused.said())?;
        } else {
            moved(one, &path)?;
        }
    }
    Ok(path)
}
fn store_path(app: &AppHandle, account: &str) -> Result<PathBuf, String> {
    store_in(&stores_dir(app)?, account)
}
pub fn take_over_former(app: &AppHandle) {
    let said = |error: String| orden_base::logs::say(app, "error", &error);
    let found = stores_dir(app).and_then(|dir| Ok((accounts_in(&dir, ".")?, dir)));
    let (accounts, dir) = found.unwrap_or_else(|error| {
        said(error);
        Default::default()
    });
    for one in accounts.iter().filter(|one| is_id(one, 64)) {
        if let Err(error) = store_in(&dir, one) {
            said(error);
        }
    }
}
#[tauri::command(async)]
pub fn start_without_former(app: AppHandle) -> Result<Option<String>, String> {
    static START: LazyLock<String> =
        LazyLock::new(|| format!("{} {}", iso(now()), std::process::id()));
    let dir = stores_dir(&app)?;
    Ok((!former_stands(&dir)?).then(|| START.clone()))
}
fn former_stands(dir: &Path) -> Result<bool, String> {
    let all = accounts_in(dir, ".")?;
    Ok(all
        .iter()
        .filter_map(|one| stores_in(dir, one).ok())
        .any(|[_, former @ ..]| former.iter().any(|one| fs::symlink_metadata(one).is_ok())))
}
#[tauri::command(async)]
pub fn sync_store_open(
    app: AppHandle,
    account: String,
    lead: Option<bool>,
    device: Option<String>,
) -> Result<Opened, String> {
    let lead = lead.unwrap_or(false);
    let path = store_path(&app, &account)?;
    let stores = app.state::<Stores>();
    let mut held = stores.lock();
    if let Some(open) = held.as_mut() {
        if open.account == account {
            return open.opened_for(lead);
        }
    }
    if let Some(other) = held.take() {
        other.store.close()?;
    }
    let store = Store::open_as(&path, device.as_deref()).map_err(|refused| refused.said())?;
    orden_base::trace::mark("sync store opened");
    let opened = store.opened.clone();
    *held = Some(Held { account, path, store, led: lead });
    Ok(opened)
}
#[tauri::command(async)]
pub fn sync_store_device(app: AppHandle, account: String) -> Result<Option<String>, String> {
    Ok(device_of(&store_path(&app, &account)?))
}
#[tauri::command(async)]
pub fn sync_store_close(app: AppHandle) -> Result<(), String> {
    match app.state::<Stores>().lock().take() {
        Some(open) => open.store.close(),
        None => Ok(()),
    }
}
#[tauri::command(async)]
pub fn sync_store_clean_exit(app: AppHandle, clean: bool) -> Result<(), String> {
    with_store(&app, |store| {
        store.mark_clean(clean)?;
        Ok(())
    })
}
#[tauri::command(async)]
pub fn sync_store_read(
    app: AppHandle,
    queries: Vec<Query>,
    most: usize,
) -> Result<Response, String> {
    with_store(&app, |store| Ok(Response::new(store.answers(&queries, most)?)))
}
#[tauri::command(async)]
pub fn sync_store_read_on(app: AppHandle, more: u32) -> Result<Response, String> {
    with_store(&app, |store| Ok(Response::new(store.passing.goes_on(more)?)))
}
#[tauri::command(async)]
pub fn sync_store_write(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Option<Vec<usize>>, String> {
    let (piece, bytes) = orden_base::sent::raw_sent::<Piece>(request.headers(), request.body())?;
    with_store(&app, |store| store.takes(&piece, &bytes))
}
#[tauri::command(async)]
pub fn sync_store_forget(app: AppHandle, account: String) -> Result<(), String> {
    {
        let stores = app.state::<Stores>();
        let mut held = stores.lock();
        if held.as_ref().is_some_and(|open| open.account == account) {
            if let Some(open) = held.take() {
                open.store.close()?;
            }
        }
    }
    let all = stores_in(&stores_dir(&app)?, &account)?;
    for one in all.iter().flat_map(|path| files_of(path)) {
        orden_base::kept::delete_own_file(&one).map_err(|error| cannot("delete", &one, &error))?;
    }
    Ok(())
}
fn with_store<T>(
    app: &AppHandle,
    act: impl FnOnce(&mut Store) -> Result<T, Failed>,
) -> Result<T, String> {
    let stores = app.state::<Stores>();
    let mut held = stores.lock();
    let open = held.as_mut().ok_or("the sync store is not open")?;
    match act(&mut open.store) {
        Ok(answer) => Ok(answer),
        Err(failed) if failed.damaged => {
            if let Some(open) = held.take() {
                let _ = open.store.close();
                set_aside(&open.path).map_err(|refused| refused.said())?;
            }
            Err(format!("{}; it has been set aside, open it again", failed.said))
        }
        Err(failed) => Err(failed.said),
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn a_window_taking_over_hears_how_the_last_ended() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("sync.db");
        let store = Store::open(&path).expect("a store");
        let mut held = Held { account: "a".to_string(), path, store, led: false };
        assert!(held.opened_for(false).expect("a look").was_clean);
        assert!(held.opened_for(true).expect("the first").was_clean);
        assert!(!held.opened_for(true).expect("after a crash").was_clean);
        assert!(!held.opened_for(true).expect("again").was_clean);
        held.store.mark_clean(true).expect("said");
        assert!(held.opened_for(true).expect("after a quit").was_clean);
        assert!(!held.opened_for(true).expect("and it crashed").was_clean);
        held.store.mark_clean(true).expect("said");
        let _ = held.opened_for(false).expect("a look");
        assert!(held.opened_for(true).expect("still").was_clean);
    }
    use super::{former_stands, store_in, Held, Piece, Store};
    use orden_base::carry::copy_file;
    use orden_base::paths::put;
    use std::fs;

    #[test]
    fn a_store_an_older_orden_wrote_is_taken_from_it_whole_and_once() {
        let dir = tempfile::tempdir().expect("a folder");
        let (older, now) = (dir.path().join("a.db"), dir.path().join("a.2.db"));
        let names = || {
            let all = fs::read_dir(dir.path()).expect("the folder").flatten();
            let mut names: Vec<_> =
                all.filter_map(|one| one.file_name().into_string().ok()).collect();
            names.sort();
            names
        };
        assert!(store_in(dir.path(), "../escape").is_err());
        assert_eq!(store_in(dir.path(), "a"), Ok(now.clone()));
        assert!(names().is_empty(), "nothing is made by asking for the name");
        let running = tempfile::tempdir().expect("a folder");
        let theirs = Store::open_as(&running.path().join("a.db"), Some("device-of-theirs"));
        let device = theirs.as_ref().expect("a store").opened.device.clone();
        for one in fs::read_dir(running.path()).expect("the folder").flatten() {
            copy_file(&one.path(), &dir.path().join(one.file_name()))
                .expect("as a power cut leaves it");
        }
        assert!(names().contains(&"a.db-wal".to_owned()), "its words are still in its log");
        assert_eq!(former_stands(dir.path()), Ok(true));
        assert_eq!(store_in(dir.path(), "a"), Ok(now.clone()));
        assert_eq!(former_stands(dir.path()), Ok(false));
        assert_eq!(names(), ["a.2.db"], "an older Orden finds none");
        assert_eq!(Store::open(&now).expect("the store").opened.device, device);
        let again = Store::open_as(&older, Some("made-by-the-older")).expect("one it made anew");
        assert!(store_in(dir.path(), "a").is_err(), "the older one is still open");
        assert!(names().contains(&"a.db".to_owned()));
        assert!(again.close().is_ok());
        assert_eq!(store_in(dir.path(), "a"), Ok(now.clone()));
        assert_eq!(Store::open(&now).expect("the store").opened.device, device);
        assert_eq!(names(), ["a.2.db", "a.db.damaged"], "and finds none when it comes back again");
    }
    #[test]
    fn a_former_store_that_is_damaged_is_never_passed_over() {
        let dir = tempfile::tempdir().expect("a folder");
        let older = dir.path().join("a.db");
        put(&older, "this was never a database, not even a little bit").expect("junk");
        let now = store_in(dir.path(), "a").expect("moved");
        assert!(!older.exists());
        assert!(Store::open(&now).expect("a new one").opened.recovered);
    }
    #[test]
    fn a_page_that_opens_the_store_ends_what_the_one_before_was_sending() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("sync.db");
        let store = Store::open(&path).expect("a store");
        let mut held = Held { account: "a".to_string(), path, store, led: true };
        let piece = |from| Piece { claim: "page".to_owned(), write: 1, from, size: 9 };
        assert_eq!(held.store.takes(&piece(0), &[1, 2]), Ok(None));
        held.opened_for(true).expect("the next page");
        assert!(held.store.passing.came(&piece(2), &[0; 7]).is_err());
    }
}
