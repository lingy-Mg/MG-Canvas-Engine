use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{WM_DISPLAYCHANGE, WM_NCDESTROY, WM_QUERYENDSESSION},
    },
};

pub fn watch_session_end(window: &WebviewWindow) {
    let owner = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = owner.hwnd() else { return };
        let window = Box::into_raw(Box::new(owner));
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
    let window = data as *mut WebviewWindow;
    match message {
        WM_DISPLAYCHANGE => {
            let window = unsafe { (*window).clone() };
            tauri::async_runtime::spawn(async move {
                let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-displays-changed'))");
            });
        }
        WM_QUERYENDSESSION => {
            let window = unsafe { (*window).clone() };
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
