use orden_base::one_app::{Come, DataFolder, Start, Starting, UP};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager as _};

mod older;

static ENDED: OnceLock<u32> = OnceLock::new();
pub fn claimed(identifier: &str) -> Option<DataFolder> {
    #[cfg(target_os = "linux")]
    let token = orden_base::linux::launched_with();
    #[cfg(not(target_os = "linux"))]
    let token = None::<&str>;
    let argv: Vec<String> = std::env::args_os()
        .map(|one| one.to_string_lossy().into_owned())
        .chain(token.map(|token| format!("{}{token}", crate::launch::TOKEN_FLAG)))
        .collect();
    let cwd = std::env::current_dir().unwrap_or_default().to_string_lossy().into_owned();
    let starts = one_by_one(&argv, &cwd);
    let data = dirs::data_local_dir().map(|dir| dir.join(identifier));
    let starting = Starting::new(data, starts.clone());
    let an_older_one_is_there = || {
        let told = starts.iter().map(|start| older::told(identifier, start)).max();
        match told.unwrap_or(older::Told::Nobody) {
            older::Told::Nobody => return false,
            older::Told::Heard => starting.done(),
            older::Told::Unanswered => tell(NOT_RESPONDING),
        }
        true
    };
    let settled = |come| match come {
        Come::Ours(folder) => (!an_older_one_is_there()).then_some(folder),
        Come::Shown => None,
        Come::Untold(error) => {
            if !an_older_one_is_there() {
                eprintln!("orden: another Orden runs on this data folder ({error})");
                tell(&error);
            }
            None
        }
    };
    if let Ok(come) = starting.wait(starting.unanswered()) {
        return settled(come);
    }
    if an_older_one_is_there() {
        return None;
    }
    if let Some(pid) = starting.may_end() {
        let mut question = match asked(END_IT, true) {
            Ok(question) => question,
            Err(error) => {
                let said = format!("stall: the Orden before this one (pid {pid}) is not responding and nobody can be asked, so this start waits until it ends: {error}");
                eprintln!("orden: {said}");
                orden_base::logs::note("warn", &said);
                let Ok(come) = starting.wait(|| None::<std::convert::Infallible>);
                return settled(come);
            }
        };
        match starting.wait(|| question.try_wait().transpose()) {
            Ok(come) => {
                let _ = question.kill();
                let _ = question.wait();
                return settled(come);
            }
            Err(Ok(said)) if said.success() => {
                if starting.end(pid) {
                    let _ = ENDED.set(pid);
                }
            }
            Err(_) => return None,
        }
        if let Ok(come) = starting.wait(starting.unanswered()) {
            return settled(come);
        }
    }
    tell(NOT_RESPONDING);
    None
}
const NOT_RESPONDING: &str = "Orden is not responding.";
const END_IT: &str = "Orden is not responding.\n\nEnd it and open Orden again?";
fn tell(words: &str) {
    let _ = asked(words, false).and_then(|mut told| told.wait());
}
pub fn asked(words: &str, question: bool) -> std::io::Result<std::process::Child> {
    if orden_placement::placement::asked_away() {
        return Err(std::io::ErrorKind::Unsupported.into());
    }
    #[cfg(target_os = "linux")]
    let mut dialog = {
        let mut zenity = orden_base::outside::command("zenity");
        zenity.args(["--no-markup", "--title", "Orden", "--text", words]);
        zenity.arg(if question { "--question" } else { "--warning" });
        zenity.args(
            question.then_some(["--ok-label", "OK", "--cancel-label", "Cancel"]).iter().flatten(),
        );
        zenity
    };
    #[cfg(not(target_os = "linux"))]
    let mut dialog = {
        let mut orden = orden_base::outside::command(std::env::current_exe()?);
        orden.args([if question { ASKS } else { TELLS }, words]);
        orden
    };
    dialog.spawn()
}
#[cfg(not(target_os = "linux"))]
const ASKS: &str = "ask-the-person";
#[cfg(not(target_os = "linux"))]
const TELLS: &str = "tell-the-person";
#[cfg(not(target_os = "linux"))]
pub fn answer() -> Option<i32> {
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let (question, words) = match std::env::args().collect::<Vec<_>>().as_slice() {
        [_, mode, words] if mode == ASKS || mode == TELLS => (mode == ASKS, words.clone()),
        _ => return None,
    };
    let said = MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("Orden")
        .set_description(words)
        .set_buttons(if question { MessageButtons::OkCancel } else { MessageButtons::Ok })
        .show();
    Some(i32::from(said != MessageDialogResult::Ok))
}
pub fn one_by_one(argv: &[String], cwd: &str) -> Vec<Start> {
    let start = |argv| Start { argv, cwd: cwd.to_owned() };
    let (said, brought): (Vec<_>, Vec<_>) =
        argv.iter().enumerate().partition(|(at, one)| *at == 0 || one.starts_with('-'));
    if brought.len() < 2 || orden_base::handed::for_a_link(argv) {
        return vec![start(argv.to_vec())];
    }
    let said: Vec<String> = said.into_iter().map(|(_, one)| one.clone()).collect();
    brought.into_iter().map(|(_, one)| start(said.iter().chain([one]).cloned().collect())).collect()
}
pub fn listen(app: &AppHandle) {
    let folder = app.state::<DataFolder>();
    if let Some(pid) = ENDED.get() {
        orden_base::logs::say(
            app,
            "warn",
            &format!(
                "stall: a launch ended the Orden before it, which was not responding (pid {pid})"
            ),
        );
    }
    for one in folder.left() {
        crate::launch::begin(app, one);
    }
    folder.says(UP);
    let app = app.clone();
    orden_base::lane::aside(move || loop {
        orden_base::one_app::until_the_next_look();
        if app.state::<DataFolder>().waited_for() {
            let (done, heard) = std::sync::mpsc::channel::<()>();
            let there = app.clone();
            let _ = app.run_on_main_thread(move || {
                hear(&there);
                drop(done);
            });
            let _ = heard.recv();
        }
    });
}
fn hear(app: &AppHandle) {
    if crate::lifecycle::leaving(app) {
        return;
    }
    for one in app.state::<DataFolder>().heard() {
        crate::launch::begin(app, one);
    }
}
