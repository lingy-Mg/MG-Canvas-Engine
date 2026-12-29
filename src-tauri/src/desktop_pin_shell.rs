//! Windows placement for a pin. All calls run on the HWND thread. The normal
//! rectangle is always in physical screen coordinates, including for a child
//! of the Explorer desktop and while a narrow edge handle is visible.
use std::{cell::Cell, mem::size_of, ptr::null_mut, rc::Rc};
use tauri::WebviewWindow;
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::{
            GetMonitorInfoW, MapWindowPoints, MonitorFromRect, MONITORINFO,
            MONITOR_DEFAULTTONEAREST,
        },
        System::Threading::GetCurrentThreadId,
        UI::{
            HiDpi::{AreDpiAwarenessContextsEqual, GetDpiForWindow, GetWindowDpiAwarenessContext},
            Shell::{DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    },
};

const REFLOW: u32 = WM_APP + 0x4D2;
const TAB_THICKNESS: i32 = 38;
const TAB_LENGTH: i32 = 88;

#[derive(Clone, Copy, PartialEq)]
enum Side {
    Left,
    Right,
    Top,
    Bottom,
}

impl Side {
    fn parse(value: &str) -> Self {
        match value {
            "left" => Self::Left,
            "top" => Self::Top,
            "bottom" => Self::Bottom,
            _ => Self::Right,
        }
    }

    fn horizontal(self) -> bool {
        matches!(self, Self::Top | Self::Bottom)
    }

    // Exchange the axes for horizontal tabs. The gap search can then use
    // one set of signed coordinates for all four sides, even left of (0,0).
    fn axes(self, r: RECT) -> RECT {
        if self.horizontal() {
            RECT {
                left: r.top,
                right: r.bottom,
                top: r.left,
                bottom: r.right,
            }
        } else {
            r
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Top,
    Desk,
    Edge { side: Side, collapsed: bool },
}

impl Mode {
    fn movable(self) -> bool {
        matches!(self, Self::Top | Self::Desk)
    }
}

type Bounds = (i32, i32, u32, u32);

fn target((left, top, width, height): Bounds) -> Result<RECT, String> {
    let end = |start: i32, size: u32| {
        i32::try_from(size)
            .ok()
            .filter(|n| *n > 0)
            .and_then(|n| start.checked_add(n))
            .ok_or("固定窗口的屏幕位置或尺寸无效。")
    };
    Ok(RECT {
        left,
        top,
        right: end(left, width)?,
        bottom: end(top, height)?,
    })
}

fn bounds(r: RECT) -> Bounds {
    (
        r.left,
        r.top,
        r.left.abs_diff(r.right),
        r.top.abs_diff(r.bottom),
    )
}

fn rectangle(hwnd: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    (unsafe { GetWindowRect(hwnd, &mut rect) } != 0
        && rect.right > rect.left
        && rect.bottom > rect.top)
        .then_some(rect)
}

fn monitor(rect: RECT) -> Result<MONITORINFO, String> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let screen = unsafe { MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST) };
    if unsafe { GetMonitorInfoW(screen, &mut info) } == 0 {
        return Err("无法获取固定窗口的显示器。".into());
    }
    Ok(info)
}

fn px(value: i32, dpi: u32) -> i32 {
    (value * dpi.clamp(48, 960) as i32 + 48) / 96
}

fn fit(normal: RECT, area: RECT, mode: Mode, dpi: u32) -> RECT {
    let (width, height) = match mode {
        Mode::Edge {
            side,
            collapsed: true,
        } => {
            let (short, long) = (px(TAB_THICKNESS, dpi), px(TAB_LENGTH, dpi));
            if side.horizontal() {
                (long, short)
            } else {
                (short, long)
            }
        }
        _ => (normal.right - normal.left, normal.bottom - normal.top),
    };
    let width = width.min(area.right - area.left);
    let height = height.min(area.bottom - area.top);
    let left = match mode {
        Mode::Edge {
            side: Side::Left, ..
        } => area.left,
        Mode::Edge {
            side: Side::Right, ..
        } => area.right - width,
        _ => normal.left.clamp(area.left, area.right - width),
    };
    let top = match mode {
        Mode::Edge {
            side: Side::Top, ..
        } => area.top,
        Mode::Edge {
            side: Side::Bottom, ..
        } => area.bottom - height,
        _ => normal.top.clamp(area.top, area.bottom - height),
    };
    RECT {
        left,
        top,
        right: left + width,
        bottom: top + height,
    }
}

