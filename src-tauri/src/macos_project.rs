//! Paths come only from native pickers, Finder, native history or the Desktop.
//! A selected file stays pending until the editor has validated the whole project.
use super::desktop_encryption::{self, Key, Password, Purpose, DISK_LIMIT};
use super::desktop_recovery::{decode_recovery, digest, hex, Journal, Revision, RECOVERY_LIMIT};
use super::desktop_storage::{drafts_root, recovery_path, LocationAction};
use super::desktop_settings::{OpenMode, PreferenceChange, ProjectSettings};
use mg_canvas_desktop::project_wire::{ENCRYPTED_MAGIC, PROJECT_LIMIT};
use objc2::MainThreadMarker;
use objc2_app_kit::{NSOpenPanel, NSSavePanel};
use objc2_foundation::{NSArray, NSString};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, Read, Write},
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex},
    time::UNIX_EPOCH,
};
use tauri::{ipc::{InvokeBody, Request, Response}, Manager, Webview};

#[path = "macos_security.rs"]
pub mod security;
use security::{ensure_not_shared, unseal};

fn checkpoint_info(hash: Revision, complete: bool) -> Value {
    json!({"warning":null,"checkpoint":complete.then(||hex(hash))})
}

const CHANGED: &str = "工程或恢复文件已在外部修改，请另存为新文件。";
const SWITCHED: &str = "当前工程已切换，请重试。";
const RECOVERY: &str = "mgcanvas-recovery";

#[derive(Default)]
pub struct Projects {
    sessions: Mutex<Windows>,
    // AppKit focus and open notifications must not wait for project I/O.
    active: Mutex<String>,
    opened: Mutex<HashMap<String, Vec<PathBuf>>>,
}

type Windows = HashMap<String, Session>;

pub fn active_label(app: &tauri::AppHandle) -> String {
    // AppKit can make a new window key before its first Tauri focus event.
    // In particular a secure window waits for a password before the editor
    // starts polling. Never dispatch to the previous board in that interval.
    if let Some(window) = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)) {
        return window.label().to_owned();
    }
    app.state::<Projects>().active.lock().unwrap().clone()
}

pub fn is_private(app: &tauri::AppHandle, label: &str) -> bool {
    let state = app.state::<Projects>();
    let sessions = state.sessions.lock().unwrap();
    let session = sessions.get(label);
    if label.starts_with("project-secure-") && session.is_none_or(|s| s.current.is_none()) {
        return true;
    }
    session.is_some_and(|s| s.current.iter().chain(&s.pending).any(|p| p.encrypted))
}

fn same_file(a: &Path, b: &Path) -> bool {
    if a == b { return true; }
    match (fs::symlink_metadata(a), fs::symlink_metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

// Check again when binding. Another window may have finished opening the
// same document while this webview was still validating its images.
fn available(others: &Windows, path: &Path) -> Result<(), String> {
    if others.values().any(|session| {
        session.current.iter().chain(session.pending.iter()).any(|file| same_file(&file.path, path))
            || session.draft.as_ref().is_some_and(|(draft, _)| same_file(draft, path))
    }) {
        return Err("该工程已在其他窗口打开。".into());
    }
    Ok(())
}

#[derive(Default)]
struct Session {
    incoming: Option<Value>,
    ready: bool,
    current: Option<Project>,
    pending: Option<Project>,
    draft: Option<(PathBuf, Revision)>,
}

struct Project {
    id: String,
    path: PathBuf,
    base: Revision,
    stamp: Option<Stamp>,
    recovery: Option<Revision>,
    automatic: Option<String>,
    encrypted: bool,
    recovery_only: bool,
    key: Option<Arc<Key>>,
}

type Stamp = (u64, u64, i64, i64);
fn stamp(path: &Path) -> Option<Stamp> {
    let m = fs::symlink_metadata(path).ok()?;
    m.is_file().then(|| (m.ino(), m.len(), m.ctime(), m.ctime_nsec()))
}
fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}
fn read(path: &Path, limit: usize) -> Result<Option<Vec<u8>>, String> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(message(e)),
        Ok(m) if !m.is_file() || m.len() > limit as u64 => return Err("文件类型或大小无效。".into()),
        _ => {}
    }
    let mut bytes = Vec::new();
    File::open(path).map_err(message)?.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(message)?;
    if bytes.len() > limit { return Err("文件过大。".into()); }
    Ok(Some(bytes))
}
fn encrypted_path(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Ok(m) if m.is_file() => {}
        _ => return Err("文件类型或大小无效。".into()),
    }
    let mut header = [0; ENCRYPTED_MAGIC.len()];
    match File::open(path).map_err(message)?.read_exact(&mut header) {
        Ok(()) => Ok(&header == ENCRYPTED_MAGIC),
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => Ok(false),
        Err(e) => Err(message(e)),
    }
}

fn version(path: &Path, limit: usize) -> Result<Option<Revision>, String> {
    Ok(read(path, limit)?.as_deref().map(digest))
}
fn verified(path: &Path, limit: usize, expected: Revision) -> Result<Vec<u8>, String> {
    read(path, limit)?.filter(|v| digest(v) == expected).ok_or_else(|| CHANGED.into())
}

// Stage and sync in the destination directory, compare again immediately before
// replacing. A new path must stay unused even if another writer wins the race.
fn write(path: &Path, parts: &[&[u8]], expected: Option<Revision>, limit: usize) -> Result<(), String> {
    write_checked(path, parts, expected, limit, |_| Ok(()))
}

fn write_checked(path: &Path, parts: &[&[u8]], expected: Option<Revision>, limit: usize,
    validate: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("保存位置无效。")?).map_err(message)?;
    for part in parts { file.write_all(part).map_err(message)?; }
    if expected.is_some() {
        let permissions = fs::symlink_metadata(path).map_err(message)?.permissions();
        if permissions.readonly() { return Err("文件只读，请另存为新文件。".into()); }
        file.as_file().set_permissions(permissions).map_err(message)?;
    }
    file.as_file().sync_all().map_err(message)?;
    mg_canvas_desktop::project_history::verify_written(file.as_file_mut(), parts).map_err(message)?;
    validate(file.path())?;
    if expected.is_some() {
        if version(path, limit)? != expected { return Err(CHANGED.into()); }
        file.persist(path).map_err(message)?;
    } else {
        file.persist_noclobber(path).map_err(message)?;
    }
    Ok(())
}

fn remove_owned(path: &Path, expected: Revision) {
    if version(path, RECOVERY_LIMIT).ok().flatten() == Some(expected) {
        let _ = fs::remove_file(path);
    }
}

fn name(suggestion: &str) -> String {
    let mut stem = String::new();
    // Reserve room for a numeric suffix and the recovery extension in UTF-8.
    for c in suggestion.chars().take(110).map(super::windows_file_character) {
        if stem.len() + c.len_utf8() > 220 { break; }
        stem.push(c);
    }
    let stem = stem.trim_matches([' ', '.']);
    if stem.is_empty() || super::reserved_windows_file_name(stem) {
        "未命名".into()
    } else {
        stem.into()
    }
}

fn unused(dir: &Path, stem: &str) -> Result<PathBuf, String> {
    for index in 1..=10_000 {
        let path = dir.join(if index == 1 { format!("{stem}.mgcanvas") } else { format!("{stem} ({index}).mgcanvas") });
        if !path.try_exists().map_err(message)? && !recovery_path(&path).try_exists().map_err(message)? {
            return Ok(path);
        }
    }
    Err("桌面上没有可用的工程文件名。".into())
}

