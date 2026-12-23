use std::io::{Cursor, Read as _};
use std::path::{Path, PathBuf};

use orden_base::paths::{made, write_into_draft};
use zip::ZipArchive;

const MOST_BYTES: u64 = 512 * 1024 * 1024;
const MOST_FILES: usize = 50_000;
const SKIPPED: &str = "_metadata";
pub fn unzip(zip: &[u8], into: &Path) -> Result<(), String> {
    const BROKEN: &str = "that extension's archive is broken";
    if zip.windows(4).filter(|at| at == b"PK\x01\x02").count() > MOST_FILES {
        return Err("that extension has too many files".into());
    }
    let mut archive = ZipArchive::new(Cursor::new(zip)).map_err(|_| BROKEN)?;
    made(into)?;
    let mut left = MOST_BYTES;
    for at in 0..archive.len() {
        let file = archive.by_index(at).map_err(|_| BROKEN)?;
        let name = String::from_utf8(file.name_raw().to_vec()).map_err(|_| BROKEN)?;
        let Some(target) = place(&name)?.map(|path| into.join(path)) else {
            continue;
        };
        if name.ends_with('/') {
            made(&target)?;
            continue;
        }
        let mut bytes = Vec::new();
        file.take(left + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| format!("that extension's archive is broken at {name}"))?;
        left = left.checked_sub(bytes.len() as u64).ok_or("that extension is too large")?;
        target.parent().map_or(Ok(()), made)?;
        write_into_draft(&target, &bytes)?;
    }
    Ok(())
}
fn place(name: &str) -> Result<Option<PathBuf>, String> {
    let parts: Vec<&str> = name.trim_end_matches('/').split('/').collect();
    let refused = |part: &&str| {
        part.is_empty()
            || part.ends_with(['.', ' '])
            || part.contains(|one: char| one == '\\' || one == ':' || one.is_control())
    };
    if parts.iter().any(refused) {
        return Err(format!("that extension has a file Orden will not write: {name}"));
    }
    Ok((parts[0] != SKIPPED).then(|| parts.iter().collect()))
}
#[cfg(test)]
pub(super) mod tests {
    use std::io::{Cursor, Write as _};

    use super::{place, unzip};

    pub fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in files {
            out.start_file(name, zip::write::SimpleFileOptions::default()).expect("an entry");
            out.write_all(bytes).expect("packed");
        }
        out.finish().expect("a zip").into_inner()
    }
    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("orden-unzip-{name}-{}", std::process::id()));
        let _ = orden_base::carry::delete(&dir);
        dir
    }
    #[test]
    fn files_and_folders_are_written_and_the_store_s_record_is_not() {
        let dir = scratch("good");
        let bytes = zip(&[
            ("manifest.json", b"{\"name\":\"x\"}"),
            ("js/a.js", b"let a = 1"),
            ("_metadata/verified_contents.json", b"[]"),
        ]);
        unzip(&bytes, &dir).expect("written");
        assert_eq!(
            std::fs::read_to_string(dir.join("js").join("a.js")).expect("there"),
            "let a = 1"
        );
        assert!(!dir.join("_metadata").exists());
        let _ = orden_base::carry::delete(&dir);
    }
    #[test]
    fn a_name_that_climbs_out_is_refused() {
        for bad in [
            "../evil.js",
            "a/../../evil.js",
            "/etc/passwd",
            "C:/x.js",
            "a\\b.js",
            "a//b.js",
            "con.",
            "",
        ] {
            assert!(place(bad).is_err(), "{bad}");
        }
        assert!(place("_locales/en/messages.json").expect("fine").is_some());
        let dir = scratch("climbs");
        assert!(unzip(&zip(&[("../orden-climbed.js", b"let a = 1")]), &dir).is_err());
        assert!(!dir.with_file_name("orden-climbed.js").exists());
        let _ = orden_base::carry::delete(&dir);
    }
    #[test]
    fn a_broken_archive_is_refused_before_anything_is_written() {
        let dir = scratch("bad");
        assert!(unzip(b"not a zip", &dir).is_err());
        let mut bytes = zip(&[("a.js", b"let a = 1")]);
        bytes[40] ^= 0xff;
        assert!(unzip(&bytes, &dir).is_err());
        let _ = orden_base::carry::delete(&dir);
    }
}