// A desktop may have pins from several workbenches. Prefer the nearest
// gap along the edge, moving one column or row inward only when necessary.
fn edge_slot(side: Side, preferred: RECT, area: RECT, occupied: &mut [RECT], gap: i32) -> RECT {
    let (preferred, area) = (side.axes(preferred), side.axes(area));
    for r in occupied.iter_mut() {
        *r = side.axes(*r);
    }
    let width = preferred.right - preferred.left;
    let height = preferred.bottom - preferred.top;
    occupied.sort_unstable_by_key(|r| r.top);
    let mut left = preferred.left;
    let step = if matches!(side, Side::Top | Side::Left) {
        width + gap
    } else {
        -width - gap
    };
    while left >= area.left && left + width <= area.right {
        let right = left + width;
        let mut nearest = None;
        let mut consider = |start: i32, end: i32| {
            if start + height <= end {
                let y = preferred.top.clamp(start, end - height);
                if nearest.is_none_or(|old| preferred.top.abs_diff(y) < preferred.top.abs_diff(old))
                {
                    nearest = Some(y);
                }
            }
        };
        let mut start = area.top;
        for r in occupied.iter() {
            if r.right <= left || r.left >= right || r.bottom <= area.top || r.top >= area.bottom {
                continue;
            }
            consider(start, r.top - gap);
            start = start.max(r.bottom + gap);
        }
        consider(start, area.bottom);
        if let Some(top) = nearest {
            return side.axes(RECT {
                left,
                right,
                top,
                bottom: top + height,
            });
        }
        left += step;
    }
    side.axes(preferred)
}

// Inspect only this UI thread's other collapsed pins on placement, so closed
// and expanded windows stop taking space without a registry or polling.
fn other_tabs(hwnd: HWND) -> Vec<RECT> {
    struct Tabs {
        skip: HWND,
        rects: Vec<RECT>,
    }
    unsafe extern "system" fn collect(other: HWND, lp: LPARAM) -> i32 {
        let tabs = unsafe { &mut *(lp as *mut Tabs) };
        let mut data = 0;
        if other != tabs.skip
            && unsafe { GetWindowSubclass(other, Some(message), 0, &mut data) } != 0
        {
            let pin = unsafe { retain(data) };
            if matches!(
                pin.mode.get(),
                Mode::Edge {
                    collapsed: true,
                    ..
                }
            ) && !pin.changing.get()
            {
                if let Some(rect) = rectangle(other) {
                    tabs.rects.push(rect);
                }
            }
        }
        1
    }
    let mut tabs = Tabs {
        skip: hwnd,
        rects: Vec::new(),
    };
    unsafe {
        EnumThreadWindows(
            GetCurrentThreadId(),
            Some(collect),
            &mut tabs as *mut Tabs as LPARAM,
        )
    };
    tabs.rects
}

// Explorer can host the desktop view under Progman or under one of several
// WorkerW windows. Never adopt an unrelated process's similarly named view.
fn desktop_view(hwnd: HWND) -> Option<HWND> {
    unsafe {
        let shell = GetShellWindow();
        let mut shell_pid = 0;
        if shell.is_null() || GetWindowThreadProcessId(shell, &mut shell_pid) == 0 {
            return None;
        }
        let mut host = shell;
        let mut worker = null_mut();
        loop {
            let view = FindWindowExW(host, null_mut(), w!("SHELLDLL_DefView"), null_mut());
            let mut pid = 0;
            // SetParent between differently DPI-aware processes can reset
            // the whole workbench's DPI context. Use bottom placement instead.
            if !view.is_null()
                && GetWindowThreadProcessId(view, &mut pid) != 0
                && pid == shell_pid
                && AreDpiAwarenessContextsEqual(
                    GetWindowDpiAwarenessContext(hwnd),
                    GetWindowDpiAwarenessContext(view),
                ) != 0
            {
                return Some(view);
            }
            worker = FindWindowExW(null_mut(), worker, w!("WorkerW"), null_mut());
            if worker.is_null() {
                return None;
            }
            host = worker;
        }
    }
}

