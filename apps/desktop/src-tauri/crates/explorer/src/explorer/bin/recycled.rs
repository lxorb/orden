use std::path::{Path, PathBuf};

use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    BHID_Transfer, IShellItem, ITransferSource, SHCreateItemFromParsingName,
    COPYENGINE_E_ACCESS_DENIED_SRC, COPYENGINE_E_RECYCLE_BIN_NOT_FOUND,
    COPYENGINE_E_RECYCLE_FORCE_NUKE, COPYENGINE_E_RECYCLE_PATH_TOO_LONG,
    COPYENGINE_E_RECYCLE_SIZE_TOO_BIG, COPYENGINE_E_SHARING_VIOLATION_DEST,
    COPYENGINE_E_SHARING_VIOLATION_SRC, SIGDN_FILESYSPATH,
};

use super::Stays;

#[allow(unsafe_code)]
fn moved_to_the_bin(path: &Path) -> windows::core::Result<PathBuf> {
    let _com = orden_system::com::Com::start();
    let named = windows::core::HSTRING::from(orden_base::real::plain(path).as_os_str());
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(&named, None)?;
        let folder: ITransferSource = item.GetParent()?.BindToHandler(None, &BHID_Transfer)?;
        let named = folder.RecycleItem(&item, None, 0)?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let lies = named.to_string();
        CoTaskMemFree(Some(named.0.cast()));
        Ok(PathBuf::from(lies?))
    }
}
pub fn forget(spot: &Path) {
    let name = spot.file_name().unwrap_or_default().to_string_lossy();
    if let Some(rest) = name.strip_prefix("$R") {
        let _ = orden_base::kept::delete_own_file(spot.with_file_name(format!("$I{rest}")));
    }
}
pub fn binned(path: &Path) -> Result<PathBuf, Stays> {
    let code = match moved_to_the_bin(path) {
        Ok(lies) => return Ok(lies),
        Err(error) => error.code(),
    };
    let binless = matches!(
        code,
        COPYENGINE_E_RECYCLE_BIN_NOT_FOUND
            | COPYENGINE_E_RECYCLE_FORCE_NUKE
            | COPYENGINE_E_RECYCLE_PATH_TOO_LONG
            | COPYENGINE_E_RECYCLE_SIZE_TOO_BIG
    );
    let said = match code {
        _ if binless => "the Recycle Bin cannot keep it".to_owned(),
        COPYENGINE_E_SHARING_VIOLATION_SRC | COPYENGINE_E_SHARING_VIOLATION_DEST => {
            "the source is in use by another process".to_owned()
        }
        COPYENGINE_E_ACCESS_DENIED_SRC => "access denied to the source".to_owned(),
        _ => code.message(),
    };
    let why = format!("{}: windows error: {said} ({:#010x})", path.display(), code.0);
    Err(Stays { why, binless })
}
