use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::Mutex;
#[cfg(not(feature = "electron"))]
use std::sync::Once;

#[cfg(not(feature = "electron"))]
use block2::RcBlock;
use objc2::rc::Retained;
#[cfg(not(feature = "electron"))]
use objc2::runtime::Bool;
use objc2_foundation::NSString;
#[cfg(not(feature = "electron"))]
use objc2_foundation::{NSArray, NSError};
#[cfg(not(feature = "electron"))]
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNNotificationSound, UNUserNotificationCenter,
};
use objc2_user_notifications::{
    UNNotificationAction, UNNotificationActionOptions, UNNotificationResponse,
    UNTextInputNotificationAction, UNTextInputNotificationResponse,
};
use tauri::AppHandle;

use super::{Act, Notice};

pub const CATEGORY: &str = "orden.notice.reply";
pub(crate) const SEND: &str = "send";
pub(crate) const PREFIX: &str = "notice.";
#[cfg(not(feature = "electron"))]
static ASKED: Once = Once::new();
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
#[cfg(feature = "electron")]
pub fn show(app: &AppHandle, notice: &Notice) -> Result<(), String> {
    if !crate::reminders::macos::bundled() {
        return Err("not a bundle, so no notification centre".into());
    }
    crate::reminders::macos::listen(app);
    crate::helper::show(notice);
    Ok(())
}
#[cfg(feature = "electron")]
pub(crate) fn shown_as(tag: &str, name: &str) -> Option<String> {
    in_showing(|showing| showing.insert(tag.to_string(), name.to_string()))
}
#[cfg(not(feature = "electron"))]
pub fn show(app: &AppHandle, notice: &Notice) -> Result<(), String> {
    use crate::reminders::macos as centre_of;

    if !centre_of::bundled() {
        return Err("not a bundle, so no notification centre".into());
    }
    centre_of::listen(app);
    let centre = UNUserNotificationCenter::currentNotificationCenter();
    ASKED.call_once(|| {
        let asked = RcBlock::new(|_granted: Bool, _error: *mut NSError| {});
        centre.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &asked,
        );
    });
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&notice.title));
    content.setBody(&NSString::from_str(&notice.body));
    content.setThreadIdentifier(&NSString::from_str(&notice.tag));
    if let Some(reply) = &notice.reply {
        centre_of::reply_words(&reply.placeholder, &reply.send);
        content.setCategoryIdentifier(&NSString::from_str(CATEGORY));
    }
    if !notice.silent {
        let sound = UNNotificationSound::defaultSound();
        content.setSound(Some(&*sound));
    }
    let name = format!("{PREFIX}{}", notice.id);
    if let Some(before) = in_showing(|showing| showing.insert(notice.tag.clone(), name.clone())) {
        centre.removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&[
            NSString::from_str(&before),
        ]));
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
    let id = id.split('.').next().unwrap_or(id);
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
pub fn clear(tag: &str) {
    if !crate::reminders::macos::bundled() {
        return;
    }
    if let Some(name) = in_showing(|showing| showing.remove(tag)) {
        gone(vec![name]);
    }
}
pub fn clear_all() {
    if !crate::reminders::macos::bundled() {
        return;
    }
    let names: Vec<String> = in_showing(|showing| showing.drain().map(|(_, name)| name).collect());
    if !names.is_empty() {
        gone(names);
    }
}
#[cfg(feature = "electron")]
fn gone(names: Vec<String>) {
    crate::helper::clear(names);
}
#[cfg(not(feature = "electron"))]
fn gone(names: Vec<String>) {
    let names: Vec<Retained<NSString>> =
        names.iter().map(|name| NSString::from_str(name)).collect();
    UNUserNotificationCenter::currentNotificationCenter()
        .removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&names));
}
