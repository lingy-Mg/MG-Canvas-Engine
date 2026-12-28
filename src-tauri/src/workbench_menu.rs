#[cfg(not(windows))]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(not(windows))]
use tauri::{
    menu::{Menu, MenuBuilder, MenuEvent, MenuItem, SubmenuBuilder},
    AppHandle, Manager, WebviewWindowBuilder, Wry,
};

pub fn workbench_page(url: &tauri::Url) -> bool {
    matches!(
        (url.scheme(), url.host_str()),
        ("http" | "https", Some("tauri.localhost")) | ("tauri", Some("localhost"))
    ) && url.port().is_none()
        && matches!(url.path(), "/" | "/index.html")
}

#[cfg(not(windows))]
fn item(app: &AppHandle, id: &str, label: &str, key: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, label, true, key)
}

#[cfg(not(windows))]
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let file = SubmenuBuilder::new(app, "文件")
        .item(&item(app, "project-new", "新建画板", Some("CmdOrCtrl+N"))?)
        .item(&item(
            app,
            "open-project",
            "打开工程…",
            Some("CmdOrCtrl+O"),
        )?)
        .separator()
        .item(&item(app, "save", "保存本机副本", Some("CmdOrCtrl+S"))?)
        .item(&item(app, "reopen-local", "重开本机副本", None)?)
        .item(&item(app, "board-versions", "历史版本…", None)?)
        .item(&item(app, "project-export", "导出工程文件…", None)?)
        .item(&item(
            app,
            "project-export-editable",
            "导出易读工程…",
            None,
        )?)
        .item(&item(
            app,
            "project-export-markdown",
            "导出为 Markdown…",
            None,
        )?)
        .item(&item(app, "project-export-png", "导出画板为 PNG…", None)?)
        .item(&item(app, "project-export-html", "导出画板为 HTML…", None)?)
        .item(&item(app, "project-print", "打印…", None)?)
        .separator()
        .item(&item(app, "window-close", "关闭窗口", Some("CmdOrCtrl+W"))?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "编辑")
        .item(&item(app, "undo", "撤销画布编辑", None)?)
        .item(&item(app, "redo", "重做画布编辑", None)?);
    let edit = if cfg!(target_os = "macos") {
        edit.separator().cut().copy().paste().select_all()
    } else {
        edit
    }
    .build()?;

    let view = SubmenuBuilder::new(app, "视图")
        .item(&item(app, "zoom-in", "放大", None)?)
        .item(&item(app, "zoom-out", "缩小", None)?)
        .item(&item(app, "zoom-reset", "实际大小 (100%)", None)?)
        .item(&item(app, "fit", "适配画布", None)?)
        .separator()
        .item(&item(app, "view-options", "视图设置…", None)?)
        .build()?;

    let menu = MenuBuilder::new(app);
    let menu = if cfg!(target_os = "macos") {
        let app_menu = SubmenuBuilder::new(app, "图个明白 · Map It Out")
            .about(None)
            .item(&item(app, "desktop-settings-open", "设置…", Some("Cmd+,"))?)
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .quit()
            .build()?;
        menu.item(&app_menu)
    } else {
        menu
    };
    menu.items(&[&file, &edit, &view]).build()
}

#[cfg(not(windows))]
pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let action = match event.id().as_ref() {
        "project-new" => "project-new",
        "open-project" => "open-project",
        "save" => "save",
        "reopen-local" => "reopen-local",
        "board-versions" => "board-versions",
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
    if action == "project-new" {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let mut config = app.config().app.windows[0].clone();
        config.label = format!("project-{}", NEXT.fetch_add(1, Ordering::Relaxed));
        let _ = WebviewWindowBuilder::from_config(app, &config)
            .and_then(|builder| builder.on_navigation(workbench_page).build());
        return;
    }
    let window = app
        .webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window("main"));
    let Some(window) = window.filter(|window| window.url().is_ok_and(|url| workbench_page(&url)))
    else {
        return;
    };
    if action == "window-close" {
        let _ = window.close();
    } else {
        let _ = window.eval(format!(
            "window.dispatchEvent(new CustomEvent('mgcanvas-menu',{{detail:'{action}'}}))"
        ));
    }
}
