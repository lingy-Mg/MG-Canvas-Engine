//! All Win32 tray handles (including the last Drop) stay on the UI thread.
use super::{
    standby::{self, Phase, Standby},
    *,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Wry,
};

const ID: &str = "workbench-standby";
const OPEN: &str = "standby-open";
const DISABLE: &str = "standby-disable";
const EXIT: &str = "standby-exit";

pub(super) struct Tray {
    status: MenuItem<Wry>,
    open: MenuItem<Wry>,
    disable: MenuItem<Wry>,
    exit: MenuItem<Wry>,
}

fn status(phase: Phase) -> &'static str {
    match phase {
        Phase::Active => "工作台使用中 · 已开启后台预热",
        Phase::Preparing => "正在预热…",
        Phase::Ready => "后台就绪 · 可快速打开",
        Phase::Restoring => "正在打开画板…",
        Phase::Closing => "正在关闭画板…",
        Phase::Exiting => "正在退出…",
    }
}

fn tooltip(phase: Phase) -> String {
    format!("图个明白 · {}", status(phase))
}

fn create(app: &AppHandle, phase: Phase) -> tauri::Result<Tray> {
    let item =
        |id: &str, label: &str, enabled| MenuItem::with_id(app, id, label, enabled, None::<&str>);
    let tray = Tray {
        status: item("standby-status", status(phase), false)?,
        open: item(OPEN, "打开图个明白", true)?,
        disable: item(DISABLE, "关闭后台预热和开机预热", true)?,
        exit: item(EXIT, "退出图个明白", true)?,
    };
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &tray.status,
            &tray.open,
            &separator,
            &tray.disable,
            &tray.exit,
        ],
    )?;
    let icon = app
        .default_window_icon()
        .ok_or_else(|| std::io::Error::other("缺少托盘图标"))?;
    let icon = TrayIconBuilder::with_id(ID)
        .icon(icon.clone())
        .tooltip(tooltip(phase))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .build(app)?;
    // A Win32 message window alone does not prove Explorer accepted the icon.
    if let Err(error) = icon.set_tooltip(Some(tooltip(phase))) {
        app.remove_tray_by_id(ID);
        return Err(error);
    }
    Ok(tray)
}

pub(super) fn install(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let standby = app.state::<Standby>();
    let mut menu = standby.tray.lock().unwrap();
    if !enabled {
        app.remove_tray_by_id(ID);
        *menu = None;
    } else if menu.is_none() {
        *menu =
            Some(create(app, standby.phase()).map_err(|e| format!("无法显示系统托盘图标。{e}"))?);
    }
    Ok(())
}

pub(super) async fn set_enabled(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let owner = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(install(&owner, enabled));
    })
    .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

pub(super) fn refresh(app: &AppHandle) {
    let owner = app.clone();
    let _ = app.run_on_main_thread(move || {
        let standby = owner.state::<Standby>();
        let phase = standby.phase();
        let menu = standby.tray.lock().unwrap();
        if let (Some(menu), Some(icon)) = (menu.as_ref(), owner.tray_by_id(ID)) {
            let _ = icon.set_tooltip(Some(tooltip(phase)));
            let _ = menu.status.set_text(status(phase));
            let enabled = matches!(phase, Phase::Active | Phase::Preparing | Phase::Ready);
            let _ = menu.open.set_enabled(enabled);
            let _ = menu.disable.set_enabled(enabled);
            let _ = menu.exit.set_enabled(enabled);
        }
    });
}

pub(super) fn clicked(app: &AppHandle, event: TrayIconEvent) {
    if event.id().as_ref() == ID
        && matches!(
            event,
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
        )
    {
        select(app, OPEN);
    }
}

pub(super) fn select(app: &AppHandle, id: &str) {
    if !app.state::<Standby>().installed() {
        return;
    }
    match id {
        OPEN => standby::open(app),
        EXIT => standby::exit(app),
        DISABLE => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                match standby::preferences(&app, Some(PreferenceChange::Prewarm(false))).await {
                    Ok(_) => {
                        notify_project_settings(&app, None);
                        standby::exit_if_parked(&app);
                    }
                    Err(error) => error_dialog(&error),
                }
            });
        }
        _ => {}
    }
}
