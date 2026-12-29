//! The capability is a real WebView2 File or the note pending in the Mac picker.
//! The page cannot supply the absolute source path or request an arbitrary file.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};
#[cfg(windows)]
use tauri::{Manager, Webview};
#[cfg(windows)]
use webview2_com::{
    take_pwstr,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2File, ICoreWebView2WebMessageReceivedEventArgs2,
    },
    WebMessageReceivedEventHandler,
};
#[cfg(windows)]
use windows::core::{Interface, PWSTR};

#[cfg(windows)]
#[derive(serde::Deserialize)]
struct Request {
    mg_markdown: String,
    paths: Vec<String>,
}

fn allowed(path: &str) -> bool {
    if path.len() > 4096
        || path.contains([':', '\\', '\0'])
        || path.starts_with('/')
        || path
            .split('/')
            .any(|s| s.is_empty() || s.starts_with('.') && s != ".." && s != ".")
    {
        return false;
    }
    matches!(
        path.rsplit('.')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "svg"
            | "webp"
            | "avif"
            | "bmp"
            | "tif"
            | "tiff"
            | "heic"
            | "pdf"
            | "doc"
            | "docx"
            | "xls"
            | "xlsx"
            | "ppt"
            | "pptx"
            | "txt"
            | "csv"
            | "rtf"
            | "odt"
            | "ods"
            | "odp"
            | "epub"
            | "zip"
            | "7z"
            | "rar"
            | "mp3"
            | "mp4"
            | "wav"
            | "ogg"
            | "m4a"
            | "webm"
            | "mov"
            | "psd"
            | "mgcanvas"
    )
}
fn index_files(root: &Path, names: &HashSet<String>) -> HashMap<String, Option<PathBuf>> {
    let mut index = HashMap::new();
    let mut dirs = vec![root.to_owned()];
    let mut remaining = 20000;
    while let Some(dir) = dirs.pop() {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if remaining == 0 {
                return HashMap::new();
            }
            remaining -= 1;
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.starts_with('.') {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                // file_type does not follow symlinks. Windows junctions need a
                // separate reparse-point check as well.
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if !entry.metadata().is_ok_and(|m| m.file_attributes() & 0x400 == 0) {
                        continue;
                    }
                }
                dirs.push(entry.path());
            } else if kind.is_file() && names.contains(&name) {
                index
                    .entry(name)
                    .and_modify(|v| *v = None)
                    .or_insert(Some(entry.path()));
            }
        }
    }
    index
}

pub(super) fn collect(note: &Path, paths: &[String]) -> serde_json::Value {
    let mut files = Vec::new();
    let Some(parent) = note.parent() else {
        return serde_json::json!([]);
    };
    let vault = parent.ancestors().find(|p| p.join(".obsidian").is_dir());
    let root = vault.unwrap_or(parent);
    let paths: Vec<_> = paths.iter().filter(|p| allowed(p)).collect();
    let names = paths
        .iter()
        .filter(|s| !s.contains('/'))
        .map(|s| s.to_lowercase())
        .collect();
    let mut index = None;
    let mut budget = mg_canvas_desktop::project_wire::ASSET_LIMIT as u64;
    for path in paths {
        let direct = parent.join(path);
        let file = if direct.is_file() {
            direct
        } else if root.join(path).is_file() {
            root.join(path)
        } else if !path.contains('/') {
            let map = index.get_or_insert_with(|| index_files(root, &names));
            let Some(Some(found)) = map.get(&path.to_lowercase()) else {
                continue;
            };
            found.clone()
        } else {
            continue;
        };
        let Ok(resolved) = file.canonicalize() else {
            continue;
        };
        let Ok(rel) = resolved.strip_prefix(root) else {
            continue;
        };
        if !allowed(&rel.to_string_lossy().replace('\\', "/")) || resolved == note {
            continue;
        }
        let Ok(meta) = resolved.metadata() else {
            continue;
        };
        if !meta.is_file() || meta.len() > budget {
            continue;
        }
        use std::io::Read;
        let Ok(handle) = fs::File::open(&resolved) else {
            continue;
        };
        let mut data = Vec::new();
        if handle.take(budget + 1).read_to_end(&mut data).is_err() || data.len() as u64 > budget {
            continue;
        }
        budget -= data.len() as u64;
        files.push(serde_json::json!([path, STANDARD.encode(&data)]));
    }
    serde_json::Value::Array(files)
}

