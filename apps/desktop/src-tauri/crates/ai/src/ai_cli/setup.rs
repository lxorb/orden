use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf, Prefix};

use orden_base::gone::is_gone;
use orden_base::paths::{lies_in, made, same_path, write_atomically};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::args::{Mode, SERVER};

pub const TRUST: &str = "trust";
pub const TRUST_ARGS: [&str; 5] =
    ["--setting-sources", "user", "workspace-trust", "--json", "--trust-only"];
const OWN: [&str; 5] = ["CLAUDE.md", "rules", "skills", "commands", "agents"];
const FOLDER: [&str; 4] = ["CLAUDE.md", "CLAUDE.local.md", ".claude", ".mcp.json"];
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Own {
    name: String,
    description: String,
    args: String,
}
pub fn own_commands(answer: &Value) -> Vec<Own> {
    let listed = answer["commands"].as_array().into_iter().flatten();
    let theirs = |one: &&Value| one["source"].is_string() && one["builtin"] != true;
    let word = |one: &Value| one.as_str().unwrap_or_default().to_owned();
    let own = listed.filter(theirs).map(|one| Own {
        name: word(&one["name"]),
        description: word(&one["description"]),
        args: word(&one["argumentHint"]),
    });
    own.collect()
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Whole {
    pub root: PathBuf,
    pub folder: PathBuf,
    named: bool,
    shared: bool,
    open: Vec<PathBuf>,
    kept: Vec<PathBuf>,
    #[serde(default)]
    trust: Option<bool>,
}
impl Whole {
    pub fn sets_up(&self, place: &Place) -> bool {
        place.set_up() || !self.shared && (self.named || place.set_up_in(&self.folder))
    }
    pub fn refused(self) -> Self {
        Self { trust: Some(false), ..self }
    }
}
pub struct Settings(PathBuf);
impl Settings {
    pub fn written(room: &Path, number: u64, held: &Value) -> Result<Self, String> {
        let folder = room.join("claude");
        made(&folder)?;
        let file = folder.join(format!("{number}.json"));
        write_atomically(&file, held.to_string().as_bytes())?;
        Ok(Self(file))
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for Settings {
    fn drop(&mut self) {
        let _ = orden_base::carry::delete(&self.0);
    }
}
pub fn hello() -> Value {
    json!({ "subtype": "initialize", "sdkMcpServers": [SERVER] })
}
pub struct Place {
    pub user: PathBuf,
    pub dot: PathBuf,
    pub state: PathBuf,
}
impl Place {
    pub fn of(user: &Path, home: Option<PathBuf>) -> Self {
        let dot = home.clone().unwrap_or_else(|| user.join(".claude"));
        let state = home.unwrap_or_else(|| user.to_path_buf()).join(".claude.json");
        Self { user: user.to_path_buf(), dot, state }
    }
    fn set_up(&self) -> bool {
        let named = |at: &Path, names: &[&str]| {
            read(at).is_some_and(|held| names.iter().any(|one| said(&held[*one])))
        };
        OWN.iter().any(|one| !is_gone(&self.dot.join(one)))
            || named(
                &self.dot.join("settings.json"),
                &["permissions", "hooks", "enabledPlugins", "env"],
            )
            || read(&self.state).is_some_and(|held| {
                held["mcpServers"]
                    .as_object()
                    .is_some_and(|all| all.keys().any(|one| one != SERVER))
            })
    }
    fn set_up_in(&self, folder: &Path) -> bool {
        folder
            .ancestors()
            .take_while(|one| *one != self.user)
            .any(|at| FOLDER.iter().any(|one| !is_gone(&at.join(one))))
    }
    fn names_a_mode(&self, folder: Option<&Path>) -> bool {
        let below = |folder: &Path| {
            ["settings.json", "settings.local.json"].map(|one| folder.join(".claude").join(one))
        };
        let mut files = vec![self.dot.join("settings.json")];
        files.extend(folder.into_iter().flat_map(below));
        files.iter().filter_map(|one| read(one)).any(|one| said(&one["permissions"]["defaultMode"]))
    }
}
fn read(at: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(at).ok()?).ok()
}
fn said(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Object(held) => !held.is_empty(),
        _ => true,
    }
}
#[derive(Debug, PartialEq, Eq)]
pub struct Start {
    pub folder: PathBuf,
    pub theirs: bool,
    pub says_trust: bool,
    pub open: Vec<PathBuf>,
    pub kept: Vec<PathBuf>,
}
impl Start {
    pub fn decided(
        whole: Whole,
        place: &Place,
        trusted: impl FnOnce(&Path) -> Option<bool>,
    ) -> Result<Option<Self>, String> {
        let Whole { folder, shared, open, kept, trust, .. } = whole;
        let asks = !shared && place.set_up_in(&folder);
        let (theirs, says_trust) = match (asks.then(|| trusted(&folder)).flatten(), trust) {
            (Some(true), _) => (true, false),
            (Some(false), Some(true)) => (true, true),
            (Some(false), None) => return Err(TRUST.to_owned()),
            _ => (false, false),
        };
        Ok((theirs || place.set_up()).then_some(Self { folder, theirs, says_trust, open, kept }))
    }
    pub fn sources(&self) -> &'static str {
        if self.theirs {
            "user,project,local"
        } else {
            "user"
        }
    }
    pub fn mode(&self, mode: Mode, place: &Place) -> Option<&'static str> {
        match mode {
            Mode::Approve => Some("default"),
            Mode::Full => Some("bypassPermissions"),
            Mode::Auto => {
                let own = place.names_a_mode(self.theirs.then_some(&self.folder));
                (!own).then_some("auto")
            }
        }
    }
    pub fn hello(&self) -> Value {
        let mut hello = hello();
        if self.says_trust {
            hello["workspaceTrust"] = json!({ "accepted": true, "directory": self.folder });
        }
        hello
    }
    pub fn keeps(&self) -> &'static str {
        if self.theirs {
            "localSettings"
        } else {
            "session"
        }
    }
    pub fn walls(&self, spaces: &BTreeSet<PathBuf>, own: &BTreeSet<PathBuf>) -> Option<Value> {
        let notes = spaces.iter().map(|one| Some(format!("Edit({}/**/*.md)", spelled(one)?)));
        let kept = real_too(self.kept.iter().cloned());
        let shut = own.union(&kept).flat_map(|one| {
            ["Read", "Edit"].map(|verb| Some(format!("{verb}({})", spelled(one)?)))
        });
        let deny = notes.chain(shut).collect::<Option<Vec<_>>>()?;
        Some(json!({
            "permissions": { "deny": deny },
            "deniedMcpServers": [{ "serverName": SERVER }],
        }))
    }
}
fn spelled(path: &Path) -> Option<String> {
    let mut out = String::from("/");
    for part in path.components() {
        let name = match part {
            Component::Prefix(one) => match one.kind() {
                Prefix::Disk(drive) | Prefix::VerbatimDisk(drive) => {
                    char::from(drive).to_ascii_lowercase().to_string()
                }
                _ => return None,
            },
            Component::Normal(one) => one.to_str()?.replace(['[', ']', '\\', '*', '{', '}'], "?"),
            Component::RootDir => continue,
            _ => return None,
        };
        out.push('/');
        out.push_str(&name);
    }
    Some(out)
}
pub fn real_too(folders: impl IntoIterator<Item = PathBuf>) -> BTreeSet<PathBuf> {
    folders.into_iter().flat_map(|one| [orden_base::paths::real(&one), one]).collect()
}
pub fn around(folder: &Path, kept_open: &BTreeSet<PathBuf>) -> Vec<PathBuf> {
    if kept_open.iter().any(|one| same_path(one, folder)) {
        return Vec::new();
    }
    if !kept_open.iter().any(|one| lies_in(folder, one)) {
        return vec![folder.to_path_buf()];
    }
    let below = std::fs::read_dir(folder).into_iter().flatten().flatten();
    below.flat_map(|one| around(&one.path(), kept_open)).collect()
}
#[cfg(test)]
mod tests {
    use super::*;

