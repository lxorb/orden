use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

#[cfg(unix)]
const NO_SUCH_NAME: [i32; 1] = [libc::ENOENT];
#[cfg(windows)]
const NO_SUCH_NAME: [i32; 2] = {
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND};
    [ERROR_FILE_NOT_FOUND.0.cast_signed(), ERROR_PATH_NOT_FOUND.0.cast_signed()]
};
pub fn says_gone(path: &Path, error: &io::Error) -> bool {
    no_such_name(error) && unlisted(path)
}
pub fn is_gone(path: &Path) -> bool {
    fs::symlink_metadata(path).is_err_and(|error| says_gone(path, &error))
}
pub fn gone_from<'a>(folder: &Path, names: &'a [String]) -> Vec<&'a String> {
    let unfound = |name: &&String| {
        Path::new(name).file_name() == Some(OsStr::new(name))
            && fs::symlink_metadata(folder.join(name)).is_err_and(|error| no_such_name(&error))
    };
    let mut gone: Vec<_> = names.iter().filter(unfound).collect();
    let lowered = |one: io::Result<fs::DirEntry>| Ok(one?.file_name().to_ascii_lowercase());
    match fs::read_dir(folder).and_then(|all| all.map(lowered).collect::<io::Result<HashSet<_>>>())
    {
        Ok(listed) => gone.retain(|name| {
            !listed.contains(OsStr::new(&name.to_ascii_lowercase())) || unlisted(&folder.join(name))
        }),
        Err(error) if says_gone(folder, &error) => {}
        Err(_) => gone.clear(),
    }
    gone
}
pub fn no_such_name(error: &io::Error) -> bool {
    error.raw_os_error().is_some_and(|code| NO_SUCH_NAME.contains(&code))
}
pub fn leads_nowhere(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        ErrorKind::NotFound | ErrorKind::NotADirectory | ErrorKind::InvalidFilename
    )
}
fn unlisted(path: &Path) -> bool {
    let (Some(name), Some(above)) = (path.file_name(), path.parent()) else { return false };
    let another = |one: fs::DirEntry| {
        let listed = one.file_name();
        !listed.eq_ignore_ascii_case(name)
            || (listed != name && fs::symlink_metadata(one.path()).is_ok())
    };
    match fs::read_dir(above) {
        Ok(mut all) => all.all(|one| one.is_ok_and(another)),
        Err(error) => says_gone(above, &error),
    }
}
#[cfg(test)]
mod tests {
    use super::{gone_from, is_gone, says_gone};
    use crate::paths::{if_there, link_to, put};
    use std::fs;
    use std::io;
    #[cfg(windows)]
    use std::path::Path;

    #[test]
    fn a_name_is_gone_only_where_the_folder_that_would_hold_it_was_read_and_does_not_list_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let at = |name: &str| dir.path().join(name);
        put(at("a.md"), "words").expect("a note");
        assert!(!is_gone(&at("a.md")));
        for name in ["b.md", "folder/b.md", "folder/below/b.md"] {
            assert!(is_gone(&at(name)), "{name}");
        }
        for name in ["a.md/b.md", "a.md/folder/b.md", &"x".repeat(300)] {
            assert!(!is_gone(&at(name)), "{name}");
        }
        let names = ["a.md", "b.md", "folder/b.md", "..", "c.md"].map(str::to_owned);
        for (folder, gone) in [("", vec!["b.md", "c.md"]), ("a.md", vec![])] {
            assert_eq!(gone_from(&at(folder), &names), gone, "{folder}");
        }
        assert_eq!(gone_from(&at("folder/below"), &names), ["a.md", "b.md", "c.md"]);
        assert!(if_there(&at("a.md"), fs::read_dir(at("a.md"))).is_err(), "a file for a folder");
        let failed = io::Error::from_raw_os_error(if cfg!(windows) { 1117 } else { 5 });
        assert!(!says_gone(&at("b.md"), &failed));
        let no_such = io::Error::from_raw_os_error(2);
        assert!(!says_gone(&at("a.md"), &no_such), "its folder still lists it");
        assert!(says_gone(&at("A.md"), &no_such), "its folder tells the two apart");
    }
    #[test]
    fn a_link_to_a_drive_that_is_away_says_nothing_of_what_is_there() {
        let dir = tempfile::tempdir().expect("a folder");
        let at = |name: &str| dir.path().join(name);
        fs::create_dir(at("drive")).expect("a drive");
        put(at("drive/kept"), "mine").expect("a kept word");
        link_to(&at("drive"), &at("folder"));
        #[cfg(unix)]
        link_to(&at("drive/kept"), &at("kept"));
        assert!(is_gone(&at("folder/a.md")));
        crate::carry::replace(&at("drive"), &at("away")).expect("the drive went");
        assert!(!is_gone(&at("folder/a.md")));
        assert!(if_there(&at("folder"), fs::read_dir(at("folder"))).is_err());
        #[cfg(unix)]
        assert!(crate::kept::Word::new("kept").read(dir.path()).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn a_share_or_a_drive_that_is_away_never_says_gone() {
        for code in [15, 21, 53, 55, 59, 64, 67, 1231] {
            let dir = tempfile::tempdir().expect("a folder");
            let away = io::Error::from_raw_os_error(code);
            assert!(!says_gone(&dir.path().join("a.md"), &away), "{code}");
        }
        let letter = (b'A'..=b'Z')
            .rev()
            .map(|one| format!("{}:\\", char::from(one)))
            .find(|one| fs::metadata(one).is_err())
            .expect("a letter with no drive");
        let mut codes = Vec::new();
        for root in [letter.as_str(), r"\\localhost\nosuch\", r"\\nosuchhost.invalid\share\"] {
            for name in ["a.md", r"folder\a.md"] {
                let path = Path::new(root).join(name);
                assert!(!is_gone(&path), "{}", path.display());
                let read = fs::read(&path);
                let error = read.as_ref().expect_err("nothing there");
                assert_eq!(error.kind(), io::ErrorKind::NotFound, "{}", path.display());
                codes.push(error.raw_os_error().unwrap_or_default());
                assert!(if_there(&path, read).is_err(), "{}", path.display());
            }
        }
        assert_eq!(codes, [3, 3, 67, 67, 53, 53]);
    }
}
