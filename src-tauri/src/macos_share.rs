//! Invitations stay in native memory. The editor's existing startup request
//! wakes just the intended workbench, including on a cold URL launch.
use crate::collaboration::{Action, Invite, Sharing};
use crate::workbench_menu::{new_project, next_label, workbench_page};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Manager, Webview};

#[derive(Default)]
struct Windows {
    main_ready: bool,
    rooms: HashMap<String, Arc<Sharing>>,
}

#[derive(Default)]
pub struct Shares(Mutex<Windows>);

impl Shares {
    fn reserve(&self, invite: Invite, launch: bool) -> String {
        let mut windows = self.0.lock().unwrap();
        let label = if launch && !windows.main_ready && !windows.rooms.contains_key("main") {
            "main".to_owned()
        } else {
            next_label("join-")
        };
        let room = Arc::new(Sharing::default());
        room.invite(invite);
        windows.rooms.insert(label.clone(), room);
        label
    }

    pub fn ready(&self, label: &str) -> bool {
        let mut windows = self.0.lock().unwrap();
        if label == "main" {
            windows.main_ready = true;
        }
        windows.rooms.get(label).is_some_and(|room| room.has_invitation())
    }

    pub fn active(&self, label: &str) -> bool {
        self.0.lock().unwrap().rooms.get(label).is_some_and(|room| room.active())
    }

    pub fn forget(&self, label: &str) {
        let mut windows = self.0.lock().unwrap();
        if label == "main" {
            windows.main_ready = true;
        }
        if let Some(room) = windows.rooms.remove(label) {
            // A pending Receive also holds an Arc. Abort the task explicitly
            // so the receiver wakes and the port can be released.
            room.reset();
        }
    }
}

fn open(app: &AppHandle, invite: Invite, launch: bool) -> Result<(), String> {
    let shares = app.state::<Shares>();
    if launch {
        if let Some(label) = app.state::<super::macos_standby::Standby>().parked() {
            let room = Arc::new(Sharing::default());
            room.invite(invite);
            shares.0.lock().unwrap().rooms.insert(label, room);
            super::macos_standby::wake(app, false);
            return Ok(());
        }
    }
    let label = shares.reserve(invite, launch);
    if label != "main" {
        if let Err(error) = new_project(app, &label) {
            shares.forget(&label);
            return Err(error.to_string());
        }
    }
    Ok(())
}

pub fn opened(app: &AppHandle, urls: Vec<tauri::Url>) {
    for url in urls {
        if let Ok(invite) = Invite::parse(url.as_str()) {
            let _ = open(app, invite, true);
        }
    }
}

#[tauri::command]
pub async fn desktop_share(webview: Webview, action: Action) -> Result<Value, String> {
    // Opening a window, connecting and changing network exposure require
    // the active workbench. Synchronization must continue in other windows.
    match &action {
        Action::Host { .. }
        | Action::Join { .. }
        | Action::Open { .. }
        | Action::OpenLocal { .. }
        | Action::Mapping { .. }
        | Action::Forward { .. } => {
            super::macos::authorize(&webview)?;
            if super::macos_project::is_private(webview.app_handle(), webview.label()) {
                return Err("加密画板不允许共享。".into());
            }
        }
        _ if !webview.url().is_ok_and(|url| workbench_page(&url)) => {
            return Err("请在当前工作台窗口操作。".into());
        }
        _ => {}
    }
    let app = webview.app_handle();
    let shares = app.state::<Shares>();
    let room = {
        let mut windows = shares.0.lock().unwrap();
        windows.rooms
            .entry(webview.label().to_owned())
            .or_default()
            .clone()
    };
    let invite = match action {
        Action::Open { link } => Invite::parse(&link)?,
        Action::OpenLocal { id } => room.local_member(&id)?,
        other => return room.handle(other).await,
    };
    open(app, invite, false)?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_and_running_invitations_stay_in_their_own_window() {
        let shares = Shares::default();
        let link = || Invite::loopback(45870, [7; 32]);
        assert_eq!(shares.reserve(link(), true), "main");
        let next = shares.reserve(link(), true);
        assert!(next.starts_with("project-join-"));
        assert!(shares.ready("main"));
        assert!(!shares.ready("project-1"));
        shares.forget("main");
        assert!(!shares.ready("main"));
        assert!(shares.ready(&next));
        assert_ne!(shares.reserve(link(), true), "main");
        let running = Shares::default();
        assert!(!running.ready("main"));
        assert_ne!(running.reserve(link(), true), "main");
    }
}
