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

// Windows adapter numbers are useful labels, but may change when a monitor
// is reconnected. Use the same opaque device key as the workspace placement.
#[derive(serde::Serialize)]
struct PinDisplay {
    id: String,
    name: String,
    primary: bool,
    current: bool,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    #[serde(skip)]
    work: (i32, i32, u32, u32),
    #[serde(skip)]
    scale: f64,
}

impl PinDisplay {
    fn contains(&self, (x, y): (i32, i32)) -> bool {
        x >= self.x
            && x.abs_diff(self.x) < self.width
            && y >= self.y
            && y.abs_diff(self.y) < self.height
    }
}

fn displays(owner: &WebviewWindow) -> Result<Vec<PinDisplay>, String> {
    let primary = owner.primary_monitor().ok().flatten();
    let current = owner.current_monitor().ok().flatten();
    let monitors = owner.available_monitors().map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    for (i, m) in monitors.iter().enumerate() {
        let work = m.work_area();
        if work.size.width == 0 || work.size.height == 0 {
            continue;
        }
        let raw = m.name().map(String::as_str).unwrap_or_default();
        let mut id = crate::workbench::placement::display_id(raw);
        if raw.is_empty() || items.iter().any(|s: &PinDisplay| s.id == id) {
            id = crate::workbench::placement::display_id(&format!("screen-{i}"));
        }
        let label = raw
            .rsplit('\\')
            .next()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("DISPLAY{}", i + 1));
        items.push(PinDisplay {
            id,
            name: label,
            primary: primary
                .as_ref()
                .is_some_and(|p| p.position() == m.position()),
            current: current
                .as_ref()
                .is_some_and(|c| c.position() == m.position()),
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
            work: (
                work.position.x,
                work.position.y,
                work.size.width,
                work.size.height,
            ),
            scale: m.scale_factor(),
        });
    }
    if items.is_empty() {
        return Err("无法定位显示器。".into());
    }
    Ok(items)
}

fn screen_for<'a>(screens: &'a [PinDisplay], pin: &PinSpec) -> Option<&'a PinDisplay> {
    let overlap = |a: i32, b: u32, x: i32, n: u32| {
        let (a, x) = (i64::from(a), i64::from(x));
        ((a + i64::from(b)).min(x + i64::from(n)) - a.max(x)).max(0)
    };
    screens
        .iter()
        .filter_map(|s| {
            let area =
                overlap(pin.x, pin.width, s.x, s.width) * overlap(pin.y, pin.height, s.y, s.height);
            (area > 0).then_some((area, s))
        })
        .max_by_key(|(area, _)| *area)
        .map(|(_, s)| s)
}

