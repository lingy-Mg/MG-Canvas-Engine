use serde::{Deserialize, Serialize};
use tauri::{PhysicalPosition, PhysicalSize, Window};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
pub(super) struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

impl Bounds {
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

    fn title_visible(self, area: Self) -> bool {
        // A long but paper-thin strip cannot be dragged back by the title bar.
        let (w, h) = Self { height: 32, ..self }.intersection(area);
        w >= 64 && h >= 24
    }

    fn fit(mut self, screens: &[Self]) -> Self {
        let Some(area) = screens.iter().max_by_key(|area| self.overlap(**area)) else {
            return self;
        };
        let visible = self.overlap(*area) > 0;
        // Primary work area is first. Never clamp against the virtual desktop bounding box.
        let area = if visible { area } else { &screens[0] };
        self.width = self.width.max(400).min(area.width);
        self.height = self.height.max(420).min(area.height);
        let place = |p: i32, start: i32, space: u32| {
            if visible {
                p.clamp(start, start.saturating_add_unsigned(space))
            } else {
                start.saturating_add_unsigned(space / 2)
            }
        };
        self.x = place(self.x, area.x, area.width - self.width);
        self.y = place(self.y, area.y, area.height - self.height);
        self
    }
}

pub(super) fn placement(
    window: Window,
    restore: Option<Bounds>,
    check: bool,
    displays_changed: bool,
) -> Result<Option<Bounds>, String> {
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
    let screens = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();
    let areas: Vec<_> = primary
        .iter()
        .chain(screens.iter())
        .map(|monitor| {
            let work = monitor.work_area();
            Bounds {
                x: work.position.x,
                y: work.position.y,
                width: work.size.width,
                height: work.size.height,
                maximized: false,
            }
        })
        .filter(|r| r.width > 0 && r.height > 0)
        .collect();
    if areas.is_empty() {
        return Err("No display".into());
    }
    let minimized = window.is_minimized().unwrap_or(false);
    let maximized = window.is_maximized().unwrap_or(false);
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let mut current = Bounds {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    };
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
        current = Bounds {
            x: r.left,
            y: r.top,
            width: r.right.abs_diff(r.left),
            height: r.bottom.abs_diff(r.top),
            maximized: maximized || info.flags & WPF_RESTORETOMAXIMIZED != 0,
        };
        if let Some(m) = screens.iter().max_by_key(|m| {
            let a = m.work_area();
            current.overlap(Bounds {
                x: a.position.x,
                y: a.position.y,
                width: a.size.width,
                height: a.size.height,
                maximized: false,
            })
        }) {
            current.x += m.work_area().position.x - m.position().x;
            current.y += m.work_area().position.y - m.position().y;
        }
    }
    let target = restore.unwrap_or(current).fit(&areas);
    if (restore.is_some() && (target != current || minimized))
        || (check
            && !minimized
            && !maximized
            && ((displays_changed && target != current)
                || !areas.iter().any(|a| current.title_visible(*a))))
    {
        if minimized {
            window.unminimize().map_err(|e| e.to_string())?;
        }
        if maximized {
            window.unmaximize().map_err(|e| e.to_string())?;
        }
        window
            .set_position(PhysicalPosition::new(target.x, target.y))
            .map_err(|e| e.to_string())?;
        let outer = window.outer_size().map_err(|e| e.to_string())?;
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
        let actual = window.outer_size().map_err(|e| e.to_string())?;
        let adjusted = Bounds {
            width: actual.width,
            height: actual.height,
            ..target
        }
        .fit(&areas);
        window
            .set_position(PhysicalPosition::new(adjusted.x, adjusted.y))
            .map_err(|e| e.to_string())?;
        if target.maximized {
            window.maximize().map_err(|e| e.to_string())?;
        }
    }
    Ok(Some(current))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_strip_along_the_screen_edge_is_not_a_draggable_title_bar() {
        let main = Bounds {
            x: 0,
            y: 40,
            width: 1920,
            height: 1000,
            maximized: false,
        };
        let window = Bounds {
            width: 1500,
            height: 600,
            ..main
        };
        assert!(window.title_visible(main));
        assert!(!Bounds { y: 10, ..window }.title_visible(main));
        assert!(!Bounds { y: 1038, ..window }.title_visible(main));
        assert!(!Bounds { x: -1490, ..window }.title_visible(main));
        assert!(Bounds { x: -100, ..window }.title_visible(main));
    }

    #[test]
    fn disconnected_negative_display_and_taskbar() {
        let main = Bounds {
            x: 0,
            y: 40,
            width: 1280,
            height: 680,
            maximized: false,
        };
        let left = Bounds {
            x: -1600,
            y: -200,
            width: 1600,
            height: 900,
            ..main
        };
        let saved = Bounds {
            x: -1500,
            y: -150,
            width: 1350,
            height: 790,
            maximized: true,
        };
        assert_eq!(saved.fit(&[main, left]), saved);
        assert_eq!(
            saved.fit(&[main]),
            Bounds {
                maximized: true,
                ..main
            }
        );
        let partial = Bounds {
            x: 1150,
            y: 620,
            width: 600,
            height: 500,
            ..main
        };
        assert_eq!(
            partial.fit(&[main]),
            Bounds {
                x: 680,
                y: 220,
                ..partial
            }
        );
        let gap = Bounds {
            x: 9000,
            y: -2000,
            ..partial
        };
        assert_eq!(
            gap.fit(&[main, left]),
            Bounds {
                x: 340,
                y: 130,
                ..gap
            }
        );
    }
}
