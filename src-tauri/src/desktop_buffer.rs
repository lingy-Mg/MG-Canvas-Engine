//! Optional WebView2 transport for the immutable resource area of a pending project.
use crate::{desktop_windows::ProjectWindow, workbench_menu::workbench_page};
use std::sync::Arc;
use tauri::{webview::PlatformWebview, Webview};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
};
use windows::core::{Interface, HSTRING};

// Larger prefixes use the chunked transport instead of one shared mapping.
const MAX_SHARED_BYTES: usize = 50 * 1024 * 1024;

fn post(view: PlatformWebview, bytes: &[u8], token: &str) -> windows::core::Result<()> {
    let metadata = HSTRING::from(serde_json::json!({"mgProject":token}).to_string());
    // SAFETY: run on the owning WebView thread. Only this closure has access to
    // the new mapping until the copy completes. Never expose a writable mapping.
    unsafe {
        let core: ICoreWebView2_17 = view.controller().CoreWebView2()?.cast()?;
        let environment: ICoreWebView2Environment12 = view.environment().cast()?;
        let buffer = environment.CreateSharedBuffer(bytes.len() as u64)?;
        let mut destination = std::ptr::null_mut();
        buffer.Buffer(&mut destination)?;
        if destination.is_null() {
            return Err(windows::core::Error::empty());
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), destination, bytes.len());
        core.PostSharedBufferToScript(
            &buffer,
            COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
            &metadata,
        )
    }
}

pub async fn post_prefix(
    webview: &Webview,
    state: Arc<ProjectWindow>,
    file_id: String,
    token: String,
) -> bool {
    if token.is_empty() || token.len() > 64 {
        return false;
    }
    let owner = webview.clone();
    let (send, recv) = tokio::sync::oneshot::channel();
    // A navigation or a cancelled open can intervene between authorization and
    // the UI callback. Do not consume the snapshot; chunked retry must still work.
    let scheduled = webview.with_webview(move |view| {
        let delivered = owner.url().is_ok_and(|url| workbench_page(&url))
            && state.files.try_lock().is_ok_and(|files| {
                let Some(pending) = files.pending.as_ref().filter(|p| p.file.id == file_id) else {
                    return false;
                };
                let Some(bytes) = pending.bytes.as_deref() else {
                    return false;
                };
                bytes.len() <= MAX_SHARED_BYTES
                    && pending.file.startup_prefix() == Some(bytes.len())
                    && post(view, bytes, &token).is_ok()
            });
        let _ = send.send(delivered);
    });
    scheduled.is_ok() && recv.await.unwrap_or(false)
}