struct Pin {
    hwnd: HWND,
    normal: Cell<RECT>,
    mode: Cell<Mode>,
    host: Cell<HWND>,
    popup: u32,
    original_ex: u32,
    taskbar_created: u32,
    pending: Cell<bool>,
    changing: Cell<bool>,
}

impl Pin {
    fn attach(hwnd: HWND) -> Result<Rc<Self>, String> {
        let pin = Rc::new(Self {
            hwnd,
            normal: Cell::new(rectangle(hwnd).ok_or("无法读取固定窗口位置。")?),
            mode: Cell::new(Mode::Top),
            host: Cell::new(null_mut()),
            popup: unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32 & WS_POPUP,
            original_ex: unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32,
            taskbar_created: unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) },
            pending: Cell::new(false),
            changing: Cell::new(false),
        });
        let reference = Rc::into_raw(pin.clone());
        if unsafe { SetWindowSubclass(hwnd, Some(message), 0, reference as usize) } == 0 {
            unsafe { drop(Rc::from_raw(reference)) };
            return Err("无法监听桌面固定窗口。".into());
        }
        Ok(pin)
    }

    fn unparent(&self) -> Result<(), String> {
        if !self.host.get().is_null() {
            unsafe {
                if SetParent(self.hwnd, null_mut()).is_null() {
                    return Err("无法取消桌面嵌入。".into());
                }
                self.host.set(null_mut());
                self.parent_notifications(false);
                let style = GetWindowLongW(self.hwnd, GWL_STYLE) as u32;
                SetWindowLongW(
                    self.hwnd,
                    GWL_STYLE,
                    ((style & !WS_CHILD) | self.popup) as i32,
                );
            }
        }
        Ok(())
    }

    fn parent_notifications(&self, suppress: bool) {
        unsafe {
            // Keep a pen-down or mouse-down over the WebView from starting
            // an Explorer selection gesture in its desktop parent.
            let ex = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as u32;
            let value = if suppress {
                ex | WS_EX_NOPARENTNOTIFY
            } else {
                ex & !WS_EX_NOPARENTNOTIFY | (self.original_ex & WS_EX_NOPARENTNOTIFY)
            };
            SetWindowLongW(self.hwnd, GWL_EXSTYLE, value as i32);
        }
    }

    fn embed(&self, view: HWND) {
        unsafe {
            SetWindowPos(
                self.hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOOWNERZORDER,
            );
            let old = GetWindowLongW(self.hwnd, GWL_STYLE);
            self.parent_notifications(true);
            SetWindowLongW(
                self.hwnd,
                GWL_STYLE,
                ((old as u32 & !WS_POPUP) | WS_CHILD) as i32,
            );
            SetParent(self.hwnd, view);
            if GetParent(self.hwnd) == view {
                self.host.set(view);
            } else {
                SetWindowLongW(self.hwnd, GWL_STYLE, old);
                self.parent_notifications(false);
            }
        }
    }

    fn set_click_through(&self, value: bool) {
        unsafe {
            let old = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as u32;
            let style = if value {
                old | WS_EX_LAYERED | WS_EX_TRANSPARENT
            } else {
                old & !(WS_EX_LAYERED | WS_EX_TRANSPARENT) | (self.original_ex & WS_EX_LAYERED)
            };
            if style != old {
                SetWindowLongW(self.hwnd, GWL_EXSTYLE, style as i32);
                if value && old & WS_EX_LAYERED == 0 {
                    SetLayeredWindowAttributes(self.hwnd, 0, 255, LWA_ALPHA);
                }
            }
        }
    }

    fn place(&self, mode: Mode) -> Result<(), String> {
        if mode == Mode::Desk {
            if self.host.get().is_null() {
                if let Some(view) = desktop_view(self.hwnd) {
                    self.embed(view);
                }
            }
        } else {
            self.unparent()?;
        }
        let normal = self.normal.get();
        let info = monitor(normal)?;
        let dpi = unsafe { GetDpiForWindow(self.hwnd) };
        self.position(mode, normal, info.rcWork, dpi)?;
        // A synchronous WM_DPICHANGED during SetWindowPos is inside the
        // reentrancy guard. Use the destination DPI once the HWND is there.
        // The caller already supplied physical expanded bounds, so do not
        // rescale those on top of Windows' own adjustment.
        let actual = unsafe { GetDpiForWindow(self.hwnd) };
        if actual != dpi && actual != 0 {
            self.position(mode, normal, info.rcWork, actual)?;
        }
        Ok(())
    }

    fn position(&self, mode: Mode, normal: RECT, area: RECT, dpi: u32) -> Result<(), String> {
        let rect = fit(normal, area, mode, dpi);
        let rect = if let Mode::Edge {
            side,
            collapsed: true,
        } = mode
        {
            edge_slot(side, rect, area, &mut other_tabs(self.hwnd), px(4, dpi))
        } else {
            rect
        };
        let mut origin = POINT {
            x: rect.left,
            y: rect.top,
        };
        let z = if !self.host.get().is_null() {
            unsafe { MapWindowPoints(null_mut(), self.host.get(), &mut origin, 1) };
            HWND_TOP
        } else if mode == Mode::Desk {
            HWND_BOTTOM
        } else {
            HWND_TOPMOST
        };
        self.mode.set(mode);
        let moved = unsafe {
            SetWindowPos(
                self.hwnd,
                z,
                origin.x,
                origin.y,
                rect.right - rect.left,
                rect.bottom - rect.top,
                SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_NOOWNERZORDER,
            )
        };
        if moved == 0 {
            return Err("无法调整桌面固定窗口。".into());
        }
        if mode.movable() {
            self.normal.set(rect);
        }
        Ok(())
    }

    fn change(&self, mode: Mode) -> Result<(), String> {
        self.change_to(mode, None)
    }

    fn change_to(&self, mode: Mode, normal: Option<Bounds>) -> Result<(), String> {
        let normal = normal.map(target).transpose()?;
        if self.changing.replace(true) {
            return Err("正在调整固定窗口。".into());
        }
        let before = self.mode.get();
        let original = self.normal.get();
        if let Some(normal) = normal {
            self.normal.set(normal);
        }
        let result = self.place(mode);
        if result.is_err() {
            self.mode.set(before);
            self.normal.set(original);
            let _ = self.place(before);
        }
        self.changing.set(false);
        result
    }

    fn schedule(&self) {
        if !self.changing.get()
            && !self.pending.replace(true)
            && unsafe { PostMessageW(self.hwnd, REFLOW, 0, 0) } == 0
        {
            self.pending.set(false);
        }
    }
}

