pub mod assets;
#[cfg(desktop)]
pub mod dropped_paths;
#[cfg(desktop)]
pub mod handed_pdfs;
#[cfg(desktop)]
pub mod pandoc;
#[cfg(desktop)]
pub mod pdf;
#[cfg(target_os = "ios")]
pub mod phone_print;
pub mod work_pictures;
