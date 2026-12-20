use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use syn::visit::Visit;

const LANE: &str = "crates/base/src/lane.rs";
const AWAY: [&str; 5] =
    ["off_the_runtime", "spawn_blocking", "spawn", "lane", "run_on_main_thread"];
const WAITING_METHODS: [&str; 10] = [
    "exists",
    "try_exists",
    "is_file",
    "is_dir",
    "metadata",
    "symlink_metadata",
    "read_dir",
    "canonicalize",
    "to_socket_addrs",
    "recv_timeout",
];
const SPAWNS_BLOCKING: &[(&str, usize)] = &[
    ("crates/agents/src/http.rs", 1),
    ("crates/documents/src/pdf.rs", 1),
    ("crates/extensions/src/extensions.rs", 8),
    ("crates/extensions/src/extensions/popup.rs", 1),
    ("crates/secrets/src/chatgpt.rs", 1),
    ("crates/secrets/src/owner.rs", 2),
    ("crates/secrets/src/pass_stretch.rs", 1),
    ("crates/system/src/fonts.rs", 1),
    ("crates/system/src/link_preview.rs", 1),
    ("crates/system/src/system_update.rs", 1),
    ("crates/web/src/page_carry.rs", 2),
    ("crates/web/src/web_certificate.rs", 1),
    ("crates/web/src/web_certificate/separately.rs", 1),
    ("crates/web/src/web_clear.rs", 1),
    ("crates/web/src/web_drawing.rs", 1),
    ("crates/web/src/web_pass.rs", 1),
    ("crates/web/src/web_state/cdp.rs", 1),
    ("crates/web/src/web_tabs.rs", 3),
    ("src/engine/sandbox.rs", 1),
];
const WAITS_ON_THE_RUNTIME: &[(&str, usize)] = &[
    ("crates/agents/src/http.rs", 4),
    ("crates/dictation/src/dictation.rs", 5),
    ("crates/documents/src/pdf.rs", 3),
    ("crates/extensions/src/extensions.rs", 1),
    ("crates/notes/src/notes.rs", 3),
    ("crates/notes/src/spaces.rs", 2),
    ("crates/opencode/src/engine.rs", 11),
    ("crates/system/src/system_update.rs", 4),
];