// Subclass data belongs to this HWND thread. Retain a temporary reference
// across native calls, which can synchronously dispatch additional messages.
unsafe fn retain(data: usize) -> Rc<Pin> {
    let ptr = data as *const Pin;
    unsafe {
        Rc::increment_strong_count(ptr);
        Rc::from_raw(ptr)
    }
}

unsafe extern "system" fn message(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    id: usize,
    data: usize,
) -> LRESULT {
    let pin = unsafe { retain(data) };
    match msg {
        WM_NCDESTROY => unsafe {
            RemoveWindowSubclass(hwnd, Some(message), id);
            drop(Rc::from_raw(data as *const Pin));
        },
        // Handle activation before DefWindowProc can pass it to Explorer.
        // MA_ACTIVATE preserves the initial click delivered to WebView2.
        WM_MOUSEACTIVATE if !pin.host.get().is_null() => return MA_ACTIVATE as LRESULT,
        WM_GETMINMAXINFO if lp != 0 => unsafe {
            let result = DefSubclassProc(hwnd, msg, wp, lp);
            let min = &mut (*(lp as *mut MINMAXINFO)).ptMinTrackSize;
            let dpi = GetDpiForWindow(hwnd);
            if pin.mode.get().movable() {
                min.x = px(216, dpi);
                min.y = px(124, dpi);
            } else {
                // The native resize frame's default minimum is wider than
                // the collapsed handle. These sizes are controlled by place().
                min.x = 1;
                min.y = 1;
            }
            return result;
        },
        WM_WINDOWPOSCHANGING
            if pin.mode.get() == Mode::Desk
                && pin.host.get().is_null()
                && !pin.changing.get()
                && lp != 0 =>
        unsafe {
            // Fallback for a missing or incompatible Explorer desktop.
            (*(lp as *mut WINDOWPOS)).hwndInsertAfter = HWND_BOTTOM;
        },
        WM_WINDOWPOSCHANGED if !pin.changing.get() => {
            if pin.mode.get().movable() && unsafe { IsIconic(hwnd) } == 0 {
                if let Some(r) = rectangle(hwnd) {
                    pin.normal.set(r);
                }
            }
        }
        WM_SYSCOMMAND
            if !pin.mode.get().movable() && matches!(wp as u32 & 0xfff0, SC_MOVE | SC_SIZE) =>
        {
            return 0
        }
        WM_DISPLAYCHANGE | WM_DPICHANGED => pin.schedule(),
        WM_SETTINGCHANGE if wp == SPI_SETWORKAREA as usize => pin.schedule(),
        REFLOW => {
            if pin.pending.replace(false) {
                let _ = pin.change(pin.mode.get());
            }
            return 0;
        }
        _ if msg != 0 && msg == pin.taskbar_created => {
            pin.schedule();
        }
        _ => {}
    }
    unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
}

