use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

tauri::ios_plugin_binding!(init_plugin_orden_reminders);

pub fn init<R: Runtime>() -> TauriPlugin<R, Option<serde_json::Value>> {
    Builder::<R, Option<serde_json::Value>>::new(crate::NAME)
        .setup(|_app, api| {
            if api.config().is_none() {
                return Ok(());
            }
            let handle = api.register_ios_plugin(init_plugin_orden_reminders)?;
            #[cfg(feature = "probe")]
            probe::start(handle);
            #[cfg(not(feature = "probe"))]
            drop(handle);
            Ok(())
        })
        .build()
}

#[cfg(feature = "probe")]
mod probe {
    use serde_json::{json, Value};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::plugin::PluginHandle;
    use tauri::Runtime;

    const DAY: u64 = 86_400;

    fn alarm(id: &str, at: u64, every: Option<&str>) -> Value {
        let mut one = json!({
            "id": id, "at": at * 1000, "title": "Probe", "body": "Due today",
            "space": "", "path": id, "hash": "", "line": 0
        });
        if let Some(every) = every {
            one["every"] = json!(every);
        }
        one
    }

    pub fn start<R: Runtime>(handle: PluginHandle<R>) {
        if !std::env::args().any(|one| one == crate::PROBE_ARGUMENT) {
            return;
        }
        orden_base::lane::aside(move || {
            std::thread::sleep(Duration::from_secs(3));
            let now =
                SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
            let plan = json!({
                "reminders": [
                    alarm("probe-once", now + 3 * DAY, None),
                    alarm("probe-daily", now + 2 * DAY + 1800, Some("day")),
                    alarm("probe-past", now - DAY, None)
                ],
                "words": { "done": "Done", "snooze": "Snooze", "channel": "Reminders" }
            });
            let scheduled = handle.run_mobile_plugin::<Value>("schedule", plan.clone());
            let pending = handle.run_mobile_plugin::<Value>("pending", json!({}));
            let report = json!({
                "now": now * 1000,
                "planned": plan,
                "scheduled": scheduled.as_ref().err().map(ToString::to_string),
                "pending": pending.as_ref().ok(),
                "failed": pending.as_ref().err().map(ToString::to_string),
            });
            let home = std::env::var("HOME").unwrap_or_default();
            let into =
                std::path::Path::new(&home).join("Library/Caches/orden-reminders-probe.json");
            if let Err(error) = std::fs::write(&into, report.to_string()) {
                eprintln!("orden: the reminders probe could not write {}: {error}", into.display());
            }
        });
    }
}
