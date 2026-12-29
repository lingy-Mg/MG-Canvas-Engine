//! Publish the encoded asset itself, without going through WebView2's bitmap encoder.
use std::{io::Write, os::windows::ffi::OsStrExt, path::Path, sync::Mutex};
use tempfile::TempPath;
use windows_sys::Win32::{
    Foundation::{GlobalFree, HGLOBAL, HWND},
    System::{
        DataExchange::{
            CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW,
            SetClipboardData,
        },
        Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
        Ole::CF_HDROP,
    },
};

fn format(mime: &str, bytes: &[u8]) -> Result<(&'static str, &'static str), String> {
    if bytes.is_empty() || bytes.len() > mg_canvas_desktop::project_wire::ASSET_LIMIT {
        return Err("原图为空或超过 192 MiB。".into());
    }
    // No path or extension comes from the webview.
    Ok(match mime {
        "image/png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => ("PNG", ".png"),
        "image/jpeg" if bytes.starts_with(b"\xff\xd8") => ("JFIF", ".jpg"),
        "image/gif" if bytes.starts_with(b"GIF8") => ("GIF", ".gif"),
        "image/webp" if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => {
            ("WebP", ".webp")
        }
        "image/avif" if bytes.get(4..8) == Some(b"ftyp") => ("image/avif", ".avif"),
        "image/bmp" if bytes.starts_with(b"BM") => ("image/bmp", ".bmp"),
        "image/svg+xml" if std::str::from_utf8(bytes).is_ok() => ("image/svg+xml", ".svg"),
        _ => return Err("原图格式无效。".into()),
    })
}

// DROPFILES with fWide=TRUE followed by a double-NUL terminated UTF-16 path.
fn file_list(path: &Path) -> Vec<u8> {
    let mut list = vec![0; 20];
    list[0] = 20;
    list[16] = 1;
    list.extend(
        path.as_os_str()
            .encode_wide()
            .chain([0, 0])
            .flat_map(u16::to_le_bytes),
    );
    list
}

struct Block(HGLOBAL);
impl Block {
    fn new(data: &[u8]) -> Result<Self, String> {
        // GlobalLock returns a writable buffer of at least data.len() bytes.
        unsafe {
            let block = Self(GlobalAlloc(GMEM_MOVEABLE, data.len()));
            if block.0.is_null() {
                return Err("原图剪贴板内存不足。".into());
            }
            let ptr = GlobalLock(block.0);
            if ptr.is_null() {
                return Err("无法锁定剪贴板内存。".into());
            }
            std::ptr::copy_nonoverlapping(data.as_ptr(), ptr.cast(), data.len());
            GlobalUnlock(block.0);
            Ok(block)
        }
    }
    fn publish(self, id: u32) -> bool {
        if unsafe { SetClipboardData(id, self.0) }.is_null() {
            return false;
        }
        std::mem::forget(self); // The system now owns this handle.
        true
    }
}
impl Drop for Block {
    fn drop(&mut self) {
        unsafe {
            GlobalFree(self.0);
        }
    }
}

// Keep a single temporary original for apps that only accept pasted files.
#[derive(Default)]
pub struct ImageClipboard(Mutex<Option<TempPath>>);

impl ImageClipboard {
    pub fn write(&self, owner: HWND, mime: &str, bytes: &[u8]) -> Result<(), String> {
        let (name, suffix) = format(mime, bytes)?;
        let mut previous = self.0.lock().map_err(|_| "原图剪贴板不可用。")?;
        let mut file = tempfile::Builder::new()
            .prefix("mgcanvas-")
            .suffix(suffix)
            .tempfile()
            .map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        let path = file.into_temp_path();
        let files = Block::new(&file_list(&path))?;
        let image = Block::new(bytes)?;
        let name: Vec<u16> = name.encode_utf16().chain([0]).collect();
        let id = unsafe { RegisterClipboardFormatW(name.as_ptr()) };
        if id == 0 || unsafe { OpenClipboard(owner) } == 0 {
            return Err("无法打开剪贴板，请重试。".into());
        }
        let mut published = false;
        let mut dropped = false;
        if unsafe { EmptyClipboard() } != 0 {
            published = image.publish(id);
            dropped = files.publish(CF_HDROP.into());
        }
        unsafe {
            CloseClipboard();
        }
        if dropped {
            *previous = Some(path);
        }
        if !published && !dropped {
            return Err("无法写入原图。".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn original_image_bytes_and_file_list() {
        let data = b"GIF89a\x00\x00\xff\x00";
        assert_eq!(format("image/gif", data).unwrap(), ("GIF", ".gif"));
        assert!(format("image/png", data).is_err());
        assert!(format("application/octet-stream", data).is_err());
        let block = Block::new(data).unwrap();
        unsafe {
            let ptr = GlobalLock(block.0);
            assert!(!ptr.is_null());
            assert_eq!(
                std::slice::from_raw_parts(ptr.cast::<u8>(), data.len()),
                data
            );
            GlobalUnlock(block.0);
        }
        let list = file_list(Path::new("C:\\原图.gif"));
        assert_eq!((list[0], list[16]), (20, 1));
        let units: Vec<_> = list[20..]
            .chunks_exact(2)
            .map(|s| u16::from_le_bytes([s[0], s[1]]))
            .collect();
        assert_eq!(String::from_utf16(&units).unwrap(), "C:\\原图.gif\0\0");
    }
}
