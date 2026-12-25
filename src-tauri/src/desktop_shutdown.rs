use crate::workbench::placement::{recheck_display, NormalSize};
use std::{cell::Cell, rc::Rc};
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
        MONITOR_DEFAULTTONULL,
    },
    System::Threading::GetCurrentThreadId,
    UI::{
        Shell::{DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed,
            KillTimer, SetTimer, MINMAXINFO, SIZE_RESTORED, SPI_SETWORKAREA, WM_DISPLAYCHANGE,
            WM_DPICHANGED, WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE, WM_GETMINMAXINFO, WM_NCDESTROY,
            WM_QUERYENDSESSION, WM_SETTINGCHANGE, WM_SIZE, WM_SIZING, WM_TIMER,
            WM_WINDOWPOSCHANGED,
        },
    },
};

#[derive(Clone, Copy, PartialEq)]
enum Check {
    Idle,
    Deferred,
    First,
    Verify,
    Retry,
    Running,
}

// Only touched on this HWND's UI thread. A WebView may be suspended or
// throttled while another application is active, even on a missing monitor.
struct SessionWindow {
    webview: WebviewWindow,
    moving: Cell<bool>,
    sizing: Cell<bool>,
    scale: Cell<f64>,
    normal: Cell<Option<NormalSize>>,
    check: Cell<Check>,
}

impl SessionWindow {
    fn parked(&self, hwnd: HWND) -> bool {
        self.moving.get() || unsafe { IsIconic(hwnd) != 0 || IsZoomed(hwnd) != 0 }
    }

    fn capture(&self, hwnd: HWND) {
        let mut r = RECT::default();
        if self.normal.get().is_none()
            && unsafe {
                IsIconic(hwnd) == 0 && IsZoomed(hwnd) == 0 && GetWindowRect(hwnd, &mut r) != 0
            }
            && r.right > r.left
            && r.bottom > r.top
        {
            self.normal.set(Some(NormalSize {
                width: r.right.abs_diff(r.left),
                height: r.bottom.abs_diff(r.top),
                scale: self.scale.get(),
            }));
        }
    }

    fn rescue_if_lost(&self, hwnd: HWND) {
        // Some drivers relocate the HWND late, without another display event.
        // Only intervene on a completely lost window, never a deliberate span.
        if self.check.get() == Check::Idle
            && !self.parked(hwnd)
            && unsafe {
                IsWindowVisible(hwnd) != 0
                    && MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL).is_null()
            }
        {
            self.schedule(hwnd, Check::First);
        }
    }

    fn schedule(&self, hwnd: HWND, step: Check) {
        if self.parked(hwnd) {
            self.check.set(Check::Deferred);
            return;
        }
        // Do not keep postponing the first check during a notification storm.
        if self.check.get() == Check::First {
            return;
        }
        let delay = match step {
            Check::First => 120,
            Check::Verify => 550,
            Check::Retry => 1200,
            _ => return,
        };
        let id = self as *const Self as usize;
        let armed = unsafe { SetTimer(hwnd, id, delay, None) } != 0;
        // If Windows cannot allocate a timer, leave the focus fallback available.
        self.check.set(if armed { step } else { Check::Idle });
    }

    fn resume(&self, hwnd: HWND) {
        if self.check.get() == Check::Deferred {
            self.schedule(hwnd, Check::First);
        }
    }

    fn timer(&self, hwnd: HWND) {
        let step = self.check.get();
        if !matches!(step, Check::First | Check::Verify | Check::Retry) {
            return;
        }
        // Recheck at execution time. The user may have minimized the window
        // or started dragging after the change was announced.
        if self.parked(hwnd) {
            self.check.set(Check::Deferred);
            return;
        }
        self.check.set(Check::Running);
        let result = recheck_display(self.webview.as_ref().window(), self.normal.get());
        if self.check.get() != Check::Running {
            return;
        }
        // Windows can migrate the HWND after the initial notification. Verify
        // that later rectangle too, with one bounded retry for missing screens.
        match step {
            Check::First => self.schedule(hwnd, Check::Verify),
            Check::Verify if result.is_err() => self.schedule(hwnd, Check::Retry),
            _ => self.check.set(Check::Idle),
        }
    }
}

// The subclass owns its data until WM_NCDESTROY on this thread. Do not
// return a borrowed pointer past this lookup or across a call into Tauri.
fn with_session(window: &tauri::Window, f: impl FnOnce(&SessionWindow, HWND)) {
    let Ok(hwnd) = window.hwnd() else { return };
    let mut data = 0;
    unsafe {
        if GetWindowThreadProcessId(hwnd.0, std::ptr::null_mut()) == GetCurrentThreadId()
            && GetWindowSubclass(hwnd.0, Some(session_message), 0, &mut data) != 0
        {
            f(&*(data as *const SessionWindow), hwnd.0);
        }
    }
}

