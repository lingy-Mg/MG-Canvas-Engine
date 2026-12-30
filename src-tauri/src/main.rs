#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(any(windows, target_os = "macos"))]
mod collaboration;
#[cfg(windows)]
mod desktop_buffer;
#[cfg(any(windows, target_os = "macos"))]
mod markdown_media;
#[cfg(any(windows, target_os = "macos"))]
mod attachment_files;
#[cfg(windows)]
mod desktop_entry;
#[cfg(windows)]
mod desktop_fonts;
#[cfg(windows)]
mod font_download;
#[cfg(windows)]
mod desktop_login;
#[cfg(windows)]
mod desktop_pin_store;
#[cfg(windows)]
mod desktop_clipboard;
#[cfg(windows)]
mod desktop_documents;
#[cfg(any(windows, target_os = "macos"))]
mod desktop_encryption;
#[cfg(windows)]
mod desktop_project;
#[cfg(windows)]
mod desktop_project_watch;
#[cfg(any(windows, target_os = "macos"))]
mod desktop_queue;
#[cfg(any(windows, target_os = "macos"))]
#[cfg_attr(target_os = "macos", allow(dead_code))]
mod desktop_recovery;
#[cfg(any(windows, target_os = "macos"))]
mod desktop_settings;
#[cfg(any(windows, target_os = "macos"))]
mod desktop_storage;
#[cfg(target_os = "macos")]
#[path = "workbench/placement.rs"]
mod placement;
#[cfg(windows)]
mod file_display;
#[cfg(windows)]
mod desktop_shutdown;
#[cfg(any(windows, target_os = "macos"))]
mod software_update;
#[cfg(windows)]
mod desktop_windows;
#[cfg(windows)]
mod desktop_embed;
#[cfg(windows)]
mod desktop_layer;
#[cfg(windows)]
mod desktop_pin_shell;
#[cfg(windows)]
mod desktop_pins;
#[cfg(not(target_os = "android"))]
mod workbench_menu;
#[cfg(target_os = "macos")]
mod desktop_mcp;
#[cfg(target_os = "macos")]
mod macos_mcp;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod macos_project;
#[cfg(target_os = "macos")]
mod macos_share;
#[cfg(target_os = "macos")]
mod macos_login;
#[cfg(target_os = "macos")]
mod macos_standby;

// Keep names created on either desktop usable on Windows.
#[cfg(any(windows, target_os = "macos"))]
fn windows_file_character(c: char) -> char {
    if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
        '_'
    } else {
        c
    }
}

