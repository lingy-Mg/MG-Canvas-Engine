//! The owner workbench is the only editor and the only holder of file permissions.
//! Pin webviews have no capabilities. They communicate with that page on a fresh
//! per-window channel, never via a project path, a serialized board or a global bus.
use crate::{
    desktop_pin_shell as shell,
    desktop_pin_store::{PinSpec, PinStore},
    workbench::{activate, authorize},
};
use serde_json::{json, Value};
use std::{path::Path, sync::atomic::Ordering};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Webview, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

fn prefix(owner: &str) -> String {
    format!("pin-{owner}--")
}

fn pin_page(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/pin.html"
}

fn destroy(window: WebviewWindow) {
    let app = window.app_handle().clone();
    let _ = app.run_on_main_thread(move || {
        shell::detach(&window);
        let _ = window.destroy();
    });
}

pub fn clear(app: &AppHandle, owner: &str) {
    let first = prefix(owner);
    for (label, window) in app.webview_windows() {
        if label.starts_with(&first) {
            destroy(window);
        }
    }
}

fn fit_window(owner: &WebviewWindow, pin: &mut PinSpec, n: usize) -> Result<(), String> {
    let monitors = owner.available_monitors().map_err(|e| e.to_string())?;
    let primary = owner
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| owner.primary_monitor().ok().flatten());
    let existing = pin.width != 0 && pin.height != 0;
    let target = monitors
        .iter()
        .find(|m| {
            let r = m.work_area();
            let x = i64::from(pin.x) - i64::from(r.position.x);
            let y = i64::from(pin.y) - i64::from(r.position.y);
            existing
                && x >= 0
                && y >= 0
                && x < i64::from(r.size.width)
                && y < i64::from(r.size.height)
        })
        .or(primary.as_ref())
        .ok_or("无法定位显示器。")?;
    let work = target.work_area();
    let scale = target.scale_factor();
    if !existing {
        let zoom = (400. / pin.region.width).min(350. / pin.region.height);
        pin.width = ((pin.region.width * zoom).max(260.) * scale).round() as u32;
        pin.height = ((pin.region.height * zoom).max(128.) * scale).round() as u32;
        let offset = ((24 + (n % 8) * 26) as f64 * scale) as i32;
        pin.x = work.position.x + work.size.width as i32 - pin.width as i32 - offset;
        pin.y = work.position.y + offset;
    }
    pin.width = pin.width.max((216. * scale) as u32).min(work.size.width);
    pin.height = pin.height.max((124. * scale) as u32).min(work.size.height);
    pin.x = pin.x.clamp(
        work.position.x,
        work.position.x + (work.size.width - pin.width) as i32,
    );
    pin.y = pin.y.clamp(
        work.position.y,
        work.position.y + (work.size.height - pin.height) as i32,
    );
    Ok(())
}

fn build(
    owner: &WebviewWindow,
    label: &str,
    channel: String,
    pin: &PinSpec,
) -> Result<WebviewWindow, String> {
    if channel.len() != 32 || !channel.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("固定窗口通道无效。".into());
    }
    let window = WebviewWindowBuilder::new(
        owner.app_handle(),
        label,
        WebviewUrl::App("pin.html".into()),
    )
    .title("图个明白 · 钉到桌面")
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .decorations(false)
    .maximizable(false)
    .minimizable(false)
    .transparent(true)
    .shadow(false)
    .disable_drag_drop_handler()
    .initialization_script(format!("window.__MG_PIN__='{channel}';"))
    .on_navigation(pin_page)
    .build()
    .map_err(|e| e.to_string())?;
    if let Err(e) = window
        .set_size(PhysicalSize::new(pin.width, pin.height))
        .and_then(|_| window.set_position(PhysicalPosition::new(pin.x, pin.y)))
    {
        destroy(window);
        return Err(e.to_string());
    }
    let handle = window.app_handle().clone();
    let name = label.to_owned();
    window.on_window_event(move |event| {
        let script = match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                "window.dispatchEvent(new Event('pin-close'))"
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                "window.dispatchEvent(new Event('pin-geometry'))"
            }
            _ => return,
        };
        if let Some(w) = handle.get_webview_window(&name) {
            let _ = w.eval(script);
        }
    });
    Ok(window)
}

async fn configure(
    window: &WebviewWindow,
    mut pin: PinSpec,
    action: &str,
) -> Result<PinSpec, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let w = window.clone();
    let creating = matches!(action, "create" | "restore");
    let geometry = action == "geometry";
    window
        .run_on_main_thread(move || {
            let result = (|| {
                if creating {
                    w.show().map_err(|e| e.to_string())?;
                }
                if !geometry {
                    shell::apply(&w, &pin.mode, pin.collapsed, pin.pass_through)?;
                }
                if let Some((x, y, width, height)) = shell::normal_rect(&w) {
                    if width >= 120 && height >= 120 {
                        (pin.x, pin.y, pin.width, pin.height) = (x, y, width, height);
                    }
                }
                Ok(pin)
            })();
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "固定窗口已关闭。")?
}

