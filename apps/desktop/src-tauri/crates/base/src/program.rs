use std::ffi::{OsStr, OsString};
use std::io;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Program {
    pub exe: PathBuf,
    pub path: OsString,
}
pub fn endings(command: &str) -> Vec<String> {
    if cfg!(windows) && Path::new(command).extension().is_none() {
        [".exe", ".cmd", ".bat", ".com"].iter().map(|ending| format!("{command}{ending}")).collect()
    } else {
        vec![command.to_owned()]
    }
}
pub fn runnable(file: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::metadata(file)
            .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        file.is_file()
    }
}
pub fn installed_in(home: Option<&Path>, appdata: Option<&Path>) -> Vec<PathBuf> {
    let mut found = Vec::new();
    if let Some(home) = home {
        found.push(home.join(".local").join("bin"));
    }
    if cfg!(windows) {
        if let Some(appdata) = appdata {
            found.push(appdata.join("npm"));
        }
        return found;
    }
    found.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/opt/local/bin",
            "/nix/var/nix/profiles/default/bin",
            "/run/current-system/sw/bin",
        ]
        .map(PathBuf::from),
    );
    if let Some(home) = home {
        for inside in [
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
            ".local/share/mise/shims",
            ".cabal/bin",
            ".ghcup/bin",
            ".nix-profile/bin",
        ] {
            found.push(home.join(inside));
        }
    }
    found
}
pub fn first_in(
    folders: &[PathBuf],
    names: &[String],
    is_file: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    folders
        .iter()
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| is_file(candidate))
}
pub fn with_first(folder: Option<&Path>, path: &OsStr) -> OsString {
    let mut folders: Vec<PathBuf> = folder.map(Path::to_path_buf).into_iter().collect();
    folders.extend(std::env::split_paths(path));
    std::env::join_paths(folders).unwrap_or_else(|_| path.to_owned())
}
pub fn find(command: &str, outright: &str) -> Option<Program> {
    let path = search_path();
    let exe = named_outright(outright).or_else(|| on(command, &path))?;
    let path = with_first(exe.parent(), &path);
    Some(Program { exe, path })
}
pub fn which(command: &str) -> Option<PathBuf> {
    on(command, &search_path())
}
#[cfg(any(test, feature = "testing"))]
pub fn needed(command: &str) -> PathBuf {
    which(command).unwrap_or_else(|| panic!("this test runs {command}: install it"))
}
#[cfg(any(test, feature = "testing"))]
pub fn script(path: &Path, text: &str) {
    written(path, &mut text.as_bytes()).expect("the script");
}
pub fn written(path: &Path, from: &mut impl io::Read) -> io::Result<()> {
    let temp = crate::paths::temp_beside(path).map_err(io::Error::other)?;
    drafted(&temp, from).and_then(|()| crate::carry::replace(&temp, path)).inspect_err(|_| {
        let _ = std::fs::remove_file(&temp);
    })
}
#[cfg(not(unix))]
fn drafted(path: &Path, from: &mut impl io::Read) -> io::Result<()> {
    let mut file = crate::paths::draft_file(path)?;
    io::copy(from, &mut file)?;
    file.sync_all()
}
#[cfg(unix)]
fn drafted(path: &Path, from: &mut impl io::Read) -> io::Result<()> {
    use std::process::Stdio;

    let mut writer = crate::outside::command("/bin/sh")
        .args(["-c", "cat > \"$0\" && chmod 755 \"$0\""])
        .arg(path)
        .env("LC_ALL", "C")
        .stdin(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let sent = writer.stdin.take().map(|mut input| io::copy(from, &mut input)).transpose();
    let ended = writer.wait_with_output()?;
    if !ended.status.success() {
        let why = String::from_utf8_lossy(&ended.stderr).trim().to_owned();
        let full = ["No space left on device", "uota exceeded"];
        let full = full.iter().any(|one| why.contains(one));
        let kind = if full { io::ErrorKind::StorageFull } else { io::ErrorKind::Other };
        return Err(io::Error::new(kind, why));
    }
    sent?;
    std::fs::File::open(path)?.sync_all()
}
fn on(command: &str, path: &OsStr) -> Option<PathBuf> {
    let home = dirs::home_dir();
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from);
    let mut folders: Vec<PathBuf> = std::env::split_paths(path).collect();
    folders.extend(installed_in(home.as_deref(), appdata.as_deref()));
    first_in(&folders, &endings(command), runnable)
}
fn named_outright(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from).filter(|path| path.is_file())
}
pub fn search_path() -> OsString {
    let own = std::env::var_os("PATH").unwrap_or_default();
    #[cfg(unix)]
    if let Some(shell) = login_path() {
        let mut both: Vec<PathBuf> = std::env::split_paths(&own).collect();
        both.extend(std::env::split_paths(shell));
        if let Ok(joined) = std::env::join_paths(both) {
            return joined;
        }
    }
    own
}
#[cfg(unix)]
fn login_path() -> Option<&'static OsStr> {
    static ASKED: std::sync::OnceLock<Option<OsString>> = std::sync::OnceLock::new();
    ASKED.get_or_init(ask_login_shell).as_deref()
}
#[cfg(any(unix, test))]
const MARK: &str = "__orden_path__=";
#[cfg(any(unix, test))]
fn marked_path(printed: &str) -> Option<&str> {
    printed
        .lines()
        .rev()
        .find_map(|line| line.trim().strip_prefix(MARK))
        .filter(|path| !path.is_empty())
}
#[cfg(unix)]
fn ask_login_shell() -> Option<OsString> {
    let shell = std::env::var_os("SHELL")?;
    path_from_shell(crate::outside::command(shell), std::time::Duration::from_secs(5))
}
#[cfg(unix)]
fn path_from_shell(
    mut shell: std::process::Command,
    patience: std::time::Duration,
) -> Option<OsString> {
    let asked = shell.args(["-ilc", &format!("printf '\\n{MARK}%s\\n' \"$PATH\"")]);
    let printed = crate::printed::said_until(asked, patience, |printed| {
        let text = String::from_utf8_lossy(printed);
        text.split_once(MARK).is_some_and(|(_, said)| said.contains('\n'))
    });
    marked_path(&String::from_utf8_lossy(&printed.ok()??)).map(OsString::from)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn a_login_shell_that_leaves_something_holding_its_output_is_not_waited_for() {
        let dir = std::env::temp_dir().join(format!("orden-login-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a folder");
        let shell = dir.join("shell");
        let said = format!("#!/bin/sh\nsleep 30 &\nprintf '\\n{MARK}%s\\n' /from/the/shell\n");
        script(&shell, &said);
        let started = std::time::Instant::now();
        let found =
            path_from_shell(std::process::Command::new(&shell), std::time::Duration::from_secs(20));
        assert_eq!(found.as_deref(), Some(OsStr::new("/from/the/shell")));
        assert!(started.elapsed() < std::time::Duration::from_secs(5));
        let _ = crate::carry::delete(&dir);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_program_that_finds_no_room_says_the_disk_is_full() {
        let full = drafted(Path::new("/dev/full"), &mut "text".as_bytes());
        assert_eq!(full.map_err(|error| error.kind()), Err(io::ErrorKind::StorageFull));
    }
    #[test]
    fn the_path_first_then_where_installers_put_it() {
        let home = Path::new("/home/e");
        let found = installed_in(Some(home), Some(Path::new("/roaming")));
        assert_eq!(found[0], home.join(".local").join("bin"));
        if cfg!(windows) {
            assert_eq!(found[1], Path::new("/roaming").join("npm"));
        } else {
            assert!(found.contains(&PathBuf::from("/opt/homebrew/bin")));
            assert!(found.contains(&home.join(".local/share/mise/shims")));
        }
    }
    #[test]
    fn the_first_folder_that_holds_one_wins_and_an_exe_before_npm_s_cmd() {
        let folders = [PathBuf::from("a"), PathBuf::from("b")];
        let names = endings("claude");
        let held = |path: &Path| path.parent() == Some(Path::new("b"));
        assert_eq!(first_in(&folders, &names, held), Some(PathBuf::from("b").join(&names[0])));
        assert_eq!(first_in(&folders, &names, |_| false), None);
        if cfg!(windows) {
            assert_eq!(names, ["claude.exe", "claude.cmd", "claude.bat", "claude.com"]);
            assert_eq!(endings("claude.cmd"), ["claude.cmd"]);
        }
    }
    #[test]
    fn the_program_s_own_folder_goes_first_on_its_path() {
        let path = std::env::join_paths([PathBuf::from("x"), PathBuf::from("y")]).expect("joined");
        let joined = with_first(Some(Path::new("here")), &path);
        let folders: Vec<PathBuf> = std::env::split_paths(&joined).collect();
        assert_eq!(folders, [PathBuf::from("here"), PathBuf::from("x"), PathBuf::from("y")]);
    }
    #[test]
    fn the_login_shell_s_path_is_the_marked_line() {
        let printed = "Welcome\n[oh-my-zsh] update\n\n__orden_path__=/opt/homebrew/bin:/usr/bin\n";
        assert_eq!(marked_path(printed), Some("/opt/homebrew/bin:/usr/bin"));
        assert_eq!(marked_path("no mark here"), None);
        assert_eq!(marked_path("__orden_path__=\n"), None);
    }
    #[cfg(unix)]
    fn home_with_rc(rc: &str) -> PathBuf {
        let home =
            std::env::temp_dir().join(format!("orden-rc-{}-{}", std::process::id(), rc.len()));
        std::fs::create_dir_all(home.join("tools").join("bin")).expect("a folder");
        for name in [".zshrc", ".zprofile", ".zlogin", ".bash_profile", ".bashrc"] {
            crate::paths::put(home.join(name), rc).expect("an rc file");
        }
        home
    }
    #[cfg(unix)]
    fn login_shells() -> Vec<&'static str> {
        ["/bin/zsh", "/bin/bash"].into_iter().filter(|shell| Path::new(shell).exists()).collect()
    }
    #[cfg(unix)]
    fn asked(shell: &str, home: &Path, patience: std::time::Duration) -> Option<OsString> {
        let mut command = std::process::Command::new(shell);
        command.env("HOME", home).env_remove("ZDOTDIR").env_remove("BASH_ENV");
        path_from_shell(command, patience)
    }
    #[cfg(unix)]
    #[test]
    fn a_real_login_shell_says_the_path_its_rc_sets_up() {
        let home = home_with_rc(
            "echo \"Welcome back, $USER\"\n\
             echo '[oh-my-zsh] Would you like to update? [Y/n]' >&2\n\
             export PATH=\"$HOME/tools/bin:$PATH\"\n\
             alias ll='ls -l'\n",
        );
        let shells = login_shells();
        assert!(!shells.is_empty(), "no login shell to ask");
        for shell in shells {
            let found = asked(shell, &home, std::time::Duration::from_secs(20)).expect("a path");
            assert!(
                std::env::split_paths(&found).any(|folder| folder == home.join("tools/bin")),
                "{shell} did not say the path its rc set up"
            );
        }
        let _ = crate::carry::delete(&home);
    }
    #[cfg(unix)]
    #[test]
    fn a_login_shell_whose_rc_hangs_is_given_up_on() {
        let home = home_with_rc("export PATH=\"$HOME/tools/bin:$PATH\"\nsleep 30\n");
        for shell in login_shells() {
            let started = std::time::Instant::now();
            let found = asked(shell, &home, std::time::Duration::from_secs(1));
            assert_eq!(found, None, "{shell}");
            assert!(started.elapsed() < std::time::Duration::from_secs(5), "{shell}");
        }
        let _ = crate::carry::delete(&home);
    }
    #[test]
    fn a_command_is_looked_for_with_every_ending_windows_runs() {
        if cfg!(windows) {
            assert_eq!(endings("pandoc"), ["pandoc.exe", "pandoc.cmd", "pandoc.bat", "pandoc.com"]);
            assert_eq!(endings("pandoc.exe"), ["pandoc.exe"]);
        } else {
            assert_eq!(endings("pandoc"), ["pandoc"]);
        }
    }
    #[test]
    fn the_folders_package_managers_use_are_all_looked_in() {
        let home = Path::new("/home/e");
        let found = installed_in(Some(home), None);
        if !cfg!(windows) {
            for one in ["/opt/homebrew/bin", "/opt/local/bin", "/nix/var/nix/profiles/default/bin"]
            {
                assert!(found.contains(&PathBuf::from(one)), "{one}");
            }
            for inside in [".cabal/bin", ".ghcup/bin", ".nix-profile/bin", ".bun/bin"] {
                assert!(found.contains(&home.join(inside)), "{inside}");
            }
        }
    }
}
