use serde::Serialize;

#[derive(Serialize, Debug)]
pub struct Note {
    pub path: String,
    pub title: String,
    pub text: String,
    pub created: u64,
    pub modified: u64,
}
#[derive(Serialize, Debug)]
pub struct Media {
    pub path: String,
    pub at: String,
}
#[derive(Serialize, Default, Debug)]
pub struct Read {
    pub notes: Vec<Note>,
    pub media: Vec<Media>,
    pub locked: u32,
    pub binned: u32,
    pub drawn: u32,
    pub tables: u32,
    pub missing: u32,
}
#[tauri::command(async)]
pub fn read_apple_notes() -> Result<Read, String> {
    mac::read()
}
#[tauri::command(async)]
pub fn read_apple_media(at: String) -> Result<tauri::ipc::Response, String> {
    mac::media(&at).map(tauri::ipc::Response::new)
}
#[tauri::command]
pub async fn open_full_disk_access() -> Result<(), String> {
    orden_base::lane::off_the_runtime(mac::open_setting).await
}
#[cfg(not(target_os = "macos"))]
mod mac {
    pub fn read() -> Result<super::Read, String> {
        Err("Apple Notes keeps its notes on a Mac, and this is not one".to_string())
    }
    pub fn media(at: &str) -> Result<Vec<u8>, String> {
        Err(format!("{at} is kept on a Mac, and this is not one"))
    }
    pub fn open_setting() -> Result<(), String> {
        Err("Full Disk Access is a setting a Mac has".to_string())
    }
}
#[cfg(target_os = "macos")]
mod mac {
    use std::collections::{HashMap, HashSet};
    use std::fmt::Write as _;
    use std::io::ErrorKind;
    use std::path::{Path, PathBuf};
    use std::time::Duration;

    use orden_base::carry::copy_file;
    use orden_base::gone::leads_nowhere;
    use rusqlite::types::FromSql;
    use rusqlite::{Connection, OpenFlags};

    use super::{Media, Note, Read};
    use crate::apple_text::{self, Body, Parts};

