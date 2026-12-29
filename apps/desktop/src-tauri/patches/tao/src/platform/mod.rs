// Copyright 2014-2021 The winit contributors
// Copyright 2021-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0

//! Contains traits with platform-specific methods in them.
//!
//! Only the module of the platform that is built is there: `android` or `ios`,
//! and `run_return`.

pub mod android;
pub mod ios;
pub mod run_return;
