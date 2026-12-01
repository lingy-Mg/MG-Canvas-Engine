use std::sync::atomic::{AtomicU64, Ordering};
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

fn item(app: &AppHandle, id: &str, label: &str, key: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, label, true, key)
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let file = SubmenuBuilder::new(app, "文件")
        .item(&item(app, "project-new", "新建画板", Some("CmdOrCtrl+N"))?)
        .item(&item(
            app,
            "open-project",
            "打开工程…",
            Some("CmdOrCtrl+O"),
        )?);
    let file = if cfg!(windows) {
        file.item(&item(app, "desktop-drafts-open", "恢复未命名画板…", None)?)
            .item(&item(app, "desktop-legacy-open", "打开旧版现场…", None)?)
            .separator()
            .item(&item(app, "save", "立即保存", Some("CmdOrCtrl+S"))?)
            .item(&item(
                app,
                "desktop-save-as",
                "另存为…",
                Some("CmdOrCtrl+Shift+S"),
            )?)
            .item(&item(app, "project-open", "导入为副本…", None)?)
    } else {
        file.separator()
            .item(&item(app, "save", "保存本机副本", Some("CmdOrCtrl+S"))?)
            .item(&item(app, "reopen-local", "重开本机副本", None)?)
    };
    let file = file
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
        .item(&item(app, "project-export-png", "导出画板为 PNG…", None)?);
    let file = if cfg!(windows) {
        let mind_export = SubmenuBuilder::new(app, "导出脑图")
            .item(&item(app, "mind-export-pdf", "PDF…", None)?)
            .item(&item(app, "mind-export-svg", "SVG…", None)?)
            .item(&item(app, "mind-export-pptx", "PowerPoint…", None)?)
            .build()?;
        file.separator()
            .item(&item(app, "mind-import-file", "导入脑图文件…", None)?)
            .item(&mind_export)
    } else {
        file
    };
    let file = file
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
        .item(&item(
            app,
            "fullscreen",
            "切换全屏",
            if cfg!(target_os = "macos") {
                Some("Ctrl+Cmd+F")
            } else {
                Some("F11")
            },
        )?)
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

pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let action = match event.id().as_ref() {
        "project-new" => "project-new",
        "open-project" => "open-project",
        "desktop-drafts-open" => "desktop-drafts-open",
        "desktop-legacy-open" => "desktop-legacy-open",
        "desktop-save-as" => "desktop-save-as",
        "project-open" => "project-open",
        "save" => "save",
        "reopen-local" => "reopen-local",
        "project-export" => "project-export",
        "project-export-editable" => "project-export-editable",
        "project-export-markdown" => "project-export-markdown",
        "project-export-png" => "project-export-png",
        "mind-import-file" => "mind-import-file",
        "mind-export-pdf" => "mind-export-pdf",
        "mind-export-svg" => "mind-export-svg",
        "mind-export-pptx" => "mind-export-pptx",
        "window-close" => "window-close",
        "undo" => "undo",
        "redo" => "redo",
        "zoom-in" => "zoom-in",
        "zoom-out" => "zoom-out",
        "zoom-reset" => "zoom-reset",
        "fit" => "fit",
        "fullscreen" => "fullscreen",
        "view-options" => "view-options",
        "desktop-settings-open" => "desktop-settings-open",
        _ => return,
    };
    if !cfg!(windows) && action == "project-new" {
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