    const NO_ACCESS: &str = "no access";
    const NO_DATABASE: &str = "no database";
    const SETTING: &str =
        "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles";
    const CONTAINER: &str = "Library/Group Containers/group.com.apple.notes";
    const DATABASE: &str = "NoteStore.sqlite";
    const ALONGSIDE: [&str; 2] = ["NoteStore.sqlite-wal", "NoteStore.sqlite-shm"];
    const FROM_2001: f64 = 978_307_200.0;
    const TRASH: i64 = 1;
    const SMART: i64 = 3;
    const INLINE: &str = "com.apple.notes.inlinetextattachment.";
    const INTERNAL: &str = "com.apple.notes.inlinetextattachment.link";
    const CARD: &str = "public.url";
    const TABLE: &str = "com.apple.notes.table";
    const SCAN: &str = "com.apple.notes.gallery";
    const MARKED_SCAN: &str = "com.apple.paper.doc.scan";
    const PICTURES: [&str; 9] =
        ["png", "jpg", "jpeg", "gif", "heic", "heif", "webp", "tiff", "bmp"];
    fn base() -> Result<PathBuf, String> {
        let home = std::env::var_os("HOME").ok_or("there is no home folder")?;
        Ok(Path::new(&home).join(CONTAINER))
    }
    pub fn read() -> Result<Read, String> {
        read_from(&base()?)
    }
    pub fn media(at: &str) -> Result<Vec<u8>, String> {
        crate::obsidian_vaults::bytes_in(&base()?, at)
    }
    pub fn open_setting() -> Result<(), String> {
        orden_base::outside::open(SETTING)
            .map_err(|error| format!("that setting would not open: {error}"))
    }
    pub fn read_from(base: &Path) -> Result<Read, String> {
        let copied = copy_out(base)?;
        read_store(&copied.path().join(DATABASE), base)
            .map_err(|error| format!("that database would not be read: {error}"))
    }
    fn read_store(database: &Path, base: &Path) -> rusqlite::Result<Read> {
        let db = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let folders = folders(&db)?;
        let mut found = Found::new(&db, base, roots(&db)?);
        let mut taken = HashSet::new();
        let mut kept = Vec::new();
        for row in notes(&db)? {
            if row.locked {
                found.read.locked += 1;
            } else if folders.get(&row.folder).is_some_and(|one| one.kind == TRASH) {
                found.read.binned += 1;
            } else if let Some(place) = place_of(&row, &folders, &mut taken) {
                found.notes.insert(row.identifier.to_uppercase(), place.clone());
                kept.push((row, place));
            }
        }
        for (row, place) in kept {
            let text = apple_text::markdown(&row.body, &mut found);
            found.read.notes.push(Note {
                path: format!("{place}.md"),
                title: row.title,
                text,
                created: row.created,
                modified: row.modified,
            });
        }
        Ok(found.read)
    }
    fn copy_out(base: &Path) -> Result<tempfile::TempDir, String> {
        let copied =
            tempfile::tempdir().map_err(|error| format!("no temporary folder: {error}"))?;
        let copy = |name: &str| copy_file(&base.join(name), &copied.path().join(name));
        copy(DATABASE).map_err(|error| match error.kind() {
            _ if leads_nowhere(&error) && base.is_dir() => NO_DATABASE.to_string(),
            _ if leads_nowhere(&error) => NO_ACCESS.to_string(),
            ErrorKind::PermissionDenied => NO_ACCESS.to_string(),
            _ => format!("that database would not be read: {error}"),
        })?;
        for name in ALONGSIDE {
            let _ = copy(name);
        }
        Ok(copied)
    }
    fn unix(seconds: f64) -> u64 {
        if seconds <= 0.0 {
            return 0;
        }
        Duration::try_from_secs_f64(seconds + FROM_2001).map_or(0, |since| since.as_secs())
    }
    fn rows<T>(
        db: &Connection,
        query: &str,
        read: impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<Vec<T>> {
        let mut statement = db.prepare(query)?;
        let rows = statement.query_map([], read)?;
        rows.collect()
    }
    struct Folder {
        title: String,
        parent: Option<i64>,
        kind: i64,
    }
    fn folders(db: &Connection) -> rusqlite::Result<HashMap<i64, Folder>> {
        let query = "SELECT z_pk, COALESCE(ztitle2, ''), zparent, COALESCE(zfoldertype, 0),
                            COALESCE(zidentifier, '')
                     FROM ziccloudsyncingobject
                     WHERE z_ent = (SELECT z_ent FROM z_primarykey WHERE z_name = 'ICFolder')";
        let found = rows(db, query, |row| {
            let (title, identifier): (String, String) = (row.get(1)?, row.get(4)?);
            let first = identifier.starts_with("DefaultFolder");
            let title = if first { String::new() } else { title.replace('/', " ") };
            Ok((row.get(0)?, Folder { title, parent: row.get(2)?, kind: row.get(3)? }))
        })?;
        Ok(found.into_iter().collect())
    }
    struct Row {
        title: String,
        folder: i64,
        identifier: String,
        created: u64,
        modified: u64,
        locked: bool,
        body: Body,
    }
    fn notes(db: &Connection) -> rusqlite::Result<Vec<Row>> {
        let known = rows(db, "PRAGMA table_info(ziccloudsyncingobject)", |row| {
            row.get::<_, String>(1).map(|name| name.to_lowercase())
        })?;
        let known: HashSet<String> = known.into_iter().collect();
        let first_of = |names: &[&str]| {
            let held = names.iter().filter(|name| known.contains(**name));
            let held: Vec<String> = held.map(|name| format!("note.{name}, ")).collect();
            format!("COALESCE({}0, 0)", held.concat())
        };
        let query = format!(
            "SELECT note.ztitle1, COALESCE(note.zfolder, 0), COALESCE(note.zidentifier, ''),
                    {}, {}, {}, data.zdata
             FROM zicnotedata AS data
             JOIN ziccloudsyncingobject AS note ON note.z_pk = data.znote
             WHERE note.z_ent = (SELECT z_ent FROM z_primarykey WHERE z_name = 'ICNote')
               AND note.ztitle1 IS NOT NULL",
            first_of(&["zcreationdate3", "zcreationdate2", "zcreationdate1"]),
            first_of(&["zmodificationdate1", "zmodificationdate"]),
            first_of(&["zispasswordprotected"]),
        );
        rows(db, &query, |row| {
            let data: Option<Vec<u8>> = row.get(6)?;
            let body = data.as_deref().and_then(apple_text::decode).unwrap_or_default();
            let title = row.get(0)?;
            Ok(Row {
                title: apple_text::title(&body).unwrap_or(title),
                folder: row.get(1)?,
                identifier: row.get(2)?,
                created: unix(row.get(3)?),
                modified: unix(row.get(4)?),
                locked: row.get(5)?,
                body,
            })
        })
    }
    fn place_of(
        row: &Row,
        folders: &HashMap<i64, Folder>,
        taken: &mut HashSet<String>,
    ) -> Option<String> {
        let name = row.title.replace('/', " ");
        let mut parts = vec![if name.trim().is_empty() { "Untitled" } else { name.as_str() }];
        let mut walked = HashSet::new();
        let mut at = Some(row.folder);
        while let Some(one) = at.filter(|id| walked.insert(*id)).and_then(|id| folders.get(&id)) {
            if one.kind == SMART {
                return None;
            }
            if !one.title.is_empty() {
                parts.push(&one.title);
            }
            at = one.parent;
        }
        parts.reverse();
        Some(free(&parts.join("/"), "", taken))
    }
    fn free(stem: &str, tail: &str, taken: &mut HashSet<String>) -> String {
        let counted = (2_u32..).map(|at| format!("{stem} {at}{tail}"));
        let mut names = std::iter::once(format!("{stem}{tail}")).chain(counted);
        names.find(|one| taken.insert(one.to_lowercase())).unwrap_or_default()
    }
    fn roots(db: &Connection) -> rusqlite::Result<Vec<PathBuf>> {
        let query = "SELECT zidentifier FROM ziccloudsyncingobject
                     WHERE z_ent = (SELECT z_ent FROM z_primarykey WHERE z_name = 'ICAccount')
                       AND zidentifier IS NOT NULL";
        let accounts = Path::new("Accounts");
        let mut roots = rows(db, query, |row| Ok(accounts.join(row.get::<_, String>(0)?)))?;
        roots.push(PathBuf::new());
        Ok(roots)
    }
    type File = (String, String);
    struct Found<'a> {
        db: &'a Connection,
        base: &'a Path,
        roots: Vec<PathBuf>,
        notes: HashMap<String, String>,
        shown: HashMap<String, String>,
        taken: HashSet<String>,
        in_table: bool,
        read: Read,
    }
    impl<'a> Found<'a> {
        fn new(db: &'a Connection, base: &'a Path, roots: Vec<PathBuf>) -> Self {
            Self {
                db,
                base,
                roots,
                notes: HashMap::new(),
                shown: HashMap::new(),
                taken: HashSet::new(),
                in_table: false,
                read: Read::default(),
            }
        }
        fn column<T: FromSql>(&self, id: &str, name: &str) -> Option<T> {
            let query =
                format!("SELECT {name} FROM ziccloudsyncingobject WHERE zidentifier = ?1 LIMIT 1");
            self.db.query_row(&query, [id], |row| row.get(0)).ok()
        }
        fn segment(&self, id: &str, name: &str) -> Option<String> {
            segment(&self.column::<String>(id, name)?)
        }
        fn media(&self, id: &str, name: &str) -> Option<String> {
            let own = "media.z_pk = ziccloudsyncingobject.zmedia";
            let query =
                format!("(SELECT media.{name} FROM ziccloudsyncingobject AS media WHERE {own})");
            self.segment(id, &query)
        }
        fn words(&self, id: &str) -> Option<String> {
            self.column::<String>(id, "zalttext").map(|words| apple_text::as_words(&words))
        }
        fn link(&self, id: &str) -> Option<String> {
            let said: String = self.column(id, "ztokencontentidentifier")?;
            let uuid = said.rsplit('/').next()?.split('?').next()?.to_uppercase();
            let path = self.notes.get(&uuid)?;
            Some(format!("[{}]({}.md)", label(path.rsplit('/').next()?), target(path)))
        }
        fn card(&self, id: &str) -> Option<String> {
            let url: String = self.column(id, "zurlstring")?;
            let title = self.column(id, "ztitle").unwrap_or_else(|| url.clone());
            Some(format!("[{}]({})", label(&title), apple_text::destination(&url)))
        }
        fn table(&mut self, id: &str) -> Option<String> {
            if std::mem::replace(&mut self.in_table, true) {
                return None;
            }
            let data: Option<Vec<u8>> = self.column(id, "zmergeabledata1");
            let table = data.and_then(|data| apple_text::table(&data, self));
            self.in_table = false;
            Some(format!("\n\n{}\n\n", table?))
        }
        fn scan(&mut self, id: &str) -> Option<String> {
            let data: Vec<u8> = self.column(id, "zmergeabledata1")?;
            let mut shown = Vec::new();
            for page in apple_text::gallery(&data) {
                let find = |found: &mut Self| found.page(&page).or_else(|| found.file(&page));
                shown.extend(self.kept(&page, find));
            }
            (!shown.is_empty()).then(|| format!("\n\n{}\n\n", shown.join("\n\n")))
        }
        fn kept(
            &mut self,
            id: &str,
            find: impl FnOnce(&mut Self) -> Option<File>,
        ) -> Option<String> {
            if let Some(shown) = self.shown.get(id) {
                return Some(shown.clone());
            }
            let (name, at) = find(self)?;
            let dot = name.rfind('.');
            let (stem, tail) =
                dot.and_then(|dot| name.split_at_checked(dot)).unwrap_or((&name, ""));
            let path = format!("assets/{}", free(stem, tail, &mut self.taken));
            let shown = shown(&path);
            self.read.media.push(Media { path, at });
            self.shown.insert(id.to_string(), shown.clone());
            Some(shown)
        }
        fn on_disk(&self, at: &Path) -> Option<String> {
            let mut places = self.roots.iter().map(|root| root.join(at));
            let here = places.find(|one| self.base.join(one).is_file())?;
            here.into_os_string().into_string().ok()
        }
        fn file(&mut self, id: &str) -> Option<File> {
            let folder = Path::new("Media").join(self.media(id, "zidentifier")?);
            let name = self.media(id, "zfilename")?;
            let generation = self.media(id, "zgeneration1").unwrap_or_default();
            let at = self.on_disk(&folder.join(generation).join(&name));
            self.read.missing += u32::from(at.is_none());
            Some((name, at?))
        }
        fn drawing(&self, id: &str) -> Option<File> {
            let own = segment(id)?;
            let images = Path::new("FallbackImages");
            let drawn = self.segment(id, "zfallbackimagegeneration");
            let drawn =
                drawn.map(|one| (images.join(&own).join(one).join("FallbackImage.png"), "png"));
            let flat = ["jpg", "png"].map(|kind| (images.join(format!("{own}.{kind}")), kind));
            let mut candidates = drawn.into_iter().chain(flat);
            candidates.find_map(|(at, kind)| Some((format!("Drawing.{kind}"), self.on_disk(&at)?)))
        }
        fn page(&self, id: &str) -> Option<File> {
            let own = segment(id)?;
            let width: f64 = self.column(id, "zsizewidth")?;
            let height: f64 = self.column(id, "zsizeheight")?;
            let preview = format!("Previews/{own}-1-{width}x{height}-0.jpeg");
            Some(("Scan Page.jpg".to_string(), self.on_disk(Path::new(&preview))?))
        }
        fn marked_scan(&self, id: &str) -> Option<File> {
            let own = Path::new("FallbackPDFs").join(segment(id)?);
            let generation = self.segment(id, "zfallbackpdfgeneration").unwrap_or_default();
            let at = self.on_disk(&own.join(generation).join("FallbackPDF.pdf"))?;
            Some(("Scan.pdf".to_string(), at))
        }
    }
    impl Parts for Found<'_> {
        fn attachment(&mut self, id: &str, uti: &str) -> Option<String> {
            let drawn = match uti {
                INTERNAL => return self.link(id).or_else(|| self.words(id)),
                _ if uti.starts_with(INLINE) => return self.words(id),
                CARD => return self.card(id),
                TABLE => {
                    let table = self.table(id);
                    self.read.tables += u32::from(table.is_none());
                    return table;
                }
                "com.apple.paper" | "com.apple.drawing" | "com.apple.drawing.2" => {
                    self.kept(id, |found| found.drawing(id))
                }
                SCAN => self.scan(id),
                MARKED_SCAN => self.kept(id, |found| found.marked_scan(id)),
                _ => return self.kept(id, |found| found.file(id)),
            };
            self.read.drawn += u32::from(drawn.is_none());
            drawn
        }
    }
    fn shown(path: &str) -> String {
        let name = path.rsplit('/').next().unwrap_or(path);
        let extension = name.rsplit('.').next().unwrap_or("").to_lowercase();
        if PICTURES.contains(&extension.as_str()) {
            return format!("![]({})", target(path));
        }
        format!("[{}]({})", label(name), target(path))
    }
    fn label(words: &str) -> String {
        let mut out = String::with_capacity(words.len());
        let mut chars = words.chars().peekable();
        while let Some(one) = chars.next() {
            let tag = one == '<' && apple_text::opens_tag(chars.peek().copied());
            if tag || matches!(one, '\\' | '[' | ']') {
                out.push('\\');
            }
            out.push(if matches!(one, '\n' | '\r') { ' ' } else { one });
        }
        out
    }
    fn target(path: &str) -> String {
        let mut out = String::with_capacity(path.len());
        for one in path.chars() {
            match one {
                '%' | ' ' | '(' | ')' | '#' | ':' | '<' | '>' => {
                    let _ = write!(out, "%{:02X}", u32::from(one));
                }
                '\n' | '\r' => {}
                _ => out.push(one),
            }
        }
        out
    }
    const FORBIDDEN: [char; 9] = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
    fn segment(name: &str) -> Option<String> {
        let last = name.rsplit(['/', '\\']).next()?;
        let said = last.replace(|one: char| FORBIDDEN.contains(&one) || one.is_control(), " ");
        let said = said.trim().trim_matches('.').trim();
        (!said.is_empty()).then(|| said.to_string())
    }
    #[cfg(test)]
    mod tests {
        use super::{read_from, segment};

        #[test]
        fn a_name_in_the_store_is_a_name_and_not_a_path() {
            for (name, kept) in [
                ("photo.png", "photo.png"),
                ("Some paper (2).pdf", "Some paper (2).pdf"),
                ("../../../.ssh/authorized_keys", "authorized_keys"),
                (r"..\..\Windows\win.ini", "win.ini"),
                ("/etc/passwd", "passwd"),
                (r"C:\Windows\win.ini", "win.ini"),
                ("C:/Windows/win.ini", "win.ini"),
                ("a\nb.png", "a b.png"),
            ] {
                assert_eq!(segment(name).as_deref(), Some(kept));
            }
            for name in ["..", "...", "/", ""] {
                assert_eq!(segment(name), None);
            }
        }
        #[test]
        fn a_link_to_a_note_holds_whatever_its_title_says() {
            assert_eq!(
                super::target("Work/Re: lunch (draft) #2 100%"),
                "Work/Re%3A%20lunch%20%28draft%29%20%232%20100%25"
            );
            assert_eq!(super::label("[Draft] plan ]"), "\\[Draft\\] plan \\]");
            assert_eq!(super::label("a < b <i>"), "a < b \\<i>");
        }
        fn store(columns: &[(&str, &str)]) -> rusqlite::Connection {
            let db = rusqlite::Connection::open_in_memory().expect("a database");
            db.execute_batch(
                "CREATE TABLE ziccloudsyncingobject \
                 (zidentifier TEXT, zalttext TEXT, zurlstring TEXT, ztitle TEXT, \
                 zmergeabledata1 BLOB)",
            )
            .expect("a table");
            db.execute("INSERT INTO ziccloudsyncingobject (zidentifier) VALUES ('A')", [])
                .expect("a row");
            for (name, value) in columns {
                db.execute(&format!("UPDATE ziccloudsyncingobject SET {name} = ?1"), [value])
                    .expect("a column");
            }
            db
        }
        fn attachment(db: &rusqlite::Connection, uti: &str) -> Option<String> {
            use crate::apple_text::Parts;
            use std::path::Path;

            super::Found::new(db, Path::new(""), Vec::new()).attachment("A", uti)
        }
        #[test]
        fn a_cards_title_is_words_and_not_markup() {
            let db = store(&[
                ("zurlstring", "https://x.test/a"),
                ("ztitle", "Fine <img src=x onerror=alert(1)>"),
            ]);
            assert_eq!(
                attachment(&db, super::CARD).as_deref(),
                Some("[Fine \\<img src=x onerror=alert(1)>](https://x.test/a)")
            );
            let db = store(&[("zurlstring", "https://x.test/a) <b>"), ("ztitle", "\\<img src=x>")]);
            assert_eq!(
                attachment(&db, super::CARD).as_deref(),
                Some("[\\\\\\<img src=x>](<https://x.test/a) %3Cb%3E>)")
            );
        }
        #[test]
        fn words_kept_on_an_attachment_are_not_markup() {
            let db = store(&[("zalttext", "#plans <img src=x onerror=alert(1)> \\</b>")]);
            assert_eq!(
                attachment(&db, "com.apple.notes.inlinetextattachment.hashtag").as_deref(),
                Some("#plans \\<img src=x onerror=alert(1)> \\\\\\</b>")
            );
        }
        #[test]
        fn a_table_that_holds_itself_is_read_once() {
            let db = store(&[]);
            let table = crate::apple_text::tests::a_table_that_holds("A");
            db.execute("UPDATE ziccloudsyncingobject SET zmergeabledata1 = ?1", [table])
                .expect("a table");
            assert_eq!(attachment(&db, super::TABLE).as_deref(), Some("\n\n|  |\n| --- |\n\n"));
        }
        fn fixture() -> std::path::PathBuf {
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/apple-notes")
        }
        #[test]
        fn every_note_arrives_under_the_folder_it_sat_in() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let paths: Vec<&str> = read.notes.iter().map(|note| note.path.as_str()).collect();
            assert!(paths.contains(&"Groceries.md"), "{paths:?}");
            assert!(paths.contains(&"Work/Ideas.md"), "{paths:?}");
            assert!(paths.contains(&"Work/Deeper/Nested.md"), "{paths:?}");
        }
        #[test]
        fn a_note_carries_its_words_its_title_and_its_day() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Groceries.md");
            assert_eq!(note.title, "Groceries");
            assert!(note.text.starts_with("# Groceries"), "{}", note.text);
            assert!(note.text.contains("- [x] Milk"), "{}", note.text);
            assert_eq!(note.created, 1_788_480_000);
        }
        #[test]
        fn a_locked_note_is_counted_and_the_bin_stays_the_bin() {
            let read = read_from(&fixture()).expect("the fixture reads");
            assert_eq!(read.locked, 1);
            assert_eq!(read.binned, 1);
            assert!(!read.notes.iter().any(|note| note.path.contains("Locked")));
        }
        #[test]
        fn an_attachment_arrives_beside_the_notes_and_the_note_shows_it() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Work/Ideas.md");
            assert!(note.text.contains("![](assets/photo.png)"), "{}", note.text);
            let photos: Vec<_> =
                read.media.iter().filter(|one| one.path == "assets/photo.png").collect();
            let [photo] = photos[..] else { panic!("{photos:?}") };
            let bytes = crate::obsidian_vaults::bytes_in(&fixture(), &photo.at).expect("a photo");
            assert!(!bytes.is_empty());
        }
        #[test]
        fn a_link_to_another_note_points_at_where_that_note_went() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Work/Ideas.md");
            assert!(note.text.contains("[Groceries](Groceries.md)"), "{}", note.text);
        }
        #[test]
        fn words_kept_on_an_attachment_come_over_as_words() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Work/Sums.md");
            assert!(note.text.contains("2 + 2 = 4"), "{}", note.text);
            assert!(note.text.contains("See Locked"), "{}", note.text);
        }
        fn note<'a>(read: &'a super::Read, path: &str) -> &'a super::Note {
            read.notes.iter().find(|note| note.path == path).expect(path)
        }
        #[test]
        fn a_table_arrives_as_a_markdown_table() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Work/Plans.md");
            assert!(
                note.text
                    .contains("Table\n\n| How much | Item |\n| --- | --- |\n| 2 litres | Milk |"),
                "{}",
                note.text
            );
            assert_eq!(read.tables, 0);
        }
        #[test]
        fn sketches_and_scans_arrive_as_the_pictures_notes_drew() {
            let read = read_from(&fixture()).expect("the fixture reads");
            let note = note(&read, "Work/Plans.md");
            for shown in [
                "![](assets/Drawing.png)",
                "![](assets/Scan%20Page.jpg)",
                "![](assets/page-two.png)",
                "[Scan.pdf](assets/Scan.pdf)",
            ] {
                assert!(note.text.contains(shown), "{shown} in {}", note.text);
            }
            let written: Vec<&str> = read.media.iter().map(|one| one.path.as_str()).collect();
            for path in [
                "assets/Drawing.png",
                "assets/Scan Page.jpg",
                "assets/page-two.png",
                "assets/Scan.pdf",
            ] {
                assert!(written.contains(&path), "{path} in {written:?}");
            }
        }
        #[test]
        fn a_sketch_with_no_picture_on_this_mac_is_counted() {
            let read = read_from(&fixture()).expect("the fixture reads");
            assert_eq!(read.drawn, 1);
            assert!(note(&read, "Work/Plans.md").text.contains("Lost"));
        }
        #[test]
        fn a_folder_with_no_database_in_it_says_so_rather_than_failing() {
            let empty = tempfile::tempdir().expect("a folder");
            assert_eq!(read_from(empty.path()).unwrap_err(), super::NO_DATABASE);
        }
        #[test]
        fn a_folder_that_is_not_there_reads_as_a_refusal() {
            let missing = fixture().join("nowhere");
            assert_eq!(read_from(&missing).unwrap_err(), super::NO_ACCESS);
        }
    }
}
