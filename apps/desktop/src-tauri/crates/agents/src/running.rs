use orden_base::Held as _;
use std::sync::Mutex;

use serde::Deserialize;
use tauri::AppHandle;

use crate::approvals::Call;
use crate::grants::{Grant, Lease};
use crate::verbs::{Answer, Code};
use crate::Caller;

static RUNNING: Mutex<Vec<Grant>> = Mutex::new(Vec::new());
#[must_use]
pub struct Running(Option<Call>);
impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.held().retain(|grant| grant.call != self.0);
    }
}
pub fn begun(caller: &Caller) -> Running {
    let Caller::Agent(grant) = caller else {
        return Running(None);
    };
    RUNNING.held().push(Grant::clone(grant));
    Running(grant.call.clone())
}
fn signed(call: &Call) -> Option<Grant> {
    RUNNING
        .held()
        .iter()
        .find(|grant| grant.call.as_ref() == Some(call))
        .filter(|grant| !grant.lease.as_ref().is_some_and(Lease::ended))
        .cloned()
}
pub fn grant_of(app: &AppHandle, call: &Call) -> Result<Grant, Answer> {
    signed(call)
        .filter(|grant| crate::state(app).grants.by_id(app, &grant.id).is_some())
        .ok_or_else(|| Answer::error(Code::NotGranted, "that call is over"))
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum By {
    Reader,
    Call(Call),
}
impl By {
    pub fn caller(&self, app: &AppHandle) -> Result<Caller, Answer> {
        match self {
            By::Reader => Ok(Caller::Reader),
            By::Call(call) => grant_of(app, call).map(|grant| Caller::Agent(Box::new(grant))),
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_running_call_is_judged_by_the_grant_it_was_signed_with_and_a_finished_one_by_none() {
        let stored = Grant::third_party("running-client".into(), "Client");
        let lease = Lease::default();
        let lent = Grant {
            thread: Some("thread-r".into()),
            lease: Some(lease.clone()),
            ..stored.clone().with_full_permissions()
        };
        let sign = |grant: &Grant| {
            let mut asked = json!({ "verb": "add_picture", "args": {} });
            let caller = Caller::Agent(Box::new(grant.clone())).sign(&mut asked).expect("signed");
            let call: Call = serde_json::from_value(asked["call"].clone()).expect("its call");
            (caller, call)
        };
        let (wide, first) = sign(&lent);
        let (narrow, second) = sign(&stored);
        let running = begun(&wide);
        let other = begun(&narrow);
        let found = signed(&first).expect("running");
        assert!(found.asks_nothing());
        assert_eq!(found.thread.as_deref(), Some("thread-r"));
        assert!(!signed(&second).expect("running").holds(crate::grants::Scope::Files));
        drop(other);
        assert!(signed(&second).is_none());
        assert!(signed(&first).is_some());
        lease.end();
        assert!(signed(&first).is_none());
        drop(running);
        assert!(!RUNNING.held().iter().any(|grant| grant.id == "running-client"));
    }
    #[test]
    fn a_caller_that_names_no_call_is_not_taken_for_the_reader() {
        let read = |said| serde_json::from_value::<By>(said).ok();
        assert!(matches!(read(json!("reader")), Some(By::Reader)));
        for said in [json!({}), json!(null), json!({ "call": null }), json!("call")] {
            assert!(read(said.clone()).is_none(), "{said}");
        }
    }
}