fn lookup(window: &WebviewWindow) -> Result<(HWND, Option<Rc<Pin>>), String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0;
    let mut data = 0;
    unsafe {
        if GetWindowThreadProcessId(hwnd, null_mut()) != GetCurrentThreadId() {
            return Err("请在窗口线程操作桌面固定窗口。".into());
        }
        let pin = (GetWindowSubclass(hwnd, Some(message), 0, &mut data) != 0).then(|| retain(data));
        Ok((hwnd, pin))
    }
}

pub fn apply(
    window: &WebviewWindow,
    mode: &str,
    collapsed: bool,
    pass_through: bool,
    side: &str,
    normal: Option<(i32, i32, u32, u32)>,
) -> Result<(), String> {
    let mode = match mode {
        "top" => Mode::Top,
        "desk" => Mode::Desk,
        "edge" => Mode::Edge {
            side: Side::parse(side),
            collapsed,
        },
        _ => return Err("未知的桌面固定方式。".into()),
    };
    let (hwnd, pin) = lookup(window)?;
    let pin = match pin {
        Some(pin) => pin,
        None => Pin::attach(hwnd)?,
    };
    pin.change_to(mode, normal)?;
    // Keep the handle reachable even if the expanded panel ignores clicks.
    pin.set_click_through(
        pass_through
            && !matches!(
                mode,
                Mode::Edge {
                    collapsed: true,
                    ..
                }
            ),
    );
    Ok(())
}

pub fn normal_rect(window: &WebviewWindow) -> Option<Bounds> {
    let (hwnd, pin) = lookup(window).ok()?;
    pin.map(|p| bounds(p.normal.get()))
        .or_else(|| rectangle(hwnd).map(bounds))
}

