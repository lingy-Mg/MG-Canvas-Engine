#![cfg(windows)]

#[path = "../../src/zip_comment.rs"]
mod zip_comment;

use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    ffi::c_void,
    io::Cursor,
    ptr::null_mut,
    sync::{
        atomic::{AtomicUsize, Ordering},
        OnceLock,
    },
};
use windows::Win32::{
    Foundation::{
        CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_POINTER, E_UNEXPECTED, S_FALSE,
        S_OK,
    },
    Graphics::Gdi::{CreateDIBSection, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, HBITMAP},
    System::Com::{IClassFactory, IClassFactory_Impl, IStream, STREAM_SEEK_END},
    UI::Shell::{
        IThumbnailProvider, IThumbnailProvider_Impl,
        PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl},
        WTSAT_RGB, WTS_ALPHATYPE,
    },
};
use windows_core::{implement, IUnknown, Interface, Ref, Result, BOOL, GUID, HRESULT};

const CLASS: GUID = GUID::from_u128(0x679e50ba_16cc_4a1d_a785_2cb224f469bb);
static USERS: AtomicUsize = AtomicUsize::new(0);
struct Lease;
impl Lease {
    fn new() -> Self {
        USERS.fetch_add(1, Ordering::SeqCst);
        Self
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        USERS.fetch_sub(1, Ordering::SeqCst);
    }
}

#[implement(IClassFactory)]
struct Factory {
    _lease: Lease,
}

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(
        &self,
        outer: Ref<IUnknown>,
        iid: *const GUID,
        out: *mut *mut c_void,
    ) -> Result<()> {
        if iid.is_null() || out.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *out = null_mut() };
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let provider: IInitializeWithStream = Provider {
            image: OnceLock::new(),
            _lease: Lease::new(),
        }
        .into();
        unsafe { provider.query(iid, out).ok() }
    }
    fn LockServer(&self, lock: BOOL) -> Result<()> {
        if lock.as_bool() {
            USERS.fetch_add(1, Ordering::SeqCst);
        } else {
            USERS.fetch_sub(1, Ordering::SeqCst);
        }
        Ok(())
    }
}

#[no_mangle]
unsafe extern "system" fn DllGetClassObject(
    class: *const GUID,
    iid: *const GUID,
    out: *mut *mut c_void,
) -> HRESULT {
    if class.is_null() || iid.is_null() || out.is_null() {
        return E_POINTER;
    }
    *out = null_mut();
    if *class != CLASS {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory {
        _lease: Lease::new(),
    }
    .into();
    factory.query(iid, out)
}

#[no_mangle]
extern "system" fn DllCanUnloadNow() -> HRESULT {
    if USERS.load(Ordering::SeqCst) == 0 {
        S_OK
    } else {
        S_FALSE
    }
}

#[implement(IInitializeWithStream, IThumbnailProvider)]
struct Provider {
    image: OnceLock<Vec<u8>>,
    _lease: Lease,
}

impl IInitializeWithStream_Impl for Provider_Impl {
    fn Initialize(&self, stream: Ref<IStream>, _mode: u32) -> Result<()> {
        let stream = stream.ok()?;
        let mut len = 0u64;
        let mut read = 0;
        // The surrogate supplies an IStream. No filesystem or WebView access is needed.
        unsafe { stream.Seek(0, STREAM_SEEK_END, Some(&mut len))? };
        let size = len.min(zip_comment::WINDOW as u64) as u32;
        let mut bytes = vec![0u8; size as usize];
        unsafe {
            stream.Seek(-(size as i64), STREAM_SEEK_END, None)?;
            stream
                .Read(bytes.as_mut_ptr().cast(), size, Some(&mut read))
                .ok()?;
        }
        if read != size {
            return Err(E_FAIL.into());
        }
        let start = zip_comment::end_record(&bytes).ok_or(E_FAIL)?;
        let encoded = bytes[start + 22..]
            .strip_prefix(zip_comment::PREFIX)
            .ok_or(E_FAIL)?;
        let png = STANDARD.decode(encoded).map_err(|_| E_FAIL)?;
        self.image.set(png).map_err(|_| E_UNEXPECTED.into())
    }
}

fn bitmap(bytes: &[u8], side: u32) -> Option<HBITMAP> {
    if side == 0 {
        return None;
    }
    let mut decoder =
        png::Decoder::new_with_limits(Cursor::new(bytes), png::Limits { bytes: 1024 * 1024 });
    decoder.set_ignore_text_chunk(true);
    let mut image = decoder.read_info().ok()?;
    let info = image.info();
    let (w, h) = (info.width, info.height);
    if w == 0
        || h == 0
        || w > 256
        || h > 256
        || info.bit_depth != png::BitDepth::Eight
        || !matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba)
        || info.animation_control.is_some()
    {
        return None;
    }
    let mut pixels = vec![0; image.output_buffer_size()?];
    let frame = image.next_frame(&mut pixels).ok()?;
    let stride = frame.color_type.samples();
    let longest = w.max(h);
    let scale = |n: u32| (n * side.min(longest) / longest).max(1);
    let (width, height) = (scale(w), scale(h));
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32),
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits = null_mut();
    let handle =
        unsafe { CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0) }.ok()?;
    // A top-down opaque 32-bit DIB has no padding between rows.
    let dst =
        unsafe { std::slice::from_raw_parts_mut(bits.cast::<u8>(), (width * height * 4) as usize) };
    for y in 0..height {
        for x in 0..width {
            let i = ((y * h / height) * w + x * w / width) as usize * stride;
            let j = ((y * width + x) * 4) as usize;
            dst[j..j + 4].copy_from_slice(&[pixels[i + 2], pixels[i + 1], pixels[i], 255]);
        }
    }
    Some(handle)
}

