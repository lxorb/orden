use std::collections::BTreeMap;

use tauri::AppHandle;

#[cfg(not(target_os = "macos"))]
mod store {
    use std::sync::Mutex;

    use keyring::{Entry, Error};
    use orden_base::Held as _;
    use tauri::AppHandle;

    use super::file;
    use crate::former_keyring::{carried, Carried, FORMER_SERVICE};

    static TURN: Mutex<()> = Mutex::new(());
    fn entry(service: &str, account: &str) -> Result<Entry, Error> {
        Entry::new(service, account)
    }
    fn read(service: &str, account: &str) -> Result<Option<String>, Error> {
        match entry(service, account)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(Error::NoEntry) => Ok(None),
            Err(error) => Err(error),
        }
    }
    fn forget(service: &str, account: &str) -> Result<(), Error> {
        match entry(service, account)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(error) => Err(error),
        }
    }
    fn moved(account: &str) -> Result<Carried, Error> {
        carried(
            super::SERVICE,
            |service| read(service, account),
            |service, secret| entry(service, account)?.set_password(secret),
            |service| forget(service, account),
        )
    }
    pub fn carry(account: &str) -> Result<(), String> {
        let _turn = TURN.held();
        moved(account).map_err(|error| error.to_string())?.trouble.map_or(Ok(()), Err)
    }
    fn kept(app: &AppHandle, account: &str) -> Result<Option<String>, Error> {
        let done = moved(account)?;
        if let Some(trouble) = done.trouble {
            orden_base::logs::say(
                app,
                "warn",
                &format!("keys: {account} was not carried to the new keyring name: {trouble}"),
            );
        }
        Ok(done.secret)
    }
    fn away(error: &Error) -> bool {
        matches!(error, Error::PlatformFailure(_) | Error::NoStorageAccess(_))
    }
    pub(super) fn either(
        kept: Result<Option<String>, Error>,
        filed: impl FnOnce() -> Result<Option<String>, String>,
    ) -> Result<Option<String>, String> {
        match kept {
            Ok(Some(secret)) => Ok(Some(secret)),
            Ok(None) => filed(),
            Err(error) if away(&error) => filed(),
            Err(error) => Err(error.to_string()),
        }
    }
    pub(super) fn wrote(
        kept: Result<(), Error>,
        then: impl FnOnce() -> Result<(), String>,
        instead: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), String> {
        match kept {
            Ok(()) => then(),
            Err(error) if away(&error) => instead(),
            Err(error) => Err(error.to_string()),
        }
    }
    pub fn get(app: &AppHandle, account: &str) -> Result<Option<String>, String> {
        let _turn = TURN.held();
        let kept = kept(app, account);
        let reachable = matches!(kept, Ok(None));
        let found = either(kept, || file::get(app, account))?;
        if let (true, Some(secret)) = (reachable, &found) {
            if entry(super::SERVICE, account).and_then(|one| one.set_password(secret)).is_ok() {
                let _ = file::delete(app, account);
            }
        }
        Ok(found)
    }
    pub fn set(app: &AppHandle, account: &str, secret: &str) -> Result<(), String> {
        let _turn = TURN.held();
        let written = entry(super::SERVICE, account).and_then(|one| one.set_password(secret));
        if written.is_ok() {
            let _ = forget(FORMER_SERVICE, account);
        }
        wrote(written, || file::delete(app, account), || file::set(app, account, secret))
    }
    pub fn delete(app: &AppHandle, account: &str) -> Result<(), String> {
        let _turn = TURN.held();
        wrote(
            forget(super::SERVICE, account).and_then(|()| forget(FORMER_SERVICE, account)),
            || file::delete(app, account),
            || file::delete(app, account),
        )
    }
}
#[cfg(target_os = "macos")]
mod store {
    pub use super::file::{delete, get, set};
}
mod file {
    use std::path::Path;

    use orden_base::paths::data_dir;
    use tauri::AppHandle;

    use super::SECRETS;

    fn read(dir: &Path) -> Result<super::Secrets, String> {
        super::closed(dir)?;
        SECRETS.read(dir)
    }
    pub fn get(app: &AppHandle, account: &str) -> Result<Option<String>, String> {
        Ok(read(&data_dir(app)?)?.remove(account))
    }
    pub fn set(app: &AppHandle, account: &str, secret: &str) -> Result<(), String> {
        set_in(&data_dir(app)?, account, secret)
    }
    pub fn set_in(dir: &Path, account: &str, secret: &str) -> Result<(), String> {
        super::closed(dir)?;
        SECRETS.update(dir, |kept| {
            kept.insert(account.to_owned(), secret.to_owned());
            Ok(())
        })
    }
    pub fn delete(app: &AppHandle, account: &str) -> Result<(), String> {
        delete_in(&data_dir(app)?, account)
    }
    pub fn delete_in(dir: &Path, account: &str) -> Result<(), String> {
        if read(dir)?.contains_key(account) {
            SECRETS.update(dir, |kept| {
                kept.remove(account);
                Ok(())
            })?;
        }
        Ok(())
    }
}
type Secrets = BTreeMap<String, String>;
const FILE: &str = "secrets.json";
static SECRETS: orden_base::kept::Kept<Secrets> =
    orden_base::kept::Kept::new(FILE, |_, _| Secrets::new());
