use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};

use orden_base::Held as _;
use tauri::Url;

static KNOWN: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);
pub fn ours(url: &Url) -> bool {
    url.scheme() == "chrome-extension" && url.host_str().is_some_and(|id| KNOWN.held().contains(id))
}
#[cfg(test)]
pub fn known(id: &str) {
    KNOWN.held().insert(id.to_owned());
}
pub fn replace(ids: impl IntoIterator<Item = String>) {
    *KNOWN.held() = ids.into_iter().collect();
}
