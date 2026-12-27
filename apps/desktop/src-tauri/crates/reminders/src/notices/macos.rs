use orden_base::Held as _;
use std::ptr::NonNull;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2_foundation::{NSArray, NSString};
use objc2_user_notifications::{
    UNMutableNotificationContent, UNNotification, UNNotificationAction,
    UNNotificationActionOptions, UNNotificationRequest, UNNotificationResponse,
    UNNotificationSound, UNTextInputNotificationAction, UNTextInputNotificationResponse,
    UNUserNotificationCenter,
};
use tauri::AppHandle;

use super::{Notice, Up, UP};
use crate::reminders::macos::{asked_centre, bundled, ids_of, reply_words};

pub const CATEGORY: &str = "orden.notice.reply";
const SEND: &str = "send";
const PREFIX: &str = "notice.";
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
pub fn show(
    app: &AppHandle,
    window: &str,
    notice: &Notice,
    id: &str,
    up: &[Up],
) -> Result<(), String> {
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
    let carried = NSString::from_str(&format!("{window} {}", notice.lead));
    content.setTargetContentIdentifier(Some(&carried));
    removed(up.iter().filter(|one| one.tag == notice.tag).map(name_of));
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&format!("{PREFIX}{id}")),
        &content,
        None,
    );
    centre.addNotificationRequest_withCompletionHandler(&request, None);
    Ok(())
}
pub fn answer(app: &AppHandle, response: &UNNotificationResponse, name: &str) -> bool {
    if !name.starts_with(PREFIX) {
        return false;
    }
    let carried = response.notification().request().content().targetContentIdentifier();
    let carried = carried.map(|one| one.to_string()).unwrap_or_default();
    let (window, lead) = carried.split_once(' ').unwrap_or_default();
    let typed = response.downcast_ref::<UNTextInputNotificationResponse>();
    super::answered(app, window, lead, typed.map(|typed| typed.userText().to_string()));
    true
}
fn name_of(one: &Up) -> String {
    format!("{PREFIX}{}", one.id)
}
fn removed(names: impl Iterator<Item = String>) {
    let names: Vec<_> = names.map(|name| NSString::from_str(&name)).collect();
    if bundled() && !names.is_empty() {
        UNUserNotificationCenter::currentNotificationCenter()
            .removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&names));
    }
}
pub fn take_back(gone: &[Up]) {
    removed(gone.iter().map(name_of));
}
pub fn forget_left() {
    if !bundled() {
        return;
    }
    let found = RcBlock::new(|all: NonNull<NSArray<UNNotification>>| {
        let names = ids_of(all, |one| one.request().identifier());
        let up: Vec<_> = UP.held().iter().flatten().map(name_of).collect();
        removed(names.into_iter().filter(|it| it.starts_with(PREFIX) && !up.contains(it)));
    });
    UNUserNotificationCenter::currentNotificationCenter()
        .getDeliveredNotificationsWithCompletionHandler(&found);
}
