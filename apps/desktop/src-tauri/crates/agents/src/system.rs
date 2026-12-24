use std::collections::BTreeMap;
use std::path::PathBuf;

use tauri::AppHandle;

use crate::approvals::{self, Asking};
use crate::grants::{Grant, Scope};
use crate::verbs::{
    bad, failed, Answer, Category, Code, Display, FilesOp, Store, System, SystemDone, SystemInfo,
    SystemOp,
};
use crate::{files, policy, Caller};

const SCHEMES: [&str; 4] = ["http", "https", "mailto", "tel"];
const SECRET_WORDS: [&str; 7] =
    ["TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "PRIVATE", "COOKIE"];
const SECRET_ENDINGS: [&str; 4] = ["_KEY", "_PAT", "_AUTH", "APIKEY"];
pub fn answer(app: &AppHandle, caller: &Caller, asked: &System) -> Answer {
    if !caller.holds(Scope::Processes) {
        return Answer::error(
            Code::NotGranted,
            "the system needs the processes scope, which the reader grants in Settings > Agents",
        );
    }
    match asked.op {
        SystemOp::Open | SystemOp::Reveal => Answer::of(handed(app, caller, asked)),
        SystemOp::Env => {
            let full = caller.grant().is_none_or(Grant::asks_nothing);
            let (env, withheld) = environment(std::env::vars(), full);
            Answer::ok(SystemDone { env, withheld, ..SystemDone::default() })
        }
        SystemOp::Info => Answer::ok(SystemDone { info: Some(info(app)), ..SystemDone::default() }),
    }
}
fn handed(app: &AppHandle, caller: &Caller, asked: &System) -> Result<Answer, Answer> {
    let target = match (asked.op, asked.url.as_deref(), asked.path.as_deref()) {
        (SystemOp::Open, Some(url), None) => Target::Url(address(url).map_err(bad)?),
        (_, None, Some(path)) => {
            Target::Path(fenced(app, caller, files::absolute(app, path).map_err(bad)?)?)
        }
        (SystemOp::Open, _, _) => return Err(bad("say url or path, one of them")),
        _ => return Err(bad("say path")),
    };
    if let Caller::Agent(grant) = caller {
        on_allowed_site(grant, &target)?;
        question(app, grant, asked.op, &target)?;
    }
    match (&target, asked.op) {
        (Target::Url(url), _) => orden_base::outside::open(url).map_err(|why| why.to_string()),
        (Target::Path(path), SystemOp::Reveal) => {
            tauri_plugin_opener::reveal_item_in_dir(path).map_err(|why| why.to_string())
        }
        (Target::Path(path), _) => orden_base::outside::open(path).map_err(|why| why.to_string()),
    }
    .map_err(failed)?;
    Ok(Answer::ok(SystemDone { opened: Some(target.to_string()), ..SystemDone::default() }))
}
enum Target {
    Url(String),
    Path(PathBuf),
}
impl std::fmt::Display for Target {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Target::Url(url) => out.write_str(url),
            Target::Path(path) => write!(out, "{}", path.display()),
        }
    }
}
fn fenced(app: &AppHandle, caller: &Caller, asked: PathBuf) -> Result<PathBuf, Answer> {
    let mut path = crate::working::on_disk(app, &asked).map_err(bad)?;
    if matches!(caller, Caller::Agent(_)) && path == asked {
        path = files::settled(FilesOp::Read, &asked);
        files::reaches(app, &path)?;
    }
    if std::fs::symlink_metadata(&path).is_err() {
        return Err(bad(format!("there is nothing at {}", path.display())));
    }
    Ok(path)
}
fn address(url: &str) -> Result<String, String> {
    let parsed: tauri::Url = url.trim().parse().map_err(|_| format!("{url} is not an address"))?;
    if !SCHEMES.contains(&parsed.scheme()) {
        return Err(format!(
            "{} addresses are not opened: only {}; a file is opened by its path",
            parsed.scheme(),
            SCHEMES.join(", ")
        ));
    }
    Ok(parsed.to_string())
}
fn on_allowed_site(grant: &Grant, target: &Target) -> Result<(), Answer> {
    let host = match target {
        Target::Url(url) => policy::host_of(url),
        Target::Path(_) => None,
    };
    let hint = ", and the system's browser is the reader's";
    host.map_or(Ok(()), |host| policy::allowed_on(grant, &host, Store::Reader, hint))
        .map_err(|why| Answer::error(Code::SiteDenied, why))
}
fn question(app: &AppHandle, grant: &Grant, op: SystemOp, target: &Target) -> Result<(), Answer> {
    if !grant.asks(Category::Terminal) {
        return Ok(());
    }
    let (word, summary) = match op {
        SystemOp::Reveal => ("reveal", format!("Show {target} in the file manager")),
        _ => ("open", format!("Open {target}")),
    };
    let key = approvals::key("system", &[word, &target.to_string()]);
    approvals::unless_allowed(app, Asking::of(grant, Category::Terminal, summary, key))
}
fn secret(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    SECRET_WORDS.iter().any(|word| name.contains(word))
        || SECRET_ENDINGS.iter().any(|ending| name.ends_with(ending))
        || name == "KEY"
}
fn secret_value(value: &str) -> bool {
    value.trim().parse::<tauri::Url>().is_ok_and(|url| url.password().is_some())
}
fn environment(
    vars: impl Iterator<Item = (String, String)>,
    full: bool,
) -> (BTreeMap<String, String>, Vec<String>) {
    let (kept, env): (BTreeMap<_, _>, BTreeMap<_, _>) =
        vars.partition(|(name, value)| !full && (secret(name) || secret_value(value)));
    (env, kept.into_keys().collect())
}
fn info(app: &AppHandle) -> SystemInfo {
    SystemInfo {
        os: std::env::consts::OS.to_owned(),
        os_version: tauri_plugin_os::version().to_string(),
        arch: std::env::consts::ARCH.to_owned(),
        locale: tauri_plugin_os::locale(),
        app_version: app.package_info().version.to_string(),
        webview: Some("Chromium (CEF)".to_owned()),
        displays: orden_base::screens(app)
            .iter()
            .map(|one| Display {
                name: one.name().cloned(),
                width: one.size().width,
                height: one.size().height,
                scale: one.scale_factor(),
            })
            .collect(),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::grants::{Mode, SiteRule};

    #[test]
    fn a_secret_is_left_out_by_its_name_unless_the_grant_is_full() {
        let open =
            [("HOME", "/home/me"), ("HOMEPAGE", "https://me@a.example/"), ("PATH", "/usr/bin")];
        let secret = [
            ("AWS_SECRET_ACCESS_KEY", "x"),
            ("DATABASE_URL", "postgres://me:pw@db.example/x"),
            ("DB_PASSWORD", "x"),
            ("GH_PAT", "x"),
            ("GITHUB_TOKEN", "ghp_x"),
            ("GOOGLE_APPLICATION_CREDENTIALS", "/x.json"),
            ("MYAPIKEY", "x"),
            ("NPM_AUTH", "x"),
            ("OpenAI_Api_Key", "sk-x"),
            ("SSH_PRIVATE", "x"),
        ];
        let vars = || {
            let all = secret.iter().chain(&open);
            all.map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
        };
        let (env, withheld) = environment(vars(), false);
        assert!(env.keys().eq(open.iter().map(|one| one.0)), "{env:?}");
        assert!(withheld.iter().eq(secret.iter().map(|one| one.0)), "{withheld:?}");
        let (env, withheld) = environment(vars(), true);
        assert_eq!((env.len(), withheld.len()), (13, 0));
    }
    #[test]
    fn only_the_webs_mails_and_telephones_addresses_are_opened() {
        for fine in ["https://a.example/x", "http://a.example", "mailto:me@a.example", "tel:+41"] {
            assert!(address(fine).is_ok(), "{fine}");
        }
        for refused in [
            "file:///etc/passwd",
            "orden://command?id=sign-out",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "ftp://a.example/",
        ] {
            assert!(address(refused).is_err(), "{refused}");
        }
    }
    #[test]
    fn a_site_the_grant_keeps_from_the_reader_s_browser_is_not_opened_there() {
        let grant = Grant {
            sites: [
                ("bank.example".into(), SiteRule::Deny),
                ("mail.example".into(), SiteRule::AgentStore),
                ("ok.example".into(), SiteRule::Allow),
            ]
            .into(),
            ..Grant::own("system-sites".into(), "A")
        };
        let full = Grant { mode: Mode::Autonomous, ..grant.clone() };
        let url = |said: &str| Target::Url(said.to_owned());
        for (grant, refused) in [
            (&grant, "https://bank.example/"),
            (&grant, "https://login.BANK.example./x"),
            (&grant, "https://mail.example/inbox"),
            (&full, "https://bank.example/"),
        ] {
            let said = on_allowed_site(grant, &url(refused));
            let denied = matches!(said, Err(Answer::Error { code: Code::SiteDenied, .. }));
            assert!(denied, "{refused}");
        }
        for fine in [
            url("https://ok.example/"),
            url("https://docs.example/"),
            url("mailto:me@bank.example"),
            url("tel:+41"),
            Target::Path("/tmp/bank.example".into()),
        ] {
            assert_eq!(on_allowed_site(&grant, &fine), Ok(()), "{fine}");
        }
    }
}
