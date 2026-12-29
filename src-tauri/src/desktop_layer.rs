//! Explorer can raise the desktop icon list without notifying its siblings.
//! Watch the desktop host once per GUI thread, shared by pins and editors.
use std::{cell::RefCell, ptr::null_mut};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::HWND,
        System::Threading::GetCurrentThreadId,
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
};

pub const CHECK: u32 = WM_APP + 0x4D4;

struct Layer {
    view: HWND,
    root: HWND,
    windows: Vec<HWND>,
    pending: HWND,
    hooks: [HWINEVENTHOOK; 2],
}

thread_local! {
    static LAYERS: RefCell<Vec<Layer>> = const { RefCell::new(Vec::new()) };
}

impl Layer {
    fn request(&mut self) {
        if self.pending.is_null() {
            for &hwnd in &self.windows {
                if unsafe { PostMessageW(hwnd, CHECK, 0, 0) } != 0 {
                    self.pending = hwnd;
                    break;
                }
            }
        }
    }
}

impl Drop for Layer {
    fn drop(&mut self) {
        for hook in self.hooks {
            if !hook.is_null() {
                unsafe { UnhookWinEvent(hook) };
            }
        }
    }
}

// Out-of-context WinEvents run on the registering UI thread. Only queue
// work here: SetWindowPos itself can dispatch nested window messages.
unsafe extern "system" fn changed(
    _: HWINEVENTHOOK,
    _: u32,
    hwnd: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    if hwnd.is_null() {
        return;
    }
    let parent = unsafe { GetParent(hwnd) };
    let _ = LAYERS.try_with(|layers| {
        if let Ok(mut layers) = layers.try_borrow_mut() {
            for layer in layers.iter_mut() {
                if hwnd == layer.view || hwnd == layer.root || parent == layer.view {
                    layer.request();
                }
            }
        }
    });
}

pub fn watch(hwnd: HWND, view: HWND) {
    let mut pid = 0;
    if view.is_null() || unsafe { GetWindowThreadProcessId(view, &mut pid) } == 0 || pid == 0 {
        return;
    }
    LAYERS.with(|layers| {
        let mut layers = layers.borrow_mut();
        if let Some(layer) = layers.iter_mut().find(|layer| layer.view == view) {
            if !layer.windows.contains(&hwnd) {
                layer.windows.push(hwnd);
            }
            layer.request();
            return;
        }
        let hook = |first, last| unsafe {
            SetWinEventHook(
                first,
                last,
                null_mut(),
                Some(changed),
                pid,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        let mut layer = Layer {
            view,
            root: unsafe { GetAncestor(view, GA_ROOT) },
            windows: vec![hwnd],
            pending: null_mut(),
            hooks: [
                hook(EVENT_OBJECT_SHOW, EVENT_OBJECT_FOCUS),
                hook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
            ],
        };
        layer.request();
        layers.push(layer);
    });
}

pub fn unwatch(hwnd: HWND) {
    let removed = LAYERS.with(|layers| {
        let mut layers = layers.borrow_mut();
        let index = layers.iter().position(|l| l.windows.contains(&hwnd))?;
        let layer = &mut layers[index];
        layer.windows.retain(|&h| h != hwnd);
        if layer.windows.is_empty() {
            return Some(layers.swap_remove(index));
        }
        if layer.pending == hwnd {
            layer.pending = null_mut();
            layer.request();
        }
        None
    });
    drop(removed);
}

pub fn schedule(hwnd: HWND) {
    LAYERS.with(|layers| {
        if let Some(layer) = layers
            .borrow_mut()
            .iter_mut()
            .find(|l| l.windows.contains(&hwnd))
        {
            layer.request();
        }
    });
}

pub fn check(hwnd: HWND) {
    let snapshot = LAYERS.with(|layers| {
        let mut layers = layers.borrow_mut();
        let layer = layers.iter_mut().find(|l| l.pending == hwnd)?;
        layer.pending = null_mut();
        Some((layer.view, layer.windows.clone()))
    });
    if let Some((view, windows)) = snapshot {
        repair(view, &windows);
    }
}

fn repair(view: HWND, windows: &[HWND]) {
    unsafe {
        let icons = FindWindowExW(view, null_mut(), w!("SysListView32"), null_mut());
        if icons.is_null() {
            return;
        }
        // Only move our children below the list. Insert immediately above
        // the list in existing order, leaving higher siblings undisturbed.
        let mut after = GetWindow(icons, GW_HWNDPREV);
        let mut child = GetWindow(icons, GW_HWNDNEXT);
        while !child.is_null() {
            let next = GetWindow(child, GW_HWNDNEXT);
            if windows.contains(&child)
                && GetWindowThreadProcessId(child, null_mut()) == GetCurrentThreadId()
                && GetParent(child) == view
                && GetWindowLongW(child, GWL_STYLE) as u32 & WS_CHILD != 0
                && SetWindowPos(
                    child,
                    after,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                ) != 0
            {
                after = child;
            }
            child = next;
        }
    }
}

#[cfg(test)]
mod tests;