fn draft_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !super::desktop_storage::valid_draft_id(id) {
        return Err("恢复文件名无效。".into());
    }
    Ok(dir.join(id).with_extension(RECOVERY))
}

impl Project {
    fn new(path: PathBuf, base: Revision) -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Self {
            id: format!("mac-{}", NEXT.fetch_add(1, Ordering::Relaxed)),
            stamp: stamp(&path), path, base, recovery: None, automatic: None, encrypted: false, recovery_only: false, key: None,
        }
    }
    fn disk_limit(&self) -> usize {
        if self.encrypted { DISK_LIMIT } else { PROJECT_LIMIT }
    }
    fn key(&self) -> Result<&Key, String> {
        self.key.as_deref().ok_or_else(|| desktop_encryption::invalid().message)
    }
    fn archive(&self, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
        if self.recovery_only { return Err(CHANGED.into()); }
        if !self.encrypted {
            if bytes.starts_with(ENCRYPTED_MAGIC) { return Err(CHANGED.into()); }
            return Ok(bytes);
        }
        unseal(self.key()?, &bytes)
    }
    fn info(&self) -> Value {
        json!({"fileId":self.id, "fileName":self.path.file_name().unwrap().to_string_lossy(), "filePath":self.path,"encrypted":self.encrypted})
    }
    fn clear_recovery(&mut self) {
        if let Some(hash) = self.recovery.take() {
            remove_owned(&recovery_path(&self.path), hash);
        }
    }
    fn rename_saved(&mut self, stem: &str, automatic: bool) -> Result<(), String> {
        if automatic && self.automatic.as_deref().is_none_or(|old| old == stem) { return Ok(()); }
        if self.path.file_stem().is_some_and(|n| n == stem) { return Ok(()); }
        let dest = unused(self.path.parent().unwrap(), stem)?;
        if version(&self.path, self.disk_limit())? != Some(self.base) { return Err(CHANGED.into()); }
        // A hard link avoids replacing a competing file. An opened project
        // is eligible only for an explicit rename from the filename field.
        fs::hard_link(&self.path, &dest).map_err(message)?;
        if let Err(e) = fs::remove_file(&self.path) {
            remove_owned(&dest, self.base);
            return Err(message(e));
        }
        self.path = dest;
        self.stamp = stamp(&self.path);
        self.automatic = automatic.then(|| stem.to_owned());
        Ok(())
    }
}

