use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::grants::Scope;

const TABLES: [&str; 2] = [
    include_str!("../../../../src/lib/agent-protocol/src/tools.json"),
    include_str!("../../../../../../packages/contracts/src/todo-tools.json"),
];
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AnsweredBy {
    #[default]
    Crate,
    Window(Option<Scope>),
}
fn window<'de, D: Deserializer<'de>>(scope: D) -> Result<AnsweredBy, D::Error> {
    Option::deserialize(scope).map(AnsweredBy::Window)
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tool {
    #[serde(default)]
    pub name: String,
    #[serde(rename = "scope", default, deserialize_with = "window", skip_serializing)]
    pub by: AnsweredBy,
    pub description: String,
    #[serde(rename = "inputSchema")]
    pub input: Value,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub annotations: Value,
}
fn read(tables: &[&str]) -> serde_json::Result<Vec<Tool>> {
    let mut rows = BTreeMap::<String, Tool>::new();
    for table in tables {
        rows.append(&mut serde_json::from_str(table)?);
    }
    Ok(rows.into_iter().map(|(name, row)| Tool { name, ..row }).collect())
}
pub const OUTSIDE: &str = "mcp__";
pub const OUTSIDE_LIST: &str = "outside_tools";
pub const OUTSIDE_ASK: &str = "outside_ask";
pub fn is_outside(name: &str) -> bool {
    name.starts_with(OUTSIDE)
}
pub fn table() -> &'static [Tool] {
    static READ: OnceLock<Vec<Tool>> = OnceLock::new();
    READ.get_or_init(|| read(&TABLES).unwrap_or_default())
}
pub fn find(name: &str) -> Option<&'static Tool> {
    table().iter().find(|tool| tool.name == name)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::verbs::NAMES;
    use std::collections::BTreeSet;

    #[test]
    fn the_table_reads_whole_and_the_crate_answers_exactly_the_rows_without_a_scope() {
        let rows = read(&TABLES).expect("the tables read");
        let written = TABLES.concat().matches("\"inputSchema\":").count();
        assert_eq!(rows.len(), written, "a name is there twice");
        let own: BTreeSet<&str> = rows
            .iter()
            .filter(|tool| tool.by == AnsweredBy::Crate)
            .map(|tool| tool.name.as_str())
            .collect();
        let verbs: BTreeSet<&str> = NAMES
            .iter()
            .copied()
            .filter(|name| !["agent_pair", "agent_bye"].contains(name))
            .collect();
        assert_eq!(own, verbs);
    }
    #[test]
    fn a_scope_nobody_knows_is_never_read_as_none() {
        let row = |scope: &str| {
            read(&[&format!(r#"{{"x":{{{scope}"description":"","inputSchema":{{}}}}}}"#)])
                .map(|rows| rows[0].by)
                .ok()
        };
        assert_eq!(row(""), Some(AnsweredBy::Crate));
        assert_eq!(row(r#""scope":null,"#), Some(AnsweredBy::Window(None)));
        assert_eq!(row(r#""scope":"tree","#), Some(AnsweredBy::Window(Some(Scope::Tree))));
        assert_eq!(row(r#""scope":"trees","#), None);
        assert_eq!(row(r#""scop":"tree","#), None);
    }
}
