//! An existing workbench can live on Explorer's desktop or temporarily
//! return to its original top-level placement. All rectangles and input
//! points remain in physical screen coordinates until SetWindowPos.
use crate::desktop_pin_shell::desktop_view;
use serde_json::{json, Value};
use std::{cell::Cell, mem::size_of, ptr::null_mut, rc::Rc};
use tauri::WebviewWindow;
use windows_sys::{
    core::{w, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::{
            GetMonitorInfoW, MapWindowPoints, MonitorFromPoint, MonitorFromRect, HMONITOR,
            MONITORINFO, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL,
        },
        System::Threading::GetCurrentThreadId,
        UI::{
            HiDpi::{GetDpiForMonitor, GetDpiForWindow, MDT_EFFECTIVE_DPI},
            Shell::{DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    },
};

const ACTIVE: PCWSTR = w!("MGCanvas.DesktopEmbed.Active");
const REFLOW: u32 = WM_APP + 0x4D3;
const FRAME: u32 = WS_POPUP | WS_OVERLAPPEDWINDOW | WS_CHILD;
const EXTENDED: u32 = WS_EX_APPWINDOW
    | WS_EX_OVERLAPPEDWINDOW
    | WS_EX_STATICEDGE
    | WS_EX_DLGMODALFRAME
    | WS_EX_NOPARENTNOTIFY
    | WS_EX_NOACTIVATE;
const KEEP: u32 = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
type Point = (i32, i32);

// Placement checks can run off the UI thread. Read just a property, never
// the subclass's thread-local state. Keep it set during temporary editing.
pub fn active(window: &tauri::Window) -> bool {
    window
        .hwnd()
        .is_ok_and(|hwnd| unsafe { !GetPropW(hwnd.0, ACTIVE).is_null() })
}

pub fn embedded(window: &WebviewWindow) -> bool {
    window.hwnd().is_ok_and(|hwnd| unsafe {
        !GetPropW(hwnd.0, ACTIVE).is_null()
            && GetWindowLongW(hwnd.0, GWL_STYLE) as u32 & WS_CHILD != 0
    })
}

fn physical_cursor() -> Option<Point> {
    let mut p = POINT::default();
    (unsafe { GetPhysicalCursorPos(&mut p) } != 0).then_some((p.x, p.y))
}

// Chromium's screen origin and devicePixelRatio can belong to different
// displays at a DPI seam. Use the captured mouse's physical position for the
// entire gesture, including button-up. Never poll or override other input.
fn captured_cursor(hwnd: HWND) -> Option<Point> {
    unsafe {
        if GetSystemMetrics(SM_CMONITORS) <= 1 {
            return None;
        }
        let mut info = GUITHREADINFO {
            cbSize: size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        if GetGUIThreadInfo(0, &mut info) == 0
            || info.hwndCapture.is_null()
            || (info.hwndCapture != hwnd && IsChild(hwnd, info.hwndCapture) == 0)
        {
            return None;
        }
    }
    physical_cursor()
}

fn rectangle(hwnd: HWND) -> Result<RECT, String> {
    let mut rect = RECT::default();
    if unsafe { GetWindowRect(hwnd, &mut rect) } == 0
        || rect.left >= rect.right
        || rect.top >= rect.bottom
    {
        return Err("无法读取工作台位置。".into());
    }
    Ok(rect)
}

#[derive(Clone, Copy)]
struct Work {
    area: RECT,
    dpi: u32,
}

impl Work {
    fn get(screen: HMONITOR) -> Result<Self, String> {
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if unsafe { GetMonitorInfoW(screen, &mut info) } == 0
            || info.rcWork.left >= info.rcWork.right
            || info.rcWork.top >= info.rcWork.bottom
        {
            return Err("无法定位工作台所在显示器。".into());
        }
        let (mut x, mut y) = (0, 0);
        let dpi = if unsafe { GetDpiForMonitor(screen, MDT_EFFECTIVE_DPI, &mut x, &mut y) } == 0
            && x != 0
        {
            x
        } else {
            96
        };
        Ok(Self {
            area: info.rcWork,
            dpi,
        })
    }

    fn around(rect: RECT) -> Result<Self, String> {
        Self::get(unsafe { MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST) })
    }

    fn px(self, dip: i32) -> i32 {
        (dip * self.dpi.clamp(48, 960) as i32 + 48) / 96
    }
}

// -1 is left/top, 1 is right/bottom. Both axes can lock at a corner.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Edges(i8, i8);

impl Edges {
    fn parse(edge: Option<&str>) -> Result<Self, String> {
        Ok(match edge {
            Some("move") => Self(0, 0),
            Some("n") => Self(0, -1),
            Some("ne") => Self(1, -1),
            Some("e") => Self(1, 0),
            Some("se") => Self(1, 1),
            Some("s") => Self(0, 1),
            Some("sw") => Self(-1, 1),
            Some("w") => Self(-1, 0),
            Some("nw") => Self(-1, -1),
            _ => return Err("请选择移动或要调整的边。".into()),
        })
    }

    fn name(self) -> Option<&'static str> {
        match self {
            Self(-1, _) => Some("left"),
            Self(1, _) => Some("right"),
            Self(_, -1) => Some("top"),
            Self(_, 1) => Some("bottom"),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Layout {
    rect: RECT,
    locked: Edges,
}

#[derive(Clone, Copy)]
struct Drag {
    base: Layout,
    source: Work,
    start: Point,
    handle: Edges,
    native_cursor: bool,
}

impl Drag {
    // Compute each frame from pointer-down. In particular, do not turn a
    // snapped position or a smaller monitor's size cap into the next origin.
    fn layout(self, point: Point, work: Work, locked: Edges, dock: bool) -> Layout {
        let moving = self.handle == Edges::default();
        let axis =
            |(a, b): Point, (lo, hi): Point, (start, now): Point, edge: i8, held: i8, min: i32| {
                let min = work.px(min).min(hi - lo);
                let delta = now.saturating_sub(start);
                let (mut p, mut q) = if moving {
                    let scale = work.dpi as f64 / self.source.dpi as f64;
                    let len = (((b - a) as f64 * scale).round() as i32).clamp(min, hi - lo);
                    let offset = ((start as f64 - a as f64) * scale).round() as i32;
                    let pos = now.saturating_sub(offset).clamp(lo, hi - len);
                    (pos, pos + len)
                } else if edge < 0 {
                    (a.saturating_add(delta).clamp(lo, b - min), b)
                } else if edge > 0 {
                    (a, b.saturating_add(delta).clamp(a + min, hi))
                } else {
                    return (a, b, if dock { held } else { 0 });
                };
                let near = |side| work.px(if held == side { 32 } else { 16 });
                let left = dock && (moving || edge < 0) && p - lo <= near(-1);
                let right = dock && (moving || edge > 0) && hi - q <= near(1);
                let lock = if left && (!right || held == -1 || (held != 1 && p - lo <= hi - q)) {
                    if moving {
                        q -= p - lo;
                    }
                    p = lo;
                    -1
                } else if right {
                    if moving {
                        p += hi - q;
                    }
                    q = hi;
                    1
                } else if dock && !moving && edge > 0 && p == lo {
                    // Resizing the free edge must not release the other side.
                    -1
                } else if dock && !moving && edge < 0 && q == hi {
                    1
                } else {
                    0
                };
                (p, q, lock)
            };
        let r = self.base.rect;
        let w = work.area;
        let (left, right, x) = axis(
            (r.left, r.right),
            (w.left, w.right),
            (self.start.0, point.0),
            self.handle.0,
            locked.0,
            320,
        );
        let (top, bottom, y) = axis(
            (r.top, r.bottom),
            (w.top, w.bottom),
            (self.start.1, point.1),
            self.handle.1,
            locked.1,
            240,
        );
        Layout {
            rect: RECT {
                left,
                top,
                right,
                bottom,
            },
            locked: Edges(x, y),
        }
    }
}

impl Layout {
    fn fit(self, work: Work, dock: bool) -> Self {
        let p = (self.rect.left, self.rect.top);
        let drag = Drag {
            base: self,
            source: work,
            start: p,
            handle: Edges::default(),
            native_cursor: false,
        };
        drag.layout(p, work, self.locked, dock)
    }
}

struct Normal {
    placement: WINDOWPLACEMENT,
    rect: RECT,
    style: u32,
    extended: u32,
}

impl Normal {
    fn capture(hwnd: HWND) -> Result<Self, String> {
        let mut placement = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        unsafe {
            if GetWindowPlacement(hwnd, &mut placement) == 0 {
                return Err("无法记录工作台原始窗口位置。".into());
            }
            Ok(Self {
                placement,
                rect: rectangle(hwnd)?,
                style: GetWindowLongW(hwnd, GWL_STYLE) as u32,
                extended: GetWindowLongW(hwnd, GWL_EXSTYLE) as u32,
            })
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Placement {
    Idle,
    Applying,
    Cancelled,
}

struct Session {
    hwnd: HWND,
    normal: Normal,
    host: Cell<HWND>,
    topmost: Cell<bool>,
    dock: Cell<bool>,
    layout: Cell<Layout>,
    drag: Cell<Option<Drag>>,
    placement: Cell<Placement>,
    pending: Cell<bool>,
}

impl Session {
    fn attach(hwnd: HWND, dock: bool) -> Result<Rc<Self>, String> {
        let normal = Normal::capture(hwnd)?;
        let work = Work::around(normal.rect)?;
        let rect = if normal.style & WS_MAXIMIZE != 0 {
            work.area
        } else {
            normal.rect
        };
        let session = Rc::new(Self {
            hwnd,
            topmost: Cell::new(normal.extended & WS_EX_TOPMOST != 0),
            normal,
            host: Cell::new(null_mut()),
            dock: Cell::new(dock),
            layout: Cell::new(
                Layout {
                    rect,
                    ..Default::default()
                }
                .fit(work, dock),
            ),
            drag: Cell::new(None),
            placement: Cell::new(Placement::Idle),
            pending: Cell::new(false),
        });
        unsafe {
            let data = Rc::into_raw(session.clone());
            if SetWindowSubclass(hwnd, Some(message), 0, data as usize) == 0 {
                drop(Rc::from_raw(data));
                return Err("无法监听工作台窗口。".into());
            }
            if SetPropW(hwnd, ACTIVE, hwnd) == 0 {
                session.remove();
                return Err("无法记录工作台嵌入状态。".into());
            }
        }
        Ok(session)
    }

    fn remove(&self) {
        unsafe {
            RemovePropW(self.hwnd, ACTIVE);
            if RemoveWindowSubclass(self.hwnd, Some(message), 0) != 0 {
                drop(Rc::from_raw(self as *const Self));
            }
        }
    }

    fn embedded(&self) -> bool {
        !self.host.get().is_null()
    }

    fn remember_topmost(&self) {
        // Temporary editing uses the regular Tauri toggle. Preserve explicit
        // changes there so TAO's flag and the HWND still agree on exit.
        if !self.embedded() {
            self.topmost
                .set(unsafe { GetWindowLongW(self.hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST != 0);
        }
    }

    fn status(&self) -> Value {
        let embedded = self.embedded();
        let edge = if embedded {
            self.layout.get().locked.name()
        } else {
            None
        };
        json!({"embedded":embedded, "editing":!embedded, "edge":edge})
    }

    fn enter(&self, host: HWND) -> Result<(), String> {
        let hwnd = self.hwnd;
        let next = self.layout.get();
        let next = next.fit(Work::around(next.rect)?, self.dock.get());
        self.remember_topmost();
        unsafe {
            // Demote the top-level HWND before adoption. Do not pass a
            // maximized or topmost window (or its extended frame) to Explorer.
            if IsZoomed(hwnd) != 0 || IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            if SetWindowPos(
                hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                KEEP | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW,
            ) == 0
            {
                return Err("无法调整工作台层级。".into());
            }
            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongW(
                hwnd,
                GWL_EXSTYLE,
                ((ex & !EXTENDED) | WS_EX_NOPARENTNOTIFY) as i32,
            );
            SetWindowLongW(hwnd, GWL_STYLE, ((style & !FRAME) | WS_CHILD) as i32);
            SetParent(hwnd, host);
            // A previously unowned top-level window returns NULL on success.
            if GetParent(hwnd) != host {
                return Err(
                    "Windows 未允许嵌入桌面，请检查资源管理器和工作台是否使用相同权限。".into(),
                );
            }
        }
        self.host.set(host);
        crate::desktop_layer::watch(hwnd, host);
        self.place(next, true)
    }

    fn place(&self, layout: Layout, initial: bool) -> Result<(), String> {
        if self.placement.get() != Placement::Idle {
            return Err("正在调整桌面工作台。".into());
        }
        self.placement.set(Placement::Applying);
        let result = self.place_window(layout, initial);
        if self.placement.replace(Placement::Idle) == Placement::Cancelled {
            self.cancel()?;
        }
        result
    }

    fn place_window(&self, layout: Layout, initial: bool) -> Result<(), String> {
        let hwnd = self.hwnd;
        let host = self.host.get();
        if host.is_null() || unsafe { GetParent(hwnd) } != host {
            return Err("桌面宿主已关闭，请退出桌面嵌入后重试。".into());
        }
        let r = layout.rect;
        let mut flags = KEEP | SWP_NOZORDER;
        if initial {
            flags = KEEP | SWP_FRAMECHANGED;
            if self.normal.style & WS_VISIBLE != 0 {
                flags |= SWP_SHOWWINDOW;
            }
        }
        // A synchronous DPI update can resize the window inside SetWindowPos.
        // Correct that once, using the same physical screen rectangle.
        for pass in 0..2 {
            let current = rectangle(hwnd)?;
            if !initial || pass != 0 {
                if (current.left, current.top, current.right, current.bottom)
                    == (r.left, r.top, r.right, r.bottom)
                {
                    break;
                }
                flags = KEEP | SWP_NOZORDER;
                if current.right - current.left == r.right - r.left
                    && current.bottom - current.top == r.bottom - r.top
                {
                    flags |= SWP_NOSIZE;
                }
            }
            let mut origin = POINT {
                x: r.left,
                y: r.top,
            };
            unsafe {
                let dpi = GetDpiForWindow(hwnd);
                MapWindowPoints(null_mut(), host, &mut origin, 1);
                if SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    origin.x,
                    origin.y,
                    r.right - r.left,
                    r.bottom - r.top,
                    flags,
                ) == 0
                {
                    return Err("无法调整桌面工作台。".into());
                }
                if dpi == GetDpiForWindow(hwnd) {
                    break;
                }
            }
        }
        self.layout.set(layout);
        Ok(())
    }

    fn restore(&self) -> Result<(), String> {
        let hwnd = self.hwnd;
        let normal = &self.normal;
        self.drag.set(None);
        self.pending.set(false);
        unsafe {
            if self.embedded() {
                SetParent(hwnd, null_mut());
                if GetParent(hwnd) == self.host.get() {
                    return Err("无法从桌面分离工作台。".into());
                }
                self.host.set(null_mut());
                crate::desktop_layer::unwatch(hwnd);
            }
            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongW(
                hwnd,
                GWL_STYLE,
                ((style & !FRAME) | (normal.style & FRAME)) as i32,
            );
            SetWindowLongW(
                hwnd,
                GWL_EXSTYLE,
                ((ex & !EXTENDED) | (normal.extended & EXTENDED)) as i32,
            );
            // WINDOWPLACEMENT stores the unmaximized bounds in *workspace*
            // coordinates. Keep them intact so a later Restore is exact.
            let mut placement = normal.placement;
            if normal.style & WS_VISIBLE == 0 {
                placement.showCmd = SW_HIDE as u32;
            }
            if SetWindowPlacement(hwnd, &placement) == 0 {
                return Err("无法恢复工作台原始位置。".into());
            }
            let z = if self.topmost.get() {
                HWND_TOPMOST
            } else {
                HWND_NOTOPMOST
            };
            let mut flags = KEEP | SWP_FRAMECHANGED;
            let r = normal.rect;
            if normal.style & (WS_MAXIMIZE | WS_MINIMIZE) != 0
                || MonitorFromRect(&r, MONITOR_DEFAULTTONULL).is_null()
            {
                flags |= SWP_NOMOVE | SWP_NOSIZE;
            }
            if SetWindowPos(
                hwnd,
                z,
                r.left,
                r.top,
                r.right - r.left,
                r.bottom - r.top,
                flags,
            ) == 0
            {
                return Err("无法恢复工作台大小或置顶状态。".into());
            }
            if normal.style & WS_VISIBLE != 0 {
                SetForegroundWindow(hwnd);
            }
        }
        Ok(())
    }

    fn cancel(&self) -> Result<(), String> {
        // SetWindowPos may synchronously send WM_CANCELMODE. A nested
        // rollback would be overwritten by the still-pending outer move.
        if self.drag.get().is_some() && self.placement.get() != Placement::Idle {
            self.placement.set(Placement::Cancelled);
            return Ok(());
        }
        if let Some(drag) = self.drag.take() {
            self.place(drag.base, false)?;
        }
        Ok(())
    }

    fn gesture(
        &self,
        action: &str,
        edge: Option<&str>,
        point: Option<Point>,
    ) -> Result<(), String> {
        if !self.embedded() {
            return Err("请先返回桌面嵌入。".into());
        }
        match action {
            "embedBegin" => {
                let handle = Edges::parse(edge)?;
                let start = point.ok_or("缺少拖动起点。")?;
                self.cancel()?;
                let source = Work::around(self.layout.get().rect)?;
                let base = self.layout.get().fit(source, self.dock.get());
                let cursor = captured_cursor(self.hwnd);
                self.drag.set(Some(Drag {
                    base,
                    source,
                    start: cursor.unwrap_or(start),
                    handle,
                    native_cursor: cursor.is_some(),
                }));
            }
            "embedMove" | "embedEnd" => {
                let drag = self.drag.get().ok_or("窗口拖动已取消。")?;
                if let Some((x, y)) = point {
                    let (x, y) = if drag.native_cursor {
                        physical_cursor().ok_or("无法读取鼠标位置。")?
                    } else {
                        (x, y)
                    };
                    let work = if drag.handle == Edges::default() {
                        Work::get(unsafe {
                            MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST)
                        })?
                    } else {
                        drag.source
                    };
                    let next = drag.layout((x, y), work, self.layout.get().locked, self.dock.get());
                    self.place(next, false)?;
                } else if action != "embedEnd" {
                    return Err("缺少拖动位置。".into());
                }
                if action == "embedEnd" {
                    self.drag.set(None);
                }
            }
            "embedCancel" => self.cancel()?,
            _ => return Err("未知桌面嵌入操作。".into()),
        }
        Ok(())
    }
}

// The subclass owns one reference until removal. Native calls may dispatch
// nested messages including destruction, so every caller holds its own Rc.
unsafe fn retain(data: usize) -> Rc<Session> {
    let ptr = data as *const Session;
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
    _: usize,
    data: usize,
) -> LRESULT {
    let session = unsafe { retain(data) };
    if msg == WM_NCDESTROY {
        crate::desktop_layer::unwatch(hwnd);
        session.remove();
    } else if session.embedded() {
        match msg {
            crate::desktop_layer::CHECK => {
                crate::desktop_layer::check(hwnd);
                return 0;
            }
            WM_WINDOWPOSCHANGED
                if lp != 0 && unsafe { (*(lp as *const WINDOWPOS)).flags & SWP_NOZORDER == 0 } =>
            {
                crate::desktop_layer::schedule(hwnd);
            }
            // TAO normally provides an invisible resize frame around this
            // undecorated workbench. In Explorer, WebView owns all eight grips.
            WM_NCCALCSIZE => return 0,
            WM_NCHITTEST => return HTCLIENT as LRESULT,
            WM_MOUSEACTIVATE => return MA_ACTIVATE as LRESULT,
            WM_GETMINMAXINFO if lp != 0 => unsafe {
                let result = DefSubclassProc(hwnd, msg, wp, lp);
                // layout() already enforces a DPI-aware minimum capped to the
                // target work area, including on a smaller second monitor.
                (*(lp as *mut MINMAXINFO)).ptMinTrackSize = POINT { x: 1, y: 1 };
                return result;
            },
            WM_SYSCOMMAND
                if matches!(
                    wp as u32 & 0xfff0,
                    SC_SIZE | SC_MOVE | SC_MAXIMIZE | SC_MINIMIZE
                ) =>
            {
                return 0
            }
            WM_CANCELMODE | WM_ACTIVATEAPP if wp == 0 => {
                let _ = session.cancel();
            }
            WM_DISPLAYCHANGE | WM_SETTINGCHANGE
                if msg == WM_DISPLAYCHANGE || wp == SPI_SETWORKAREA as usize =>
            {
                if !session.pending.replace(true)
                    && unsafe { PostMessageW(hwnd, REFLOW, 0, 0) } == 0
                {
                    session.pending.set(false);
                }
            }
            REFLOW => {
                if session.pending.replace(false) {
                    let layout = session
                        .drag
                        .take()
                        .map(|d| d.base)
                        .unwrap_or_else(|| session.layout.get());
                    if let Ok(work) = Work::around(layout.rect) {
                        let _ = session.place(layout.fit(work, session.dock.get()), false);
                    }
                }
                return 0;
            }
            _ => {}
        }
    }
    unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
}

fn lookup(hwnd: HWND) -> Result<Option<Rc<Session>>, String> {
    let mut data = 0;
    unsafe {
        if GetWindowThreadProcessId(hwnd, null_mut()) != GetCurrentThreadId() {
            return Err("请在工作台窗口线程切换桌面嵌入。".into());
        }
        Ok((GetWindowSubclass(hwnd, Some(message), 0, &mut data) != 0).then(|| retain(data)))
    }
}

fn dispatch(
    hwnd: HWND,
    action: &str,
    dock: bool,
    edge: Option<&str>,
    point: Option<Point>,
) -> Result<Value, String> {
    let idle = || json!({"embedded":false, "editing":false, "edge":null});
    let current = lookup(hwnd)?;
    if action == "embedStatus" {
        return Ok(current.map_or_else(idle, |s| s.status()));
    }
    if matches!(action, "embedEnter" | "embedReturn") {
        if let Some(s) = &current {
            if s.embedded() {
                return Ok(s.status());
            }
        } else if action == "embedReturn" {
            return Err("当前没有正在编辑的桌面工作台。".into());
        }
        let host = desktop_view(hwnd)
            .ok_or("未找到与工作台兼容的 Windows 桌面，请确认资源管理器正常运行。")?;
        let first = current.is_none();
        let s = match current {
            Some(s) => s,
            None => Session::attach(hwnd, dock)?,
        };
        s.dock.set(dock);
        if let Err(error) = s.enter(host) {
            s.restore()?;
            if first {
                s.remove();
            }
            return Err(error);
        }
        return Ok(s.status());
    }
    let Some(s) = current else {
        return match action {
            "embedExit" | "embedCancel" | "embedDock" => Ok(idle()),
            _ => Err("当前工作台未嵌入桌面。".into()),
        };
    };
    match action {
        "embedExit" => {
            s.remember_topmost();
            s.restore()?;
            s.remove();
            return Ok(idle());
        }
        "embedEdit" => {
            if s.embedded() {
                s.cancel()?;
                s.restore()?;
            }
        }
        "embedDock" => {
            s.cancel()?;
            let layout = s.layout.get();
            let next = layout.fit(Work::around(layout.rect)?, dock);
            if s.embedded() {
                s.place(next, false)?;
            } else {
                s.layout.set(next);
            }
            s.dock.set(dock);
        }
        _ => s.gesture(action, edge, point)?,
    }
    Ok(s.status())
}

pub async fn command(
    window: &WebviewWindow,
    action: &str,
    dock: bool,
    edge: Option<String>,
    point: Option<(i32, i32)>,
) -> Result<Value, String> {
    let owner = window.clone();
    let action = action.to_owned();
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            let result = owner
                .hwnd()
                .map_err(|e| e.to_string())
                .and_then(|hwnd| dispatch(hwnd.0, &action, dock, edge.as_deref(), point));
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "工作台窗口已关闭。")?
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Work = Work {
        area: RECT {
            left: -1920,
            top: -200,
            right: 0,
            bottom: 840,
        },
        dpi: 96,
    };

    fn drag(edge: &str) -> Drag {
        Drag {
            base: Layout {
                rect: RECT {
                    left: -1450,
                    top: 80,
                    right: -850,
                    bottom: 480,
                },
                locked: Edges::default(),
            },
            source: WORK,
            start: if edge == "move" { (-1350, 100) } else { (0, 0) },
            handle: Edges::parse(Some(edge)).unwrap(),
            native_cursor: false,
        }
    }

    fn bounds(r: RECT) -> (i32, i32, i32, i32) {
        (r.left, r.top, r.right, r.bottom)
    }

    #[test]
    fn window_edges_snap_independently_of_pointer_offset_and_release_at_a_distance() {
        let drag = drag("move");
        let free = drag.layout((-1804, 300), WORK, Edges::default(), false);
        assert_eq!(free.locked.name(), None);
        assert_eq!(free.rect.left, -1904);
        let snap = drag.layout((-1804, 300), WORK, free.locked, true);
        assert_eq!(snap.locked.name(), Some("left"));
        assert_eq!(bounds(snap.rect), (-1920, 280, -1320, 680));
        let held = drag.layout((-1788, 320), WORK, snap.locked, true);
        assert_eq!(bounds(held.rect), (-1920, 300, -1320, 700));
        let released = drag.layout((-1787, 320), WORK, held.locked, true);
        assert_eq!(released.locked.name(), None);
        assert_eq!(released.rect.left, -1887);
        let corner = drag.layout((-510, 449), WORK, released.locked, true);
        assert_eq!(bounds(corner.rect), (-600, 440, 0, 840));
        assert!(corner.locked == Edges(1, 1));
        assert_eq!(corner.fit(WORK, false).locked.name(), None);
    }

    #[test]
    fn resizing_the_free_corner_retains_both_locks_until_pulled_clear() {
        for (corner, edge, locks) in [
            ((-1820, -180), "se", Edges(-1, -1)),
            ((-500, -180), "sw", Edges(1, -1)),
            ((-1820, 460), "ne", Edges(-1, 1)),
            ((-500, 460), "nw", Edges(1, 1)),
        ] {
            let base = drag("move").layout(corner, WORK, Edges::default(), true);
            let resize = Drag { base, ..drag(edge) };
            let next = resize.layout((32, 32), WORK, base.locked, true);
            assert!(next.locked == locks, "{edge}");
            let moving = Drag {
                base: next,
                start: (0, 0),
                ..drag("move")
            };
            let held = moving.layout(
                (-24 * locks.0 as i32, -24 * locks.1 as i32),
                WORK,
                next.locked,
                true,
            );
            assert_eq!(bounds(held.rect), bounds(next.rect));
        }
    }

    #[test]
    fn eight_resize_handles_keep_opposite_edges_fixed_even_when_snapping() {
        for (edge, delta, expected) in [
            ("n", (0, -270), (-1450, -200, -850, 480)),
            ("ne", (840, -270), (-1450, -200, 0, 480)),
            ("e", (840, 0), (-1450, 80, 0, 480)),
            ("se", (840, 350), (-1450, 80, 0, 840)),
            ("s", (0, 350), (-1450, 80, -850, 840)),
            ("sw", (-460, 350), (-1920, 80, -850, 840)),
            ("w", (-460, 0), (-1920, 80, -850, 480)),
            ("nw", (-460, -270), (-1920, -200, -850, 480)),
        ] {
            let next = drag(edge).layout(delta, WORK, Edges::default(), true);
            assert_eq!(bounds(next.rect), expected, "{edge}");
        }
        let min = drag("se").layout((i32::MIN, i32::MIN), WORK, Edges::default(), false);
        assert_eq!(bounds(min.rect), (-1450, 80, -1130, 320));
        let free = drag("w").layout((-460, 0), WORK, Edges::default(), false);
        assert_eq!(free.rect.left, -1910);
        assert!(Edges::parse(Some("invalid")).is_err());
    }

    #[test]
    fn moving_between_displays_preserves_dip_size_and_grip_in_physical_coordinates() {
        let other = Work {
            area: RECT {
                left: 0,
                top: -900,
                right: 2560,
                bottom: 490,
            },
            dpi: 144,
        };
        let drag = drag("move");
        let free = drag.layout((750, -200), other, Edges::default(), false);
        assert_eq!(bounds(free.rect), (600, -230, 1500, 370));
        let snapped = drag.layout((174, -200), other, Edges::default(), true);
        assert_eq!(bounds(snapped.rect), (0, -230, 900, 370));
        let tiny = Work {
            area: RECT {
                left: 5,
                top: 10,
                right: 305,
                bottom: 188,
            },
            ..other
        };
        let capped = drag.layout((95, 90), tiny, snapped.locked, true);
        assert_eq!(bounds(capped.rect), bounds(tiny.area));
        let home = drag.layout(drag.start, WORK, capped.locked, true);
        assert_eq!(bounds(home.rect), bounds(drag.base.rect));
    }

    fn hidden() -> HWND {
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW,
                w!("STATIC"),
                null_mut(),
                WS_POPUP | WS_CAPTION | WS_THICKFRAME,
                95,
                80,
                560,
                465,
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
    fn temporary_edit_returns_to_last_embedded_rect_and_final_exit_restores_original() {
        // Use an invisible parent instead of ever reparenting to Explorer.
        let host = hidden();
        let hwnd = hidden();
        let status = |action| dispatch(hwnd, action, false, None, None).unwrap();
        let idle = status("embedStatus");
        assert_eq!(
            idle,
            json!({"embedded":false, "editing":false, "edge":null})
        );
        let normal = bounds(rectangle(hwnd).unwrap());
        let s = Session::attach(hwnd, false).unwrap();
        s.enter(host).unwrap();
        assert_eq!(status("embedStatus")["embedded"], true);
        assert!(!unsafe { GetPropW(hwnd, ACTIVE) }.is_null());
        assert_eq!(unsafe { GetParent(hwnd) }, host);
        assert_eq!(
            unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32 & FRAME,
            WS_CHILD
        );
        assert_ne!(
            unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_NOPARENTNOTIFY,
            0
        );
        let initial = bounds(rectangle(hwnd).unwrap());
        s.gesture("embedBegin", Some("se"), Some((50, 40))).unwrap();
        s.gesture("embedMove", None, Some((10, 5))).unwrap();
        s.gesture("embedCancel", None, None).unwrap();
        assert_eq!(bounds(rectangle(hwnd).unwrap()), initial);
        s.gesture("embedBegin", Some("se"), Some((50, 40))).unwrap();
        s.gesture("embedEnd", None, Some((0, 0))).unwrap();
        let embedded = bounds(rectangle(hwnd).unwrap());
        assert_eq!(
            status("embedEdit"),
            json!({"embedded":false, "editing":true, "edge":null})
        );
        assert!(unsafe { GetParent(hwnd) }.is_null());
        assert_eq!(bounds(rectangle(hwnd).unwrap()), normal);
        assert_ne!(unsafe { MoveWindow(hwnd, 20, 20, 510, 440, 0) }, 0);
        assert_ne!(
            unsafe {
                SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    KEEP | SWP_NOMOVE | SWP_NOSIZE,
                )
            },
            0
        );
        s.enter(host).unwrap();
        assert_eq!(
            unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST,
            0
        );
        assert_eq!(bounds(rectangle(hwnd).unwrap()), embedded);
        assert_eq!(status("embedExit"), idle);
        assert_ne!(
            unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST,
            0
        );
        assert_eq!(bounds(rectangle(hwnd).unwrap()), normal);
        assert_eq!(
            unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32 & FRAME,
            s.normal.style & FRAME
        );
        assert!(unsafe { GetPropW(hwnd, ACTIVE) }.is_null());
        assert!(lookup(hwnd).unwrap().is_none());
        assert_eq!(Rc::strong_count(&s), 1);
        unsafe {
            DestroyWindow(hwnd);
            DestroyWindow(host);
        }
    }

    #[test]
    fn cancellation_inside_set_window_pos_rolls_back_the_hwnd_and_saved_layout() {
        unsafe extern "system" fn cancel_once(
            hwnd: HWND,
            msg: u32,
            wp: WPARAM,
            lp: LPARAM,
            id: usize,
            _: usize,
        ) -> LRESULT {
            unsafe {
                if msg == WM_WINDOWPOSCHANGING {
                    RemoveWindowSubclass(hwnd, Some(cancel_once), id);
                    SendMessageW(hwnd, WM_CANCELMODE, 0, 0);
                }
                DefSubclassProc(hwnd, msg, wp, lp)
            }
        }
        let host = hidden();
        let hwnd = hidden();
        let s = Session::attach(hwnd, false).unwrap();
        s.enter(host).unwrap();
        let original = s.layout.get();
        s.gesture("embedBegin", Some("move"), Some((120, 100)))
            .unwrap();
        assert_ne!(
            unsafe { SetWindowSubclass(hwnd, Some(cancel_once), 1, 0) },
            0
        );
        // Force an actual move even on a display as small as the workbench.
        let mut next = original;
        next.rect.left += 10;
        next.rect.right += 10;
        s.place(next, false).unwrap();
        assert!(s.drag.get().is_none());
        assert_eq!(bounds(s.layout.get().rect), bounds(original.rect));
        assert_eq!(bounds(rectangle(hwnd).unwrap()), bounds(original.rect));
        assert!(s.placement.get() == Placement::Idle);
        unsafe {
            DestroyWindow(hwnd);
            DestroyWindow(host);
        }
    }

    #[test]
    fn closing_one_window_only_releases_its_own_subclass_state() {
        let a = Session::attach(hidden(), true).unwrap();
        let b = Session::attach(hidden(), false).unwrap();
        unsafe {
            DestroyWindow(a.hwnd);
        }
        assert_eq!(Rc::strong_count(&a), 1);
        assert!(Rc::ptr_eq(&b, &lookup(b.hwnd).unwrap().unwrap()));
        assert!(!unsafe { GetPropW(b.hwnd, ACTIVE) }.is_null());
        dispatch(b.hwnd, "embedExit", false, None, None).unwrap();
        assert_eq!(Rc::strong_count(&b), 1);
        unsafe {
            DestroyWindow(b.hwnd);
        }
    }
}