fn closed(dir: &std::path::Path) -> Result<(), String> {
    orden_base::paths::made(dir)?;
    #[cfg(unix)]
    {
        private(dir, 0o700);
        private(&dir.join(FILE), 0o600);
    }
    Ok(())
}
#[cfg(unix)]
fn private(path: &std::path::Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt as _;
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    if meta.file_type().is_symlink() || meta.permissions().mode() & 0o777 == mode {
        return;
    }
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode));
}
pub(crate) use store::{delete, get, set};
pub(crate) fn delete_with_copies(app: &AppHandle, account: &str) -> Result<(), String> {
    delete(app, account)?;
    secret_copies_forget(app.clone())
}
const SHIPPED: &str = "so.orden.Orden";
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub(crate) const SERVICE: &str = "orden";
pub(crate) fn filed(name: &str, identifier: &str) -> Result<String, String> {
    if !orden_base::words::is_id(name, 64) {
        return Err("that is not a key Orden keeps".to_owned());
    }
    Ok(if identifier == SHIPPED { name.to_owned() } else { format!("{name}@{identifier}") })
}
const WITHHELD: &str = "withheld.";
fn withheld(name: &str, identifier: &str) -> Result<String, String> {
    Ok(format!("{WITHHELD}{}", filed(name, identifier)?))
}
pub fn withheld_get(app: &AppHandle, name: &str) -> Result<Option<String>, String> {
    get(app, &withheld(name, &app.config().identifier)?)
}
pub fn withheld_set(app: &AppHandle, name: &str, secret: &str) -> Result<(), String> {
    set(app, &withheld(name, &app.config().identifier)?, secret)
}
pub fn withheld_delete(app: &AppHandle, name: &str) -> Result<(), String> {
    delete_with_copies(app, &withheld(name, &app.config().identifier)?)
}
#[tauri::command(async)]
pub fn secret_read(app: AppHandle, name: String) -> Result<Option<String>, String> {
    get(&app, &filed(&name, &app.config().identifier)?)
}
#[tauri::command(async)]
pub fn secret_write(app: AppHandle, name: String, secret: String) -> Result<(), String> {
    set(&app, &filed(&name, &app.config().identifier)?, &secret)
}
#[tauri::command(async)]
pub fn secret_forget(app: AppHandle, name: String) -> Result<(), String> {
    delete(&app, &filed(&name, &app.config().identifier)?)
}
#[tauri::command(async)]
pub fn secrets_carry(app: AppHandle, names: Vec<String>) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    let carry = store::carry;
    #[cfg(target_os = "macos")]
    let carry = |_: &str| Ok(());
    each_carried(&names, &app.config().identifier, carry)
}
fn each_carried(
    names: &[String],
    identifier: &str,
    carry: impl Fn(&str) -> Result<(), String>,
) -> Result<(), String> {
    let stayed: Vec<String> = names
        .iter()
        .filter_map(|name| {
            let account = match name.as_str() {
                "chatgpt/refresh" => Ok("chatgpt.refresh".to_owned()),
                _ => filed(name, identifier),
            };
            account.and_then(|one| carry(&one)).err().map(|why| format!("{name}: {why}"))
        })
        .collect();
    if stayed.is_empty() {
        Ok(())
    } else {
        Err(stayed.join(", "))
    }
}
#[tauri::command(async)]
pub fn secret_copies_forget(app: AppHandle) -> Result<(), String> {
    SECRETS.forget_copies(&orden_base::paths::data_dir(&app)?)
}
#[cfg(test)]
mod tests {
    use super::file::{delete_in, set_in};
    use super::{filed, withheld, Secrets, SECRETS};

