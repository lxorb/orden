use std::{ffi::c_int, ptr};

use cef::{CefString, CefStringList, CefStringMultimap, sys};

struct Text(sys::cef_string_t);
impl Drop for Text {
  fn drop(&mut self) {
    unsafe { sys::cef_string_utf16_clear(&raw mut self.0) }
  }
}
struct List(sys::cef_string_list_t);
impl Drop for List {
  fn drop(&mut self) {
    unsafe { sys::cef_string_list_free(self.0) }
  }
}
struct Pairs(sys::cef_string_multimap_t);
impl Drop for Pairs {
  fn drop(&mut self) {
    unsafe { sys::cef_string_multimap_free(self.0) }
  }
}

fn text(fill: impl FnOnce(*mut sys::cef_string_t) -> c_int) -> Option<String> {
  let mut text = Text(sys::cef_string_t { str_: ptr::null_mut(), length: 0, dtor: None });
  (fill(&raw mut text.0) != 0).then(|| CefString::from(&raw const text.0).to_string())
}

pub(crate) fn list<T>(fill: impl FnOnce(&mut CefStringList) -> T) -> Vec<String> {
  let list = List(unsafe { sys::cef_string_list_alloc() });
  fill(&mut CefStringList::from(list.0));
  (0..unsafe { sys::cef_string_list_size(list.0) })
    .filter_map(|at| text(|to| unsafe { sys::cef_string_list_value(list.0, at, to) }))
    .collect()
}

pub(crate) fn pairs<T>(fill: impl FnOnce(&mut CefStringMultimap) -> T) -> Vec<(String, String)> {
  let pairs = Pairs(unsafe { sys::cef_string_multimap_alloc() });
  fill(&mut CefStringMultimap::from(pairs.0));
  (0..unsafe { sys::cef_string_multimap_size(pairs.0) })
    .filter_map(|at| {
      let name = text(|to| unsafe { sys::cef_string_multimap_key(pairs.0, at, to) })?;
      Some((name, text(|to| unsafe { sys::cef_string_multimap_value(pairs.0, at, to) })?))
    })
    .collect()
}

pub(crate) fn one(name: &str, take: impl FnOnce(&mut CefStringList)) {
  let list = List(unsafe { sys::cef_string_list_alloc() });
  let mut lent = CefStringList::from(list.0);
  lent.append(name);
  take(&mut lent);
}

#[cfg(all(test, target_os = "linux", target_env = "gnu"))]
mod tests {
  use super::*;

  fn read() {
    let long = "caf\u{e9} ".repeat(400);
    let headers = [("x-one", "1"), ("x-two", &long), ("x-one", "2"), ("x-none", "")];
    let read = pairs(|map| headers.iter().all(|(name, value)| map.append(name, value)));
    assert_eq!(read, headers.map(|(name, value)| (name.to_owned(), value.to_owned())));
    let names = ["/tmp/a", &long, ""];
    assert_eq!(list(|list| names.iter().all(|one| list.append(one))), names);
    one(&long, |lent| {
      let lent = lent.into();
      assert_eq!(text(|to| unsafe { sys::cef_string_list_value(lent, 0, to) }), Some(long.clone()));
    });
  }

  #[test]
  fn what_the_engine_hands_over_is_given_back() {
    const ALONE: &str = "ORDEN_GIVEN_ALONE";
    if std::env::var_os(ALONE).is_some() {
      let in_use = || unsafe { libc::mallinfo2() }.uordblks;
      read();
      let before = in_use();
      for _ in 0..1000 {
        read();
      }
      let held = in_use().saturating_sub(before);
      assert!(held < 1000, "a thousand reads keep {held} bytes");
    } else {
      let name = "cef_impl::given::tests::what_the_engine_hands_over_is_given_back";
      let done = std::process::Command::new(std::env::current_exe().expect("this program"))
        .args(["--exact", name, "--test-threads=1", "--nocapture"])
        .envs([(ALONE, "1"), ("MALLOC_PERTURB_", "165")])
        .output()
        .expect("a run of its own");
      let said = [done.stdout, done.stderr].map(|one| String::from_utf8_lossy(&one).into_owned());
      assert!(done.status.success() && said[0].contains("1 passed"), "{}", said.concat());
    }
  }
}