impl Session {
    fn check(&self, id: Option<&str>) -> Result<(), String> {
        if self.current.as_ref().map(|p| p.id.as_str()) != id { return Err(SWITCHED.into()); }
        Ok(())
    }
    fn select(&mut self, path: PathBuf) -> Result<Value, String> {
        self.pending = None;
        let bytes = read(&path, DISK_LIMIT)?.ok_or("找不到工程文件。")?;
        let mut project = Project::new(path, digest(&bytes));
        if bytes.starts_with(ENCRYPTED_MAGIC)
            || is_project(&project.path) && encrypted_path(&recovery_path(&project.path)).unwrap_or(false) {
            project.encrypted = true;
            let info = project.info();
            self.pending = Some(project);
            return Ok(info);
        }
        if bytes.len() > PROJECT_LIMIT { return Err("文件过大。".into()); }
        let mut info = project.info();
        if project.path.extension().is_some_and(|s| s.eq_ignore_ascii_case("mgcanvas")) {
            if let Some(data) = read(&recovery_path(&project.path), RECOVERY_LIMIT)? {
                if let Some((base, record)) = decode_recovery(&data) {
                    let copy_only = base != Some(project.base);
                    if !copy_only { project.recovery = Some(digest(&data)); }
                    info["recovery"] = json!({"draft":record.draft, "copyOnly":copy_only || record.copy_only, "key":hex(digest(&data))});
                } else {
                    info["warning"] = json!(true);
                }
            }
        }
        self.pending = Some(project);
        Ok(info)
    }
    fn clear_draft(&mut self) {
        if let Some((path, hash)) = self.draft.take() { remove_owned(&path, hash); }
    }
    fn bind(&mut self, previous: Option<&str>, id: Option<&str>, draft: Option<PathBuf>) -> Result<(), String> {
        self.check(previous)?;
        let current = if let Some(id) = id {
            if !self.pending.as_ref().is_some_and(|file| file.id == id) { return Err(SWITCHED.into()); }
            // A failed validation releases this reservation immediately. The
            // previous, bound file is not changed until validation succeeds.
            let file = self.pending.take().ok_or(SWITCHED)?;
            if file.recovery_only { return Err(CHANGED.into()); }
            if file.encrypted { file.key()?; }
            if !is_project(&file.path) || version(&file.path, file.disk_limit())? != Some(file.base) {
                return Err(CHANGED.into());
            }
            Some(file)
        } else { None };
        self.draft = if let Some(path) = draft {
            let version = version(&path, RECOVERY_LIMIT)?;
            if version.is_none() && path.file_stem().is_some_and(|name| name.to_string_lossy().starts_with("draft-note-")) {
                return Err(CHANGED.into());
            }
            version.map(|v| (path, v))
        } else { None };
        self.current = current;
        self.pending = None;
        Ok(())
    }
    fn checkpoint(&mut self, dir: &Path, args: WriteArgs, bytes: Option<Vec<u8>>) -> Result<Value, String> {
        self.check(args.file_id.as_deref())?;
        if args.manifest { return Err("请保存完整工程。".into()); }
        let (path, prev, base) = if let Some(file) = &self.current {
            (recovery_path(&file.path), file.recovery, Some(file.base))
        } else {
            let path = draft_path(dir, args.draft_id.as_deref().ok_or(SWITCHED)?)?;
            fs::create_dir_all(dir).map_err(message)?;
            let old = self.draft.as_ref().filter(|(p, _)| p == &path).map(|(_, v)| *v);
            (path, old, None)
        };
        if let Some(file) = self.current.as_mut().filter(|f| f.encrypted) {
            let archive = bytes.ok_or("加密恢复需要完整工程。")?;
            let archive = Arc::new(archive);
            let (sealed, _) = desktop_encryption::recovery_bytes(
                file.key()?, base, archive.clone(), args.draft.as_ref(),
            ).map_err(|e| e.message)?;
            if let Err(warning) = write(&path, &[&sealed], prev, RECOVERY_LIMIT) {
                // Keep the Windows fallback copy-only. Never use the regular
                // unencrypted journal or adopt a draft owned by another window.
                let id = args.draft_id.as_deref().ok_or_else(|| warning.clone())?;
                let fallback = draft_path(dir, id)?;
                let previous = self.draft.as_ref().filter(|(p, _)| p == &fallback).map(|(_, v)| *v);
                let (sealed, _) = desktop_encryption::recovery_bytes(
                    file.key()?, None, archive, args.draft.as_ref(),
                ).map_err(|e| e.message)?;
                fs::create_dir_all(dir).map_err(message)?;
                write(&fallback, &[&sealed], previous, RECOVERY_LIMIT)?;
                self.draft = Some((fallback, digest(&sealed)));
                return Ok(json!({"warning":warning,"checkpoint":null}));
            }
            let hash = digest(&sealed);
            file.recovery = Some(hash);
            self.clear_draft();
            return Ok(checkpoint_info(hash, args.draft.is_none()));
        }
        let bytes = match bytes {
            Some(bytes) => bytes,
            None => recover(&path, prev.ok_or(CHANGED)?, base, false)?,
        };
        let data = Arc::new(bytes);
        let (header, checksum, journal) = Journal::start(base, data.clone(), args.draft.as_ref()).map_err(message)?;
        write(&path, &[&header, &data, &checksum], prev, RECOVERY_LIMIT)?;
        let hash = journal.revision();
        if let Some(file) = &mut self.current { file.recovery = Some(hash); }
        else { self.draft = Some((path, hash)); }
        Ok(checkpoint_info(hash, args.draft.is_none()))
    }
    fn save(&mut self, dir: &Path, args: WriteArgs, bytes: Option<Vec<u8>>, chosen: Option<PathBuf>) -> Result<Value, String> {
        self.check(args.file_id.as_deref())?;
        if args.manifest { return Err("请保存完整工程。".into()); }
        if let Some(password) = &args.password {
            if args.checkpoint.is_some() { return Err(SWITCHED.into()); }
            let data = bytes.as_deref().ok_or("加密保存需要完整工程。")?;
            if !data.starts_with(b"PK\x03\x04") { return Err("工程数据无效。".into()); }
            match (args.mode.as_deref(), chosen, &args.old_password) {
                (Some("choose"), Some(path), None) => {
                    if path.try_exists().map_err(message)? { return Err("请为加密副本选择新的文件名。".into()); }
                    let mut file = Project::new(path, digest(data));
                    file.password_save(data, password, None)?;
                    // Preserve any previous plaintext recovery and its original file.
                    if let Some(old) = self.current.as_mut().filter(|p| p.encrypted) {
                        old.clear_recovery();
                        self.clear_draft();
                    }
                    self.draft = None;
                    let info = file.info();
                    self.current = Some(file);
                    return Ok(info);
                }
                (Some("current"), None, Some(previous)) => {
                    let file = self.current.as_mut().filter(|p| p.encrypted).ok_or(SWITCHED)?;
                    file.password_save(data, password, Some(previous))?;
                    return Ok(file.info());
                }
                _ => return Err(SWITCHED.into()),
            }
        }
        if args.old_password.is_some() { return Err(SWITCHED.into()); }
        if self.current.as_ref().is_some_and(|p| p.encrypted)
            && (chosen.is_some() || !matches!(args.mode.as_deref(), Some("current" | "rename"))) {
            return Err("加密画板需要完整保存，请确认保存方式和密码。".into());
        }
        let rename = args.mode.as_deref() == Some("rename");
        let automatic = args.mode.as_deref() == Some("automatic");
        let suggestion = args.suggested_name.as_deref().unwrap_or_default();
        let stem = name(suggestion);
        if rename && stem != suggestion { return Err("文件名无效。".into()); }
        if let Some(file) = self.current.as_mut().filter(|_| chosen.is_none()) {
            if !(args.mode.as_deref() == Some("current") || rename || automatic && file.automatic.is_some()) {
                return Err(SWITCHED.into());
            }
            let disk = version(&file.path, file.disk_limit())?;
            if disk != Some(file.base) && !(disk.is_none() && args.recreate_missing) { return Err(CHANGED.into()); }
            let bytes = if let Some(receipt) = args.checkpoint {
                let hash = file.recovery.filter(|&h| hex(h) == receipt).ok_or(CHANGED)?;
                let path = recovery_path(&file.path);
                if file.encrypted {
                    let journal = verified(&path, RECOVERY_LIMIT, hash)?;
                    let (base, record) = desktop_encryption::recover(file.key()?, &journal).map_err(|e| e.message)?;
                    if base != Some(file.base) || record.draft.is_some() { return Err(CHANGED.into()); }
                    Some(record.contents)
                } else {
                    Some(recover(&path, hash, Some(file.base), true)?)
                }
            } else { bytes };
            if let Some(bytes) = bytes {
                let bytes = if file.encrypted {
                    if version(&recovery_path(&file.path), RECOVERY_LIMIT)? != file.recovery {
                        return Err(CHANGED.into());
                    }
                    file.key()?.seal(Purpose::Project, &[&bytes]).map_err(|e| e.message)?
                } else { bytes };
                write(&file.path, &[&bytes], disk, file.disk_limit())?;
                file.base = digest(&bytes);
                file.stamp = stamp(&file.path);
                file.clear_recovery();
                if let Some((path, hash)) = self.draft.take() { remove_owned(&path, hash); }
            } else if disk.is_none() { return Ok(Value::Null); }
            if rename || automatic && !suggestion.is_empty() {
                if let Err(e) = file.rename_saved(&stem, automatic) {
                    let mut info = file.info();
                    info["renameError"] = json!(e);
                    return Ok(info);
                }
            }
            return Ok(file.info());
        }
        let data = bytes.ok_or("缺少工程数据。")?;
        let (path, expected) = if let Some(path) = chosen {
            let existing = read(&path, PROJECT_LIMIT)?;
            if args.empty_board == Some(true) && existing.is_some() { return Err("请为空白画板选择新文件名。".into()); }
            if recovery_path(&path).try_exists().map_err(message)? {return Err("已有恢复记录，请选择其他文件名。".into());}
            if existing.as_ref().is_some_and(|v| v.starts_with(ENCRYPTED_MAGIC)) {
                return Err("无法覆盖加密画板。".into());
            }
            if self.current.as_ref().is_some_and(|p| same_file(&p.path, &path) && existing.as_deref().map(digest) != Some(p.base)) {
                return Err(CHANGED.into());
            }
            (path, existing.as_deref().map(digest))
        } else if automatic || args.mode.as_deref() == Some("desktop") {
            (unused(dir, &stem)?, None)
        } else { return Err(SWITCHED.into()); };
        write(&path, &[&data], expected, PROJECT_LIMIT)?;
        let mut project = Project::new(path, digest(&data));
        if automatic { project.automatic = Some(stem); }
        self.clear_draft();
        if let Some(old) = &mut self.current { old.clear_recovery(); }
        let info = project.info();
        self.current = Some(project);
        Ok(info)
    }
}

fn recover(path: &Path, hash: Revision, base: Option<Revision>, publish: bool) -> Result<Vec<u8>, String> {
    let journal = verified(path, RECOVERY_LIMIT, hash)?;
    let (original, record) = decode_recovery(&journal).ok_or(CHANGED)?;
    if original != base || publish && record.draft.is_some() { return Err(CHANGED.into()); }
    Ok(record.contents)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WriteArgs {
    prepared: Option<String>,
    file_id: Option<String>,
    mode: Option<String>,
    suggested_name: Option<String>,
    draft_id: Option<String>,
    draft: Option<Value>,
    checkpoint: Option<String>,
    password: Option<Password>,
    old_password: Option<Password>,
    #[serde(default)]
    manifest: bool,
    empty_board: Option<bool>,
    #[serde(default)]
    recreate_missing: bool,
}

// Same length-prefixed metadata and archive as writeNativeProject.
fn parse(request: Request<'_>) -> Result<(WriteArgs, Option<Vec<u8>>), String> {
    let invalid = "工程数据无效。";
    match request.body() {
        InvokeBody::Json(value) => Ok((serde_json::from_value(value.clone()).map_err(message)?, None)),
        InvokeBody::Raw(frame) => {
            let len = u32::from_le_bytes(frame.get(..4).ok_or(invalid)?.try_into().unwrap()) as usize;
            let (meta, archive) = frame[4..].split_at_checked(len).ok_or(invalid)?;
            if archive.len() > PROJECT_LIMIT || !archive.starts_with(b"PK\x03\x04") { return Err(invalid.into()); }
            Ok((serde_json::from_slice(meta).map_err(message)?, Some(archive.to_vec())))
        }
    }
}

// File I/O never holds the AppKit thread. Inactive windows can still finish
// their own autosave, but only the focused workbench may present a picker.
async fn run<T: Send + 'static>(
    view: Webview,
    task: impl FnOnce(&mut Session, &Windows) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if !view.url().is_ok_and(|u| super::workbench_menu::workbench_page(&u)) { return Err(SWITCHED.into()); }
    let label = view.label().to_owned();
    let app = view.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let projects = app.state::<Projects>();
        let mut sessions = projects.sessions.lock().map_err(message)?;
        let mut session = sessions.remove(&label).unwrap_or_default();
        let result = task(&mut session, &sessions);
        sessions.insert(label, session);
        result
    }).await.map_err(message)?
}

