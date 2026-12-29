// Copyright 2014-2021 The winit contributors
// Copyright 2021-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0

#[cfg(target_os = "android")]
#[path = "android/mod.rs"]
mod platform;
#[cfg(target_os = "ios")]
#[path = "ios/mod.rs"]
mod platform;

pub use platform::*;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
compile_error!("Orden's copy of tao holds the code of the phones alone");