#[cfg(any(windows, target_os = "macos"))]
fn reserved_windows_file_name(name: &str) -> bool {
    let first = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    matches!(
        first.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || (first.starts_with("COM") || first.starts_with("LPT"))
        && matches!(
            first.get(3..),
            Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
        )
}

#[cfg(windows)]
mod workbench {
    use super::{reserved_windows_file_name, windows_file_character};
    pub(crate) mod boards;
    pub(crate) mod placement;
    mod standby;
    mod tray;
    mod update;
    pub(crate) use update::prepare_update;

    use super::collaboration::{Action, Invite};
    use super::desktop_documents::{read_mindmap_file, save_document_export, DocumentExportFormat};
    use super::desktop_encryption::Password;
    use super::desktop_pin_store::PinStore;
    use super::desktop_project::{
        choose_path, draft_path, list_drafts, project_path, read_draft_with_password, read_import,
        save_draft, unused_desktop_project, versions, ProjectDialog, ProjectFile, ProjectLocation,
        ProjectUpdate,
    };
    use super::desktop_queue::Job;
    use super::desktop_settings::{instance_storage, PreferenceChange, ProjectSettings};
    use super::desktop_shutdown::watch_session_end;
    use super::desktop_storage::{drafts_root, LocationAction};
    use super::desktop_windows::{
        closed_workbench, OpenOrigin, OpenRoute, OpeningProject, PendingProject, ProjectFiles,
        ProjectUpload, ProjectWindow, Workbenches,
    };
    use super::workbench_menu::workbench_page;
    use mg_canvas_desktop::desktop_control::{pipe, Failure, Request, PROJECT_LIMIT};
    use serde::{Deserialize, Serialize};
    use serde_json::{json, Value};
    use std::{
        fs, io,
        path::PathBuf,
        sync::{atomic::Ordering, Arc},
        time::Duration,
    };
    use tauri::{
        ipc::{InvokeBody, InvokeResponseBody, Request as InvokeRequest, Response},
        AppHandle, Manager, Webview, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    };
    use tokio::{
        io::AsyncReadExt, net::windows::named_pipe::NamedPipeServer, task::JoinSet, time::timeout,
    };
    use windows_sys::Win32::{
        Foundation::ERROR_ACCESS_DENIED,
        UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR},
    };

    fn versions_directory(app: &AppHandle) -> Result<PathBuf, String> {
        instance_storage(app.path().app_local_data_dir().ok())
            .map(|path| path.join("versions"))
            .ok_or_else(|| "找不到本机版本目录。".into())
    }

    fn release_draft(webview: &Webview, state: &Arc<ProjectWindow>, remove: bool) {
        let windows = webview.state::<Workbenches>();
        let _guard = remove.then(|| windows.disk_writes.lock().unwrap());
        let key = windows.take_draft(state);
        if let Some(key) = key.filter(|_| remove) {
            if let Ok(path) = drafts_root()
                .and_then(|dir| draft_path(&dir, &key).map_err(|failure| failure.message))
            {
                let _ = fs::remove_file(path);
            }
        }
    }

    fn current_file(files: &ProjectFiles, id: Option<&str>) -> Result<Option<ProjectFile>, String> {
        if files.current.as_ref().map(|file| file.id.as_str()) != id {
            return Err("当前工程已切换，请重试。".into());
        }
        Ok(files.current.clone())
    }

    pub(super) fn authorize(webview: &Webview) -> Result<Arc<ProjectWindow>, String> {
        if webview.url().is_ok_and(|url| workbench_page(&url)) {
            if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                return Ok(state);
            }
        }
        Err(
            "此命令仅供本地工作台使用。 / This command requires the local Map It Out workbench."
                .into(),
        )
    }

    #[tauri::command]
    async fn desktop_copy_image(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<(), String> {
        let state = authorize(&webview)?;
        let files = state.files.lock().await;
        let owner_id = request
            .headers()
            .get("x-mgcanvas-owner")
            .map(|id| id.as_bytes());
        let protected = files.current.as_ref().filter(|file| file.encrypted());
        if owner_id != protected.map(|file| file.id.as_bytes()) {
            return Err("画板已切换，请重新复制。".into());
        }
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("缺少图片原始数据。".into());
        };
        let mime = request
            .headers()
            .get("x-mgcanvas-format")
            .and_then(|header| header.to_str().ok())
            .ok_or("缺少图片格式。")?;
        let owner = webview.window().hwnd().map_err(|e| e.to_string())?;
        webview
            .state::<super::desktop_clipboard::ImageClipboard>()
            .write(owner.0, mime, bytes)
    }

    fn publish_minimized(webview: &Webview, minimized: bool) {
        if webview.url().is_ok_and(|url| workbench_page(&url)) {
            let script = if minimized {
                "window.__MGCANVAS_MINIMIZED__=true;window.dispatchEvent(new Event('mgcanvas-window-visibility'))"
            } else {
                "window.__MGCANVAS_MINIMIZED__=false;window.dispatchEvent(new Event('mgcanvas-window-visibility'))"
            };
            let _ = webview.eval(script);
        }
    }

    #[tauri::command]
    async fn desktop_next(webview: Webview, prefetch: Option<bool>) -> Result<Option<Job>, String> {
        let state = authorize(&webview)?;
        // Before the editor installs its close handler, only a hidden window
        // with a pending project can start receiving work.
        if prefetch == Some(true)
            && (webview.window().is_visible().unwrap_or(true)
                || state.files.lock().await.pending.is_none())
        {
            return Ok(None);
        }
        if state.reset_binding.swap(false, Ordering::AcqRel) {
            let mut files = state.files.lock().await;
            webview
                .state::<Workbenches>()
                .bind_window(&state, None)
                .map_err(|failure| failure.message)?;
            files.current = None;
            release_draft(&webview, &state, false);
        }
        state.close_ready.store(true, Ordering::Relaxed);
        if webview.label() == "main" && prefetch != Some(true) {
            standby::ready(webview.app_handle());
        }
        Ok(state.queue.next().await)
    }

    #[tauri::command]
    async fn desktop_complete(webview: Webview, id: String, result: Value) -> Result<(), String> {
        authorize(&webview)?
            .queue
            .complete(&id, result)
            .map_err(str::to_owned)
    }

    #[tauri::command]
    async fn desktop_show_project_recovery(webview: Webview) -> Result<(), String> {
        let state = authorize(&webview)?;
        if state.files.lock().await.pending.is_none() {
            return Err("没有正在打开的工程。".into());
        }
        // Startup previews normally reveal the first frame. A restored pin
        // owns a hidden editor, never a password or recovery prompt.
        if state.hidden_for_pins.load(Ordering::Acquire) {
            return Ok(());
        }
        let window = webview
            .get_webview_window(webview.label())
            .ok_or_else(|| closed_workbench().message)?;
        reveal(&window).map_err(|error| error.to_string())
    }

    #[tauri::command]
    async fn desktop_new_project(
        webview: Webview,
        app: AppHandle,
        practice: Option<bool>,
        encrypted: Option<bool>,
    ) -> Result<(), String> {
        authorize(&webview)?;
        create_project_window(
            &app,
            practice.unwrap_or(false),
            None,
            encrypted.unwrap_or(false),
        )
    }

    // Announcements only open bundled destinations by key.
    fn desktop_link(resource: &str) -> Option<&'static str> {
        let links: std::collections::BTreeMap<&str, &str> =
            serde_json::from_str(include_str!("../../app/desktop-links.json")).ok()?;
        links.get(resource).copied()
    }

    #[tauri::command]
    fn desktop_open_link(webview: Webview, resource: String) -> Result<(), String> {
        authorize(&webview)?;
        let url = desktop_link(&resource).ok_or("未知的公告链接。")?;
        open_in_browser(url)
    }

    #[tauri::command]
    fn open_sticky_link(webview: Webview, url: String) -> Result<(), String> {
        authorize(&webview)?;
        let target = mg_canvas_desktop::sticky_link_url(&url)?;
        open_in_browser(target.as_str())
    }

    fn open_in_browser(url: &str) -> Result<(), String> {
        use std::ptr::{null, null_mut};
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

        let target: Vec<u16> = url.encode_utf16().chain([0]).collect();
        let result = unsafe {
            ShellExecuteW(
                null_mut(),
                windows_sys::w!("open"),
                target.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        if result as isize <= 32 {
            return Err("无法打开默认浏览器。".into());
        }
        Ok(())
    }

    #[test]
    fn announcement_only_opens_known_project_links() {
        let project = "https://github.com/lingy-Mg/MG-Canvas-Engine";
        assert_eq!(desktop_link("home"), Some(project));
        assert_eq!(
            desktop_link("releases").unwrap(),
            format!("{project}/releases")
        );
        assert_eq!(
            desktop_link("guide").unwrap(),
            format!("{project}/blob/main/docs/Editing.md")
        );
        assert_eq!(desktop_link(project), None);
        assert_eq!(desktop_link("unknown"), None);
    }

    #[tauri::command]
    fn desktop_fonts(webview: Webview) -> Result<Vec<String>, String> {
        authorize(&webview)?;
        super::desktop_fonts::families()
    }

    #[tauri::command]
    async fn desktop_writing(
        webview: Webview,
        font: Option<String>,
        download: bool,
    ) -> Result<InvokeResponseBody, String> {
        use mg_canvas_desktop::handwriting;
        authorize(&webview)?;
        let dir = handwriting::directory(webview.app_handle()).ok_or("字体缓存不可用")?;
        // A theme requests its two or three subsets concurrently. No network
        // work on the UI thread, and no URL or filesystem path supplied by JS.
        tokio::task::spawn_blocking(move || {
            let Some(name) = font else {
                let cached: Vec<_> = handwriting::FONTS
                    .iter()
                    .filter(|f| f.cached(&dir).is_some())
                    .map(|f| f.name)
                    .collect();
                return Ok(InvokeResponseBody::Json(json!(cached).to_string()));
            };
            let subset = handwriting::font(&name).ok_or("未知字体")?;
            let bytes = if download {
                subset
                    .ensure(&dir, super::font_download::fetch)
                    .map_err(|e| e.to_string())?
            } else {
                subset.cached(&dir).ok_or("字体尚未下载")?
            };
            Ok(InvokeResponseBody::Raw(bytes))
        })
        .await
        .map_err(|error| error.to_string())?
    }

    #[tauri::command]
    async fn desktop_share(webview: Webview, action: Action) -> Result<Value, String> {
        let state = authorize(&webview)?;
        if matches!(&action, Action::Host { .. } | Action::Join { .. }) {
            if webview.state::<Workbenches>().updating() {
                return Err("正在准备软件更新。".into());
            }
            let files = state.files.lock().await;
            if files.current.as_ref().is_some_and(ProjectFile::encrypted)
                || files.pending.as_ref().is_some_and(|p| p.file.encrypted())
            {
                return Err("加密画板不能共享。".into());
            }
            return state
                .sharing
                .get_or_init(Default::default)
                .handle(action)
                .await;
        }
        let sharing = state.sharing.get_or_init(Default::default);
        let invite = match action {
            Action::Open { link } => Invite::parse(&link)?,
            Action::OpenLocal { id } => sharing.local_member(&id)?,
            other => return sharing.handle(other).await,
        };
        create_project_window(webview.app_handle(), false, Some(invite), false)?;
        Ok(Value::Null)
    }

    fn create_project_window(
        app: &AppHandle,
        practice: bool,
        invitation: Option<Invite>,
        encrypted: bool,
    ) -> Result<(), String> {
        let workbenches = app.state::<Workbenches>();
        let prefix = if invitation.is_some() {
            "project-join"
        } else if encrypted {
            "project-secure"
        } else if practice {
            "project-practice"
        } else {
            "project-blank"
        };
        let label = format!("{prefix}-{}", workbenches.id());
        if !workbenches.register(label.clone()) {
            return Err("正在准备软件更新。".into());
        }
        if let Some(invite) = invitation {
            let window = workbenches.get(&label).unwrap();
            window.sharing.get_or_init(Default::default).invite(invite);
        }
        let result = build_project_window(app, &label).map(reveal_blank_when_placed);
        if result.is_err() {
            workbenches.remove(&label);
        }
        result
    }

    fn build_project_window(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
        let mut config = app.config().app.windows[0].clone();
        config.label = label.to_owned();
        config.visible = false;
        config.focus = false;
        let window = WebviewWindowBuilder::from_config(app, &config)
            .and_then(|builder| builder.on_navigation(workbench_page).build())
            .map_err(|error| error.to_string())?;
        watch_session_end(&window);
        Ok(window)
    }

    pub(crate) fn activate(window: &WebviewWindow) {
        #[cfg(windows)]
        if crate::desktop_embed::embedded(window) {
            let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-embed-edit'))");
            return;
        }
        if !window.is_visible().unwrap_or(true) && window.show().is_err() {
            return;
        }
        let _ = window.unminimize();
        let _ = window.set_focus();
        window.state::<Workbenches>().focus(window.label());
    }

    fn reveal(window: &WebviewWindow) -> tauri::Result<()> {
        if !window.is_visible()? {
            window.show()?;
            activate(window);
        }
        Ok(())
    }

    // A page load can finish while the WebView is still restoring its window.
    // Only blank windows use this fallback. A real project owns its first frame.
    fn reveal_blank_when_placed(window: WebviewWindow) {
        let Some(state) = window.state::<Workbenches>().get(window.label()) else {
            return;
        };
        tauri::async_runtime::spawn(async move {
            let _ = timeout(Duration::from_secs(1), state.placement_ready.notified()).await;
            // A parked workbench can reuse "main" after the old HWND is closed.
            if window.state::<Workbenches>().get(window.label())
                .is_some_and(|current| Arc::ptr_eq(&state, &current))
            {
                if let Err(error) = reveal(&window) {
                    error_dialog(&error.to_string());
                }
            }
        });
    }

    fn notify_project_settings(app: &AppHandle, except: Option<&str>) {
        for (label, window) in app.webview_windows() {
            if Some(label.as_str()) != except && window.url().is_ok_and(|url| workbench_page(&url)) {
                let _ = window.eval(
                    "window.dispatchEvent(new Event('mgcanvas-project-settings-changed'))",
                );
            }
        }
    }

    fn placement_key(path: &std::path::Path) -> String {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(path.as_os_str().as_encoded_bytes()))
    }

    #[tauri::command]
    async fn desktop_placement(
        webview: Webview,
        restore: Option<placement::Bounds>,
        check: bool,
        displays_changed: Option<bool>,
    ) -> Result<Value, String> {
        let state = authorize(&webview)?;
        let key = if check {
            None
        } else {
            webview.state::<Workbenches>().bound_path(&state).map(|path| placement_key(&path))
        };
        // The startup restore always submits a target, even for default bounds.
        // Reading the current rectangle or checking focus cannot signal readiness.
        let applying = restore.is_some() && !check;
        let bounds = placement::placement(
            webview.window(), restore, check, displays_changed.unwrap_or(false),
        ).await;
        if applying {
            state.placement_ready.notify_one();
        }
        Ok(json!({"key": key, "bounds": bounds?}))
    }

    #[tauri::command]
    async fn desktop_project_settings(
        webview: Webview,
        change: Option<PreferenceChange>,
        recovery_location: Option<LocationAction>,
    ) -> Result<Value, String> {
        let state = authorize(&webview)?;
        let windows = webview.state::<Workbenches>();
        let settings = windows.project_settings();
        let location = match recovery_location {
            Some(LocationAction::Choose) => {
                let start = settings
                    .recovery_directory()
                    .and_then(|p| p.parent().map(std::path::Path::to_owned));
                choose_path(webview.window(), ProjectDialog::RecoveryFolder, start)
                    .await?
                    .map(Some)
            }
            Some(LocationAction::Default) => Some(None),
            None => None,
        };
        let relocated = if let Some(parent) = location {
            let writes = windows.disk_writes.clone();
            let config = settings.clone();
            tokio::task::spawn_blocking(move || {
                let _guard = writes.lock().unwrap();
                config.set_recovery_directory(parent)
            })
            .await
            .map_err(|e| e.to_string())??
        } else {
            false
        };
        let (preferences, changed, login) = standby::preferences(webview.app_handle(), change).await?;
        if changed || relocated {
            notify_project_settings(webview.app_handle(), Some(webview.label()));
        }
        Ok(json!({
            "recoveryDirectory": settings.recovery_directory(),
            "customRecovery": settings.custom_recovery(),
            "openMode": preferences.open_mode,
            "startup": preferences.startup,
            "prewarm": preferences.prewarm,
            "trayActive": webview.state::<standby::Standby>().installed(),
            "startAtLogin": login.as_ref().ok(),
            "pinStartAtLogin": settings.pin_start_at_login().ok(),
            "loginError": login.err(),
            "watchExternalChanges": preferences.watch_external_changes,
            "versionHistory": preferences.version_history,
            "fileIcon": preferences.display.icon,
            "thumbnails": preferences.display.thumbnails,
            "fileDisplayInstalled": preferences.display.installed,
            "blankStart": webview.label().starts_with("project-blank-") ||
                state.blank_start.load(Ordering::Acquire),
            "recentProjects": webview.state::<Workbenches>().project_settings().recent_projects(),
        }))
    }

    #[tauri::command]
    async fn desktop_cancel_quit(webview: Webview) -> Result<(), String> {
        authorize(&webview)?;
        standby::closed(webview.app_handle(), webview.label(), true);
        Ok(())
    }

    #[tauri::command]
    async fn desktop_close_project(webview: Webview, keep_draft: bool) -> Result<(), String> {
        let state = authorize(&webview)?;
        if webview.state::<Workbenches>().updating() {
            return Err("正在准备软件更新。".into());
        }
        release_draft(&webview, &state, !keep_draft);
        webview
            .window()
            .destroy()
            .map_err(|error| error.to_string())
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SavedProject {
        encrypted: bool,
        file_id: String,
        file_name: String,
        file_path: String,
        tail_save: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        rename_error: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        version_warning: Option<String>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    enum SaveMode {
        Current,
        Rename,
        Choose,
        Desktop,
        Automatic,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct SaveArguments {
        prepared: Option<String>,
        password: Option<Password>,
        old_password: Option<Password>,
        file_id: Option<String>,
        suggested_name: String,
        mode: SaveMode,
        empty_board: Option<bool>,
        #[serde(default)]
        recreate_missing: bool,
        checkpoint: Option<String>,
        upload_id: Option<String>,
        #[serde(default)]
        manifest: bool,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct CheckpointArguments {
        file_id: Option<String>,
        draft_id: String,
        draft: Option<Value>,
        upload_id: Option<String>,
        #[serde(default)]
        manifest: bool,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CheckpointSaved {
        warning: Option<String>,
        checkpoint: Option<String>,
        needs_archive: bool,
    }

    fn project_write_request<T: serde::de::DeserializeOwned>(
        body: &InvokeBody,
        meta_limit: usize,
    ) -> Result<(T, Option<&[u8]>), String> {
        match body {
            InvokeBody::Json(value) => serde_json::from_value(value.clone())
                .map(|args| (args, None))
                .map_err(|_| "保存工程参数无效。".into()),
            InvokeBody::Raw(frame) => {
                let (header, body) = frame.split_at_checked(4).ok_or("保存工程参数无效。")?;
                let size = u32::from_le_bytes(header.try_into().unwrap()) as usize;
                if size > meta_limit {
                    return Err("保存工程参数过长。".into());
                }
                let (meta, bytes) = body.split_at_checked(size).ok_or("保存工程参数无效。")?;
                if bytes.len() > PROJECT_LIMIT || !bytes.starts_with(b"PK\x03\x04") {
                    return Err("工程文件无效或超过 288 MiB。".into());
                }
                let args = serde_json::from_slice(meta).map_err(|_| "保存工程参数无效。")?;
                Ok((args, Some(bytes)))
            }
        }
    }

    const PROJECT_TRANSFER_CHUNK: usize = 4 * 1024 * 1024;

    fn startup_chunk(bytes: &[u8], offset: usize) -> Option<Vec<u8>> {
        if !offset.is_multiple_of(PROJECT_TRANSFER_CHUNK) || offset >= bytes.len() {
            return None;
        }
        Some(bytes[offset..bytes.len().min(offset + PROJECT_TRANSFER_CHUNK)].to_vec())
    }

    #[test]
    fn startup_reads_aligned_chunks_of_one_pending_snapshot() {
        let mut bytes = vec![12; PROJECT_TRANSFER_CHUNK];
        bytes.extend_from_slice(b"end");
        let first = startup_chunk(&bytes, 0).unwrap();
        assert_eq!(first.len(), PROJECT_TRANSFER_CHUNK);
        assert_eq!(
            startup_chunk(&bytes, PROJECT_TRANSFER_CHUNK).unwrap(),
            b"end"
        );
        assert!(startup_chunk(&bytes, 1).is_none());
        assert!(startup_chunk(&bytes, PROJECT_TRANSFER_CHUNK * 2).is_none());
        assert!(startup_chunk(&bytes, usize::MAX).is_none());
    }

    fn append_project_upload(
        slot: &mut Option<ProjectUpload>,
        id: &str,
        size: usize,
        offset: usize,
        bytes: &[u8],
    ) -> Result<(), String> {
        if id.len() != 36
            || !id
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
            || !(PROJECT_TRANSFER_CHUNK + 1..=PROJECT_LIMIT).contains(&size)
            || bytes.is_empty()
            || bytes.len() > PROJECT_TRANSFER_CHUNK
            || offset > size
            || bytes.len() > size - offset
        {
            return Err("工程传输数据无效。".into());
        }
        if offset == 0 {
            if !bytes.starts_with(b"PK\x03\x04") {
                return Err("工程传输数据无效。".into());
            }
            *slot = Some(ProjectUpload {
                id: id.to_owned(),
                size,
                bytes: Vec::with_capacity(size),
            });
        }
        let upload = slot
            .as_mut()
            .filter(|upload| upload.id == id && upload.size == size && upload.bytes.len() == offset)
            .ok_or("工程数据尚未传完或传输已过期。")?;
        upload.bytes.extend_from_slice(bytes);
        Ok(())
    }

    #[tauri::command]
    fn desktop_project_upload(webview: Webview, request: InvokeRequest<'_>) -> Result<(), String> {
        let state = authorize(&webview)?;
        let header = |name: &str| {
            request
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        let id = header("x-mgcanvas-upload").ok_or("工程传输编号无效。")?;
        let size = header("x-mgcanvas-size")
            .and_then(|size| size.parse().ok())
            .ok_or("工程传输大小无效。")?;
        let offset = header("x-mgcanvas-offset")
            .and_then(|offset| offset.parse().ok())
            .ok_or("工程传输位置无效。")?;
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("工程传输数据无效。".into());
        };
        let mut slot = state.upload.lock().unwrap();
        append_project_upload(&mut slot, id, size, offset, bytes)
    }

    fn project_write_bytes(
        state: &ProjectWindow,
        archive: Option<&[u8]>,
        upload_id: Option<&str>,
    ) -> Result<Option<Vec<u8>>, String> {
        if let Some(id) = upload_id {
            if archive.is_some() {
                return Err("工程传输数据重复。".into());
            }
            let mut slot = state.upload.lock().unwrap();
            if slot
                .as_ref()
                .is_some_and(|upload| upload.id == id && upload.bytes.len() == upload.size)
            {
                return Ok(slot.take().map(|upload| upload.bytes));
            }
            return Err("工程数据尚未传完或传输已过期。".into());
        }
        Ok(archive.map(<[u8]>::to_vec))
    }

    #[cfg(test)]
    #[test]
    fn accepts_binary_project_frames_and_rejects_truncated_requests() {
        let meta = br#"{"fileId":"42","suggestedName":"Example","mode":"current"}"#;
        let archive = b"PK\x03\x04data\x00";
        let mut frame = (meta.len() as u32).to_le_bytes().to_vec();
        frame.extend_from_slice(meta);
        frame.extend_from_slice(archive);
        let body = InvokeBody::Raw(frame.clone());
        let (args, bytes) = project_write_request::<SaveArguments>(&body, 1024).unwrap();
        assert_eq!(args.file_id.as_deref(), Some("42"));
        assert_eq!(bytes, Some(archive.as_slice()));
        assert!(project_write_request::<SaveArguments>(&body, 1).is_err());
        frame.truncate(5);
        assert!(project_write_request::<SaveArguments>(&InvokeBody::Raw(frame), 1024).is_err());
    }

    #[cfg(test)]
    #[test]
    fn a_large_project_upload_can_be_consumed_only_once_and_after_all_bytes_arrive() {
        let state = ProjectWindow::default();
        let id = "01234567-89ab-cdef-0123-456789abcdef";
        let size = PROJECT_TRANSFER_CHUNK + 9;
        let mut prefix = vec![0x80; PROJECT_TRANSFER_CHUNK];
        prefix[..4].copy_from_slice(b"PK\x03\x04");
        {
            let mut slot = state.upload.lock().unwrap();
            append_project_upload(&mut slot, id, size, 0, &prefix).unwrap();
            assert!(append_project_upload(&mut slot, id, size, 4, b"duplicate").is_err());
        }
        assert!(project_write_bytes(&state, None, Some(id)).is_err());
        append_project_upload(
            &mut state.upload.lock().unwrap(),
            id,
            size,
            PROJECT_TRANSFER_CHUNK,
            b"last part",
        )
        .unwrap();
        let result = project_write_bytes(&state, None, Some(id))
            .unwrap()
            .unwrap();
        assert_eq!(result.len(), size);
        assert_eq!(&result[PROJECT_TRANSFER_CHUNK..], b"last part");
        assert!(project_write_bytes(&state, None, Some(id)).is_err());
    }

    fn workbench_file_name(suggested_name: &str, extension: &str) -> String {
        let name: String = suggested_name
            .chars()
            .take(110)
            .map(windows_file_character)
            .collect();
        let stem = name.trim_matches([' ', '.']);
        format!(
            "{}.{extension}",
            if stem.is_empty() || reserved_windows_file_name(stem) {
                "未命名"
            } else {
                stem
            }
        )
    }

    fn attachment_file_name(name: &str) -> String {
        let mut name: String = name.chars().map(windows_file_character).collect();
        name.truncate(name.trim_end_matches([' ', '.']).len());
        if name.is_empty() {
            return "附件".into();
        }
        if reserved_windows_file_name(&name) {
            name.replace_range(..1, "_");
        }
        name
    }

    #[tauri::command]
    async fn desktop_save_project(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<Option<SavedProject>, String> {
        let state = authorize(&webview)?;
        let (
            SaveArguments {
                prepared,
                password,
                old_password,
                file_id,
                suggested_name,
                mode,
                empty_board,
                recreate_missing,
                checkpoint,
                upload_id,
                manifest,
            },
            archive,
        ) = project_write_request(request.body(), 64 * 1024)?;
        let workbenches = webview.state::<Workbenches>();
        let mut files = state.files.lock().await;
        let existing = current_file(&files, file_id.as_deref())?;
        let automatic = matches!(mode, SaveMode::Automatic);
        let rename = matches!(mode, SaveMode::Rename);
        let choose = matches!(mode, SaveMode::Choose);
        let protected = existing.as_ref().is_some_and(ProjectFile::encrypted);
        let changing = password.is_some()
            && old_password.is_some()
            && protected
            && matches!(mode, SaveMode::Current);
        if (protected
            && (automatic
                || matches!(mode, SaveMode::Desktop)
                || manifest
                || (choose && password.is_none())))
            || ((password.is_some() || old_password.is_some())
                && !changing
                && !(choose && password.is_some() && old_password.is_none()))
            || (password.is_some() && (manifest || checkpoint.is_some()))
        {
            return Err("加密画板需要完整保存，请确认保存方式和密码。".into());
        }
        if password.is_some() && state.sharing.get().is_some_and(|session| session.active()) {
            return Err("请先停止共享，再加密画板。".into());
        }
        let bound = matches!(mode, SaveMode::Current) || automatic || rename;
        if checkpoint.is_some()
            && (archive.is_some()
                || upload_id.is_some()
                || existing.is_none()
                || !bound)
        {
            return Err("此保存位置需要完整的工程。".into());
        }
        if automatic
            && existing
                .as_ref()
                .is_some_and(|file| file.automatic_name.is_none())
        {
            return Err("此工程使用固定的保存位置。".into());
        }
        let has_name = !suggested_name.is_empty();
        let suggested = workbench_file_name(&suggested_name, "mgcanvas");
        if rename && suggested != format!("{suggested_name}.mgcanvas") {
            return Err("请输入有效的工程文件名。".into());
        }
        let archive = project_write_bytes(&state, archive, upload_id.as_deref())?;
        if manifest && (existing.is_none() || archive.is_none() || !bound) {
            return Err("增量保存需要已绑定的工程。".into());
        }
        let selected = match mode {
            SaveMode::Current | SaveMode::Rename => None,
            SaveMode::Choose if prepared.is_some() => {
                Some((crate::attachment_files::take_save(&webview, prepared.unwrap())?, false))
            }
            SaveMode::Choose => {
                let Some(path) = choose_path(
                    webview.window(),
                    ProjectDialog::Save(suggested.clone()),
                    None,
                )
                .await?
                else {
                    return Ok(None);
                };
                Some((path, false))
            }
            SaveMode::Automatic if existing.is_some() => None,
            SaveMode::Desktop | SaveMode::Automatic => Some((
                webview
                    .path()
                    .desktop_dir()
                    .map_err(|error| error.to_string())?,
                true,
            )),
        };
        let writes = workbenches.disk_writes.clone();
        let id = workbenches.id();
        let owner = webview.clone();
        let window = state.clone();
        let (file, result) = tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            let workbenches = owner.state::<Workbenches>();
            let (location, unused) = match selected {
                Some((directory, true)) => (
                    ProjectLocation::resolve(unused_desktop_project(
                        &directory, &suggested, None,
                    )?)?,
                    true,
                ),
                Some((path, false)) => (ProjectLocation::resolve(path)?, false),
                None => {
                    let file = existing
                        .as_ref()
                        .ok_or_else(|| Failure::new("INVALID", "工程尚未选择保存位置。"))?;
                    (ProjectLocation::at_canonical_path(file.path.clone()), false)
                }
            };
            workbenches.check_save(&window, &location)?;
            if choose && empty_board == Some(true) && location.path.try_exists().map_err(Failure::io)? {
                return Err(Failure::new("CONFLICT", "请为空白画板选择新文件名。"));
            }
            if password.is_some() && !changing && location.path.try_exists().map_err(Failure::io)? {
                return Err(Failure::new(
                    "CONFLICT",
                    "请使用未占用的新文件名保存加密画板。",
                ));
            }
            let (mut file, save_as) = match existing {
                _ if password.is_some() && !changing => {
                    (ProjectFile::new(id.clone(), location.path), true)
                }
                Some(file) if file.path == location.path => (file, false),
                _ if unused => (ProjectFile::new(id, location.path), false),
                _ => (ProjectFile::selected(id, location.path)?, true),
            };
            let recreate = recreate_missing
                && !unused
                && !save_as
                && !file.path.try_exists().map_err(Failure::io)?;
            // The save may beat the watcher. Ask for a full snapshot even for
            // an unchanged board, a checkpoint receipt or a ZIP tail update.
            if recreate && (manifest || archive.is_none()) {
                return Ok((file, None));
            }
            let rename_plan = (|| {
                let changed = automatic
                    && has_name
                    && file
                        .automatic_name
                        .as_ref()
                        .is_some_and(|name| name != &suggested);
                if !rename && !changed {
                    return Ok(None);
                }
                let path = unused_desktop_project(
                    file.path.parent().unwrap(),
                    &suggested,
                    Some(&file.path),
                )?;
                if path == file.path {
                    return Ok(None);
                }
                workbenches.check_save(
                    &window,
                    &ProjectLocation::at_canonical_path(path.clone()),
                )?;
                Ok::<_, Failure>(Some(path))
            })();
            if empty_board == Some(true) && !recreate {
                file.protect_before_clear()?;
            }
            let written = if let Some(pass) = password {
                let bytes =
                    archive.ok_or_else(|| Failure::new("INVALID", "加密需要完整的工程。"))?;
                file.save_with_password(&bytes, &pass, old_password.as_ref())?;
                if changing {
                    file.id = workbenches.id();
                }
                Ok(true)
            } else {
                match (archive, checkpoint.as_deref()) {
                    (Some(project), _) if recreate => {
                        file.recreate_archive(&project).map(|()| true)
                    }
                    (Some(project), _) if manifest => file.save_manifest(&project),
                    (Some(project), _) if save_as => file.save_archive_as(&project).map(|()| true),
                    (Some(project), _) => file.save_archive(Arc::new(project)).map(|()| true),
                    (None, Some(receipt)) => file.save_checkpoint(receipt).map(|()| true),
                    (None, None) if !choose && !unused && !save_as => file.verify().map(|()| true),
                    (None, None) => Err(Failure::new("INVALID", "更换保存位置需要完整的工程。")),
                }
            };
            if let Ok(false) = written {
                return Ok((file, None));
            }
            if matches!(written, Ok(true)) && empty_board == Some(false) {
                file.resume_rotation();
            }
            let before_rename = file.path.clone();
            let result = written.map(|_| {
                rename_plan
                    .and_then(|path| match path {
                        Some(path) => file.rename_saved(path),
                        None => Ok(()),
                    })
                    .err()
            });
            if let Ok(ref rename_error) = result {
                if automatic && has_name && rename_error.is_none() {
                    file.automatic_name = Some(suggested);
                } else if choose || (rename && rename_error.is_none()) {
                    file.automatic_name = None;
                }
                let saved = ProjectLocation::at_canonical_path(file.path.clone());
                workbenches.bind_window(&window, Some(saved))?;
            }
            let result = result.map(|rename_error| {
                let mut warning = if workbenches.project_settings().preferences().version_history {
                    versions_directory(owner.app_handle())
                        .and_then(|dir| file.archive_version(&dir).map_err(|e| e.message))
                        .err()
                        .map(|message| format!("工程已保存，但未能保存独立历史版本。{message}"))
                } else {
                    None
                };
                // Only follow a successful in-place rename. Save As keeps the
                // previous board and its pins independent of the new file.
                if before_rename != file.path {
                    if let Err(error) = owner.state::<PinStore>().rename(&before_rename, &file.path) {
                        let message = format!("画板已改名，但未能更新桌面固定设置。{error}");
                        warning = Some(match warning {
                            Some(old) => format!("{old} {message}"),
                            None => message,
                        });
                    }
                }
                (rename_error, warning)
            });
            Ok::<_, Failure>((file, Some(result)))
        })
        .await
        .map_err(|error| error.to_string())?
        .map_err(|failure| failure.message)?;
        let Some(result) = result else {
            return Ok(None);
        };
        if files
            .current
            .as_ref()
            .is_some_and(|bound| bound.id == file.id)
            || result.is_ok()
        {
            files.current = Some(file.clone());
        }
        let (rename_error, version_warning) = result.map_err(|failure| failure.message)?;
        release_draft(&webview, &state, !file.encrypted() || protected);
        Ok(Some(SavedProject {
            encrypted: file.encrypted(),
            file_id: file.id.clone(),
            file_name: file
                .path
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned(),
            file_path: file.path.to_string_lossy().into_owned(),
            tail_save: file.can_save_tail(),
            rename_error: rename_error.map(|failure| failure.message),
            version_warning,
        }))
    }

    #[tauri::command]
    async fn desktop_checkpoint(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<CheckpointSaved, String> {
        let state = authorize(&webview)?;
        let (
            CheckpointArguments {
                file_id,
                draft_id,
                draft,
                upload_id,
                manifest,
            },
            archive,
        ) = project_write_request(request.body(), 2 * 1024 * 1024 + 4096)?;
        let mut files = state.files.lock().await;
        let mut file = current_file(&files, file_id.as_deref())?;
        let private = file.as_ref().filter(|f| f.encrypted()).cloned();
        if private.is_some() && manifest {
            return Err("加密画板不支持增量保存。".into());
        }
        let workbenches = webview.state::<Workbenches>();
        let writes = workbenches.disk_writes.clone();
        let archive = project_write_bytes(&state, archive, upload_id.as_deref())?.map(Arc::new);
        let (file, archive, draft, error, needs_archive) = tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            if manifest {
                let saved = match (&mut file, &archive) {
                    (Some(current), Some(bytes)) => current
                        .checkpoint_manifest(bytes, draft.as_ref())
                        .unwrap_or(false),
                    _ => false,
                };
                return (file, archive, draft, None, !saved);
            }
            let error = file.as_mut().and_then(|current| {
                current
                    .checkpoint_archive(archive.clone(), draft.as_ref())
                    .err()
            });
            (file, archive, draft, error, false)
        })
        .await
        .map_err(|error| error.to_string())?;
        files.current = file;
        if needs_archive {
            return Ok(CheckpointSaved {
                warning: None,
                checkpoint: None,
                needs_archive: true,
            });
        }
        let checkpoint = if files.current.is_none() || error.is_some() {
            let archive = archive.ok_or("恢复副本需要完整的工程。")?;
            draft_path(&drafts_root()?, &draft_id).map_err(|failure| failure.message)?;
            workbenches.claim_draft(&state, &draft_id)?;
            let writes = workbenches.disk_writes.clone();
            tokio::task::spawn_blocking(move || {
                let _guard = writes.lock().unwrap();
                let directory = drafts_root().map_err(|e| Failure::new("IO", e))?;
                let path = draft_path(&directory, &draft_id)?;
                if let Some(file) = private {
                    file.save_private_draft(&path, archive, draft.as_ref())
                } else {
                    save_draft(&path, archive, draft.as_ref())
                }
            })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.message)?;
            None
        } else {
            files
                .current
                .as_ref()
                .and_then(ProjectFile::checkpoint_revision)
        };
        Ok(CheckpointSaved {
            warning: error.map(|failure| failure.message),
            checkpoint,
            needs_archive: false,
        })
    }

    #[tauri::command]
    async fn desktop_drafts(
        webview: Webview,
        draft_id: Option<String>,
        password: Option<Password>,
        action: Option<String>,
        modified: Option<u64>,
        deleted: Option<u64>,
    ) -> Result<InvokeResponseBody, String> {
        let state = authorize(&webview)?;
        if let Some(action) = action {
            let owner = webview.clone();
            let file = if action == "migrate" || action == "cleanup" {
                state.files.lock().await.current.clone()
            } else {
                None
            };
            return tokio::task::spawn_blocking(move || {
                use super::desktop_storage::{move_note, now, trashed};
                let windows = owner.state::<Workbenches>();
                let _guard = windows.disk_writes.lock().unwrap();
                let directory = drafts_root()?;
                let value = match action.as_str() {
                    "trash" => json!(trashed(&directory, now())?),
                    "move" => {
                        let id = draft_id.ok_or("缺少笔记编号")?;
                        if windows.claimed_drafts().contains(&id) {
                            return Err("请先关闭这份笔记。".to_owned());
                        }
                        move_note(
                            &directory,
                            &id,
                            modified.ok_or("缺少笔记时间")?,
                            deleted,
                            now(),
                        )?;
                        json!(true)
                    }
                    "migrate" | "cleanup" => {
                        let file = file.ok_or("请先打开原工程。")?;
                        if draft_id.as_deref() != Some(&file.id) {
                            return Err("工程已切换。".into());
                        }
                        json!(file
                            .migrate_history(
                                &versions_directory(owner.app_handle())?,
                                action == "cleanup"
                            )
                            .map_err(|e| e.message)?)
                    }
                    _ => return Err("无效的笔记操作。".into()),
                };
                Ok(InvokeResponseBody::Json(value.to_string()))
            })
            .await
            .map_err(|e| e.to_string())?;
        }
        tokio::task::spawn_blocking(move || {
            let windows = webview.state::<Workbenches>();
            let _guard = windows.disk_writes.lock().unwrap();
            let directory = drafts_root()?;
            let claimed = windows.claimed_drafts();
            if let Some(id) = draft_id {
                if claimed.contains(&id) {
                    return Err("这个恢复文件正由另一窗口使用。".into());
                }
                let path = draft_path(&directory, &id).map_err(|failure| failure.message)?;
                let recovery = read_draft_with_password(&path, password.as_ref())
                    .map_err(|failure| failure.message)?;
                let meta = serde_json::to_vec(
                    &json!({"draft":recovery.draft,"copyOnly":recovery.copy_only}),
                )
                .map_err(|error| error.to_string())?;
                let mut bytes = Vec::with_capacity(4 + meta.len() + recovery.contents.len());
                bytes.extend_from_slice(&(meta.len() as u32).to_le_bytes());
                bytes.extend_from_slice(&meta);
                bytes.extend_from_slice(&recovery.contents);
                return Ok(InvokeResponseBody::Raw(bytes));
            }
            list_drafts(&directory)
                .map(|mut list| {
                    list.retain(|entry| !claimed.contains(&entry.id));
                    InvokeResponseBody::Json(json!(list).to_string())
                })
                .map_err(|failure| failure.message)
        })
        .await
        .map_err(|error| error.to_string())?
    }

    #[tauri::command]
    async fn desktop_versions(
        webview: Webview,
        file_id: Option<String>,
        id: Option<String>,
        password: Option<Password>,
    ) -> Result<InvokeResponseBody, String> {
        let state = authorize(&webview)?;
        let directory = versions_directory(webview.app_handle())?;
        let board = if let Some(file_id) = file_id {
            let files = state.files.lock().await;
            let file = files
                .pending
                .as_ref()
                .map(|pending| &pending.file)
                .filter(|file| file.id == file_id)
                .or_else(|| files.current.as_ref().filter(|file| file.id == file_id))
                .ok_or("当前工程已切换。")?;
            Some(versions::board_id(&file.path))
        } else {
            None
        };
        let sharing = state.sharing.get().is_some_and(|session| session.active());
        tokio::task::spawn_blocking(move || {
            if let Some(id) = id {
                if board.as_deref().is_some_and(|key| id.split_once(':').map(|v| v.0) != Some(key)) {
                    return Err("此历史版本不属于当前工程。".into());
                }
                versions::read(&directory, &id, password.as_ref(), sharing)
                    .map(InvokeResponseBody::Raw)
                    .map_err(|failure| failure.message)
            } else {
                versions::list(&directory, board.as_deref())
                    .map(|list| InvokeResponseBody::Json(json!(list).to_string()))
                    .map_err(|failure| failure.message)
            }
        })
        .await
        .map_err(|error| error.to_string())?
    }

    #[tauri::command]
    async fn desktop_project_update(
        webview: Webview,
        file_id: String,
        request: ProjectUpdateRequest,
    ) -> Result<Option<Value>, String> {
        let state = authorize(&webview)?;
        let windows = webview.state::<Workbenches>();
        if !windows.project_settings().preferences().watch_external_changes {
            return Ok(None);
        }
        let Ok(mut files) = state.files.try_lock() else {
            return Ok(None);
        };
        let Some(mut file) = files
            .current
            .as_ref()
            .filter(|file| file.id == file_id)
            .cloned()
        else {
            return Ok(None);
        };
        if matches!(request, ProjectUpdateRequest::Wait) {
            // Register under the binding lock, but never hold it while waiting.
            let watch = windows.watch_project(&state)?;
            drop(files);
            tokio::task::spawn_blocking(move || watch.wait(file))
                .await
                .map_err(|error| error.to_string())?
                .map_err(|error| error.to_string())?;
            return Ok(None);
        }
        let window = state.clone();
        let (file, result) = tokio::task::spawn_blocking(move || {
            let result = match request {
                ProjectUpdateRequest::Wait => unreachable!(),
                ProjectUpdateRequest::Probe { read, rejected } => {
                    file.probe_external(read, rejected.as_deref()).map(Some)
                }
                ProjectUpdateRequest::Accept { revision } => file
                    .accept_external(&revision, |location| {
                        webview
                            .state::<Workbenches>()
                            .bind_window(&window, Some(location))
                    })
                    .map(|accepted| accepted.then_some(ProjectUpdate::Current)),
            };
            (file, result)
        })
        .await
        .map_err(|error| error.to_string())?;
        let watch = file.can_watch_stamp();
        files.current = Some(file);
        files.external = None;
        let update = result.map_err(|failure| failure.message)?;
        Ok(update.map(|update| match update {
            ProjectUpdate::Current => json!({"kind":"current","watch":watch}),
            ProjectUpdate::Deleted => json!({"kind":"deleted"}),
            ProjectUpdate::Invalid { revision } => json!({"kind":"invalid","revision":revision}),
            ProjectUpdate::Changed { revision, data } => {
                let has_data = data.is_some();
                files.external = data.map(|bytes| (revision.clone(), bytes));
                json!({"kind":"changed","revision":revision,"hasData":has_data})
            }
        }))
    }

    #[derive(Deserialize)]
    #[serde(tag = "kind", rename_all = "camelCase")]
    enum ProjectUpdateRequest {
        Wait,
        Probe {
            read: bool,
            rejected: Option<String>,
        },
        Accept {
            revision: String,
        },
    }

    #[tauri::command]
    async fn desktop_bind_project(
        webview: Webview,
        previous_id: Option<String>,
        file_id: Option<String>,
        draft_id: Option<String>,
    ) -> Result<(), String> {
        let state = authorize(&webview)?;
        let mut files = state.files.lock().await;
        current_file(&files, previous_id.as_deref())?;
        let workbenches = webview.state::<Workbenches>();
        if let Some(id) = draft_id.as_deref() {
            draft_path(&drafts_root()?, id).map_err(|failure| failure.message)?;
        }
        let candidate = if let Some(id) = file_id {
            let file = files
                .pending
                .as_ref()
                .filter(|pending| pending.file.id == id)
                .map(|pending| pending.file.clone())
                .ok_or("打开请求已过期。")?;
            let writes = workbenches.disk_writes.clone();
            let owner = webview.clone();
            let window = state.clone();
            Some(
                tokio::task::spawn_blocking(move || {
                    let _guard = writes.lock().unwrap();
                    file.verify()?;
                    let location = ProjectLocation::at_canonical_path(file.path.clone());
                    owner
                        .state::<Workbenches>()
                        .bind_window(&window, Some(location))?;
                    Ok::<_, Failure>(file)
                })
                .await
                .map_err(|e| e.to_string())?
                .map_err(|failure| failure.message)?,
            )
        } else {
            if let Some(id) = draft_id.as_deref() {
                let _guard = workbenches.disk_writes.lock().unwrap();
                if id.starts_with("draft-note-") {
                    let path = draft_path(&drafts_root()?, id).map_err(|e| e.message)?;
                    if !path.is_file() {
                        return Err("笔记已移动，请刷新后重试。".into());
                    }
                }
                workbenches.claim_draft(&state, id)?;
            }
            workbenches
                .bind_window(&state, None)
                .map_err(|failure| failure.message)?;
            None
        };
        if draft_id.is_none() || candidate.is_some() {
            release_draft(&webview, &state, false);
        }
        files.current = candidate;
        files.pending = None;
        files.external = None;
        Ok(())
    }

    #[tauri::command]
    async fn desktop_unlock_project(
        webview: Webview,
        file_id: String,
        password: Password,
    ) -> Result<Value, String> {
        let state = authorize(&webview)?;
        let mut files = state.files.lock().await;
        if state.sharing.get().is_some_and(|session| session.active()) {
            return Err("请先停止共享，再打开加密画板。".into());
        }
        let pending = files
            .pending
            .as_mut()
            .filter(|p| p.file.id == file_id)
            .ok_or("打开请求已过期。")?;
        let mut file = pending.file.clone();
        let (file, (bytes, recovery, warning)) = tokio::task::spawn_blocking(move || {
            let result = file.unlock(&password).map_err(|e| e.message)?;
            Ok::<_, String>((file, result))
        })
        .await
        .map_err(|_| "解锁失败。")??;
        pending.file = file;
        pending.bytes = bytes;
        let recovery = recovery.map(|r| {
            pending.recovery = Some(r.contents);
            json!({"hasData":true,"draft":r.draft,"copyOnly":r.copy_only})
        });
        Ok(json!({"hasData":pending.bytes.is_some(),"recovery":recovery,"warning":warning}))
    }

    #[tauri::command]
    async fn desktop_project_data(
        webview: Webview,
        file_id: String,
        revision: Option<String>,
        recovery: Option<bool>,
        startup_tail: Option<bool>,
        startup_offset: Option<usize>,
        startup_shared: Option<String>,
    ) -> Result<Response, String> {
        let state = authorize(&webview)?;
        if let Some(token) = startup_shared {
            let posted = super::desktop_buffer::post_prefix(&webview, state, file_id, token).await;
            return Ok(Response::new(vec![u8::from(posted)]));
        }
        let mut files = state.files.lock().await;
        let contents = match revision {
            Some(revision) => {
                if files
                    .current
                    .as_ref()
                    .is_some_and(|file| file.id == file_id)
                    && files
                        .external
                        .as_ref()
                        .is_some_and(|(held, _)| held == &revision)
                {
                    files.external.take().map(|(_, bytes)| bytes)
                } else {
                    None
                }
            }
            None => files
                .pending
                .as_mut()
                .filter(|pending| pending.file.id == file_id)
                .and_then(|pending| {
                    if recovery == Some(true) {
                        pending.recovery.take()
                    } else if startup_tail == Some(true) {
                        let offset = pending.file.startup_prefix()?;
                        let bytes = pending.bytes.as_mut()?;
                        (offset < bytes.len()).then(|| bytes.split_off(offset))
                    } else if let Some(offset) = startup_offset {
                        let bytes = pending.bytes.as_ref()?;
                        if bytes.len() != pending.file.startup_prefix()? {
                            return None;
                        }
                        startup_chunk(bytes, offset)
                    } else {
                        pending.bytes.take()
                    }
                }),
        }
        .ok_or("打开请求已过期。")?;
        Ok(Response::new(contents))
    }

    #[tauri::command]
    async fn desktop_open_project(
        webview: Webview,
        copy: Option<bool>,
        recent: Option<PathBuf>,
    ) -> Result<Value, String> {
        authorize(&webview)?;
        let copy = copy.unwrap_or(false);
        let purpose = if copy {
            ProjectDialog::Import
        } else {
            ProjectDialog::Open
        };
        let path = if let Some(path) = recent {
            if copy
                || !webview
                    .state::<Workbenches>()
                    .project_settings()
                    .recent_projects()
                    .contains(&path)
            {
                return Err("该工程已不在最近打开列表中。".into());
            }
            Some(path)
        } else {
            choose_path(webview.window(), purpose, None).await?
        };
        let Some(path) = path else {
            return Ok(json!({"ok":false,"code":"CANCELLED"}));
        };
        if copy {
            let file_name = path
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or("无法识别文件名。")?
                .to_owned();
            let data = tokio::task::spawn_blocking(move || read_import(&path))
                .await
                .map_err(|error| error.to_string())?
                .map_err(|failure| failure.message)?;
            if data.starts_with(mg_canvas_desktop::desktop_control::ENCRYPTED_MAGIC) {
                let id = webview.state::<Workbenches>().id();
                authorize(&webview)?.files.lock().await.protected_import =
                    Some((id.clone(), Arc::new(data)));
                return Ok(json!({"ok":true,"fileName":file_name,"protectedImport":id}));
            }
            let encoded = mg_canvas_desktop::desktop_control::project_wire(data)
                .map_err(|failure| failure.message)?;
            return Ok(json!({"ok":true,"fileName":file_name,"encoded":encoded}));
        }
        Ok(open_project(
            webview.app_handle(),
            path,
            OpenOrigin::Picker(webview.label().to_owned()),
        )
        .await)
    }

    #[tauri::command]
    async fn desktop_unlock_copy(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<Response, String> {
        use super::desktop_encryption::{Key, Purpose, DISK_LIMIT};
        let state = authorize(&webview)?;
        let InvokeBody::Raw(body) = request.body() else {
            return Err("缺少加密画板。".into());
        };
        let (len, body) = body.split_at_checked(4).ok_or("请输入密码。")?;
        let size = u32::from_le_bytes(len.try_into().unwrap()) as usize;
        if size > 4096 || body.len() > DISK_LIMIT + size {
            return Err("数据过大。".into());
        }
        let (pw, data) = body.split_at_checked(size).ok_or("请输入密码。")?;
        let pass = Password::from(
            std::str::from_utf8(pw)
                .map_err(|_| "密码无效。")?
                .to_owned(),
        );
        let mut files = state.files.lock().await;
        let bytes = if let Some(id) = request.headers().get("x-mgcanvas-import") {
            files
                .protected_import
                .as_ref()
                .filter(|(token, _)| id.as_bytes() == token.as_bytes())
                .map(|(_, bytes)| bytes.clone())
                .ok_or("导入请求已过期。")?
        } else {
            Arc::new(data.to_vec())
        };
        let bytes = tokio::task::spawn_blocking(move || {
            let key = Key::unlock(&pass, &bytes, Purpose::Project)?;
            key.open(Purpose::Project, &bytes)
        })
        .await
        .map_err(|_| "无法解锁。")?
        .map_err(|err| err.message)?;
        files.protected_import = None;
        Ok(Response::new(bytes))
    }

    async fn project_folder(state: &ProjectWindow) -> Option<PathBuf> {
        state
            .files
            .lock()
            .await
            .current
            .as_ref()
            .and_then(|file| file.path.parent())
            .map(|folder| folder.to_path_buf())
    }

    #[tauri::command]
    async fn desktop_import_mindmap(webview: Webview) -> Result<Response, String> {
        let state = authorize(&webview)?;
        let Some(path) = choose_path(
            webview.window(),
            ProjectDialog::ImportMindMap,
            project_folder(&state).await,
        )
        .await?
        else {
            return Ok(Response::new(Vec::<u8>::new()));
        };
        let bytes = tokio::task::spawn_blocking(move || read_mindmap_file(&path))
            .await
            .map_err(|error| error.to_string())?
            .map_err(|failure| failure.message)?;
        Ok(Response::new(bytes))
    }

    #[tauri::command]
    async fn desktop_export_document(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<Option<String>, String> {
        let state = authorize(&webview)?;
        let header = |name: &str| {
            request
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        let format = header("x-mgcanvas-format")
            .and_then(DocumentExportFormat::parse)
            .ok_or("导出格式无效。")?;
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("导出文件内容无效。".into());
        };
        let files = state.files.lock().await;
        let protected = files.current.as_ref().filter(|file| file.encrypted());
        if header("x-mgcanvas-owner") != protected.map(|file| file.id.as_str()) {
            return Err("画板已切换，请重新导出。".into());
        }
        let plain = header("x-mgcanvas-plaintext") == Some("1");
        let (bytes, password) = if plain {
            if protected.is_none() || format.project_copy_suffix().is_none() {
                return Err("此操作需要已解锁的加密工程。".into());
            }
            let (len, body) = bytes.split_at_checked(4).ok_or("请输入密码。")?;
            let size = u32::from_le_bytes(len.try_into().unwrap()) as usize;
            if size > 4096 {
                return Err("密码过长。".into());
            }
            let (pw, archive) = body.split_at_checked(size).ok_or("请输入密码。")?;
            (
                archive,
                Some(Password::from(
                    std::str::from_utf8(pw)
                        .map_err(|_| "密码无效。")?
                        .to_owned(),
                )),
            )
        } else {
            (bytes.as_slice(), None)
        };
        if !format.valid_bytes(bytes) {
            return Err("导出文件内容无效或过大。".into());
        }
        let title = percent_encoding::percent_decode_str(header("x-mgcanvas-title").unwrap_or(""))
            .decode_utf8_lossy();
        let project_copy = format.project_copy_suffix();
        let attachment = matches!(format, DocumentExportFormat::Attachment);
        let mut suggested = if attachment {
            if title.encode_utf16().count() > 255 {
                return Err("附件文件名过长。".into());
            }
            attachment_file_name(&title)
        } else {
            workbench_file_name(&title, format.extension())
        };
        if let Some(suffix) = project_copy {
            suggested.insert_str(suggested.len() - ".mgcanvas".len(), suffix);
        }
        let mut bytes = bytes.to_vec();
        if let Some(file) = protected.cloned() {
            if let Some(password) = password {
                tokio::task::spawn_blocking(move || file.verify_password(&password))
                    .await
                    .map_err(|_| "验证失败。")?
                    .map_err(|failure| failure.message)?;
            } else if matches!(format, DocumentExportFormat::ProjectArchive) {
                bytes = tokio::task::spawn_blocking(move || file.seal_project(&bytes))
                    .await
                    .map_err(|_| "加密失败。")?
                    .map_err(|failure| failure.message)?;
            } else if project_copy.is_some() || header("x-mgcanvas-confirmed") != Some("1") {
                return Err("请确认导出未加密内容。".into());
            }
        }
        if project_copy.is_some() {
            if let Some(ticket) = header("x-mgcanvas-folder") {
                let path = crate::attachment_files::stage_board(&webview, ticket)?;
                return tokio::task::spawn_blocking(move || {
                    mg_canvas_desktop::desktop_control::write_new(&path, &bytes).map_err(|e| e.message)?;
                    if std::fs::read(&path).map_err(|e|e.to_string())? != bytes {
                        return Err("画板副本校验失败。".into());
                    }
                    Ok(Some(path.file_name().unwrap().to_string_lossy().into_owned()))
                }).await.map_err(|e| e.to_string())?;
            }
        }
        let folder = files
            .current
            .as_ref()
            .and_then(|file| file.path.parent().map(std::path::Path::to_owned));
        let Some(path) = choose_path(
            webview.window(),
            ProjectDialog::ExportDocument(format, suggested),
            folder,
        )
        .await?
        else {
            return Ok(None);
        };
        tokio::task::spawn_blocking(move || {
            let workbenches = webview.state::<Workbenches>();
            let _guard = workbenches.disk_writes.lock().unwrap();
            if attachment || project_copy.is_some() {
                let location =
                    ProjectLocation::resolve(path.clone()).map_err(|error| error.message)?;
                workbenches
                    .check_project_export(&location)
                    .map_err(|error| error.message)?;
            }
            if plain {
                mg_canvas_desktop::desktop_control::write_new(&path, &bytes)
                    .map_err(|failure| failure.message)?;
            } else {
                save_document_export(&path, &bytes).map_err(|failure| failure.message)?;
            }
            Ok(path
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_owned))
        })
        .await
        .map_err(|error| error.to_string())?
    }

    async fn prepare_open(
        app: &AppHandle,
        path: PathBuf,
        origin: OpenOrigin,
    ) -> Result<OpenRoute, Failure> {
        if !path.is_absolute() {
            return Err(Failure::new(
                "INVALID",
                "Open requires an absolute project path",
            ));
        }
        let path = project_path(path);
        if !path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("mgcanvas"))
        {
            return Err(Failure::new("INVALID", "请选择 .mgcanvas 工程文件。"));
        }
        let app = app.clone();
        tokio::task::spawn_blocking(move || {
            let workbenches = app.state::<Workbenches>();
            let _disk = workbenches.disk_writes.lock().unwrap();
            let location = versions::resolve_for_open(path, versions_directory(&app).ok())?;
            // ProjectFile also checks for a recoverable sidecar if the original is gone.
            workbenches.route(location, origin)
        })
        .await
        .map_err(|error| Failure::new("IO", error.to_string()))?
    }

    async fn open_project(app: &AppHandle, path: PathBuf, origin: OpenOrigin) -> Value {
        let name = project_path(path.clone())
            .file_name()
            .map(|name| name.to_string_lossy().into_owned());
        match prepare_open(app, path, origin).await {
            Ok(OpenRoute::Focus(label)) => {
                if let Some(window) = app.get_webview_window(&label) {
                    activate(&window);
                    json!({"ok":true,"fileName":name})
                } else {
                    closed_workbench().result()
                }
            }
            Ok(OpenRoute::Join(opening)) => {
                let result = opening.result().await;
                if result["ok"] == true {
                    if let Some(window) = app.get_webview_window(&opening.label) {
                        activate(&window);
                    }
                }
                result
            }
            Ok(OpenRoute::Load(opening)) => run_open(app, opening, None).await,
            Err(failure) => failure.result(),
        }
    }

    type Snapshot = (
        ProjectFile,
        Option<Vec<u8>>,
        Option<super::desktop_recovery::Recovery>,
    );
    type ProjectRead = tokio::task::JoinHandle<Result<Snapshot, Failure>>;

    enum Startup {
        Blank,
        Project(Arc<OpeningProject>, ProjectRead),
        Failed {
            restore_last: bool,
            failure: Failure,
        },
    }

    async fn prepare_startup(app: &AppHandle, initial: Option<(PathBuf, bool)>) -> Startup {
        let Some((path, restore_last)) = initial else {
            return Startup::Blank;
        };
        match prepare_open(app, path, OpenOrigin::Startup { restore_last }).await {
            Ok(OpenRoute::Load(opening)) => {
                let read = begin_read(app, &opening);
                Startup::Project(opening, read)
            }
            Err(failure) => Startup::Failed {
                restore_last,
                failure,
            },
            // No other request can have reached the new process yet.
            Ok(_) => Startup::Blank,
        }
    }

    // At most one editor per file. Use the same reservations as foreground
    // opens, but never steal focus from the first window or a concurrent open.
    // Loading serially bounds peak memory when several large boards are pinned.
    async fn restore_pin_owners(app: AppHandle, pin_login: bool) {
        let windows = app.state::<Workbenches>();
        let mut use_main = pin_login;
        let pins = app.state::<PinStore>();
        for path in pins.paths() {
            if matches!(
                app.state::<standby::Standby>().phase(),
                standby::Phase::Closing | standby::Phase::Exiting
            ) {
                return;
            }
            let check = path.clone();
            let ready = tokio::task::spawn_blocking(move || {
                super::desktop_pin_store::restorable(&check)
            })
            .await
            .unwrap_or(false);
            if !ready || pins.list(&path).is_empty() {
                continue;
            }
            let origin = OpenOrigin::Pins { main: use_main };
            if let Ok(OpenRoute::Load(opening)) = prepare_open(&app, path, origin).await {
                let main = opening.label == "main";
                let result = run_open(&app, opening, None).await;
                if main && result["ok"] == true {
                    use_main = false;
                }
            }
        }
        // A login with only removed or locked files has no usable pin. Avoid
        // stranding an invisible process. Normal standby still applies if enabled.
        if use_main
            && windows.get("main").is_some_and(|state| {
                state.hidden_for_pins.load(Ordering::Acquire) && windows.bound_path(&state).is_none()
            })
        {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.destroy();
            }
        }
    }

    fn begin_read(app: &AppHandle, opening: &OpeningProject) -> ProjectRead {
        let id = app.state::<Workbenches>().id();
        let path = opening.location.path.clone();
        let directory = versions_directory(app).ok();
        tokio::task::spawn_blocking(move || versions::open_with_fallback(id, path, directory))
    }

    async fn run_open(
        app: &AppHandle,
        opening: Arc<OpeningProject>,
        preloaded: Option<ProjectRead>,
    ) -> Value {
        let worker = opening.clone();
        let app = app.clone();
        // The reservation owns the load, even if the requesting window or pipe disconnects.
        tokio::spawn(async move {
            let result = load_open(&app, &worker, preloaded).await;
            let failed_window = worker.new_window && result["ok"] != true;
            app.state::<Workbenches>().finish_open(&worker, result);
            if failed_window {
                if let Some(window) = app.get_webview_window(&worker.label) {
                    let _ = window.destroy();
                }
            }
        });
        opening.result().await
    }

    async fn load_open(
        app: &AppHandle,
        opening: &Arc<OpeningProject>,
        preloaded: Option<ProjectRead>,
    ) -> Value {
        let workbenches = app.state::<Workbenches>();
        if opening.new_window {
            workbenches.register(opening.label.clone());
        }
        let Some(state) = workbenches.get(&opening.label) else {
            return closed_workbench().result();
        };
        if opening.pins && opening.new_window {
            state.hidden_for_pins.store(true, Ordering::Release);
        }
        let _opening = state.opening.lock().await;
        let Some(file_name) = opening
            .location
            .path
            .file_name()
            .and_then(|name| name.to_str())
            .map(str::to_owned)
        else {
            return Failure::new("INVALID", "Expected a Unicode project filename").result();
        };
        let read = timeout(
            pipe::TRANSFER_TIMEOUT,
            preloaded.unwrap_or_else(|| begin_read(app, opening)),
        );
        // The hidden workbench can start while the file and its recovery are read.
        let window = if opening.new_window {
            match build_project_window(app, &opening.label) {
                Ok(window) => window,
                Err(error) => return Failure::new("IO", error).result(),
            }
        } else {
            let Some(window) = app.get_webview_window(&opening.label) else {
                return closed_workbench().result();
            };
            window
        };
        let (file, bytes, recovery) = match read.await {
            Ok(Ok(Ok(candidate))) => candidate,
            Ok(Ok(Err(failure))) => return failure.result(),
            Ok(Err(error)) => return Failure::new("IO", error.to_string()).result(),
            Err(_) => return Failure::new("IO", "Timed out reading the project file").result(),
        };
        let encrypted = file.encrypted();
        let mut unattended = opening.pins;
        if unattended
            && (encrypted
                || recovery.is_some()
                || bytes.is_none()
                || app.state::<PinStore>().list(&file.path).is_empty())
        {
            if let Some(skipped) = workbenches.skip_unattended_pin(opening) {
                return skipped;
            }
            // The user explicitly opened this file while login was reading
            // it. Present its normal password or recovery UI on this owner.
            if let Err(error) = reveal(&window) {
                return Failure::new("IO", error.to_string()).result();
            }
            unattended = false;
        }
        let first_frame = match window.is_visible() {
            Ok(visible) => !visible,
            Err(error) => return Failure::new("IO", error.to_string()).result(),
        };
        if !first_frame {
            activate(&window);
        }
        // Resolve the same local record before preview/unlock, without binding
        // the pending file or exposing its path to the WebView.
        let placement_key = first_frame.then(|| placement_key(&file.path));
        let id = file.id.clone();
        let tail_save = file.can_save_tail();
        let has_data = bytes.is_some();
        let startup_prefix = if first_frame && recovery.is_none() {
            file.startup_prefix()
        } else {
            None
        };
        let (recovery_bytes, recovery) = match recovery {
            Some(recovery) => (
                Some(recovery.contents),
                json!({"hasData":true,"draft":recovery.draft,"copyOnly":recovery.copy_only}),
            ),
            None => (None, Value::Null),
        };
        state.files.lock().await.pending = Some(PendingProject {
            file,
            bytes,
            recovery: recovery_bytes,
        });
        let result = state
            .queue
            .submit(
                "open",
                json!({"fileName":file_name,"encrypted":encrypted,"hasData":has_data,"fileId":id,"tailSave":tail_save,
                    "recovery":recovery,"restoreLast":opening.restore_last,"firstFrame":first_frame,"placementKey":placement_key,
                    "startupPrefix":startup_prefix,"originalsChecked":startup_prefix.is_some()}),
                pipe::OPEN_TIMEOUT,
            )
            .await;
        state.files.lock().await.pending = None;
        if unattended && result["ok"] == true && workbenches.bound_path(&state).is_none() {
            // A rescued copy has no pin binding, but a concurrent manual
            // request should still get the ordinary visible recovery copy.
            if let Some(skipped) = workbenches.skip_unattended_pin(opening) {
                return skipped;
            }
            unattended = false;
        }
        if first_frame && !unattended && result["ok"] == true {
            if let Err(error) = reveal(&window) {
                return Failure::new("IO", error.to_string()).result();
            }
        }
        result
    }

    async fn dispatch(app: &AppHandle, request: Request) -> Value {
        if let Some(result) = standby::intercept(app, &request).await {
            return result;
        }
        let request = match request {
            Request::NewWindow | Request::Join { .. } => {
                // A shortcut requests a fresh editor even if the only remaining
                // workbenches are hidden pin owners. F4 and an explicit file
                // open still activate the owner without duplicating the board.
                let invitation = match request {
                    Request::Join { link } => match Invite::parse(&link) {
                        Ok(invite) => Some(invite),
                        Err(message) => return Failure::new("INVALID", message).result(),
                    },
                    _ => None,
                };
                return match create_project_window(app, false, invitation, false) {
                    Ok(()) => json!({"ok":true}),
                    Err(error) => Failure::new("IO", error).result(),
                };
            }
            Request::Open { path } => return open_project(app, path, OpenOrigin::External).await,
            request => request,
        };
        let workbenches = app.state::<Workbenches>();
        if let Request::Call { name, arguments } = &request {
            if boards::is_routed(name, arguments) {
                return boards::dispatch(&workbenches, name, arguments).await
                    .unwrap_or_else(|error| error.result());
            }
        }
        let Some(label) = workbenches.active_label() else {
            return closed_workbench().result();
        };
        let Some(state) = workbenches.get(&label) else {
            return closed_workbench().result();
        };
        let queue = &state.queue;
        if !matches!(request, Request::Focus) {
            if state.hidden_for_pins.load(Ordering::Acquire) {
                return closed_workbench().result();
            }
            let files = state.files.lock().await;
            if files.current.as_ref().is_some_and(ProjectFile::encrypted)
                || files.pending.as_ref().is_some_and(|p| p.file.encrypted())
            {
                return Failure::new("ENCRYPTED", "加密画板不允许外部工具访问。").result();
            }
        }
        match request {
            Request::NewWindow | Request::Join { .. } | Request::Open { .. } => unreachable!(),
            Request::Focus => {
                let Some(window) = app.get_webview_window(&label) else {
                    return closed_workbench().result();
                };
                activate(&window);
                json!({"ok":true})
            }
            Request::Tools => {
                let mut reply = queue.submit("tools", json!({}), pipe::COMMAND_TIMEOUT).await;
                boards::describe(&mut reply);
                reply
            }
            Request::Call { name, arguments } => {
                if !name.starts_with("canvas_") || name.len() > 128 || !arguments.is_object() {
                    return Failure::new(
                        "INVALID",
                        "Expected a canvas tool name and an arguments object",
                    )
                    .result();
                }
                queue
                    .submit(
                        "call",
                        json!({ "name":name, "arguments":arguments }),
                        pipe::COMMAND_TIMEOUT,
                    )
                    .await
            }
            Request::Snapshot => {
                queue
                    .submit("snapshot", json!({}), pipe::COMMAND_TIMEOUT)
                    .await
            }
        }
    }

    async fn handle(mut client: NamedPipeServer, app: AppHandle) {
        let response = match timeout(pipe::TRANSFER_TIMEOUT, pipe::read_request(&mut client)).await
        {
            Ok(Ok(request)) => dispatch(&app, request).await,
            Ok(Err(error)) => Failure::new("INVALID", error.to_string()).result(),
            Err(_) => return,
        };
        if let Ok(Ok(())) = timeout(
            pipe::TRANSFER_TIMEOUT,
            pipe::write_frame(&mut client, &response),
        )
        .await
        {
            let _ = timeout(Duration::from_secs(2), client.read_u8()).await;
        }
    }

    async fn listen(
        endpoint: pipe::Endpoint,
        mut server: NamedPipeServer,
        app: AppHandle,
    ) -> io::Result<()> {
        let mut tasks = JoinSet::new();
        loop {
            while tasks.try_join_next().is_some() {}
            if tasks.len() >= pipe::CAPACITY {
                let _ = tasks.join_next().await;
            }
            server.connect().await?;
            let connected = std::mem::replace(&mut server, endpoint.server(false)?);
            tasks.spawn(handle(connected, app.clone()));
        }
    }

    fn initial_request() -> Result<Request, Failure> {
        let mut args = std::env::args_os().skip(1);
        let Some(path) = args.next() else {
            return Ok(Request::NewWindow);
        };
        if args.next().is_some() {
            return Err(Failure::new("INVALID", "Expected one .mgcanvas file"));
        }
        if let Some(link) = path.to_str().filter(|s| s.starts_with("mgcanvas:")) {
            Invite::parse(link).map_err(|message| Failure::new("INVALID", message))?;
            return Ok(Request::Join {
                link: link.to_owned(),
            });
        }
        let path = std::path::absolute(path).map_err(Failure::io)?;
        if path.to_str().is_none() {
            return Err(Failure::new("INVALID", "Expected a Unicode project path"));
        }
        Ok(Request::Open { path })
    }

    pub fn error_dialog(message: &str) {
        let title = "图个明白 · Map It Out"
            .encode_utf16()
            .chain([0])
            .collect::<Vec<_>>();
        let message = message.encode_utf16().chain([0]).collect::<Vec<_>>();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                message.as_ptr(),
                title.as_ptr(),
                MB_ICONERROR,
            )
        };
    }

    fn show_failure(result: &Value) {
        if result["ok"] != true && result["code"] != "CANCELLED" {
            error_dialog(
                result["message"]
                    .as_str()
                    .or_else(|| result["error"]["message"].as_str())
                    .unwrap_or("无法打开工程。 / Map It Out could not open the project."),
            );
        }
    }

    fn finish_failed_startup(app: &AppHandle, restore_last: bool, result: Value) {
        if let Some(window) = app.get_webview_window("main") {
            reveal_blank_when_placed(window);
        }
        if !restore_last {
            let _ = std::thread::spawn(move || show_failure(&result));
        }
    }

    async fn flush_project_settings(settings: Arc<ProjectSettings>) -> bool {
        tokio::task::spawn_blocking(move || settings.flush())
            .await
            .is_ok_and(|result| result.is_ok())
    }

    async fn save_recent_projects(app: AppHandle) {
        let workbenches = app.state::<Workbenches>();
        let settings = workbenches.project_settings();
        loop {
            workbenches.settings_changed.notified().await;
            tokio::time::sleep(Duration::from_millis(400)).await;
            if !flush_project_settings(settings.clone()).await {
                tokio::time::sleep(Duration::from_secs(3)).await;
                flush_project_settings(settings.clone()).await;
            }
        }
    }

    fn initialize_settings(
        app: &AppHandle,
        request: Request,
        background: bool,
    ) -> Option<(PathBuf, bool)> {
        let settings = ProjectSettings::for_app(app.path().app_local_data_dir().ok());
        app.state::<crate::software_update::Updates>().initialize(app.path().app_local_data_dir().ok());
        app.manage(PinStore::for_app(app.path().app_local_data_dir().ok()));
        if let Some(dir) = settings.recovery_directory() {
            super::desktop_storage::install(dir);
        }
        let workbenches = app.state::<Workbenches>();
        workbenches.init_settings(settings);
        // Login must not read the last file, claim a draft or consume onboarding.
        if background {
            return None;
        }
        let blank = matches!(request, Request::NewWindow);
        let initial = match request {
            Request::Open { path } => Some((path, false)),
            Request::Join { .. } => None,
            _ => workbenches.startup_project().map(|path| (path, true)),
        };
        if let Some(state) = workbenches.get("main") {
            state
                .blank_start
                .store(blank && initial.is_none(), Ordering::Release);
        }
        initial
    }

    pub fn run() -> Result<i32, Box<dyn std::error::Error>> {
        let (background, pin_login) = super::desktop_login::background_launch();
        if super::software_update::installer_active() {
            if background { return Ok(0); }
            return Err("正在安装更新，请稍后再打开图个明白。 / An update is in progress. Please try again shortly.".into());
        }
        let request = if background {
            Request::NewWindow
        } else {
            initial_request()?
        };
        let runtime = pipe::runtime()?;
        let endpoint = pipe::Endpoint::current()?;
        let mut claim_retried = false;
        let server = loop {
            let server = {
                let _context = runtime.enter();
                endpoint.server(true)
            };
            match server {
                Ok(server) => break server,
                Err(error) if error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32) => {
                    // A delayed or duplicate login launch must never activate
                    // an existing workbench or open a second window.
                    if background {
                        return Ok(0);
                    }
                    match runtime.block_on(endpoint.exchange(&request)) {
                        Ok(result) => {
                            show_failure(&result);
                            return Ok(0);
                        }
                        // The primary can close between our claim and the connection attempt.
                        Err(failure) if failure.code == "NO_WINDOW" && !claim_retried => {
                            claim_retried = true;
                        }
                        Err(failure) => return Err(failure.into()),
                    }
                }
                Err(error) => return Err(error.into()),
            }
        };

        let workbenches = Workbenches::default();
        let updates = crate::software_update::Updates::default();
        workbenches.register("main".into());
        if pin_login {
            workbenches
                .get("main")
                .unwrap()
                .hidden_for_pins
                .store(true, Ordering::Release);
        }
        if let Request::Join { link } = &request {
            workbenches
                .get("main")
                .unwrap()
                .sharing
                .get_or_init(Default::default)
                .invite(Invite::parse(link)?);
        }
        let (start_worker, startup) = std::sync::mpsc::sync_channel::<AppHandle>(1);
        let (settings_ready, wait_for_settings) = std::sync::mpsc::sync_channel(1);
        let (window_created, wait_for_window) = tokio::sync::oneshot::channel();
        let (stop_server, shutdown) = tokio::sync::oneshot::channel();
        let worker = std::thread::spawn(move || {
            if let Ok(app) = startup.recv() {
                // Disk and Explorer preferences can overlap WebView2 creation. Signal
                // before any operation that could itself need the window or UI thread.
                let initial = initialize_settings(&app, request, background);
                let settings = app.state::<Workbenches>().project_settings();
                let allowed = if !background {
                    true
                } else if pin_login {
                    settings.pin_start_at_login().unwrap_or(false)
                } else {
                    settings.start_at_login().unwrap_or(false)
                };
                let _ = settings_ready.send(allowed);
                if !allowed {
                    return;
                }
                runtime.block_on(async move {
                    // Reserve and read the initial file while the UI thread creates WebView2.
                    // Forwarded requests and any failure UI still wait for the main window.
                    let pending = prepare_startup(&app, initial).await;
                    if wait_for_window.await.is_err() {
                        return;
                    }
                    match pending {
                        Startup::Project(opening, read) => {
                            let initial_app = app.clone();
                            tokio::spawn(async move {
                                let restore_last = opening.restore_last;
                                let result = run_open(&initial_app, opening, Some(read)).await;
                                if result["ok"] != true {
                                    finish_failed_startup(&initial_app, restore_last, result);
                                }
                            });
                        }
                        Startup::Failed {
                            restore_last,
                            failure,
                        } => finish_failed_startup(&app, restore_last, failure.result()),
                        Startup::Blank if background => {}
                        Startup::Blank => {
                            if let Some(main) = app.get_webview_window("main") {
                                reveal_blank_when_placed(main);
                            }
                        }
                    }
                    if !background || pin_login {
                        tokio::spawn(restore_pin_owners(app.clone(), pin_login));
                    }
                    let settings_worker = tokio::spawn(save_recent_projects(app.clone()));
                    tokio::spawn(async move {
                        if let Err(error) = listen(endpoint, server, app).await {
                            let _ = std::thread::spawn(move || error_dialog(&error.to_string()));
                        }
                    });
                    let _ = shutdown.await;
                    settings_worker.abort();
                    flush_project_settings(settings).await;
                });
            }
            runtime.shutdown_background();
        });

        let mut context = super::desktop_entry::preload(mg_canvas_desktop::desktop_context());
        let main = &mut context.config_mut().app.windows[0];
        main.decorations = false;
        main.visible = false;
        main.focus = false;
        let app = mg_canvas_desktop::with_web_pages(tauri::Builder::default())
            // Tauri installs its invoke API after the initialization script.
            // Interactive precedes module evaluation and gives us time to poll.
            .append_invoke_initialization_script(
                r#"document.addEventListener('readystatechange', () => {
                    if (document.readyState === 'interactive' && window === window.top &&
                        location.hostname === 'tauri.localhost' &&
                        (location.pathname === '/' || location.pathname === '/index.html') &&
                        typeof window.__TAURI_INTERNALS__?.invoke === 'function') {
                        window.__MGCANVAS_FIRST_JOB__ = window.__TAURI_INTERNALS__.invoke('desktop_next', {prefetch:true})
                          .catch(() => undefined);
                    }
                }, {once:true});"#,
            )
            .manage(workbenches)
            .manage(updates.clone())
            .manage(standby::Standby::new(background && !pin_login))
            .manage(super::desktop_clipboard::ImageClipboard::default())
            .on_page_load(move |webview, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                    webview.state::<crate::software_update::Updates>()
                        .release_prompt(webview.app_handle(), webview.label());
                    if webview.state::<Workbenches>().get(webview.label()).is_some() {
                        webview.state::<Workbenches>().cancel_update();
                        crate::desktop_pins::clear(webview.app_handle(), webview.label());
                    }
                    // A reloaded page no longer owns the outstanding close prompt.
                    standby::closed(webview.app_handle(), webview.label(), true);
                    if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                        state.board.clear();
                        state.queue.reset_page();
                        if let Some(sharing) = state.sharing.get() {
                            sharing.reset();
                        }
                        state.upload.lock().unwrap().take();
                        if state.close_ready.swap(false, Ordering::AcqRel) {
                            state.reset_binding.store(true, Ordering::Release);
                            let _ = webview.state::<Workbenches>().bind_window(&state, None);
                        }
                    }
                } else if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                    if !state.markdown_bridge.swap(true, Ordering::AcqRel) {
                        crate::markdown_media::install(&webview);
                    }
                    publish_minimized(&webview, state.minimized.load(Ordering::Relaxed));
                    // The existing workbench channel wakes only the invited page.
                    // No credentials are sent with the notification.
                    if state.sharing.get().is_some_and(|s| s.has_invitation()) {
                        tauri::async_runtime::spawn(async move {
                            state
                                .queue
                                .submit("invitation", json!({}), Duration::from_secs(60))
                                .await;
                        });
                    }
                }
            })
            .on_window_event(|window, event| {
                let workbenches = window.state::<Workbenches>();
                let label = window.label();
                if matches!(
                    event,
                    WindowEvent::Focused(_) | WindowEvent::Resized(_) | WindowEvent::Moved(_)
                ) {
                    if let (Some(state), Ok(minimized)) =
                        (workbenches.get(label), window.is_minimized())
                    {
                        if state.minimized.swap(minimized, Ordering::Relaxed) != minimized {
                            if let Some(webview) = window.get_webview_window(label) {
                                publish_minimized(webview.as_ref(), minimized);
                            }
                        }
                    }
                }
                match event {
                    WindowEvent::Focused(true) => workbenches.focus(label),
                    WindowEvent::Destroyed => {
                        window.state::<crate::software_update::Updates>()
                            .release_prompt(window.app_handle(), label);
                        if workbenches.get(label).is_some() {
                            crate::desktop_pins::clear(window.app_handle(), label);
                        }
                        workbenches.remove(label);
                        crate::attachment_files::clear(label);
                        standby::closed(window.app_handle(), label, false);
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        if workbenches.updating() && workbenches.get(label).is_some() {
                            api.prevent_close();
                            return;
                        }
                        let ready = workbenches
                            .get(label)
                            .is_some_and(|state| state.close_ready.load(Ordering::Relaxed));
                        let Some(webview) = window.get_webview_window(label) else {
                            return;
                        };
                        if ready
                            && webview.url().is_ok_and(|url| workbench_page(&url))
                            && webview
                                .eval("window.dispatchEvent(new Event('mgcanvas-close-request'))")
                                .is_ok()
                        {
                            api.prevent_close();
                        }
                    }
                    _ => {}
                }
            })
            .invoke_handler(tauri::generate_handler![
                desktop_fonts,
                crate::desktop_pins::desktop_pins,
                desktop_writing,
                desktop_share,
                desktop_open_link,
                open_sticky_link,
                desktop_next,
                boards::desktop_board_state,
                desktop_complete,
                desktop_show_project_recovery,
                desktop_new_project,
                desktop_close_project,
                desktop_cancel_quit,
                update::desktop_software_update,
                crate::attachment_files::attachment_action,
                crate::attachment_files::attachment_data,
                desktop_project_settings,
                desktop_placement,
                desktop_save_project,
                desktop_checkpoint,
                desktop_drafts,
                desktop_versions,
                desktop_project_update,
                desktop_project_data,
                desktop_unlock_project,
                desktop_unlock_copy,
                desktop_project_upload,
                desktop_bind_project,
                desktop_open_project,
                desktop_import_mindmap,
                desktop_export_document,
                desktop_copy_image
            ])
            .setup(move |app| {
                let main = app.get_webview_window("main").expect("main workbench");
                watch_session_end(&main);
                // Publish the startup selection before handling page requests.
                if !wait_for_settings.recv()? {
                    app.handle().exit(0);
                    return Ok(());
                }
                standby::startup(app.handle(), background && !pin_login);
                let _ = window_created.send(());
                Ok(())
            })
            .build(context);
        // Tauri creates configured windows when entering the event loop.
        if let Ok(app) = &app {
            start_worker.send(app.handle().clone())?;
        }
        drop(start_worker);
        // Return from the event loop so the primary instance can finish writing recent settings.
        let result = app.map(|app| app.run_return(standby::on_event));
        let _ = stop_server.send(());
        let joined = worker.join().is_ok();
        if joined && matches!(&result, Ok(0)) {
            updates.launch()?;
        }
        result.map_err(Into::into)
    }
}

