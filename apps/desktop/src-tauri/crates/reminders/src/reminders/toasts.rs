use windows::core::HSTRING;
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::DateTime;
use windows::UI::Notifications::{
    ScheduledToastNotification, ToastNotificationManager, ToastNotifier,
};

use super::schedule::System;
use super::{toast, Planned, Words};

const GROUP: &str = "orden.reminders";
const EPOCH_GAP_MS: i64 = 11_644_473_600_000;
pub struct Toasts {
    notifier: ToastNotifier,
}
impl Toasts {
    pub fn of(app_id: &str) -> windows::core::Result<Self> {
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?;
        Ok(Self { notifier })
    }
    fn ours(&self) -> windows::core::Result<Vec<(String, ScheduledToastNotification)>> {
        let listed = self.notifier.GetScheduledToastNotifications()?;
        let count = listed.Size()?;
        let mut found = Vec::new();
        for at in 0..count {
            let Ok(one) = listed.GetAt(at) else {
                continue;
            };
            let group = one.Group().map(|group| group.to_string()).unwrap_or_default();
            let tag = one.Tag().map(|tag| tag.to_string()).unwrap_or_default();
            if group == GROUP && !tag.is_empty() {
                found.push((tag, one));
            }
        }
        Ok(found)
    }
    fn planned(&self, one: &Planned, nonce: &str, words: &Words) -> windows::core::Result<()> {
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(toast::xml(one, nonce, words)))?;
        let when = DateTime { UniversalTime: (one.at + EPOCH_GAP_MS) * 10_000 };
        let scheduled =
            ScheduledToastNotification::CreateScheduledToastNotification(&document, when)?;
        scheduled.SetTag(&HSTRING::from(one.id.as_str()))?;
        scheduled.SetGroup(&HSTRING::from(GROUP))?;
        self.notifier.AddToSchedule(&scheduled)
    }
    fn removed(&self, id: &str) -> windows::core::Result<()> {
        for (tag, one) in self.ours()? {
            if tag == id {
                self.notifier.RemoveFromSchedule(&one)?;
            }
        }
        Ok(())
    }
}
impl System for Toasts {
    fn scheduled(&self) -> Result<Vec<String>, String> {
        let ours = self.ours().map_err(|error| error.message())?;
        Ok(ours.into_iter().map(|(tag, _)| tag).collect())
    }
    fn add(&self, one: &Planned, nonce: &str, words: &Words) -> Result<(), String> {
        self.planned(one, nonce, words).map_err(|error| error.message())
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        self.removed(id).map_err(|error| error.message())
    }
}