pub(super) async fn attachment_board(view: &Webview) -> Result<Option<PathBuf>, String> {
    run(view.clone(), |s, _| Ok(s.current.as_ref().map(|file| file.path.clone()))).await
}

pub(super) async fn attachment_picker(view: &Webview, folder: bool, suggested: Option<String>) -> Result<Option<PathBuf>, String> {
    if let Some(name) = suggested {
        return panel(view, Some(name), false).await;
    }
    super::macos::authorize(view)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    view.run_on_main_thread(move || {
        let panel = NSOpenPanel::openPanel(MainThreadMarker::new().unwrap());
        panel.setCanChooseFiles(!folder);
        panel.setCanChooseDirectories(folder);
        panel.setCanCreateDirectories(folder);
        let path = if panel.runModal() == 1 { panel.URL().and_then(|u| u.to_file_path()) } else { None };
        let _ = tx.send(path);
    }).map_err(message)?;
    rx.await.map_err(message)
}

async fn panel(view: &Webview, suggested: Option<String>, markdown_only: bool) -> Result<Option<PathBuf>, String> {
    super::macos::authorize(view)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    view.run_on_main_thread(move || {
        let mtm = MainThreadMarker::new().unwrap();
        let project = NSString::from_str("mgcanvas");
        // Support older deployment targets as well as modern macOS.
        #[allow(deprecated)]
        let path = if let Some(stem) = suggested {
            let picker = NSSavePanel::savePanel(mtm);
            picker.setAllowedFileTypes(Some(&NSArray::from_slice(&[&*project])));
            picker.setNameFieldStringValue(&NSString::from_str(&format!("{stem}.mgcanvas")));
            if picker.runModal() == 1 { picker.URL() } else { None }
        } else {
            let picker = NSOpenPanel::openPanel(mtm);
            let mut types = vec![NSString::from_str("md"), NSString::from_str("markdown")];
            if !markdown_only {
                types.extend([project, NSString::from_str("json")]);
            }
            picker.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&types)));
            if picker.runModal() == 1 { picker.URL() } else { None }
        };
        let _ = tx.send(path.and_then(|url| url.to_file_path()));
    }).map_err(message)?;
    rx.await.map_err(message)
}

pub fn focused(window: &tauri::Window) {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    *app.state::<Projects>().active.lock().unwrap() = label.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let projects = app.state::<Projects>();
        let sessions = projects.sessions.lock().unwrap();
        if let Some(file) = sessions.get(&label).and_then(|s| s.current.as_ref()) {
            record_file(&app, &label, file);
        }
    });
}

fn record_file(app: &tauri::AppHandle, label: &str, file: &Project) {
    let projects = app.state::<Projects>();
    let active = projects.active.lock().unwrap();
    if !active.is_empty() && active.as_str() != label { return; }
    drop(active);
    let settings = app.state::<ProjectSettings>();
    if settings.remember(&file.path) {
        // Saving the recent list is independent of the project's durability.
        let _ = settings.flush();
    }
}

async fn change_recovery_location(view: &Webview, action: LocationAction) -> Result<bool, String> {
    super::macos::authorize(view)?;
    let directory = match action {
        LocationAction::Default => None,
        LocationAction::Choose => {
            let (tx, rx) = tokio::sync::oneshot::channel();
            view.run_on_main_thread(move || {
                let panel = NSOpenPanel::openPanel(MainThreadMarker::new().unwrap());
                panel.setCanChooseFiles(false);
                panel.setCanChooseDirectories(true);
                panel.setCanCreateDirectories(true);
                let path = if panel.runModal() == 1 { panel.URL().and_then(|u| u.to_file_path()) } else { None };
                let _ = tx.send(path);
            }).map_err(message)?;
            let Some(path) = rx.await.map_err(message)? else { return Ok(false); };
            Some(path)
        }
    };
    let app = view.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let projects = app.state::<Projects>();
        let mut sessions = projects.sessions.lock().map_err(message)?;
        if !app.state::<ProjectSettings>().set_recovery_directory(directory)? { return Ok(false); }
        let dir = drafts_root()?;
        for session in sessions.values_mut() {
            if let Some((path, _)) = &mut session.draft {
                if let Some(name) = path.file_name() { *path = dir.join(name); }
            }
        }
        Ok(true)
    }).await.map_err(message)?
}

#[tauri::command]
pub async fn desktop_project_settings(
    webview: Webview,
    change: Option<PreferenceChange>,
    recovery_location: Option<LocationAction>,
    menu: Option<super::workbench_menu::MenuPreferences>,
) -> Result<Value, String> {
    if let Some(menu) = menu {
        super::workbench_menu::sync_menu(&webview, menu)?;
        return Ok(Value::Null);
    }
    let relocated = match recovery_location {
        Some(action) => change_recovery_location(&webview, action).await?,
        None => false,
    };
    let app = webview.app_handle().clone();
    let host = app.clone();
    let (settings, changed) = run(webview, move |s, _| {
        let settings = host.state::<ProjectSettings>();
        let changed = match change {
            Some(value) => settings.change(value)?,
            None => false,
        };
        let mut result = serde_json::to_value(settings.preferences()).map_err(message)?;
        let login = settings.login_status();
        result["startAtLogin"] = json!(login.registered());
        result["loginApproval"] = json!(login == super::macos_login::Status::Approval);
        result["loginMoved"] = json!(login == super::macos_login::Status::Moved);
        if login == super::macos_login::Status::Unavailable {
            result["loginError"] = json!("loginUnavailable");
        }
        result["trayActive"] = json!(false);
        result["fileDisplayInstalled"] = json!(objc2::available!(macos = 10.15));
        result["recentProjects"] = json!(settings.recent_projects());
        result["recoveryDirectory"] = json!(settings.recovery_directory());
        result["customRecovery"] = json!(settings.custom_recovery());
        result["blankStart"] = json!(!host.state::<super::macos_standby::Standby>().inactive()
            && s.pending.is_none() && s.current.is_none() && settings.startup_project().is_none()
            && host.state::<Projects>().opened.lock().unwrap().is_empty());
        Ok((result, changed))
    }).await?;
    if changed || relocated {
        super::workbench_menu::notify_settings(&app);
    }
    Ok(settings)
}

#[tauri::command]
pub async fn desktop_placement(
    webview: Webview,
    restore: Option<super::placement::Bounds>,
    check: bool,
    displays_changed: Option<bool>,
) -> Result<Value, String> {
    let window = webview.window();
    let key = run(webview, move |s, _| {
        Ok(s.current.as_ref().filter(|_| !check).map(|p| hex(digest(p.path.as_os_str().as_encoded_bytes()))))
    }).await?;
    let bounds = super::placement::placement(window, restore, check, displays_changed.unwrap_or(false)).await?;
    Ok(json!({"bounds":bounds, "key":key}))
}

#[tauri::command]
pub async fn desktop_new_project(webview: Webview, practice: Option<bool>, encrypted: Option<bool>) -> Result<(), String> {
    super::macos::authorize(&webview)?;
    let prefix = if encrypted == Some(true) { "secure-" } else if practice == Some(true) { "practice-" } else { "" };
    super::workbench_menu::new_project(webview.app_handle(), &super::workbench_menu::next_label(prefix))
        .map_err(message)
}

