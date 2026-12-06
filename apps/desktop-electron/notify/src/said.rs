use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const ASKED: &str = "ORDEN_NOTIFY";
const LINK: &str = "orden://notified";
const SNOOZE: &str = "snooze-";
const LONGEST: usize = 160;

#[derive(Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Job {
    pub allow: bool,
    pub categories: Option<Vec<Category>>,
    pub gone: Vec<String>,
    pub unplanned: Vec<String>,
    pub add: Vec<Request>,
    pub pending: bool,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Category {
    pub id: String,
    pub actions: Vec<Action>,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub placeholder: Option<String>,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub id: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub thread: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub sound: bool,
    #[serde(default)]
    pub at: Option<i64>,
}
#[derive(Debug, Default, Serialize)]
pub struct Answer {
    pub allowed: Option<bool>,
    pub added: usize,
    pub pending: Vec<String>,
}
fn plain(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= LONGEST
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}
pub fn link(name: &str, action: &str, typed: Option<&str>) -> Option<String> {
    if !plain(name) || !plain(action) {
        return None;
    }
    let mut link = format!("{LINK}?id={name}&act={action}");
    if let Some(typed) = typed {
        link.push_str("&t=");
        for byte in typed.bytes() {
            let _ = write!(link, "{byte:02x}");
        }
    }
    Some(link)
}
pub fn snoozed_for(action: &str) -> Option<u32> {
    action.strip_prefix(SNOOZE)?.parse().ok().filter(|minutes| (1..=1440).contains(minutes))
}
pub fn snoozed_name(name: &str, now_ms: u128) -> String {
    format!("{}-{now_ms}", name.split('-').next().unwrap_or(name))
}
pub fn shell_around(exe: &Path) -> Option<PathBuf> {
    let helper = exe.parent()?.parent()?.parent()?;
    let frameworks = helper.parent()?;
    let shell = frameworks.parent()?.parent()?;
    let app = |path: &Path| path.extension().is_some_and(|extension| extension == "app");
    (frameworks.file_name()? == "Frameworks" && app(helper) && app(shell))
        .then(|| shell.to_path_buf())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_click_becomes_a_link_with_its_words_in_hex() {
        assert_eq!(
            link("notice.00ff.abcd", "send", Some("ok, à")).as_deref(),
            Some("orden://notified?id=notice.00ff.abcd&act=send&t=6f6b2c20c3a0")
        );
        assert_eq!(
            link("a1.b2", "com.apple.UNNotificationDefaultActionIdentifier", None).as_deref(),
            Some("orden://notified?id=a1.b2&act=com.apple.UNNotificationDefaultActionIdentifier")
        );
    }
    #[test]
    fn a_name_or_action_that_could_break_the_link_makes_none() {
        assert_eq!(link("a&b", "open", None), None);
        assert_eq!(link("a", "open?x", None), None);
        assert_eq!(link("", "open", None), None);
        assert_eq!(link(&"a".repeat(LONGEST + 1), "open", None), None);
    }
    #[test]
    fn only_a_snooze_action_names_minutes() {
        assert_eq!(snoozed_for("snooze-15"), Some(15));
        assert_eq!(snoozed_for("snooze-60"), Some(60));
        assert_eq!(snoozed_for("snooze-0"), None);
        assert_eq!(snoozed_for("snooze-x"), None);
        assert_eq!(snoozed_for("done"), None);
    }
    #[test]
    fn a_snoozed_copy_keeps_the_first_name() {
        assert_eq!(snoozed_name("a1.b2", 7), "a1.b2-7");
        assert_eq!(snoozed_name("a1.b2-5", 7), "a1.b2-7");
    }
    #[test]
    fn the_shell_is_the_app_around_the_helper() {
        let exe = Path::new(
            "/A/Orden.app/Contents/Frameworks/orden-notify.app/Contents/MacOS/orden-notify",
        );
        assert_eq!(shell_around(exe), Some(PathBuf::from("/A/Orden.app")));
        assert_eq!(shell_around(Path::new("/usr/local/bin/orden-notify")), None);
    }
    #[test]
    fn a_job_reads_with_its_parts_left_out() {
        let job: Job =
            serde_json::from_str(r#"{"add":[{"id":"x","title":"t","body":"b","at":5}]}"#)
                .expect("a job");
        assert!(!job.allow && !job.pending && job.categories.is_none());
        assert_eq!(job.add[0].at, Some(5));
        assert!(serde_json::from_str::<Job>(r#"{"other":1}"#).is_err());
    }
}
