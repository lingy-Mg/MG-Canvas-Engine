//! A resident workbench is always a new, unbound editor. Keep the tray alive
//! from opt-in through the last close and every subsequent activation.
use super::super::desktop_settings::ProjectPreferences;
use super::*;
use std::sync::Mutex;
use tauri::RunEvent;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Phase {
    Active,
    Preparing,
    Ready,
    Restoring,
    Closing,
    Exiting,
}

pub(super) struct Standby {
    phase: tokio::sync::watch::Sender<Phase>,
    pub(super) tray: Mutex<Option<tray::Tray>>,
    changes: tokio::sync::Mutex<()>,
    closing: Mutex<Option<String>>,
}

impl Standby {
    pub(super) fn new(background: bool) -> Self {
        Self {
            phase: tokio::sync::watch::channel(if background {
                Phase::Preparing
            } else {
                Phase::Active
            })
            .0,
            tray: Mutex::default(),
            changes: tokio::sync::Mutex::default(),
            closing: Mutex::default(),
        }
    }

    pub(super) fn phase(&self) -> Phase {
        *self.phase.borrow()
    }

    pub(super) fn installed(&self) -> bool {
        self.tray.lock().unwrap().is_some()
    }

    pub(super) fn transition(&self, from: Phase, to: Phase) -> bool {
        self.phase.send_if_modified(|phase| {
            if *phase != from {
                return false;
            }
            *phase = to;
            true
        })
    }

    async fn claim(&self) -> bool {
        let mut rx = self.phase.subscribe();
        let _ = rx
            .wait_for(|phase| !matches!(phase, Phase::Preparing | Phase::Restoring))
            .await;
        self.transition(Phase::Ready, Phase::Restoring)
    }

    // The native window and its title can be visible just before the editor
    // acknowledges the restored file. Do not report NO_WINDOW in that gap or
    // let a command see the previous empty document.
    async fn wait_for_restore(&self) -> bool {
        let mut rx = self.phase.subscribe();
        let _ = rx.wait_for(|phase| *phase != Phase::Restoring).await;
        self.phase() == Phase::Active
    }
}

pub(super) fn ready(app: &AppHandle) {
    if app
        .state::<Standby>()
        .transition(Phase::Preparing, Phase::Ready)
    {
        tray::refresh(app);
    }
}

// Serialize changes made from different settings windows and the tray. A failed
// tray registration must never commit a preference that could strand the app.
pub(super) async fn preferences(
    app: &AppHandle,
    change: Option<PreferenceChange>,
) -> Result<(ProjectPreferences, bool, Result<bool, String>), String> {
    let standby = app.state::<Standby>();
    let _lock = standby.changes.lock().await;
    let toggle = match &change {
        Some(PreferenceChange::Prewarm(value)) => Some(*value),
        _ => None,
    };
    let installing = toggle == Some(true) && !standby.installed();
    if installing {
        tray::set_enabled(app, true).await?;
    }
    let owner = app.clone();
    let result = tokio::task::spawn_blocking(move || {
        let windows = owner.state::<Workbenches>();
        let (prefs, changed) = windows.preferences(change)?;
        Ok((prefs, changed, windows.project_settings().start_at_login()))
    })
    .await
    .unwrap_or_else(|error| Err(error.to_string()));
    if (result.is_err() && installing) || (result.is_ok() && toggle == Some(false)) {
        tray::set_enabled(app, false).await?;
    }
    result
}

pub(super) fn startup(app: &AppHandle, background: bool) {
    if !app
        .state::<Workbenches>()
        .project_settings()
        .preferences()
        .prewarm
    {
        return;
    }
    if tray::install(app, true).is_err() {
        // Explorer can start later than a login application. Retry only during
        // startup and never leave a hidden, inaccessible editor running.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            for seconds in [1, 2, 4, 8] {
                tokio::time::sleep(Duration::from_secs(seconds)).await;
                let standby = app.state::<Standby>();
                let _lock = standby.changes.lock().await;
                if !app
                    .state::<Workbenches>()
                    .project_settings()
                    .preferences()
                    .prewarm
                    || tray::set_enabled(&app, true).await.is_ok()
                {
                    notify_project_settings(&app, None);
                    return;
                }
            }
            exit_if_parked(&app);
        });
    }
    if background {
        prepare(app, false);
    }
}

fn prepare(app: &AppHandle, create: bool) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut rx = app.state::<Standby>().phase.subscribe();
        if create {
            app.state::<Workbenches>().register("main".into());
            if build_project_window(&app, "main").is_err() {
                exit_if_parked(&app);
                return;
            }
        }
        if timeout(
            Duration::from_secs(15),
            rx.wait_for(|s| *s != Phase::Preparing),
        )
        .await
        .is_err()
        {
            exit_if_parked(&app);
        }
    });
}

pub(super) fn exit_if_parked(app: &AppHandle) {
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
            let windows = app.state::<Workbenches>();
            let standby = app.state::<Standby>();
            if windows.project_settings().preferences().prewarm
                && windows.can_prewarm()
                && standby.installed()
                && standby.transition(Phase::Active, Phase::Preparing)
            {
                api.prevent_exit();
                tray::refresh(app);
                prepare(app, true);
            }
        }
        RunEvent::MenuEvent(event) => tray::select(app, event.id().as_ref()),
        RunEvent::TrayIconEvent(event) => tray::clicked(app, event),
        _ => {}
    }
}

