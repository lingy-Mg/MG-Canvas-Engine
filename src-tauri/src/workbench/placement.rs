use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{Monitor, PhysicalPosition, PhysicalSize, Window};
#[cfg(windows)]
use windows_sys::Win32::Graphics::Gdi::{EnumDisplayDevicesW, DISPLAY_DEVICEW};
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, EDD_GET_DEVICE_INTERFACE_NAME, WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

impl Rect {
    fn intersection(self, other: Self) -> (u64, u64) {
        fn length(a: i32, w: u32, b: i32, h: u32) -> u64 {
            ((a as i64 + w as i64).min(b as i64 + h as i64) - a.max(b) as i64).max(0) as u64
        }
        (
            length(self.x, self.width, other.x, other.width),
            length(self.y, self.height, other.y, other.height),
        )
    }

    fn overlap(self, other: Self) -> u64 {
        let (w, h) = self.intersection(other);
        w * h
    }

    fn title_visible(self, area: Self, scale: f64) -> bool {
        // A long but paper-thin strip cannot be dragged back by the title bar.
        let (w, h) = Self {
            height: pixels(32, scale),
            ..self
        }
        .intersection(area);
        w >= pixels(64, scale) as u64 && h >= pixels(24, scale) as u64
    }

    fn fit(mut self, area: Self, scale: f64, center: bool) -> Self {
        // The workbench minimum is in logical units. A very small work area
        // takes precedence over that minimum at high display scaling.
        self.width = self.width.max(pixels(400, scale)).min(area.width);
        self.height = self.height.max(pixels(420, scale)).min(area.height);
        let place = |p: i32, start: i32, space: u32| {
            if center {
                start.saturating_add_unsigned(space / 2)
            } else {
                p.clamp(start, start.saturating_add_unsigned(space))
            }
        };
        self.x = place(self.x, area.x, area.width - self.width);
        self.y = place(self.y, area.y, area.height - self.height);
        self
    }
}

