use std::io::{Read as _, Write as _};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, ProtocolObject};
use objc2::{define_class, msg_send, AllocAnyThread as _, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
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
    UNTextInputNotificationAction, UNTextInputNotificationResponse,
    UNTimeIntervalNotificationTrigger, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};

use crate::said::{self, Answer, Category, Job, Request};

const ALLOWED_WITHIN: Duration = Duration::from_secs(600);
const SETTLED_WITHIN: Duration = Duration::from_secs(5);
const CLICK_WITHIN: Duration = Duration::from_secs(4);
static SHELL: OnceLock<PathBuf> = OnceLock::new();
static TAKEN: AtomicBool = AtomicBool::new(false);

pub fn main() -> i32 {
    if std::env::var_os(said::ASKED).is_some() {
        return job();
    }
    click()
}
#[allow(unsafe_code)]
#[link(name = "CoreServices", kind = "framework")]
unsafe extern "C" {
    fn LSRegisterURL(url: *const std::ffi::c_void, update: u8) -> i32;
}
#[allow(unsafe_code)]
fn made_known() {
    let url = NSBundle::mainBundle().bundleURL();
    let said = unsafe { LSRegisterURL(Retained::as_ptr(&url).cast(), 0) };
    if said != 0 {
        eprintln!("orden-notify: Launch Services did not take the notifier: {said}");
    }
}
fn job() -> i32 {
    made_known();
    let mut said = Vec::new();
    let job = std::io::stdin().read_to_end(&mut said).ok().and_then(|_| {
        serde_json::from_slice::<Job>(&said).map_err(|error| eprintln!("{error}")).ok()
    });
    let Some(job) = job else {
        eprintln!("orden-notify: the job does not read as one");
        return 2;
    };
    let answer = did(&job);
    let mut out = std::io::stdout();
    let written = serde_json::to_writer(&mut out, &answer).is_ok() && out.flush().is_ok();
    i32::from(!written)
}
fn did(job: &Job) -> Answer {
    let centre = UNUserNotificationCenter::currentNotificationCenter();
    let mut answer = Answer::default();
    if job.allow {
        answer.allowed = Some(allowed(&centre));
    }
    if let Some(categories) = &job.categories {
        categorise(&centre, categories);
    }
    if !job.gone.is_empty() {
        centre.removeDeliveredNotificationsWithIdentifiers(&names(&job.gone));
    }
    if !job.unplanned.is_empty() {
        centre.removePendingNotificationRequestsWithIdentifiers(&names(&job.unplanned));
    }
    answer.added = job.add.iter().filter(|one| added(&centre, &request_of(one))).count();
    if job.pending {
        answer.pending = pending(&centre);
    }
    settled(&centre);
    answer
}
fn names(names: &[String]) -> Retained<NSArray<NSString>> {
    let names: Vec<Retained<NSString>> =
        names.iter().map(|name| NSString::from_str(name)).collect();
    NSArray::from_retained_slice(&names)
}
fn allowed(centre: &UNUserNotificationCenter) -> bool {
    let (said, heard) = mpsc::channel();
    let asked = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
        let _ = said.send(());
    });
    centre.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
        &asked,
    );
    let _ = heard.recv_timeout(ALLOWED_WITHIN);
    let (said, heard) = mpsc::channel();
    let answer = RcBlock::new(move |settings: std::ptr::NonNull<UNNotificationSettings>| {
        let _ = said.send(status_of(settings));
    });
    centre.getNotificationSettingsWithCompletionHandler(&answer);
    heard.recv_timeout(SETTLED_WITHIN).ok() != Some(UNAuthorizationStatus::Denied)
}
#[allow(unsafe_code)]
fn status_of(settings: std::ptr::NonNull<UNNotificationSettings>) -> UNAuthorizationStatus {
    unsafe { settings.as_ref() }.authorizationStatus()
}
fn categorise(centre: &UNUserNotificationCenter, categories: &[Category]) {
    let made: Vec<Retained<UNNotificationCategory>> = categories
        .iter()
        .map(|category| {
            let actions: Vec<Retained<UNNotificationAction>> = category
                .actions
                .iter()
                .map(|action| {
                    let id = NSString::from_str(&action.id);
                    let title = NSString::from_str(&action.title);
                    let options = UNNotificationActionOptions::empty();
                    match &action.placeholder {
                        Some(placeholder) => Retained::into_super(
                            UNTextInputNotificationAction::actionWithIdentifier_title_options_textInputButtonTitle_textInputPlaceholder(
                                &id,
                                &title,
                                options,
                                &title,
                                &NSString::from_str(placeholder),
                            ),
                        ),
                        None => UNNotificationAction::actionWithIdentifier_title_options(&id, &title, options),
                    }
                })
                .collect();
            UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
                &NSString::from_str(&category.id),
                &NSArray::from_retained_slice(&actions),
                &NSArray::new(),
                UNNotificationCategoryOptions::empty(),
            )
        })
        .collect();
    centre.setNotificationCategories(&NSSet::from_retained_slice(&made));
}
fn request_of(one: &Request) -> Retained<UNNotificationRequest> {
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&one.title));
    content.setBody(&NSString::from_str(&one.body));
    if let Some(thread) = &one.thread {
        content.setThreadIdentifier(&NSString::from_str(thread));
    }
    if let Some(category) = &one.category {
        content.setCategoryIdentifier(&NSString::from_str(category));
    }
    if one.sound {
        let sound = UNNotificationSound::defaultSound();
        content.setSound(Some(&*sound));
    }
    let trigger = one.at.map(|at| {
        #[allow(clippy::cast_precision_loss)]
        let date = NSDate::dateWithTimeIntervalSince1970(at as f64 / 1000.0);
        let units = NSCalendarUnit::Year
            | NSCalendarUnit::Month
            | NSCalendarUnit::Day
            | NSCalendarUnit::Hour
            | NSCalendarUnit::Minute;
        let parts = NSCalendar::currentCalendar().components_fromDate(units, &date);
        UNCalendarNotificationTrigger::triggerWithDateMatchingComponents_repeats(&parts, false)
    });
    let trigger: Option<&UNNotificationTrigger> = trigger.as_deref().map(|one| &**one);
    UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&one.id),
        &content,
        trigger,
    )
}
fn added(centre: &UNUserNotificationCenter, request: &UNNotificationRequest) -> bool {
    let (said, heard) = mpsc::channel();
    let done = RcBlock::new(move |error: *mut NSError| {
        let _ = said.send(error.is_null());
    });
    centre.addNotificationRequest_withCompletionHandler(request, Some(&*done));
    heard.recv_timeout(SETTLED_WITHIN).unwrap_or(false)
}
fn pending(centre: &UNUserNotificationCenter) -> Vec<String> {
    let (said, heard) = mpsc::channel();
    let answer =
        RcBlock::new(move |requests: std::ptr::NonNull<NSArray<UNNotificationRequest>>| {
            let _ = said.send(ids_of(requests));
        });
    centre.getPendingNotificationRequestsWithCompletionHandler(&answer);
    heard.recv_timeout(SETTLED_WITHIN).unwrap_or_default()
}
#[allow(unsafe_code)]
fn ids_of(requests: std::ptr::NonNull<NSArray<UNNotificationRequest>>) -> Vec<String> {
    let requests = unsafe { requests.as_ref() };
    requests.iter().map(|request| request.identifier().to_string()).collect()
}
fn settled(centre: &UNUserNotificationCenter) {
    let (said, heard) = mpsc::channel();
    let answer = RcBlock::new(move |_shown: std::ptr::NonNull<NSArray<UNNotification>>| {
        let _ = said.send(());
    });
    centre.getDeliveredNotificationsWithCompletionHandler(&answer);
    let _ = heard.recv_timeout(SETTLED_WITHIN);
}
define_class!(
    #[unsafe(super(NSObject))]
    #[name = "OrdenNotify"]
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
            clicked(response);
            completion.call(());
        }
    }
);
#[allow(unsafe_code)]
fn delegate() -> Retained<Delegate> {
    let made = Delegate::alloc();
    unsafe { msg_send![made, init] }
}
fn click() -> i32 {
    let Some(shell) = std::env::current_exe().ok().and_then(|exe| said::shell_around(&exe)) else {
        eprintln!("orden-notify: not inside Orden");
        return 2;
    };
    let _ = SHELL.set(shell.clone());
    std::thread::spawn(move || {
        std::thread::sleep(CLICK_WITHIN);
        if !TAKEN.load(Ordering::SeqCst) {
            opened(&shell, None);
        }
    });
    let Some(main) = MainThreadMarker::new() else {
        return 2;
    };
    let centre = UNUserNotificationCenter::currentNotificationCenter();
    let kept = delegate();
    centre.setDelegate(Some(ProtocolObject::from_ref(&*kept)));
    let app = NSApplication::sharedApplication(main);
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    app.run();
    0
}
fn clicked(response: &UNNotificationResponse) {
    let Some(shell) = SHELL.get().cloned() else {
        return;
    };
    if TAKEN.swap(true, Ordering::SeqCst) {
        return;
    }
    let request = response.notification().request();
    let name = request.identifier().to_string();
    let action = response.actionIdentifier().to_string();
    if let Some(minutes) = said::snoozed_for(&action) {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_millis());
        let trigger = UNTimeIntervalNotificationTrigger::triggerWithTimeInterval_repeats(
            f64::from(minutes) * 60.0,
            false,
        );
        let trigger: &UNNotificationTrigger = &trigger;
        let again = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&said::snoozed_name(&name, now)),
            &request.content(),
            Some(trigger),
        );
        let done =
            RcBlock::new(|error: *mut NSError| std::process::exit(i32::from(!error.is_null())));
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&again, Some(&*done));
        return;
    }
    let typed = response
        .downcast_ref::<UNTextInputNotificationResponse>()
        .map(|typed| typed.userText().to_string());
    let link = said::link(&name, &action, typed.as_deref());
    std::thread::spawn(move || {
        settled(&UNUserNotificationCenter::currentNotificationCenter());
        opened(&shell, link.as_deref());
    });
}
fn opened(shell: &std::path::Path, link: Option<&str>) -> ! {
    let mut open = Command::new("/usr/bin/open");
    match link {
        Some(link) => open.arg("-a").arg(shell).arg(link),
        None => open.arg(shell),
    };
    let done = open.status().is_ok_and(|status| status.success());
    std::process::exit(if done { 0 } else { 2 });
}