#[cfg(windows)]
fn respond(app: tauri::AppHandle, label: String, raw: PathBuf, request: Request) {
    let Ok(note) = raw.canonicalize() else { return };
    if !note.is_file()
        || !note.extension().is_some_and(|ext| {
            matches!(
                ext.to_string_lossy().to_ascii_lowercase().as_str(),
                "md" | "markdown"
            )
        })
    {
        return;
    }
    let files = collect(&note, &request.paths);
    let Some(host) = app.get_webview_window(&label) else {
        return;
    };
    if host
        .url()
        .is_ok_and(|url| crate::workbench_menu::workbench_page(&url))
    {
        let data = serde_json::json!([request.mg_markdown, files]);
        let _ = host.eval(format!(
            "window.dispatchEvent(new CustomEvent('mg-markdown-files',{{detail:{data}}}))"
        ));
    }
}

#[cfg(windows)]
pub fn install(webview: &Webview) {
    let app = webview.app_handle().clone();
    let label = webview.label().to_owned();
    // All COM objects stay on the owning UI thread. Only paths and the
    // requesting window's identity cross to the I/O worker.
    let _ = webview.with_webview(move |view| unsafe {
        let Ok(core) = view.controller().CoreWebView2() else {
            return;
        };
        let mut token = 0;
        let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let Ok(extra) = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>() else {
                return Ok(());
            };
            let Ok(objects) = extra.AdditionalObjects() else {
                return Ok(());
            };
            let mut count = 0;
            objects.Count(&mut count)?;
            if count != 1 {
                return Ok(());
            }
            let mut s = PWSTR::null();
            args.Source(&mut s)?;
            if !tauri::Url::parse(&take_pwstr(s))
                .is_ok_and(|url| crate::workbench_menu::workbench_page(&url))
            {
                return Ok(());
            }
            args.TryGetWebMessageAsString(&mut s)?;
            let json = take_pwstr(s);
            if let Ok(request) = serde_json::from_str::<crate::attachment_files::DropRequest>(&json) {
                let Ok(file) = objects.GetValueAtIndex(0)?.cast::<ICoreWebView2File>() else {
                    return Ok(());
                };
                file.Path(&mut s)?;
                let raw = PathBuf::from(take_pwstr(s));
                let app = app.clone();
                let label = label.clone();
                tauri::async_runtime::spawn_blocking(move || crate::attachment_files::dropped(app, label, raw, request));
                return Ok(());
            }
            let Ok(request) = serde_json::from_str::<Request>(&json) else {
                return Ok(());
            };
            if request.paths.len() > 512 || request.mg_markdown.len() > 64 {
                return Ok(());
            }
            let Ok(file) = objects.GetValueAtIndex(0)?.cast::<ICoreWebView2File>() else {
                return Ok(());
            };
            file.Path(&mut s)?;
            let raw = PathBuf::from(take_pwstr(s));
            let app = app.clone();
            let label = label.clone();
            tauri::async_runtime::spawn_blocking(move || respond(app, label, raw, request));
            Ok(())
        }));
        let _ = core.add_WebMessageReceived(&handler, &mut token);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_resolve_note_files_in_scope() {
        let dir = std::env::temp_dir().join(format!("mg-media-{}", std::process::id()));
        let _ = fs::create_dir_all(dir.join("notes/assets"));
        fs::write(dir.join("notes/assets/图.png"), b"image").unwrap();
        fs::write(dir.join("private.pdf"), b"outside").unwrap();
        fs::write(dir.join("notes/a.md"), b"").unwrap();
        let note = dir.join("notes/a.md").canonicalize().unwrap();
        let got = collect(
            &note,
            &[
                "图.png".into(),
                "../private.pdf".into(),
                "C:/a.png".into(),
                ".env".into(),
            ],
        );
        assert_eq!(got, serde_json::json!([["图.png", "aW1hZ2U="]]));
        for f in ["notes/assets/图.png", "notes/a.md", "private.pdf"] {
            fs::remove_file(dir.join(f)).unwrap();
        }
        for d in ["notes/assets", "notes", ""] {
            fs::remove_dir(dir.join(d)).unwrap();
        }
    }
}
