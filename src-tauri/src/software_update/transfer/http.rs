//! Synchronous worker only. Shared WinHTTP transport disables automatic
//! redirects, cookies and credentials; explicitly pin every next hop.
use super::{version, RELEASES};
#[cfg(windows)]
use crate::font_download::Request;
use std::{
    io::Read,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
#[cfg(windows)]
use windows_sys::Win32::Networking::WinHttp::WINHTTP_QUERY_LOCATION;

const REPO: &str = "github.com";
const ASSETS: &str = "release-assets.githubusercontent.com";

fn redirect(location: &str, allow_tag: bool) -> Result<(&'static str, &str), String> {
    if !location.bytes().all(|c| c.is_ascii_graphic()) || location.contains(['\\', '#']) {
        return Err("invalid".into());
    }
    if let Some(path) = location.strip_prefix("https://release-assets.githubusercontent.com") {
        if path.starts_with("/github-production-release-asset/") {
            return Ok((ASSETS, path));
        }
    }
    if allow_tag {
        let path = location
            .strip_prefix("https://github.com")
            .unwrap_or(location);
        if let Some(tag) = path
            .strip_prefix(RELEASES)
            .and_then(|s| s.strip_prefix("/download/v"))
            .and_then(|s| s.strip_suffix("/latest.json"))
        {
            version(tag)?;
            return Ok((REPO, path));
        }
    }
    Err("invalid".into())
}

fn active(cancel: &AtomicBool, until: Instant) -> Result<(), String> {
    if cancel.load(Ordering::Acquire) {
        return Err("cancelled".into());
    }
    if Instant::now() >= until {
        return Err("network".into());
    }
    Ok(())
}

fn stream(
    mut reader: impl Read,
    cancel: &AtomicBool,
    max: u64,
    until: Instant,
    mut consume: impl FnMut(&[u8]) -> Result<(), String>,
) -> Result<(), String> {
    let mut size = 0;
    let mut buf = [0; 64 * 1024];
    loop {
        active(cancel, until)?;
        let count = reader.read(&mut buf).map_err(|_| "network")?;
        active(cancel, until)?;
        if count == 0 {
            return Ok(());
        }
        size += count as u64;
        if size > max {
            return Err("invalid".into());
        }
        consume(&buf[..count])?;
    }
}

#[cfg(windows)]
pub(super) fn fetch(
    mut path: String,
    cancel: &AtomicBool,
    max: u64,
    timeout: Duration,
    consume: impl FnMut(&[u8]) -> Result<(), String>,
) -> Result<(), String> {
    let until = Instant::now() + timeout;
    let mut host = REPO;
    for _ in 0..3 {
        active(cancel, until)?;
        let request = Request::get(host, &path, None).map_err(|_| "network")?;
        match request.status {
            200 => return stream(request, cancel, max, until, consume),
            404 => return Err("unavailable".into()),
            301 | 302 | 303 | 307 | 308 if host == REPO => {
                let location = request
                    .header(WINHTTP_QUERY_LOCATION)
                    .map_err(|_| "invalid")?;
                let (next, route) =
                    redirect(&location, path.ends_with("/latest/download/latest.json"))?;
                host = next;
                path = route.to_owned();
            }
            _ => return Err("network".into()),
        }
    }
    Err("invalid".into())
}

#[cfg(not(windows))]
pub(super) fn fetch(
    mut path: String,
    cancel: &AtomicBool,
    max: u64,
    timeout: Duration,
    consume: impl FnMut(&[u8]) -> Result<(), String>,
) -> Result<(), String> {
    let until = Instant::now() + timeout;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(timeout))
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(15)))
        .build()
        .into();
    let mut host = REPO;
    for _ in 0..3 {
        active(cancel, until)?;
        let response = agent
            .get(format!("https://{host}{path}"))
            .call()
            .map_err(|_| "network")?;
        match response.status().as_u16() {
            200 => {
                return stream(
                    response.into_body().into_reader(),
                    cancel,
                    max,
                    until,
                    consume,
                )
            }
            404 => return Err("unavailable".into()),
            301 | 302 | 303 | 307 | 308 if host == REPO => {
                let location = response
                    .headers()
                    .get("location")
                    .and_then(|h| h.to_str().ok())
                    .ok_or("invalid")?;
                let (next, route) =
                    redirect(location, path.ends_with("/latest/download/latest.json"))?;
                host = next;
                path = route.to_owned();
            }
            _ => return Err("network".into()),
        }
    }
    Err("invalid".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redirects_cannot_change_release_or_origin() {
        let release = format!("https://github.com{RELEASES}/download/v1.2.3/latest.json");
        assert_eq!(redirect(&release, true).unwrap().0, REPO);
        assert!(redirect(&release, false).is_err());
        let cdn = "https://release-assets.githubusercontent.com/github-production-release-asset/123/file?token=abc";
        assert_eq!(redirect(cdn, false).unwrap().0, ASSETS);
        for bad in [
            cdn.replace("https:", "http:"),
            cdn.replace(".com/", ".com.evil.example/"),
            cdn.replace(".com/", ".com@evil.example/"),
            format!("{cdn}\r\nHeader: value"),
            release.replace("v1.2.3", "v1.2.3/.."),
            release.replace("v1.2.3", "handwriting-v1"),
            release.replace("latest.json", "file.exe"),
        ] {
            assert!(redirect(&bad, true).is_err());
        }
    }

    #[test]
    fn rejecting_or_cancelling_streams_never_writes_past_bounds() {
        let cancel = AtomicBool::new(false);
        let until = Instant::now() + Duration::from_secs(5);
        let bytes = [1; 70_000];
        let mut count = 0;
        let result = stream(&bytes[..], &cancel, 69_999, until, |chunk| {
            count += chunk.len();
            Ok(())
        });
        assert_eq!(result.unwrap_err(), "invalid");
        assert!(count <= 69_999);
        let result = stream(&bytes[..], &cancel, 70_000, until, |_| {
            cancel.store(true, Ordering::Release);
            Ok(())
        });
        assert_eq!(result.unwrap_err(), "cancelled");
        assert_eq!(
            super::super::check("1.0.0", "", &cancel).err().unwrap(),
            "cancelled"
        );
    }
}
