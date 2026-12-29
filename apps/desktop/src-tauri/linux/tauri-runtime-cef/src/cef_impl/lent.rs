use std::sync::{
  Arc, OnceLock,
  atomic::{AtomicUsize, Ordering},
};

use cef::{Client, DictionaryValue};

static OUT: AtomicUsize = AtomicUsize::new(0);
static ALL_BACK: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

pub(crate) struct Lent(());

impl Lent {
  pub(crate) fn new() -> Arc<Self> {
    OUT.fetch_add(1, Ordering::SeqCst);
    Arc::new(Self(()))
  }
}

impl Drop for Lent {
  fn drop(&mut self) {
    if OUT.fetch_sub(1, Ordering::SeqCst) == 1
      && let Some(all_back) = ALL_BACK.get()
    {
      all_back();
    }
  }
}

/// The first thing every callback does that is asked about a new window, whatever it answers.
/// The client and the extra info it may exchange come with a reference of their own. `cef`
/// hands that back with whatever is still there, but the engine takes back only what is new,
/// so what stays is let go of here: the engine keeps its own.
pub fn given_back<'a>(
  client: Option<&'a mut Option<Client>>,
  extra_info: Option<&mut Option<DictionaryValue>>,
) -> Option<&'a mut Option<Client>> {
  if let Some(extra_info) = extra_info {
    *extra_info = None;
  }
  client.map(|client| {
    *client = None;
    client
  })
}

pub(crate) fn on_all_back(told: impl Fn() + Send + Sync + 'static) {
  let _ = ALL_BACK.set(Box::new(told));
}

pub(crate) fn is_all_back() -> bool {
  OUT.load(Ordering::SeqCst) == 0
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn all_is_back_once_the_last_one_who_holds_a_client_lets_go() {
    static TOLD: AtomicUsize = AtomicUsize::new(0);
    on_all_back(|| {
      TOLD.fetch_add(1, Ordering::SeqCst);
    });
    let (page, popup) = (Lent::new(), Lent::new());
    let by_the_engine = page.clone();
    drop((page, popup));
    assert!(!is_all_back() && TOLD.load(Ordering::SeqCst) == 0);
    drop(by_the_engine);
    assert!(is_all_back() && TOLD.load(Ordering::SeqCst) == 1);
  }
}
