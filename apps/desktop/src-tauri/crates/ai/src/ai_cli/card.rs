use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::AppHandle;

use super::session::Questions;
use crate::ai_agent::lent;
use orden_agents::approvals::{self, Asking, Call, Said};
use orden_agents::verbs::Category;

pub struct Card {
    app: AppHandle,
    token: String,
    keeps: &'static str,
    open: Mutex<HashMap<String, String>>,
}
impl Card {
    pub fn new(app: &AppHandle, token: &str, keeps: &'static str) -> Self {
        Self { app: app.clone(), token: token.to_owned(), keeps, open: Mutex::default() }
    }
}
impl Questions for Card {
    fn asked(&self, id: &str, request: &Value, answer: Box<dyn FnOnce(Value) + Send>) {
        let Some(grant) = lent(&self.app, &self.token) else {
            return answer(replied(Said::No, request, self.keeps));
        };
        let tool = request["tool_name"].as_str().unwrap_or_default();
        let step = request["tool_use_id"].as_str().map(str::to_owned);
        let key = approvals::key(tool, &[id]);
        let asking = Asking {
            call: Some(Call::new(Some(&json!(tool)), None, step)),
            ..Asking::of(&grant, category(request), summary(request), key)
        };
        let (request, keeps) = (request.clone(), self.keeps);
        let hears = move |said| answer(replied(said, &request, keeps));
        let approval = approvals::ask_for(&self.app, asking, hears);
        self.open.held().insert(id.to_owned(), approval);
    }
    fn taken_back(&self, id: &str) {
        let approval = self.open.held().remove(id);
        if let Some(approval) = approval {
            approvals::taken_back(&self.app, &approval);
        }
    }
    fn over(&self) {
        let open = std::mem::take(&mut *self.open.held());
        for approval in open.values() {
            approvals::taken_back(&self.app, approval);
        }
    }
}
fn category(request: &Value) -> Category {
    let offered = request["permission_suggestions"].as_array();
    if offered.is_some_and(|all| !all.is_empty()) {
        Category::Tools
    } else {
        Category::Terminal
    }
}
fn summary(request: &Value) -> String {
    let said = |name: &str| request["input"][name].as_str();
    let tool = request["tool_name"].as_str().unwrap_or_default();
    let file = || said("file_path").or_else(|| said("notebook_path"));
    let whole = match tool {
        "Bash" | "PowerShell" => said("command").map(|one| format!("Run {one}")),
        "Edit" | "Write" | "NotebookEdit" => file().map(|one| format!("Write {one}")),
        "Read" => file().map(|one| format!("Read {one}")),
        "WebFetch" => said("url").map(|one| format!("Read {one}")),
        _ => tool
            .strip_prefix("mcp__")
            .and_then(|one| one.split_once("__"))
            .map(|(server, tool)| format!("Use {tool} from {server}")),
    };
    whole.unwrap_or_else(|| {
        format!(
            "Use {}",
            request["display_name"].as_str().filter(|one| !one.is_empty()).unwrap_or(tool)
        )
    })
}
fn replied(said: Said, request: &Value, keeps: &str) -> Value {
    if said == Said::No {
        return json!({ "behavior": "deny", "message": "The reader said no." });
    }
    let mut reply = json!({ "behavior": "allow", "updatedInput": request["input"] });
    if said == Said::Always {
        reply["updatedPermissions"] = json!(kept(request, keeps));
    }
    reply
}
fn kept(request: &Value, keeps: &str) -> Vec<Value> {
    let mut offered = request["permission_suggestions"].as_array().cloned().unwrap_or_default();
    if offered.iter().any(|one| one["type"] == "addRules") {
        offered.retain(|one| one["type"] != "setMode");
    }
    for one in &mut offered {
        let rules = one["type"] == "addRules";
        one["destination"] = json!(if rules { keeps } else { "session" });
    }
    offered
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn always_keeps_the_rule_claude_code_offers_and_never_a_wider_mode_beside_it() {
        let rule = json!({ "type": "addRules", "rules": [{ "toolName": "Bash", "ruleContent": "ls *" }], "behavior": "allow", "destination": "userSettings" });
        let mode =
            json!({ "type": "setMode", "mode": "acceptEdits", "destination": "localSettings" });
        let request = |offered: Value| json!({ "tool_name": "Bash", "input": { "command": "ls a" }, "permission_suggestions": offered });
        let updates = |offered: Value, keeps| {
            replied(Said::Always, &request(offered), keeps)["updatedPermissions"].clone()
        };
        let mut here = rule.clone();
        here["destination"] = json!("localSettings");
        assert_eq!(updates(json!([rule, mode]), "localSettings"), json!([here]));
        let edits = updates(json!([mode]), "localSettings");
        assert_eq!(
            edits,
            json!([{ "type": "setMode", "mode": "acceptEdits", "destination": "session" }])
        );
        assert_eq!(updates(json!([]), "session"), json!([]));
        assert_eq!(category(&request(json!([]))), Category::Terminal);
        assert_eq!(category(&request(json!([rule]))), Category::Tools);
        let once = replied(Said::Once, &request(json!([rule])), "session");
        assert_eq!(once, json!({ "behavior": "allow", "updatedInput": { "command": "ls a" } }));
        assert_eq!(replied(Said::No, &request(json!([rule])), "session")["behavior"], "deny");
    }
    #[test]
    fn a_question_says_what_will_happen() {
        for (tool, input, words) in [
            ("Bash", json!({ "command": "npm test" }), "Run npm test"),
            ("Edit", json!({ "file_path": "/a/b.ts" }), "Write /a/b.ts"),
            ("mcp__mail__send_it", json!({}), "Use send_it from mail"),
            ("Skill", json!({ "skill": "x" }), "Use Skill"),
        ] {
            assert_eq!(summary(&json!({ "tool_name": tool, "input": input })), words);
        }
    }
}
