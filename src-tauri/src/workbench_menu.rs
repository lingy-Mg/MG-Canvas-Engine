#[cfg(not(windows))]
use std::{
    collections::HashSet,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
#[cfg(not(windows))]
use tauri::{
    menu::{Menu, MenuBuilder, MenuEvent, MenuItem, SubmenuBuilder},
    webview::PageLoadEvent, AppHandle, Manager, WebviewWindowBuilder, WindowEvent, Wry,
};

pub fn workbench_page(url: &tauri::Url) -> bool {
    // WebKit normalizes our index.html entry to tauri://localhost, whose
    // non-HTTP URL path can be empty. Keep the origin and path checks paired.
    matches!(
        (url.scheme(), url.host_str(), url.path()),
        ("http" | "https", Some("tauri.localhost"), "/" | "/index.html")
            | ("tauri", Some("localhost"), "" | "/" | "/index.html")
    ) && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

#[test]
fn only_local_workbench_entries_are_allowed() {
    let accepts = |s| workbench_page(&tauri::Url::parse(s).unwrap());
    for url in [
        "tauri://localhost",
        "tauri://localhost/",
        "tauri://localhost/index.html",
        "tauri://localhost?board=1#view",
        "http://tauri.localhost/",
        "https://tauri.localhost/index.html",
    ] {
        assert!(accepts(url), "{url}");
    }
    for url in [
        "tauri://localhost:1234",
        "tauri://localhost/other",
        "tauri://localhost.example",
        "tauri://other@localhost",
        "http://localhost/",
        "https://tauri.localhost/other",
        "file:///index.html",
        "mgweb://localhost",
        "about:blank",
    ] {
        assert!(!accepts(url), "{url}");
    }
}

#[cfg(not(windows))]
#[derive(Default)]
struct LoadedPages(Mutex<HashSet<String>>);

#[cfg(not(windows))]
pub fn install(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    // WKWebView.URL can be nil until navigation completes. Asking Wry for
    // window.url() in that interval can panic even though it returns Result.
    builder
        .manage(LoadedPages::default())
        .on_page_load(|view, page| {
            let pages = view.state::<LoadedPages>();
            let mut loaded = pages.0.lock().unwrap();
            if page.event() == PageLoadEvent::Finished && workbench_page(page.url()) {
                loaded.insert(view.label().to_owned());
                drop(loaded);
                // Remember the key window even if the user switches straight
                // to the AI client while the new board is still prompting.
                #[cfg(target_os = "macos")]
                if view.window().is_focused().unwrap_or(false) {
                    super::macos_project::focused(&view.window());
                }
            } else if loaded.remove(view.label()) {
                drop(loaded);
                #[cfg(target_os = "macos")]
                {
                    view.state::<super::software_update::Updates>()
                        .release_prompt(view.app_handle(), view.label());
                    view.state::<super::macos_mcp::Bridge>().forget(view.label(), false);
                    view.state::<super::macos_share::Shares>().forget(view.label());
                }
            }
        })
        .on_window_event(|window, event| {
            let pages = window.state::<LoadedPages>();
            let label = window.label();
            match event {
                WindowEvent::Destroyed => {
                    pages.0.lock().unwrap().remove(label);
                    #[cfg(target_os = "macos")]
                    {
                        window.state::<super::macos_mcp::Bridge>().forget(label, true);
                        window.state::<super::macos_share::Shares>().forget(label);
                        super::macos_project::forget(window);
                        if take_closing(window.app_handle(), label) {
                            close_next(window.app_handle(), Some(label));
                        }
                    }
                }
                #[cfg(target_os = "macos")]
                WindowEvent::Focused(true) => super::macos_project::focused(window),
                #[cfg(target_os = "macos")]
                WindowEvent::CloseRequested { api, .. } => {
                    if pages.0.lock().unwrap().contains(label) {
                        if let Some(view) = window.get_webview_window(label) {
                            if view.eval("window.dispatchEvent(new Event('mgcanvas-close-request'))").is_ok() {
                                api.prevent_close();
                            }
                        }
                    }
                }
                #[cfg(target_os = "macos")]
                WindowEvent::Resized(_) => {
                    if pages.0.lock().unwrap().contains(label) {
                        super::macos::restore_webview_focus(window);
                    }
                }
                _ => {}
            }
        })
        .menu(build)
        .on_menu_event(dispatch)
}

#[cfg(not(windows))]
fn item(app: &AppHandle, id: &str, label: &str, key: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, label, true, key)
}

#[cfg(not(windows))]
#[derive(Default, serde::Deserialize, PartialEq, Eq)]
pub struct MenuPreferences {
    english: bool,
    custom: Vec<String>,
}

#[cfg(target_os = "macos")]
pub fn sync_menu(view: &tauri::Webview, preferences: MenuPreferences) -> Result<(), String> {
    super::macos::authorize(view)?;
    let app = view.app_handle();
    let state = app.state::<Mutex<MenuPreferences>>();
    let mut previous = state.lock().unwrap();
    if *previous != preferences {
        let menu = build_for(app, &preferences).map_err(|e| e.to_string())?;
        app.set_menu(menu).map_err(|e| e.to_string())?;
        *previous = preferences;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    build_for(app, &MenuPreferences::default())
}

#[cfg(not(windows))]
fn build_for(app: &AppHandle, preferences: &MenuPreferences) -> tauri::Result<Menu<Wry>> {
    let text = |zh: &'static str, en: &'static str| if preferences.english { en } else { zh };
    // A rebound command is handled by the editor's existing shortcut dispatcher.
    // Remove the old Cocoa accelerator so it cannot consume another command.
    let key = |id: &str, chord: &'static str| {
        (!preferences.custom.iter().any(|command| command == id)).then_some(chord)
    };
    let file = SubmenuBuilder::new(app, text("文件", "File"))
        .item(&item(app, "project-new", text("新建画板", "New Board"), key("project-new", "CmdOrCtrl+N"))?)
        .item(&item(
            app,
            "open-project",
            text("打开工程…", "Open Project…"),
            key("desktop-open", "CmdOrCtrl+O"),
        )?)
        .separator();
    #[cfg(target_os = "macos")]
    let file = file
        .item(&item(app, "save", text("保存", "Save"), key("save", "CmdOrCtrl+S"))?)
        .item(&item(app, "desktop-save-as", text("另存为…", "Save As…"), key("desktop-save-as", "CmdOrCtrl+Shift+S"))?)
        .item(&item(app, "reopen-local", text("打开旧版现场", "Open Legacy Workspace"), None)?)
        .item(&item(app, "desktop-drafts-open", text("保存与恢复…", "Save and Recovery…"), None)?)
        .item(&item(app, "board-security", text("画板安全…", "Board Security…"), None)?)
        .item(&item(app, "desktop-share", text("共享画板…", "Share Board…"), None)?);
    #[cfg(not(target_os = "macos"))]
    let file = file
        .item(&item(app, "save", "保存本机副本", key("save", "CmdOrCtrl+S"))?)
        .item(&item(app, "reopen-local", "重开本机副本", None)?);
    let file = file
        .item(&item(app, "board-versions", text("历史版本…", "Version History…"), None)?)
        .item(&item(app, "project-export", text("导出工程文件…", "Export Project…"), None)?)
        .item(&item(
            app,
            "project-export-editable",
            text("导出易读工程…", "Export Readable Project…"),
            None,
        )?)
        .item(&item(
            app,
            "project-export-markdown",
            text("导出为 Markdown…", "Export Markdown…"),
            None,
        )?)
        .item(&item(app, "project-export-png", text("导出画板为 PNG…", "Export Board as PNG…"), None)?)
        .item(&item(app, "project-export-html", text("导出画板为 HTML…", "Export Board as HTML…"), None)?)
        .item(&item(app, "project-print", text("打印…", "Print…"), None)?)
        .separator()
        .item(&item(app, "window-close", text("关闭窗口", "Close Window"), key("window-close", "CmdOrCtrl+W"))?)
        .build()?;

    let edit = SubmenuBuilder::new(app, text("编辑", "Edit"))
        .item(&item(app, "undo", text("撤销画布编辑", "Undo Canvas Edit"), None)?)
        .item(&item(app, "redo", text("重做画布编辑", "Redo Canvas Edit"), None)?);
    let edit = if cfg!(target_os = "macos") {
        edit.separator().cut().copy().paste().select_all()
    } else {
        edit
    }
    .build()?;

    let view = SubmenuBuilder::new(app, text("视图", "View"))
        .item(&item(app, "zoom-in", text("放大", "Zoom In"), None)?)
        .item(&item(app, "zoom-out", text("缩小", "Zoom Out"), None)?)
        .item(&item(app, "zoom-reset", text("实际大小 (100%)", "Actual Size (100%)"), None)?)
        .item(&item(app, "fit", text("适配画布", "Fit to Canvas"), None)?)
        .separator()
        .item(&item(app, "view-options", text("视图设置…", "View Settings…"), None)?);
    let view = if cfg!(target_os = "macos") {
        view.separator().fullscreen_with_text(text("切换全屏", "Toggle Full Screen"))
    } else {
        view
    }
    .build()?;

    let menu = MenuBuilder::new(app);
    let menu = if cfg!(target_os = "macos") {
        let app_menu = SubmenuBuilder::new(app, "图个明白 · Map It Out")
            .about(None)
            .item(&item(app, "desktop-settings-open", text("设置…", "Settings…"), Some("Cmd+,"))?)
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            // The predefined Quit sends terminate: directly to NSApp. Route
            // Cmd+Q through the same save-before-close handler as Cmd+W.
            .item(&item(app, "app-quit", text("退出图个明白", "Quit Map It Out"), Some("Cmd+Q"))?)
            .build()?;
        menu.item(&app_menu)
    } else {
        menu
    };
    let menu = menu.items(&[&file, &edit, &view]);
    #[cfg(target_os = "macos")]
    let menu = {
        // The reserved submenu ID lets AppKit append the open windows and
        // implement its standard minimize, zoom and window-switch actions.
        let windows = SubmenuBuilder::with_id(app, tauri::menu::WINDOW_SUBMENU_ID, text("窗口", "Window"))
            .minimize_with_text(text("最小化", "Minimize"))
            .maximize_with_text(text("缩放", "Zoom"))
            .separator()
            .bring_all_to_front_with_text(text("全部置于顶层", "Bring All to Front"))
            .build()?;
        menu.item(&windows)
    };
    menu.build()
}

#[cfg(not(windows))]
pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let action = match event.id().as_ref() {
        "project-new" => "project-new",
        "open-project" => "open-project",
        "save" => "save",
        "desktop-save-as" => "desktop-save-as",
        "reopen-local" => "reopen-local",
        "board-versions" => "board-versions",
        "desktop-drafts-open" => "desktop-drafts-open",
        "board-security" => "board-security",
        "desktop-share" => "desktop-share",
        "app-quit" => {
            #[cfg(target_os = "macos")]
            quit(app);
            return;
        },
        "project-export" => "project-export",
        "project-export-editable" => "project-export-editable",
        "project-export-markdown" => "project-export-markdown",
        "project-export-png" => "project-export-png",
        "project-export-html" => "project-export-html",
        "project-print" => "project-print",
        "window-close" => "window-close",
        "undo" => "undo",
        "redo" => "redo",
        "zoom-in" => "zoom-in",
        "zoom-out" => "zoom-out",
        "zoom-reset" => "zoom-reset",
        "fit" => "fit",
        "view-options" => "view-options",
        "desktop-settings-open" => "desktop-settings-open",
        _ => return,
    };
    #[cfg(target_os = "macos")]
    if app.state::<super::macos_standby::Standby>().parked().is_some() {
        if !matches!(action, "project-new" | "open-project" | "desktop-settings-open" | "desktop-drafts-open" | "desktop-share") {
            return;
        }
        super::macos_standby::wake(app, false);
        if action == "project-new" { return; }
    }
    if action == "project-new" {
        let _ = new_project(app, &next_label(""));
        return;
    }
    let window = app
        .webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false));
    // With a native sheet or no key window, a member's command must never
    // fall through to the main window (which may be hosting another board).
    #[cfg(not(target_os = "macos"))]
    let window = window.or_else(|| app.get_webview_window("main"));
    let Some(window) = window else {
        return;
    };
    if action == "window-close" {
        let _ = window.close();
    } else if app.state::<LoadedPages>().0.lock().unwrap().contains(window.label()) {
        let _ = window.eval(format!(
            "window.dispatchEvent(new CustomEvent('mgcanvas-menu',{{detail:'{action}'}}))"
        ));
    }
}