// Disk writes are atomic and infrequent (end of drag / settings changes).
// Keep fsync off both the UI thread and Tauri's async executor.
async fn persist(
    app: &AppHandle,
    path: &Path,
    id: &str,
    value: Option<PinSpec>,
) -> Result<(), String> {
    let (app, path, id) = (app.clone(), path.to_owned(), id.to_owned());
    tokio::task::spawn_blocking(move || {
        let store = app.state::<PinStore>();
        match value {
            Some(pin) => store.upsert(&path, pin),
            None => store.remove(&path, &id),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn desktop_pins(
    webview: Webview,
    action: String,
    file_id: Option<String>,
    id: Option<String>,
    pin: Option<PinSpec>,
    channel: Option<String>,
) -> Result<Value, String> {
    let state = authorize(&webview)?;
    let app = webview.app_handle();
    let owner = app
        .get_webview_window(webview.label())
        .ok_or("工作台已关闭。")?;
    if action == "clear" {
        clear(app, webview.label());
        return Ok(Value::Null);
    }
    if action == "focusIfHidden" {
        if state.hidden_for_pins.load(Ordering::Acquire) {
            activate(&owner);
        }
        return Ok(Value::Null);
    }
    // Hold the same binding lock as save-as and open until the pin operation
    // completes. A stale page must never pin the next project's contents.
    let files = state.files.lock().await;
    let file = files
        .current
        .as_ref()
        .filter(|f| Some(&f.id) == file_id.as_ref() && !f.encrypted())
        .ok_or("请先打开或保存未加密的画板。")?;
    let base = prefix(webview.label());
    let path = &file.path;
    let store = app.state::<PinStore>();
    let records = store.list(path);
    match action.as_str() {
        "list" => return Ok(json!(records)),
        "focus" => {
            activate(&owner);
            return Ok(Value::Null);
        }
        "hide" => {
            if !records
                .iter()
                .any(|p| app.get_webview_window(&format!("{base}{}", p.id)).is_some())
            {
                return Ok(json!(false));
            }
            owner.hide().map_err(|e| e.to_string())?;
            state.hidden_for_pins.store(true, Ordering::Release);
            return Ok(json!(true));
        }
        _ => {}
    }
    let key = id
        .as_deref()
        .or_else(|| pin.as_ref().map(|p| p.id.as_str()))
        .ok_or("缺少窗口编号。")?;
    let old = records.iter().find(|p| p.id == key);
    if old.is_none() != (action == "create") {
        return Err("固定窗口已更改。".into());
    }
    let name = format!("{base}{key}");
    let current = app.get_webview_window(&name);
    if action == "drag" {
        current
            .ok_or("窗口已关闭。")?
            .start_dragging()
            .map_err(|e| e.to_string())?;
        return Ok(Value::Null);
    }
    if action == "remove" {
        persist(app, path, key, None).await?;
        if let Some(w) = current {
            destroy(w);
        }
        return Ok(Value::Null);
    }
    let mut next = match action.as_str() {
        "create" | "update" => pin
            .filter(|p| name == format!("{base}{}", p.id))
            .ok_or("固定参数无效。")?,
        "restore" | "geometry" => old.unwrap().clone(),
        _ => return Err("未知固定窗口操作。".into()),
    };
    next.validate()?;
    let creating = matches!(action.as_str(), "create" | "restore");
    let w = if creating {
        if current.is_some() {
            return Err("固定窗口已存在。".into());
        }
        fit_window(&owner, &mut next, records.len())?;
        build(&owner, &name, channel.ok_or("缺少窗口通道。")?, &next)?
    } else {
        current.ok_or("窗口已关闭。")?
    };
    let result = async {
        let actual = configure(&w, next, &action).await?;
        if old != Some(&actual) {
            persist(app, path, &actual.id, Some(actual.clone())).await?;
        }
        Ok(json!(actual))
    }
    .await;
    if result.is_err() {
        if creating {
            destroy(w);
        } else if let Some(prior) = old {
            let _ = configure(&w, prior.clone(), "update").await;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolated_pin_windows_only_accept_the_local_viewer() {
        let accepts = |s| pin_page(&tauri::Url::parse(s).unwrap());
        assert!(accepts("http://tauri.localhost/pin.html"));
        assert!(!accepts("http://tauri.localhost/index.html"));
        assert!(!accepts("https://example.org/pin.html"));
        assert!(!accepts("http://tauri.localhost:9966/pin.html"));
        assert!(!prefix("project-10").starts_with(&prefix("project-1")));
    }
}
