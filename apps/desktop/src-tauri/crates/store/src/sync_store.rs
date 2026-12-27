pub mod chats;
mod store;
mod tables;
mod wire;

use orden_base::Slow;
use std::fs;
use std::path::PathBuf;
use std::sync::MutexGuard;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

use orden_base::paths::{cannot, data_dir, unless_missing};
use orden_base::words::is_id;
use store::{device_of, files_of, set_aside, Failed, Opened, Store};
use wire::{frame, unframe, Batch, Query};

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
fn store_path(app: &AppHandle, account: &str) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("sync").join(store_file(account)?))
}
fn store_file(account: &str) -> Result<String, String> {
    if is_id(account, 64) {
        Ok(format!("{account}.db"))
    } else {
        Err(format!("{account} is not an account id"))
    }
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
pub fn sync_store_read(app: AppHandle, queries: Vec<Query>) -> Result<Response, String> {
    with_store(&app, |store| {
        let (answers, parts) = store.read(&queries)?;
        Ok(Response::new(frame(&answers, &parts)))
    })
}
#[tauri::command(async)]
pub fn sync_store_write(app: AppHandle, request: Request<'_>) -> Result<Vec<usize>, String> {
    let bytes = sent_bytes(request.body())?;
    let (value, parts) = unframe(&bytes)?;
    let batch: Batch = serde_json::from_value(value)
        .map_err(|error| format!("the sync store was sent an odd change: {error}"))?;
    with_store(&app, |store| store.write(&batch.changes, &parts, batch.lasts))
}
#[tauri::command(async)]
pub fn sync_store_forget(app: AppHandle, account: String) -> Result<(), String> {
    let path = store_path(&app, &account)?;
    {
        let stores = app.state::<Stores>();
        let mut held = stores.lock();
        if held.as_ref().is_some_and(|open| open.account == account) {
            if let Some(open) = held.take() {
                open.store.close()?;
            }
        }
    }
    for one in files_of(&path) {
        unless_missing(&one, fs::remove_file(&one))
            .map_err(|error| cannot("delete", &one, &error))?;
    }
    Ok(())
}
fn sent_bytes(body: &InvokeBody) -> Result<Vec<u8>, String> {
    orden_base::sent::bytes_sent(body)
        .map(std::borrow::Cow::into_owned)
        .ok_or_else(|| "the sync store was sent something that is not bytes".to_owned())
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
    use super::{sent_bytes, store_file, Held, Store};
    use tauri::ipc::InvokeBody;

    #[test]
    fn only_an_account_id_names_a_store() {
        assert_eq!(store_file("5f0c1d7e-2b8a").as_deref(), Ok("5f0c1d7e-2b8a.db"));
        assert!(store_file("../escape").is_err());
    }
    #[test]
    fn a_write_is_bytes_whichever_way_the_webview_sent_them() {
        assert_eq!(sent_bytes(&InvokeBody::Raw(vec![1, 2])), Ok(vec![1, 2]));
        assert_eq!(
            sent_bytes(&InvokeBody::Json(serde_json::json!([1, 2, 255]))),
            Ok(vec![1, 2, 255])
        );
        assert!(sent_bytes(&InvokeBody::Json(serde_json::json!([256]))).is_err());
        assert!(sent_bytes(&InvokeBody::Json(serde_json::json!({ "0": 1 }))).is_err());
    }
}
