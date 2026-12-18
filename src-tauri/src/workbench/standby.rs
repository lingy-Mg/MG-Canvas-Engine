//! A standby window is a fresh editor, never a hidden user document.
use super::*;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    RunEvent,
};

const TRAY: &str = "workbench-standby";
const OPEN: &str = "standby-open";
const EXIT: &str = "standby-exit";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Active,
    Preparing,
    Ready,
    Exiting,
}

pub(super) struct Standby(tokio::sync::watch::Sender<Phase>);

impl Default for Standby {
    fn default() -> Self {
        Self(tokio::sync::watch::channel(Phase::Active).0)
    }
}

impl Standby {
    fn transition(&self, from: Phase, to: Phase) -> bool {
        self.0.send_if_modified(|phase| {
            if *phase != from {
                return false;
            }
            *phase = to;
            true
        })
    }

    fn parked(&self) -> bool {
        *self.0.borrow() != Phase::Active
    }

    pub(super) fn ready(&self) {
        self.transition(Phase::Preparing, Phase::Ready);
    }

    // Requests arriving while the page loads wait for the command receiver. Only
    // the first launch claims it. Subsequent launches use normal window routing.
    async fn claim(&self) -> bool {
        let mut rx = self.0.subscribe();
        let _ = rx.wait_for(|phase| *phase != Phase::Preparing).await;
        self.transition(Phase::Ready, Phase::Active)
    }
}

fn create(app: &AppHandle) -> Result<(), String> {
    let open = MenuItem::with_id(app, OPEN, "打开图个明白", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let exit = MenuItem::with_id(app, EXIT, "退出图个明白", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let menu = Menu::with_items(app, &[&open, &exit]).map_err(|e| e.to_string())?;
    let icon = app.default_window_icon().ok_or("缺少托盘图标")?;
    TrayIconBuilder::with_id(TRAY)
        .icon(icon.clone())
        .tooltip("图个明白 · 后台预热")
        .menu(&menu)
        .build(app)
        .map_err(|e| e.to_string())?;

    app.state::<Workbenches>().register("main".into());
    build_project_window(app, "main", false)?;
    Ok(())
}

fn quit(app: &AppHandle) {
    let standby = app.state::<Standby>();
    if standby.transition(Phase::Preparing, Phase::Exiting)
        || standby.transition(Phase::Ready, Phase::Exiting)
    {
        app.exit(0);
    }
}

pub(super) fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::ExitRequested {
            code: None, api, ..
        } => {
            let workbenches = app.state::<Workbenches>();
            let standby = app.state::<Standby>();
            if !workbenches.project_settings().preferences().prewarm
                || !workbenches.can_prewarm()
                || !standby.transition(Phase::Active, Phase::Preparing)
            {
                return;
            }
            api.prevent_exit();
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let mut rx = app.state::<Standby>().0.subscribe();
                // Never leave an inaccessible background process if WebView2,
                // the tray or the frontend fails to start.
                if create(&app).is_err()
                    || timeout(
                        Duration::from_secs(15),
                        rx.wait_for(|s| *s != Phase::Preparing),
                    )
                    .await
                    .is_err()
                {
                    quit(&app);
                }
            });
        }
        RunEvent::MenuEvent(event) if event.id().as_ref() == EXIT => quit(app),
        RunEvent::MenuEvent(event) if event.id().as_ref() == OPEN => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if app.state::<Standby>().claim().await {
                    show_failure(&resume(&app, &Request::NewWindow).await);
                }
            });
        }
        _ => {}
    }
}

// A parked editor must not be a CLI, MCP or sharing target. Opening a file or
// launching the app explicitly is what promotes it to a regular workbench.
pub(super) async fn intercept(app: &AppHandle, request: &Request) -> Option<Value> {
    let standby = app.state::<Standby>();
    if standby.parked() {
        if !matches!(
            request,
            Request::NewWindow | Request::Open { .. } | Request::Join { .. }
        ) {
            return Some(closed_workbench().result());
        }
        if standby.claim().await {
            return Some(resume(app, request).await);
        }
        if standby.parked() {
            return Some(closed_workbench().result());
        }
    }
    None
}

async fn resume(app: &AppHandle, request: &Request) -> Value {
    // The icon owns a Win32 message window. Its creator thread must also
    // drop the final handle so DestroyWindow actually releases the HWND.
    let owner = app.clone();
    let _ = app.run_on_main_thread(move || {
        owner.remove_tray_by_id(TRAY);
    });
    let Some(main) = app.get_webview_window("main") else {
        return closed_workbench().result();
    };
    let mut result = json!({"ok":true});
    match request {
        Request::NewWindow => {
            if let Some(path) = app.state::<Workbenches>().startup_project() {
                // A missing last file falls back to the empty board just like a cold start.
                let _ = open_project(app, path, OpenOrigin::Startup { restore_last: true }).await;
            }
        }
        Request::Open { path } => {
            result = open_project(
                app,
                path.clone(),
                OpenOrigin::Startup {
                    restore_last: false,
                },
            )
            .await;
        }
        Request::Join { link } => {
            let Some(state) = app.state::<Workbenches>().get("main") else {
                return closed_workbench().result();
            };
            match Invite::parse(link) {
                Ok(invitation) => {
                    state
                        .sharing
                        .get_or_init(Default::default)
                        .invite(invitation);
                    tauri::async_runtime::spawn(async move {
                        state
                            .queue
                            .submit("invitation", json!({}), Duration::from_secs(60))
                            .await;
                    });
                }
                Err(message) => result = Failure::new("INVALID", message).result(),
            }
        }
        _ => unreachable!(),
    }
    if let Err(error) = reveal(&main) {
        return Failure::new("IO", error.to_string()).result();
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standby_can_only_be_claimed_once_and_exit_wins_over_late_ready() {
        let standby = Standby::default();
        assert!(!standby.parked());
        assert!(standby.transition(Phase::Active, Phase::Preparing));
        assert!(!standby.transition(Phase::Active, Phase::Preparing));
        standby.ready();
        assert!(standby.transition(Phase::Ready, Phase::Active));
        assert!(!standby.transition(Phase::Ready, Phase::Active));
        assert!(standby.transition(Phase::Active, Phase::Preparing));
        assert!(standby.transition(Phase::Preparing, Phase::Exiting));
        standby.ready();
        assert!(!standby.transition(Phase::Ready, Phase::Active));
    }
}