    #[test]
    fn a_secrets_file_is_the_owners_alone_and_reads_back() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join("data");
        let path = folder.join(super::FILE);
        let kept = Secrets::from([("openai".to_owned(), "sk-one".to_owned())]);
        set_in(&folder, "openai", "sk-one").unwrap();
        assert_eq!(SECRETS.read(&folder), Ok(kept.clone()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let mode =
                |at: &std::path::Path| std::fs::metadata(at).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&path), 0o600);
            assert_eq!(mode(&folder), 0o700);
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
            std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
            super::closed(&folder).unwrap();
            assert_eq!(SECRETS.read(&folder), Ok(kept.clone()));
            assert_eq!(mode(&path), 0o600);
            assert_eq!(mode(&folder), 0o700);
        }
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
        orden_base::paths::put(&path, b"not json").unwrap();
        set_in(&folder, "openai", "sk-one").unwrap();
        assert_eq!(SECRETS.read(&folder), Ok(kept.clone()));
        let copy = folder.join("secrets.unread.json");
        assert_eq!(std::fs::read(&copy).unwrap(), b"not json");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            assert_eq!(std::fs::metadata(&copy).unwrap().permissions().mode() & 0o777, 0o600);
        }
        SECRETS.forget_copies(&folder).unwrap();
        assert!(!copy.exists());
        assert_eq!(SECRETS.read(&folder), Ok(kept));
        orden_base::paths::put(&path, br#"{"openai": ["sk-two"]}"#).unwrap();
        let refused = set_in(&folder, "openai", "sk-one").unwrap_err();
        assert!(!refused.contains("sk-"), "{refused}");
    }
    #[test]
    fn a_copy_of_the_secrets_outlives_a_key_deleted() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path();
        orden_base::paths::put(folder.join(super::FILE), b"not json").unwrap();
        set_in(folder, "openai", "sk-one").unwrap();
        delete_in(folder, "openai").unwrap();
        assert_eq!(SECRETS.read(folder), Ok(Secrets::new()));
        assert_eq!(std::fs::read(folder.join("secrets.unread.json")).unwrap(), b"not json");
    }
    #[test]
    fn only_a_person_taking_a_key_away_takes_the_copies_too() {
        let ours = include_str!("secrets.rs").split("#[cfg(test)]\nmod").next().unwrap();
        let body = |source: &'static str, name: &str| {
            let from = source.split(&format!("fn {name}(")).nth(1).unwrap();
            from.split("\n}\n").next().unwrap()
        };
        assert_eq!(ours.matches("forget_copies(").count(), 1);
        assert!(body(ours, "secret_copies_forget").contains("SECRETS.forget_copies("));
        assert_eq!(ours.matches("secret_copies_forget(").count(), 2);
        assert!(body(ours, "delete_with_copies").contains("secret_copies_forget("));
        assert!(body(ours, "withheld_delete").contains("delete_with_copies("));
        let chatgpt = include_str!("chatgpt.rs");
        assert!(body(chatgpt, "chatgpt_sign_out").contains("delete_with_copies(&app, "));
        assert_eq!(chatgpt.matches("delete_with_copies(").count(), 1);
    }
    #[cfg(not(target_os = "macos"))]
    #[test]
    fn a_keyring_that_is_not_there_keeps_keys_in_the_file() {
        use super::store::{either, wrote};
        use keyring::Error;
        let gone = || Error::PlatformFailure("no secret service".into());
        let filed = || Ok(Some("sk".to_owned()));
        assert_eq!(either(Err(gone()), filed), Ok(Some("sk".to_owned())));
        assert_eq!(either(Ok(None), filed), Ok(Some("sk".to_owned())));
        assert_eq!(
            either(Ok(Some("kept".to_owned())), || Err("unread".to_owned())),
            Ok(Some("kept".to_owned()))
        );
        assert!(either(Err(Error::TooLong("name".into(), 1)), filed).is_err());
        assert_eq!(wrote(Err(gone()), || Err("kept".to_owned()), || Ok(())), Ok(()));
        assert_eq!(wrote(Ok(()), || Ok(()), || Err("filed".to_owned())), Ok(()));
        assert!(wrote(Err(Error::TooLong("name".into(), 1)), || Ok(()), || Ok(())).is_err());
    }
    #[test]
    fn a_build_other_than_the_shipped_one_files_its_secrets_apart() {
        assert_eq!(filed("openai", "so.orden.Orden").as_deref(), Ok("openai"));
        assert_eq!(
            filed("openai", "so.orden.Orden.probe.x").as_deref(),
            Ok("openai@so.orden.Orden.probe.x")
        );
        assert!(filed("a b", "so.orden.Orden").is_err());
    }
    #[test]
    fn every_name_is_carried_though_one_before_it_stays() {
        let asked = std::cell::RefCell::new(Vec::new());
        let carry = |account: &str| {
            asked.borrow_mut().push(account.to_owned());
            if account == "openai" {
                Err("locked".to_owned())
            } else {
                Ok(())
            }
        };
        let names = ["openai", "a b", "chatgpt/refresh", "gemini"].map(str::to_owned);
        let stayed = super::each_carried(&names, "so.orden.Orden", carry).unwrap_err();
        assert!(stayed.starts_with("openai: locked, a b: "), "{stayed}");
        assert_eq!(*asked.borrow(), ["openai", "chatgpt.refresh", "gemini"]);
        assert_eq!(super::each_carried(&names[2..], "so.orden.Orden", carry), Ok(()));
    }
    #[test]
    fn a_withheld_secret_is_named_so_the_page_cannot_ask_for_it() {
        let kept = withheld("opencode-anthropic", "so.orden.Orden").unwrap();
        assert_eq!(kept, "withheld.opencode-anthropic");
        assert!(filed(&kept, "so.orden.Orden").is_err());
        assert!(withheld("a.b", "so.orden.Orden").is_err());
        assert_eq!(withheld("x", "so.orden.Probe").unwrap(), "withheld.x@so.orden.Probe");
    }
}
