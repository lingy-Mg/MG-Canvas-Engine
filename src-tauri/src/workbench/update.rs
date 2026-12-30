use super::*;
use crate::software_update::{Action as UpdateAction, Confirmation, Snapshot, Updates};
use standby::{Phase, Standby};

#[tauri::command]
pub(super) async fn desktop_software_update(
    webview: Webview,
    action: UpdateAction,
    confirmation: Option<Confirmation>,
) -> Result<Snapshot, String> {
    let window = authorize(&webview)?;
    let app = webview.app_handle();
    let windows = app.state::<Workbenches>();
    let mut requested = action;
    if !matches!(
        action,
        UpdateAction::Status | UpdateAction::Notes | UpdateAction::Shown
    ) {
        let foreground = app.state::<Standby>().phase() == Phase::Active
            && !window.hidden_for_pins.load(Ordering::Acquire)
            && !window.minimized.load(Ordering::Acquire)
            && webview.window().is_visible().unwrap_or(false);
        if !foreground
            || (action == UpdateAction::Prompt
                && (!webview.window().is_focused().unwrap_or(false)
                    || !window.close_ready.load(Ordering::Acquire)))
        {
            requested = UpdateAction::Status;
        }
    }
    if requested != action && !matches!(action, UpdateAction::Prompt | UpdateAction::Tick) {
        return Err("busy".into());
    }
    let mut result = app.state::<Updates>().run(
        app,
        requested,
        windows.window_count(),
        webview.label(),
        confirmation,
    )?;
    if requested == UpdateAction::Review && result.ready() {
        let mut dirty = 0;
        for label in app.webview_windows().keys() {
            if let Some(editor) = windows.get(label) {
                let reply = editor
                    .queue
                    .submit("update-review", json!({}), Duration::from_secs(4))
                    .await;
                if reply["dirty"].as_bool().ok_or("busy")? {
                    dirty += 1;
                }
            }
        }
        result.dirty = Some(dirty);
    }
    if action == UpdateAction::Prompt && requested != action {
        result.not_claimed();
    }
    Ok(result)
}

// All editors must be recoverable before any of them is closed. The ordinary
// tray quit is intentionally different: it destroys one window at a time.
pub(crate) async fn prepare_update(
    app: &AppHandle,
    confirmation: Confirmation,
    commit: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let windows = app.state::<Workbenches>();
    let standby = app.state::<Standby>();
    if !standby.transition(Phase::Active, Phase::Closing) {
        return Err("busy".into());
    }
    let Some(editors) = windows.reserve_update() else {
        standby.transition(Phase::Closing, Phase::Active);
        return Err("busy".into());
    };
    tray::refresh(app);
    let token = windows.id();
    let result = async {
        if editors.len() != confirmation.windows {
            return Err("busy".into());
        }
        for (step, deadline) in [("update-prepare", 120), ("update-confirm", 8)] {
            for (label, editor) in &editors {
                if !windows.updating()
                    || !windows.get(label).is_some_and(|w| Arc::ptr_eq(&w, editor))
                {
                    return Err("busy".into());
                }
                let reply = editor
                    .queue
                    .submit(
                        step,
                        json!({"token":token,"save":confirmation.save}),
                        Duration::from_secs(deadline),
                    )
                    .await;
                if reply["ok"] != true {
                    return Err("busy".into());
                }
            }
            if !flush_project_settings(windows.project_settings()).await {
                return Err("preferences".into());
            }
        }
        if !windows.updating()
            || windows.window_count() != editors.len()
            || editors.iter().any(|(_, w)| {
                !w.close_ready.load(Ordering::Acquire)
                    || w.sharing
                        .get()
                        .is_some_and(|s| s.active() || s.has_invitation())
            })
        {
            return Err("busy".into());
        }
        commit()
    }
    .await;
    if result.is_ok() {
        app.exit(0);
    } else {
        windows.cancel_update();
        standby.transition(Phase::Closing, Phase::Active);
        tray::refresh(app);
        for (label, _) in editors {
            if let Some(window) = app.get_webview_window(&label) {
                // Token is a native monotonic integer. An old cancellation
                // cannot unlock an editor reserved by a later attempt.
                let _=window.eval(format!(
                    "window.dispatchEvent(new CustomEvent('mgcanvas-update-abort',{{detail:'{token}'}}))"
                ));
            }
        }
    }
    result
}
