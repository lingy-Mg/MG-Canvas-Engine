use std::{
    ffi::OsStr,
    fs,
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::Path,
    ptr::null_mut,
};
use windows_sys::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    FILE_ATTRIBUTE_REPARSE_POINT,
};

fn wide(value: &OsStr) -> Vec<u16> {
    value.encode_wide().chain([0]).collect()
}

pub(super) fn regular_folder(path: &Path) -> bool {
    [path.parent(), Some(path)].into_iter().all(|p| {
        p.and_then(|p| fs::symlink_metadata(p).ok())
            .is_some_and(|m| m.is_dir() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0)
    })
}

pub(super) fn check_space(path: &Path, size: u64) -> Result<(), String> {
    let path = wide(path.as_os_str());
    let mut free = 0;
    if unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut free, null_mut(), null_mut()) } == 0 {
        return Err("storage".into());
    }
    if free < size {
        return Err("space".into());
    }
    Ok(())
}

// VerQueryValueW returns a pointer inside the caller-owned version block.
// Translation length is in bytes; all StringFileInfo lengths are WCHAR counts.
fn query<'a>(block: &'a [u16], field: &str, binary: bool) -> Option<&'a [u16]> {
    let key = wide(OsStr::new(field));
    let mut data = null_mut();
    let mut len = 0;
    if unsafe { VerQueryValueW(block.as_ptr().cast(), key.as_ptr(), &mut data, &mut len) } == 0 {
        return None;
    }
    let offset = (data as usize).checked_sub(block.as_ptr() as usize)?;
    let count = if binary { len / 2 } else { len };
    if offset % 2 != 0 || count == 0 {
        return None;
    }
    block.get(offset / 2..)?.get(..count as usize)
}

pub(super) fn check_product(path: &Path, version: &str) -> Result<(), String> {
    let name = wide(path.as_os_str());
    let len = unsafe { GetFileVersionInfoSizeW(name.as_ptr(), null_mut()) };
    if !(1..=1024 * 1024).contains(&len) {
        return Err("invalid".into());
    }
    let mut block = vec![0u16; len.div_ceil(2) as usize];
    if unsafe { GetFileVersionInfoW(name.as_ptr(), 0, len, block.as_mut_ptr().cast()) } == 0 {
        return Err("invalid".into());
    }
    let translation = query(&block, r"\VarFileInfo\Translation", true).ok_or("invalid")?;
    let [lang, code, ..] = translation else {
        return Err("invalid".into());
    };
    for (field, expected) in [
        ("ProductName", "图个明白 · Map It Out"),
        ("ProductVersion", version),
    ] {
        let key = format!(r"\StringFileInfo\{lang:04x}{code:04x}\{field}");
        if query(&block, &key, false) != Some(wide(OsStr::new(expected)).as_slice()) {
            return Err("invalid".into());
        }
    }
    Ok(())
}