fn fit_window(
    screens: &[PinDisplay],
    current: Option<(i32, i32)>,
    pin: &mut PinSpec,
    n: usize,
) -> Result<(), String> {
    let existing = pin.width > 0 && pin.height > 0;
    let source = screen_for(screens, pin);
    let requested = pin
        .display
        .as_ref()
        .and_then(|id| screens.iter().find(|s| &s.id == id));
    let target = requested
        .or(source)
        .or_else(|| screens.iter().find(|m| Some((m.x, m.y)) == current))
        .or_else(|| screens.iter().find(|m| m.primary))
        .or_else(|| screens.first())
        .ok_or("无法定位显示器。")?;
    let (left, top, width, height) = target.work;
    let scale = target.scale;
    if !existing {
        let zoom = (400. / pin.region.width).min(350. / pin.region.height);
        pin.width = ((pin.region.width * zoom).max(260.) * scale).round() as u32;
        pin.height = ((pin.region.height * zoom).max(128.) * scale).round() as u32;
        let offset = ((24 + (n % 8) * 26) as f64 * scale) as i32;
        pin.x = left + width as i32 - pin.width as i32 - offset;
        pin.y = top + offset;
    } else if let Some(src) = source.filter(|s| s.id != target.id) {
        let ratio = scale / src.scale;
        pin.width = (pin.width as f64 * ratio).round() as u32;
        pin.height = (pin.height as f64 * ratio).round() as u32;
        pin.x = left + ((pin.x - src.work.0) as f64 * ratio).round() as i32;
        pin.y = top + ((pin.y - src.work.1) as f64 * ratio).round() as i32;
    }
    pin.width = pin.width.max((216. * scale) as u32).min(width);
    pin.height = pin.height.max((124. * scale) as u32).min(height);
    pin.anchor = pin
        .anchor
        .filter(|&point| pin.mode == "edge" && requested.is_some() && target.contains(point));
    // A handle can have been placed by the top grip or directly by its
    // center. Keep the saved expanded origin independent of that anchor.
    pin.x = pin.x.clamp(left, left + (width - pin.width) as i32);
    pin.y = pin.y.clamp(top, top + (height - pin.height) as i32);
    pin.display = (pin.mode == "edge").then(|| target.id.clone());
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

fn place_drop(
    pin: &mut PinSpec,
    target: shell::DragTarget,
    screens: &[PinDisplay],
) -> Result<(), String> {
    (pin.x, pin.y, pin.width, pin.height) = target.normal;
    if let Some(side) = target.side {
        let screen = screens
            .iter()
            .find(|m| m.contains(target.center))
            .ok_or("无法定位显示器。")?;
        pin.mode = "edge".into();
        pin.side = side;
        pin.anchor = Some(target.center);
        pin.display = Some(screen.id.clone());
        pin.collapsed = true;
    } else {
        // A desk pin stays attached when repositioned. Pulling either an
        // expanded edge pin or a handle into free space makes it topmost.
        if pin.mode == "edge" {
            pin.mode = "top".into();
        }
        pin.display = None;
        pin.anchor = None;
        pin.collapsed = false;
    }
    pin.validate()
}

struct Drag {
    point: (i32, i32),
    grip: (f64, f64),
}

impl Drag {
    fn from_args(point: Option<(i32, i32)>, grip: Option<(f64, f64)>) -> Result<Self, String> {
        Ok(Self {
            point: point.ok_or("缺少拖动位置。")?,
            grip: grip
                .filter(|(x, y)| (0.0..=1.0).contains(x) && (0.0..=1.0).contains(y))
                .ok_or("拖动起点无效。")?,
        })
    }
}

async fn configure(
    window: &WebviewWindow,
    mut pin: PinSpec,
    action: &str,
    screens: Vec<PinDisplay>,
    drag: Option<Drag>,
) -> Result<PinSpec, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let w = window.clone();
    let creating = matches!(action, "create" | "restore");
    let geometry = action == "geometry";
    let rollback = action == "rollback";
    window
        .run_on_main_thread(move || {
            let result = (|| {
                if creating {
                    w.show().map_err(|e| e.to_string())?;
                }
                if !geometry {
                    let normal = if let Some(drag) = drag {
                        let target = shell::drag_target(&w, drag.point, drag.grip)?;
                        let rect = target.normal;
                        place_drop(&mut pin, target, &screens)?;
                        Some(rect)
                    } else if !screens.is_empty() {
                        // Native drag events are debounced. Read the actual rectangle
                        // before transferring a newly moved pin to another screen.
                        if !rollback {
                            if let Some((x, y, width, height)) = shell::normal_rect(&w) {
                                (pin.x, pin.y, pin.width, pin.height) = (x, y, width, height);
                            }
                        }
                        fit_window(&screens, None, &mut pin, 0)?;
                        Some((pin.x, pin.y, pin.width, pin.height))
                    } else {
                        None
                    };
                    shell::apply(
                        &w,
                        &pin.mode,
                        pin.collapsed,
                        pin.pass_through,
                        &pin.side,
                        normal,
                        pin.anchor,
                    )?;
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
    point: Option<(i32, i32)>,
    grip: Option<(f64, f64)>,
    dock: Option<bool>,
    edge: Option<String>,
) -> Result<Value, String> {
    let state = authorize(&webview)?;
    let app = webview.app_handle();
    let owner = app
        .get_webview_window(webview.label())
        .ok_or("工作台已关闭。")?;
    // Whole-window embedding keeps the existing editor, document and input
    // session. It never creates a region pin or requires a path on disk.
    if action.starts_with("embed") {
        return crate::desktop_embed::command(&owner, &action, dock.unwrap_or(false), edge, point)
            .await;
    }
    if action == "displays" {
        return Ok(json!(displays(&owner)?));
    }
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
    if action == "previewDrag" {
        let w = current.ok_or("窗口已关闭。")?;
        let drag = Drag::from_args(point, grip)?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(shell::preview_drag(&w, drag.point, drag.grip));
        })
        .map_err(|e| e.to_string())?;
        return Ok(json!(rx.await.map_err(|_| "固定窗口已关闭。")??));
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
        "restore" | "geometry" | "dropDrag" | "cancelDrag" => old.unwrap().clone(),
        _ => return Err("未知固定窗口操作。".into()),
    };
    if next.mode != "edge" {
        next.display = None;
    }
    // Only a native drop establishes an anchor. A menu placement clears it.
    next.anchor = old
        .filter(|p| {
            next.mode == "edge"
                && p.mode == "edge"
                && next.display == p.display
                && next.side == p.side
        })
        .and_then(|p| p.anchor);
    next.validate()?;
    let creating = matches!(action.as_str(), "create" | "restore");
    let w = if creating {
        if current.is_some() {
            return Err("固定窗口已存在。".into());
        }
        let current = owner
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| (m.position().x, m.position().y));
        fit_window(&displays(&owner)?, current, &mut next, records.len())?;
        build(&owner, &name, channel.ok_or("缺少窗口通道。")?, &next)?
    } else {
        current.ok_or("窗口已关闭。")?
    };
    let relocate = action == "dropDrag"
        || action == "update"
            && next.mode == "edge"
            && old.is_some_and(|p| p.mode != "edge" || p.display != next.display);
    let result = async {
        let screens = if relocate { displays(&owner)? } else { vec![] };
        let drag = (action == "dropDrag")
            .then(|| Drag::from_args(point, grip))
            .transpose()?;
        let actual = configure(&w, next, &action, screens, drag).await?;
        if action != "cancelDrag" && old != Some(&actual) {
            persist(app, path, &actual.id, Some(actual.clone())).await?;
        }
        Ok(json!(actual))
    }
    .await;
    if result.is_err() {
        if creating {
            destroy(w);
        } else if let Some(prior) = old {
            let screens = if relocate {
                displays(&owner).unwrap_or_default()
            } else {
                vec![]
            };
            let _ = configure(&w, prior.clone(), "rollback", screens, None).await;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn edge_screen_keeps_logical_size_and_uses_the_selected_work_area() {
        let screen = |x, y, width, height, scale| PinDisplay {
            id: format!("{:064x}", x as u32),
            name: String::new(),
            primary: x == 0,
            current: false,
            x,
            y,
            width,
            height,
            work: (x, y, width, height - 48),
            scale,
        };
        let screens = [
            screen(0, 0, 3440, 1440, 1.),
            screen(-2560, 0, 2560, 1440, 1.5),
            screen(3440, -387, 1440, 2560, 1.),
        ];
        let mut pin: PinSpec = serde_json::from_value(json!({
            "id":"9083cd1f-8515-4e11-a2b8-d50004ec1343","mode":"edge","collapsed":true,
            "x":100,"y":200,"width":400,"height":300,"region":{"x":0,"y":0,"width":400,"height":300}
        }))
        .unwrap();
        pin.display = Some(screens[1].id.clone());
        fit_window(&screens, None, &mut pin, 0).unwrap();
        assert_eq!(
            (pin.x, pin.y, pin.width, pin.height),
            (-2410, 300, 600, 450)
        );
        pin.display = Some(screens[2].id.clone());
        fit_window(&screens, None, &mut pin, 0).unwrap();
        assert_eq!(
            (pin.x, pin.y, pin.width, pin.height),
            (3540, -187, 400, 300)
        );
        pin.mode = "top".into();
        pin.collapsed = false;
        place_drop(
            &mut pin,
            shell::DragTarget {
                side: Some("left".into()),
                center: (3440, 0),
                normal: (3440, -18, 400, 300),
            },
            &screens,
        )
        .unwrap();
        assert_eq!(pin.mode, "edge");
        assert!(pin.collapsed);
        assert_eq!(pin.side, "left");
        assert_eq!(pin.anchor, Some((3440, 0)));
        assert_eq!(pin.display.as_ref(), Some(&screens[2].id));
        fit_window(&screens, None, &mut pin, 0).unwrap();
        assert_eq!((pin.x, pin.y), (3440, -18));
        let free = || shell::DragTarget {
            side: None,
            center: (-1000, 400),
            normal: (-1300, 370, 600, 450),
        };
        let mut detached = pin.clone();
        place_drop(&mut detached, free(), &screens).unwrap();
        assert_eq!(detached.mode, "top");
        assert!(!detached.collapsed);
        assert_eq!((detached.anchor, detached.display.as_ref()), (None, None));
        assert_eq!(
            (detached.x, detached.y, detached.width, detached.height),
            (-1300, 370, 600, 450)
        );
        detached.mode = "desk".into();
        place_drop(&mut detached, free(), &screens).unwrap();
        assert_eq!(detached.mode, "desk");
        assert!(!screens[0].contains(pin.anchor.unwrap()));
        fit_window(&screens[..1], None, &mut pin, 0).unwrap();
        assert_eq!(pin.anchor, None);
        assert_eq!(pin.display.as_ref(), Some(&screens[0].id));
        assert_eq!((pin.x, pin.y), (3040, 0));
    }

    #[test]
    fn invalid_grips_never_reach_the_native_preview() {
        assert!(Drag::from_args(None, Some((0.5, 0.1))).is_err());
        assert!(Drag::from_args(Some((0, 0)), None).is_err());
        for invalid in [f64::NAN, f64::INFINITY, -0.1, 1.01] {
            assert!(Drag::from_args(Some((-1280, 12)), Some((0.0, invalid))).is_err());
        }
        assert!(Drag::from_args(Some((-1280, 12)), Some((0.0, 1.0))).is_ok());
    }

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
