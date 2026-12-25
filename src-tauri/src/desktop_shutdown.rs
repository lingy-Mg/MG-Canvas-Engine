use std::cell::Cell;
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            IsIconic, IsZoomed, MINMAXINFO, SIZE_RESTORED, SPI_SETWORKAREA, WM_DISPLAYCHANGE,
            WM_DPICHANGED, WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE, WM_GETMINMAXINFO, WM_NCDESTROY,
            WM_QUERYENDSESSION, WM_SETTINGCHANGE, WM_SIZE,
        },
    },
};

// This state belongs to the HWND and is used only on its owning UI thread.
struct SessionWindow {
    webview: WebviewWindow,
    moving: Cell<bool>,
    recheck: Cell<bool>,
}

impl SessionWindow {
    fn recheck_when_ready(&self, hwnd: HWND) {
        // Let Windows finish interactive moves and keep minimized/maximized
        // windows parked until the user restores them.
        if !self.recheck.get()
            || self.moving.get()
            || unsafe { IsIconic(hwnd) != 0 || IsZoomed(hwnd) != 0 }
        {
            return;
        }
        self.recheck.set(false);
        let window = self.webview.clone();
        tauri::async_runtime::spawn(async move {
            let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-displays-changed'))");
        });
    }
}

pub fn watch_session_end(window: &WebviewWindow) {
    let owner = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = owner.hwnd() else { return };
        let window = Box::into_raw(Box::new(SessionWindow {
            webview: owner,
            moving: Cell::new(false),
            recheck: Cell::new(false),
        }));
        // The subclass owns the reference until its window is destroyed.
        unsafe {
            if SetWindowSubclass(hwnd.0, Some(session_message), 0, window as usize) == 0 {
                drop(Box::from_raw(window));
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
    let window = data as *mut SessionWindow;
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
        WM_EXITSIZEMOVE => {
            let state = unsafe { &*window };
            state.moving.set(false);
            state.recheck_when_ready(hwnd);
        }
        WM_DPICHANGED | WM_DISPLAYCHANGE | WM_SETTINGCHANGE
            if message != WM_SETTINGCHANGE || wparam == SPI_SETWORKAREA as usize =>
        {
            let state = unsafe { &*window };
            state.recheck.set(true);
            state.recheck_when_ready(hwnd);
        }
        WM_SIZE if wparam == SIZE_RESTORED as usize => unsafe {
            (*window).recheck_when_ready(hwnd);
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
            RemoveWindowSubclass(hwnd, Some(session_message), subclass);
            drop(Box::from_raw(window));
        },
        _ => {}
    }
    unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
}
