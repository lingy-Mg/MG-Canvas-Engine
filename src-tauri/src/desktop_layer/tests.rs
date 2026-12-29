use super::{check, repair, unwatch, watch, CHECK};
use std::{mem::size_of, ptr::null_mut};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{HWND, POINT},
        UI::{
            Accessibility::NotifyWinEvent,
            Controls::{
                InitCommonControlsEx, ICC_LISTVIEW_CLASSES, INITCOMMONCONTROLSEX, WC_LISTVIEWW,
            },
            WindowsAndMessaging::*,
        },
    },
};

// Only children have WS_VISIBLE. The hidden root owns and destroys the
// entire test tree, even if an assertion fails. No Explorer HWND is involved.
struct View(HWND);

impl View {
    fn new() -> Self {
        assert_ne!(
            unsafe {
                InitCommonControlsEx(&INITCOMMONCONTROLSEX {
                    dwSize: size_of::<INITCOMMONCONTROLSEX>() as u32,
                    dwICC: ICC_LISTVIEW_CLASSES,
                })
            },
            0
        );
        Self(create(null_mut(), false))
    }
}

impl Drop for View {
    fn drop(&mut self) {
        unsafe {
            DestroyWindow(self.0);
        }
    }
}

fn create(parent: HWND, icons: bool) -> HWND {
    let class = if icons { WC_LISTVIEWW } else { w!("STATIC") };
    let style = if parent.is_null() {
        WS_POPUP
    } else {
        WS_CHILD | WS_VISIBLE
    };
    let hwnd = unsafe {
        CreateWindowExW(
            0,
            class,
            w!("FolderView"),
            style,
            0,
            0,
            300,
            180,
            parent,
            null_mut(),
            null_mut(),
            null_mut(),
        )
    };
    assert!(!hwnd.is_null());
    hwnd
}

fn raise(hwnd: HWND) {
    assert_ne!(
        unsafe {
            SetWindowPos(
                hwnd,
                HWND_TOP,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
            )
        },
        0
    );
}

fn order(parent: HWND, expected: &[HWND]) {
    let mut child = unsafe { GetTopWindow(parent) };
    for &want in expected {
        assert_eq!(child, want);
        child = unsafe { GetWindow(child, GW_HWNDNEXT) };
    }
    assert!(child.is_null());
}

#[test]
fn repair_preserves_sibling_order_and_only_lifts_our_covered_direct_children() {
    let view = View::new();
    let other = View::new();
    let icons = create(view.0, true);
    let [overlay, above, board, foreign, pin] = [(); 5].map(|_| create(view.0, false));
    let nested = create(foreign, false);
    let sibling = create(foreign, false);
    let elsewhere = create(other.0, false);
    let other_icons = create(other.0, true);
    raise(sibling);
    raise(other_icons);
    let original = [overlay, above, icons, board, foreign, pin];
    for hwnd in original.into_iter().rev() {
        raise(hwnd);
    }
    order(view.0, &original);
    // Registration order differs from the actual stacking order.
    let ours = [pin, nested, elsewhere, board, above];
    for _ in 0..2 {
        repair(view.0, &ours);
        order(view.0, &[overlay, above, board, pin, icons, foreign]);
        order(foreign, &[sibling, nested]);
        order(other.0, &[other_icons, elsewhere]);
    }
}

#[test]
fn a_shell_reorder_event_restores_hit_testing_without_touching_unwatched_windows() {
    let view = View::new();
    let icons = create(view.0, true);
    let board = create(view.0, false);
    let pin = create(view.0, false);
    let hit = || unsafe { ChildWindowFromPointEx(view.0, POINT { x: 40, y: 40 }, CWP_ALL) };
    raise(icons);
    // Transfer the pending initial check to the remaining registered HWND.
    watch(pin, view.0);
    watch(board, view.0);
    unwatch(pin);
    // Drain initial checks before explicitly simulating the desktop reorder.
    let mut msg = MSG::default();
    unsafe {
        while PeekMessageW(&mut msg, null_mut(), CHECK, CHECK, PM_REMOVE) != 0 {
            check(msg.hwnd);
        }
    }
    assert_eq!(hit(), board);
    raise(icons);
    assert_eq!(hit(), icons);
    unsafe {
        NotifyWinEvent(EVENT_OBJECT_REORDER, view.0, OBJID_WINDOW, 0);
        // Block on the hook's message, using a timer only as a test deadline.
        let timer = SetTimer(board, 1, 2500, None);
        assert_ne!(timer, 0);
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.hwnd == board && msg.message == CHECK {
                check(board);
                break;
            }
            if msg.hwnd == board && msg.message == WM_TIMER && msg.wParam == timer {
                break;
            }
            DispatchMessageW(&msg);
        }
        KillTimer(board, timer);
    }
    unwatch(board);
    assert_eq!(hit(), board);
    assert_eq!(unsafe { GetWindow(icons, GW_HWNDNEXT) }, pin);
}