#[derive(Default, Debug, PartialEq, Eq)]
struct Found {
    spawns_blocking: usize,
    waits_on_the_runtime: usize,
}
#[derive(Default)]
struct Walk {
    on_the_runtime: bool,
    found: Found,
}
fn test_only(attrs: &[syn::Attribute]) -> bool {
    attrs.iter().any(|attr| {
        let said = match &attr.meta {
            syn::Meta::List(list) if attr.path().is_ident("cfg") => list.tokens.to_string(),
            syn::Meta::Path(path) => return path.is_ident("test"),
            _ => return false,
        };
        said == "test"
            || (said.starts_with("all")
                && said.split([' ', ',', '(', ')']).any(|one| one == "test"))
    })
}
fn waits(path: &syn::Path) -> bool {
    let named: Vec<String> = path.segments.iter().map(|one| one.ident.to_string()).collect();
    let pair = |first: &str, second: Option<&str>| {
        named.windows(2).any(|two| two[0] == first && second.is_none_or(|second| two[1] == second))
    };
    named.first().is_none_or(|first| first != "tokio")
        && (named.iter().rev().skip(1).any(|one| one == "fs")
            || pair("File", None)
            || pair("OpenOptions", None)
            || pair("Command", Some("new"))
            || pair("thread", Some("sleep")))
}
impl Walk {
    fn within(&mut self, on_the_runtime: bool, visit: impl FnOnce(&mut Self)) {
        let was = std::mem::replace(&mut self.on_the_runtime, on_the_runtime);
        visit(self);
        self.on_the_runtime = was;
    }
    fn arguments<'a>(&mut self, handed: bool, args: impl Iterator<Item = &'a syn::Expr>) {
        let here = self.on_the_runtime && !handed;
        for one in args {
            self.within(here, |walk| walk.visit_expr(one));
        }
    }
}
impl<'a> Visit<'a> for Walk {
    fn visit_item_mod(&mut self, item: &'a syn::ItemMod) {
        if !test_only(&item.attrs) {
            syn::visit::visit_item_mod(self, item);
        }
    }
    fn visit_item_impl(&mut self, item: &'a syn::ItemImpl) {
        if !test_only(&item.attrs) {
            syn::visit::visit_item_impl(self, item);
        }
    }
    fn visit_item_fn(&mut self, item: &'a syn::ItemFn) {
        if !test_only(&item.attrs) {
            self.within(item.sig.asyncness.is_some(), |walk| syn::visit::visit_item_fn(walk, item));
        }
    }
    fn visit_impl_item_fn(&mut self, item: &'a syn::ImplItemFn) {
        if !test_only(&item.attrs) {
            let on = item.sig.asyncness.is_some();
            self.within(on, |walk| syn::visit::visit_impl_item_fn(walk, item));
        }
    }
    fn visit_trait_item_fn(&mut self, item: &'a syn::TraitItemFn) {
        let on = item.sig.asyncness.is_some();
        self.within(on, |walk| syn::visit::visit_trait_item_fn(walk, item));
    }
    fn visit_expr_async(&mut self, block: &'a syn::ExprAsync) {
        self.within(true, |walk| syn::visit::visit_expr_async(walk, block));
    }
    fn visit_expr_call(&mut self, call: &'a syn::ExprCall) {
        let mut handed = false;
        if let syn::Expr::Path(called) = &*call.func {
            let last = called.path.segments.last().map(|one| one.ident.to_string());
            let last = last.unwrap_or_default();
            self.found.spawns_blocking += usize::from(last == "spawn_blocking");
            self.found.waits_on_the_runtime +=
                usize::from(self.on_the_runtime && waits(&called.path));
            handed = AWAY.contains(&last.as_str());
        }
        self.visit_expr(&call.func);
        self.arguments(handed, call.args.iter());
    }
    fn visit_expr_method_call(&mut self, call: &'a syn::ExprMethodCall) {
        let method = call.method.to_string();
        self.found.spawns_blocking += usize::from(method == "spawn_blocking");
        let waiting = WAITING_METHODS.contains(&method.as_str());
        self.found.waits_on_the_runtime += usize::from(self.on_the_runtime && waiting);
        self.visit_expr(&call.receiver);
        self.arguments(AWAY.contains(&method.as_str()), call.args.iter());
    }
}
fn found_in(source: &str) -> Found {
    let file = syn::parse_file(source).unwrap_or_else(|error| panic!("not Rust: {error}"));
    let mut walk = Walk::default();
    walk.visit_file(&file);
    walk.found
}
fn app() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}
fn rust_under(root: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(root).expect("a source folder").flatten() {
        let path = entry.path();
        if path.is_dir() {
            rust_under(&path, found);
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            found.push(path);
        }
    }
}
fn named(path: &Path) -> String {
    path.strip_prefix(app()).expect("under the app").to_string_lossy().replace('\\', "/")
}
fn test_only_files(path: &Path, file: &syn::File, skipped: &mut BTreeSet<PathBuf>) {
    let folder = match path.file_name().and_then(|name| name.to_str()) {
        Some("lib.rs" | "main.rs" | "mod.rs") => path.parent().expect("a folder").to_path_buf(),
        _ => path.with_extension(""),
    };
    for item in &file.items {
        if let syn::Item::Mod(module) = item {
            if module.content.is_none() && test_only(&module.attrs) {
                let name = module.ident.to_string();
                skipped.insert(folder.join(format!("{name}.rs")));
                skipped.insert(folder.join(&name).join("mod.rs"));
            }
        }
    }
}
fn counted() -> BTreeMap<String, Found> {
    let mut paths = Vec::new();
    rust_under(&app().join("src"), &mut paths);
    for one in fs::read_dir(app().join("crates")).expect("the crates").flatten() {
        rust_under(&one.path().join("src"), &mut paths);
    }
    assert!(paths.len() > 300, "only {} sources", paths.len());
    let parsed: Vec<(PathBuf, String)> = paths
        .into_iter()
        .map(|path| {
            let text = fs::read_to_string(&path).expect("a source");
            (path, text)
        })
        .collect();
    let mut skipped = BTreeSet::new();
    for (path, text) in &parsed {
        let file = syn::parse_file(text).unwrap_or_else(|error| panic!("{}: {error}", named(path)));
        test_only_files(path, &file, &mut skipped);
    }
    parsed
        .iter()
        .filter(|(path, _)| !skipped.contains(path))
        .map(|(path, text)| (named(path), found_in(text)))
        .collect()
}
fn against(
    found: &BTreeMap<String, Found>,
    count: impl Fn(&Found) -> usize,
    baseline: &[(&str, usize)],
) -> Vec<String> {
    let now: BTreeMap<&str, usize> = found
        .iter()
        .map(|(name, one)| (name.as_str(), count(one)))
        .filter(|(_, many)| *many > 0)
        .collect();
    let kept: BTreeMap<&str, usize> = baseline.iter().copied().collect();
    if now == kept {
        return Vec::new();
    }
    now.iter().map(|(name, many)| format!("(\"{name}\", {many}),")).collect()
}
#[test]
fn blocking_work_is_handed_to_the_one_lane_and_never_more_places_than_the_baseline() {
    let found = counted();
    let lane = found.get(LANE).expect("the lane is read");
    assert_eq!(lane.spawns_blocking, 1, "the lane itself spawns the blocking work once");
    let mut found = found;
    found.remove(LANE);
    let spawning = against(&found, |one| one.spawns_blocking, SPAWNS_BLOCKING);
    assert!(
        spawning.is_empty(),
        "spawn_blocking outside the lane is now:\n{}",
        spawning.join("\n")
    );
    let waiting = against(&found, |one| one.waits_on_the_runtime, WAITS_ON_THE_RUNTIME);
    assert!(waiting.is_empty(), "waits on the runtime are now:\n{}", waiting.join("\n"));
}
#[test]
fn work_on_the_runtime_is_found_and_work_handed_to_the_lane_is_not() {
    let source = concat!(
        "async fn written() {\n    std::fs::write(\"one\", \"\").ok();\n}\n",
        "async fn handed() {\n    orden_base::lane::off_the_runtime(move || std::fs::write(\"one\", \"\")).await.ok();\n}\n",
        "fn apart() {\n    std::fs::write(\"one\", \"\").ok();\n    std::thread::spawn(|| Path::new(\"one\").exists());\n}\n",
        "async fn spawned() {\n    tauri::async_runtime::spawn_blocking(|| ()).await.ok();\n}\n",
        "fn started() {\n    tauri::async_runtime::spawn(async move { Path::new(\"one\").exists() });\n}\n",
        "async fn asked() {\n    let mut named = Vec::new();\n    named.iter().for_each(|one: &PathBuf| { one.is_dir(); });\n}\n",
        "async fn awaited() {\n    tokio::fs::write(\"one\", \"\").await.ok();\n}\n",
        "impl Some {\n    async fn slept(&self) {\n        std::thread::sleep(Duration::from_secs(1));\n    }\n}\n",
        "#[cfg(test)]\nmod tests {\n    async fn tested() {\n        std::fs::write(\"one\", \"\").ok();\n        tauri::async_runtime::spawn_blocking(|| ());\n    }\n}\n",
    );
    assert_eq!(found_in(source), Found { spawns_blocking: 1, waits_on_the_runtime: 4 });
}
