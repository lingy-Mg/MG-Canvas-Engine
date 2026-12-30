//! All requests and file names originate here. No URL, path or command line is
//! supplied by the workbench. A Release manifest alone never authorizes a binary.
mod http;
#[cfg(test)]
mod tests;
mod windows;

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    os::windows::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tempfile::TempPath;
use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ};

const RELEASES: &str = "/lingy-Mg/MG-Canvas-Engine/releases";
const MAX_MANIFEST: u64 = 64 * 1024;
const MAX_PACKAGE: u64 = 256 * 1024 * 1024;
const MAX_NOTES: usize = 48 * 1024;

#[derive(Clone)]
pub(super) struct Candidate {
    pub version: String,
    pub size: u64,
    signature: Signature,
    pub notes: Option<Arc<Notes>>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Notes {
    version: String,
    title: String,
    changes: Vec<String>,
    #[serde(skip)]
    pub id: String,
}

#[derive(Deserialize)]
struct NotesEnvelope {
    #[serde(rename = "releaseNotes")]
    notes: SignedNotes,
}

#[derive(Deserialize)]
struct SignedNotes {
    body: String,
    signature: String,
}

#[derive(Deserialize)]
struct Manifest {
    version: String,
    platforms: Platforms,
}

#[derive(Deserialize)]
struct Platforms {
    #[serde(rename = "windows-x86_64")]
    windows: Asset,
}

#[derive(Deserialize)]
struct Asset {
    url: String,
    signature: String,
    size: u64,
}

// Keep the same canonical three-part versions as scripts/publish.mjs.
fn version(text: &str) -> Result<[u16; 3], String> {
    let mut parts = text.split('.');
    let mut numbers = [0; 3];
    for (value, limit) in numbers.iter_mut().zip([2100, 1000, 1000]) {
        let part = parts.next().ok_or("invalid")?;
        *value = part.parse::<u16>().map_err(|_| "invalid")?;
        if *value >= limit || value.to_string() != part {
            return Err("invalid".into());
        }
    }
    if parts.next().is_some() || numbers == [0; 3] {
        return Err("invalid".into());
    }
    Ok(numbers)
}

fn filename(version: &str) -> String {
    format!("Map-It-Out-{version}-windows-x64-setup.exe")
}

fn path(version: &str) -> String {
    format!("{RELEASES}/download/v{version}/{}", filename(version))
}

// Tauri's .pub and .sig files contain the full minisign text in base64.
fn decode(value: &str) -> Result<String, String> {
    if value.len() > 4096 {
        return Err("signature".into());
    }
    let bytes = STANDARD.decode(value.trim()).map_err(|_| "signature")?;
    String::from_utf8(bytes).map_err(|_| "signature".into())
}

fn public_key(key: &str) -> Result<PublicKey, String> {
    PublicKey::decode(&decode(key)?).map_err(|_| "signature".into())
}

pub(super) fn valid_key(key: &str) -> bool {
    public_key(key).is_ok()
}

fn valid_line(text: &str, limit: usize) -> bool {
    !text.is_empty()
        && text == text.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
        && text.chars().count() <= limit
        && !text.chars().any(|c| c.is_control() || matches!(c,
            '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
}

// Parse the optional envelope separately so even a malformed notes field never
// disables an otherwise valid package. Authenticate the original UTF-8 bytes,
// not a reserialized JSON object or an unsigned Release description.
fn verified_notes(data: &[u8], version: &str, key: &str) -> Option<Notes> {
    let envelope: NotesEnvelope = serde_json::from_slice(data).ok()?;
    let SignedNotes { body, signature } = envelope.notes;
    if body.len() > MAX_NOTES {
        return None;
    }
    let signature = Signature::decode(&decode(&signature).ok()?).ok()?;
    public_key(key)
        .ok()?
        .verify(body.as_bytes(), &signature, false)
        .ok()?;
    check_binding(
        &signature,
        &format!("Map-It-Out-{version}-notes.json"),
        version,
    )
    .ok()?;
    parse_notes(&body, version)
}

fn parse_notes(body: &str, version: &str) -> Option<Notes> {
    let mut notes: Notes = serde_json::from_str(body).ok()?;
    if notes.version != version
        || !valid_line(&notes.title, 160)
        || !(1..=100).contains(&notes.changes.len())
        || !notes.changes.iter().all(|line| valid_line(line, 1024))
    {
        return None;
    }
    notes.id = format!("{:x}", Sha256::digest(body.as_bytes()));
    Some(notes)
}

fn parse(data: &[u8], current: &str, key: &str) -> Result<Option<Candidate>, String> {
    let manifest: Manifest = serde_json::from_slice(data).map_err(|_| "invalid")?;
    let target = manifest.version;
    let asset = manifest.platforms.windows;
    let next = version(&target)?;
    if asset.url != format!("https://github.com{}", path(&target))
        || !(1..=MAX_PACKAGE).contains(&asset.size)
    {
        return Err("invalid".into());
    }
    let signature = Signature::decode(&decode(&asset.signature)?).map_err(|_| "signature")?;
    if next <= version(current)? {
        return Ok(None);
    }
    Ok(Some(Candidate {
        notes: verified_notes(data, &target, key).map(Arc::new),
        version: target,
        size: asset.size,
        signature,
    }))
}

pub(super) fn check(
    current: &str,
    key: &str,
    cancel: &AtomicBool,
) -> Result<Option<Candidate>, String> {
    let mut bytes = Vec::new();
    http::fetch(
        format!("{RELEASES}/latest/download/latest.json"),
        cancel,
        MAX_MANIFEST,
        Duration::from_secs(45),
        |chunk| {
            bytes.extend_from_slice(chunk);
            Ok(())
        },
    )?;
    parse(&bytes, current, key)
}

fn directory() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or("storage")?;
    let folder = PathBuf::from(base)
        .join("app.mgcanvas.desktop")
        .join("updates");
    if !folder.is_absolute() {
        return Err("storage".into());
    }
    Ok(folder)
}

// On a successful handoff NSIS can keep the EXE in use across shutdown.
pub(super) fn cleanup() {
    let Ok(folder) = directory() else { return };
    if !windows::regular_folder(&folder) {
        return;
    }
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name
            .to_str()
            .and_then(|s| s.strip_prefix("mgupdate-"))
            .and_then(|s| s.strip_suffix(".exe"))
            .is_some_and(|s| s.len() == 16 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
            && entry.file_type().is_ok_and(|t| t.is_file())
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn disk_error(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::StorageFull {
        "space"
    } else {
        "storage"
    }
    .into()
}

pub(super) fn download(
    candidate: &Candidate,
    key: &str,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> Result<TempPath, String> {
    let folder = directory()?;
    fs::create_dir_all(&folder).map_err(disk_error)?;
    if !windows::regular_folder(&folder) {
        return Err("storage".into());
    }
    windows::check_space(&folder, candidate.size)?;
    let mut output = tempfile::Builder::new()
        .prefix("mgupdate-")
        .rand_bytes(16)
        .suffix(".exe")
        .tempfile_in(folder)
        .map_err(disk_error)?;
    let mut last = Instant::now();
    let mut written = 0;
    http::fetch(
        path(&candidate.version),
        cancel,
        candidate.size,
        Duration::from_secs(900),
        |chunk| {
            output.write_all(chunk).map_err(disk_error)?;
            written += chunk.len() as u64;
            if last.elapsed() >= Duration::from_millis(100) || written == candidate.size {
                progress(written);
                last = Instant::now();
            }
            Ok(())
        },
    )?;
    if written != candidate.size {
        return Err("invalid".into());
    }
    output.as_file().sync_all().map_err(disk_error)?;
    let path = output.into_temp_path();
    lock_verified(&path, candidate, key)?;
    if cancel.load(Ordering::Acquire) {
        return Err("cancelled".into());
    }
    Ok(path)
}

fn verify_signature(mut file: impl Read, candidate: &Candidate, key: &str) -> Result<(), String> {
    let key = public_key(key)?;
    let mut verifier = key
        .verify_stream(&candidate.signature)
        .map_err(|_| "signature")?;
    let mut buf = [0; 64 * 1024];
    loop {
        let count = file.read(&mut buf).map_err(disk_error)?;
        if count == 0 {
            break;
        }
        verifier.update(&buf[..count]);
    }
    verifier.finalize().map_err(|_| "signature")?;
    check_binding(
        &candidate.signature,
        &filename(&candidate.version),
        &candidate.version,
    )
}

fn check_binding(signature: &Signature, file: &str, version: &str) -> Result<(), String> {
    // The trusted comment is signed by Tauri signer sign --app-version.
    let mut fields = signature.trusted_comment().split('\t');
    let expected_file = format!("file:{file}");
    let expected_version = format!("version:{version}");
    if !fields.next().is_some_and(|s| s.starts_with("timestamp:"))
        || fields.next() != Some(expected_file.as_str())
        || fields.next() != Some(expected_version.as_str())
        || fields.next().is_some()
    {
        return Err("invalid".into());
    }
    Ok(())
}

// Retain the returned handle until the new process starts. Deny write/delete
// sharing during both verification and launch, and never follow a file symlink.
pub(super) fn lock_verified(path: &Path, candidate: &Candidate, key: &str) -> Result<File, String> {
    let file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(disk_error)?;
    let metadata = file.metadata().map_err(disk_error)?;
    if !metadata.is_file() || metadata.len() != candidate.size {
        return Err("invalid".into());
    }
    verify_signature(&file, candidate, key)?;
    windows::check_product(path, &candidate.version)?;
    Ok(file)
}