#[cfg(all(test, windows, feature = "custom-protocol"))]
#[test]
fn workbench_omits_the_private_cli_renderer() {
    let context = mg_canvas_desktop::desktop_context();
    let assets = context.assets();
    assert!(assets.get(&"/index.html".into()).is_some());
    assert!(assets.get(&"/app/main.js".into()).is_some());
    assert!(assets.get(&"/png-render.html".into()).is_none());
    assert!(assets.get(&"/app/desktop-png.js".into()).is_none());
}

#[cfg(windows)]
fn main() {
    match workbench::run() {
        Ok(0) => {}
        Ok(code) => std::process::exit(code),
        Err(error) => {
            workbench::error_dialog(&error.to_string());
            std::process::exit(1);
        }
    }
}

#[cfg(not(any(windows, target_os = "android")))]
fn main() {
    #[cfg(target_os = "macos")]
    if std::env::args_os().nth(1).is_some_and(|arg| arg == "mcp") {
        let args = std::env::args_os().skip(2).map(|s| s.to_string_lossy().into_owned()).collect::<Vec<_>>();
        if let Err(e) = macos_mcp::cli(&args) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    let builder = mg_canvas_desktop::with_web_pages(tauri::Builder::default());
    #[cfg(target_os = "macos")]
    let background = std::env::args_os().nth(1).is_some_and(|arg| arg == "--prewarm");
    #[cfg(target_os = "macos")]
    let builder = builder
        .activate_ignoring_other_apps(!background)
        .manage(macos_standby::Standby::default())
        .manage(software_update::Updates::default())
        .manage(macos_mcp::Bridge::default())
        .manage(macos_project::Projects::default())
        .manage(macos_share::Shares::default())
        .manage(workbench_menu::Closing::default())
        .manage(std::sync::Mutex::new(workbench_menu::MenuPreferences::default()))
        .setup(move |app| {
            use tauri::Manager;
            let dir = app.path().app_local_data_dir()?;
            app.state::<software_update::Updates>().initialize_portable(dir.clone(), None);
            let file = Some(dir.join("project-settings.json"));
            let settings =
                desktop_settings::ProjectSettings::for_app(file, app.path().home_dir().ok());
            desktop_storage::install(
                settings.recovery_directory().unwrap_or_else(|| dir.join("recovery")),
            );
            if background && !settings.preferences().prewarm {
                app.handle().exit(0);
                return Ok(());
            }
            app.manage(settings);
            if background {
                macos_standby::park(app.handle(), "main".into())?;
            }
            macos::install_quit(app.handle());
            macos_mcp::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            macos_mcp::desktop_next,
            macos_mcp::desktop_complete,
            software_update::desktop_software_update,
            macos_share::desktop_share,
            attachment_files::attachment_action,
            attachment_files::attachment_data,
            macos_project::desktop_project_settings,
            macos_project::desktop_placement,
            macos_project::desktop_open_project,
            macos_project::desktop_new_project,
            macos_project::desktop_project_data,
            macos_project::desktop_bind_project,
            macos_project::security::desktop_unlock_project,
            macos_project::security::desktop_unlock_copy,
            macos_project::desktop_checkpoint,
            macos_project::desktop_save_project,
            macos_project::desktop_project_update,
            macos_project::desktop_close_project,
            workbench_menu::desktop_cancel_quit,
            macos_project::desktop_drafts,
            macos::desktop_fonts,
            macos::macos_clipboard,
            macos::macos_export,
            macos::desktop_export_document,
            macos::open_sticky_link
        ]);
    let context = mg_canvas_desktop::desktop_context();
    #[cfg(target_os = "macos")]
    let context = {
        let mut context = context;
        // WebKit can suspend an occluded workbench between receiving an MCP
        // job and acknowledging it. Keep background work rate-limited but live.
        // Additional project windows clone this same configuration.
        for window in &mut context.config_mut().app.windows {
            if background { window.create = false; }
            window.background_throttling = Some(tauri::utils::config::BackgroundThrottlingPolicy::Throttle);
        }
        context
    };
    workbench_menu::install(builder)
        .build(context)
        .expect("工作台启动失败。 / Could not start Map It Out.")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                tauri::RunEvent::WindowEvent {label, event:tauri::WindowEvent::Destroyed, ..} => {
                    tauri::Manager::state::<software_update::Updates>(_app).release_prompt(_app, &label);
                    attachment_files::clear(&label);
                }
                tauri::RunEvent::Exit => macos_mcp::shutdown(_app),
                tauri::RunEvent::ExitRequested { code: None, api, .. } => {
                    if macos_standby::last_closed(_app) { api.prevent_exit(); }
                }
                tauri::RunEvent::Reopen { .. } => { macos_standby::wake(_app, true); }
                tauri::RunEvent::Opened { urls } => {
                    let (links, files) = urls.into_iter().partition(|url| url.scheme() == "mgcanvas");
                    macos_share::opened(_app, links);
                    macos_project::opened(_app, files);
                }
                _ => {}
            }
        });
}

#[cfg(target_os = "android")]
fn main() {
    mg_canvas_desktop::run_android();
}