    struct There {
        _dir: tempfile::TempDir,
        place: Place,
        space: PathBuf,
    }
    impl There {
        fn new() -> Self {
            let dir = tempfile::tempdir().expect("a folder");
            let user = dir.path().join("me");
            let space = user.join("Orden").join("Work");
            std::fs::create_dir_all(&space).expect("a space");
            Self { place: Place::of(&user, None), space, _dir: dir }
        }
        fn put(&self, at: &str, words: &str) {
            let at = self.place.user.join(at);
            std::fs::create_dir_all(at.parent().expect("a parent")).expect("its folder");
            orden_base::paths::put(&at, words).expect("a file");
        }
        fn whole(&self, shared: bool, trust: Option<bool>) -> Whole {
            Whole {
                root: self.space.clone(),
                folder: self.space.clone(),
                named: false,
                shared,
                open: Vec::new(),
                kept: Vec::new(),
                trust,
            }
        }
        fn start(
            &self,
            shared: bool,
            trusted: Option<bool>,
            trust: Option<bool>,
        ) -> Result<Option<(bool, bool)>, String> {
            let whole = self.whole(shared, trust);
            let start = Start::decided(whole, &self.place, |_| trusted)?;
            Ok(start.map(|one| (one.sources() != "user", one.says_trust)))
        }
    }
    #[test]
    fn a_folder_counts_only_once_trusted_and_never_where_others_write() {
        let there = There::new();
        assert_eq!(there.start(false, Some(true), None), Ok(None));
        there.put("Orden/Work/.mcp.json", "{}");
        let asked = Err(TRUST.to_owned());
        assert_eq!(there.start(false, Some(false), None), asked);
        assert_eq!(there.start(false, Some(false), Some(true)), Ok(Some((true, true))));
        assert_eq!(there.start(false, Some(true), Some(false)), Ok(Some((true, false))));
        for (shared, trusted, trust) in [
            (false, Some(false), Some(false)),
            (false, None, Some(true)),
            (true, Some(true), Some(true)),
        ] {
            assert_eq!(there.start(shared, trusted, trust), Ok(None));
        }
        there.put(".claude/CLAUDE.md", "mine");
        assert_eq!(there.start(true, Some(true), Some(true)), Ok(Some((false, false))));
        assert_eq!(there.start(false, None, Some(true)), Ok(Some((false, false))));
    }
    #[test]
    fn the_menu_gets_what_a_person_set_up_and_no_command_of_the_program_itself() {
        let answer = json!({ "commands": [
            { "name": "tidy", "description": "Tidy up (user)", "argumentHint": "[room]", "source": "user" },
            { "name": "clear", "description": "Start over", "argumentHint": "", "builtin": true },
            { "name": "model", "description": "Pick a model", "argumentHint": "" },
        ] });
        let tidy = Own {
            name: "tidy".into(),
            description: "Tidy up (user)".into(),
            args: "[room]".into(),
        };
        assert_eq!(own_commands(&answer), [tidy]);
    }
    #[test]
    fn only_what_a_person_set_up_makes_a_chat_bigger() {
        let there = There::new();
        for (at, words) in [
            (".claude.json", r#"{"mcpServers":{"orden":{}},"projects":{}}"#),
            (".claude/settings.json", r#"{"model":"opus","hooks":{}}"#),
            (".claude/.credentials.json", "{}"),
            (".claude/plugins/store/builtin.json", "{}"),
        ] {
            there.put(at, words);
        }
        assert!(!there.whole(false, None).sets_up(&there.place));
        assert!(Whole { named: true, ..there.whole(false, None) }.sets_up(&there.place));
        assert!(!Whole { named: true, ..there.whole(true, None) }.sets_up(&there.place));
        there.put("Orden/.mcp.json", "{}");
        assert!(there.whole(false, None).sets_up(&there.place));
        assert!(!there.place.set_up());
        there.put(".claude.json", r#"{"mcpServers":{"orden":{},"mail":{}}}"#);
        assert!(there.place.set_up());
        let other = Place::of(&there.place.user, Some(there.space.clone()));
        assert!(!other.set_up());
        there.put("Orden/Work/settings.json", r#"{"permissions":{"allow":["Bash(ls)"]}}"#);
        assert!(other.set_up());
    }
    #[test]
    fn auto_is_the_person_s_own_mode_where_one_is_named() {
        let there = There::new();
        let mut start = Start {
            folder: there.space.clone(),
            theirs: false,
            says_trust: false,
            open: Vec::new(),
            kept: Vec::new(),
        };
        there.put("Orden/Work/.claude/settings.json", r#"{"permissions":{"defaultMode":"plan"}}"#);
        assert_eq!(start.mode(Mode::Auto, &there.place), Some("auto"));
        start.theirs = true;
        assert_eq!(start.mode(Mode::Auto, &there.place), None);
        assert_eq!(start.mode(Mode::Approve, &there.place), Some("default"));
        assert_eq!(start.mode(Mode::Full, &there.place), Some("bypassPermissions"));
    }
    #[cfg(unix)]
    #[test]
    fn notes_have_one_writer_and_shut_folders_none() {
        let there = There::new();
        let own = there.place.user.join("data");
        for one in ["data/spaces/A/a.md", "data/secrets.json", "data/log/today"] {
            there.put(one, "x");
        }
        let spaces = BTreeSet::from([own.join("spaces")]);
        let mut shut = around(&own, &spaces);
        shut.sort();
        assert_eq!(shut, [own.join("log"), own.join("secrets.json")]);
        for one in ["A/.entries/k.md", ".work/A-1/a.md", ".work/B-2/b.md"] {
            there.put(&format!("kept/{one}"), "x");
        }
        let store = there.place.user.join("kept");
        let mut shut = around(&store, &BTreeSet::from([store.join(".work").join("A-1")]));
        shut.sort();
        assert_eq!(shut, [store.join(".work").join("B-2"), store.join("A")]);
        let start = Start {
            folder: there.space,
            theirs: false,
            says_trust: false,
            open: Vec::new(),
            kept: vec![PathBuf::from("/n/Shut [x]")],
        };
        let walls = |shut: PathBuf| {
            let spaces = BTreeSet::from([PathBuf::from("/n/My (old) *")]);
            start.walls(&spaces, &BTreeSet::from([shut]))
        };
        let odd = <std::ffi::OsStr as std::os::unix::ffi::OsStrExt>::from_bytes(b"/n/\xff");
        assert_eq!(walls(PathBuf::from(odd)), None);
        let walls = walls(PathBuf::from("/d")).expect("walls");
        let denied = [
            "Edit(//n/My (old) ?/**/*.md)",
            "Read(//d)",
            "Edit(//d)",
            "Read(//n/Shut ?x?)",
            "Edit(//n/Shut ?x?)",
        ];
        assert_eq!(walls["permissions"]["deny"], json!(denied));
        assert_eq!(walls["deniedMcpServers"], json!([{ "serverName": "orden" }]));
    }
    #[cfg(windows)]
    #[test]
    fn a_path_with_a_drive_is_spelled_as_a_rule_wants_it() {
        assert_eq!(spelled(Path::new(r"C:\Users\a b")).as_deref(), Some("//c/Users/a b"));
        assert_eq!(spelled(Path::new(r"\\?\D:\n")).as_deref(), Some("//d/n"));
        assert_eq!(spelled(Path::new(r"\\server\share\n")), None);
    }
}