fn pixels(value: u32, scale: f64) -> u32 {
    (value as f64 * scale).round() as u32
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Anchor {
    id: String,
    x: i32,
    y: i32,
    scale: f64,
}

// A position and a size may come from different files or monitors. Keep
// independent scales, and continue to accept the old raw physical rectangles.
#[derive(Debug, Deserialize, Serialize)]
pub(super) struct Bounds {
    #[serde(flatten)]
    rect: Rect,
    scale: Option<f64>,
    display: Option<Anchor>,
    #[serde(skip_deserializing)]
    layout: String,
}

struct Screen {
    area: Rect,
    anchor: Anchor,
    // GetWindowPlacement returns workspace coordinates, even when minimized.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    inset: (i32, i32),
}

#[cfg(windows)]
pub(crate) fn display_id(name: &str) -> String {
    // Windows can reassign DISPLAY1/2 on reconnect. Prefer the monitor interface
    // and keep only an opaque key in WebView storage.
    let adapter: Vec<_> = name.encode_utf16().chain([0]).collect();
    let mut device = DISPLAY_DEVICEW {
        cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
        ..Default::default()
    };
    let found = unsafe {
        EnumDisplayDevicesW(
            adapter.as_ptr(),
            0,
            &mut device,
            EDD_GET_DEVICE_INTERFACE_NAME,
        )
    };
    let len = device
        .DeviceID
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(device.DeviceID.len());
    let identity = if found != 0 && len > 0 {
        String::from_utf16_lossy(&device.DeviceID[..len])
    } else {
        name.to_owned()
    };
    format!("{:x}", Sha256::digest(identity.as_bytes()))
}

#[cfg(target_os = "macos")]
fn display_id(name: &str) -> String {
    format!("{:x}", Sha256::digest(name.as_bytes()))
}

impl Screen {
    fn new(monitor: &Monitor) -> Option<Self> {
        let work = monitor.work_area();
        let (x, y) = (work.position.x, work.position.y);
        let (width, height) = (work.size.width, work.size.height);
        if width == 0 || height == 0 {
            return None;
        }
        let scale = monitor.scale_factor();
        let name = monitor.name().map(String::as_str).unwrap_or_default();
        Some(Self {
            area: Rect {
                x,
                y,
                width,
                height,
                maximized: false,
            },
            anchor: Anchor {
                id: display_id(name),
                x,
                y,
                scale,
            },
            inset: (x - monitor.position().x, y - monitor.position().y),
        })
    }
}

fn layout_id(screens: &[Screen]) -> String {
    let mut ids: Vec<_> = screens.iter().map(|s| &s.anchor.id).collect();
    ids.sort_unstable();
    let mut hash = Sha256::new();
    for id in ids {
        hash.update(id);
    }
    format!("{:x}", hash.finalize())
}

// The primary work area is first. Never use the virtual desktop bounding box.
fn screen_for(screens: &[Screen], rect: Rect) -> &Screen {
    screens
        .iter()
        .max_by_key(|s| rect.overlap(s.area))
        .filter(|s| rect.overlap(s.area) > 0)
        .unwrap_or(&screens[0])
}

impl Bounds {
    fn capture(rect: Rect, screens: &[Screen]) -> Self {
        let screen = screen_for(screens, rect);
        Self {
            rect,
            scale: Some(screen.anchor.scale),
            // Do not associate an orphaned rectangle with the primary monitor
            // until it has actually been moved there.
            display: (rect.overlap(screen.area) > 0).then(|| screen.anchor.clone()),
            layout: layout_id(screens),
        }
    }

    fn target<'a>(&self, screens: &'a [Screen]) -> (&'a Screen, Rect) {
        let mut rect = self.rect;
        let valid = |scale: f64| (0.5..=10.0).contains(&scale);
        let (screen, center) = if let Some(saved) = self.display.as_ref().filter(|a| valid(a.scale))
        {
            if let Some(screen) = screens.iter().find(|s| s.anchor.id == saved.id) {
                let ratio = screen.anchor.scale / saved.scale;
                let offset = |p: i32, origin: i32, start: i32| {
                    (start as f64 + (p as f64 - origin as f64) * ratio).round() as i32
                };
                rect.x = offset(rect.x, saved.x, screen.area.x);
                rect.y = offset(rect.y, saved.y, screen.area.y);
                (screen, false)
            } else {
                // Do this even if a different monitor now occupies the old coordinates.
                (&screens[0], true)
            }
        } else {
            let screen = screen_for(screens, rect);
            (screen, rect.overlap(screen.area) == 0)
        };
        let scale = screen.anchor.scale;
        if let Some(from) = self.scale.filter(|s| valid(*s)) {
            rect.width = pixels(rect.width, scale / from);
            rect.height = pixels(rect.height, scale / from);
        }
        (screen, rect.fit(screen.area, scale, center))
    }
}

fn apply_normal_bounds(window: &Window, screen: &Screen, target: Rect) -> Result<(), String> {
    // A large window moved to a narrow secondary may still overlap the old
    // screen the most. WM_DPICHANGED then arrives on resize instead of move.
    // Check once more on the destination, always using the same physical target.
    for pass in 0..2 {
        window
            .set_position(PhysicalPosition::new(target.x, target.y))
            .map_err(|e| e.to_string())?;
        let outer = window.outer_size().map_err(|e| e.to_string())?;
        if (outer.width, outer.height) != (target.width, target.height) {
            let inner = window.inner_size().map_err(|e| e.to_string())?;
            window
                .set_size(PhysicalSize::new(
                    target
                        .width
                        .saturating_sub(outer.width.saturating_sub(inner.width)),
                    target
                        .height
                        .saturating_sub(outer.height.saturating_sub(inner.height)),
                ))
                .map_err(|e| e.to_string())?;
        }
        let actual = window.outer_size().map_err(|e| e.to_string())?;
        if pass == 0 && (actual.width, actual.height) != (target.width, target.height) {
            continue;
        }
        let adjusted = Rect {
            width: actual.width,
            height: actual.height,
            ..target
        }
        .fit(screen.area, screen.anchor.scale, false);
        let position = PhysicalPosition::new(adjusted.x, adjusted.y);
        if window.outer_position().map_err(|e| e.to_string())? != position {
            window.set_position(position).map_err(|e| e.to_string())?;
        }
        break;
    }
    Ok(())
}

