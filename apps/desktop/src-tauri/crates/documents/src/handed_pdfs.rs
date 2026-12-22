use orden_base::Held as _;
use std::ffi::OsStr;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Url};

use orden_base::kept::Kept;
use orden_base::paths::{a_space, cannot, data_dir, folded, inside, is_markdown, is_pdf};
use orden_notes::space_watch::space_files;

const LONGEST: usize = 32 * 1024;
#[derive(Default)]
pub struct Handed(Mutex<Vec<PathBuf>>, Mutex<bool>);
static KEPT: Kept<Vec<String>> = Kept::new("handed-pdfs.json", |_, _| Vec::new());
const MOST_KEPT: usize = 256;
impl Handed {
    fn admit(&self, pdfs: Vec<PathBuf>) -> Vec<String> {
        let said = pdfs.iter().map(|one| one.to_string_lossy().into_owned()).collect();
        let mut held = self.0.held();
        *held = joined(std::mem::take(&mut *held), pdfs);
        said
    }
    fn holds(&self, path: &Path) -> bool {
        self.0.lock().is_ok_and(|held| held.iter().any(|one| same_handed(one, path)))
    }
    fn listed(&self) -> Vec<PathBuf> {
        self.0.lock().map(|held| held.clone()).unwrap_or_default()
    }
    fn load(&self, kept: impl FnOnce() -> Result<Vec<PathBuf>, String>) {
        let mut loaded = self.1.held();
        if *loaded {
            return;
        }
        let Ok(kept) = kept() else {
            return;
        };
        let mut held = self.0.held();
        *held = joined(kept, std::mem::take(&mut *held));
        *loaded = true;
    }
}
fn joined(mut old: Vec<PathBuf>, new: Vec<PathBuf>) -> Vec<PathBuf> {
    old.retain(|one| !new.iter().any(|other| same_handed(one, other)));
    old.extend(new);
    old.drain(..old.len().saturating_sub(MOST_KEPT));
    old
}
fn same_handed(one: &Path, other: &Path) -> bool {
    inside(one, other) && inside(other, one)
}
fn read_handed_list(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let kept = KEPT.read(dir)?;
    Ok(kept.into_iter().map(PathBuf::from).filter(|one| one.is_file()).collect())
}
fn keep_handed(dir: &Path, handed: &Handed) -> Result<(), String> {
    KEPT.update(dir, |kept| {
        let old = std::mem::take(kept).into_iter().map(PathBuf::from).collect();
        let all = joined(old, handed.listed());
        *kept = all.iter().filter_map(|one| one.to_str()).map(str::to_owned).collect();
        Ok(())
    })
}
fn handed_set(app: &AppHandle) -> tauri::State<'_, Handed> {
    if app.try_state::<Handed>().is_none() {
        app.manage(Handed::default());
    }
    app.state::<Handed>()
}
fn loaded_set(app: &AppHandle) -> tauri::State<'_, Handed> {
    let handed = handed_set(app);
    handed.load(|| read_handed_list(&data_dir(app)?));
    handed
}
pub fn admit_handed(app: &AppHandle, pdfs: Vec<PathBuf>) -> Vec<String> {
    if pdfs.is_empty() {
        return Vec::new();
    }
    let said = handed_set(app).admit(pdfs);
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = data_dir(&app).and_then(|dir| keep_handed(&dir, &handed_set(&app))) {
            orden_base::logs::say(&app, "warn", &format!("handed PDFs: {error}"));
        }
    });
    said
}
pub fn handed_pdf(app: &AppHandle, path: &str) -> Option<PathBuf> {
    let path = folded(Path::new(path));
    loaded_set(app).holds(&path).then_some(path)
}
pub fn pdfs_in<A: AsRef<OsStr>>(args: &[A], cwd: &Path) -> Vec<PathBuf> {
    if orden_base::handed::for_a_link(args) {
        return Vec::new();
    }
    let mut found: Vec<PathBuf> = Vec::new();
    for one in args.iter().skip(1) {
        if let Some(pdf) = named(one.as_ref(), cwd).filter(|pdf| !found.contains(pdf)) {
            found.push(pdf);
        }
    }
    found
}
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn pdfs_among(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .map(|path| folded(&path))
        .filter(|path| handed_kind(path) && path.is_file())
        .collect()
}
fn handed_kind(path: &Path) -> bool {
    is_pdf(path)
        || is_markdown(path)
        || path.extension().is_some_and(|extension| {
            ["txt", "html", "htm"].iter().any(|one| extension.eq_ignore_ascii_case(one))
        })
}
fn named(said: &OsStr, cwd: &Path) -> Option<PathBuf> {
    if said.is_empty() || said.as_encoded_bytes().starts_with(b"-") || said.len() > LONGEST {
        return None;
    }
    let path = match said.to_str().map(Url::parse) {
        Some(Ok(url)) if url.scheme() == "file" => url.to_file_path().ok()?,
        _ => PathBuf::from(said),
    };
    let path = folded(&if path.is_absolute() { path } else { cwd.join(path) });
    (handed_kind(&path) && path.is_file()).then_some(path)
}
#[tauri::command(async)]
pub fn same_pdf(app: AppHandle, from: String, space: String) -> Result<Option<String>, String> {
    let pdf = handed_pdf(&app, &from).ok_or_else(|| format!("{from} was not handed to Orden"))?;
    let root = a_space(&app, &space)?;
    Ok(same_in(&root, &pdf).map(|there| there.to_string_lossy().into_owned()))
}
fn same_in(root: &Path, pdf: &Path) -> Option<PathBuf> {
    let size = pdf.metadata().ok()?.len();
    let walked = space_files(root).ok()?;
    walked.files.into_iter().map(|one| root.join(one.rel)).find(|one| {
        is_pdf(one)
            && one.metadata().is_ok_and(|meta| meta.len() == size)
            && same_bytes(one, pdf).unwrap_or(false)
    })
}
fn same_bytes(one: &Path, other: &Path) -> Result<bool, String> {
    let open = |path: &Path| {
        File::open(path).map(BufReader::new).map_err(|error| cannot("read", path, &error))
    };
    let (mut one_read, mut other_read) = (open(one)?, open(other)?);
    let (mut ours, mut theirs) = ([0u8; 8 * 1024], [0u8; 8 * 1024]);
    loop {
        let got = one_read.read(&mut ours).map_err(|error| cannot("read", one, &error))?;
        if got == 0 {
            let mut rest = [0u8; 1];
            return Ok(other_read.read(&mut rest).is_ok_and(|more| more == 0));
        }
        if other_read.read_exact(&mut theirs[..got]).is_err() || ours[..got] != theirs[..got] {
            return Ok(false);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{keep_handed, pdfs_among, pdfs_in, read_handed_list, same_in, Handed, MOST_KEPT};
    use std::fs;
    use std::path::Path;
    use tauri::Url;

    fn line(args: &[&str]) -> Vec<String> {
        std::iter::once("orden.exe").chain(args.iter().copied()).map(str::to_owned).collect()
    }
    fn file(at: &Path, bytes: &[u8]) -> String {
        if let Some(folder) = at.parent() {
            fs::create_dir_all(folder).expect("a folder");
        }
        fs::write(at, bytes).expect("a file");
        at.to_string_lossy().into_owned()
    }
    #[test]
    fn a_command_line_hands_over_its_pdfs_once_each() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let paper = file(&dir.path().join("Paper.PDF"), b"%PDF-1.7");
        let note = file(&dir.path().join("Idea.md"), b"# Idea");
        let list = file(&dir.path().join("List.TXT"), b"milk");
        let picture = file(&dir.path().join("Cat.png"), b"PNG");
        let page = file(&dir.path().join("Site.HTML"), b"<p>hi</p>");
        let old = file(&dir.path().join("old.htm"), b"<p>hi</p>");
        let found = pdfs_in(
            &line(&[
                &paper,
                &note,
                "--verbose",
                &paper,
                &list,
                &picture,
                &page,
                &old,
                "https://example.com/a.pdf",
            ]),
            dir.path(),
        );
        assert_eq!(
            found,
            vec![
                dir.path().join("Paper.PDF"),
                dir.path().join("Idea.md"),
                dir.path().join("List.TXT"),
                dir.path().join("Site.HTML"),
                dir.path().join("old.htm"),
            ]
        );
    }
    #[test]
    fn a_relative_path_is_read_from_where_the_launch_was_made() {
        let dir = tempfile::tempdir().expect("a temp folder");
        file(&dir.path().join("papers").join("a.pdf"), b"%PDF");
        let found = pdfs_in(&line(&["papers/./a.pdf"]), dir.path());
        assert_eq!(found, vec![dir.path().join("papers").join("a.pdf")]);
    }
    #[test]
    fn a_file_address_is_the_file_it_names() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let paper = dir.path().join("with space.pdf");
        file(&paper, b"%PDF");
        let address = Url::from_file_path(&paper).expect("an address").to_string();
        assert_eq!(pdfs_in(&line(&[&address]), dir.path()), vec![paper.clone()]);
        assert_eq!(
            pdfs_among(&[
                Url::parse(&address).expect("an address"),
                Url::parse("https://example.com/b.pdf").expect("an address"),
            ]),
            vec![paper]
        );
    }
    #[test]
    fn a_mac_hands_over_text_and_markdown_files_too_but_no_picture() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let list = dir.path().join("list.txt");
        let idea = dir.path().join("Idea.markdown");
        let picture = dir.path().join("cat.png");
        for one in [&list, &idea, &picture] {
            file(one, b"words");
        }
        let addresses: Vec<Url> = [&list, &idea, &picture]
            .iter()
            .map(|one| Url::from_file_path(one).expect("an address"))
            .collect();
        assert_eq!(pdfs_among(&addresses), vec![list, idea]);
    }
    #[test]
    fn nothing_but_a_pdf_that_is_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        file(&dir.path().join("folder.pdf").join("inside.txt"), b"");
        for refused in ["gone.pdf", "folder.pdf", "-flag.pdf", "", "javascript:alert(1)"] {
            assert!(pdfs_in(&line(&[refused]), dir.path()).is_empty(), "{refused} was taken");
        }
    }
    #[test]
    fn a_links_command_line_hands_over_no_pdf() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let paper = file(&dir.path().join("a.pdf"), b"%PDF");
        let args = line(&[orden_base::handed::LINK_FLAG, "https://example.com/", &paper]);
        assert!(pdfs_in(&args, dir.path()).is_empty());
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_pdf_whose_name_is_not_unicode_is_handed_over_as_named() {
        use std::os::unix::ffi::OsStrExt;
        let dir = tempfile::tempdir().expect("a temp folder");
        let name = std::ffi::OsStr::from_bytes(b"x\xff.pdf");
        file(&dir.path().join(name), b"%PDF");
        let args = [std::ffi::OsString::from("orden"), name.to_owned()];
        assert_eq!(pdfs_in(&args, dir.path()), vec![dir.path().join(name)]);
    }
    #[test]
    fn only_what_was_handed_over_is_held() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let paper = dir.path().join("a.pdf");
        let handed = Handed::default();
        handed.admit(vec![paper.clone()]);
        assert!(handed.holds(&paper));
        assert!(!handed.holds(&dir.path().join("b.pdf")));
        assert!(!handed.holds(dir.path()));
    }
    #[test]
    fn what_was_handed_over_is_kept_for_the_next_runs_while_it_is_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let one = dir.path().join("one.pdf");
        file(&one, b"%PDF");
        let gone = dir.path().join("gone.pdf");
        let data = dir.path().join("data");
        let handed = Handed::default();
        handed.admit(vec![one.clone(), gone]);
        assert_eq!(read_handed_list(&data), Ok(Vec::new()));
        keep_handed(&data, &handed).expect("written");
        assert_eq!(read_handed_list(&data), Ok(vec![one.clone()]));
        let two = dir.path().join("two.pdf");
        file(&two, b"%PDF");
        let next = Handed::default();
        next.admit(vec![two.clone()]);
        next.load(|| Err("not just now".to_owned()));
        keep_handed(&data, &next).expect("written without having read");
        assert_eq!(read_handed_list(&data), Ok(vec![one, two]));
    }
    #[test]
    fn papers_handed_before_the_list_is_read_are_kept_after_the_ones_it_holds() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let paper = |name: &str| dir.path().join(name);
        let handed = Handed::default();
        handed.admit(vec![paper("new.pdf"), paper("both.pdf")]);
        handed.load(|| Ok(vec![paper("old.pdf"), paper("both.pdf")]));
        handed.load(|| Ok(vec![paper("never.pdf")]));
        assert_eq!(handed.listed(), vec![paper("old.pdf"), paper("new.pdf"), paper("both.pdf")]);
    }
    #[test]
    fn the_latest_handed_over_are_kept_and_no_more() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let handed = Handed::default();
        let paper = |n: usize| dir.path().join(format!("{n}.pdf"));
        handed.admit((0..MOST_KEPT).map(paper).collect());
        handed.admit(vec![paper(0)]);
        handed.admit(vec![paper(MOST_KEPT)]);
        let listed = handed.listed();
        assert_eq!(listed.len(), MOST_KEPT);
        assert!(!handed.holds(&paper(1)));
        assert!(handed.holds(&paper(0)));
        assert_eq!(listed.last(), Some(&paper(MOST_KEPT)));
    }
    #[test]
    fn the_same_paper_is_the_copy_the_space_has_wherever_it_is() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let space = dir.path().join("Space");
        file(&space.join("Paper.pdf"), b"%PDF another paper");
        file(&space.join("Papers").join("Read.pdf"), b"%PDF the paper");
        let from = dir.path().join("Downloads").join("Paper.pdf");
        file(&from, b"%PDF the paper");
        assert_eq!(same_in(&space, &from), Some(space.join("Papers").join("Read.pdf")));
        file(&from, b"%PDF changed");
        assert_eq!(same_in(&space, &from), None);
    }
    fn source(relative: &str) -> String {
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").join(relative))
            .expect("a file beside the crate")
    }
    #[test]
    fn windows_offers_orden_for_a_pdf_and_claims_nothing() {
        let script = source("installer.nsh");
        let (install, uninstall) =
            script.split_once("!macro ORDEN_PDF_FORGET").expect("a macro that forgets");
        for line in [
            r#"WriteRegStr SHCTX "Software\Classes\OrdenPDF\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'"#,
            r#"WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "OrdenPDF" """#,
        ] {
            assert!(install.contains(line), "installer.nsh does not say: {line}");
        }
        for line in [
            r#"DeleteRegKey SHCTX "Software\Classes\OrdenPDF""#,
            r#"DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "OrdenPDF""#,
        ] {
            assert!(uninstall.contains(line), "installer.nsh does not say: {line}");
        }
        let hooks = script.split_once("!macro NSIS_HOOK_POSTINSTALL").expect("an install hook").1;
        let (installing, uninstalling) =
            hooks.split_once("!macro NSIS_HOOK_POSTUNINSTALL").expect("an uninstall hook");
        assert!(installing.contains("!insertmacro ORDEN_PDF_OPEN_WITH"));
        assert!(uninstalling.contains("!insertmacro ORDEN_PDF_FORGET"));
        assert!(!script.contains(r#"WriteRegStr SHCTX "Software\Classes\.pdf" """#));
        let fragment = source("wix/pdf.wxs");
        for line in [
            r#"Key="Software\Classes\OrdenPDF\shell\open\command" Type="string" Value="&quot;[!Path]&quot; &quot;%1&quot;""#,
            r#"Key="Software\Classes\.pdf\OpenWithProgids" Name="OrdenPDF" Type="string" Value="""#,
        ] {
            assert!(fragment.contains(line), "pdf.wxs does not say: {line}");
        }
        assert!(!fragment.contains(r#"Key="Software\Classes\.pdf" Type"#));
        assert!(source("tauri.conf.json").contains(r#""wix/pdf.wxs""#));
        let config: serde_json::Value =
            serde_json::from_str(&source("tauri.conf.json")).expect("the config");
        let product = config["productName"].as_str().expect("a product name");
        for line in [
            format!(r#"Key="Software\Classes\OrdenPDF" Type="string" Value="{product} PDF""#),
            format!(
                r#"Key="Software\Classes\OrdenPDF\Application" Name="ApplicationName" Type="string" Value="{product}""#
            ),
        ] {
            assert!(fragment.contains(&line), "pdf.wxs does not say: {line}");
        }
        assert!(install
            .contains(r#"WriteRegStr SHCTX "Software\Classes\OrdenPDF" "" "${PRODUCTNAME} PDF""#));
    }
    #[test]
    fn two_files_are_the_same_only_byte_for_byte() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let one = dir.path().join("one");
        let long = vec![7u8; 40 * 1024];
        file(&one, &long);
        let same = dir.path().join("same");
        file(&same, &long);
        let longer = dir.path().join("longer");
        file(&longer, &[long.as_slice(), b"!"].concat());
        let other = dir.path().join("other");
        let mut changed = long.clone();
        changed[30 * 1024] = 8;
        file(&other, &changed);
        assert!(super::same_bytes(&one, &same).expect("read"));
        assert!(!super::same_bytes(&one, &longer).expect("read"));
        assert!(!super::same_bytes(&longer, &one).expect("read"));
        assert!(!super::same_bytes(&one, &other).expect("read"));
    }
}
