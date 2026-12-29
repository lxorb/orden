use rusqlite::types::Value as Sql;
use rusqlite::{
    params_from_iter, Connection, ErrorCode, OpenFlags, OptionalExtension, TransactionBehavior,
};
use serde::Serialize;
use serde_json::{Map, Value as Json};
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::passing::{Passing, Piece};
use super::tables::{table, Table};
use super::wire::{frame, from_sql, to_sql, unframe, Batch, Change, Parts, Query};
use orden_base::carry::replace;
use orden_base::paths::{cannot, made};
use orden_base::words::{is_id, uuid};

const MIGRATIONS: [&str; 1] = [include_str!("1.sql")];
const LATER: &str = include_str!("later.sql");
const PATIENCE: Duration = Duration::from_secs(5);
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub device: String,
    pub was_clean: bool,
    pub schema: usize,
    pub recovered: bool,
}
#[derive(Debug)]
pub enum Refused {
    Damaged(String),
    Newer(usize),
    Other(String),
}
impl Refused {
    pub fn said(&self) -> String {
        match self {
            Self::Damaged(why) | Self::Other(why) => why.clone(),
            Self::Newer(schema) => format!(
                "the sync store is at schema {schema}, which a newer Orden wrote; this one knows {}",
                MIGRATIONS.len()
            ),
        }
    }
}
impl From<rusqlite::Error> for Refused {
    fn from(error: rusqlite::Error) -> Self {
        if damaged(&error) {
            Self::Damaged(format!("the sync store is damaged: {error}"))
        } else {
            Self::Other(format!("the sync store failed: {error}"))
        }
    }
}
fn damaged(error: &rusqlite::Error) -> bool {
    error
        .sqlite_error_code()
        .is_some_and(|code| matches!(code, ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase))
}
#[derive(Debug, PartialEq, Eq)]
pub struct Failed {
    pub said: String,
    pub damaged: bool,
}
impl From<rusqlite::Error> for Failed {
    fn from(error: rusqlite::Error) -> Self {
        Self { damaged: damaged(&error), said: format!("the sync store failed: {error}") }
    }
}
impl From<String> for Failed {
    fn from(said: String) -> Self {
        Self { said, damaged: false }
    }
}
pub struct Store {
    conn: Connection,
    pub opened: Opened,
    pub passing: Passing,
}
impl Store {
    pub fn open_as(path: &Path, device: Option<&str>) -> Result<Self, Refused> {
        if let Some(folder) = path.parent() {
            made(folder).map_err(Refused::Other)?;
        }
        match Self::opened(path, false, device) {
            Err(Refused::Damaged(_)) => {
                set_aside(path)?;
                Self::opened(path, true, device)
            }
            other => other,
        }
    }
    #[cfg(test)]
    pub fn open(path: &Path) -> Result<Self, Refused> {
        Self::open_as(path, None)
    }
    fn opened(path: &Path, recovered: bool, preferred: Option<&str>) -> Result<Self, Refused> {
        let conn = Connection::open(path)?;
        conn.busy_timeout(PATIENCE)?;
        let mode: String =
            conn.pragma_update_and_check(None, "journal_mode", "wal", |row| row.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            return Err(Refused::Other(format!(
                "the sync store could not keep a write-ahead log ({mode})"
            )));
        }
        waits_for_disk(&conn, true)?;
        let schema = migrated(&conn)?;
        let device = device(&conn, preferred)?;
        let was_clean = mark_clean(&conn, false)?;
        let opened = Opened { device, was_clean, schema, recovered };
        Ok(Self { conn, opened, passing: Passing::default() })
    }
    pub fn mark_clean(&self, clean: bool) -> Result<bool, rusqlite::Error> {
        mark_clean(&self.conn, clean)
    }
    pub fn read(&mut self, queries: &[Query]) -> Result<(Json, Vec<Vec<u8>>), Failed> {
        let snapshot = self.conn.transaction_with_behavior(TransactionBehavior::Deferred)?;
        let mut parts = Parts::default();
        let mut answers = Vec::with_capacity(queries.len());
        for query in queries {
            answers.push(match query {
                Query::Get { table: name, key } => {
                    let table = table(name)?;
                    let sql = format!(
                        "select {} from {} where {} = ?1",
                        table.listed(),
                        table.name,
                        table.key
                    );
                    let mut rows =
                        rows(&snapshot, table, &sql, &[Sql::Text(key.clone())], &mut parts)?;
                    rows.pop().unwrap_or(Json::Null)
                }
                Query::Scan { table: name, space } => {
                    let table = table(name)?;
                    let (filter, values) = match (space, table.space) {
                        (None, _) => (String::new(), Vec::new()),
                        (Some(space), Some(column)) => {
                            (format!(" where {column} = ?1"), vec![Sql::Text(space.clone())])
                        }
                        (Some(_), None) => {
                            return Err(format!("{} rows belong to no space", table.name).into())
                        }
                    };
                    let sql = format!(
                        "select {} from {}{filter} order by {}",
                        table.listed(),
                        table.name,
                        table.order.unwrap_or(table.key)
                    );
                    Json::Array(rows(&snapshot, table, &sql, &values, &mut parts)?)
                }
            });
        }
        Ok((Json::Array(answers), parts.into_parts()))
    }
    pub fn answers(&mut self, queries: &[Query], most: usize) -> Result<Vec<u8>, Failed> {
        let (answers, parts) = self.read(queries)?;
        Ok(self.passing.goes(frame(&answers, &parts), most))
    }
    pub fn takes(&mut self, piece: &Piece, bytes: &[u8]) -> Result<Option<Vec<usize>>, Failed> {
        let Some(whole) = self.passing.came(piece, bytes)? else { return Ok(None) };
        let (value, parts) = unframe(&whole)?;
        let batch: Batch = serde_json::from_value(value)
            .map_err(|error| format!("the sync store was sent an odd change: {error}"))?;
        self.write(&batch.changes, &parts, batch.lasts).map(Some)
    }
    pub fn write(
        &mut self,
        changes: &[Change],
        parts: &[&[u8]],
        lasts: bool,
    ) -> Result<Vec<usize>, Failed> {
        waits_for_disk(&self.conn, lasts)?;
        let batch = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut counts = Vec::with_capacity(changes.len());
        for change in changes {
            counts.push(match change {
                Change::Put { table: name, row } => put(&batch, table(name)?, row, parts)?,
                Change::Patch { table: name, key, set } => {
                    patch(&batch, table(name)?, key, set, parts)?
                }
                Change::Delete { table: name, key } => {
                    let table = table(name)?;
                    let sql = format!("delete from {} where {} = ?1", table.name, table.key);
                    run(&batch, &sql, vec![Sql::Text(key.clone())])?
                }
                Change::Clear { table: name, space } => {
                    let table = table(name)?;
                    let column = table
                        .space
                        .ok_or_else(|| format!("{} rows belong to no space", table.name))?;
                    let sql = format!("delete from {} where {column} = ?1", table.name);
                    run(&batch, &sql, vec![Sql::Text(space.clone())])?
                }
            });
        }
        batch.commit()?;
        Ok(counts)
    }
    pub fn close(self) -> Result<(), String> {
        self.conn.close().map_err(|(_, error)| format!("the sync store would not close: {error}"))
    }
}
fn rows(
    conn: &Connection,
    table: &Table,
    sql: &str,
    values: &[Sql],
    parts: &mut Parts,
) -> Result<Vec<Json>, Failed> {
    let mut statement = conn.prepare_cached(sql)?;
    let mut rows = statement.query(params_from_iter(values))?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut object = Map::with_capacity(table.columns.len());
        for (at, column) in table.columns.iter().enumerate() {
            let value = row.get_ref(at)?;
            object.insert(column.name.to_owned(), from_sql(column, value, parts)?);
        }
        out.push(Json::Object(object));
    }
    Ok(out)
}
fn run(conn: &Connection, sql: &str, values: Vec<Sql>) -> Result<usize, Failed> {
    Ok(conn.prepare_cached(sql)?.execute(params_from_iter(values))?)
}
fn put(
    conn: &Connection,
    table: &Table,
    row: &Map<String, Json>,
    parts: &[&[u8]],
) -> Result<usize, Failed> {
    for name in row.keys() {
        table.column(name)?;
    }
    let mut values = Vec::with_capacity(table.columns.len());
    for column in table.columns {
        let value = row.get(column.name).unwrap_or(&Json::Null);
        values.push(to_sql(table, column, value, parts)?);
    }
    let slots = vec!["?"; values.len()].join(", ");
    let sql =
        format!("insert or replace into {} ({}) values ({slots})", table.name, table.listed());
    run(conn, &sql, values)
}
fn patch(
    conn: &Connection,
    table: &Table,
    key: &str,
    set: &Map<String, Json>,
    parts: &[&[u8]],
) -> Result<usize, Failed> {
    let keyed = table.key;
    if set.is_empty() {
        return Err(format!("a patch of {} changes nothing", table.name).into());
    }
    let mut assignments = Vec::with_capacity(set.len());
    let mut values = Vec::with_capacity(set.len() + 1);
    for (name, value) in set {
        let column = table.column(name)?;
        if column.name == keyed {
            return Err(format!("a patch of {} cannot change its {keyed}", table.name).into());
        }
        assignments.push(format!("{} = ?", column.name));
        values.push(to_sql(table, column, value, parts)?);
    }
    values.push(Sql::Text(key.to_owned()));
    let sql = format!("update {} set {} where {keyed} = ?", table.name, assignments.join(", "));
    run(conn, &sql, values)
}
pub fn migrated_with(conn: &Connection, migrations: &[&str]) -> Result<usize, Refused> {
    let has_meta: bool = conn.query_row(
        "select exists (select 1 from sqlite_master where type = 'table' and name = 'meta')",
        [],
        |row| row.get(0),
    )?;
    let at: usize = if has_meta {
        let said: Option<i64> = conn
            .query_row("select value from meta where key = 'schema'", [], |row| row.get(0))
            .optional()?;
        said.and_then(|one| usize::try_from(one).ok()).unwrap_or(0)
    } else {
        0
    };
    if at > migrations.len() {
        return Err(Refused::Newer(at));
    }
    for (done, sql) in migrations.iter().enumerate().skip(at) {
        let step = conn.unchecked_transaction()?;
        step.execute_batch(sql)?;
        step.execute(
            "insert or replace into meta (key, value) values ('schema', ?1)",
            [i64::try_from(done + 1).unwrap_or(i64::MAX)],
        )?;
        step.commit()?;
    }
    Ok(migrations.len())
}
pub fn migrated(conn: &Connection) -> Result<usize, Refused> {
    let schema = migrated_with(conn, &MIGRATIONS)?;
    if conn.prepare("select mark from entries").is_err() {
        conn.execute_batch(LATER)?;
    }
    conn.execute_batch("drop table if exists web")?;
    Ok(schema)
}
pub fn device_of(path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .ok()?;
    conn.busy_timeout(PATIENCE).ok()?;
    conn.query_row("select value from meta where key = 'device'", [], |row| row.get(0))
        .optional()
        .ok()
        .flatten()
}
fn device(conn: &Connection, preferred: Option<&str>) -> Result<String, Refused> {
    let kept: Option<String> = conn
        .query_row("select value from meta where key = 'device'", [], |row| row.get(0))
        .optional()?;
    if let Some(kept) = kept {
        return Ok(kept);
    }
    let made = if let Some(one) = preferred.filter(|one| one.len() >= 8 && is_id(one, 64)) {
        one.to_owned()
    } else {
        let mut random = [0_u8; 16];
        getrandom::fill(&mut random)
            .map_err(|error| Refused::Other(format!("no randomness for a device id: {error}")))?;
        uuid(random)
    };
    conn.execute("insert into meta (key, value) values ('device', ?1)", [&made])?;
    Ok(made)
}
pub fn waits_for_disk(conn: &Connection, waits: bool) -> Result<(), rusqlite::Error> {
    conn.pragma_update(None, "fullfsync", true)?;
    conn.pragma_update(None, "synchronous", if waits { "full" } else { "normal" })
}
fn mark_clean(conn: &Connection, clean: bool) -> Result<bool, rusqlite::Error> {
    waits_for_disk(conn, true)?;
    let before: Option<i64> = conn
        .query_row("select value from meta where key = 'clean_exit'", [], |row| row.get(0))
        .optional()?;
    conn.execute(
        "insert or replace into meta (key, value) values ('clean_exit', ?1)",
        [i64::from(clean)],
    )?;
    Ok(before.is_none_or(|said| said != 0))
}
pub fn set_aside(path: &Path) -> Result<(), Refused> {
    let aside = with_suffix(path, ".damaged");
    let _ = orden_base::kept::delete_own_file(&aside);
    replace(path, &aside).map_err(|error| Refused::Other(cannot("set aside", path, &error)))?;
    for suffix in ["-wal", "-shm"] {
        let _ = orden_base::kept::delete_own_file(with_suffix(path, suffix));
    }
    Ok(())
}
pub fn moved(from: &Path, to: &Path) -> Result<(), String> {
    nobody_reads(from)?;
    replace(from, to).map_err(|error| cannot("move", from, &error))
}
pub fn nobody_reads(path: &Path) -> Result<(), String> {
    match log_gone(path, PATIENCE) {
        Ok(()) | Err(Refused::Damaged(_)) => Ok(()),
        Err(refused) => Err(refused.said()),
    }
}
fn log_gone(path: &Path, patience: Duration) -> Result<(), Refused> {
    let kept = OpenFlags::default() - OpenFlags::SQLITE_OPEN_CREATE;
    let conn = Connection::open_with_flags(path, kept)?;
    conn.busy_timeout(patience)?;
    let mode: String = conn.query_row("pragma journal_mode=delete", [], |row| row.get(0))?;
    if mode != "delete" {
        return Err(Refused::Other(format!("{} is in use", path.display())));
    }
    Ok(conn.close().map_err(|(_, error)| error)?)
}
pub fn files_of(path: &Path) -> [PathBuf; 4] {
    [
        path.to_path_buf(),
        with_suffix(path, "-wal"),
        with_suffix(path, "-shm"),
        with_suffix(path, ".damaged"),
    ]
}
fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}
#[cfg(test)]
mod tests {
    use super::{device_of, files_of, log_gone, migrated_with, moved, Refused, Store, MIGRATIONS};
    use crate::sync_store::passing::Piece;
    use crate::sync_store::wire::{frame, unframe, Change, Parts, Query};
    use rusqlite::Connection;
    use serde_json::{json, Value as Json};
    use std::io::{BufRead, BufReader};
    use std::path::Path;
    use std::process::{Command, Stdio};