// Keep the original physical pixels and DPI as a pair. Neither rounding on
// the way to another display nor a temporary work-area limit changes them.
#[derive(Clone, Copy, Debug)]
pub(crate) struct NormalSize {
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

impl NormalSize {
    fn fit(self, target: Rect, screen: &Screen) -> Rect {
        let ratio = screen.anchor.scale / self.scale;
        Rect {
            width: pixels(self.width, ratio),
            height: pixels(self.height, ratio),
            ..target
        }
        .fit(
            screen.area,
            screen.anchor.scale,
            target.overlap(screen.area) == 0,
        )
    }
}

#[cfg(windows)]
pub(crate) fn recheck_display(window: Window, normal: Option<NormalSize>) -> Result<(), String> {
    place(&window, None, true, true, normal).map(|_| ())
}

pub(super) async fn placement(
    window: Window,
    restore: Option<Bounds>,
    check: bool,
    displays_changed: bool,
) -> Result<Option<Bounds>, String> {
    // Serialize restore, read and focus operations with the HWND's display
    // checks. Otherwise a stale check can resize a just-restored board.
    let (send, receive) = tokio::sync::oneshot::channel();
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            #[cfg(windows)]
            let explicit = restore.is_some();
            #[cfg(windows)]
            if check
                && !displays_changed
                && !explicit
                && crate::desktop_shutdown::display_busy(&owner)
            {
                // A focus change must not race a drag or a pending native check.
                let _ = send.send(Ok(None));
                return;
            }
            let result = place(&owner, restore, check, displays_changed, None);
            #[cfg(windows)]
            if explicit && result.is_ok() {
                crate::desktop_shutdown::reset_normal_size(&owner);
            }
            let _ = send.send(result);
        })
        .map_err(|e| e.to_string())?;
    receive.await.map_err(|e| e.to_string())?
}

