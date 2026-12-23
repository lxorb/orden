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
pub fn root_identity(path: &Path) -> Option<String> {
    std::fs::metadata(path).ok().filter(std::fs::Metadata::is_dir)?;
    identity(path)
}
#[cfg(unix)]
pub fn root_identity(path: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;

    let meta = std::fs::metadata(path).ok().filter(std::fs::Metadata::is_dir)?;
    Some(lasting_of(volume(path, meta.dev()), meta.ino(), born(&meta)))
}
#[cfg(windows)]
pub fn drive_identity(_folder: &Path) -> Option<String> {
    None
}
#[cfg(unix)]
pub fn drive_identity(folder: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;

    let device = |path: &Path| std::fs::metadata(path).ok().map(|meta| meta.dev());
    if device(folder)? == device(folder.parent()?)? {
        return None;
    }
    root_identity(folder)
}
#[cfg(unix)]
const FAT_HAS_NO_BIRTH_BEFORE: u128 = 315_705_600_000_000_000;
#[cfg(unix)]
const FAT_ROOT: u64 = 1;
#[cfg(unix)]
fn lasting_of(volume: Option<String>, inode: u64, born: Option<u128>) -> String {
    let made_up = volume.is_some() && inode == FAT_ROOT;
    match (volume, born.filter(|at| !made_up && *at > FAT_HAS_NO_BIRTH_BEFORE)) {
        (Some(volume), Some(born)) => format!("{volume}:born:{born:x}"),
        (Some(volume), None) => format!("{volume}:{inode:x}"),
        (None, Some(born)) => format!("{inode:x}:born:{born:x}"),
        (None, None) => String::new(),
    }
}
#[cfg(target_os = "linux")]
fn volume(_path: &Path, device: u64) -> Option<String> {
    use std::os::unix::fs::MetadataExt;

    let named = std::fs::read_dir("/dev/disk/by-uuid").into_iter().flatten().flatten();
    let mut on =
        named.filter(|one| std::fs::metadata(one.path()).is_ok_and(|meta| meta.rdev() == device));
    if let Some(disk) = on.next() {
        return disk.file_name().into_string().ok();
    }
    share(&std::fs::read_to_string("/proc/self/mountinfo").ok()?, device)
}
#[cfg(target_os = "linux")]
fn share(mounts: &str, device: u64) -> Option<String> {
    let at = format!("{}:{}", libc::major(device), libc::minor(device));
    let line = mounts.lines().find(|line| line.split(' ').nth(2) == Some(at.as_str()))?;
    let mut mount = line.split_once(" - ")?.1.split(' ');
    let lasting = matches!(mount.next()?, "nfs" | "nfs4" | "cifs" | "smb3");
    lasting.then(|| mount.next().map(str::to_owned))?
}
#[cfg(target_os = "macos")]
fn volume(path: &Path, _device: u64) -> Option<String> {
    use objc2_foundation::{NSArray, NSString, NSURL};

    objc2::rc::autoreleasepool(|_| {
        let key = NSString::from_str("NSURLVolumeUUIDStringKey");
        let url = NSURL::from_directory_path(path)?;
        let said = url.resourceValuesForKeys_error(&NSArray::from_slice(&[&*key])).ok()?;
        said.objectForKey(&key)?.downcast::<NSString>().ok().map(|uuid| uuid.to_string())
    })
}
#[cfg(all(unix, not(any(target_os = "linux", target_os = "macos"))))]
fn volume(_path: &Path, _device: u64) -> Option<String> {
    None
}
#[cfg(unix)]
fn born(meta: &std::fs::Metadata) -> Option<u128> {
    let at = meta.created().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(at.as_nanos())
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

    match born(meta) {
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
    use super::{identity, root_identity};
    use std::fs;

    #[test]
    fn a_root_keeps_its_identity_whatever_happens_in_it_and_one_made_again_has_another() {
        let dir = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).expect("a folder");
        let root = dir.path().join("Vault");
        fs::create_dir(&root).expect("a root");
        let known = root_identity(&root).expect("an identity");
        assert_ne!(known, "", "this disk can be told from another");
        orden_base::paths::put(root.join("Plan.md"), "one").expect("a note");
        fs::remove_file(root.join("Plan.md")).expect("deleted");
        assert_eq!(root_identity(&root).as_ref(), Some(&known));
        let renamed = dir.path().join("Renamed");
        orden_base::carry::replace(&root, &renamed).expect("renamed");
        assert_eq!(root_identity(&root), None, "nothing is there now");
        fs::create_dir(&root).expect("made again");
        assert_ne!(root_identity(&root).as_ref(), Some(&known));
        assert_eq!(root_identity(&renamed), Some(known));
        orden_base::paths::put(dir.path().join("Plan.md"), "one").expect("a note");
        assert_eq!(root_identity(&dir.path().join("Plan.md")), None, "a file is no root");
    }
    #[cfg(unix)]
    #[test]
    fn a_root_is_known_by_its_volume_and_its_birth_and_by_no_device_number() {
        use super::lasting_of;

        let of =
            |volume: Option<&str>, inode, born| lasting_of(volume.map(str::to_owned), inode, born);
        let first_day = |hours: u128| Some((315_532_800 + hours * 3600) * 1_000_000_000);
        let [one, two] = [first_day(24 * 9000), first_day(24 * 9001)];
        assert_ne!(of(Some("a"), 2, one), of(Some("b"), 2, one), "two root inodes");
        assert_eq!(of(Some("a"), 5, one), of(Some("a"), 6, one), "numbered anew");
        assert_ne!(of(Some("a"), 5, one), of(Some("a"), 5, two), "made again");
        assert_ne!(of(Some("a"), 1, Some(0)), of(Some("b"), 1, Some(0)));
        assert_eq!(of(Some("a"), 1, one), of(Some("a"), 1, two), "born at each mount");
        assert_ne!(of(None, 2, one), of(None, 2, two));
        for no_birth in [None, Some(0), first_day(0), first_day(12)] {
            assert_eq!(of(None, 1, no_birth), "", "nothing tells it from another drive");
            assert_eq!(of(Some("a"), 2, no_birth), "a:2");
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn a_volume_here_has_a_name_of_its_own_for_every_folder_on_it() {
        let dir = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).expect("a folder");
        let of = |path: &std::path::Path| super::volume(path, 0);
        let volume = of(dir.path()).expect("the volume the tests run on");
        assert_eq!(volume.len(), 36);
        assert_eq!(of(std::path::Path::new(env!("CARGO_MANIFEST_DIR"))), Some(volume));
        assert_eq!(of(&dir.path().join("nothing")), None);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_network_share_is_known_by_what_it_is_mounted_from() {
        let mounts = "24 30 0:22 / /sys rw - sysfs sysfs rw\n\
            60 30 0:51 / /mnt/nas rw shared:7 - nfs4 nas:/notes rw\n\
            61 30 0:52 / /mnt/smb rw - cifs //nas/notes rw\n\
            62 30 8:17 / /media/stick rw - vfat /dev/sdb1 rw\n\
            63 30 0:53 / /mnt/ssh rw - fuse.sshfs nas:/notes rw\n\
            64 30 0:54 / /mnt/cloud rw - fuse.rclone cloud: rw\n";
        let of = |minor| super::share(mounts, libc::makedev(0, minor));
        assert_eq!(of(51).as_deref(), Some("nas:/notes"));
        assert_eq!(of(52).as_deref(), Some("//nas/notes"));
        assert_eq!(of(53), None, "a program answers for this one, and its name may stay");
        assert_eq!(of(54), None);
        assert_eq!(of(22), None, "no share");
        assert_eq!(of(99), None, "not mounted");
        assert_eq!(super::share(mounts, libc::makedev(8, 17)), None, "any stick may be sdb1");
    }
    #[test]
    fn a_file_keeps_its_identity_through_a_rename_and_an_edit() {
        let dir = tempfile::tempdir().expect("a folder");
        let before = dir.path().join("Plan.md");
        orden_base::paths::put(&before, "one").expect("a note");
        let id = identity(&before).expect("an identity");
        let after = dir.path().join("Renamed.md");
        orden_base::carry::replace(&before, &after).expect("renamed");
        assert_eq!(identity(&after).as_ref(), Some(&id));
        assert_eq!(identity(&before), None, "nothing is there now");
        orden_base::paths::put(&after, "two, written in place").expect("edited");
        assert_eq!(identity(&after).as_ref(), Some(&id));
    }
    #[test]
    fn a_move_to_another_folder_keeps_it_too() {
        let dir = tempfile::tempdir().expect("a folder");
        let before = dir.path().join("Plan.md");
        let deeper = dir.path().join("Projects").join("2026");
        fs::create_dir_all(&deeper).expect("folders");
        orden_base::paths::put(&before, "one").expect("a note");
        let id = identity(&before).expect("an identity");
        let after = deeper.join("Plan.md");
        orden_base::carry::replace(&before, &after).expect("moved");
        assert_eq!(identity(&after), Some(id));
        let folder = identity(&deeper).expect("a folder has one");
        let moved = dir.path().join("Archive");
        orden_base::carry::replace(&dir.path().join("Projects"), &moved).expect("a folder moved");
        assert_eq!(identity(&moved.join("2026")), Some(folder));
    }
    #[test]
    fn a_file_made_again_is_another_file() {
        let dir = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).expect("a folder");
        let path = dir.path().join("Plan.md");
        for _ in 0..200 {
            orden_base::paths::put(&path, "one").expect("a note");
            let first = identity(&path).expect("an identity");
            fs::remove_file(&path).expect("deleted");
            orden_base::paths::put(&path, "one").expect("made again");
            assert_ne!(identity(&path).expect("an identity"), first);
            fs::remove_file(&path).expect("deleted again");
        }
    }
}