enum Destination {
    Current(Value),
    Existing(String),
    New(String),
}

fn is_project(path: &Path) -> bool {
    path.is_absolute() && path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
}

fn focus_existing(app: &tauri::AppHandle, label: &str) -> Result<(), String> {
    let window = app.get_webview_window(label).ok_or(SWITCHED)?;
    if window.is_minimized().unwrap_or(false) { window.unminimize().map_err(message)?; }
    window.show().map_err(message)?;
    window.set_focus().map_err(message)
}

// Reserve the native selection before starting a second webview. The new page
// collects its own pending project once ready. No file path is encoded in a URL.
fn route(
    app: &tauri::AppHandle,
    label: &str,
    path: PathBuf,
    copy: bool,
    reuse: bool,
) -> Result<Destination, String> {
    let projects = app.state::<Projects>();
    let mut sessions = projects.sessions.lock().map_err(message)?;
    if !copy {
        if !is_project(&path) { return Err("请选择 .mgcanvas 工程文件。".into()); }
        if let Some((owner, _)) = sessions.iter().find(|(_, session)| {
            session.current.iter().chain(session.pending.iter()).any(|p| same_file(&p.path, &path))
        }) {
            return Ok(Destination::Existing(owner.clone()));
        }
    }
    if reuse || copy {
        let session = sessions.entry(label.into()).or_default();
        if session.pending.is_some() { return Err("文件操作正在进行。".into()); }
        return session.select(path).map(Destination::Current);
    }
    let target = super::workbench_menu::next_label("open-");
    let mut session = Session::default();
    session.incoming = Some(session.select(path)?);
    sessions.insert(target.clone(), session);
    Ok(Destination::New(target))
}

fn present(app: &tauri::AppHandle, destination: Destination) -> Result<Value, String> {
    match destination {
        Destination::Current(info) => return Ok(info),
        Destination::Existing(label) => focus_existing(app, &label)?,
        Destination::New(label) => {
            if let Err(error) = super::workbench_menu::new_project(app, &label) {
                app.state::<Projects>().sessions.lock().map_err(message)?.remove(&label);
                return Err(message(error));
            }
        }
    }
    Ok(Value::Null)
}

// The paths stay native. A cold launch collects them when the editor is ready,
// in preference to the last project. A running window receives only a wakeup.
pub fn opened(app: &tauri::AppHandle, urls: Vec<tauri::Url>) {
    let paths: Vec<_> = urls.into_iter().filter_map(|url| url.to_file_path().ok())
        .filter(|path| is_project(path)).collect();
    if paths.is_empty() { return; }
    let projects = app.state::<Projects>();
    if let Some(label) = app.state::<super::macos_standby::Standby>().parked() {
        projects.opened.lock().unwrap().entry(label).or_default().extend(paths);
        super::macos_standby::wake(app, false);
        return;
    }
    let active = projects.active.lock().unwrap().clone();
    let window = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window(&active)).or_else(|| app.get_webview_window("main"))
        .or_else(|| app.webview_windows().into_values().next());
    let label = window.as_ref().map_or("main", |view| view.label());
    projects.opened.lock().unwrap().entry(label.to_owned()).or_default().extend(paths);
    if let Some(view) = window {
        let _ = view.eval("window.dispatchEvent(new Event('mgcanvas-open-request'))");
    }
}

async fn requested_projects(webview: Webview) -> Result<Value, String> {
    let label = webview.label().to_owned();
    let app = webview.app_handle().clone();
    let host = app.clone();
    // Cocoa may make a new window key before Tauri attaches its focus listener.
    let focused = webview.window().is_focused().unwrap_or(false);
    {
        let projects = app.state::<Projects>();
        let mut active = projects.active.lock().unwrap();
        // A background start may never receive a first focus event. Only
        // the original main window can be the initial target in that case.
        if focused || (label == "main" && active.is_empty()) { *active = label.clone(); }
    }
    let target = label.clone();
    let (mut result, reuse, paths) = run(webview, move |s, others| {
        let Some((startup, restore)) = host.state::<super::macos_standby::Standby>()
            .startup(&label, label == "main" && !s.ready) else {
            return Ok((Value::Null, false, Vec::new()));
        };
        s.ready = true;
        let paths = host.state::<Projects>().opened.lock().unwrap().remove(&label).unwrap_or_default();
        let settings = host.state::<ProjectSettings>();
        let reuse = startup || settings.preferences().open_mode == OpenMode::ReuseWindow;
        let mut result = s.incoming.take().unwrap_or(Value::Null);
        // An invitation takes priority over restoring the last document. The
        // editor receives a wakeup only, never the URL or the session key.
        if host.state::<super::macos_share::Shares>().ready(&label) && result.is_null() {
            result = json!({"invitation":true});
        } else if restore && paths.is_empty() && s.current.is_none() && s.pending.is_none() {
            if let Some(path) = settings.startup_project().filter(|p| is_project(p) && p.is_file()) {
                available(others, &path)?;
                result = s.select(path)?;
                result["restoreLast"] = json!(true);
            }
        }
        Ok((result, reuse, paths))
    }).await?;
    let mut failure = None;
    for (index, path) in paths.into_iter().enumerate() {
        let host = app.clone();
        let owner = target.clone();
        let reuse = reuse && index == 0 && result.is_null();
        let opened = tauri::async_runtime::spawn_blocking(move || route(&host, &owner, path, false, reuse))
            .await.map_err(message).and_then(|dest| dest).and_then(|dest| present(&app, dest));
        match opened {
            Ok(info) if !info.is_null() => result = info,
            Ok(_) => {}
            Err(error) => failure = Some(error),
        }
    }
    // One unreadable document must not discard a successful pending selection.
    if let Some(error) = failure {
        if result.is_null() { return Err(error); }
        result["openError"] = json!(error);
    }
    Ok(result)
}

#[tauri::command]
pub async fn desktop_open_project(
    webview: Webview,
    copy: Option<bool>,
    recent: Option<String>,
    pending: Option<bool>,
    release: Option<String>,
    markdown_only: Option<bool>,
) -> Result<Value, String> {
    if let Some(id) = release {
        return run(webview, move |s, _| {
            if s.pending.as_ref().is_some_and(|file| file.id == id) { s.pending = None; }
            Ok(Value::Null)
        }).await;
    }
    let label = webview.label().to_owned();
    let app = webview.app_handle().clone();
    if pending == Some(true) { return requested_projects(webview).await; }
    let path = if let Some(recent) = recent {
        super::macos::authorize(&webview)?;
        // Only native history may authorize a picker-free reopen.
        app.state::<ProjectSettings>().recent_projects().into_iter()
            .find(|path| path.as_os_str() == recent.as_str()).ok_or("请从最近打开中选择工程。")?
    } else {
        let Some(path) = panel(&webview, None, markdown_only == Some(true)).await? else { return Ok(Value::Null); };
        path
    };
    let reuse = app.state::<ProjectSettings>().preferences().open_mode == OpenMode::ReuseWindow;
    let import = copy == Some(true) || !is_project(&path);
    let host = app.clone();
    let dest = tauri::async_runtime::spawn_blocking(move || route(&host, &label, path, import, reuse))
        .await.map_err(message)??;
    present(&app, dest)
}