#[cfg(not(windows))]
pub fn next_label(prefix: &str) -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    format!("project-{prefix}{}", NEXT.fetch_add(1, Ordering::Relaxed))
}

// Match Windows standby::close_next. A cancellation must leave the
// remaining editors intact, including when Quit came from the Dock.
#[cfg(target_os = "macos")]
#[derive(Default)]
pub struct Closing(Mutex<Option<String>>);

#[cfg(target_os = "macos")]
pub fn quit(app: &AppHandle) {
    let standby = app.state::<super::macos_standby::Standby>();
    if standby.parked().is_some() {
        standby.quitting();
        super::macos::finish_quit(false);
        app.exit(0);
        return;
    }
    if app.state::<Closing>().0.lock().unwrap().is_none() {
        close_next(app, None);
    }
}

#[cfg(target_os = "macos")]
fn take_closing(app: &AppHandle, label: &str) -> bool {
    let state = app.state::<Closing>();
    let mut closing = state.0.lock().unwrap();
    if closing.as_deref() != Some(label) { return false; }
    closing.take();
    true
}

#[cfg(target_os = "macos")]
fn close_next(app: &AppHandle, closed: Option<&str>) {
    let mut windows = app.webview_windows();
    if let Some(label) = closed { windows.remove(label); }
    let Some(view) = windows.values().find(|view| view.is_focused().unwrap_or(false))
        .or_else(|| windows.values().next()) else {
        app.state::<super::macos_standby::Standby>().quitting();
        super::macos::finish_quit(false);
        return;
    };
    let label = view.label();
    let loaded = app.state::<LoadedPages>().0.lock().unwrap().contains(label);
    if loaded {
        *app.state::<Closing>().0.lock().unwrap() = Some(label.to_owned());
        if view.is_minimized().unwrap_or(false) { let _ = view.unminimize(); }
        let _ = view.set_focus();
        if view.eval("window.dispatchEvent(new Event('mgcanvas-quit-request'))").is_ok() {
            return;
        }
        take_closing(app, label);
    }
    super::macos::finish_quit(true);
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn desktop_cancel_quit(webview: tauri::Webview) {
    if webview.url().is_ok_and(|url| workbench_page(&url))
        && take_closing(webview.app_handle(), webview.label()) {
        super::macos::finish_quit(true);
    }
}

#[cfg(target_os = "macos")]
pub fn notify_settings(app: &AppHandle) {
    let labels = app.state::<LoadedPages>().0.lock().unwrap().clone();
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-project-settings-changed'))");
        }
    }
}

#[cfg(not(windows))]
pub fn new_project(app: &AppHandle, label: &str) -> tauri::Result<()> {
    let mut config = app.config().app.windows[0].clone();
    config.label = label.to_owned();
    WebviewWindowBuilder::from_config(app, &config)?.on_navigation(workbench_page).build()?;
    Ok(())
}
