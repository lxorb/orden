use std::sync::{Arc, Mutex};

use tauri_runtime::{Error, Result};

use crate::pipe::{held, Context};
use crate::wire::ToShell;

type Hearing = Arc<dyn Fn(Vec<String>, String) + Send + Sync>;

#[derive(Default)]
struct Heard {
    context: Option<Context>,
    pid: Option<u32>,
    waiting: Vec<(Vec<String>, String)>,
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
        let context = held(&self.0).context.clone().ok_or(Error::FailedToSendMessage)?;
        context.send(&ToShell::Relaunch { args }, &[])
    }

    pub fn on_launch(&self, hearing: impl Fn(Vec<String>, String) + Send + Sync + 'static) {
        let hearing: Hearing = Arc::new(hearing);
        let waiting = {
            let mut heard = held(&self.0);
            heard.hearing = Some(hearing.clone());
            std::mem::take(&mut heard.waiting)
        };
        for (argv, cwd) in waiting {
            hearing(argv, cwd);
        }
    }

    pub(crate) fn connected(&self, context: Context, pid: Option<u32>) {
        let mut heard = held(&self.0);
        heard.context = Some(context);
        heard.pid = pid;
    }

    pub(crate) fn launched(&self, argv: Vec<String>, cwd: String) {
        let hearing = {
            let mut heard = held(&self.0);
            let Some(hearing) = heard.hearing.clone() else {
                heard.waiting.push((argv, cwd));
                return;
            };
            hearing
        };
        hearing(argv, cwd);
    }
}