#[tauri::command]
pub async fn desktop_project_data(
    webview: Webview,
    file_id: String,
    revision: Option<String>,
    recovery: Option<bool>,
    markdown_paths: Option<Vec<String>>,
) -> Result<Response, String> {
    if let Some(paths) = markdown_paths {
        if paths.len() > 512 { return Err("文档附件过多。".into()); }
        // The renderer supplies relative references only. The note must still be
        // pending in the same window, with the contents selected by the user.
        let path = run(webview, move |s, _| {
            let p = s.pending.as_ref().filter(|p| p.id == file_id).ok_or(SWITCHED)?;
            if !p.path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown")) {
                return Err(SWITCHED.into());
            }
            if version(&p.path, PROJECT_LIMIT)? != Some(p.base) { return Err(CHANGED.into()); }
            p.path.canonicalize().map_err(message)
        }).await?;
        // Directory lookups must not block saves in other windows.
        return tauri::async_runtime::spawn_blocking(move || {
            Response::new(super::markdown_media::collect(&path, &paths).to_string())
        }).await.map_err(message);
    }
    run(webview, move |s, _| {
        let p = s.pending.iter().chain(s.current.iter()).find(|p| p.id == file_id).ok_or(SWITCHED)?;
        let data = if recovery == Some(true) {
            let bytes = read(&recovery_path(&p.path), RECOVERY_LIMIT)?.ok_or(CHANGED)?;
            if revision != Some(hex(digest(&bytes))) { return Err(CHANGED.into()); }
            if p.encrypted {
                desktop_encryption::recover(p.key()?, &bytes).map_err(|e| e.message)?.1.contents
            } else {
                decode_recovery(&bytes).ok_or(CHANGED)?.1.contents
            }
        } else if let Some(expected) = revision {
            let data = read(&p.path, p.disk_limit())?.ok_or(CHANGED)?;
            if hex(digest(&data)) != expected { return Err(CHANGED.into()); }
            p.archive(data)?
        } else { p.archive(verified(&p.path, p.disk_limit(), p.base)?)? };
        Ok(Response::new(data))
    }).await
}

// Keep the macOS Window menu and Mission Control in sync with the bound
// document. A failed open must leave the previous window title unchanged.
fn update_title(window: &tauri::Window, path: Option<&Path>) {
    let product = &window.app_handle().config().app.windows[0].title;
    let title = match path.and_then(Path::file_stem) {
        Some(stem) => format!("{} · {product}", stem.to_string_lossy()),
        None => product.clone(),
    };
    let _ = window.set_title(&title);
}

#[tauri::command]
pub async fn desktop_bind_project(webview: Webview, previous_id: Option<String>, file_id: Option<String>, draft_id: Option<String>) -> Result<(), String> {
    let app = webview.app_handle().clone();
    let label = webview.label().to_owned();
    let window = webview.window();
    let path = run(webview, move |s, others| {
        let dir = drafts_root()?;
        let draft = draft_id.as_deref().map(|id| draft_path(&dir, id)).transpose()?;
        if let (Some(_), Some(p)) = (&file_id, &s.pending) {
            available(others, &p.path)?;
            if p.encrypted && app.state::<super::macos_share::Shares>().active(&label) {
                return Err("请先停止共享，再打开加密画板。".into());
            }
        }
        if let Some(path) = &draft { available(others, path)?; }
        s.bind(previous_id.as_deref(), file_id.as_deref(), draft)?;
        if let Some(file) = &s.current { record_file(&app, &label, file); }
        Ok(s.current.as_ref().map(|p| p.path.clone()))
    }).await?;
    update_title(&window, path.as_deref());
    Ok(())
}

#[tauri::command]
pub async fn desktop_checkpoint(webview: Webview, request: Request<'_>) -> Result<Value, String> {
    let (args, data) = parse(request)?;
    run(webview, move |s, _| s.checkpoint(&drafts_root()?, args, data)).await
}

#[tauri::command]
pub async fn desktop_save_project(webview: Webview, request: Request<'_>) -> Result<Value, String> {
    let (args, data) = parse(request)?;
    if args.password.is_some() {
        super::macos::authorize(&webview)?;
        ensure_not_shared(&webview)?;
    }
    let chosen = if args.mode.as_deref() == Some("choose") {
        let selected = match args.prepared.clone() {
            Some(ticket) => Some(crate::attachment_files::take_save(&webview, ticket)?),
            None => panel(&webview, Some(name(args.suggested_name.as_deref().unwrap_or_default())), false).await?,
        };
        let Some(path) = selected else {
            return Ok(Value::Null);
        };
        if !path.extension().is_some_and(|s| s.eq_ignore_ascii_case("mgcanvas")) { return Err("请选择 .mgcanvas 文件。".into()); }
        Some(path)
    } else { None };
    let app = webview.app_handle().clone();
    let label = webview.label().to_owned();
    let dir = webview.path().desktop_dir().map_err(message)?;
    let window = webview.window();
    let (info, path) = run(webview, move |s, others| {
        if args.password.is_some() && app.state::<super::macos_share::Shares>().active(&label) {
            return Err("请先停止共享，再加密画板。".into());
        }
        if let Some(path) = &chosen { available(others, path)?; }
        let previous = s.current.as_ref().map(|p| (p.id.clone(), p.path.clone()));
        let info = s.save(&dir, args, data, chosen)?;
        let original_path = previous.as_ref().map(|(_, path)| path);
        if let Some(file) = s.current.as_ref().filter(|p| Some(&p.path) != original_path) {
            // Rename keeps the existing file ID. Save As creates a new one and
            // both paths must remain in the recent list.
            if let Some((_, old)) = previous.filter(|(id, _)| *id == file.id) {
                let settings = app.state::<ProjectSettings>();
                settings.renamed(&old, &file.path);
                let _ = settings.flush();
            }
            record_file(&app, &label, file);
            return Ok((info, Some(file.path.clone())));
        }
        Ok((info, None))
    }).await?;
    if let Some(path) = path { update_title(&window, Some(&path)); }
    Ok(info)
}

#[tauri::command]
pub async fn desktop_project_update(webview: Webview, file_id: String, request: Value) -> Result<Value, String> {
    run(webview, move |s, _| {
        let file = s.current.as_mut().filter(|p| p.id == file_id).ok_or(SWITCHED)?;
        let current = json!({"kind":"current"});
        let next = stamp(&file.path);
        let accept = request["kind"] == "accept";
        if !accept && next.is_some() && next == file.stamp { return Ok(current); }
        let Some(revision) = version(&file.path, file.disk_limit())? else {
            return Ok(if accept { Value::Null } else { json!({"kind":"deleted"}) });
        };
        if accept && request["revision"] != hex(revision) { return Ok(Value::Null); }
        // As on Windows, require an explicit reopen for a different sealed
        // version. An external password change must never trigger auto-reload.
        if file.base != revision && (file.encrypted || encrypted_path(&file.path)?) {
            return Ok(if accept { Value::Null } else { json!({"kind":"invalid","revision":hex(revision)}) });
        }
        if !accept && file.base != revision {
            return Ok(json!({"kind":"changed", "revision":hex(revision), "hasData":request["read"] == true}));
        }
        file.base = revision;
        file.stamp = next;
        Ok(current)
    }).await
}

