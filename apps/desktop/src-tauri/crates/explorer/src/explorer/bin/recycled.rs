use std::path::Path;

use windows::Win32::UI::Shell::{
    COPYENGINE_E_ACCESS_DENIED_SRC, COPYENGINE_E_RECYCLE_BIN_NOT_FOUND,
    COPYENGINE_E_RECYCLE_FORCE_NUKE, COPYENGINE_E_RECYCLE_PATH_TOO_LONG,
    COPYENGINE_E_RECYCLE_SIZE_TOO_BIG, COPYENGINE_E_SHARING_VIOLATION_DEST,
    COPYENGINE_E_SHARING_VIOLATION_SRC,
};

use super::Stays;
use crate::explorer::kinds::shell::Com;

pub fn recycled(path: &Path) -> Result<(), Stays> {
    let Err(code) = Com::moved_to_the_bin(path).map_err(|error| error.code()) else {
        return Ok(());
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
