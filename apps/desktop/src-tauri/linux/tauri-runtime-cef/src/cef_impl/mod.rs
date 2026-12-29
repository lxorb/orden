// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

pub(crate) mod client;
pub(crate) mod cookie;
pub(crate) mod given;
pub(crate) mod ipc;
pub(crate) mod lent;
pub(crate) mod preferences;
#[cfg(all(target_os = "linux", target_env = "gnu"))]
pub(crate) mod quiet;
pub(crate) mod request_context;
pub(crate) mod request_handler;
