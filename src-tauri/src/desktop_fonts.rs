use std::{collections::BTreeSet, ptr::null_mut};
use windows_sys::Win32::Graphics::Gdi::{
    EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, TEXTMETRICW,
};

unsafe extern "system" fn collect(
    font: *const LOGFONTW,
    _: *const TEXTMETRICW,
    _: u32,
    data: isize,
) -> i32 {
    // GDI invokes this callback synchronously with a LOGFONTW prefix.
    let face = unsafe { &(*font).lfFaceName };
    let end = face.iter().position(|&c| c == 0).unwrap_or(face.len());
    if let Ok(name) = String::from_utf16(&face[..end]) {
        if !name.is_empty() && !name.starts_with('@') {
            unsafe { &mut *(data as *mut BTreeSet<String>) }.insert(name);
        }
    }
    1
}

pub fn families() -> Result<Vec<String>, String> {
    let mut names = BTreeSet::<String>::new();
    let filter = LOGFONTW {
        lfCharSet: DEFAULT_CHARSET,
        ..Default::default()
    };
    // No file paths or font data leave the native layer.
    unsafe {
        let dc = GetDC(null_mut());
        if dc.is_null() {
            return Err("无法读取系统字体".to_owned());
        }
        EnumFontFamiliesExW(dc, &filter, Some(collect), &mut names as *mut _ as isize, 0);
        ReleaseDC(null_mut(), dc);
    }
    Ok(names.into_iter().collect())
}

#[test]
fn installed_families_are_unique_and_horizontal() {
    let names = families().unwrap();
    assert!(!names.is_empty());
    assert!(names.windows(2).all(|pair| pair[0] < pair[1]));
    assert!(names.iter().all(|s| !s.is_empty() && !s.starts_with('@')));
}
