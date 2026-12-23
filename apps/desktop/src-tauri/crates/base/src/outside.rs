use std::{
    ffi::{OsStr, OsString},
    process::Command,
    sync::OnceLock,
};

const SET: [&str; 2] = ["CHROME_DESKTOP", "GDK_BACKEND"];
const SPENT: [&str; 2] = ["DESKTOP_STARTUP_ID", "XDG_ACTIVATION_TOKEN"];
static FOUND: OnceLock<Vec<Option<OsString>>> = OnceLock::new();

pub fn remember() {
    FOUND.get_or_init(|| SET.iter().map(std::env::var_os).collect());
}
pub fn env() -> Vec<(&'static str, Option<OsString>)> {
    let found = FOUND.get();
    SET.iter()
        .enumerate()
        .map(|(at, name)| {
            (
                *name,
                found.map_or_else(|| std::env::var_os(name), |all| all.get(at).cloned().flatten()),
            )
        })
        .chain(SPENT.iter().map(|name| (*name, None)))
        .collect()
}
pub fn own(command: &mut Command) -> &mut Command {
    for (name, value) in env() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    command
}
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    own(&mut command);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        const NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(NO_WINDOW);
    }
    command
}
#[cfg(desktop)]
pub fn open(target: impl AsRef<OsStr>) -> std::io::Result<()> {
    use std::io;
    #[cfg(target_os = "linux")]
    {
        use std::process::Stdio;
        let target = target.as_ref();
        let mut last = io::Error::new(io::ErrorKind::NotFound, "no program opens it");
        for (program, first) in [("xdg-open", None), ("gio", Some("open"))] {
            let mut opening = command(program);
            opening.args(first).arg(target);
            match opening.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
                Ok(child) => {
                    crate::printed::left_running(child);
                    return Ok(());
                }
                Err(why) => last = why,
            }
        }
        Err(last)
    }
    #[cfg(not(target_os = "linux"))]
    {
        tauri_plugin_opener::open_url(target.as_ref().to_string_lossy(), None::<&str>)
            .map_err(|why| io::Error::other(why.to_string()))
    }
}
#[cfg(test)]
mod tests {
    use super::{command, env};
    use std::ffi::OsStr;

    #[test]
    fn a_program_orden_starts_has_none_of_what_orden_set_for_itself() {
        super::remember();
        let named: Vec<&str> = env().into_iter().map(|(name, _)| name).collect();
        assert_eq!(
            named,
            ["CHROME_DESKTOP", "GDK_BACKEND", "DESKTOP_STARTUP_ID", "XDG_ACTIVATION_TOKEN"]
        );
        let started = command("x");
        let told: Vec<_> =
            started.get_envs().map(|(name, value)| (name.to_owned(), value)).collect();
        for (name, value) in env() {
            assert!(
                told.iter().any(|(one, given)| one == name && given.map(OsStr::to_owned) == value),
                "{name} is not put back"
            );
        }
    }
}
