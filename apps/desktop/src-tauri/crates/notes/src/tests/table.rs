use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use orden_base::paths::TRASH;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf, MAIN_SEPARATOR};

use crate::notes::{self, held, Over};
use crate::space_watch::folder_there;
use crate::tree::{tree_at, TreeOptions, MAX_ENTRIES};
use crate::{history, spaces, themes, trash};

const TABLE: &str = include_str!("../../../../../src/lib/web-backend/test/file-commands.json");
const FIELDS: [&str; 9] =
    ["token", "id", "from", "path", "trashedAt", "taken_at", "modified", "created", "mark"];
type Files = BTreeMap<String, Value>;

#[derive(Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Only {
    #[default]
    Neither,
    Store,
    Disk,
}
#[derive(Deserialize)]
struct Case {
    name: String,
    #[serde(default)]
    spaces: bool,
    #[serde(default)]
    only: Only,
    given: Files,
    steps: Vec<Vec<Value>>,
    after: Files,
    #[serde(default)]
    trash: Files,
}
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Args {
    path: String,
    root: String,
    options: TreeOptions,
    from: String,
    to: String,
    content: String,
    bytes: String,
    kind: String,
    id: String,
    name: String,
    names: Vec<String>,
    css: String,
    alone: bool,
    arrived: bool,
    was: Option<Over>,
    held: Option<trash::Listing>,
    moves: Vec<history::Went>,
}
fn under(root: &Path, rel: &str) -> PathBuf {
    rel.split('/').filter(|part| !part.is_empty()).fold(root.to_path_buf(), |at, one| at.join(one))
}
fn body(bytes: Vec<u8>) -> Value {
    String::from_utf8(bytes)
        .map_or_else(|error| json!({ "base64": BASE64.encode(error.as_bytes()) }), Value::String)
}
fn files_in(folder: &Path, above: &str, into: &mut Files) {
    let mut empty = true;
    for entry in fs::read_dir(folder).into_iter().flatten().map(|entry| entry.expect("an entry")) {
        empty = false;
        let rel = format!("{above}{}", entry.file_name().to_string_lossy());
        if entry.path().is_dir() {
            files_in(&entry.path(), &format!("{rel}/"), into);
        } else {
            into.insert(rel, body(fs::read(entry.path()).expect("a file")));
        }
    }
    if empty && !above.is_empty() {
        into.insert(above.to_owned(), Value::Null);
    }
}
fn inside(root: &Path, said: &Value) -> Option<String> {
    let rel = said.as_str()?.strip_prefix(&format!("{}{MAIN_SEPARATOR}", root.display()))?;
    Some(rel.replace(MAIN_SEPARATOR, "/"))
}
fn listed(root: &Path, folder: &Value, into: &mut Vec<String>) {
    for child in folder["children"].as_array().into_iter().flatten() {
        let rel = inside(root, &child["path"]).expect("a path in the space");
        let ends = match (&child["is_dir"], &child["paper"]) {
            (Value::Bool(true), _) => "/",
            (_, Value::Bool(true)) => " with its paper",
            _ => "",
        };
        into.push(format!("{rel}{ends}"));
        listed(root, child, into);
    }
}
const BLIND: &str = "without what was read";
fn asked(
    own: &Path,
    base: &Path,
    root: &Path,
    command: &str,
    args: Value,
) -> Result<Value, String> {
    fn told(answer: impl Serialize) -> Result<Value, String> {
        serde_json::to_value(answer).map_err(|error| error.to_string())
    }
    let args: Args = serde_json::from_value(args).map_err(|error| error.to_string())?;
    let [path, from, to] = [&args.path, &args.from, &args.to].map(|rel| under(root, rel));
    let was = match args.was {
        Some(Over::Fresh { fresh, taken }) => {
            let bytes = if command == "write_note" { &args.content } else { &args.bytes };
            return told(notes::fresh_answered(
                &path,
                &under(root, &fresh),
                bytes.as_bytes(),
                taken,
            ));
        }
        Some(Over::Was(was)) => Some(was),
        None => None,
    };
    let was = was.as_ref();
    let [note, was_at] = [&path, &from].map(|at| at.to_string_lossy());
    let (history, looks) = (own.join("history"), own.join("themes"));
    match command {
        "read_note" => told(notes::words_of(&path)?),
        "look_note" => told(notes::looked(&path)),
        "file_stamp" => told(notes::stamp_of(&path)?),
        "read_tree" => {
            let tree = tree_at(root, &under(root, &args.root), &args.options, MAX_ENTRIES)?;
            let mut lines = Vec::new();
            listed(root, &told(tree)?, &mut lines);
            told(lines.join(", "))
        }
        "file_there" => told(notes::there_or_unsure(&path)),
        "gone_from" => told(notes::gone_in(&path, &args.names)),
        "root_there" => told(folder_there(&path)),
        "write_note" => {
            let was = was.ok_or(BLIND)?;
            told(notes::note_asked(base, &path, &args.content, args.arrived, was))
        }
        "write_bytes" => {
            let was = was.ok_or(BLIND)?;
            let said = notes::bytes_over(&path, args.bytes.as_bytes(), was, held);
            told(notes::answered_over(&path, was, said))
        }
        "delete_note" => told(notes::deleted(&path, was.ok_or(BLIND)?)),
        "rename_note" => {
            told(notes::renamed_as(base, &from, &to, false, args.alone, args.arrived)?)
        }
        "copy_path" => told(notes::copied(&from, &to)?),
        "create_folder" => told(notes::folder_made(&path)?),
        "fresh_folder" => told(notes::fresh_folder_at(&path)?),
        "remove_empty_folder" => told(notes::emptied(&path)?),
        "trash_item" => {
            let (kind, listing) = (args.kind, args.held.as_ref());
            told(trash::trashed(base, &path, kind, args.alone, args.arrived, was, listing))
        }
        "trash_words" => told(trash::words_kept(base, &path, &args.content)?),
        "snapshot_note" => told(history::keep_in(&history, &note, &args.content)?),
        "list_snapshots" => told(history::listed(&history, &note)?),
        "read_snapshot" => told(history::version_in(&history, &args.path)?),
        "rehome_snapshots" => {
            let at = |rel: &str| under(root, rel).to_string_lossy().into_owned();
            let moves: Vec<_> = args
                .moves
                .iter()
                .map(|one| history::Went { from: at(&one.from), to: at(&one.to) })
                .collect();
            told(history::rehome_in(&history, &moves)?)
        }
        "list_themes" => told(themes::listed(&looks)?),
        "read_theme" => told(themes::words_of(&looks, &under(own, &args.path).to_string_lossy())?),
        "write_theme" => told(themes::written(&looks, &args.id, &args.css)?),
        "remove_theme" => told(themes::removed(&looks, &args.id)?),
        "list_spaces" => told(spaces::listed(base)?),
        "create_space" => told(spaces::created(base, &args.name)?),
        "rename_space" => {
            let wanted = spaces::folder_name(&args.name).ok_or("no name")?;
            told(spaces::renamed(base, &was_at, &wanted)?)
        }
        "restore_trash" => told(trash::tests::restored_now(base, &args.id)?),
        _ => panic!("{command} is not in the table's words"),
    }
}
fn bare(roots: [&Path; 2], said: Value) -> Value {
    match said {
        Value::Array(all) => all.into_iter().map(|one| bare(roots, one)).collect(),
        Value::Object(mut fields) => {
            fields.retain(|name, _| !FIELDS.contains(&name.as_str()));
            Value::Object(fields.into_iter().map(|(name, one)| (name, bare(roots, one))).collect())
        }
        said => roots.iter().find_map(|root| inside(root, &said)).map_or(said, Value::String),
    }
}
fn shortly(said: Value) -> Value {
    match (said.get("took"), said.get("why")) {
        (None, _) => said,
        (Some(Value::Bool(true)), _) => said["made"].clone(),
        (Some(Value::Bool(false)), None) => "changed".into(),
        _ => json!({ "refused": true }),
    }
}
#[test]
fn the_commands_on_files_answer_as_the_table_the_browser_is_held_to() {
    let cases: Vec<Case> = serde_json::from_str(TABLE).expect("the table");
    let here = cases.into_iter().filter(|one| one.only != Only::Store);
    for Case { name, spaces, given, steps, after, trash, .. } in here {
        let dir = tempfile::tempdir().expect("a temp folder");
        let own = tempfile::tempdir().expect("a folder of settings");
        for kept in ["history", "themes"] {
            fs::create_dir(own.path().join(kept)).expect("a folder of settings");
        }
        let base = dir.path();
        let root = if spaces { base.to_path_buf() } else { base.join("Space") };
        fs::create_dir_all(&root).expect("the space");
        for (rel, words) in given {
            let at = under(&root, &rel);
            if rel.ends_with('/') {
                fs::create_dir_all(&at).expect("a folder");
                continue;
            }
            fs::create_dir_all(at.parent().expect("a folder")).expect("the folder above");
            let bytes = match words["base64"].as_str() {
                Some(coded) => BASE64.decode(coded).expect("bytes"),
                None => words.as_str().expect("words").as_bytes().to_vec(),
            };
            orden_base::paths::put(at, bytes).expect("a file");
        }
        let (mut token, mut binned, mut versions) = (Value::Null, Value::Null, Value::Null);
        for step in steps {
            let command = step[0].as_str().expect("a command");
            let mut args = step[1].clone();
            if args["was"] == "read" {
                args["was"] = json!({ "token": token });
            }
            if let Some(listed) = args["held"].as_array() {
                let top = under(&root, args["path"].as_str().expect("a folder"));
                let stamped = listed.iter().map(|rel| {
                    let named = rel.as_str().expect("a name");
                    let rel = named.trim_start_matches('~');
                    let stamp = notes::stamp_of(&under(&top, rel)).expect("a look");
                    let since = u64::from(named != rel);
                    (rel.to_owned(), json!(stamp.map_or(0, |stamp| stamp.modified + since)))
                });
                args["held"] = Value::Object(stamped.collect());
            }
            if args["id"] == "binned" {
                args["id"] = binned.clone();
            }
            if let Some(at) = args["path"].as_u64() {
                args["path"] = versions[usize::try_from(at).expect("a place")]["path"].clone();
            }
            for (_, value) in args.as_object_mut().into_iter().flatten() {
                if let (Some(part), Some(times)) = (value[0].as_str(), value[1].as_u64()) {
                    *value = part.repeat(usize::try_from(times).expect("a count")).into();
                }
            }
            let said = asked(own.path(), base, &root, command, args.clone())
                .unwrap_or_else(|_| json!({ "refused": true }));
            let answer = step.get(2).cloned().unwrap_or_default();
            let whole = answer.get("took").is_some();
            let look = if whole { &said["now"] } else { &said };
            token = look.get("token").cloned().unwrap_or(token);
            let entry = said.get("made").unwrap_or(&said);
            if entry.get("trashedAt").is_some() {
                binned = entry["id"].clone();
            }
            if command == "list_snapshots" {
                versions = said.clone();
            }
            let said = if whole { said } else { shortly(said) };
            assert_eq!(bare([&root, own.path()], said), answer, "{name}: {command} {args}");
        }
        let mut left = Files::new();
        files_in(&root, "", &mut left);
        left.retain(|rel, _| !rel.starts_with(TRASH));
        assert_eq!(left, after, "{name}");
        let mut held = Files::new();
        for slot in fs::read_dir(base.join(TRASH)).into_iter().flatten().flatten() {
            if trash::is_slot(&slot.file_name().to_string_lossy()) {
                files_in(&slot.path(), "", &mut held);
            }
        }
        assert_eq!(held, trash, "{name}");
    }
}
