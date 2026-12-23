pub mod policy;
pub mod profiles;
pub mod sequence;
pub mod switches;

pub use policy::{
    allowed, app_host, becomes, from_a_site, internal, local_page, tab_may_open, Becomes,
};
pub use profiles::{StoreName, APP_PROFILE, LONGEST_STORE_NAME, ROOT, STORE_PROFILE};
pub use sequence::handed_out;
pub use switches::{debug_port, from_run, switches, DISABLED_FEATURES, ENABLED_FEATURES};
pub use url::Url;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct NativeWindow(pub u64);
impl NativeWindow {
    #[must_use]
    pub fn as_x11(self) -> Option<u32> {
        u32::try_from(self.0).ok().filter(|id| *id != 0)
    }
}
