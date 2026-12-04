use std::sync::{Arc, Mutex};

use tauri_runtime::{Error, Result};

use crate::pipe::{held, Context};
use crate::wire::{MenuRow, Pick, StandIn, ToShell, Tray};

type Hearing = Arc<dyn Fn(Said) + Send + Sync>;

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