impl IThumbnailProvider_Impl for Provider_Impl {
    fn GetThumbnail(&self, side: u32, out: *mut HBITMAP, alpha: *mut WTS_ALPHATYPE) -> Result<()> {
        if out.is_null() || alpha.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe {
            *out = HBITMAP::default();
        }
        let handle = bitmap(self.image.get().ok_or(E_FAIL)?, side).ok_or(E_FAIL)?;
        unsafe {
            *out = handle;
            *alpha = WTSAT_RGB;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::{Graphics::Gdi::DeleteObject, UI::Shell::SHCreateMemStream};

    #[test]
    fn shell_factory_stream_and_bitmap() {
        unsafe {
            let mut ptr = null_mut();
            DllGetClassObject(&CLASS, &IClassFactory::IID, &mut ptr)
                .ok()
                .unwrap();
            let factory = IClassFactory::from_raw(ptr);
            let init: IInitializeWithStream = factory.CreateInstance(None).unwrap();
            let provider: IThumbnailProvider = init.cast().unwrap();
            let mut data = vec![0; 85000];
            let mut end = [0; 22];
            end[..4].copy_from_slice(b"PK\x05\x06");
            let png = STANDARD.encode(include_bytes!("../../../app/brand-icon.png"));
            let comment = [zip_comment::PREFIX, png.as_bytes()].concat();
            end[20..].copy_from_slice(&(comment.len() as u16).to_le_bytes());
            data.extend(end);
            data.extend(comment);
            let stream = SHCreateMemStream(Some(&data)).unwrap();
            init.Initialize(&stream, 0).unwrap();
            assert!(init.Initialize(&stream, 0).is_err());
            let mut handle = HBITMAP::default();
            let mut alpha = WTS_ALPHATYPE::default();
            provider.GetThumbnail(96, &mut handle, &mut alpha).unwrap();
            assert_eq!(alpha, WTSAT_RGB);
            assert!(DeleteObject(handle.into()).as_bool());
            assert_eq!(DllCanUnloadNow(), S_FALSE);
        }
        assert_eq!(DllCanUnloadNow(), S_OK);
        assert!(bitmap(b"invalid", 256).is_none());
    }
}
