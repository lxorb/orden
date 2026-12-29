use std::collections::BTreeSet;

use serde_json::Value;

use super::results::{rendered as written, Outcome};

pub const KEPT_OUT_VAR: &str = "ORDEN_MCP_KEPT_OUT";
pub fn kept_out_of(said: &str) -> BTreeSet<String> {
    said.split(',').map(str::trim).filter(|one| !one.is_empty()).map(str::to_owned).collect()
}
pub fn rendered(tool: &str, args: &Value, status: u16, body: &str) -> Value {
    let said = serde_json::from_str(body).unwrap_or_else(|_| Value::String(body.to_owned()));
    written(tool, args, &Outcome::from_endpoint(status, &said))
}