pub fn detach(window: &WebviewWindow) {
    if let Ok((_, Some(pin))) = lookup(window) {
        pin.pending.set(false);
        pin.changing.set(true);
        let _ = pin.unparent();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONITOR: RECT = RECT {
        left: -1920,
        top: -200,
        right: 0,
        bottom: 840,
    };
    const NORMAL: RECT = RECT {
        left: -810,
        top: 320,
        right: -390,
        bottom: 570,
    };

    fn edge(side: Side, collapsed: bool) -> Mode {
        Mode::Edge { side, collapsed }
    }

    #[test]
    fn collapse_on_second_screen_restores_expanded_width_and_free_position() {
        for (side, handle, expanded) in [
            ("", (-57, 320, 57, 132), (-420, 320, 420, 250)),
            ("right", (-57, 320, 57, 132), (-420, 320, 420, 250)),
            ("left", (-1920, 320, 57, 132), (-1920, 320, 420, 250)),
            ("top", (-810, -200, 132, 57), (-810, -200, 420, 250)),
            ("bottom", (-810, 783, 132, 57), (-810, 590, 420, 250)),
        ] {
            let at = |collapsed| {
                bounds(fit(
                    NORMAL,
                    MONITOR,
                    edge(Side::parse(side), collapsed),
                    144,
                ))
            };
            assert_eq!(at(true), handle);
            assert_eq!(at(false), expanded);
        }
        assert_eq!(bounds(fit(NORMAL, MONITOR, Mode::Top, 144)), bounds(NORMAL));
        assert_eq!(
            bounds(fit(NORMAL, MONITOR, Mode::Desk, 144)),
            bounds(NORMAL)
        );
    }

    #[test]
    fn lost_display_and_tiny_work_area_keep_the_handle_reachable() {
        let area = RECT {
            left: 10,
            top: 20,
            right: 270,
            bottom: 170,
        };
        assert_eq!(
            bounds(fit(NORMAL, area, Mode::Desk, 96)),
            (10, 20, 260, 150)
        );
        assert_eq!(
            bounds(fit(NORMAL, area, edge(Side::Right, true), 192)),
            (194, 20, 76, 150)
        );
    }

    #[test]
    fn edge_tabs_fill_the_nearest_gap_then_start_a_new_column_on_the_same_screen() {
        let area = RECT {
            left: -220,
            top: -100,
            right: -20,
            bottom: 172,
        };
        let tab = RECT {
            left: -58,
            top: -8,
            right: -20,
            bottom: 80,
        };
        let next = RECT {
            top: 84,
            bottom: 172,
            ..tab
        };
        let prev = RECT {
            top: -100,
            bottom: -12,
            ..tab
        };
        let other_monitor = RECT {
            left: -20,
            right: 18,
            ..tab
        };
        assert_eq!(
            bounds(edge_slot(Side::Right, tab, area, &mut [other_monitor], 4)),
            bounds(tab)
        );
        assert_eq!(
            bounds(edge_slot(Side::Right, tab, area, &mut [next, tab], 4)),
            bounds(prev)
        );
        assert_eq!(
            bounds(edge_slot(Side::Right, tab, area, &mut [next, tab, prev], 4)),
            (-100, -8, 38, 88)
        );
        let mut left = [tab, next, prev].map(|r| RECT {
            left: area.left,
            right: area.left + 38,
            ..r
        });
        assert_eq!(
            bounds(edge_slot(Side::Left, left[0], area, &mut left, 4)),
            (-178, -8, 38, 88)
        );
    }

    #[test]
    fn horizontal_tabs_skip_corner_handles_and_flow_inward_above_the_primary_monitor() {
        let area = target((-700, -400, 272, 150)).unwrap();
        let corner = target((-700, -400, 38, 88)).unwrap();
        let first = target((-700, -400, 88, 38)).unwrap();
        assert_eq!(
            bounds(edge_slot(Side::Top, first, area, &mut [corner], 4)),
            (-658, -400, 88, 38)
        );
        for (side, y, next_y) in [(Side::Top, -400, -358), (Side::Bottom, -288, -330)] {
            let mut occupied = [-700, -608, -516].map(|x| target((x, y, 88, 38)).unwrap());
            let tab = occupied[1];
            assert_eq!(
                bounds(edge_slot(side, tab, area, &mut occupied, 4)),
                (-608, next_y, 88, 38)
            );
        }
    }

    #[test]
    fn physical_monitor_transfer_only_rescales_the_handle_and_rejects_invalid_bounds() {
        let area = target((-1920, -1080, 1920, 1080)).unwrap();
        let rect = target((-1320, -540, 630, 375)).unwrap();
        let handle = edge(Side::Bottom, true);
        assert_eq!(bounds(fit(rect, area, handle, 96)), (-1320, -38, 88, 38));
        assert_eq!(bounds(fit(rect, area, handle, 192)), (-1320, -76, 176, 76));
        assert_eq!(
            bounds(fit(rect, area, edge(Side::Bottom, false), 192)),
            (-1320, -375, 630, 375)
        );
        assert_eq!(bounds(fit(rect, area, Mode::Top, 192)), bounds(rect));
        for invalid in [
            (0, 0, 0, 10),
            (0, 0, 10, u32::MAX),
            (i32::MAX - 2, 0, 5, 10),
        ] {
            assert!(target(invalid).is_err());
        }
    }

    fn hidden_window() -> HWND {
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW,
                w!("STATIC"),
                null_mut(),
                WS_POPUP | WS_THICKFRAME,
                80,
                90,
                420,
                260,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
            )
        };
        assert!(!hwnd.is_null());
        hwnd
    }

    #[test]
    fn hidden_pins_do_not_cover_each_others_tabs_or_change_saved_bounds() {
        let a = Pin::attach(hidden_window()).unwrap();
        let b = Pin::attach(hidden_window()).unwrap();
        let free = bounds(b.normal.get());
        let collapsed = edge(Side::Right, true);
        a.change(collapsed).unwrap();
        b.change(collapsed).unwrap();
        let first = rectangle(a.hwnd).unwrap();
        let second = rectangle(b.hwnd).unwrap();
        assert!(
            second.right <= first.left || second.top >= first.bottom || second.bottom <= first.top
        );
        b.change(collapsed).unwrap();
        assert_eq!(bounds(rectangle(b.hwnd).unwrap()), bounds(second));
        a.change(edge(Side::Right, false)).unwrap();
        b.change(collapsed).unwrap();
        assert_eq!(bounds(rectangle(b.hwnd).unwrap()), bounds(first));
        assert_eq!(bounds(b.normal.get()), free);
        unsafe {
            DestroyWindow(a.hwnd);
            DestroyWindow(b.hwnd);
        }
    }

    #[test]
    fn changing_sides_keeps_the_requested_normal_bounds_and_invalid_transfer_rolls_back() {
        let pin = Pin::attach(hidden_window()).unwrap();
        let original = bounds(pin.normal.get());
        let requested = (original.0 + 10, original.1 + 15, original.2, original.3);
        pin.change_to(edge(Side::Left, true), Some(requested))
            .unwrap();
        pin.change(edge(Side::Top, true)).unwrap();
        let handle = bounds(rectangle(pin.hwnd).unwrap());
        assert!(handle.2 > handle.3);
        assert_eq!(bounds(pin.normal.get()), requested);
        assert!(pin
            .change_to(edge(Side::Right, false), Some((i32::MAX, 0, 50, 50)))
            .is_err());
        assert!(pin.mode.get() == edge(Side::Top, true));
        assert_eq!(bounds(rectangle(pin.hwnd).unwrap()), handle);
        pin.change(edge(Side::Bottom, false)).unwrap();
        assert_eq!(bounds(pin.normal.get()), requested);
        unsafe {
            DestroyWindow(pin.hwnd);
        }
    }

    #[test]
    fn hidden_hwnd_switches_hit_testing_and_collapses_without_losing_normal_bounds() {
        let hwnd = hidden_window();
        let pin = Pin::attach(hwnd).unwrap();
        pin.change(Mode::Top).unwrap();
        // Real move and resize notifications should update the free rectangle.
        assert_ne!(unsafe { MoveWindow(hwnd, 45, 55, 490, 302, 0) }, 0);
        let saved = bounds(rectangle(hwnd).unwrap());
        assert_eq!(bounds(pin.normal.get()), saved);
        let ex = || unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 };
        assert_ne!(ex() & WS_EX_TOPMOST, 0);
        pin.set_click_through(true);
        assert_eq!(
            ex() & (WS_EX_TRANSPARENT | WS_EX_LAYERED),
            WS_EX_TRANSPARENT | WS_EX_LAYERED
        );
        pin.set_click_through(false);
        assert_eq!(ex() & (WS_EX_TRANSPARENT | WS_EX_LAYERED), 0);
        for collapsed in [true, true, false, false, true] {
            pin.change(edge(Side::Right, collapsed)).unwrap();
            let width = bounds(rectangle(hwnd).unwrap()).2;
            let expected = if collapsed {
                px(TAB_THICKNESS, unsafe { GetDpiForWindow(hwnd) }) as u32
            } else {
                saved.2
            };
            assert_eq!(width, expected);
            assert_eq!(bounds(pin.normal.get()), saved);
        }
        pin.change(Mode::Top).unwrap();
        assert_eq!(bounds(rectangle(hwnd).unwrap()), saved);
        assert_eq!(unsafe { IsWindowVisible(hwnd) }, 0);
        assert_ne!(unsafe { DestroyWindow(hwnd) }, 0);
        assert_eq!(Rc::strong_count(&pin), 1);
    }

    #[test]
    fn hidden_cross_process_host_keeps_screen_coordinates_and_releases_child() {
        use std::{
            io::{BufRead, BufReader},
            os::windows::process::CommandExt,
            process::{Command, Stdio},
        };
        // Use another process as a desktop surrogate. No window is shown or
        // attached to the user's actual desktop. The child handles messages
        // for SetParent and exits on close or timeout if its test fails.
        const HOST_FLAG: &str = "MG_PIN_TEST_SHELL";
        if std::env::var_os(HOST_FLAG).is_some() {
            let host = hidden_window();
            unsafe {
                assert_ne!(SetTimer(host, 1, 10_000, None), 0);
                println!("\nMG-HOST={}", host as usize);
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                    if matches!(msg.message, WM_CLOSE | WM_TIMER) {
                        break;
                    }
                    DispatchMessageW(&msg);
                }
                DestroyWindow(host);
            }
            return;
        }
        let mut child = Command::new(std::env::current_exe().unwrap())
            .creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW)
            .args([
                "--exact",
                "desktop_pin_shell::tests::hidden_cross_process_host_keeps_screen_coordinates_and_releases_child",
                "--nocapture",
            ])
            .env(HOST_FLAG, "1")
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
        let host = output
            .find_map(|line| line.ok()?.strip_prefix("MG-HOST=")?.parse::<usize>().ok())
            .unwrap() as HWND;
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(host, &mut pid) };
        assert_eq!(pid, child.id());
        let hwnd = hidden_window();
        let pin = Pin::attach(hwnd).unwrap();
        pin.change(Mode::Top).unwrap();
        let normal = bounds(pin.normal.get());
        pin.changing.set(true);
        pin.embed(host);
        pin.changing.set(false);
        assert_eq!(pin.host.get(), host);
        pin.change(Mode::Desk).unwrap();
        assert_eq!(unsafe { GetParent(hwnd) }, host);
        assert_eq!(
            unsafe { SendMessageW(hwnd, WM_MOUSEACTIVATE, host as usize, HTCLIENT as LPARAM) },
            MA_ACTIVATE as LRESULT
        );
        assert_eq!(
            unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32
                & (WS_EX_NOACTIVATE | WS_EX_NOPARENTNOTIFY),
            WS_EX_NOPARENTNOTIFY
        );
        assert_eq!(bounds(rectangle(hwnd).unwrap()), normal);
        assert_ne!(unsafe { MoveWindow(hwnd, 12, 18, 314, 175, 0) }, 0);
        assert_eq!(bounds(pin.normal.get()), bounds(rectangle(hwnd).unwrap()));
        pin.change(Mode::Top).unwrap();
        assert!(unsafe { GetParent(hwnd) }.is_null());
        assert_eq!(
            unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32 & (WS_POPUP | WS_CHILD),
            WS_POPUP
        );
        unsafe {
            DestroyWindow(hwnd);
            PostMessageW(host, WM_CLOSE, 0, 0);
        }
        assert!(child.wait().unwrap().success());
    }
}
