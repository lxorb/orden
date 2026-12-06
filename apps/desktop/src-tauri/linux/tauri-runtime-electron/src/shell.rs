use std::sync::{Arc, Mutex};

use std::time::Duration;

use serde_json::Value;
use tauri_runtime::{Error, Result};

use crate::pipe::{held, Context};
use crate::wire::{AgentAnswer, AgentPage, AgentSaid, MenuRow, Pick, StandIn, ToShell, Tray};

type Hearing = Arc<dyn Fn(Said) + Send + Sync>;
type AgentHearing = Arc<dyn Fn(String, AgentSaid) + Send + Sync>;
static AGENT_EARS: Mutex<Option<AgentHearing>> = Mutex::new(None);
pub(crate) fn agent_heard(label: String, said: AgentSaid) {
    let hearing = held(&AGENT_EARS).clone();
    if let Some(hearing) = hearing {
        hearing(label, said);
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Said {
    Launched { argv: Vec<String>, cwd: String },
    Pressed { accelerator: String },
    TrayPicked { row: Option<String> },
    MenuPicked { id: String },
    Quit { by_key: bool },
    Layout,
}

#[derive(Default)]
struct Heard {
    context: Option<Context>,
    pid: Option<u32>,
    waiting: Vec<Said>,
    hearing: Option<Hearing>,
}

#[derive(Clone, Default)]
pub struct Shell(Arc<Mutex<Heard>>);

impl std::fmt::Debug for Shell {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Shell").finish_non_exhaustive()
    }
}

impl Shell {
    pub fn pid(&self) -> Option<u32> {
        held(&self.0).pid
    }

    pub fn relaunch(&self, args: Vec<String>) -> Result<()> {
        self.tell(&ToShell::Relaunch { args })
    }

    pub fn tray(&self, tray: Option<Tray>) -> Result<()> {
        self.tell(&ToShell::Tray { tray })
    }

    pub fn menu(&self, rows: Vec<MenuRow>) -> Result<()> {
        self.tell(&ToShell::Menu { rows })
    }

    pub fn spelling(&self, languages: Vec<String>) -> Result<()> {
        self.tell(&ToShell::Spelling { languages })
    }

    pub fn stand_in(&self, action: StandIn) -> Result<()> {
        self.tell(&ToShell::StandIn { action })
    }

    pub fn hotkey(&self, accelerator: String, on: bool) -> Result<bool> {
        self.context()?.ask(|id| ToShell::Hotkey { id, accelerator, on })
    }

    pub fn pick(&self, window: &str, pick: Pick) -> Result<Option<Vec<String>>> {
        let context = self.context()?;
        let window = held(&context.0.windows)
            .iter()
            .find(|(_, one)| one.label == window)
            .map(|(raw, _)| *raw);
        context.ask_within(None, |id| ToShell::Pick { id, window, pick })
    }

    pub fn devtools(
        &self,
        label: &str,
        method: &str,
        params: Value,
        patience: Duration,
    ) -> std::result::Result<Value, String> {
        let context = self.context().map_err(|error| error.to_string())?;
        let webview = held(&context.0.webviews)
            .iter()
            .find(|(_, one)| one.label == label)
            .map(|(raw, _)| *raw)
            .ok_or_else(|| format!("the shell has no page named {label}"))?;
        let said: Value = context
            .ask_within(Some(patience), |id| ToShell::Devtools {
                id,
                webview,
                method: method.to_owned(),
                params,
            })
            .map_err(|error| format!("{method} was not answered: {error}"))?;
        answered(said, method)
    }

    pub fn extensions(
        &self,
        method: &str,
        params: Value,
        patience: Duration,
    ) -> std::result::Result<Value, String> {
        let context = self.context().map_err(|error| error.to_string())?;
        let said: Value = context
            .ask_within(Some(patience), |id| ToShell::Extensions {
                id,
                method: method.to_owned(),
                params,
            })
            .map_err(|error| format!("{method} was not answered: {error}"))?;
        answered(said, method)
    }

    pub fn agent_page(
        &self,
        page: AgentPage,
        patience: Duration,
    ) -> std::result::Result<(), String> {
        let context = self.context().map_err(|error| error.to_string())?;
        let said: Value = context
            .ask_within(Some(patience), |id| ToShell::AgentPage { id, page })
            .map_err(|error| format!("the shell made no page: {error}"))?;
        answered(said, "the page").map(|_| ())
    }

    pub fn agent_call(
        &self,
        label: &str,
        session: Option<&str>,
        method: &str,
        params: Value,
        patience: Duration,
    ) -> std::result::Result<Value, String> {
        let context = self.context().map_err(|error| error.to_string())?;
        let said: Value = context
            .ask_within(Some(patience), |id| ToShell::AgentCall {
                id: Some(id),
                label: label.to_owned(),
                session: session.map(str::to_owned),
                method: method.to_owned(),
                params,
            })
            .map_err(|error| format!("{method} was not answered: {error}"))?;
        answered(said, method)
    }

    pub fn agent_tell(
        &self,
        label: &str,
        session: Option<&str>,
        method: &str,
        params: Value,
    ) -> Result<()> {
        self.tell(&ToShell::AgentCall {
            id: None,
            label: label.to_owned(),
            session: session.map(str::to_owned),
            method: method.to_owned(),
            params,
        })
    }

    pub fn agent_answer(&self, label: &str, number: u64, answer: AgentAnswer) -> Result<()> {
        self.tell(&ToShell::AgentAnswer { label: label.to_owned(), number, answer })
    }

    pub fn agent_close(&self, label: &str) -> Result<()> {
        self.tell(&ToShell::AgentClose { label: label.to_owned() })
    }

    pub fn on_agent(&self, hearing: impl Fn(String, AgentSaid) + Send + Sync + 'static) {
        *held(&AGENT_EARS) = Some(Arc::new(hearing));
    }

    pub fn on_said(&self, hearing: impl Fn(Said) + Send + Sync + 'static) {
        let hearing: Hearing = Arc::new(hearing);
        let waiting = {
            let mut heard = held(&self.0);
            heard.hearing = Some(hearing.clone());
            std::mem::take(&mut heard.waiting)
        };
        for said in waiting {
            hearing(said);
        }
    }

    fn context(&self) -> Result<Context> {
        held(&self.0).context.clone().ok_or(Error::FailedToSendMessage)
    }

    fn tell(&self, message: &ToShell) -> Result<()> {
        self.context()?.send(message, &[])
    }

    pub(crate) fn connected(&self, context: Context, pid: Option<u32>) {
        let mut heard = held(&self.0);
        heard.context = Some(context);
        heard.pid = pid;
    }

    pub(crate) fn said(&self, said: Said) {
        let hearing = {
            let mut heard = held(&self.0);
            let Some(hearing) = heard.hearing.clone() else {
                heard.waiting.push(said);
                return;
            };
            hearing
        };
        hearing(said);
    }
}

fn answered(said: Value, method: &str) -> std::result::Result<Value, String> {
    match said {
        Value::Object(mut said) => match said.remove("value") {
            Some(value) => Ok(value),
            None => Err(said
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("the shell made no DevTools call")
                .to_owned()),
        },
        _ => Err(format!("the shell could not make the DevTools call {method}")),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn a_devtools_answer_is_its_value_or_the_shell_s_error() {
        assert_eq!(
            super::answered(json!({ "value": { "data": "x" } }), "M"),
            Ok(json!({ "data": "x" }))
        );
        assert_eq!(super::answered(json!({ "value": null }), "M"), Ok(json!(null)));
        assert_eq!(super::answered(json!({ "error": "no" }), "M"), Err("no".to_owned()));
        assert!(super::answered(json!(null), "M").unwrap_err().contains('M'));
    }
}
