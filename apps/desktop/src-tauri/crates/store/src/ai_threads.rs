use orden_base::Held as _;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;
use tauri::AppHandle;

use crate::ai_accounts::ours;
use orden_base::kept::Kept;
use orden_base::paths::{made, unless_missing, write_privately};
use orden_base::words::is_id;

const MOST_BYTES: usize = 64 * 1024 * 1024;
const MOST_WORDS: usize = 2_000;
static LISTS: Mutex<()> = Mutex::new(());
static LIST: Kept<BTreeMap<String, Value>> = Kept::new("index.json", |_, _| BTreeMap::new());
fn head_of(body: &[u8]) -> Option<Value> {
    let mut thread: Value = serde_json::from_slice(body).ok()?;
    let head = thread.as_object_mut()?;
    head.remove("compaction");
    let turns = head.remove("turns").unwrap_or_default();
    let said = turns.as_array().into_iter().flatten().flat_map(|turn| {
        let parts = turn["parts"].as_array().into_iter().flatten();
        let texts = parts.filter(|part| part["kind"] == "text").map(|part| &part["text"]);
        std::iter::once(&turn["draft"]["text"]).chain(texts)
    });
    let words: Vec<&str> =
        said.filter_map(Value::as_str).flat_map(str::split_whitespace).take(MOST_WORDS).collect();
    let words: String = words.join(" ").chars().take(MOST_WORDS).collect();
    head.insert("words".into(), words.into());
    Some(thread)
}
fn heads_in(dir: &Path, mut listed: BTreeMap<String, Value>) -> BTreeMap<String, Value> {
    let mut head = |path: PathBuf| {
        let id = thread_named(path.file_name()?.to_str()?.strip_suffix(".json")?).ok()?;
        let head = listed.remove(id).or_else(|| head_of(&fs::read(&path).ok()?))?;
        Some((id.to_owned(), head))
    };
    fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|one| head(one.path())).collect()
}
fn named(id: &str) -> Result<&str, String> {
    is_id(id, 64).then_some(id).ok_or_else(|| format!("{id} is not an id"))
}
fn thread_named(id: &str) -> Result<&str, String> {
    let kept = named(id).ok().filter(|one| !one.eq_ignore_ascii_case("index"));
    kept.ok_or_else(|| format!("{id} is not an id"))
}
fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai_accounts::root(app)?.join("threads"))
}
fn space_dir(root: &Path, space: &str) -> Result<PathBuf, String> {
    Ok(root.join(named(space)?))
}
pub fn list(root: &Path, space: &str) -> Result<Vec<Value>, String> {
    let dir = space_dir(root, space)?;
    let _held = LISTS.held();
    let listed = LIST.read(&dir)?;
    let known: Vec<String> = listed.keys().cloned().collect();
    let heads = heads_in(&dir, listed);
    if !heads.keys().eq(&known) {
        let written = LIST.update(&dir, |list| {
            list.clone_from(&heads);
            Ok(())
        });
        if let Err(error) = written {
            orden_base::logs::note("warn", &error);
        }
    }
    Ok(heads.into_values().collect())
}
pub fn read(root: &Path, space: &str, id: &str) -> Result<Option<String>, String> {
    let path = space_dir(root, space)?.join(format!("{}.json", thread_named(id)?));
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("could not read that thread: {error}")),
    }
}
pub fn write(root: &Path, space: &str, id: &str, body: &str) -> Result<(), String> {
    if body.len() > MOST_BYTES {
        return Err("that thread is too long to keep".into());
    }
    let dir = space_dir(root, space)?;
    let file = format!("{}.json", thread_named(id)?);
    let head = head_of(body.as_bytes()).ok_or("that is not a thread")?;
    made(&dir)?;
    let _held = LISTS.held();
    write_privately(&dir.join(file), body.as_bytes())?;
    LIST.update(&dir, |list| {
        list.insert(id.to_owned(), head);
        Ok(())
    })
}
pub fn delete(root: &Path, space: &str, id: &str) -> Result<(), String> {
    let dir = space_dir(root, space)?;
    let path = dir.join(format!("{}.json", thread_named(id)?));
    let _held = LISTS.held();
    unless_missing(fs::remove_file(&path))
        .map_err(|error| format!("could not delete that thread: {error}"))?;
    if !LIST.read(&dir)?.contains_key(id) {
        return Ok(());
    }
    LIST.update(&dir, |list| {
        list.remove(id);
        Ok(())
    })
}
pub fn forget(root: &Path, space: &str) -> Result<(), String> {
    let dir = space_dir(root, space)?;
    let _held = LISTS.held();
    unless_missing(fs::remove_dir_all(&dir))
        .map_err(|error| format!("could not delete those threads: {error}"))
}
#[tauri::command(async)]
pub fn ai_threads_list(
    webview: tauri::Webview,
    app: AppHandle,
    space: String,
) -> Result<Vec<Value>, String> {
    ours(&webview)?;
    list(&root(&app)?, &space)
}
#[tauri::command(async)]
pub fn ai_thread_read(
    webview: tauri::Webview,
    app: AppHandle,
    space: String,
    id: String,
) -> Result<Option<String>, String> {
    ours(&webview)?;
    read(&root(&app)?, &space, &id)
}
#[tauri::command(async)]
pub fn ai_thread_write(
    webview: tauri::Webview,
    app: AppHandle,
    space: String,
    id: String,
    body: String,
) -> Result<(), String> {
    ours(&webview)?;
    write(&root(&app)?, &space, &id, &body)
}
#[tauri::command(async)]
pub fn ai_thread_delete(
    webview: tauri::Webview,
    app: AppHandle,
    space: String,
    id: String,
) -> Result<(), String> {
    ours(&webview)?;
    delete(&root(&app)?, &space, &id)
}
#[tauri::command(async)]
pub fn ai_threads_forget(
    webview: tauri::Webview,
    app: AppHandle,
    space: String,
) -> Result<(), String> {
    ours(&webview)?;
    forget(&root(&app)?, &space)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("orden-ai-threads-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }
    #[test]
    fn a_thread_never_takes_the_place_of_the_list() {
        let root = folder("list-named");
        write(&root, "space-1", "t-1", "{}").expect("written");
        for id in ["index", "INDEX", "Index"] {
            assert!(write(&root, "space-1", id, "{}").is_err());
        }
        assert_eq!(list(&root, "space-1").expect("listed").len(), 1);
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn a_thread_written_reads_back_with_its_line_in_the_list() {
        let root = folder("round");
        let herons = r#"{"id":"t-1","title":"Herons"}"#;
        write(&root, "space-1", "t-1", herons).expect("written");
        write(&root, "space-1", "t-2", r#"{"id":"t-2","title":"Egrets"}"#).expect("written");
        assert_eq!(read(&root, "space-1", "t-1").expect("read").as_deref(), Some(herons));
        let titles: Vec<String> = list(&root, "space-1")
            .expect("listed")
            .iter()
            .map(|head| head["title"].as_str().unwrap_or_default().to_owned())
            .collect();
        assert_eq!(titles, ["Herons", "Egrets"]);
        assert!(list(&root, "space-2").expect("listed").is_empty());
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn a_damaged_list_is_kept_aside_and_made_again_from_the_threads() {
        let root = folder("damaged");
        for id in ["t-1", "t-2", "t-3"] {
            let turns = json!([
                {"draft": {"text": "What is in\nBirds.md?"}, "parts": []},
                {"parts": [{"kind": "thinking", "text": "hm"}, {"kind": "text", "text": "Herons."}]},
            ]);
            let body = json!({"id": id, "title": "Birds", "compaction": {}, "turns": turns});
            write(&root, "s", id, &body.to_string()).expect("written");
        }
        let heads = list(&root, "s").expect("listed");
        let words = "What is in Birds.md? Herons.";
        assert_eq!(heads[0], json!({"id": "t-1", "title": "Birds", "words": words}));
        let path = root.join("s").join("index.json");
        orden_base::paths::put(&path, r#"{"t-1": {"id""#).expect("cut short");
        assert_eq!(list(&root, "s").expect("made again"), heads);
        let copy = root.join("s").join("index.unread.json");
        assert_eq!(fs::read_to_string(copy).expect("the copy"), r#"{"t-1": {"id""#);
        let one = json!({"t-2": heads[1], "t-9": {"id": "t-9"}}).to_string();
        orden_base::paths::put(&path, one).expect("a list begun again without the others");
        assert_eq!(list(&root, "s").expect("whole again"), heads);
        orden_base::paths::put(&path, "[]").expect("another form");
        write(&root, "s", "t-1", "{}").expect_err("refused");
        assert!(list(&root, "s").is_err());
        assert_eq!(fs::read_to_string(&path).expect("left"), "[]");
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn writing_again_replaces_the_line_rather_than_adding_one() {
        let root = folder("again");
        write(&root, "s", "t", r#"{"title":"one"}"#).expect("written");
        write(&root, "s", "t", r#"{"title":"two"}"#).expect("written");
        let heads = list(&root, "s").expect("listed");
        assert_eq!(heads.len(), 1);
        assert_eq!(heads[0]["title"], "two");
        let body = read(&root, "s", "t").expect("read");
        assert_eq!(body.as_deref(), Some(r#"{"title":"two"}"#));
        write(&root, "s", "t", "cut sho").expect_err("not a thread");
        assert_eq!(read(&root, "s", "t").expect("read"), body);
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn a_thread_deleted_is_gone_from_the_folder_and_the_list() {
        let root = folder("delete");
        write(&root, "s", "t", "{}").expect("written");
        delete(&root, "s", "t").expect("deleted");
        assert_eq!(read(&root, "s", "t").expect("read"), None);
        assert!(list(&root, "s").expect("listed").is_empty());
        delete(&root, "s", "t").expect("deleting nothing is fine");
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn a_space_forgotten_takes_every_thread_and_no_other_space() {
        let root = folder("forget");
        write(&root, "a", "t", "{}").expect("written");
        write(&root, "b", "t", "{}").expect("written");
        forget(&root, "a").expect("forgotten");
        assert_eq!(read(&root, "a", "t").expect("read"), None);
        assert_eq!(read(&root, "b", "t").expect("read").as_deref(), Some("{}"));
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn an_id_that_could_name_another_file_is_refused() {
        let root = folder("names");
        for bad in ["", "..", "../x", "a/b", "a\\b", "c:", &"x".repeat(65)] {
            assert!(write(&root, bad, "t", "{}").is_err(), "space {bad:?}");
            assert!(write(&root, "s", bad, "{}").is_err(), "thread {bad:?}");
            assert!(read(&root, "s", bad).is_err(), "read {bad:?}");
        }
        assert!(!root.exists());
    }
    #[test]
    fn a_thread_too_long_to_keep_is_refused() {
        let root = folder("long");
        let body = format!("{{}}{}", " ".repeat(MOST_BYTES));
        assert!(write(&root, "s", "t", &body).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
