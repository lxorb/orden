use std::collections::HashMap;

use serde::Deserialize;
use serde_json::value::RawValue;
use serde_json::Value;
use tauri::Webview;

use super::cookies::{self, ends, now};
use super::restore_view::Hidden;
use super::PATIENCE;

const DUMP: &str = include_str!("scripts/dump.js");
const RESTORE: &str = include_str!("scripts/restore.js");
const DATABASE_MOST: u64 = 16 * 1024 * 1024;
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
fn chosen(mut from: Vec<Value>, into: &[Value], at: f64) -> Vec<Value> {
    let theirs: HashMap<_, _> =
        into.iter().filter_map(|one| Some((identity(one), ends(one)?))).collect();
    from.retain(|one| {
        ends(one).is_none_or(|end| {
            end > at && theirs.get(&identity(one)).is_none_or(|theirs| end >= *theirs)
        })
    });
    from
}
pub async fn merge(
    caller: &Webview,
    from: &str,
    into: Option<&str>,
    origins: &[String],
) -> Result<(), String> {
    let window = caller.window();
    let mut old = Hidden::open(&window, Some(from)).await?;
    let mut global = Hidden::open(&window, into).await?;
    let theirs = cookies::every(old.view()).await?;
    let ours = cookies::every(global.view()).await?;
    cookies::put(global.view(), &chosen(theirs, &ours, now())).await?;
    let web = |one: &&String| one.starts_with("https://") || one.starts_with("http://");
    for origin in origins.iter().filter(web) {
        let _ = copied(&mut old, &mut global, origin, into.is_some()).await;
    }
    Ok(())
}
fn takes_storage(into_has: bool, fresh: bool) -> bool {
    fresh || !into_has
}
async fn copied(
    old: &mut Hidden,
    global: &mut Hidden,
    origin: &str,
    fresh: bool,
) -> Result<(), String> {
    let list = r#"{"session":false}"#;
    global.visit(origin).await?;
    let there: Listed = parsed(&dump(global, "list", list).await?)?;
    if there.origin != origin {
        return Err(format!("the page was on {} rather than {origin}", there.origin));
    }
    let has =
        there.local.as_ref().is_some_and(|items| !items.is_empty()) || !there.databases.is_empty();
    if !takes_storage(has, fresh) {
        return Ok(());
    }
    old.visit(origin).await?;
    let here: Listed = parsed(&dump(old, "list", list).await?)?;
    let local = here.local.unwrap_or_default();
    let mut databases = Vec::new();
    for listing in &here.databases {
        let args = serde_json::json!({ "name": listing.name, "most": DATABASE_MOST }).to_string();
        let text = dump(old, "database", &args).await?;
        let dumped: Dumped<'_> = parsed(&text)?;
        if let (None, Some(db)) = (dumped.skip, dumped.db) {
            databases.push(db.get().to_owned());
        }
    }
    if !local.is_empty() {
        let items = serde_json::to_string(&local).map_err(|error| error.to_string())?;
        restore(global, "local", &items).await?;
    }
    for database in &databases {
        restore(global, "database", database).await?;
    }
    Ok(())
}
async fn dump(from: &Hidden, what: &str, args: &str) -> Result<String, String> {
    said(from, format!("{DUMP}\n;ordenDump('{what}', {})", Value::from(args))).await
}
async fn restore(into: &Hidden, what: &str, args: &str) -> Result<String, String> {
    said(into, format!("{RESTORE}\n;ordenRestore('{what}', {})", Value::from(args))).await
}
async fn said(page: &Hidden, expression: String) -> Result<String, String> {
    let view = page.view().clone();
    let said = orden_base::lane::off_the_runtime(move || {
        crate::web_worlds::evaluated(&view, "orden-state", &expression, PATIENCE)
    })
    .await?;
    said.as_str().map(str::to_owned).ok_or_else(|| "the script answered nothing".to_owned())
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
        assert_eq!(chosen(vec![cookie("sid", "space", Some(2e9))], &[], 1e9).len(), 1);
    }
    #[test]
    fn of_two_copies_the_later_expiry_wins_and_a_tie_goes_to_the_copy() {
        let taken = |mine, theirs| {
            let into = [cookie("sid", "global", theirs)];
            chosen(vec![cookie("sid", "space", mine)], &into, 1e9).len()
        };
        assert_eq!(taken(Some(2e9), Some(1.5e9)), 1);
        assert_eq!(taken(Some(2e9), Some(3e9)), 0, "the global store's own was set later");
        assert_eq!(taken(Some(2e9), Some(2e9)), 1);
        assert_eq!(taken(None, None), 1);
    }
    #[test]
    fn an_ended_cookie_is_left_behind() {
        assert!(chosen(vec![cookie("old", "x", Some(5e8))], &[], 1e9).is_empty());
    }
    #[test]
    fn a_partitioned_cookie_is_its_own_cookie() {
        let mut parted = cookie("sid", "parted", Some(2e9));
        parted["partitionKey"] =
            json!({ "topLevelSite": "https://shop.example", "hasCrossSiteAncestor": false });
        let into = [cookie("sid", "global", Some(3e9))];
        let taken = chosen(vec![parted], &into, 1e9);
        assert_eq!(taken.len(), 1, "a partition is another cookie than the unpartitioned one");
    }
}
