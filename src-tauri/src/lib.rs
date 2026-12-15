#[cfg(target_os = "android")]
mod android_files;
#[cfg(windows)]
pub mod desktop_control;
#[cfg(windows)]
pub mod project_tail;
#[cfg(windows)]
mod zip_comment;

pub fn desktop_context() -> tauri::Context<tauri::Wry> {
    // Compile both binaries' embedded assets once so they cannot race on Tauri's cache files.
    tauri::generate_context!()
}

#[cfg(target_os = "android")]
#[tauri::mobile_entry_point]
pub fn run_android() {
    tauri::Builder::default()
        .plugin(android_files::plugin())
        .invoke_handler(tauri::generate_handler![
            android_files::android_export,
            android_files::android_clipboard
        ])
        .run(desktop_context())
        .expect("工作台启动失败。 / Could not start Map It Out.");
}
