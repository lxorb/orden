use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::Mutex;

use objc2::rc::Retained;
use objc2_foundation::{NSArray, NSString};
use objc2_user_notifications::{
    UNMutableNotificationContent, UNNotificationAction, UNNotificationActionOptions,
    UNNotificationRequest, UNNotificationResponse, UNNotificationSound,
    UNTextInputNotificationAction, UNTextInputNotificationResponse, UNUserNotificationCenter,
};
use tauri::AppHandle;

use super::{Act, Notice};
use crate::reminders::macos::{asked_centre, bundled, reply_words};

pub const CATEGORY: &str = "orden.notice.reply";
const SEND: &str = "send";
const PREFIX: &str = "notice.";
static SHOWING: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
fn in_showing<T>(alter: impl FnOnce(&mut HashMap<String, String>) -> T) -> T {
    let mut held = SHOWING.held();
    alter(held.get_or_insert_with(HashMap::new))
}
pub fn reply_action(placeholder: &str, send: &str) -> Retained<UNNotificationAction> {
    let action =
        UNTextInputNotificationAction::actionWithIdentifier_title_options_textInputButtonTitle_textInputPlaceholder(
            &NSString::from_str(SEND),
            &NSString::from_str(send),
            UNNotificationActionOptions::empty(),
            &NSString::from_str(send),
            &NSString::from_str(placeholder),
        );
    Retained::into_super(action)
}
pub fn show(app: &AppHandle, notice: &Notice) -> Result<(), String> {
    let centre = asked_centre(app)?;
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&notice.title));
    content.setBody(&NSString::from_str(&notice.body));
    content.setThreadIdentifier(&NSString::from_str(&notice.tag));
    if let Some(reply) = &notice.reply {
        reply_words(&reply.placeholder, &reply.send);
        content.setCategoryIdentifier(&NSString::from_str(CATEGORY));
    }
    if !notice.silent {
        let sound = UNNotificationSound::defaultSound();
        content.setSound(Some(&*sound));
    }
    let name = format!("{PREFIX}{}", notice.id);
    if let Some(before) = in_showing(|showing| showing.insert(notice.tag.clone(), name.clone())) {
        taken_back(&centre, &[before]);
    }
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&name),
        &content,
        None,
    );
    centre.addNotificationRequest_withCompletionHandler(&request, None);
    Ok(())
}
pub fn answer(app: &AppHandle, response: &UNNotificationResponse, name: &str) -> bool {
    let Some(id) = name.strip_prefix(PREFIX) else {
        return false;
    };
    let action = response.actionIdentifier().to_string();
    if action == SEND {
        let text = response
            .downcast_ref::<UNTextInputNotificationResponse>()
            .map(|typed| typed.userText().to_string());
        super::answered(app, id, Act::Reply, text);
    } else {
        super::answered(app, id, Act::Open, None);
        if let (None, Some(host)) = (orden_base::labels::host(app), crate::reminders::host()) {
            (host.reopen)(app);
        }
    }
    true
}
fn taken_back(centre: &UNUserNotificationCenter, names: &[String]) {
    let names: Vec<_> = names.iter().map(|name| NSString::from_str(name)).collect();
    centre.removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&names));
}
pub fn clear(tag: &str) {
    cleared(in_showing(|showing| showing.remove(tag)).into_iter().collect());
}
pub fn clear_all() {
    cleared(in_showing(|showing| showing.drain().map(|(_, name)| name).collect()));
}
fn cleared(names: Vec<String>) {
    if bundled() && !names.is_empty() {
        taken_back(&UNUserNotificationCenter::currentNotificationCenter(), &names);
    }
}