pub fn display_busy(window: &tauri::Window) -> bool {
    let mut busy = false;
    with_session(window, |state, _| {
        busy = state.moving.get() || state.check.get() != Check::Idle;
    });
    busy
}

// A queued verification must respect a board placement or an exit from F11.
pub fn reset_normal_size(window: &tauri::Window) {
    with_session(window, |state, hwnd| {
        state.normal.set(None);
        state.capture(hwnd);
    });
}

pub fn watch_session_end(window: &WebviewWindow) {
    let owner = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = owner.hwnd() else { return };
        let window = Rc::into_raw(Rc::new(SessionWindow {
            scale: Cell::new(owner.scale_factor().unwrap_or(1.0)),
            webview: owner,
            moving: Cell::new(false),
            sizing: Cell::new(false),
            normal: Cell::new(None),
            check: Cell::new(Check::Idle),
        }));
        // The subclass owns the reference until its window is destroyed.
        unsafe {
            if SetWindowSubclass(hwnd.0, Some(session_message), 0, window as usize) == 0 {
                drop(Rc::from_raw(window));
            }
        }
    });
}

unsafe extern "system" fn session_message(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    subclass: usize,
    data: usize,
) -> LRESULT {
    let window = data as *const SessionWindow;
    match message {
        WM_GETMINMAXINFO if lparam != 0 => unsafe {
            // The configured minimum (400 × 420 logical) can exceed a small
            // high-DPI screen. Cap the native tracking minimum for this screen
            // only, after TAO has applied its DPI-aware constraints.
            let result = DefSubclassProc(hwnd, message, wparam, lparam);
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if GetMonitorInfoW(monitor, &mut info) != 0 {
                let area = info.rcWork;
                let min = &mut (*(lparam as *mut MINMAXINFO)).ptMinTrackSize;
                if area.right > area.left && area.bottom > area.top {
                    min.x = min.x.min(area.right - area.left);
                    min.y = min.y.min(area.bottom - area.top);
                }
            }
            return result;
        },
        WM_ENTERSIZEMOVE => unsafe { (*window).moving.set(true) },
        WM_SIZING => unsafe { (*window).sizing.set(true) },
        WM_EXITSIZEMOVE => {
            let state = unsafe { &*window };
            state.moving.set(false);
            if state.sizing.replace(false) {
                state.normal.set(None);
                state.capture(hwnd);
            }
            state.resume(hwnd);
            state.rescue_if_lost(hwnd);
        }
        WM_WINDOWPOSCHANGED => unsafe { (*window).rescue_if_lost(hwnd) },
        WM_DPICHANGED | WM_DISPLAYCHANGE | WM_SETTINGCHANGE
            if message != WM_SETTINGCHANGE || wparam == SPI_SETWORKAREA as usize =>
        {
            let state = unsafe { &*window };
            // Capture before TAO applies its DPI adjustment. Subsequent
            // notifications reuse the same size, including after a work-area cap.
            state.capture(hwnd);
            if message == WM_DPICHANGED && wparam & 0xffff != 0 {
                state.scale.set((wparam & 0xffff) as f64 / 96.0);
            }
            state.schedule(hwnd, Check::First);
        }
        WM_SIZE if wparam == SIZE_RESTORED as usize => {
            let state = unsafe { &*window };
            if state.check.get() == Check::Idle {
                // Manual resize, Windows Snap or an application placement.
                state.normal.set(None);
                state.capture(hwnd);
            }
            state.resume(hwnd);
        }
        WM_TIMER if wparam == data => unsafe {
            KillTimer(hwnd, data);
            // Repositioning dispatches nested messages. Hold a reference for
            // the duration of this check even if the window is destroyed.
            Rc::increment_strong_count(window);
            Rc::from_raw(window).timer(hwnd);
            return 0;
        },
        WM_QUERYENDSESSION => {
            let window = unsafe { (*window).webview.clone() };
            // Windows may end the process as soon as it has the reply. Queue the save
            // on the first notification and return without waiting for WebView2 or disk I/O.
            tauri::async_runtime::spawn(async move {
                let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-session-ending'))");
            });
            return 1;
        }
        WM_NCDESTROY => unsafe {
            KillTimer(hwnd, data);
            (*window).check.set(Check::Idle);
            RemoveWindowSubclass(hwnd, Some(session_message), subclass);
            drop(Rc::from_raw(window));
        },
        _ => {}
    }
    unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
}
