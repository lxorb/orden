use cef::*;

wrap_dialog_handler! {
  pub struct TauriCefDialogHandler {
    label: String,
  }

  impl DialogHandler {
    fn on_file_dialog(
      &self,
      _browser: Option<&mut Browser>,
      _mode: FileDialogMode,
      _title: Option<&CefString>,
      _default_file_path: Option<&CefString>,
      _accept_filters: Option<&mut CefStringList>,
      _accept_extensions: Option<&mut CefStringList>,
      _accept_descriptions: Option<&mut CefStringList>,
      callback: Option<&mut FileDialogCallback>,
    ) -> ::std::os::raw::c_int {
      let Some(callback) = callback else {
        return 0;
      };
      match crate::folder_pick::picked(&self.label) {
        None => return 0,
        Some(Some(folder)) => {
          let mut paths = CefStringList::new();
          paths.append(&folder.to_string_lossy());
          callback.cont(Some(&mut paths));
        }
        Some(None) => callback.cancel(),
      }
      1
    }
  }
}
