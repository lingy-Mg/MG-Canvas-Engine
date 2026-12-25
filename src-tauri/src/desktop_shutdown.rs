use std::cell::Cell;
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            IsIconic, IsZoomed, SIZE_RESTORED, SPI_SETWORKAREA, WM_DISPLAYCHANGE, WM_NCDESTROY,
            WM_QUERYENDSESSION, WM_SETTINGCHANGE, WM_SIZE,
        },
    },
};

// This state belongs to the HWND and is used only on its owning UI thread.
struct SessionWindow {
    webview: WebviewWindow,
    recheck_on_restore: Cell<bool>,
}

impl SessionWindow {
    fn notify_displays_changed(&self) {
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
            recheck_on_restore: Cell::new(false),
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
        WM_DISPLAYCHANGE | WM_SETTINGCHANGE
            if message == WM_DISPLAYCHANGE || wparam == SPI_SETWORKAREA as usize =>
        {
            // Windows still owns the minimized or maximized rectangle. Recheck
            // the normal window only when it actually returns, without raising it.
            let state = unsafe { &*window };
            let deferred = unsafe { IsIconic(hwnd) != 0 || IsZoomed(hwnd) != 0 };
            state.recheck_on_restore.set(deferred);
            if !deferred {
                state.notify_displays_changed();
            }
        }
        WM_SIZE if wparam == SIZE_RESTORED as usize => {
            let state = unsafe { &*window };
            if state.recheck_on_restore.replace(false) {
                state.notify_displays_changed();
            }
        }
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