pub(super) fn open(app: &AppHandle) {
    let windows = app.state::<Workbenches>();
    match app.state::<Standby>().phase() {
        Phase::Active => {
            if let Some(window) = windows
                .active_label()
                .and_then(|label| app.get_webview_window(&label))
            {
                activate(&window);
            }
        }
        Phase::Preparing | Phase::Ready => {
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

pub(super) fn exit(app: &AppHandle) {
    if app
        .state::<Standby>()
        .transition(Phase::Active, Phase::Closing)
    {
        tray::refresh(app);
        close_next(app);
    } else {
        exit_if_parked(app);
    }
}

// Ask one editor at a time to use its ordinary close/save flow. Only advance
// on destruction. A cancelled prompt never falls through to app.exit().
fn close_next(app: &AppHandle) {
    let windows = app.state::<Workbenches>();
    let Some(label) = windows.active_label() else {
        // The last window's ExitRequested will pass through in Closing.
        return;
    };
    if let Some(window) = app.get_webview_window(&label) {
        if windows.get(&label).is_some_and(|s| {
            s.close_ready.load(Ordering::Acquire)
                && (s.hidden_for_pins.load(Ordering::Acquire)
                    || window.is_visible().unwrap_or(false))
        }) {
            activate(&window);
            *app.state::<Standby>().closing.lock().unwrap() = Some(label);
            if window
                .eval("window.dispatchEvent(new Event('mgcanvas-quit-request'))")
                .is_ok()
            {
                return;
            }
        }
    }
    cancel(app);
}

fn cancel(app: &AppHandle) {
    app.state::<Standby>().closing.lock().unwrap().take();
    if app
        .state::<Standby>()
        .transition(Phase::Closing, Phase::Active)
    {
        tray::refresh(app);
    }
}

pub(super) fn closed(app: &AppHandle, label: &str, cancelled: bool) {
    let standby = app.state::<Standby>();
    let mut target = standby.closing.lock().unwrap();
    if standby.phase() != Phase::Closing || target.as_deref() != Some(label) {
        return;
    }
    *target = None;
    drop(target);
    if cancelled {
        cancel(app);
    } else {
        close_next(app);
    }
}

// CLI, MCP and sharing requests may only reach a visible workbench.
pub(super) async fn intercept(app: &AppHandle, request: &Request) -> Option<Value> {
    let standby = app.state::<Standby>();
    if standby.phase() == Phase::Active {
        return None;
    }
    if matches!(
        request,
        Request::NewWindow | Request::Open { .. } | Request::Join { .. }
    ) {
        if standby.claim().await {
            return Some(resume(app, request).await);
        }
    }
    if standby.wait_for_restore().await {
        return None;
    }
    Some(closed_workbench().result())
}

async fn resume(app: &AppHandle, request: &Request) -> Value {
    tray::refresh(app);
    let result = resume_editor(app, request).await;
    if app
        .state::<Standby>()
        .transition(Phase::Restoring, Phase::Active)
    {
        tray::refresh(app);
        // Prewarm-only login must not read pinned projects until the first
        // deliberate activation. Duplicate owners join their existing open.
        tauri::async_runtime::spawn(restore_pin_owners(app.clone(), false));
    }
    result
}

async fn resume_editor(app: &AppHandle, request: &Request) -> Value {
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
    fn login_claims_one_editor_and_exit_wins_over_late_ready() {
        let standby = Standby::new(true);
        assert_eq!(standby.phase(), Phase::Preparing);
        assert!(standby.transition(Phase::Preparing, Phase::Ready));
        assert!(standby.transition(Phase::Ready, Phase::Restoring));
        assert!(!standby.transition(Phase::Ready, Phase::Restoring));
        assert!(standby.transition(Phase::Restoring, Phase::Active));
        assert!(standby.transition(Phase::Active, Phase::Preparing));
        assert!(standby.transition(Phase::Preparing, Phase::Exiting));
        assert!(!standby.transition(Phase::Preparing, Phase::Ready));
    }

    #[test]
    fn commands_only_wait_during_an_explicit_restore() {
        use std::future::Future;
        use std::task::{Context, Poll, Waker};
        let standby = Standby::new(true);
        let mut cx = Context::from_waker(Waker::noop());
        assert_eq!(
            Box::pin(standby.wait_for_restore()).as_mut().poll(&mut cx),
            Poll::Ready(false)
        );
        assert!(standby.transition(Phase::Preparing, Phase::Ready));
        assert_eq!(
            Box::pin(standby.wait_for_restore()).as_mut().poll(&mut cx),
            Poll::Ready(false)
        );
        assert!(standby.transition(Phase::Ready, Phase::Restoring));
        let mut command = Box::pin(standby.wait_for_restore());
        assert!(command.as_mut().poll(&mut cx).is_pending());
        assert!(standby.transition(Phase::Restoring, Phase::Active));
        assert_eq!(command.as_mut().poll(&mut cx), Poll::Ready(true));
    }

    #[test]
    fn full_quit_suppresses_parking_until_cancelled() {
        let standby = Standby::new(false);
        assert!(standby.transition(Phase::Active, Phase::Closing));
        assert!(!standby.transition(Phase::Active, Phase::Preparing));
        assert!(standby.transition(Phase::Closing, Phase::Active));
        assert!(standby.transition(Phase::Active, Phase::Preparing));
    }
}
