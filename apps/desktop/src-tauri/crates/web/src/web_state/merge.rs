use std::collections::HashMap;
use std::path::Path;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::Value;
use tauri::Webview;

use super::cookies::{self, ends, now};
use super::isolated::{self, quoted};
use super::restore_view::Hidden;
use super::{DUMP, RESTORE};

const DATABASE_MOST: u64 = 16 * 1024 * 1024;
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Merged {
    pub cookies: usize,
    pub kept: usize,
    pub origins: usize,
    pub left: usize,
}
#[derive(Deserialize)]
struct Listed {
    origin: String,
    local: Option<Vec<(String, String)>>,
    databases: Vec<Listing>,
}
#[derive(Deserialize)]
struct Listing {
    name: String,
}
#[derive(Deserialize)]
struct Dumped<'a> {
    skip: Option<String>,
    #[serde(borrow)]
    db: Option<&'a RawValue>,
}
fn identity(cookie: &Value) -> [String; 4] {
    let said = |key: &str| cookie[key].to_string();
    [said("name"), said("domain").to_ascii_lowercase(), said("path"), said("partitionKey")]
}
pub fn chosen(
    mut from: Vec<Value>,
    into: &[Value],
    from_used_last: bool,
    at: f64,
) -> (Vec<Value>, usize) {
    let theirs: HashMap<_, _> = into.iter().map(|one| (identity(one), ends(one))).collect();
    let mut kept = 0;
    from.retain(|one| {
        let mine = ends(one);
        if mine.is_some_and(|end| end <= at) {
            return false;
        }
        let newer = match (mine, theirs.get(&identity(one))) {
            (_, None) => true,
            (Some(mine), Some(Some(theirs))) => match mine.total_cmp(theirs) {
                std::cmp::Ordering::Equal => from_used_last,
                order => order.is_gt(),
            },
            _ => from_used_last,
        };
        kept += usize::from(!newer);
        newer
    });
    (from, kept)
}
pub fn last_used(folder: &Path) -> Option<SystemTime> {
    fn newest(at: &Path, depth: u8, seen: &mut usize) -> Option<SystemTime> {
        let mut best = std::fs::metadata(at).ok()?.modified().ok();
        if depth == 0 {
            return best;
        }
        for entry in std::fs::read_dir(at).ok()?.flatten() {
            *seen += 1;
            if *seen > 20_000 {
                break;
            }
            let path = entry.path();
            let here = if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                newest(&path, depth - 1, seen)
            } else {
                entry.metadata().ok().and_then(|one| one.modified().ok())
            };
            best = best.max(here);
        }
        best
    }
    newest(folder, 5, &mut 0)
}
pub async fn merge(
    caller: &Webview,
    from: &str,
    into: Option<&str>,
    origins: &[String],
    from_used_last: bool,
) -> Result<Merged, String> {
    let window = caller.window();
    let mut old = Hidden::open(&window, Some(from)).await?;
    let mut global = Hidden::open(&window, into).await?;
    let theirs = cookies::every(old.view()).await?;
    let ours = cookies::every(global.view()).await?;
    let (taken, kept) = chosen(theirs, &ours, from_used_last, now());
    cookies::put(global.view(), &taken).await?;
    let mut merged = Merged { cookies: taken.len(), kept, ..Merged::default() };
    for origin in origins {
        match copied(&mut old, &mut global, origin, into.is_some()).await {
            Ok(true) => merged.origins += 1,
            Ok(false) | Err(_) => merged.left += 1,
        }
    }
    Ok(merged)
}
pub fn takes_storage(into_has: bool, fresh: bool) -> bool {
    fresh || !into_has
}
async fn copied(
    old: &mut Hidden,
    global: &mut Hidden,
    origin: &str,
    fresh: bool,
) -> Result<bool, String> {
    let listing = quoted(r#"{"session":false}"#)?;
    let list = format!("ordenDump('list', {listing})");
    global.visit(origin).await?;
    let there: Listed = parsed(&isolated::run(global.view(), DUMP, &list).await?)?;
    if there.origin != origin {
        return Err(format!("the page was on {} rather than {origin}", there.origin));
    }
    let has =
        there.local.as_ref().is_some_and(|items| !items.is_empty()) || !there.databases.is_empty();
    if !takes_storage(has, fresh) {
        return Ok(false);
    }
    old.visit(origin).await?;
    let here: Listed = parsed(&isolated::run(old.view(), DUMP, &list).await?)?;
    let local = here.local.unwrap_or_default();
    if local.is_empty() && here.databases.is_empty() {
        return Ok(false);
    }
    let mut databases = Vec::new();
    for listing in &here.databases {
        let args = serde_json::json!({ "name": listing.name, "most": DATABASE_MOST }).to_string();
        let text =
            isolated::run(old.view(), DUMP, &format!("ordenDump('database', {})", quoted(&args)?))
                .await?;
        let dumped: Dumped<'_> = parsed(&text)?;
        if let (None, Some(db)) = (dumped.skip, dumped.db) {
            databases.push(db.get().to_owned());
        }
    }
    if !local.is_empty() {
        let items = serde_json::to_string(&local).map_err(|error| error.to_string())?;
        isolated::run(
            global.view(),
            RESTORE,
            &format!("ordenRestore('local', {})", quoted(&items)?),
        )
        .await?;
    }
    for database in &databases {
        isolated::run(
            global.view(),
            RESTORE,
            &format!("ordenRestore('database', {})", quoted(database)?),
        )
        .await?;
    }
    Ok(true)
}
fn parsed<'a, T: Deserialize<'a>>(text: &'a str) -> Result<T, String> {
    serde_json::from_str(text).map_err(|error| format!("the page answered nonsense: {error}"))
}
#[cfg(test)]
mod tests {
    use super::{chosen, takes_storage};
    use serde_json::{json, Value};

    #[test]
    fn the_shared_store_keeps_an_origin_s_storage_and_a_fresh_store_takes_the_copy() {
        assert!(takes_storage(false, false), "nothing there: copied");
        assert!(!takes_storage(true, false), "the shared store's own storage stands");
        assert!(takes_storage(true, true), "a store made for the copy holds nothing of its own");
        assert!(takes_storage(false, true));
    }
    fn cookie(name: &str, value: &str, expires: Option<f64>) -> Value {
        json!({
            "name": name, "value": value, "domain": ".example.com", "path": "/",
            "expires": expires.unwrap_or(-1.0), "session": expires.is_none(),
        })
    }
    #[test]
    fn a_cookie_the_global_store_lacks_is_copied() {
        let (taken, kept) = chosen(vec![cookie("sid", "space", Some(2e9))], &[], false, 1e9);
        assert_eq!(taken.len(), 1);
        assert_eq!(kept, 0);
    }
    #[test]
    fn of_two_copies_the_later_expiry_wins() {
        let into = [cookie("sid", "global", Some(1.5e9))];
        let (taken, kept) = chosen(vec![cookie("sid", "space", Some(2e9))], &into, false, 1e9);
        assert_eq!(taken[0]["value"], "space");
        assert_eq!(kept, 0);
        let into = [cookie("sid", "global", Some(3e9))];
        let (taken, kept) = chosen(vec![cookie("sid", "space", Some(2e9))], &into, true, 1e9);
        assert!(taken.is_empty(), "the global store's own was set later");
        assert_eq!(kept, 1);
    }
    #[test]
    fn two_session_cookies_go_to_the_store_used_last() {
        let into = [cookie("sid", "global", None)];
        let from = vec![cookie("sid", "space", None)];
        assert_eq!(chosen(from.clone(), &into, true, 1e9).0.len(), 1);
        assert_eq!(chosen(from, &into, false, 1e9).1, 1);
    }
    #[test]
    fn an_ended_cookie_is_left_behind() {
        assert!(chosen(vec![cookie("old", "x", Some(5e8))], &[], true, 1e9).0.is_empty());
    }
    #[test]
    fn a_partitioned_cookie_is_its_own_cookie() {
        let mut parted = cookie("sid", "parted", Some(2e9));
        parted["partitionKey"] =
            json!({ "topLevelSite": "https://shop.example", "hasCrossSiteAncestor": false });
        let into = [cookie("sid", "global", Some(3e9))];
        let (taken, _) = chosen(vec![parted], &into, false, 1e9);
        assert_eq!(taken.len(), 1, "a partition is another cookie than the unpartitioned one");
    }
}
