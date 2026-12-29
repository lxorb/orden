#![cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod ai_agent;
pub mod ai_cli;
pub mod ai_fetch;
pub mod mcp;
pub mod outside;
