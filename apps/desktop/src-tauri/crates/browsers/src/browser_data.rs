use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::Path;

use crate::browser_profiles::{copied, known, profiles_of};
use crate::firefox_profiles::FAVICONS;

const MOST_PAGES: usize = 5000;
const LONGEST_MARK: usize = 46 * 1024;
const MARK_SIZE: i64 = 32;
struct Kind {
    file: &'static str,
    listing: &'static str,
    picture: &'static str,
}
const MOZILLA: Kind = Kind {
    file: FAVICONS,
    listing: "SELECT p.page_url, i.id, i.width FROM moz_pages_w_icons p \
              JOIN moz_icons_to_pages ip ON ip.page_id = p.id \
              JOIN moz_icons i ON i.id = ip.icon_id WHERE i.data IS NOT NULL",
    picture: "SELECT data FROM moz_icons WHERE id = ?1",
};
const CHROMIUM: Kind = Kind {
    file: "Favicons",
    listing: "SELECT m.page_url, b.id, b.width FROM icon_mapping m \
              JOIN favicon_bitmaps b ON b.icon_id = m.icon_id WHERE b.image_data IS NOT NULL",
    picture: "SELECT image_data FROM favicon_bitmaps WHERE id = ?1",
};
#[tauri::command(async)]
pub fn read_browser_icons(
    browser: String,
    profile: String,
    pages: Vec<String>,
) -> Result<String, String> {
    let kind = match browser.as_str() {
        "zen" | "firefox" => MOZILLA,
        "safari" => return Ok("{}".into()),
        one if crate::chromium_profiles::BROWSERS.contains(&one) => CHROMIUM,
        _ => return Err("not a browser the import reads".into()),
    };
    let file = kind.file;
    let db = opened(&known(&browser, &profile, file, &profiles_of(&browser))?, file)?;
    let asked: Vec<&str> = pages.iter().map(String::as_str).take(MOST_PAGES).collect();
    let marks =
        marks_of(&db.connection, &kind, &asked).map_err(|error| format!("{file}: {error}"))?;
    Ok(Value::Object(marks).to_string())
}
pub(crate) struct Opened {
    pub(crate) connection: Connection,
    _copy: tempfile::TempDir,
}
pub(crate) fn opened(path: &Path, file: &str) -> Result<Opened, String> {
    let folder = path.parent().ok_or("a profile has a folder")?;
    let copy =
        copied(folder, file).map_err(|error| format!("{file} could not be copied: {error}"))?;
    let connection = Connection::open(copy.path().join(file))
        .map_err(|error| format!("{file} could not be opened: {error}"))?;
    Ok(Opened { connection, _copy: copy })
}
struct Candidate {
    page: String,
    id: i64,
    width: i64,
}
fn marks_of(db: &Connection, kind: &Kind, pages: &[&str]) -> rusqlite::Result<Map<String, Value>> {
    let mut statement = db.prepare(kind.listing)?;
    let candidates = statement
        .query_map([], |row| {
            Ok(Candidate { page: row.get(0)?, id: row.get(1)?, width: row.get(2)? })
        })?
        .collect::<rusqlite::Result<Vec<Candidate>>>()?;
    let chosen = chosen_marks(&candidates, pages);
    let mut picture = db.prepare(kind.picture)?;
    let mut drawn: HashMap<i64, Option<String>> = HashMap::new();
    let mut out = Map::new();
    for (page, id) in chosen {
        let address = drawn.entry(id).or_insert_with(|| {
            let bytes: Option<Vec<u8>> = picture.query_row(params![id], |row| row.get(0)).ok();
            bytes.as_deref().and_then(data_address)
        });
        if let Some(address) = address {
            out.insert(page.to_owned(), json!(address));
        }
    }
    Ok(out)
}
fn chosen_marks<'a>(candidates: &[Candidate], pages: &[&'a str]) -> Vec<(&'a str, i64)> {
    let better =
        |held: &Candidate, one: &Candidate| match (held.width >= MARK_SIZE, one.width >= MARK_SIZE)
        {
            (true, true) => one.width < held.width,
            (false, false) => one.width > held.width,
            (held_big, _) => !held_big,
        };
    let mut by_page: HashMap<&str, &Candidate> = HashMap::new();
    let mut by_site: HashMap<&str, &Candidate> = HashMap::new();
    for one in candidates {
        for (key, map) in [(one.page.as_str(), &mut by_page), (site_part(&one.page), &mut by_site)]
        {
            let keep = map.get(key).is_none_or(|held| better(held, one));
            if keep {
                map.insert(key, one);
            }
        }
    }
    pages
        .iter()
        .filter_map(|page| {
            by_page.get(page).or_else(|| by_site.get(site_part(page))).map(|one| (*page, one.id))
        })
        .collect()
}
fn site_part(page: &str) -> &str {
    let after = page.find("://").map_or(0, |at| at + 3);
    let end = page.get(after..).and_then(|rest| rest.find(['/', '?', '#']));
    end.and_then(|end| page.get(..after + end)).unwrap_or(page)
}
fn data_address(bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() || bytes.len() > LONGEST_MARK {
        return None;
    }
    let kind = if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0, 0, 1, 0]) {
        "image/x-icon"
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).contains("<svg") {
        "image/svg+xml"
    } else {
        return None;
    };
    Some(format!("data:{kind};base64,{}", BASE64.encode(bytes)))
}
#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nfake";
    fn mozilla() -> Connection {
        let db = Connection::open_in_memory().expect("a database");
        db.execute_batch(
            "CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT,
               visit_count INTEGER, hidden INTEGER, typed INTEGER, last_visit_date INTEGER);
             INSERT INTO moz_places VALUES
               (1, 'https://old.example.com/', 'Old', 3, 0, 0, 1600000000000000),
               (2, 'https://new.example.com/', NULL, 7, 0, 1, 1700000000000000),
               (3, 'https://hidden.example.com/', 'Hidden', 1, 1, 0, 1750000000000000),
               (4, 'https://never.example.com/', 'Never', 0, 0, 0, NULL);
             CREATE TABLE moz_icons (id INTEGER PRIMARY KEY, icon_url TEXT, width INTEGER, data BLOB);
             CREATE TABLE moz_pages_w_icons (id INTEGER PRIMARY KEY, page_url TEXT);
             CREATE TABLE moz_icons_to_pages (page_id INTEGER, icon_id INTEGER);
             INSERT INTO moz_pages_w_icons VALUES (1, 'https://mail.example.com/inbox'),
               (2, 'https://docs.example.com/'), (3, 'https://docs.example.com/guide');
             INSERT INTO moz_icons_to_pages VALUES (1, 1), (1, 2), (1, 3), (2, 4), (3, 5);",
        )
        .expect("the tables");
        let mut add = db.prepare("INSERT INTO moz_icons VALUES (?1, ?2, ?3, ?4)").expect("a row");
        for (id, width, data) in [
            (1, 16, PNG.to_vec()),
            (2, 32, b"GIF89a".to_vec()),
            (3, 192, PNG.to_vec()),
            (4, 64, b"<?xml?><svg xmlns='http://www.w3.org/2000/svg'/>".to_vec()),
            (5, 16, b"not a picture".to_vec()),
        ] {
            add.execute(params![id, "https://example.com/i", width, data]).expect("an icon");
        }
        drop(add);
        db
    }
    #[test]
    fn each_page_gets_its_own_mark_else_its_sites_at_the_size_it_is_drawn() {
        let marks = marks_of(
            &mozilla(),
            &MOZILLA,
            &[
                "https://mail.example.com/inbox",
                "https://docs.example.com/api",
                "https://docs.example.com/guide",
                "https://nowhere.example.com/",
            ],
        )
        .expect("the marks");
        assert_eq!(
            marks["https://mail.example.com/inbox"],
            format!("data:image/gif;base64,{}", BASE64.encode(b"GIF89a"))
        );
        assert!(marks["https://docs.example.com/api"]
            .as_str()
            .is_some_and(|one| one.starts_with("data:image/svg+xml;base64,")));
        assert!(!marks.contains_key("https://docs.example.com/guide"));
        assert!(!marks.contains_key("https://nowhere.example.com/"));
    }
    #[test]
    fn a_site_is_its_scheme_and_host() {
        assert_eq!(site_part("https://a.example.com/x?y"), "https://a.example.com");
        assert_eq!(site_part("https://a.example.com?q"), "https://a.example.com");
        assert_eq!(site_part("https://a.example.com"), "https://a.example.com");
    }
    #[test]
    fn a_picture_too_large_is_no_mark() {
        let big = [PNG, &vec![0_u8; LONGEST_MARK]].concat();
        assert!(data_address(&big).is_none());
        assert!(data_address(PNG).is_some());
    }
    #[test]
    fn only_a_browser_the_import_reads_is_asked() {
        assert!(read_browser_icons("netscape".into(), "/x".into(), Vec::new()).is_err());
        assert!(read_browser_icons("firefox".into(), "/not/listed".into(), Vec::new()).is_err());
    }
}
