//! A parked editor is always a newly constructed, unbound webview. Never hide
//! the document just closed: it may still have a vault, MCP queue or share.
use crate::{desktop_settings::ProjectSettings, workbench_menu};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, WebviewWindowBuilder};

#[derive(Default)]
enum Phase {
    #[default]
    Active,
    Parked(String),
    Waking(String, bool),
    Quitting,
}

#[derive(Default)]
pub struct Standby(Mutex<Phase>);

impl Standby {
    pub fn parked(&self) -> Option<String> {
        match &*self.0.lock().unwrap() {
            Phase::Parked(label) => Some(label.clone()),
            _ => None,
        }
    }

    pub fn inactive(&self) -> bool {
        !matches!(*self.0.lock().unwrap(), Phase::Active)
    }

    pub fn quitting(&self) {
        *self.0.lock().unwrap() = Phase::Quitting;
    }

    // The first request can arrive either side of a Dock/file open event.
    // Return None while hidden. Consume the startup policy exactly once.
    pub fn startup(&self, label: &str, cold: bool) -> Option<(bool, bool)> {
        let mut state = self.0.lock().unwrap();
        match &*state {
            Phase::Parked(owner) if owner == label => None,
            Phase::Waking(owner, restore) if owner == label => {
                let restore = *restore;
                *state = Phase::Active;
                Some((true, restore))
            }
            _ => Some((cold, cold)),
        }
    }
}

pub fn park(app: &AppHandle, label: String) -> tauri::Result<()> {
    let standby = app.state::<Standby>();
    let mut config = app.config().app.windows[0].clone();
    config.label = label.clone();
    config.visible = false;
    config.focus = false;
    *standby.0.lock().unwrap() = Phase::Parked(label);
    WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(workbench_menu::workbench_page)
        .build()?;
    Ok(())
}

pub fn last_closed(app: &AppHandle) -> bool {
    if app.state::<Standby>().inactive() || !app.state::<ProjectSettings>().preferences().prewarm {
        return false;
    }
    park(app, workbench_menu::next_label("warm-")).is_ok()
}

// Route the file or invitation before issuing the wakeup. If the editor has
// not finished loading its initial request will pick up the queued work.
pub fn wake(app: &AppHandle, restore: bool) -> bool {
    let standby = app.state::<Standby>();
    let Some(label) = standby.parked() else { return false };
    let Some(window) = app.get_webview_window(&label) else { return false };
    // A reopen or file event can arrive without an AppKit focus event.
    // Record the new editor before its first request can bind the document.
    crate::macos_project::focused(&window.as_ref().window());
    *standby.0.lock().unwrap() = Phase::Waking(label, restore);
    if window.show().is_err() {
        *standby.0.lock().unwrap() = Phase::Parked(window.label().to_owned());
        return false;
    }
    let _ = window.set_focus();
    let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-open-request'))");
    true
}

#[test]
fn hidden_editor_never_restores_before_wakeup() {
    for restore in [false, true] {
        let s = Standby(Mutex::new(Phase::Parked("main".into())));
        assert_eq!(s.startup("main", true), None);
        assert!(s.inactive());
        *s.0.lock().unwrap() = Phase::Waking("main".into(), restore);
        assert_eq!(s.startup("other", false), Some((false, false)));
        assert_eq!(s.startup("main", true), Some((true, restore)));
        assert_eq!(s.startup("main", false), Some((false, false)));
        assert!(!s.inactive());
        s.quitting();
        assert!(s.inactive());
        assert!(s.parked().is_none());
    }
}
