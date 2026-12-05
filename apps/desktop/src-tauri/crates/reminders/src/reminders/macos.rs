use orden_base::Held as _;
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, ProtocolObject};
use objc2::{define_class, msg_send, AllocAnyThread as _};
use objc2_foundation::{
    NSArray, NSBundle, NSCalendar, NSCalendarUnit, NSDate, NSError, NSObjectProtocol, NSSet,
    NSString,
};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNCalendarNotificationTrigger,
    UNMutableNotificationContent, UNNotification, UNNotificationAction,
    UNNotificationActionOptions, UNNotificationCategory, UNNotificationCategoryOptions,
    UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse,
    UNNotificationSettings, UNNotificationSound, UNNotificationTrigger,
    UNTimeIntervalNotificationTrigger, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};
use tauri::AppHandle;

use super::link::Act;
use super::schedule::System;
use super::{Planned, Words};

const CATEGORY: &str = "orden.reminder";
const DONE: &str = "done";
const LATER: &str = "snooze-15";
const HOUR: &str = "snooze-60";
const PATIENCE: Duration = Duration::from_secs(2);
static APP: OnceLock<AppHandle> = OnceLock::new();
static WORDS: Mutex<Said> = Mutex::new((None, None));
pub(crate) type Said = (Option<Words>, Option<(String, String)>);
#[cfg(feature = "electron")]
pub(crate) fn said() -> Said {
    WORDS.held().clone()
}
#[cfg(feature = "electron")]
pub(crate) fn say(said: Said) {
    *WORDS.held() = said;
}
pub fn bundled() -> bool {
    NSBundle::mainBundle().bundleIdentifier().is_some()
}
define_class!(
    #[unsafe(super(NSObject))]
    #[name = "OrdenReminders"]
    struct Delegate;
    unsafe impl NSObjectProtocol for Delegate {}
    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _center: &UNUserNotificationCenter,
            _notification: &UNNotification,
            completion: &block2::DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            completion.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn did_receive(
            &self,
            _center: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            completion: &block2::DynBlock<dyn Fn()>,
        ) {
            answered(response);
            completion.call(());
        }
    }
);
#[allow(unsafe_code)]
fn delegate() -> Retained<Delegate> {
    let made = Delegate::alloc();
    unsafe { msg_send![made, init] }
}
#[cfg(not(feature = "electron"))]
pub fn listen(app: &AppHandle) {
    if !bundled() || APP.set(app.clone()).is_err() {
        return;
    }
    delegated();
}
#[cfg(feature = "electron")]
pub fn listen(_app: &AppHandle) {}
pub(crate) fn delegated() {
    let centre = UNUserNotificationCenter::currentNotificationCenter();
    let kept = delegate();
    centre.setDelegate(Some(ProtocolObject::from_ref(&*kept)));
    std::mem::forget(kept);
}
fn answered(response: &UNNotificationResponse) {
    #[cfg(feature = "electron")]
    if crate::helper::clicked(response) {
        return;
    }
    let Some(app) = APP.get() else {
        return;
    };
    let request = response.notification().request();
    let id = request.identifier().to_string();
    if crate::notices::macos::answer(app, response, &id) {
        return;
    }
    let action = response.actionIdentifier().to_string();
    if snoozed(&request, &action) {
        return;
    }
    let id = id.split('-').next().unwrap_or(&id).to_string();
    match action.as_str() {
        DONE => super::pressed_by_id(app, Act::Done, &id),
        _ => super::pressed_by_id(app, Act::Open, &id),
    }
}
pub(crate) fn snoozed(request: &UNNotificationRequest, action: &str) -> bool {
    if action != LATER && action != HOUR {
        return false;
    }
    let id = request.identifier().to_string();
    let id = id.split('-').next().unwrap_or(&id);
    let minutes = if action == HOUR { 60.0 } else { 15.0 };
    let trigger =
        UNTimeIntervalNotificationTrigger::triggerWithTimeInterval_repeats(minutes * 60.0, false);
    let trigger: &UNNotificationTrigger = &trigger;
    let again = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&format!("{id}-{}", super::now_ms())),
        &request.content(),
        Some(trigger),
    );
    UNUserNotificationCenter::currentNotificationCenter()
        .addNotificationRequest_withCompletionHandler(&again, None);
    true
}
#[cfg(feature = "electron")]
pub(crate) fn done_word(action: &str) -> Option<Act> {
    (action != LATER && action != HOUR).then_some(if action == DONE {
        Act::Done
    } else {
        Act::Open
    })
}
pub fn reply_words(placeholder: &str, send: &str) {
    let wanted = Some((placeholder.to_string(), send.to_string()));
    {
        let mut words = WORDS.held();
        if words.1 == wanted {
            return;
        }
        words.1 = wanted;
    }
    #[cfg(not(feature = "electron"))]
    categorise(&UNUserNotificationCenter::currentNotificationCenter());
}
pub(crate) fn categorise(centre: &UNUserNotificationCenter) {
    let (reminders, reply) = WORDS.held().clone();
    let category = |id: &str, actions: &[Retained<UNNotificationAction>]| {
        UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
            &NSString::from_str(id),
            &NSArray::from_retained_slice(actions),
            &NSArray::new(),
            UNNotificationCategoryOptions::empty(),
        )
    };
    let mut categories = Vec::new();
    if let Some(words) = reminders {
        let action = |id: &str, title: &str| {
            UNNotificationAction::actionWithIdentifier_title_options(
                &NSString::from_str(id),
                &NSString::from_str(title),
                UNNotificationActionOptions::empty(),
            )
        };
        categories.push(category(
            CATEGORY,
            &[
                action(DONE, &words.done),
                action(LATER, &format!("{} {}", words.snooze, words.minutes)),
                action(HOUR, &format!("{} {}", words.snooze, words.hour)),
            ],
        ));
    }
    if let Some((placeholder, send)) = reply {
        categories.push(category(
            crate::notices::macos::CATEGORY,
            &[crate::notices::macos::reply_action(&placeholder, &send)],
        ));
    }
    centre.setNotificationCategories(&NSSet::from_retained_slice(&categories));
}
pub struct Requests {
    centre: Retained<UNUserNotificationCenter>,
    #[cfg(feature = "electron")]
    named: std::cell::RefCell<Vec<String>>,
}
impl Requests {
    #[cfg(not(feature = "electron"))]
    pub fn start(app: &AppHandle, words: &Words) -> Result<Self, String> {
        if !bundled() {
            return Err("not a bundle, so no notification centre".into());
        }
        listen(app);
        Self::begin(words)
    }
    pub(crate) fn begin(words: &Words) -> Result<Self, String> {
        let centre = UNUserNotificationCenter::currentNotificationCenter();
        let asked = RcBlock::new(|_granted: Bool, _error: *mut NSError| {});
        centre.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &asked,
        );
        WORDS.held().0 = Some(words.clone());
        categorise(&centre);
        if authorization(&centre) == Some(UNAuthorizationStatus::Denied) {
            return Err("notifications are turned off for Orden".into());
        }
        Ok(Self {
            centre,
            #[cfg(feature = "electron")]
            named: std::cell::RefCell::default(),
        })
    }
}
fn authorization(centre: &UNUserNotificationCenter) -> Option<UNAuthorizationStatus> {
    let (said, heard) = mpsc::channel();
    let answer = RcBlock::new(move |settings: std::ptr::NonNull<UNNotificationSettings>| {
        let _ = said.send(status_of(settings));
    });
    centre.getNotificationSettingsWithCompletionHandler(&answer);
    heard.recv_timeout(PATIENCE).ok()
}
impl System for Requests {
    fn scheduled(&self) -> Result<Vec<String>, String> {
        let (said, heard) = mpsc::channel();
        let answer =
            RcBlock::new(move |requests: std::ptr::NonNull<NSArray<UNNotificationRequest>>| {
                let ids = ids_of(requests);
                let _ = said.send(ids);
            });
        self.centre.getPendingNotificationRequestsWithCompletionHandler(&answer);
        let ids = heard
            .recv_timeout(PATIENCE)
            .map_err(|_| "the notification centre did not say what it holds".to_string())?;
        let ids = ids.into_iter().filter(|id| !id.contains('-'));
        #[cfg(feature = "electron")]
        let ids = {
            let ids: Vec<String> = ids.collect();
            self.named.replace(ids.clone());
            ids.into_iter().map(|id| id.split('.').next().unwrap_or(&id).to_string())
        };
        Ok(ids.collect())
    }
    fn add(&self, one: &Planned, nonce: &str, _words: &Words) -> Result<(), String> {
        #[cfg(feature = "electron")]
        let name = format!("{}.{nonce}", one.id);
        #[cfg(not(feature = "electron"))]
        let name = {
            let _ = nonce;
            one.id.clone()
        };
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&one.title));
        content.setBody(&NSString::from_str(&one.body));
        content.setCategoryIdentifier(&NSString::from_str(CATEGORY));
        let sound = UNNotificationSound::defaultSound();
        content.setSound(Some(&*sound));
        #[allow(clippy::cast_precision_loss)]
        let seconds = one.at as f64 / 1000.0;
        let date = NSDate::dateWithTimeIntervalSince1970(seconds);
        let units = NSCalendarUnit::Year
            | NSCalendarUnit::Month
            | NSCalendarUnit::Day
            | NSCalendarUnit::Hour
            | NSCalendarUnit::Minute;
        let parts = NSCalendar::currentCalendar().components_fromDate(units, &date);
        let trigger =
            UNCalendarNotificationTrigger::triggerWithDateMatchingComponents_repeats(&parts, false);
        let trigger: &UNNotificationTrigger = &trigger;
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&name),
            &content,
            Some(trigger),
        );
        self.centre.addNotificationRequest_withCompletionHandler(&request, None);
        Ok(())
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        #[cfg(feature = "electron")]
        let named: Vec<Retained<NSString>> = self
            .named
            .borrow()
            .iter()
            .filter(|name| name.split('.').next() == Some(id))
            .map(|name| NSString::from_str(name))
            .collect();
        #[cfg(not(feature = "electron"))]
        let named = [NSString::from_str(id)];
        let ids = NSArray::from_retained_slice(&named);
        self.centre.removePendingNotificationRequestsWithIdentifiers(&ids);
        Ok(())
    }
}
#[allow(unsafe_code)]
fn status_of(settings: std::ptr::NonNull<UNNotificationSettings>) -> UNAuthorizationStatus {
    unsafe { settings.as_ref() }.authorizationStatus()
}
#[allow(unsafe_code)]
fn ids_of(requests: std::ptr::NonNull<NSArray<UNNotificationRequest>>) -> Vec<String> {
    let requests = unsafe { requests.as_ref() };
    requests.iter().map(|request| request.identifier().to_string()).collect()
}
