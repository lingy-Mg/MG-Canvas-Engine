//! Windows supplies the TLS and proxy stack. The isolated CLI only reads cache.
use mg_canvas_desktop::handwriting::Font;
use std::{
    ffi::c_void,
    io,
    ops::Range,
    ptr::{null, null_mut},
    thread,
};
use windows_sys::{core::w, Win32::Networking::WinHttp::*};

struct Handle(*mut c_void);

impl Handle {
    fn new(handle: *mut c_void) -> io::Result<Self> {
        if handle.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Self(handle))
        }
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            WinHttpCloseHandle(self.0);
        }
    }
}

fn check(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub(crate) struct Request {
    // Drop the request before the connection and session.
    handle: Handle,
    _connection: Handle,
    _session: Handle,
    pub(crate) status: u32,
}

impl Request {
    pub(crate) fn get(host: &str, path: &str, range: Option<&Range<usize>>) -> io::Result<Self> {
        let host: Vec<u16> = host.encode_utf16().chain([0]).collect();
        let path: Vec<u16> = path.encode_utf16().chain([0]).collect();
        let headers: Vec<u16> = range
            .map(|r| format!("Range: bytes={}-{}\r\n", r.start, r.end - 1))
            .unwrap_or_default()
            .encode_utf16()
            .collect();
        // Synchronous WinHTTP calls only borrow buffers during each call.
        unsafe {
            let session = Handle::new(WinHttpOpen(
                w!("Map-It-Out"),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                null(),
                null(),
                0,
            ))?;
            check(WinHttpSetTimeouts(session.0, 5000, 10000, 8000, 15000))?;
            let connection = Handle::new(WinHttpConnect(session.0, host.as_ptr(), 443, 0))?;
            let handle = Handle::new(WinHttpOpenRequest(
                connection.0,
                w!("GET"),
                path.as_ptr(),
                null(),
                null(),
                null(),
                WINHTTP_FLAG_SECURE,
            ))?;
            let disabled = WINHTTP_DISABLE_COOKIES
                | WINHTTP_DISABLE_AUTHENTICATION
                | WINHTTP_DISABLE_REDIRECTS;
            check(WinHttpSetOption(
                handle.0,
                WINHTTP_OPTION_DISABLE_FEATURE,
                (&disabled as *const u32).cast(),
                4,
            ))?;
            check(WinHttpSendRequest(
                handle.0,
                if headers.is_empty() {
                    null()
                } else {
                    headers.as_ptr()
                },
                headers.len() as u32,
                null(),
                0,
                0,
                0,
            ))?;
            check(WinHttpReceiveResponse(handle.0, null_mut()))?;
            let mut status = 0u32;
            let mut size = 4;
            check(WinHttpQueryHeaders(
                handle.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                (&mut status as *mut u32).cast(),
                &mut size,
                null_mut(),
            ))?;
            Ok(Self {
                handle,
                _connection: connection,
                _session: session,
                status,
            })
        }
    }

    pub(crate) fn header(&self, key: u32) -> io::Result<String> {
        let mut buf = [0u16; 4096];
        let mut size = std::mem::size_of_val(&buf) as u32;
        unsafe {
            check(WinHttpQueryHeaders(
                self.handle.0,
                key,
                null(),
                buf.as_mut_ptr().cast(),
                &mut size,
                null_mut(),
            ))?;
        }
        String::from_utf16(&buf[..size as usize / 2]).map_err(io::Error::other)
    }

    fn body(mut self, len: usize) -> io::Result<Vec<u8>> {
        use io::Read;
        // One extra byte detects oversized replies, even without Content-Length.
        let mut data = vec![0u8; len + 1];
        let mut offset = 0;
        while offset < data.len() {
            let read = self.read(&mut data[offset..])?;
            if read == 0 {
                break;
            }
            offset += read;
        }
        if offset != len {
            return Err(io::Error::other("Unexpected font length"));
        }
        data.truncate(len);
        Ok(data)
    }
}

impl io::Read for Request {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let mut read = 0;
        unsafe {
            check(WinHttpReadData(
                self.handle.0,
                buffer.as_mut_ptr().cast(),
                u32::try_from(buffer.len()).unwrap_or(u32::MAX),
                &mut read,
            ))?;
        }
        Ok(read as usize)
    }
}