#[tauri::command]
pub async fn desktop_drafts(webview: Webview, draft_id: Option<String>, password: Option<Password>,
    action: Option<String>, modified: Option<u64>, deleted: Option<u64>) -> Result<Response, String> {
    run(webview, move |s, others| {
        let dir = drafts_root()?;
        if let Some(action) = action {
            use super::desktop_storage::{move_note, now, trashed};
            let result = match action.as_str() {
                "trash" => json!(trashed(&dir, now())?),
                "move" => {
                    let id = draft_id.ok_or(CHANGED)?;
                    let path = draft_path(&dir, &id)?;
                    available(others, &path)?;
                    if s.draft.as_ref().is_some_and(|(p, _)| p == &path) {return Err(CHANGED.into());}
                    move_note(&dir, &id, modified.ok_or(CHANGED)?, deleted, now())?;
                    json!(true)
                }
                _ => return Err(CHANGED.into()),
            };
            return Ok(Response::new(result.to_string()));
        }
        if let Some(id) = draft_id {
            available(others, &draft_path(&dir, &id)?)?;
            let data = read(&draft_path(&dir, &id)?, RECOVERY_LIMIT)?.ok_or(CHANGED)?;
            let recovery = if data.starts_with(ENCRYPTED_MAGIC) {
                desktop_encryption::read_private_draft(&data, password.as_ref().ok_or("ENCRYPTED_DRAFT")?).map_err(|e| e.message)?
            } else {
                let (None, record) = decode_recovery(&data).ok_or(CHANGED)? else { return Err(CHANGED.into()); };
                record
            };
            let meta = serde_json::to_vec(&json!({"draft":recovery.draft, "copyOnly":true})).map_err(message)?;
            let mut bytes = ((meta.len() as u32).to_le_bytes()).to_vec();
            bytes.extend(meta);
            bytes.extend(recovery.contents);
            return Ok(Response::new(bytes));
        }
        let mut list = Vec::new();
        if dir.try_exists().map_err(message)? {
            for entry in fs::read_dir(&dir).map_err(message)?.flatten() {
                let path = entry.path();
                let Some(id) = path.file_stem().and_then(|n| n.to_str()) else { continue; };
                if draft_path(&dir, id).ok().as_ref() != Some(&path)
                    || s.draft.as_ref().is_some_and(|(p, _)| p == &path)
                    || available(others, &path).is_err()
                {
                    continue;
                }
                let Ok(meta) = entry.metadata() else { continue; };
                if !meta.is_file() { continue; }
                let Ok(time) = meta.modified() else { continue; };
                list.push(json!({"id":id, "size":meta.len(), "modified":time.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()}));
            }
        }
        list.sort_by_key(|item| std::cmp::Reverse(item["modified"].as_u64()));
        // Return JSON through Tauri, including the empty list.
        Ok(Response::new(serde_json::to_string(&list).map_err(message)?))
    }).await
}

#[tauri::command]
pub async fn desktop_close_project(webview: Webview, keep_draft: bool) -> Result<(), String> {
    let window = webview.window();
    if !keep_draft {
        run(webview, |s, _| {
            s.clear_draft();
            if let Some(file) = &mut s.current { file.clear_recovery(); }
            Ok(())
        }).await?;
    }
    window.destroy().map_err(message)
}

