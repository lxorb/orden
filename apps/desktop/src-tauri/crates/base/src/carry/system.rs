use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::path::Path;

pub(super) fn unsupported(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::Unsupported)
        || error.raw_os_error().is_some_and(|code| UNSUPPORTED.contains(&code))
}
#[cfg(target_os = "linux")]
const UNSUPPORTED: [i32; 2] = [libc::EINVAL, libc::ENOSYS];
#[cfg(any(target_os = "macos", target_os = "ios"))]
const UNSUPPORTED: [i32; 2] = [libc::EINVAL, libc::ENOTSUP];
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "ios")))]
const UNSUPPORTED: [i32; 0] = [];
pub(super) fn disk_failed(error: &io::Error) -> bool {
    error.raw_os_error().is_some_and(|code| DISK_FAILED.contains(&code))
}
#[cfg(unix)]
const DISK_FAILED: &[i32] = &[
    libc::EIO,
    libc::ENOSPC,
    libc::EDQUOT,
    libc::EROFS,
    libc::ENXIO,
    libc::ENODEV,
    libc::ESTALE,
    #[cfg(any(target_os = "linux", target_os = "android"))]
    libc::EUCLEAN,
];
#[cfg(windows)]
const DISK_FAILED: &[i32] = {
    use windows::Win32::Foundation::{
        ERROR_CRC, ERROR_DEVICE_HARDWARE_ERROR, ERROR_DEVICE_NOT_CONNECTED, ERROR_DEV_NOT_EXIST,
        ERROR_DISK_CORRUPT, ERROR_DISK_FULL, ERROR_DISK_OPERATION_FAILED,
        ERROR_DISK_QUOTA_EXCEEDED, ERROR_FILE_CORRUPT, ERROR_FILE_INVALID, ERROR_HANDLE_DISK_FULL,
        ERROR_IO_DEVICE, ERROR_NETNAME_DELETED, ERROR_NOT_READY, ERROR_NO_MEDIA_IN_DRIVE,
        ERROR_NO_SUCH_DEVICE, ERROR_UNEXP_NET_ERR, ERROR_WRITE_FAULT, ERROR_WRITE_PROTECT,
    };
    &[
        ERROR_WRITE_PROTECT.0.cast_signed(),
        ERROR_NOT_READY.0.cast_signed(),
        ERROR_CRC.0.cast_signed(),
        ERROR_WRITE_FAULT.0.cast_signed(),
        ERROR_HANDLE_DISK_FULL.0.cast_signed(),
        ERROR_DEV_NOT_EXIST.0.cast_signed(),
        ERROR_UNEXP_NET_ERR.0.cast_signed(),
        ERROR_NO_SUCH_DEVICE.0.cast_signed(),
        ERROR_DEVICE_HARDWARE_ERROR.0.cast_signed(),
        ERROR_NETNAME_DELETED.0.cast_signed(),
        ERROR_DISK_FULL.0.cast_signed(),
        ERROR_FILE_INVALID.0.cast_signed(),
        ERROR_NO_MEDIA_IN_DRIVE.0.cast_signed(),
        ERROR_IO_DEVICE.0.cast_signed(),
        ERROR_DISK_OPERATION_FAILED.0.cast_signed(),
        ERROR_DEVICE_NOT_CONNECTED.0.cast_signed(),
        ERROR_DISK_QUOTA_EXCEEDED.0.cast_signed(),
        ERROR_FILE_CORRUPT.0.cast_signed(),
        ERROR_DISK_CORRUPT.0.cast_signed(),
    ]
};
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "ios"))]
fn c_path(path: &Path) -> io::Result<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt as _;

    Ok(std::ffi::CString::new(path.as_os_str().as_bytes())?)
}
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "ios"))]
pub(super) fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    #[cfg(target_os = "linux")]
    let done = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    #[cfg(not(target_os = "linux"))]
    let done = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    if done == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}
