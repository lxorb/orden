use orden_base::Held as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{json, Map, Value};
use tauri::AppHandle;

use crate::ai_accounts::ours;
use orden_base::mark::mark_of;
use orden_base::paths::{cannot, made, unless_missing, write_privately};
use orden_base::words::is_id;

const MOST_BYTES: usize = 64 * 1024 * 1024;
const MOST_WORDS: usize = 2_000;
static LISTS: Mutex<()> = Mutex::new(());
type Fields = Map<String, Value>;
fn fields_in(text: &[u8]) -> Option<Fields> {
    serde_json::from_slice(text).ok()
}
fn head_of(body: &[u8], mark: Option<String>) -> Option<Value> {
    let mut head = fields_in(body)?;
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
    head.insert("mark".into(), mark.into());
    Some(head.into())
}
fn head_at(path: &Path, read: &Fields) -> Option<(String, Value)> {
    let id = thread_named(path.file_name()?.to_str()?.strip_suffix(".json")?).ok()?;
    let mark = mark_of(&fs::metadata(path).ok()?);
    let known =
        read.get(id).filter(|head| mark.is_some() && head["mark"].as_str() == mark.as_deref());
    let head = known.cloned().or_else(|| head_of(&fs::read(path).ok()?, mark))?;
    Some((id.to_owned(), head))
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
    let files = match fs::read_dir(&dir).and_then(Iterator::collect::<std::io::Result<Vec<_>>>) {
        Ok(files) => files,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(cannot("read", &dir, &error)),
    };
    let index = dir.join("index.json");
    let read = fs::read(&index).ok().and_then(|text| fields_in(&text)).unwrap_or_default();
    let heads: Fields = files.iter().filter_map(|file| head_at(&file.path(), &read)).collect();
    if heads != read {
        if let Err(error) = write_privately(&index, json!(heads).to_string().as_bytes()) {
            orden_base::logs::note("warn", &error);
            let _ = fs::remove_file(&index);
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
    fields_in(body.as_bytes()).ok_or("that is not a thread")?;
    made(&dir)?;
    write_privately(&dir.join(file), body.as_bytes())
}
pub fn delete(root: &Path, space: &str, id: &str) -> Result<(), String> {
    let dir = space_dir(root, space)?;
    let path = dir.join(format!("{}.json", thread_named(id)?));
    unless_missing(fs::remove_file(&path))
        .map_err(|error| format!("could not delete that thread: {error}"))?;
    let _ = list(root, space);
    Ok(())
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
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("orden-ai-threads-{name}-{}", std::process::id()));
        let _ = orden_base::carry::delete(&dir);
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
        let _ = orden_base::carry::delete(&root);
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
        let _ = orden_base::carry::delete(&root);
    }
    #[test]
    fn every_thread_in_the_folder_is_listed_whatever_the_kept_list_says() {
        let root = folder("listed");
        for id in ["t-1", "t-2", "t-3"] {
            let turns = json!([
                {"draft": {"text": "What is in\nBirds.md?"}, "parts": []},
                {"parts": [{"kind": "thinking", "text": "hm"}, {"kind": "text", "text": "Herons."}]},
            ]);
            let body = json!({"id": id, "title": "Birds", "compaction": {}, "turns": turns});
            write(&root, "s", id, &body.to_string()).expect("written");
        }
        let heads = list(&root, "s").expect("listed");
        let ids: Vec<&Value> = heads.iter().map(|head| &head["id"]).collect();
        assert_eq!(ids, ["t-1", "t-2", "t-3"]);
        assert_eq!(heads[0]["title"], "Birds");
        assert_eq!(heads[0]["words"], "What is in Birds.md? Herons.");
        assert!(heads[0].get("turns").is_none() && heads[0].get("compaction").is_none());
        let path = root.join("s").join("index.json");
        let short =
            r#"{"t-1": {"id": "t-1", "title": "Old"}, "gone": {"id": "gone", "title": "Gone"}}"#;
        for damaged in [short, r#"{"t-1": {"id""#, "[]", "{}", r#"{"t-2": 1}"#] {
            orden_base::paths::put(&path, damaged).expect("damaged");
            assert_eq!(list(&root, "s").expect("listed"), heads, "{damaged}");
        }
        fs::remove_file(&path).expect("no list");
        assert_eq!(list(&root, "s").expect("listed"), heads);
        let _ = orden_base::carry::delete(&root);
    }
    #[test]
    fn a_thread_is_read_again_only_once_its_file_changed() {
        let root = folder("read-again");
        write(&root, "s", "t", r#"{"title":"one"}"#).expect("written");
        assert_eq!(list(&root, "s").expect("listed")[0]["title"], "one");
        let path = root.join("s").join("index.json");
        let index = fs::read_to_string(&path).expect("the list");
        orden_base::paths::put(&path, index.replace("one", "two")).expect("another line");
        assert_eq!(list(&root, "s").expect("listed")[0]["title"], "two");
        orden_base::paths::put(root.join("s").join("t.json"), r#"{"title":"three"}"#).expect("put");
        assert_eq!(list(&root, "s").expect("listed")[0]["title"], "three");
        let _ = orden_base::carry::delete(&root);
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
        let _ = orden_base::carry::delete(&root);
    }
    #[test]
    fn a_thread_deleted_is_gone_from_the_folder_and_the_list() {
        let root = folder("delete");
        write(&root, "s", "t", r#"{"title":"Herons"}"#).expect("written");
        assert_eq!(list(&root, "s").expect("listed").len(), 1);
        delete(&root, "s", "t").expect("deleted");
        assert_eq!(read(&root, "s", "t").expect("read"), None);
        let index = fs::read_to_string(root.join("s").join("index.json")).expect("the list");
        assert!(!index.contains("Herons"));
        assert!(list(&root, "s").expect("listed").is_empty());
        delete(&root, "s", "t").expect("deleting nothing is fine");
        let _ = orden_base::carry::delete(&root);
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
        let _ = orden_base::carry::delete(&root);
    }
}
