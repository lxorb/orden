use std::collections::BTreeSet;

use serde_json::Value;

use super::results::{read, rendered as written};

pub const KEPT_OUT_VAR: &str = "ORDEN_MCP_KEPT_OUT";
pub fn kept_out_of(said: &str) -> BTreeSet<String> {
    said.split(',').map(str::trim).filter(|one| !one.is_empty()).map(str::to_owned).collect()
}
pub fn rendered(tool: &str, args: &Value, status: u16, body: &str) -> Value {
    written(tool, args, &read(status, body))
}
