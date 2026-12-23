use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::AppHandle;

use orden_base::letters::within;
use orden_base::paths::{
    at_most, claimed, folded, held_paper, in_spaces, is_reserved, lies, made, piece_of,
    really_under, space_root, spaces_dir, Place,
};
use orden_base::trees::trees_of;

const LIMIT: u64 = LIMIT_MB * 1024 * 1024;
const LIMIT_MB: u64 = 12;
const MAX_NAME: usize = 120;
const MOST_EXTENSION: usize = 16;
pub(crate) const FILE_LIMIT: u64 = 192 * 1024 * 1024;
#[tauri::command]
pub async fn read_file(
    app: AppHandle,
    path: String,
    start: Option<u64>,
    most: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    orden_base::lane::off_the_runtime(move || -> Result<tauri::ipc::Response, String> {
        let target = readable(&app, &path)?;
        #[cfg(target_os = "macos")]
        orden_notes::notes::icloud::fetched(&app, &target)?;
        if let Some(most) = most {
            let piece = piece_of(&target, start.unwrap_or_default(), most.min(FILE_LIMIT))?;
            return Ok(tauri::ipc::Response::new(piece));
        }
        let Some(bytes) = at_most(&target, FILE_LIMIT)? else {
            return Err(format!("{path} is too large to open"));
        };
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
}
#[tauri::command(async)]
pub fn held_at(app: AppHandle, path: String) -> Option<orden_base::real::Held> {
    let target = readable(&app, &path).ok()?;
    let spaces = spaces_dir(&app).ok()?;
    orden_base::real::held_at(&target, &spaces, &orden_base::real::space_roots(&spaces).ok()?)
}
fn readable(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    let refused = match in_spaces(app, path) {
        Ok(target) => return Ok(target),
        Err(refused) => refused,
    };
    #[cfg(desktop)]
    if let Some(handed) = crate::handed_pdfs::handed_pdf(app, path) {
        return Ok(handed);
    }
    #[cfg(desktop)]
    if let Some(dropped) = crate::dropped_paths::dropped_readable(path) {
        return Ok(dropped);
    }
    #[cfg(desktop)]
    if let Ok(shown) = orden_explorer::explorer::lent(app, path) {
        if shown.is_file() {
            return Ok(shown);
        }
    }
    Err(refused)
}
#[tauri::command(async)]
pub fn read_asset(app: AppHandle, path: String) -> Result<String, String> {
    let target = in_spaces(&app, &path)?;
    let Some(bytes) = at_most(&target, LIMIT)? else {
        return Err(format!("{path} is larger than {LIMIT_MB} MB"));
    };
    Ok(format!("data:{};base64,{}", mime_of(&target), encode(&bytes)))
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kept {
    note_path: String,
    folder: String,
    name: String,
    #[serde(default)]
    fresh: bool,
}
#[tauri::command]
pub async fn save_asset(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let (kept, bytes) = orden_base::sent::raw_sent::<Kept>(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&kept.note_path]).held_off(move || saved(&app, kept, &bytes)).await
}
fn saved(app: &AppHandle, kept: Kept, bytes: &[u8]) -> Result<String, String> {
    let Kept { note_path, folder, name, fresh } = kept;
    let note = in_spaces(app, &note_path)?;
    let note_folder = note.parent().ok_or_else(|| format!("{note_path} has no folder"))?;
    let limit = space_root(&spaces_dir(app)?, note_folder)
        .ok_or_else(|| format!("{note_path} is not in a space"))?;
    let relative = trimmed(&folder);
    let dir = asset_dir(note_folder, relative, &limit)?;
    made(&dir)?;
    let safe = safe_name(&name).ok_or("that picture has no name that can be written")?;
    let target = stored(&dir, &safe, bytes, fresh)?;
    let file = target.file_name().and_then(OsStr::to_str).ok_or("could not name the picture")?;
    Ok(if relative.is_empty() { file.to_string() } else { format!("{relative}/{file}") })
}
fn stored(dir: &Path, safe: &str, bytes: &[u8], fresh: bool) -> Result<PathBuf, String> {
    let ours =
        |one: &Path| !fresh && !held_paper(one) && fs::read(one).is_ok_and(|held| held == bytes);
    claimed(&dir.join(safe), Some(bytes), ours)
}
fn trimmed(folder: &str) -> &str {
    folder.trim_matches('/')
}
fn asset_dir(note_folder: &Path, folder: &str, limit: &Path) -> Result<PathBuf, String> {
    let asked = Path::new(folder);
    let from_the_root =
        asked.components().any(|part| matches!(part, Component::Prefix(_) | Component::RootDir));
    if from_the_root {
        return Err(format!("{folder} is not a folder inside the space"));
    }
    let hidden = asked.components().any(|part| match part {
        Component::Normal(name) => name.to_string_lossy().starts_with('.'),
        _ => false,
    });
    if hidden {
        return Err(format!("{folder} is not a folder inside the space"));
    }
    let target = folded(&note_folder.join(asked));
    match lies(limit, &target) {
        Place::In => really_under(limit, &target).map(|()| target),
        Place::Out | Place::Unsure => Err(format!("{folder} is not a folder inside the space")),
    }
}
fn within_name(whole: &str) -> String {
    if whole.len() <= MAX_NAME {
        return whole.to_owned();
    }
    let ext = whole
        .rfind('.')
        .filter(|&at| at > 0 && whole.len() - at <= MOST_EXTENSION)
        .and_then(|at| whole.get(at..))
        .unwrap_or_default();
    format!("{}{ext}", within(whole, MAX_NAME - ext.len()))
}
pub(crate) fn safe_name(name: &str) -> Option<String> {
    let whole: String = name
        .chars()
        .map(|letter| {
            if letter.is_alphanumeric() || letter == '.' || letter == '-' || letter == '_' {
                letter
            } else {
                '-'
            }
        })
        .collect();
    let safe = within_name(&whole);
    if safe.is_empty() || safe.chars().all(|letter| letter == '.') {
        return None;
    }
    Some(if is_reserved(&safe) { format!("_{safe}") } else { safe })
}
fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(OsStr::to_str).unwrap_or_default().to_ascii_lowercase().as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "weba" => "audio/webm",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "ogv" => "video/ogg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}
fn encode(bytes: &[u8]) -> String {
    BASE64.encode(bytes)
}
#[cfg(test)]
mod tests {
    use super::{asset_dir, encode, mime_of, safe_name, stored, trimmed, MAX_NAME};
    use std::path::{Path, PathBuf};

    fn path(parts: &[&str]) -> PathBuf {
        parts.iter().collect()
    }
    #[test]
    fn an_attachment_never_pairs_with_a_page_note_or_its_paper() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        std::fs::write(here.join("Report.pages"), "{}").expect("a blank notebook");
        std::fs::write(here.join("Lecture.pages.pdf"), b"%PDF mine").expect("a PDF");
        assert_eq!(
            stored(here, "Report.pages.pdf", b"%PDF dropped", false),
            Ok(here.join("Report.pages 2.pdf"))
        );
        assert_eq!(
            stored(here, "Lecture.pages", b"iwork", false),
            Ok(here.join("Lecture 2.pages"))
        );
        assert_eq!(
            std::fs::read(here.join("Lecture.pages.pdf")).expect("still there"),
            b"%PDF mine"
        );
        assert_eq!(stored(here, "a.png", b"png", false), Ok(here.join("a.png")));
        assert_eq!(stored(here, "a.png", b"png", false), Ok(here.join("a.png")));
    }
    #[test]
    fn an_attachment_stepped_aside_is_still_the_one_copy() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        std::fs::write(here.join("Report.pages"), "{}").expect("a blank notebook");
        std::fs::write(here.join("X.pdf.highlights.json"), "[]").expect("leftovers");
        std::fs::write(here.join("Lecture.pages"), "{}").expect("a notebook");
        std::fs::write(here.join("Lecture.pages.pdf"), b"%PDF paper").expect("its paper");
        for _ in 0..2 {
            assert_eq!(
                stored(here, "Report.pages.pdf", b"%PDF dropped", false),
                Ok(here.join("Report.pages 2.pdf"))
            );
            assert_eq!(stored(here, "X.pdf", b"%PDF x", false), Ok(here.join("X 2.pdf")));
        }
        assert_eq!(
            stored(here, "Lecture.pages.pdf", b"%PDF paper", false),
            Ok(here.join("Lecture.pages 2.pdf"))
        );
    }
    #[test]
    fn a_file_edited_in_place_is_never_shared_with_one_of_the_same_bytes() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let blank = b"{\"nodes\":[],\"edges\":[]}";
        assert_eq!(stored(here, "Board.canvas", blank, true), Ok(here.join("Board.canvas")));
        assert_eq!(stored(here, "Board.canvas", blank, true), Ok(here.join("Board 2.canvas")));
        assert_eq!(std::fs::read(here.join("Board 2.canvas")).expect("its own copy"), blank);
    }
    #[test]
    fn an_attachment_never_takes_a_device_name() {
        assert_eq!(safe_name("CON.png").as_deref(), Some("_CON.png"));
        assert_eq!(safe_name("nul.pdf").as_deref(), Some("_nul.pdf"));
        assert_eq!(safe_name("Console.png").as_deref(), Some("Console.png"));
    }
    #[test]
    fn the_space_folder_is_reached_from_a_note_in_it() {
        let space = path(&["Orden", "Notes"]);
        assert_eq!(asset_dir(&space, "assets", &space), Ok(path(&["Orden", "Notes", "assets"])));
        assert_eq!(
            asset_dir(&space.join("Work"), "../assets", &space),
            Ok(path(&["Orden", "Notes", "assets"]))
        );
        assert_eq!(
            asset_dir(&space.join("Work").join("2026"), "../../assets", &space),
            Ok(path(&["Orden", "Notes", "assets"]))
        );
    }
    #[test]
    fn the_folder_is_the_note_s_own_trimmed_to_what_the_markdown_says() {
        let space = path(&["Orden", "Notes"]);
        let here = space.join("Work");
        assert_eq!(asset_dir(&here, "", &space), Ok(here.clone()));
        let space = path(&["Orden", "Notes"]);
        assert_eq!(asset_dir(&space, "Read me", &space), Ok(path(&["Orden", "Notes", "Read me"])));
        assert_eq!(trimmed("/assets/"), "assets");
        assert_eq!(trimmed(""), "");
        assert_eq!(trimmed("../assets"), "../assets");
    }
    #[test]
    fn a_folder_that_climbs_out_of_the_space_is_refused() {
        let space = path(&["Orden", "Notes"]);
        assert!(asset_dir(&space, "../assets", &space).is_err());
        assert!(asset_dir(&space, "../../elsewhere", &space).is_err());
        assert!(asset_dir(&space.join("Work"), "../../Other/assets", &space).is_err());
    }
    #[test]
    fn a_hidden_folder_is_refused() {
        let spaces = path(&["Documents", "Orden"]);
        assert!(asset_dir(&spaces, ".trash", &spaces).is_err());
        assert!(asset_dir(&spaces, ".trash/1700000000000-0", &spaces).is_err());
        assert!(asset_dir(&spaces, "assets/.hidden", &spaces).is_err());
        assert!(asset_dir(&spaces, ".git", &spaces).is_err());
        let inside_a_dot = path(&["home", "me", ".config", "notes"]);
        assert_eq!(
            asset_dir(&inside_a_dot, "assets", &inside_a_dot),
            Ok(inside_a_dot.join("assets"))
        );
    }
    #[test]
    fn a_folder_that_is_not_relative_is_refused() {
        let space = path(&["Orden", "Notes"]);
        assert!(asset_dir(&space, "/etc", &space).is_err());
        if cfg!(windows) {
            assert!(asset_dir(&space, r"C:\Windows", &space).is_err());
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_picture_is_never_put_through_a_link_out_of_its_space() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let space = dir.path().join("Work");
        let elsewhere = dir.path().join("Private");
        std::fs::create_dir_all(space.join("Notes")).expect("a space");
        std::fs::create_dir_all(&elsewhere).expect("a folder outside");
        std::os::unix::fs::symlink(&elsewhere, space.join("attachments")).expect("a link out");
        std::os::unix::fs::symlink(space.join("Notes"), space.join("Same")).expect("a link in");
        assert!(asset_dir(&space, "attachments", &space).is_err());
        assert!(asset_dir(&space, "attachments/2026", &space).is_err());
        assert!(asset_dir(&space, "Same/assets", &space).is_ok());
        assert!(asset_dir(&space, "assets", &space).is_ok());
    }
    #[test]
    fn a_note_outside_the_spaces_folder_reaches_its_own_folder_and_no_further() {
        let here = path(&["elsewhere", "notes"]);
        assert_eq!(asset_dir(&here, "assets", &here), Ok(here.join("assets")));
        assert!(asset_dir(&here, "../assets", &here).is_err());
    }
    #[test]
    fn encodes_bytes_as_rfc_4648_says() {
        assert_eq!(encode(b""), "");
        assert_eq!(encode(b"f"), "Zg==");
        assert_eq!(encode(b"fo"), "Zm8=");
        assert_eq!(encode(b"foo"), "Zm9v");
        assert_eq!(encode(b"foob"), "Zm9vYg==");
        assert_eq!(encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(encode(&[0x00, 0xff, 0x80]), "AP+A");
        assert_eq!(encode(&[0xfb, 0xff]), "+/8=");
    }
    #[test]
    fn names_the_type_from_the_extension() {
        assert_eq!(mime_of(Path::new("a/b.PNG")), "image/png");
        assert_eq!(mime_of(Path::new("a/b.jpeg")), "image/jpeg");
        assert_eq!(mime_of(Path::new("a/b.svg")), "image/svg+xml");
        assert_eq!(mime_of(Path::new("a/b.xyz")), "application/octet-stream");
        assert_eq!(mime_of(Path::new("a/clip.MP3")), "audio/mpeg");
        assert_eq!(mime_of(Path::new("a/talk.m4a")), "audio/mp4");
        assert_eq!(mime_of(Path::new("a/demo.mp4")), "video/mp4");
        assert_eq!(mime_of(Path::new("a/demo.mov")), "video/quicktime");
        assert_eq!(mime_of(Path::new("a/x.ogg")), "audio/ogg");
        assert_eq!(mime_of(Path::new("a/x.ogv")), "video/ogg");
        assert_eq!(mime_of(Path::new("a/x.webm")), "video/webm");
        assert_eq!(mime_of(Path::new("a/x.weba")), "audio/webm");
        assert_eq!(mime_of(Path::new("noextension")), "application/octet-stream");
    }
    #[test]
    fn a_picture_name_is_kept_plain_and_never_names_a_folder() {
        assert_eq!(safe_name("a1b2c3.png"), Some("a1b2c3.png".into()));
        assert_eq!(safe_name("my-image_2.jpeg"), Some("my-image_2.jpeg".into()));
        assert_eq!(safe_name("../../secret.png"), Some("..-..-secret.png".into()));
        assert_eq!(safe_name(r"..\secret.png"), Some("..-secret.png".into()));
        assert_eq!(safe_name("C:/Windows/x.png"), Some("C--Windows-x.png".into()));
        assert_eq!(safe_name(""), None);
        assert_eq!(safe_name("."), None);
        assert_eq!(safe_name(".."), None);
    }
    #[test]
    fn keeps_the_extension_of_a_name_it_shortens() {
        let long = format!("{}.pdf", "Minutes of the meeting ".repeat(10));
        let safe = safe_name(&long).unwrap_or_default();
        assert_eq!(
            Path::new(&safe).extension().and_then(|ext| ext.to_str()),
            Some("pdf"),
            "{safe}"
        );
        assert_eq!(safe.chars().count(), MAX_NAME);
    }
    #[test]
    fn caps_how_long_a_name_can_get() {
        let long = format!("{}.png", "x".repeat(400));
        assert_eq!(safe_name(&long).map(|name| name.chars().count()), Some(MAX_NAME));
        let wide = safe_name(&format!("{}.png", "日".repeat(120))).expect("a name");
        assert!(wide.len() <= MAX_NAME, "{}", wide.len());
        assert!(Path::new(&wide).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("png")));
        assert!(safe_name(&long)
            .is_some_and(|name| Path::new(&name).extension().is_some_and(|ext| ext == "png")));
    }
}
