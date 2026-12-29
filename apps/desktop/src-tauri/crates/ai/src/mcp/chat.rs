use std::collections::BTreeSet;
use std::sync::Arc;

use serde_json::{json, Value};
use tauri::AppHandle;

use super::results::{self, Outcome};
use super::server::{self, Reach, Session};
use super::waiting;
use crate::ai_agent::{lent, window_verbs, Loan};
use orden_agents::Caller;

struct InChat {
    app: AppHandle,
    token: String,
    session: String,
    kept_out: BTreeSet<String>,
}
pub(crate) fn serving(
    app: &AppHandle,
    loan: &Loan,
    kept_out: BTreeSet<String>,
) -> Result<Arc<Session>, String> {
    Ok(Arc::new(Session::new(Arc::new(InChat {
        app: app.clone(),
        token: loan.token().to_owned(),
        session: orden_agents::grants::fresh_token()?,
        kept_out,
    }))))
}
impl InChat {
    fn once(&self, verb: &str, args: &Value, step: Option<&str>) -> Outcome {
        let Some(grant) = lent(&self.app, &self.token) else {
            return Outcome::failed("not_paired", "this chat is over");
        };
        let asked = json!({ "verb": verb, "args": args, "rest": [], "session": self.session, "step": step });
        let caller = Caller::Agent(Box::new(grant));
        let (status, body) = orden_agents::endpoint::dispatch(&self.app, &caller, asked, false);
        results::read(status, &body)
    }
}
impl Reach for InChat {
    fn tools(&self) -> Vec<Value> {
        let Some(grant) = lent(&self.app, &self.token) else {
            return Vec::new();
        };
        let outside = crate::outside::tools(&self.app, &grant);
        server::every(&grant, window_verbs(&self.app).as_ref(), &self.kept_out, outside)
    }
    fn instructions(&self) -> String {
        let files = |one: &&str| one.starts_with("The rest of this computer");
        let left_out = self.kept_out.contains("files");
        let parts = server::INSTRUCTIONS.split("\n\n");
        parts.filter(|one| !(left_out && files(one))).collect::<Vec<_>>().join("\n\n")
    }
    fn kept_out(&self) -> &BTreeSet<String> {
        &self.kept_out
    }
    fn call(&self, name: &str, args: &Value, step: Option<&str>) -> Value {
        let outcome = waiting::settled(name, args, true, &|verb, args| self.once(verb, args, step));
        results::rendered(name, args, &outcome)
    }
}
