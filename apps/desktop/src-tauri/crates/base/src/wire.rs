use std::marker::PhantomData;

use serde::Serialize;
use tauri::Emitter;

pub struct Wire<T>(&'static str, PhantomData<T>);
impl<T: Serialize> Wire<T> {
    pub const fn new(name: &'static str) -> Self {
        Self(name, PhantomData)
    }
    pub fn tell(
        &self,
        from: &impl Emitter<crate::Engine>,
        window: &str,
        said: &T,
    ) -> tauri::Result<()> {
        from.emit_to(window, self.0, said)
    }
    pub fn tell_all(&self, from: &impl Emitter<crate::Engine>, said: &T) -> tauri::Result<()> {
        from.emit(self.0, said)
    }
}
