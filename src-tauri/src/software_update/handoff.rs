//! Finder and Package Installer own the last step. A successful handoff is
//! never treated as a completed upgrade until the matching app starts.
use super::*;
use std::fs;
#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

pub(super) async fn request(
    webview: tauri::Webview,
    action: Action,
    confirmation: Option<Confirmation>,
) -> Result<Snapshot, String> {
    let app = webview.app_handle();
    let label = webview.label();
    let updates = app.state::<Updates>();
    #[cfg(target_os = "android")]
    {
        if label != "main" {
            return Err("busy".into());
        }
        let initialized = updates.0.lock().unwrap().initialized;
        if !initialized && transfer::valid_key(KEY) {
            let dir = app
                .path()
                .app_local_data_dir()
                .map_err(|_| "preferences")?
                .join("files");
            let info: serde_json::Value = app
                .state::<PluginHandle<tauri::Wry>>()
                .run_mobile_plugin_async("updateInfo", serde_json::json!({}))
                .await
                .map_err(|_| "preferences")?;
            if info["compatible"] == true {
                updates.initialize_portable(dir, Some(info["fresh"] == true));
            } else {
                // Android cannot replace a debug-signed APK with the public one.
                // Leave the updater unsupported without touching consent or files.
                updates.0.lock().unwrap().initialized = true;
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if label != "main" && !label.starts_with("project-") {
            return Err("busy".into());
        }
        let window = webview.window();
        if !matches!(action, Action::Status | Action::Notes | Action::Shown)
            && (!window.is_visible().unwrap_or(false)
                || window.is_minimized().unwrap_or(true)
                || (action == Action::Prompt && !window.is_focused().unwrap_or(false)))
        {
            if !matches!(action, Action::Prompt | Action::Tick) {
                return Err("busy".into());
            }
            let mut status = updates.run(app, Action::Status, 1, label, None)?;
            status.not_claimed();
            return Ok(status);
        }
    }
    // The system opens an installer, without closing any other workbench.
    updates.run(app, action, 1, label, confirmation)
}

impl Updates {
    pub(crate) fn initialize_portable(&self, dir: PathBuf, fresh: Option<bool>) {
        let mut state = self.0.lock().unwrap();
        if state.initialized {
            return;
        }
        state.initialized = true;
        if !transfer::supported_platform() {
            return;
        }
        let Some((store, prefs)) = Store::open(dir.clone(), fresh) else {
            return;
        };
        state.store = Some(store);
        state.prefs = prefs;
        if state.prefs.installing.is_some() && !state.updated() {
            // Declining the system prompt is a valid choice, never auto-install.
            let _ = state.persist(|p| p.installing = None);
        }
        let folder = dir.join("updates");
        if !fs::symlink_metadata(&folder).is_ok_and(|m| m.is_dir()) {
            return;
        }
        if let Ok(entries) = fs::read_dir(folder) {
            for entry in entries.flatten() {
                if transfer::is_cache_name(&entry.file_name().to_string_lossy())
                    && entry.file_type().is_ok_and(|t| t.is_file())
                {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    pub(super) fn download_folder(&self) -> Result<PathBuf, String> {
        let state = self.0.lock().unwrap();
        let dir = state
            .store
            .as_ref()
            .and_then(|s| s.path.parent())
            .ok_or("storage")?;
        Ok(dir.join("updates"))
    }

    pub(super) async fn prepare(
        &self,
        app: &AppHandle,
        candidate: Candidate,
        path: Arc<TempPath>,
        _: Confirmation,
    ) {
        let version = candidate.version.clone();
        let check_path = path.clone();
        let result = async {
            let _guard = tokio::task::spawn_blocking(move || {
                transfer::lock_verified(&check_path, &candidate, KEY)
            })
            .await
            .map_err(|_| "install")??;
            self.0
                .lock()
                .unwrap()
                .persist(|p| p.installing = Some(version.clone()))?;
            open_installer(app, &path).await
        }
        .await;
        let mut state = self.0.lock().unwrap();
        state.finish_handoff(version, result);
        state.revision += 1;
        drop(state);
        notify(app);
    }
}

#[cfg(target_os = "android")]
async fn open_installer(app: &AppHandle, path: &std::path::Path) -> Result<(), String> {
    let name = path.file_name().and_then(|n| n.to_str()).ok_or("invalid")?;
    let reply: serde_json::Value = app
        .state::<PluginHandle<tauri::Wry>>()
        .run_mobile_plugin_async("installUpdate", serde_json::json!({"name": name}))
        .await
        .map_err(|_| "install")?;
    if let Some(error) = reply["error"].as_str() {
        return Err(error.into());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
async fn open_installer(_: &AppHandle, path: &std::path::Path) -> Result<(), String> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let status = std::process::Command::new("/usr/bin/open")
            .arg(path)
            .status()
            .map_err(|_| "install")?;
        if status.success() {
            Ok(())
        } else {
            Err("install".into())
        }
    })
    .await
    .map_err(|_| "install")?
}