fn asset(path: &str, size: usize, range: Option<Range<usize>>) -> io::Result<Vec<u8>> {
    let req = Request::get(
        "release-assets.githubusercontent.com",
        path,
        range.as_ref(),
    )?;
    match (req.status, range) {
        (200, None) => req.body(size),
        (200, Some(r)) if r.start == 0 => req.body(size),
        (200, Some(_)) => Err(io::ErrorKind::Unsupported.into()),
        (206, Some(r))
            if req.header(WINHTTP_QUERY_CONTENT_RANGE)?
                == format!("bytes {}-{}/{}", r.start, r.end - 1, size) =>
        {
            req.body(r.len())
        }
        (status, _) => Err(io::Error::other(format!(
            "Unexpected GitHub response {status}"
        ))),
    }
}

// One GitHub release request per missing file. Only split the temporary CDN
// URL, so workers do not each visit the release counter.
pub fn fetch(font: &Font) -> io::Result<Vec<u8>> {
    download(font, true)
}

fn download(font: &Font, parallel: bool) -> io::Result<Vec<u8>> {
    let url = format!(
        "/lingy-Mg/MG-Canvas-Engine/releases/download/handwriting-v1/{}.woff2",
        font.name
    );
    let req = Request::get("github.com", &url, None)?;
    if req.status == 200 {
        return req.body(font.size);
    }
    if !matches!(req.status, 302 | 307) {
        return Err(io::Error::other(format!("GitHub HTTP {}", req.status)));
    }
    let location = req.header(WINHTTP_QUERY_LOCATION)?;
    let path = location
        .strip_prefix("https://release-assets.githubusercontent.com")
        .filter(|p| p.starts_with('/') && !p.contains(['\r', '\n', '\0']))
        .ok_or_else(|| io::Error::other("Unexpected asset host"))?;
    drop(req);
    let get = |range| asset(path, font.size, range);
    if parallel && font.size >= 1024 * 1024 {
        match parts(font.size, &get) {
            Ok(data) => return Ok(data),
            Err(_error) => {
                #[cfg(test)]
                eprintln!("{} full fallback: {_error}", font.name);
            }
        }
    }
    get(None)
}

fn parts(
    size: usize,
    get: &(impl Fn(Option<Range<usize>>) -> io::Result<Vec<u8>> + Sync),
) -> io::Result<Vec<u8>> {
    thread::scope(|scope| {
        let mut workers = Vec::new();
        for i in 0..4 {
            let range = size * i / 4..size * (i + 1) / 4;
            workers.push(thread::Builder::new().spawn_scoped(scope, move || {
                let result = get(Some(range.clone()));
                match result {
                    Err(e) if e.kind() != io::ErrorKind::Unsupported => get(Some(range)),
                    other => other,
                }
            })?);
        }
        let mut bytes = Vec::with_capacity(size);
        for worker in workers {
            let part = worker
                .join()
                .map_err(|_| io::Error::other("Font worker failed"))??;
            if bytes.is_empty() && part.len() == size {
                return Ok(part);
            }
            bytes.extend(part);
        }
        Ok(bytes)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn joins_in_offset_order_and_retries_only_a_failed_part() {
        let calls = AtomicUsize::new(0);
        let failed = AtomicUsize::new(0);
        let bytes = parts(101, &|range| {
            let range = range.unwrap();
            calls.fetch_add(1, Ordering::Relaxed);
            if range.start == 25 && failed.fetch_add(1, Ordering::Relaxed) == 0 {
                return Err(io::ErrorKind::TimedOut.into());
            }
            Ok(range.map(|n| n as u8).collect())
        })
        .unwrap();
        assert_eq!(bytes, (0..101).collect::<Vec<u8>>());
        assert_eq!(calls.into_inner(), 5);
        let full = parts(101, &|r| {
            if r.unwrap().start == 0 {
                Ok(bytes.clone())
            } else {
                Err(io::ErrorKind::Unsupported.into())
            }
        })
        .unwrap();
        assert_eq!(bytes, full);
    }

    #[test]
    #[ignore = "downloads pinned release assets from GitHub"]
    fn github_subsets() {
        for font in &mg_canvas_desktop::handwriting::FONTS {
            for parallel in [false, true] {
                if !parallel && font.size < 1024 * 1024 {
                    continue;
                }
                let dir = tempfile::tempdir().unwrap();
                let start = std::time::Instant::now();
                font.ensure(dir.path(), |f| download(f, parallel)).unwrap();
                eprintln!("{} parallel={} {:?}", font.name, parallel, start.elapsed());
            }
        }
    }
}