    fn opened(path: &Path) -> Store {
        match Store::open(path) {
            Ok(store) => store,
            Err(refused) => panic!("{}", refused.said()),
        }
    }
    fn changes(value: Json) -> Vec<Change> {
        serde_json::from_value(value).expect("changes")
    }
    fn queries(value: Json) -> Vec<Query> {
        serde_json::from_value(value).expect("queries")
    }
    fn read(store: &mut Store, asked: Json) -> (Json, Vec<Vec<u8>>) {
        store.read(&queries(asked)).expect("a read")
    }
    fn file(hash: &str) -> Json {
        json!({ "t": "put", "table": "files", "row": { "hash": hash, "state": "here" } })
    }
    #[test]
    fn a_new_store_takes_the_device_id_it_is_given() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("sync.db");
        let made = "0123456789abcdef0123456789abcdef";
        let store = Store::open_as(&path, Some(made)).expect("a store");
        assert_eq!(store.opened.device, made);
        store.close().expect("closed");
        let again = Store::open_as(&path, Some("ffffffffffffffffffffffffffffffff")).expect("again");
        assert_eq!(again.opened.device, made, "a store keeps its own");
        again.close().expect("closed");
        let other = dir.path().join("other.db");
        let odd = Store::open_as(&other, Some("../not an id")).expect("a store");
        assert_eq!(odd.opened.device.len(), 36);
    }
    #[test]
    fn the_device_id_is_read_without_opening_the_store() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("sync.db");
        assert_eq!(device_of(&path), None);
        assert!(!path.exists(), "a look makes no store");
        let store = Store::open(&path).expect("a store");
        let device = store.opened.device.clone();
        assert_eq!(device_of(&path).as_deref(), Some(device.as_str()));
        store.mark_clean(true).expect("said");
        store.close().expect("closed");
        assert_eq!(device_of(&path).as_deref(), Some(device.as_str()));
        let again = Store::open(&path).expect("again");
        assert!(again.opened.was_clean, "the look left the quit clean");
    }
    #[test]
    fn a_new_store_is_at_the_latest_schema_with_a_device_of_its_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("sync").join("account.db");
        let store = opened(&path);
        assert_eq!(store.opened.schema, MIGRATIONS.len());
        assert!(!store.opened.recovered);
        assert!(store.opened.was_clean, "a new store has nothing to rotate");
        let device = store.opened.device.clone();
        assert_eq!(device.len(), 36);
        assert_eq!(device.chars().nth(14), Some('4'), "{device}");
        store.close().expect("closed");
        let again = opened(&path);
        assert_eq!(again.opened.device, device, "the device id is kept");
    }
    #[test]
    fn clean_exit_is_false_until_said_otherwise() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        opened(&path).close().expect("closed without a word");
        let crashed = opened(&path);
        assert!(!crashed.opened.was_clean, "nothing said it ended cleanly");
        assert_eq!(crashed.mark_clean(true), Ok(false));
        crashed.close().expect("closed");
        let clean = opened(&path);
        assert!(clean.opened.was_clean);
        clean.close().expect("closed");
        assert!(!opened(&path).opened.was_clean);
    }
    #[test]
    fn a_migration_runs_once_and_keeps_what_was_there() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        let mut store = opened(&path);
        store.write(&changes(json!([file("h")])), &[], false).expect("a row");
        store.close().expect("closed");
        let conn = Connection::open(&path).expect("the file");
        let second = [MIGRATIONS[0], "alter table files add column size integer;"];
        assert!(matches!(migrated_with(&conn, &second), Ok(2)));
        assert!(matches!(migrated_with(&conn, &second), Ok(2)), "and not twice");
        let kept: String = conn
            .query_row("select state from files where hash = 'h'", [], |row| row.get(0))
            .expect("the row survived");
        assert_eq!(kept, "here");
        drop(conn);
        let Err(refused) = Store::open(&path) else {
            panic!("a store from a newer Orden was opened");
        };
        assert!(matches!(refused, Refused::Newer(2)), "{}", refused.said());
        let conn = Connection::open(&path).expect("the file");
        let columns: i64 = conn
            .query_row("select count(*) from pragma_table_info('files')", [], |row| row.get(0))
            .expect("its shape");
        assert_eq!(columns, 3, "left as the newer Orden made it");
    }
    #[test]
    fn a_column_added_later_joins_a_store_that_lacks_it_and_an_older_orden_still_opens_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        let conn = Connection::open(&path).expect("a file");
        conn.execute_batch(MIGRATIONS[0]).expect("the shape of an older Orden");
        conn.execute_batch(
            "insert into meta (key, value) values ('schema', 1);
             create table web (key text primary key);
             insert into entries (id, space_id, kind, name, local_path, deleted)
             values ('a', 's', 'note', 'A.md', 'A.md', 0);",
        )
        .expect("a row it wrote");
        drop(conn);
        for _ in 0..2 {
            assert_eq!(opened(&path).opened.schema, 1, "the number an older Orden asks for");
        }
        let conn = Connection::open(&path).expect("the file");
        let kept = conn.query_row("select name, mark from entries", [], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
        });
        assert_eq!(kept.expect("the row"), ("A.md".to_owned(), None));
        assert!(conn.prepare("select key from web").is_err(), "a table nothing uses is gone");
    }
    #[test]
    fn a_file_that_is_not_a_store_is_set_aside_and_a_new_one_made() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        orden_base::paths::put(&path, b"this was never a database, not even a little bit")
            .expect("junk");
        let store = opened(&path);
        assert!(store.opened.recovered);
        assert_eq!(store.opened.schema, MIGRATIONS.len());
        let aside = &files_of(&path)[3];
        assert!(aside.exists(), "the damaged copy is kept");
    }
    #[test]
    fn a_store_another_orden_has_open_is_not_moved() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        let store = opened(&path);
        let gone = || log_gone(&path, std::time::Duration::ZERO);
        assert!(matches!(gone(), Err(Refused::Other(_))));
        store.close().expect("closed");
        assert!(gone().is_ok());
        let missing = dir.path().join("b.db");
        assert!(moved(&missing, &path).is_err());
        assert!(!missing.exists());
        assert!(device_of(&path).is_some(), "a store that is gone never takes the place of one");
    }
    #[test]
    fn a_batch_that_fails_leaves_nothing() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut store = opened(&dir.path().join("a.db"));
        let refused = store.write(
            &changes(json!([
                file("a"),
                file("b"),
                { "t": "put", "table": "files", "row": { "hash": "c", "state": 3 } },
            ])),
            &[],
            false,
        );
        assert!(refused.is_err());
        let unknown = store.write(
            &changes(json!([
                file("a"),
                { "t": "patch", "table": "files", "key": "a", "set": { "hash": "z" } },
            ])),
            &[],
            false,
        );
        assert!(unknown.expect_err("a key changed").said.contains("cannot change"));
        let (answer, _) = read(&mut store, json!([{ "t": "scan", "table": "files" }]));
        assert_eq!(answer, json!([[]]));
        assert_eq!(store.write(&changes(json!([file("a")])), &[], false), Ok(vec![1]));
    }
    #[test]
    fn a_batch_that_lasts_and_the_mark_of_a_start_wait_for_the_disk() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut store = opened(&dir.path().join("a.db"));
        let waits = |store: &Store| {
            let sync = store.conn.query_row("pragma synchronous", [], |row| row.get::<_, i64>(0));
            sync.expect("how it syncs") == 2
        };
        assert!(waits(&store));
        store.write(&changes(json!([file("h")])), &[], false).expect("written");
        assert!(!waits(&store));
        store.write(&changes(json!([file("i")])), &[], true).expect("written");
        assert!(waits(&store));
        store.write(&changes(json!([file("j")])), &[], false).expect("written");
        store.mark_clean(false).expect("said");
        assert!(waits(&store));
    }
    #[test]
    fn each_operation_does_what_it_says() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut store = opened(&dir.path().join("a.db"));
        let entry = |id: &str, space: &str| {
            json!({ "t": "put", "table": "entries", "row": {
                "id": id, "space_id": space, "kind": "note", "parent": null, "name": format!("{id}.md"),
                "local_path": format!("{id}.md"), "deleted": false,
            } })
        };
        let counts = store
            .write(
                &changes(json!([
                    entry("b", "one"),
                    entry("a", "one"),
                    entry("c", "two"),
                    { "t": "patch", "table": "entries", "key": "a", "set": { "size": 12, "deleted": true } },
                    { "t": "patch", "table": "entries", "key": "missing", "set": { "size": 1 } },
                ])),
                &[],
                false,
            )
            .expect("written");
        assert_eq!(counts, [1, 1, 1, 1, 0], "a patch of nothing says so");
        let (answer, _) = read(
            &mut store,
            json!([
                { "t": "get", "table": "entries", "key": "a" },
                { "t": "get", "table": "entries", "key": "nobody" },
                { "t": "scan", "table": "entries", "space": "one" },
            ]),
        );
        assert_eq!(answer[0]["size"], 12);
        assert_eq!(answer[0]["deleted"], true);
        assert_eq!(answer[0]["mtime"], Json::Null);
        assert_eq!(answer[1], Json::Null);
        let ids: Vec<&str> = answer[2]
            .as_array()
            .expect("rows")
            .iter()
            .filter_map(|row| row["id"].as_str())
            .collect();
        assert_eq!(ids, ["a", "b"]);
        let counts = store
            .write(
                &changes(json!([
                    { "t": "delete", "table": "entries", "key": "b" },
                    { "t": "clear", "table": "entries", "space": "two" },
                ])),
                &[],
                false,
            )
            .expect("removed");
        assert_eq!(counts, [1, 1]);
        let (answer, _) = read(&mut store, json!([{ "t": "scan", "table": "entries" }]));
        assert_eq!(answer[0].as_array().map(Vec::len), Some(1));
        assert!(store
            .read(&queries(json!([{ "t": "scan", "table": "files", "space": "one" }])))
            .is_err());
    }
    #[test]
    fn bytes_come_back_as_they_went() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut store = opened(&dir.path().join("a.db"));
        let every: Vec<u8> = (0..=255).collect();
        let large: Vec<u8> = (0..1_000_000_u32).map(|at| (at % 251) as u8).collect();
        let mut parts = Parts::default();
        let confirmed = parts.add(&large);
        let sv = parts.add(&every);
        let empty = parts.add(&[]);
        let sent = frame(
            &json!([{ "t": "put", "table": "docs", "row": {
                "id": "n", "epoch": 1, "client_id": 4_294_967_295_u32, "confirmed": confirmed,
                "confirmed_sv": sv, "pending": empty, "pending_at": 1_700_000_000_000_i64,
            } }]),
            &parts.into_parts(),
        );
        let (value, tail) = unframe(&sent).expect("the envelope");
        let batch: Vec<Change> = serde_json::from_value(value).expect("changes");
        store.write(&batch, &tail, false).expect("written");
        let (answer, parts) =
            read(&mut store, json!([{ "t": "get", "table": "docs", "key": "n" }]));
        let slice = |value: &Json| {
            let at = usize::try_from(value["$part"].as_u64().expect("a part")).expect("fits");
            parts[at].clone()
        };
        let row = &answer[0];
        assert_eq!(slice(&row["confirmed"]), large);
        assert_eq!(slice(&row["confirmed_sv"]), every);
        assert_eq!(slice(&row["pending"]), Vec::<u8>::new());
        assert_eq!(row["client_id"], 4_294_967_295_u32);
    }
    #[test]
    fn a_space_of_any_size_is_written_at_once_and_read_back() {
        const NOTES: usize = 10_000;
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        let mut store = opened(&path);
        let mut parts = Parts::default();
        let rows: Vec<Json> = (0..NOTES)
            .flat_map(|at| {
                let id = format!("doc-{at:05}");
                let doc = json!({ "t": "put", "table": "docs", "row": {
                    "id": id, "epoch": 1, "client_id": at, "confirmed": parts.add(&[1]),
                    "confirmed_sv": parts.add(&[2]), "pending": parts.add(&[3]),
                } });
                let op = json!({ "t": "put", "table": "outbox", "row": {
                    "op_id": id, "space_id": "s", "op": parts.add(id.as_bytes()),
                    "seen": 0, "made_at": at,
                } });
                [doc, op]
            })
            .collect();
        let sent = frame(&json!({ "changes": rows, "lasts": true }), &parts.into_parts());
        let asked = json!([{ "t": "scan", "table": "docs" }, { "t": "scan", "table": "outbox" }]);
        let pieces = sent.chunks(1 << 16).collect::<Vec<_>>();
        for (at, bytes) in pieces.iter().enumerate() {
            let from = at << 16;
            let piece = Piece { claim: "page".to_owned(), write: 1, from, size: sent.len() };
            let counts = store.takes(&piece, bytes).expect("taken");
            assert_eq!(counts.map(|all| all.len()), (at + 1 == pieces.len()).then_some(2 * NOTES));
            if at + 2 == pieces.len() {
                let mut cut = opened(&path);
                assert_eq!(read(&mut cut, asked.clone()).0, json!([[], []]), "all or nothing");
            }
        }
        let mut piece = store.answers(&queries(asked), 1 << 16).expect("an answer");
        let mut whole = piece.split_off(4);
        while piece != [0; 4] {
            let more = u32::from_be_bytes(piece.try_into().expect("four"));
            piece = store.passing.goes_on(more).expect("more");
            whole.extend(piece.split_off(4));
        }
        let (rows, parts) = unframe(&whole).expect("an envelope");
        assert_eq!(rows[0].as_array().map(Vec::len), Some(NOTES));
        assert_eq!(parts.len(), 4 * NOTES);
        assert_eq!(parts[4 * NOTES - 1], b"doc-09999");
    }
    #[test]
    fn what_orden_wrote_is_kept_small_and_read_back_whole() {
        let dir = tempfile::tempdir().expect("a folder");
        let mut store = opened(&dir.path().join("a.db"));
        let text = "# Plan\n\nThe same line of prose, written again.\n".repeat(400);
        store
            .write(
                &changes(
                    json!([{ "t": "put", "table": "written", "row": { "id": "n", "text": text } }]),
                ),
                &[],
                false,
            )
            .expect("written");
        let (answer, _) = read(&mut store, json!([{ "t": "get", "table": "written", "key": "n" }]));
        assert_eq!(answer[0]["text"], text);
    }
    const CHILD: &str = "sync_store::store::tests::a_child_writes_and_waits_to_be_killed";
    const CHILD_STORE: &str = "ORDEN_SYNC_STORE_CHILD";
    #[test]
    #[ignore = "the child half of `a_kill_between_write_and_checkpoint_loses_nothing`"]
    fn a_child_writes_and_waits_to_be_killed() {
        let path = std::env::var_os(CHILD_STORE).expect("the store its parent names");
        let mut store = opened(Path::new(&path));
        store.conn.pragma_update(None, "wal_autocheckpoint", 0).expect("no checkpoint");
        let rows: Vec<Json> = (0..50).map(|at| file(&format!("h{at}"))).collect();
        store.write(&changes(Json::Array(rows)), &[], false).expect("written");
        println!("written");
        std::thread::sleep(std::time::Duration::from_secs(60));
    }
    #[test]
    fn a_kill_between_write_and_checkpoint_loses_nothing() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("a.db");
        let mut child = Command::new(std::env::current_exe().expect("this test binary"))
            .args([CHILD, "--exact", "--ignored", "--nocapture", "--test-threads=1"])
            .env(CHILD_STORE, &path)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("a child");
        let stdout = child.stdout.take().expect("its output");
        let said = BufReader::new(stdout)
            .lines()
            .map_while(Result::ok)
            .any(|line| line.contains("written"));
        child.kill().expect("killed");
        let _ = child.wait();
        assert!(said, "the child never wrote");
        let log = std::fs::metadata(&files_of(&path)[1]).map(|meta| meta.len());
        assert!(log.is_ok_and(|size| size > 0), "the rows were only in the log");
        let mut store = opened(&path);
        assert!(!store.opened.was_clean, "a kill is not a clean exit");
        let (answer, _) = read(&mut store, json!([{ "t": "scan", "table": "files" }]));
        assert_eq!(answer[0].as_array().map(Vec::len), Some(50));
    }
}