#[cfg(windows)]
fn of_any_length(path: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt as _;
    use std::path::{Component, Prefix};

    let whole = std::path::absolute(path)?;
    let (start, skipped) = match whole.components().next() {
        Some(Component::Prefix(drive)) => match drive.kind() {
            Prefix::Disk(_) => (r"\\?\", 0),
            Prefix::UNC(..) => (r"\\?\UNC", 1),
            _ => ("", 0),
        },
        _ => ("", 0),
    };
    let rest = whole.as_os_str().encode_wide().skip(skipped);
    Ok(start.encode_utf16().chain(rest).chain([0]).collect())
}
#[cfg(windows)]
pub(super) fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

    let (from, to) = (of_any_length(from)?, of_any_length(to)?);
    let done =
        unsafe { MoveFileExW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr()), MOVE_FILE_FLAGS(0)) };
    done.map_err(|error| of_windows(&error))
}
#[cfg(windows)]
fn of_windows(error: &windows::core::Error) -> io::Error {
    let code = error.code().0;
    if code.cast_unsigned() & 0xFFFF_0000 == 0x8007_0000 {
        io::Error::from_raw_os_error(code & 0xFFFF)
    } else {
        io::Error::other(error.clone())
    }
}
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "ios", windows)))]
pub(super) fn renamed_unless_taken(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}
pub(super) type Beside = BTreeMap<OsString, u64>;
const OF_THE_USER: bool = true;
const OF_PROGRAMS: bool = false;
const FIRST_THAT_FITS: [(&str, bool); 17] = [
    ("security.", OF_PROGRAMS),
    ("system.", OF_PROGRAMS),
    ("trusted.", OF_PROGRAMS),
    ("user.xdg.origin.", OF_PROGRAMS),
    ("user.xdg.referrer.", OF_PROGRAMS),
    ("user.com.dropbox.", OF_PROGRAMS),
    ("com.dropbox.", OF_PROGRAMS),
    (":com.dropbox.", OF_PROGRAMS),
    (":Zone.Identifier:", OF_PROGRAMS),
    (":SmartScreen:", OF_PROGRAMS),
    ("com.apple.metadata:kMDItemWhereFroms", OF_PROGRAMS),
    ("com.apple.metadata:kMDItemDownloadedDate", OF_PROGRAMS),
    ("com.apple.metadata:", OF_THE_USER),
    ("com.apple.FinderInfo", OF_THE_USER),
    ("com.apple.ResourceFork", OF_THE_USER),
    ("com.apple.icon.folder", OF_THE_USER),
    ("com.apple.", OF_PROGRAMS),
];
fn is_of_the_user(name: &OsStr) -> bool {
    let name = name.to_string_lossy();
    FIRST_THAT_FITS
        .iter()
        .find(|(start, _)| name.starts_with(start))
        .map_or(OF_THE_USER, |(_, whose)| *whose)
}
#[cfg(unix)]
fn shut_name(at: &Path, error: &io::Error) -> Option<std::path::PathBuf> {
    use std::os::unix::ffi::OsStrExt as _;

    if !cfg!(target_vendor = "apple") || error.raw_os_error() != Some(libc::EPERM) {
        return None;
    }
    let owner = at.file_name()?.as_bytes().strip_prefix(b"._")?;
    Some(at.with_file_name(std::ffi::OsStr::from_bytes(owner)))
}
#[cfg(unix)]
pub(super) fn holds_what_is_beside(at: &Path) -> bool {
    use std::io::Read as _;

    const APPLE_DOUBLE: [u8; 4] = [0, 5, 0x16, 7];
    let Some(owner) = xattr::list(at).err().and_then(|error| shut_name(at, &error)) else {
        return false;
    };
    let mut start = [0; 4];
    fs::symlink_metadata(owner).is_ok()
        && crate::paths::opened_file(at).and_then(|mut open| open.read_exact(&mut start)).is_ok()
        && start == APPLE_DOUBLE
}
#[cfg(windows)]
pub(super) fn holds_what_is_beside(_: &Path) -> bool {
    false
}
#[cfg(unix)]
pub(super) fn beside(at: &Path) -> io::Result<Beside> {
    let names = match xattr::list(at) {
        Ok(names) => names,
        Err(error)
            if unsupported(&error)
                || error.raw_os_error() == Some(libc::ENOTSUP)
                || shut_name(at, &error).is_some() =>
        {
            return Ok(Beside::new());
        }
        Err(error) => return Err(error),
    };
    let mut all = Beside::new();
    for name in names.filter(|name| is_of_the_user(name)) {
        if let Some(value) = xattr::get(at, &name)? {
            all.insert(name, value.len() as u64);
        }
    }
    Ok(all)
}
#[cfg(unix)]
pub(super) fn beside_copied(source: &Path, target: &Path) {
    for name in xattr::list(source).into_iter().flatten() {
        if let Ok(Some(value)) = xattr::get(source, &name) {
            let _ = xattr::set(target, &name, &value);
        }
    }
}
#[cfg(windows)]
pub(super) fn beside(at: &Path) -> io::Result<Beside> {
    use std::os::windows::ffi::OsStringExt as _;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{
        ERROR_HANDLE_EOF, ERROR_INVALID_FUNCTION, ERROR_INVALID_PARAMETER, ERROR_NOT_SUPPORTED,
    };
    use windows::Win32::Storage::FileSystem::{
        FindClose, FindFirstStreamW, FindNextStreamW, FindStreamInfoStandard,
        WIN32_FIND_STREAM_DATA,
    };

    let none = [
        ERROR_HANDLE_EOF.to_hresult(),
        ERROR_INVALID_FUNCTION.to_hresult(),
        ERROR_INVALID_PARAMETER.to_hresult(),
        ERROR_NOT_SUPPORTED.to_hresult(),
    ];
    let path = of_any_length(at)?;
    let mut one = WIN32_FIND_STREAM_DATA::default();
    let mut all = Beside::new();
    let into = std::ptr::from_mut(&mut one).cast();
    let found = unsafe { FindFirstStreamW(PCWSTR(path.as_ptr()), FindStreamInfoStandard, into, 0) };
    let streams = match found {
        Ok(streams) => streams,
        Err(error) if none.contains(&error.code()) => return Ok(all),
        Err(error) => return Err(of_windows(&error)),
    };
    let ended = loop {
        let named = one.cStreamName.iter().take_while(|&&unit| unit != 0).copied();
        let name = OsString::from_wide(&named.collect::<Vec<_>>());
        if name != "::$DATA" && is_of_the_user(&name) {
            all.insert(name, one.StreamSize.cast_unsigned());
        }
        let into = std::ptr::from_mut(&mut one).cast();
        if let Err(error) = unsafe { FindNextStreamW(streams, into) } {
            break error;
        }
    };
    let _ = unsafe { FindClose(streams) };
    if ended.code() == ERROR_HANDLE_EOF.to_hresult() {
        Ok(all)
    } else {
        Err(of_windows(&ended))
    }
}
#[cfg(not(any(windows, target_vendor = "apple")))]
pub(super) fn carried(
    source: &Path,
    target: &Path,
    so_far: &mut dyn FnMut(u64) -> bool,
) -> io::Result<()> {
    use std::io::Read as _;
    use std::os::unix::fs::OpenOptionsExt as _;

    const PIECE: u64 = 1024 * 1024;
    let mut from = crate::paths::opened_file(source)?;
    let mut to =
        crate::carry::raw::opening().write(true).create_new(true).mode(0o600).open(target)?;
    let mut done = 0;
    loop {
        let more = io::copy(&mut (&mut from).take(PIECE), &mut to)?;
        if more == 0 {
            beside_copied(&fs::canonicalize(source)?, target);
            return Ok(());
        }
        done += more;
        if !so_far(done) {
            return Err(io::ErrorKind::Interrupted.into());
        }
    }
}
#[cfg(target_vendor = "apple")]
pub(super) fn carried(
    source: &Path,
    target: &Path,
    so_far: &mut dyn FnMut(u64) -> bool,
) -> io::Result<()> {
    use std::ffi::{c_char, c_int, c_void};

    struct Told<'a> {
        so_far: &'a mut dyn FnMut(u64) -> bool,
        error: Option<io::Error>,
    }
    extern "C" fn told(
        what: c_int,
        stage: c_int,
        copying: libc::copyfile_state_t,
        _: *const c_char,
        _: *const c_char,
        held: *mut c_void,
    ) -> c_int {
        let held = unsafe { &mut *held.cast::<Told>() };
        if what != libc::COPYFILE_COPY_DATA {
            return libc::COPYFILE_CONTINUE;
        }
        if stage == libc::COPYFILE_ERR {
            held.error = Some(io::Error::last_os_error());
            return libc::COPYFILE_QUIT;
        }
        let mut done: libc::off_t = 0;
        let into = std::ptr::from_mut(&mut done).cast();
        unsafe {
            libc::copyfile_state_get(copying, libc::COPYFILE_STATE_COPIED.cast_unsigned(), into)
        };
        if (held.so_far)(done.cast_unsigned()) {
            libc::COPYFILE_CONTINUE
        } else {
            libc::COPYFILE_QUIT
        }
    }
    let (from, to) = (c_path(&fs::canonicalize(source)?)?, c_path(target)?);
    let mut held = Told { so_far, error: None };
    let done = unsafe {
        let state = libc::copyfile_state_alloc();
        let telling = (told as *const ()).cast();
        let holding = std::ptr::from_mut(&mut held).cast_const().cast();
        libc::copyfile_state_set(state, libc::COPYFILE_STATE_STATUS_CB.cast_unsigned(), telling);
        libc::copyfile_state_set(state, libc::COPYFILE_STATE_STATUS_CTX.cast_unsigned(), holding);
        let done = libc::copyfile(from.as_ptr(), to.as_ptr(), state, libc::COPYFILE_CLONE);
        let error = (done != 0).then(io::Error::last_os_error);
        libc::copyfile_state_free(state);
        error
    };
    if let Some(error) = done {
        return Err(held.error.unwrap_or(error));
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt as _;

        let flags = fs::symlink_metadata(target)?.st_flags();
        if flags & libc::UF_IMMUTABLE != 0 {
            unsafe { libc::chflags(to.as_ptr(), flags & !libc::UF_IMMUTABLE) };
        }
    }
    Ok(())
}
#[cfg(windows)]
pub(super) fn carried(
    source: &Path,
    target: &Path,
    mut so_far: &mut dyn FnMut(u64) -> bool,
) -> io::Result<()> {
    use std::ffi::c_void;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{CopyFileExW, LPPROGRESS_ROUTINE_CALLBACK_REASON};
    use windows::Win32::System::WindowsProgramming::{
        COPY_FILE_ALLOW_DECRYPTED_DESTINATION, COPY_FILE_FAIL_IF_EXISTS, PROGRESS_CANCEL,
        PROGRESS_CONTINUE,
    };

    unsafe extern "system" fn told(
        _: i64,
        done: i64,
        _: i64,
        _: i64,
        _: u32,
        _: LPPROGRESS_ROUTINE_CALLBACK_REASON,
        _: HANDLE,
        _: HANDLE,
        held: *const c_void,
    ) -> u32 {
        let so_far = unsafe { &mut *held.cast_mut().cast::<&mut dyn FnMut(u64) -> bool>() };
        if so_far(done.cast_unsigned()) {
            PROGRESS_CONTINUE
        } else {
            PROGRESS_CANCEL
        }
    }
    let (from, to) = (of_any_length(source)?, of_any_length(target)?);
    let held = std::ptr::from_mut(&mut so_far).cast_const().cast();
    let done = unsafe {
        CopyFileExW(
            PCWSTR(from.as_ptr()),
            PCWSTR(to.as_ptr()),
            Some(told),
            Some(held),
            None,
            COPY_FILE_FAIL_IF_EXISTS | COPY_FILE_ALLOW_DECRYPTED_DESTINATION,
        )
    };
    done.map_err(|error| of_windows(&error))
}
#[cfg(not(windows))]
pub(super) fn folder_like(_: &Path, target: &Path) -> io::Result<()> {
    fs::create_dir(target)
}
#[cfg(windows)]
pub(super) fn folder_like(source: &Path, target: &Path) -> io::Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::CreateDirectoryExW;

    let (from, to) = (of_any_length(source)?, of_any_length(target)?);
    unsafe { CreateDirectoryExW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr()), None) }
        .or_else(|_| fs::create_dir(target))
}
#[cfg(all(unix, desktop))]
pub fn room_in(folder: &Path) -> io::Result<u64> {
    fn wide(many: impl Into<u64>) -> u64 {
        many.into()
    }
    let folder = c_path(folder)?;
    let mut disk = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    if unsafe { libc::statvfs(folder.as_ptr(), disk.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    let disk = unsafe { disk.assume_init() };
    Ok(wide(disk.f_bavail).saturating_mul(wide(disk.f_frsize)))
}
#[cfg(windows)]
pub fn room_in(folder: &Path) -> io::Result<u64> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let (folder, mut room) = (of_any_length(folder)?, 0);
    unsafe { GetDiskFreeSpaceExW(PCWSTR(folder.as_ptr()), Some(&raw mut room), None, None) }
        .map_err(|error| of_windows(&error))?;
    Ok(room)
}
