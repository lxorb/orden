use tauri::AppHandle;
use windows::core::{Interface as _, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::{IPropertyValue, TypedEventHandler};
use windows::UI::Notifications::{
    ToastActivatedEventArgs, ToastNotification, ToastNotificationManager,
};

use super::toast::{self, REPLY_ARGUMENT, REPLY_INPUT};
use super::{Notice, Up};

const GROUP: &str = "orden.notices";
pub fn show(
    app: &AppHandle,
    window: &str,
    notice: &Notice,
    quietly: bool,
) -> windows::core::Result<()> {
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(toast::xml(notice)))?;
    let shown = ToastNotification::CreateToastNotification(&document)?;
    shown.SetTag(&HSTRING::from(notice.tag.as_str()))?;
    shown.SetGroup(&HSTRING::from(GROUP))?;
    if quietly {
        shown.SetSuppressPopup(true)?;
    }
    let app_for_press = app.clone();
    let (window, lead) = (window.to_string(), notice.lead.clone());
    let heard =
        TypedEventHandler::<ToastNotification, windows::core::IInspectable>::new(move |_, args| {
            super::answered(&app_for_press, &window, &lead, typed(args.as_ref()));
            Ok(())
        });
    shown.Activated(&heard)?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(
        app.config().identifier.as_str(),
    ))?
    .Show(&shown)
}
fn typed(args: Option<&windows::core::IInspectable>) -> Option<String> {
    let args = args?.cast::<ToastActivatedEventArgs>().ok()?;
    if args.Arguments().ok()? != REPLY_ARGUMENT {
        return None;
    }
    let text = args
        .UserInput()
        .and_then(|input| input.Lookup(&HSTRING::from(REPLY_INPUT)))
        .and_then(|value| value.cast::<IPropertyValue>())
        .and_then(|value| value.GetString())
        .map(|text| text.to_string());
    Some(text.unwrap_or_default())
}
pub fn take_back(app: &AppHandle, gone: &[Up]) {
    for one in gone {
        let _ = ToastNotificationManager::History().and_then(|history| {
            history.RemoveGroupedTagWithId(
                &HSTRING::from(one.tag.as_str()),
                &HSTRING::from(GROUP),
                &HSTRING::from(app.config().identifier.as_str()),
            )
        });
    }
}
pub fn clear_all(app: &AppHandle) {
    let _ = ToastNotificationManager::History().and_then(|history| {
        history.RemoveGroupWithId(
            &HSTRING::from(GROUP),
            &HSTRING::from(app.config().identifier.as_str()),
        )
    });
}