pub fn forget(window: &tauri::Window) {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    app.state::<Projects>().opened.lock().unwrap().remove(&label);
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(mut sessions) = app.state::<Projects>().sessions.lock() { sessions.remove(&label); }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(value: Value) -> WriteArgs {
        serde_json::from_value(value).unwrap()
    }

    fn open(session: &mut Session, path: &Path) -> String {
        let info = session.select(path.to_owned()).unwrap();
        let id = info["fileId"].as_str().unwrap();
        session.bind(None, Some(id), None).unwrap();
        id.into()
    }

    const PASSWORD: &str = "test-only-password-in-测试";
    const NEXT_PASSWORD: &str = "modified-for-test-only";
    const FIRST: &[u8] = b"PK\x03\x04test-private-first-attachment";
    const LAST: &[u8] = b"PK\x03\x04test-private-latest-attachment";

    fn encrypted_copy(dir: &Path, s: &mut Session) -> (PathBuf, String) {
        let path = dir.join("加密 副本 #1.mgcanvas");
        let write = args(json!({"fileId":s.current.as_ref().map(|p| &p.id), "mode":"choose","password":PASSWORD}));
        let saved = s.save(dir, write, Some(FIRST.into()), Some(path.clone())).unwrap();
        assert_eq!(saved["encrypted"], true);
        assert_sealed(&path);
        (path, saved["fileId"].as_str().unwrap().to_owned())
    }

    fn assert_sealed(path: &Path) {
        let bytes = fs::read(path).unwrap();
        assert!(bytes.starts_with(ENCRYPTED_MAGIC));
        let out = String::from_utf8_lossy(&bytes);
        assert!(!out.contains("test-private") && !out.contains("draft-secret") && !out.contains(PASSWORD));
    }

    #[test]
    fn encrypted_save_as_checkpoint_password_rotation_and_reopen() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        crate::desktop_storage::initialize(dir.join("profile"));
        let original = dir.join("明文 原件.mgcanvas");
        fs::write(&original, b"original").unwrap();
        let mut s = Session::default();
        open(&mut s, &original);
        let (path, id) = encrypted_copy(dir, &mut s);
        let before = fs::read(&path).unwrap();
        let side = recovery_path(&path);
        let mut pending = Session::default();
        let picked = pending.select(path.clone()).unwrap();
        assert!(pending.bind(None, picked["fileId"].as_str(), None).is_err());
        assert_eq!(fs::read(&original).unwrap(), b"original");
        let checkpoint = s.checkpoint(dir, args(json!({"fileId":id})), Some(LAST.into())).unwrap();
        assert_sealed(&side);
        assert!(!path.with_extension(RECOVERY).exists());
        let mut recovering = Session::default();
        recovering.select(path.clone()).unwrap();
        let info = recovering.pending.as_mut().unwrap().unlock(&PASSWORD.to_owned().into()).unwrap();
        assert_eq!(info["recovery"]["key"], checkpoint["checkpoint"]);
        let rotate = |s: &mut Session, old: &str| s.save(dir, args(json!({
            "fileId":id, "mode":"current", "password":NEXT_PASSWORD,"oldPassword":old
        })), Some(LAST.into()), None);
        assert!(rotate(&mut s, PASSWORD).is_err());
        assert_eq!(before, fs::read(&path).unwrap());
        let receipt = args(json!({"mode":"current","fileId":id,"checkpoint":checkpoint["checkpoint"]}));
        s.save(dir, receipt, None, None).unwrap();
        assert!(!side.exists());
        assert_sealed(&path);
        let stable = fs::read(&path).unwrap();
        assert_eq!(s.current.as_ref().unwrap().archive(stable.clone()).unwrap(), LAST);
        assert!(rotate(&mut s, NEXT_PASSWORD).is_err());
        assert_eq!(fs::read(&path).unwrap(), stable);
        rotate(&mut s, PASSWORD).unwrap();
        let mut reopened = Session::default();
        let picked = reopened.select(path.clone()).unwrap();
        let f = reopened.pending.as_mut().unwrap();
        assert!(f.unlock(&PASSWORD.to_owned().into()).is_err());
        assert!(f.key.is_none());
        f.unlock(&NEXT_PASSWORD.to_owned().into()).unwrap();
        reopened.bind(None, picked["fileId"].as_str(), None).unwrap();
        let f = reopened.current.unwrap();
        assert_eq!(f.archive(fs::read(&path).unwrap()).unwrap(), LAST);
        assert!(f.archive(stable).is_err());
        assert_sealed(&path);
    }

    #[test]
    fn encrypted_draft_fallback_and_recovery_preserve_foreign_files() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let mut writer = Session::default();
        let (path, id) = encrypted_copy(dir, &mut writer);
        let side = recovery_path(&path);
        fs::write(&side, b"another session").unwrap();
        let checkpoint = |s: &mut Session| s.checkpoint(dir, args(json!({
            "fileId":id,"draftId":"draft-fallback","draft":{"value":"draft-secret"}
        })), Some(LAST.into())).unwrap();
        assert!(checkpoint(&mut writer)["warning"].is_string());
        assert_eq!(fs::read(&side).unwrap(), b"another session");
        let fallback = draft_path(dir, "draft-fallback").unwrap();
        assert_sealed(&fallback);
        let pass: Password = PASSWORD.to_owned().into();
        let recovered = desktop_encryption::read_private_draft(&fs::read(&fallback).unwrap(), &pass).unwrap();
        assert!(recovered.copy_only);
        assert_eq!(recovered.contents, LAST);
        fs::remove_file(&side).unwrap();
        assert!(checkpoint(&mut writer)["warning"].is_null());
        assert!(!fallback.exists());
        assert_sealed(&side);
        let mut reader = Session::default();
        reader.select(path.clone()).unwrap();
        let result = reader.pending.as_mut().unwrap().unlock(&pass).unwrap();
        assert_eq!(result["recovery"]["copyOnly"], false);
        assert_eq!(result["recovery"]["draft"]["value"], "draft-secret");
        fs::write(&path, b"interrupted").unwrap();
        let picked = reader.select(path.clone()).unwrap();
        let result = reader.pending.as_mut().unwrap().unlock(&pass).unwrap();
        assert_eq!(result["hasData"], false);
        assert_eq!(result["recovery"]["copyOnly"], true);
        assert!(reader.bind(None, picked["fileId"].as_str(), None).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"interrupted");
        assert_sealed(&side);
    }

    #[test]
    fn only_the_latest_confirmed_checkpoint_can_replace_the_open_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("中文 画板 #1.mgcanvas");
        fs::write(&path, b"original").unwrap();
        let mut s = Session::default();
        let id = open(&mut s, &path);
        let save = |s: &mut Session, receipt: &Value| {
            s.save(dir.path(), args(json!({"fileId":id, "mode":"current", "checkpoint":receipt})), None, None)
        };
        let first = s.checkpoint(dir.path(), args(json!({"fileId":id})), Some(b"first".to_vec())).unwrap();
        let draft = s.checkpoint(dir.path(), args(json!({"fileId":id,"draft":{"value":"草稿"}})), None).unwrap();
        assert!(draft["checkpoint"].is_null());
        assert!(save(&mut s, &first["checkpoint"]).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"original");
        let last = s.checkpoint(dir.path(), args(json!({"fileId":id})), Some(b"last".to_vec())).unwrap();
        save(&mut s, &last["checkpoint"]).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"last");
        assert!(!recovery_path(&path).exists());
    }

    #[test]
    fn an_external_edit_or_deletion_keeps_both_versions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("board.mgcanvas");
        fs::write(&path, b"initial").unwrap();
        let mut s = Session::default();
        let id = open(&mut s, &path);
        let saved = s.checkpoint(dir.path(), args(json!({"fileId":id})), Some(b"local".to_vec())).unwrap();
        let save = |s: &mut Session| s.save(dir.path(), args(json!({
            "fileId":id, "mode":"current", "checkpoint":saved["checkpoint"]
        })), None, None);
        fs::write(&path, b"outside").unwrap();
        assert!(save(&mut s).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"outside");
        fs::remove_file(&path).unwrap();
        assert!(save(&mut s).is_err());
        assert!(!path.exists());
        let journal = fs::read(recovery_path(&path)).unwrap();
        assert_eq!(decode_recovery(&journal).unwrap().1.contents, b"local");
    }

    #[test]
    fn automatic_names_skip_existing_files_and_recovery_records() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("流程 图.mgcanvas");
        fs::write(&path, b"existing").unwrap();
        fs::write(dir.path().join("流程 图 (2).mgcanvas-recovery"), b"keep").unwrap();
        let mut s = Session::default();
        let info = s.save(dir.path(), args(json!({"mode":"automatic","suggestedName":"流程 图"})),
            Some(b"new".to_vec()), None).unwrap();
        assert_eq!(info["fileName"], "流程 图 (3).mgcanvas");
        assert_eq!(fs::read(&path).unwrap(), b"existing");
        assert!(draft_path(dir.path(), "draft-../path").is_err());
        assert!(!name("../../outside").contains('/'));
        assert_eq!(name("CON"), "未命名");
        assert!(name(&"汉".repeat(110)).len() <= 220);
        let renamed = s.save(dir.path(), args(json!({
            "mode":"automatic", "fileId":info["fileId"],"suggestedName":"修改 名称"
        })), Some(b"renamed".to_vec()), None).unwrap();
        assert_eq!(renamed["fileName"], "修改 名称.mgcanvas");
        assert_eq!(fs::read(dir.path().join("修改 名称.mgcanvas")).unwrap(), b"renamed");
    }

    #[test]
    fn reservations_cover_another_name_for_the_same_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("设计 图 #1.MGCANVAS");
        let alias = dir.path().join("同一份.mgcanvas");
        fs::write(&path, b"content").unwrap();
        fs::hard_link(&path, &alias).unwrap();
        let mut sessions = Windows::default();
        let session = sessions.entry("first".into()).or_default();
        let info = session.select(path.clone()).unwrap();
        assert!(available(&sessions, &alias).is_err());
        sessions.get_mut("first").unwrap().bind(None, info["fileId"].as_str(), None).unwrap();
        assert!(available(&sessions, &alias).is_err());
        assert!(available(&sessions, &dir.path().join("unrelated.mgcanvas")).is_ok());
    }

    #[test]
    fn rename_keeps_the_id_and_replaces_history_but_save_as_preserves_both_paths() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("原 名.mgcanvas");
        let new = dir.path().join("工作 副本.mgcanvas");
        let other = dir.path().join("另存.mgcanvas");
        fs::write(&old, b"original").unwrap();
        let mut session = Session::default();
        let id = open(&mut session, &old);
        let config = dir.path().join("prefs.json");
        let settings = ProjectSettings::load(Some(config.clone()));
        settings.remember(&old);
        let info = session.save(dir.path(), args(json!({
            "mode":"rename", "fileId":id, "suggestedName":"工作 副本"
        })), None, None).unwrap();
        assert_eq!(info["fileId"], id);
        assert!(!old.exists());
        settings.renamed(&old, &new);
        let copy = session.save(dir.path(), args(json!({
            "mode":"choose", "fileId":id
        })), Some(b"copy".to_vec()), Some(other.clone())).unwrap();
        assert_ne!(copy["fileId"], id);
        settings.remember(&other);
        settings.flush().unwrap();
        assert_eq!(fs::read(&new).unwrap(), b"original");
        assert_eq!(ProjectSettings::load(Some(config)).recent_projects(), vec![other, new]);
    }

    #[test]
    fn selecting_or_failing_to_bind_another_file_does_not_redirect_a_save() {
        let dir = tempfile::tempdir().unwrap();
        let one = dir.path().join("one.mgcanvas");
        let two = dir.path().join("two.mgcanvas");
        fs::write(&one, b"one").unwrap();
        fs::write(&two, b"two").unwrap();
        let mut s = Session::default();
        let id = open(&mut s, &one);
        let pending = s.select(two.clone()).unwrap();
        fs::write(&two, b"changed").unwrap();
        assert!(s.bind(Some(&id), pending["fileId"].as_str(), None).is_err());
        s.save(dir.path(), args(json!({"mode":"current","fileId":id})), Some(b"saved".to_vec()), None).unwrap();
        assert_eq!(fs::read(&one).unwrap(), b"saved");
        assert_eq!(fs::read(&two).unwrap(), b"changed");
        let alias = dir.path().join("alias.mgcanvas");
        fs::hard_link(&one, &alias).unwrap();
        let others = Windows::from([("main".into(), s)]);
        assert!(available(&others, &alias).is_err());
        assert!(available(&others, &two).is_ok());
    }
}
