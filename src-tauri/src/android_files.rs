use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{io::Write, sync::Mutex};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, State, Wry,
};
use tempfile::NamedTempFile;

const MAX_EXPORT_BYTES: usize = 128 * 1024 * 1024;
const CHUNK_BYTES: usize = 256 * 1024;
const MAX_NAME_BYTES: usize = 240;

fn export_name(name: &str) -> String {
    let sanitized: String = name
        .chars()
        .take(256)
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = sanitized.trim_matches([' ', '.']);
    let extension = name
        .rfind('.')
        .filter(|&i| name.len() - i <= 16)
        .unwrap_or(name.len());
    let (stem, suffix) = name.split_at(extension);
    let cutoff = stem.floor_char_boundary(MAX_NAME_BYTES - suffix.len());
    format!("{}{suffix}", &stem[..cutoff])
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Export {
    Begin {
        name: String,
        mime: String,
        size: usize,
    },
    Append {
        offset: usize,
        data: String,
    },
    Finish,
    Commit {
        key: String,
        expected: String,
    },
    Clipboard {
        parts: Vec<(String, usize)>,
    },
    Cancel,
}

struct StagedFile {
    file: NamedTempFile,
    name: String,
    mime: String,
    size: usize,
    written: usize,
}

#[derive(Default)]
pub(crate) struct ExportState(Mutex<Option<StagedFile>>);

#[derive(Serialize)]
struct SaveRequest<'a> {
    path: &'a std::path::Path,
    name: &'a str,
    mime: &'a str,
}

#[derive(Deserialize)]
struct SavedFile {
    name: Option<String>,
}

// The renderer can only address a picker/intent grant by opaque ID. File paths for
// writes are issued here, never deserialized from the renderer.
#[tauri::command]
pub(crate) async fn android_document(
    plugin: State<'_, PluginHandle<Wry>>,
    request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    plugin
        .run_mobile_plugin_async("document", request)
        .await
        .map_err(|error| error.to_string())
}

#[derive(Deserialize, Serialize)]
pub(crate) struct ClipboardContents {
    text: Option<String>,
    html: Option<String>,
    mime: Option<String>,
    data: Option<String>,
}

#[tauri::command]
pub(crate) async fn android_clipboard(
    plugin: State<'_, PluginHandle<Wry>>,
    text: Option<String>,
    html: Option<String>,
) -> Result<ClipboardContents, String> {
    if text.as_ref().map_or(0, String::len) + html.as_ref().map_or(0, String::len) > 256 * 1024 {
        return Err("内容过大，请导出工程或 Markdown 文件。".into());
    }
    plugin
        .run_mobile_plugin_async("clipboard", serde_json::json!({"text":text,"html":html}))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn open_sticky_link(
    plugin: State<'_, PluginHandle<Wry>>,
    url: String,
) -> Result<(), String> {
    let target = crate::sticky_link_url(&url)?;
    plugin
        .run_mobile_plugin_async::<serde_json::Value>(
            "openStickyLink",
            serde_json::json!({ "url": target.as_str() }),
        )
        .await
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(crate) fn plugin() -> TauriPlugin<Wry> {
    Builder::new("android-files")
        .setup(|app, api| {
            app.manage(api.register_android_plugin("app.mgcanvas.desktop", "AndroidFiles")?);
            app.manage(ExportState::default());
            Ok(())
        })
        .build()
}

#[tauri::command]
pub(crate) async fn android_export(
    app: AppHandle,
    plugin: State<'_, PluginHandle<Wry>>,
    state: State<'_, ExportState>,
    request: Export,
) -> Result<Option<String>, String> {
    match request {
        Export::Begin { name, mime, size } => {
            let name = export_name(&name);
            let limit = if name.to_ascii_lowercase().ends_with(".mgcanvas") {
                288 * 1024 * 1024
            } else if mime == "application/octet-stream" {
                192 * 1024 * 1024
            } else {
                MAX_EXPORT_BYTES
            };
            if name.is_empty() || size > limit {
                return Err(format!("文件名无效或文件超过 {} MiB。", limit / 1024 / 1024));
            }
            let mime = match mime.split(';').next() {
                Some("image/png") => "image/png",
                Some("application/zip") if name.ends_with(".zip") => "application/zip",
                Some("image/svg+xml") => "image/svg+xml",
                Some("text/markdown") => "text/markdown",
                Some("text/html") => "text/html",
                _ => "application/octet-stream",
            };
            let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let file = NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
            *state.0.lock().unwrap() = Some(StagedFile {
                file,
                name,
                mime: mime.into(),
                size,
                written: 0,
            });
            Ok(None)
        }
        Export::Append { offset, data } => {
            if data.len() > CHUNK_BYTES.div_ceil(3) * 4 {
                return Err("文件数据分段过大。".into());
            }
            let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
            let mut slot = state.0.lock().unwrap();
            let staged = slot.as_mut().ok_or("导出已取消，请重试。")?;
            if offset != staged.written
                || bytes.len() > CHUNK_BYTES
                || bytes.len() > staged.size - staged.written
            {
                return Err("文件数据不完整，请重试。".into());
            }
            staged.file.write_all(&bytes).map_err(|e| e.to_string())?;
            staged.written += bytes.len();
            Ok(None)
        }
        Export::Cancel => {
            state.0.lock().unwrap().take();
            Ok(None)
        }
        Export::Finish | Export::Commit { .. } | Export::Clipboard { .. } => {
            let staged = state
                .0
                .lock()
                .unwrap()
                .take()
                .ok_or("导出已取消，请重试。")?;
            if staged.written != staged.size {
                return Err("文件数据不完整，请重试。".into());
            }
            if let Export::Commit { key, expected } = request {
                let result: SavedFile = plugin
                    .run_mobile_plugin_async(
                        "commitDocument",
                        serde_json::json!({"key":key,"expected":expected,"path":staged.file.path()}),
                    )
                    .await
                    .map_err(|error| error.to_string())?;
                return Ok(result.name);
            }
            if let Export::Clipboard { parts } = request {
                if parts.is_empty()
                    || parts.len() > 4
                    || parts
                        .iter()
                        .any(|(mime, size)| mime.starts_with("text/") && *size > 32 * 1024 * 1024)
                    || parts
                        .iter()
                        .try_fold(0usize, |total, (_, size)| total.checked_add(*size))
                        != Some(staged.size)
                {
                    return Err("剪贴板数据不完整或文字片段超过 32 MiB。".into());
                }
                let parts: Vec<_> = parts
                    .into_iter()
                    .map(|(mime, size)| serde_json::json!({"mime":mime,"size":size}))
                    .collect();
                plugin
                    .run_mobile_plugin_async::<serde_json::Value>(
                        "copyFiles",
                        serde_json::json!({"path":staged.file.path(),"parts":parts}),
                    )
                    .await
                    .map_err(|e| e.to_string())?;
                return Ok(None);
            }
            let result: SavedFile = plugin
                .run_mobile_plugin_async(
                    "saveFile",
                    SaveRequest {
                        path: staged.file.path(),
                        name: &staged.name,
                        mime: &staged.mime,
                    },
                )
                .await
                .map_err(|e| e.to_string())?;
            Ok(result.name)
        }
    }
}
