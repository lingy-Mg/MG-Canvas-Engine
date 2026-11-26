#[cfg(windows)]
pub mod desktop_control;

pub fn desktop_context() -> tauri::Context<tauri::Wry> {
    // Compile both binaries' embedded assets once so they cannot race on Tauri's cache files.
    tauri::generate_context!()
}
