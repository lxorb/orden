use std::path::Path;

#[cfg(windows)]
pub fn identity(path: &Path) -> Option<String> {
    use file_id::FileId;

    Some(match file_id::get_file_id(path).ok()? {
        FileId::HighRes { volume_serial_number, file_id } => {
            format!("{volume_serial_number:x}:{file_id:x}")
        }
        FileId::LowRes { volume_serial_number, file_index } => {
            format!("{volume_serial_number:x}:{file_index:x}")
        }
        FileId::Inode { device_id, inode_number } => format!("{device_id:x}:{inode_number:x}"),
    })
}
#[cfg(windows)]
pub fn folder_identity(path: &Path) -> Option<String> {
    identity(path)
}
#[cfg(windows)]
pub fn device(path: &Path) -> Option<String> {
    use file_id::FileId;

    let serial = match file_id::get_file_id(path).ok()? {
        FileId::HighRes { volume_serial_number, .. } => volume_serial_number,
        FileId::LowRes { volume_serial_number, .. } => u64::from(volume_serial_number),
        FileId::Inode { device_id, .. } => device_id,
    };
    Some(format!("{serial:x}"))
}
#[cfg(unix)]
pub fn device(path: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;

    Some(format!("{:x}", std::fs::metadata(path).ok()?.dev()))
}
#[cfg(unix)]
pub fn identity(path: &Path) -> Option<String> {
    identified(path).map(|(id, _)| id)
}
#[cfg(unix)]
pub fn folder_identity(path: &Path) -> Option<String> {
    let (id, whole) = identified(path)?;
    whole.then_some(id)
}
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Held(pub(crate) String);
#[cfg(windows)]
pub fn held(file: &std::fs::File) -> Option<Held> {
    let info = winapi_util::file::information(file).ok()?;
    Some(Held(format!("{:x}:{:x}", info.volume_serial_number(), info.file_index())))
}
#[cfg(unix)]
pub fn held(file: &std::fs::File) -> Option<Held> {
    Some(Held(named(&file.metadata().ok()?)))
}
#[cfg(unix)]
fn named(meta: &std::fs::Metadata) -> String {
    use std::os::unix::fs::MetadataExt;

    let born = meta
        .created()
        .ok()
        .and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|since| since.as_nanos());
    match born {
        Some(born) => format!("{:x}:{:x}:{born:x}", meta.dev(), meta.ino()),
        None => format!("{:x}:{:x}", meta.dev(), meta.ino()),
    }
}
#[cfg(unix)]
fn identified(path: &Path) -> Option<(String, bool)> {
    let id = named(&std::fs::symlink_metadata(path).ok()?);
    #[cfg(target_os = "linux")]
    let (id, whole) = match generation(path) {
        Ok(Some(generation)) => (format!("{id}:{generation:x}"), true),
        Ok(None) => (id, true),
        Err(()) => (id, false),
    };
    #[cfg(not(target_os = "linux"))]
    let whole = true;
    Some((id, whole))
}
#[cfg(target_os = "linux")]
#[allow(unsafe_code)]
fn generation(path: &Path) -> Result<Option<libc::c_int>, ()> {
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::OpenOptionsExt;

    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
        .open(path)
        .map_err(|_| ())?;
    let mut generation: libc::c_int = 0;
    let asked = unsafe { libc::ioctl(file.as_raw_fd(), libc::FS_IOC_GETVERSION, &mut generation) };
    if asked == 0 {
        return Ok(Some(generation));
    }
    let unsupported = matches!(
        std::io::Error::last_os_error().raw_os_error(),
        Some(libc::ENOTTY | libc::EOPNOTSUPP | libc::ENOSYS | libc::EINVAL)
    );
    if unsupported {
        Ok(None)
    } else {
        Err(())
    }
}
#[cfg(test)]
mod tests {
    use super::identity;
    use std::fs;

    #[test]
    fn a_file_keeps_its_identity_through_a_rename_and_an_edit() {
        let dir = tempfile::tempdir().expect("a folder");
        let before = dir.path().join("Plan.md");
        fs::write(&before, "one").expect("a note");
        let id = identity(&before).expect("an identity");
        let after = dir.path().join("Renamed.md");
        fs::rename(&before, &after).expect("renamed");
        assert_eq!(identity(&after).as_ref(), Some(&id));
        assert_eq!(identity(&before), None, "nothing is there now");
        fs::write(&after, "two, written in place").expect("edited");
        assert_eq!(identity(&after).as_ref(), Some(&id));
    }
    #[test]
    fn a_move_to_another_folder_keeps_it_too() {
        let dir = tempfile::tempdir().expect("a folder");
        let before = dir.path().join("Plan.md");
        let deeper = dir.path().join("Projects").join("2026");
        fs::create_dir_all(&deeper).expect("folders");
        fs::write(&before, "one").expect("a note");
        let id = identity(&before).expect("an identity");
        let after = deeper.join("Plan.md");
        fs::rename(&before, &after).expect("moved");
        assert_eq!(identity(&after), Some(id));
        let folder = identity(&deeper).expect("a folder has one");
        let moved = dir.path().join("Archive");
        fs::rename(dir.path().join("Projects"), &moved).expect("a folder moved");
        assert_eq!(identity(&moved.join("2026")), Some(folder));
    }
    #[test]
    fn a_file_made_again_is_another_file() {
        let dir = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).expect("a folder");
        let path = dir.path().join("Plan.md");
        for _ in 0..200 {
            fs::write(&path, "one").expect("a note");
            let first = identity(&path).expect("an identity");
            fs::remove_file(&path).expect("deleted");
            fs::write(&path, "one").expect("made again");
            assert_ne!(identity(&path).expect("an identity"), first);
            fs::remove_file(&path).expect("deleted again");
        }
    }
}
