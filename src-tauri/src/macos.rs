use base64::{engine::general_purpose::STANDARD, Engine};
use objc2::{runtime::ProtocolObject, MainThreadMarker};
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSPasteboard, NSPasteboardItem, NSSavePanel,
    NSWorkspace,
};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSString, NSURL};
use serde_json::{json, Value};
use tauri::{
    ipc::{InvokeBody, Request},
    Webview,
};

#[tauri::command]
pub fn desktop_fonts(webview: Webview) -> Result<Vec<String>, String> {
    authorize(&webview)?;
    let mtm = MainThreadMarker::new().ok_or("请在主窗口读取字体")?;
    let manager = objc2_app_kit::NSFontManager::sharedFontManager(mtm);
    let families = manager.availableFontFamilies();
    Ok((0..families.count())
        .map(|i| families.objectAtIndex(i).to_string())
        .collect())
}

const FORMATS: &[(&str, &str)] = &[
    ("text/plain", "public.utf8-plain-text"),
    ("text/html", "public.html"),
    ("image/gif", "com.compuserve.gif"),
    ("image/webp", "org.webmproject.webp"),
    ("image/avif", "public.avif"),
    ("image/jpeg", "public.jpeg"),
    ("image/bmp", "com.microsoft.bmp"),
    ("image/png", "public.png"),
    ("image/svg+xml", "public.svg-image"),
];

fn authorize(view: &Webview) -> Result<(), String> {
    if view
        .url()
        .is_ok_and(|u| super::workbench_menu::workbench_page(&u))
        && view.window().is_focused().unwrap_or(false)
    {
        Ok(())
    } else {
        Err("请在当前工作台窗口操作。".into())
    }
}

#[tauri::command]
pub fn macos_clipboard(webview: Webview, request: Request<'_>) -> Result<Value, String> {
    authorize(&webview)?;
    let board = NSPasteboard::generalPasteboard();
    let InvokeBody::Raw(bytes) = request.body() else {
        let text = board
            .stringForType(&NSString::from_str(FORMATS[0].1))
            .map(|s| s.to_string());
        let html = board
            .stringForType(&NSString::from_str(FORMATS[1].1))
            .map(|s| s.to_string());
        let mut output = json!({"text":text,"html":html});
        if !html
            .as_deref()
            .is_some_and(|s| s.contains("data-mgcanvas-clipboard"))
        {
            // Some macOS screenshot tools offer only TIFF. Convert only on import
            // and only if there is no encoded representation the canvas can use.
            for &(mime, uti) in FORMATS[2..].iter().chain([&("image/png", "public.tiff")]) {
                if let Some(mut data) = board.dataForType(&NSString::from_str(uti)) {
                    if uti == "public.tiff" {
                        if data.length() > 128 * 1024 * 1024 {
                            return Err("剪贴板截图过大。".into());
                        }
                        let image = NSBitmapImageRep::imageRepWithData(&data)
                            .ok_or("无法读取剪贴板截图。")?;
                        if image.pixelsWide().saturating_mul(image.pixelsHigh()) > 24_000_000 {
                            return Err("剪贴板截图超过 2400 万像素。".into());
                        }
                        // An empty dictionary requests AppKit's default PNG encoder.
                        data = unsafe {
                            image.representationUsingType_properties(
                                NSBitmapImageFileType::PNG,
                                &NSDictionary::new(),
                            )
                        }
                        .ok_or("无法导入剪贴板截图。")?;
                    }
                    if data.length() > 8 * 1024 * 1024 {
                        return Err("剪贴板图片超过 8 MiB。".into());
                    }
                    output["mime"] = json!(mime);
                    output["data"] = json!(STANDARD.encode(data.to_vec()));
                    break;
                }
            }
        }
        return Ok(output);
    };
    let header = request
        .headers()
        .get("x-mgcanvas-parts")
        .ok_or("缺少剪贴板格式。")?;
    let parts: Vec<(String, usize)> =
        serde_json::from_slice(header.as_bytes()).map_err(|_| "剪贴板格式无效。")?;
    if parts.is_empty() || parts.len() > 4 || bytes.len() > 128 * 1024 * 1024 {
        return Err("剪贴板内容无效或过大。".into());
    }
    let mut remaining = bytes.as_slice();
    let item = NSPasteboardItem::new();
    for (mime, size) in parts {
        let (_, uti) = FORMATS
            .iter()
            .find(|(m, _)| *m == mime)
            .ok_or("不支持的剪贴板格式。")?;
        let (part, rest) = remaining
            .split_at_checked(size)
            .ok_or("剪贴板数据不完整。")?;
        if !item.setData_forType(&NSData::with_bytes(part), &NSString::from_str(uti)) {
            return Err("无法准备剪贴板内容。".into());
        }
        remaining = rest;
    }
    if !remaining.is_empty() {
        return Err("剪贴板数据长度不匹配。".into());
    }
    board.clearContents();
    if !board.writeObjects(&NSArray::from_slice(&[ProtocolObject::from_ref(&*item)])) {
        return Err("无法写入系统剪贴板。".into());
    }
    Ok(Value::Null)
}

#[tauri::command]
pub fn open_sticky_link(webview: Webview, url: String) -> Result<(), String> {
    authorize(&webview)?;
    let target = mg_canvas_desktop::sticky_link_url(&url)?;
    let url = NSURL::URLWithString(&NSString::from_str(target.as_str())).ok_or("网址无效。")?;
    if !NSWorkspace::sharedWorkspace().openURL(&url) {
        return Err("无法打开网址。".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn macos_export(
    webview: Webview,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    authorize(&webview)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("文件数据无效。".into());
    };
    let name = request
        .headers()
        .get("x-mgcanvas-name")
        .ok_or("缺少文件名。")?;
    let name: String = serde_json::from_slice(name.as_bytes()).map_err(|_| "文件名无效。")?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    webview
        .run_on_main_thread(move || {
            let panel = NSSavePanel::savePanel(MainThreadMarker::new().unwrap());
            panel
                .setNameFieldStringValue(&NSString::from_str(&name.replace(['/', ':', '\0'], "_")));
            let path = if panel.runModal() == 1 {
                panel.URL().and_then(|url| url.to_file_path())
            } else {
                None
            };
            let _ = tx.send(path);
        })
        .map_err(|e| e.to_string())?;
    let Some(path) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
    {
        mg_canvas_desktop::project_history::export_board(&path, bytes)
            .map_err(|error| error.to_string())?;
    } else {
        let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("保存位置无效。")?)
            .map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut temp, bytes).map_err(|e| e.to_string())?;
        temp.as_file().sync_all().map_err(|e| e.to_string())?;
        temp.persist(&path).map_err(|e| e.to_string())?;
    }
    Ok(path.file_name().map(|s| s.to_string_lossy().into_owned()))
}
