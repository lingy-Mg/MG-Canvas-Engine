#[cfg(target_os = "android")]
mod android_files;
#[cfg(target_os = "android")]
mod software_update;
#[cfg(target_os = "android")]
mod collaboration;
#[cfg(any(windows, target_os = "macos"))]
pub mod project_wire;
#[cfg(windows)]
pub mod desktop_control;
#[cfg(windows)]
pub mod handwriting;
#[cfg(any(windows, target_os = "macos"))]
pub mod project_history;
#[cfg(windows)]
pub mod project_tail;
#[cfg(windows)]
mod zip_comment;

/// A fixed, sandboxed frame. No request path can read files or invoke a command.
/// A srcdoc frame would inherit the workbench's restrictive script and base policies.
pub fn with_web_pages<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_uri_scheme_protocol("mgweb", |_, _| {
        tauri::http::Response::builder()
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Cache-Control", "no-store")
            .header(
                "Content-Security-Policy",
                "sandbox allow-scripts; default-src 'none'; base-uri https://web.invalid; \
                 script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data:; \
                 img-src data: blob:; media-src data: blob:; connect-src data: blob:; \
                 font-src data:; form-action 'none'",
            )
            .body(include_bytes!("web-frame.html").as_slice())
            .expect("static web frame response")
    })
}

/// Only web addresses are allowed to reach the OS URL handler, even for direct IPC calls.
pub fn sticky_link_url(raw: &str) -> Result<tauri::Url, &'static str> {
    const INVALID: &str = "便签链接必须是有效的 HTTP 或 HTTPS 网址。";
    let rest = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))
        .ok_or(INVALID)?;
    if raw.len() > 8192
        || rest.starts_with(['/', '?', '#'])
        || raw.contains('\\')
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(INVALID);
    }
    let url = tauri::Url::parse(raw).map_err(|_| INVALID)?;
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.as_str().len() > 8192
    {
        return Err(INVALID);
    }
    Ok(url)
}

#[test]
fn sticky_link_only_accepts_web_addresses() {
    assert_eq!(
        sticky_link_url("https://example.org/a?b=1#c")
            .unwrap()
            .as_str(),
        "https://example.org/a?b=1#c"
    );
    assert!(sticky_link_url("http://localhost:8080/").is_ok());
    for bad in [
        "file:///C:/a",
        "javascript:alert(1)",
        "data:text/plain,hi",
        "mailto:a@b.c",
        "https://",
        "https:///bad",
        "http://a@b/",
        "https://a:bad/",
        "https://a\\b",
        "https://a/\0",
        "https://a/\n",
        " https://a",
        "https://a/ b",
    ] {
        assert!(sticky_link_url(bad).is_err(), "{bad:?}");
    }
    assert!(sticky_link_url(&format!("https://a/{}", "a".repeat(8192))).is_err());
}

// Cargo builds the library and its unit-test harness in parallel. Generate the
// workbench assets only in the library so neither reads a half-written Tauri cache.
#[cfg(not(all(windows, test)))]
pub fn desktop_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn desktop_share(
    sharing: tauri::State<'_, collaboration::Sharing>,
    plugin: tauri::State<'_, tauri::plugin::PluginHandle<tauri::Wry>>,
    action: collaboration::Action,
) -> Result<serde_json::Value, String> {
    use collaboration::{Action, Invite};
    let action = match action {
        // Android has a single workbench. Previewing a link must not start a connection.
        Action::Open { link } => {
            sharing.invite(Invite::parse(&link)?);
            Action::Pending
        }
        Action::Host {
            local_only: true, ..
        } => {
            return Err("安卓不支持本机多窗口共享。".into());
        }
        Action::Host { .. } | Action::Join { .. } => {
            let permission: serde_json::Value = plugin
                .run_mobile_plugin_async("localNetwork", serde_json::json!({}))
                .await
                .map_err(|_| "LOCAL_NETWORK_PERMISSION")?;
            if permission["granted"] != true {
                return Err("LOCAL_NETWORK_PERMISSION".into());
            }
            action
        }
        other => other,
    };
    sharing.handle(action).await
}

#[cfg(target_os = "android")]
#[tauri::mobile_entry_point]
pub fn run_android() {
    with_web_pages(tauri::Builder::default())
        .plugin(android_files::plugin())
        .manage(software_update::Updates::default())
        .manage(collaboration::Sharing::default())
        .on_page_load(|webview, payload| {
            use tauri::Manager;
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                webview.state::<software_update::Updates>()
                    .release_prompt(webview.app_handle(), webview.label());
                webview.state::<collaboration::Sharing>().reset();
            }
        })
        .invoke_handler(tauri::generate_handler![
            desktop_share,
            software_update::desktop_software_update,
            android_files::android_export,
            android_files::android_document,
            android_files::android_clipboard,
            android_files::open_sticky_link
        ])
        .run(desktop_context())
        .expect("工作台启动失败。 / Could not start Map It Out.");
}
