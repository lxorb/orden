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
    #[cfg(target_os = "linux")]
    crate::family::streams::alone(&mut command, crate::family::streams::all_at_once);
    #[cfg(target_os = "macos")]
    crate::family::streams::one_by_one();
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
    #[cfg(unix)]
    {
        use std::process::Stdio;
        #[cfg(target_os = "linux")]
        const OPENERS: &[(&str, Option<&str>)] = &[("xdg-open", None), ("gio", Some("open"))];
        #[cfg(not(target_os = "linux"))]
        const OPENERS: &[(&str, Option<&str>)] = &[("/usr/bin/open", None)];
        let target = target.as_ref();
        let mut last = io::Error::new(io::ErrorKind::NotFound, "no program opens it");
        for (program, first) in OPENERS {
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
    #[cfg(windows)]
    {
        tauri_plugin_opener::open_url(target.as_ref().to_string_lossy(), None::<&str>)
            .map_err(|why| io::Error::other(why.to_string()))
    }
}
#[cfg(desktop)]
pub fn show(path: impl AsRef<std::path::Path>) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|why| why.to_string())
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
    #[cfg(all(desktop, unix))]
    #[test]
    fn a_program_orden_starts_is_handed_its_streams_and_nothing_else_orden_has_open() {
        use crate::family::streams;
        let port = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
        let _open = streams::inherited(&port);
        let mut one_by_one = std::process::Command::new("sh");
        streams::alone(&mut one_by_one, streams::one_by_one);
        for mut started in [command("sh"), one_by_one] {
            let said = started.args(["-c", "cd /dev/fd && echo *"]).output().expect("its files");
            let seen = String::from_utf8_lossy(&said.stdout).into_owned();
            assert_eq!(seen.trim(), "0 1 2 3", "3 is the folder that the shell itself reads");
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn no_copy_of_orden_is_made_to_start_a_program() {
        use crate::family::streams;
        let before = streams::copies();
        assert!(command("true").current_dir("/").status().expect("it ran").success());
        let mut found = command("/usr/bin/true");
        assert!(found.env("PATH", "/bin").status().expect("it ran").success());
        assert_eq!(streams::copies(), before);
        let mut copied = std::process::Command::new("true");
        streams::alone(&mut copied, streams::one_by_one);
        assert!(copied.status().expect("it ran").success());
        assert_eq!(streams::copies(), before + 1, "a copy would be seen");
    }
}