fn place(
    window: &Window,
    restore: Option<Bounds>,
    check: bool,
    displays_changed: bool,
    normal: Option<NormalSize>,
) -> Result<Option<Bounds>, String> {
    // Embedded bounds belong to the desktop, not normal window placement.
    // The same workbench temporarily pops out for editing.
    #[cfg(windows)]
    if crate::desktop_embed::active(window) {
        return Ok(None);
    }
    // Do not store a transient fullscreen rectangle or resize it to the work area.
    if window.is_fullscreen().map_err(|e| e.to_string())? {
        if check && displays_changed && !window.is_minimized().unwrap_or(true) {
            // The display may have gone away while presenting. Cover a real
            // monitor (including the taskbar) without touching the saved bounds.
            let monitor = window
                .current_monitor()
                .ok()
                .flatten()
                .or_else(|| window.primary_monitor().ok().flatten());
            if let Some(monitor) = monitor {
                if window.outer_position().ok().as_ref() != Some(monitor.position()) {
                    window
                        .set_position(*monitor.position())
                        .map_err(|e| e.to_string())?;
                }
                if window.outer_size().ok().as_ref() != Some(monitor.size()) {
                    window
                        .set_size(*monitor.size())
                        .map_err(|e| e.to_string())?;
                }
            }
        }
        return Ok(None);
    }
    let mut monitors = window.available_monitors().map_err(|e| e.to_string())?;
    // On Windows the primary display starts at desktop (0, 0). Enumerate
    // once so it cannot appear twice or survive a disconnect as a stale entry.
    monitors.sort_by_key(|m| (m.position().x, m.position().y) != (0, 0));
    let screens: Vec<_> = monitors.iter().filter_map(Screen::new).collect();
    if screens.is_empty() {
        return Err("No display".into());
    }
    let minimized = window.is_minimized().unwrap_or(false);
    let maximized = window.is_maximized().unwrap_or(false);
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let current = Rect {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    };
    #[cfg(windows)]
    let mut current = current;
    #[cfg(windows)]
    if minimized || maximized {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let mut info = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        // Normal placement uses workspace coordinates, including for a minimized window.
        if unsafe { GetWindowPlacement(hwnd.0, &mut info) } == 0 {
            return Err("Window placement unavailable".into());
        }
        let r = info.rcNormalPosition;
        current = Rect {
            x: r.left,
            y: r.top,
            width: r.right.abs_diff(r.left),
            height: r.bottom.abs_diff(r.top),
            maximized: maximized || info.flags & WPF_RESTORETOMAXIMIZED != 0,
        };
        let (dx, dy) = screen_for(&screens, current).inset;
        current.x = current.x.saturating_add(dx);
        current.y = current.y.saturating_add(dy);
    }
    let mut snapshot = Bounds::capture(current, &screens);
    if snapshot.display.is_none() {
        // WM_DISPLAYCHANGE can arrive before the orphaned HWND receives
        // WM_DPICHANGED. Its dimensions are still in the window's own DPI.
        snapshot.scale = window.scale_factor().ok().or(snapshot.scale);
    }
    // Follow the current position chosen by Windows. Reconnecting a display
    // must not pull the user's active window back onto it.
    let (screen, target) = if let Some(size) = normal {
        let screen = screen_for(&screens, current);
        (screen, size.fit(current, screen))
    } else {
        restore.as_ref().unwrap_or(&snapshot).target(&screens)
    };
    if (restore.is_some() && (target != current || minimized))
        || (check
            && !minimized
            && !maximized
            && ((displays_changed && target != current)
                || !screens
                    .iter()
                    .any(|s| current.title_visible(s.area, s.anchor.scale))))
    {
        if minimized {
            window.unminimize().map_err(|e| e.to_string())?;
        }
        if maximized || (minimized && current.maximized) {
            window.unmaximize().map_err(|e| e.to_string())?;
        }
        apply_normal_bounds(window, screen, target)?;
        if target.maximized {
            window.maximize().map_err(|e| e.to_string())?;
        }
    }
    Ok(Some(snapshot))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn display(id: &str, area: Rect, scale: f64) -> Screen {
        Screen {
            anchor: Anchor {
                id: id.into(),
                x: area.x,
                y: area.y,
                scale,
            },
            area,
            inset: (0, 0),
        }
    }

    fn legacy(rect: Rect, areas: &[Rect]) -> Rect {
        let screens: Vec<_> = areas
            .iter()
            .map(|area| display("legacy", *area, 1.0))
            .collect();
        let saved: Bounds = serde_json::from_value(serde_json::to_value(rect).unwrap()).unwrap();
        saved.target(&screens).1
    }

    fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn moved_monitor_converts_position_and_size_from_independent_dpi() {
        let before = [
            display("main", rect(0, 0, 1920, 1040), 1.0),
            display("side", rect(-2560, -180, 2560, 1400), 1.5),
        ];
        let after = [
            display("main", rect(0, 0, 1920, 1040), 1.0),
            display("side", rect(1920, -360, 1440, 2500), 1.25),
        ];
        let mut saved = Bounds::capture(rect(-2380, -60, 900, 640), &before);
        saved.scale = Some(1.0); // Global size saved on the main display.
        saved.rect.maximized = true;
        let target = saved.target(&after).1;
        assert_eq!(
            target,
            Rect {
                maximized: true,
                ..rect(2070, -260, 1125, 800)
            }
        );
        assert_eq!(Bounds::capture(target, &after).target(&after).1, target);
        assert_eq!(layout_id(&before), layout_id(&after));
        assert_ne!(layout_id(&before), layout_id(&after[..1]));
    }

    #[test]
    fn a_disconnected_monitor_does_not_land_on_another_screen_at_its_old_address() {
        let primary = rect(0, 40, 1920, 1000);
        let old = rect(1920, -500, 2560, 2000);
        let saved = Bounds::capture(
            rect(2020, -400, 1800, 1200),
            &[display("unplugged", old, 2.0)],
        );
        let screens = [
            display("main", primary, 1.0),
            display("replacement", old, 1.25),
        ];
        assert_eq!(saved.target(&screens).1, rect(510, 240, 900, 600));
        assert_eq!(saved.target(&screens[..1]).1, rect(510, 240, 900, 600));
        let reconnected = [
            display("main", primary, 1.0),
            display("unplugged", old, 2.0),
        ];
        assert_eq!(saved.target(&reconnected).1, saved.rect);
    }

    #[test]
    fn live_hotplug_never_reuses_a_clamped_or_rounded_size() {
        // Odd physical dimensions expose a one-pixel drift in a 150% → 100%
        // → 150% chain even without a small intermediate work area.
        let desired = NormalSize {
            width: 1447,
            height: 943,
            scale: 1.5,
        };
        let main = display("main", rect(48, 0, 1280, 720), 1.0);
        let side = display("side", rect(-2560, -360, 2560, 1400), 1.5);
        let small = display("small", rect(1920, 50, 900, 1100), 2.0);
        let original = rect(-2440, -290, 1447, 943);
        let mut window = original;
        for _ in 0..100 {
            // The old position is now entirely off the remaining display.
            window = desired.fit(window, &main);
            assert_eq!(window, rect(205, 45, 965, 629));
            // A reconnect by itself must leave an already visible HWND alone.
            assert_eq!(desired.fit(window, &main), window);
            // Windows moves the window to a very narrow high-DPI display,
            // then back to its original location with a temporary smaller size.
            window = desired.fit(
                Rect {
                    x: 2400,
                    y: 510,
                    ..window
                },
                &small,
            );
            assert_eq!(window, small.area);
            window = desired.fit(
                Rect {
                    x: original.x,
                    y: original.y,
                    ..window
                },
                &side,
            );
            assert_eq!(window, original);
        }
    }

    #[test]
    fn live_mixed_dpi_uses_one_reference_even_after_repeated_os_resizes() {
        let scales = [1.0, 1.25, 1.5, 1.75, 2.0];
        for from in scales {
            let desired = NormalSize {
                width: 1187,
                height: 893,
                scale: from,
            };
            for to in scales {
                let screen = display("screen", rect(-2700, -180, 2700, 2000), to);
                let mut actual = rect(-118, -400, 1700, 1100);
                for _ in 0..20 {
                    actual = desired.fit(actual, &screen);
                    assert_eq!(actual.width, (1187.0 * to / from).round() as u32);
                    assert_eq!(actual.height, (893.0 * to / from).round() as u32);
                    assert_eq!(
                        actual.overlap(screen.area),
                        actual.width as u64 * actual.height as u64
                    );
                    assert_eq!(desired.fit(actual, &screen), actual);
                }
            }
        }
    }

    #[test]
    fn live_disconnect_before_dpi_change_centers_once_using_the_previous_window_dpi() {
        let screens = [display("primary", rect(0, 0, 1920, 1040), 1.25)];
        let mut orphan = Bounds::capture(rect(-1900, -200, 1200, 840), &screens);
        assert!(orphan.display.is_none());
        orphan.scale = Some(1.5);
        let target = orphan.target(&screens).1;
        assert_eq!(target, rect(460, 170, 1000, 700));
        let settled = Bounds::capture(target, &screens);
        assert_eq!(settled.target(&screens).1, target);
    }

    #[test]
    fn mixed_dpi_round_trips_do_not_multiply_scale_or_leave_the_work_area() {
        for from in [1.0, 1.25, 1.5, 1.75, 2.0] {
            let base = [display("external", rect(-2400, 50, 2400, 1510), from)];
            let original = rect(
                -2400 + pixels(100, from) as i32,
                50 + pixels(32, from) as i32,
                pixels(860, from),
                pixels(600, from),
            );
            let saved = Bounds::capture(original, &base);
            for to in [1.0, 1.25, 1.5, 1.75, 2.0] {
                let destination = [display("external", rect(1920, -800, 2160, 3680), to)];
                let target = saved.target(&destination).1;
                assert_eq!(
                    target,
                    rect(
                        1920 + pixels(100, to) as i32,
                        -800 + pixels(32, to) as i32,
                        pixels(860, to),
                        pixels(600, to)
                    )
                );
                let round_trip = Bounds::capture(target, &destination).target(&base).1;
                assert_eq!(round_trip, original);
            }
        }
    }

    #[test]
    fn target_display_wins_even_if_a_large_scaled_window_overlaps_its_neighbor() {
        let saved = Bounds::capture(
            rect(960, 250, 1800, 1160),
            &[display("portrait", rect(0, 0, 3200, 1800), 1.0)],
        );
        let area = rect(-1080, -300, 1080, 1800);
        let screens = [
            display("primary", rect(0, 0, 3840, 2100), 1.0),
            display("portrait", area, 1.5),
        ];
        assert_eq!(saved.target(&screens).1, rect(-1080, -240, 1080, 1740));
        let small = rect(40, 0, 740, 700);
        let tiny = [display("portrait", small, 2.0)];
        assert_eq!(saved.target(&tiny).1, small);
        let min = rect(0, 0, 1, 1).fit(area, 1.5, false);
        assert_eq!((min.width, min.height), (600, 630));
        assert!(!rect(-1040, -320, 900, 600).title_visible(area, 1.5));
    }

    #[test]
    fn a_strip_along_the_screen_edge_is_not_a_draggable_title_bar() {
        let main = Rect {
            x: 0,
            y: 40,
            width: 1920,
            height: 1000,
            maximized: false,
        };
        let window = Rect {
            width: 1500,
            height: 600,
            ..main
        };
        assert!(window.title_visible(main, 1.0));
        assert!(!Rect { y: 10, ..window }.title_visible(main, 1.0));
        assert!(!Rect { y: 1038, ..window }.title_visible(main, 1.0));
        assert!(!Rect { x: -1490, ..window }.title_visible(main, 1.0));
        assert!(Rect { x: -100, ..window }.title_visible(main, 1.0));
    }

    #[test]
    fn disconnected_negative_display_and_taskbar() {
        let main = Rect {
            x: 0,
            y: 40,
            width: 1280,
            height: 680,
            maximized: false,
        };
        let left = Rect {
            x: -1600,
            y: -200,
            width: 1600,
            height: 900,
            ..main
        };
        let saved = Rect {
            x: -1500,
            y: -150,
            width: 1350,
            height: 790,
            maximized: true,
        };
        assert_eq!(legacy(saved, &[main, left]), saved);
        assert_eq!(
            legacy(saved, &[main]),
            Rect {
                maximized: true,
                ..main
            }
        );
        let partial = Rect {
            x: 1150,
            y: 620,
            width: 600,
            height: 500,
            ..main
        };
        assert_eq!(
            legacy(partial, &[main]),
            Rect {
                x: 680,
                y: 220,
                ..partial
            }
        );
        let gap = Rect {
            x: 9000,
            y: -2000,
            ..partial
        };
        assert_eq!(
            legacy(gap, &[main, left]),
            Rect {
                x: 340,
                y: 130,
                ..gap
            }
        );
    }
}
