//! External files remain outside the project. A path in a board is not read permission.
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    sync::{LazyLock, Mutex},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Manager, Webview,
};
#[cfg(windows)]
use {
    crate::desktop_windows::{ProjectWindow, Workbenches},
    std::sync::Arc,
};

const INVALID: &str = "附件位置无效或操作已取消。";
const DENIED: &str = "请重新选择附件或授权附件文件夹。";
const MISSING: &str = "缺少源文件";
const BUSY: &str = "源文件正在更新，请稍后重试。";
fn error(e: impl ToString) -> String {
    e.to_string()
}

#[derive(Default)]
struct WindowFiles {
    allowed: HashSet<PathBuf>,
    #[cfg(windows)]
    probe: Option<Arc<()>>,
    #[cfg(windows)]
    watching: HashMap<PathBuf, (Vec<Vec<u16>>, crate::desktop_project_watch::CancelWatch)>,
    save: Option<(String, PathBuf)>,
    export: Option<Export>,
    completed: Option<PathBuf>,
}
struct Export {
    id: String,
    target: PathBuf,
    folder: bool,
    staging: tempfile::TempDir,
}
static WINDOWS: LazyLock<Mutex<HashMap<String, WindowFiles>>> = LazyLock::new(Default::default);
fn with<T>(label: &str, f: impl FnOnce(&mut WindowFiles) -> T) -> T {
    f(WINDOWS.lock().unwrap().entry(label.to_owned()).or_default())
}
pub fn clear(label: &str) {
    WINDOWS.lock().unwrap().remove(label);
}

struct Probe {
    label: String,
    #[cfg(windows)]
    token: Arc<()>,
}

impl Probe {
    #[cfg(any(windows, test))]
    fn start(label: &str, _files: &mut WindowFiles) -> Self {
        Self {
            label: label.to_owned(),
            #[cfg(windows)]
            token: _files.probe.insert(Arc::new(())).clone(),
        }
    }

    // Reserve the probe before waiting for the project file lock. A standby
    // window can reuse "main", so a label alone is not an instance identity.
    #[cfg(windows)]
    fn begin(
        label: &str,
        windows: &Workbenches,
        owner: &Arc<ProjectWindow>,
        action: &Action,
    ) -> Result<Option<Self>, String> {
        let mut files = WINDOWS.lock().unwrap();
        if !windows.get(label).is_some_and(|w| Arc::ptr_eq(&w, owner)) {
            return Err(INVALID.into());
        }
        match action {
            Action::Reset => {
                files.remove(label);
            }
            Action::Suspend => {
                if let Some(w) = files.get_mut(label) {
                    w.probe = None;
                    w.watching.clear();
                }
            }
            Action::Probe { .. } => {
                return Ok(Some(Self::start(
                    label,
                    files.entry(label.to_owned()).or_default(),
                )))
            }
            _ => unreachable!(),
        }
        Ok(None)
    }

    fn current<T>(&self, f: impl FnOnce(&mut WindowFiles) -> T) -> Option<T> {
        #[cfg(windows)]
        {
            let mut files = WINDOWS.lock().unwrap();
            let w = files.get_mut(&self.label)?;
            Arc::ptr_eq(w.probe.as_ref()?, &self.token).then(|| f(w))
        }
        #[cfg(target_os = "macos")]
        Some(with(&self.label, f))
    }
}
fn clean(path: &Path) -> PathBuf {
    #[cfg(windows)]
    if let Some(s) = path.to_str() {
        if let Some(s) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(s);
        }
    }
    path.to_owned()
}
fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && name != "."
        && name != ".."
        && !name.ends_with(['.', ' '])
        && !name.contains([':', '/', '\\', '\0', '<', '>', '"', '|', '?', '*'])
        && !name.chars().any(char::is_control)
        && !matches!(
            name.split('.')
                .next()
                .unwrap()
                .to_ascii_uppercase()
                .as_str(),
            "CON"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        )
}
fn local(path: &Path) -> bool {
    #[cfg(windows)]
    if !matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
    {
        return false;
    }
    path.is_absolute()
        && !path
            .components()
            .any(|part| matches!(part, Component::ParentDir | Component::CurDir))
}
fn regular(path: &Path) -> Result<(), String> {
    if !local(path) {
        return Err(INVALID.into());
    }
    let resolved = path.canonicalize().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            MISSING.to_string()
        } else {
            BUSY.to_string()
        }
    })?;
    if clean(&resolved) != path || !resolved.is_file() {
        return Err(DENIED.into());
    }
    Ok(())
}
fn grant(label: &str, path: PathBuf) -> Result<PathBuf, String> {
    let path = clean(&path);
    if !local(&path) {
        return Err(INVALID.into());
    }
    let path = clean(&path.canonicalize().map_err(error)?);
    regular(&path)?;
    with(label, |s| s.allowed.insert(path.clone()));
    Ok(path)
}
// Persist only a digest for the exact pair of user-selected board and file.
fn marker(dir: &Path, board: &Path, path: &Path) -> PathBuf {
    let bytes = serde_json::to_vec(&(board, path)).unwrap_or_default();
    let hash = ring::digest::digest(&ring::digest::SHA256, &bytes);
    dir.join(
        hash.as_ref()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>(),
    )
}
fn permitted(probe: &Probe, dir: &Path, board: Option<&Path>, path: &Path) -> bool {
    if !local(path) {
        return false;
    }
    let Some(allowed) = probe.current(|w| w.allowed.contains(path)) else {
        return false;
    };
    if allowed {
        return true;
    }
    if board.is_some_and(|b| marker(dir, b, path).is_file()) {
        return probe
            .current(|s| s.allowed.insert(path.to_owned()))
            .is_some();
    }
    false
}

#[cfg(windows)]
#[derive(Deserialize)]
pub struct DropRequest {
    mg_attachment: String,
}
#[cfg(windows)]
pub fn dropped(app: tauri::AppHandle, label: String, path: PathBuf, request: DropRequest) {
    if request.mg_attachment.len() > 64 {
        return;
    }
    if let Some(host) = app.get_webview_window(&label).filter(|h| {
        h.url()
            .is_ok_and(|u| crate::workbench_menu::workbench_page(&u))
    }) {
        let data = json!([request.mg_attachment, grant(&label, path).ok()]);
        let _ = host.eval(format!(
            "window.dispatchEvent(new CustomEvent('mg-attachment-file',{{detail:{data}}}))"
        ));
    }
}

async fn picker(
    view: &Webview,
    folder: bool,
    name: Option<String>,
    start: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    #[cfg(windows)]
    {
        use crate::desktop_project::{choose_path, ProjectDialog};
        let purpose = if folder {
            ProjectDialog::AttachmentFolder
        } else if let Some(stem) = name {
            ProjectDialog::Save(format!("{stem}.mgcanvas"))
        } else {
            ProjectDialog::AttachmentFile
        };
        choose_path(view.window(), purpose, start).await
    }
    #[cfg(target_os = "macos")]
    {
        let _ = start;
        crate::macos_project::attachment_picker(view, folder, name).await
    }
}
pub fn take_save(view: &Webview, id: String) -> Result<PathBuf, String> {
    with(view.label(), |w| {
        w.save.take().filter(|(t, _)| *t == id).map(|(_, p)| p)
    })
    .ok_or_else(|| INVALID.into())
}
pub fn stage_board(view: &Webview, id: &str) -> Result<PathBuf, String> {
    with(view.label(), |w| {
        let job = w.export.as_ref().filter(|e| e.id == id).ok_or(INVALID)?;
        Ok(job
            .staging
            .path()
            .join(job.target.file_name().ok_or(INVALID)?))
    })
}

// A file may be replaced by renaming a sibling. Group the exact names by
// directory and bound the number of blocking OS waits per window. Probes
// cover overflow, missing directories, unsupported volumes and other hosts.
#[cfg(windows)]
fn subscribe(probe: &Probe, host: Webview, paths: Vec<PathBuf>) {
    use crate::desktop_project_watch::ProjectWatch;
    use std::os::windows::ffi::OsStrExt;
    let mut groups: std::collections::BTreeMap<PathBuf, Vec<Vec<u16>>> = Default::default();
    for path in paths {
        if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
            groups
                .entry(parent.to_owned())
                .or_default()
                .push(name.encode_wide().collect());
        }
    }
    probe.current(|w| {
        w.watching
            .retain(|dir, (names, _)| groups.get(dir) == Some(names));
        for (dir, names) in groups.into_iter().take(8) {
            if w.watching.contains_key(&dir) || w.watching.len() >= 8 {
                continue;
            }
            let Ok((watch, cancel)) = ProjectWatch::new() else {
                break;
            };
            w.watching.insert(dir.clone(), (names.clone(), cancel));
            let target = host.clone();
            let _ = std::thread::Builder::new()
                .name("attachment-watch".into())
                .spawn(move || {
                    let _ = watch.watch_names(&dir, &names, None, || {
                        target
                            .eval("window.dispatchEvent(new Event('mg-attachment-change'))")
                            .is_ok()
                    });
                });
        }
    });
}
fn stamp(file: &fs::Metadata) -> (u64, u128, u128) {
    let time = |t: std::io::Result<std::time::SystemTime>| {
        t.ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos())
    };
    (file.len(), time(file.modified()), time(file.created()))
}
fn stable_copy(path: &Path, out: &mut impl Write, limit: u64) -> Result<(), String> {
    regular(path)?;
    let file = File::open(path).map_err(|_| BUSY)?;
    let before = stamp(&file.metadata().map_err(error)?);
    if before.0 > limit {
        return Err("文件过大，可使用引用并打包到文件夹。".into());
    }
    let count = std::io::copy(&mut file.take(limit.saturating_add(1)), out).map_err(error)?;
    regular(path)?;
    if count != before.0 || stamp(&fs::metadata(path).map_err(error)?) != before {
        return Err(BUSY.into());
    }
    Ok(())
}
// Some removable volumes have no hard links. On those volumes a new
// destination is opened exclusively and verified before publishing the board.
fn verify_copy(left: &Path, right: &Path) -> Result<(), String> {
    let mut a = File::open(left).map_err(error)?;
    let mut b = File::open(right).map_err(error)?;
    let mut block = vec![0; 65536];
    let mut other = vec![0; 65536];
    loop {
        let count = a.read(&mut block).map_err(error)?;
        if count == 0 {
            return if b.read(&mut other[..1]).map_err(error)? == 0 {
                Ok(())
            } else {
                Err(BUSY.into())
            };
        }
        b.read_exact(&mut other[..count]).map_err(error)?;
        if block[..count] != other[..count] {
            return Err(BUSY.into());
        }
    }
}
fn publish(job: Export) -> Result<PathBuf, String> {
    let board = job
        .staging
        .path()
        .join(job.target.file_name().ok_or(INVALID)?);
    if !board.is_file() {
        return Err(INVALID.into());
    }
    let dir = job.target.parent().ok_or(INVALID)?;
    if job.folder {
        if dir.try_exists().map_err(error)? {
            return Err("目标文件夹已存在。".into());
        }
        fs::rename(job.staging.path(), dir).map_err(error)?;
    } else {
        // Publish the board last. Never replace an existing source or sibling.
        let mut created = Vec::new();
        let result = (|| -> Result<(), String> {
            let mut paths = fs::read_dir(job.staging.path())
                .map_err(error)?
                .map(|e| e.map(|f| f.path()))
                .collect::<Result<Vec<_>, _>>()
                .map_err(error)?;
            paths.sort_by_key(|p| p == &board);
            for path in paths {
                let dest = dir.join(path.file_name().ok_or(INVALID)?);
                if fs::hard_link(&path, &dest).is_ok() {
                    created.push(dest);
                } else {
                    let mut file = File::create_new(&dest).map_err(|e| {
                        if e.kind() == std::io::ErrorKind::AlreadyExists {
                            "目标文件已存在，请选择新位置或勾选打包。".to_owned()
                        } else {
                            error(e)
                        }
                    })?;
                    created.push(dest.clone());
                    std::io::copy(&mut File::open(&path).map_err(error)?, &mut file)
                        .map_err(error)?;
                    file.sync_all().map_err(error)?;
                    verify_copy(&path, &dest)?;
                }
            }
            Ok(())
        })();
        if result.is_err() {
            for p in created {
                let _ = fs::remove_file(p);
            }
        }
        result?;
    }
    Ok(job.target)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn start_probe(label: &str) -> Probe {
        with(label, |files| Probe::start(label, files))
    }

    #[cfg(windows)]
    #[test]
    fn late_probe_cannot_restore_closed_window_grants() {
        let temp = tempfile::tempdir().unwrap();
        let root = clean(&temp.path().canonicalize().unwrap());
        let board = root.join("plan.mgcanvas");
        let source = root.join("file.csv");
        File::create_new(marker(&root, &board, &source)).unwrap();
        let label = "attachment-probe-close";
        let probe = start_probe(label);
        clear(label);
        assert!(!permitted(&probe, &root, Some(&board), &source));
        assert!(!WINDOWS.lock().unwrap().contains_key(label));
    }

    #[cfg(windows)]
    #[test]
    fn only_latest_probe_can_change_window_state() {
        let label = "attachment-probe-reuse";
        let windows = Workbenches::default();
        windows.register(label.to_owned());
        let first = windows.get(label).unwrap();
        let probe_action = || Action::Probe {
            paths: vec![],
            remember: false,
        };
        let begin = |action| Probe::begin(label, &windows, &first, &action).unwrap();
        let stale = begin(probe_action()).unwrap();
        let current = begin(probe_action()).unwrap();
        let (_watch, cancel) = crate::desktop_project_watch::ProjectWatch::new().unwrap();
        let folder = PathBuf::from("latest");
        current
            .current(|w| w.watching.insert(folder.clone(), (vec![], cancel)))
            .unwrap();
        assert!(stale.current(|w| w.watching.clear()).is_none());
        assert!(with(label, |w| w.watching.contains_key(&folder)));
        begin(Action::Suspend);
        assert!(with(label, |w| w.watching.is_empty()));
        assert!(current.current(|_| ()).is_none());
        let resumed = begin(probe_action()).unwrap();
        begin(Action::Reset);
        let reset = begin(probe_action()).unwrap();
        assert!(resumed.current(|_| ()).is_none());
        windows.remove(label);
        clear(label);
        windows.register(label.to_owned());
        let next = windows.get(label).unwrap();
        let fresh = Probe::begin(label, &windows, &next, &probe_action())
            .unwrap()
            .unwrap();
        assert!(reset.current(|_| ()).is_none());
        assert!(Probe::begin(label, &windows, &first, &probe_action()).is_err());
        assert!(fresh.current(|_| ()).is_some());
        clear(label);
    }

    #[test]
    fn require_permission_for_exact_board_and_path() {
        let temp = tempfile::tempdir().unwrap();
        let root = clean(&temp.path().canonicalize().unwrap());
        let board = root.join("plan.mgcanvas");
        let other = root.join("other.mgcanvas");
        let source = root.join("报价.csv");
        let label = "attachment-grant-test";
        let probe = start_probe(label);
        assert!(!permitted(&probe, &root, Some(&board), &source));
        fs::write(&source, b"today").unwrap();
        grant(label, source.clone()).unwrap();
        assert!(permitted(&probe, &root, Some(&board), &source));
        File::create_new(marker(&root, &board, &source)).unwrap();
        clear(label);
        let probe = start_probe(label);
        assert!(!permitted(&probe, &root, Some(&other), &source));
        assert!(permitted(&probe, &root, Some(&board), &source));
        clear(label);
        for bad in ["..", "", ".", "CON.txt", "data:stream", "a/b", "report."] {
            assert!(!safe_name(bad));
        }
    }
    #[test]
    fn reads_replacements_and_detects_missing_files_and_limits() {
        let temp = tempfile::tempdir().unwrap();
        let source = clean(&temp.path().canonicalize().unwrap()).join("data.bin");
        let mut result = Vec::new();
        assert_eq!(stable_copy(&source, &mut result, 10).unwrap_err(), MISSING);
        fs::write(&source, b"old").unwrap();
        stable_copy(&source, &mut result, 10).unwrap();
        assert_eq!(result, b"old");
        fs::remove_file(&source).unwrap();
        fs::write(&source, b"updated").unwrap();
        result.clear();
        assert!(stable_copy(&source, &mut result, 4).is_err());
        assert!(result.is_empty());
        stable_copy(&source, &mut result, u64::MAX).unwrap();
        assert_eq!(result, b"updated");
    }
    #[test]
    fn exports_publish_flat_without_overwriting_or_leaving_partial_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let job = |folder: bool| {
            let staging = tempfile::tempdir_in(root).unwrap();
            fs::write(staging.path().join("a.csv"), b"copy").unwrap();
            fs::write(staging.path().join("b.csv"), b"copy").unwrap();
            fs::write(staging.path().join("plan.mgcanvas"), b"board").unwrap();
            let target = if folder {
                root.join("bundle")
            } else {
                root.to_owned()
            }
            .join("plan.mgcanvas");
            Export {
                id: "test".into(),
                target,
                folder,
                staging,
            }
        };
        let path = publish(job(true)).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"board");
        assert_eq!(fs::read(root.join("bundle/a.csv")).unwrap(), b"copy");
        assert_eq!(fs::read_dir(root.join("bundle")).unwrap().count(), 3);
        assert!(publish(job(true)).is_err());
        fs::write(root.join("b.csv"), b"original").unwrap();
        assert!(publish(job(false)).is_err());
        assert!(!root.join("a.csv").exists());
        assert!(!root.join("plan.mgcanvas").exists());
        assert_eq!(fs::read(root.join("b.csv")).unwrap(), b"original");
        fs::remove_file(root.join("b.csv")).unwrap();
        publish(job(false)).unwrap();
        verify_copy(&root.join("bundle/b.csv"), &root.join("b.csv")).unwrap();
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Base,
    Reset,
    Suspend,
    Pick,
    Folder {
        paths: Vec<String>,
    },
    Probe {
        paths: Vec<PathBuf>,
        remember: bool,
    },
    Prepare {
        id: String,
        name: String,
        save: bool,
        pack: bool,
    },
    Finish {
        id: String,
        commit: bool,
    },
    Reveal,
}
#[tauri::command]
pub async fn attachment_action(webview: Webview, action: Action) -> Result<Value, String> {
    let label = webview.label().to_owned();
    #[cfg(windows)]
    let (board, probe) = {
        let state = crate::workbench::authorize(&webview)?;
        let probe = if matches!(
            action,
            Action::Probe { .. } | Action::Suspend | Action::Reset
        ) {
            Probe::begin(&label, &webview.state::<Workbenches>(), &state, &action)?
        } else {
            None
        };
        let files = state.files.lock().await;
        (files.current.as_ref().map(|file| file.path.clone()), probe)
    };
    #[cfg(target_os = "macos")]
    let board = crate::macos_project::attachment_board(&webview).await?;
    let start = board.as_ref().and_then(|p| p.parent().map(Path::to_owned));
    let grants = webview
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("attachment-grants");
    match action {
        Action::Base => Ok(
            json!({"path":board.as_deref().map(clean),"desktop":webview.path().desktop_dir().ok()}),
        ),
        Action::Reset | Action::Suspend => {
            #[cfg(target_os = "macos")]
            if matches!(action, Action::Reset) {
                clear(&label);
            }
            Ok(Value::Null)
        }
        Action::Pick => {
            let Some(path) = picker(&webview, false, None, start).await? else {
                return Ok(Value::Null);
            };
            Ok(json!(grant(&label, path)?))
        }
        Action::Folder { paths } => {
            let Some(dir) = picker(&webview, true, None, start).await? else {
                return Ok(Value::Null);
            };
            tauri::async_runtime::spawn_blocking(move || {
                let root = clean(&dir.canonicalize().map_err(error)?);
                let mut found = HashMap::new();
                for rel in paths {
                    if !rel.split('/').all(safe_name) {
                        continue;
                    }
                    let path = root.join(&rel);
                    if regular(&path).is_ok() {
                        with(&label, |w| w.allowed.insert(path.clone()));
                        found.insert(rel, path);
                    }
                }
                Ok(json!(found))
            })
            .await
            .map_err(error)?
        }
        Action::Probe { paths, remember } => tauri::async_runtime::spawn_blocking(move || {
            #[cfg(windows)]
            let probe = probe.ok_or(INVALID)?;
            #[cfg(target_os = "macos")]
            let probe = Probe { label };
            let mut states = Vec::new();
            #[cfg(windows)]
            let mut watched = Vec::new();
            for path in paths {
                if !permitted(&probe, &grants, board.as_deref(), &path) {
                    states.push(json!({"error":"denied"}));
                    continue;
                }
                if remember {
                    if let Some(b) = &board {
                        let _ = fs::create_dir_all(&grants);
                        let grant = marker(&grants, b, &path);
                        #[cfg(windows)]
                        let _ = probe.current(|_| File::create_new(grant));
                        #[cfg(target_os = "macos")]
                        let _ = File::create_new(grant);
                    }
                }
                let status = match regular(&path).and_then(|_| fs::metadata(&path).map_err(error)) {
                    Ok(m) => {
                        #[cfg(windows)]
                        watched.push(path.clone());
                        let (size, modified, created) = stamp(&m);
                        json!({"size":size,"revision":format!("{size}:{modified}:{created}")})
                    }
                    Err(e) if e == MISSING => json!({"error":"missing"}),
                    Err(e) if e == DENIED => json!({"error":"denied"}),
                    Err(_) => json!({"error":"busy"}),
                };
                states.push(status);
            }
            #[cfg(windows)]
            subscribe(&probe, webview, watched);
            Ok(Value::Array(states))
        })
        .await
        .map_err(error)?,
        Action::Prepare {
            id,
            name,
            save,
            pack,
        } => {
            if !safe_name(&name) || !safe_name(&format!("{name}.mgcanvas")) || id.len() != 36 {
                return Err(INVALID.into());
            }
            let Some(chosen) = picker(&webview, pack, (!pack).then(|| name.clone()), start).await?
            else {
                return Ok(Value::Null);
            };
            if !local(&clean(&chosen)) {
                return Err(INVALID.into());
            }
            if save && !pack {
                with(&label, |w| w.save = Some((id, chosen.clone())));
                return Ok(json!(clean(&chosen)));
            }
            let (dir, target) = if pack {
                let mut folder = chosen.join(&name);
                for n in 2..10000 {
                    if !folder.try_exists().map_err(error)? {
                        break;
                    }
                    folder = chosen.join(format!("{name} ({n})"));
                }
                (chosen, folder.join(format!("{name}.mgcanvas")))
            } else {
                (chosen.parent().ok_or(INVALID)?.to_owned(), chosen)
            };
            if target.try_exists().map_err(error)? {
                return Err("请选择未占用的新文件名。".into());
            }
            let staging = tempfile::tempdir_in(dir).map_err(error)?;
            let reply = json!(clean(&target));
            with(&label, |w| {
                w.export = Some(Export {
                    id,
                    target,
                    folder: pack,
                    staging,
                })
            });
            Ok(reply)
        }
        Action::Finish { id, commit } => {
            let job =
                with(&label, |w| w.export.take().filter(|job| job.id == id)).ok_or(INVALID)?;
            if !commit {
                return Ok(Value::Null);
            }
            let path = tauri::async_runtime::spawn_blocking(move || publish(job))
                .await
                .map_err(error)??;
            with(&label, |w| w.completed = path.parent().map(Path::to_owned));
            Ok(json!(path))
        }
        Action::Reveal => {
            let path = with(&label, |w| w.completed.clone()).ok_or(INVALID)?;
            #[cfg(windows)]
            let app = "explorer.exe";
            #[cfg(target_os = "macos")]
            let app = "/usr/bin/open";
            std::process::Command::new(app)
                .arg(path)
                .spawn()
                .map_err(error)?;
            Ok(Value::Null)
        }
    }
}

// A length-prefixed request keeps arbitrary file names out of HTTP headers.
#[derive(Deserialize)]
struct Transfer {
    extract: Option<bool>,
    source: Option<PathBuf>,
    ticket: Option<String>,
    name: Option<String>,
}
#[tauri::command]
pub async fn attachment_data(webview: Webview, request: Request<'_>) -> Result<Response, String> {
    if !webview
        .url()
        .is_ok_and(|u| crate::workbench_menu::workbench_page(&u))
    {
        return Err(DENIED.into());
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err(INVALID.into());
    };
    let size = u32::from_le_bytes(data.get(..4).ok_or(INVALID)?.try_into().unwrap()) as usize;
    let (header, body) = data[4..].split_at_checked(size).ok_or(INVALID)?;
    let transfer: Transfer = serde_json::from_slice(header).map_err(error)?;
    let label = webview.label().to_owned();
    let payload = body.to_vec();
    let destination = if transfer.extract == Some(true) {
        let name = transfer
            .name
            .clone()
            .filter(|n| safe_name(n))
            .ok_or(INVALID)?;
        #[cfg(windows)]
        let selected = {
            use crate::{
                desktop_documents::DocumentExportFormat,
                desktop_project::{choose_path, ProjectDialog},
            };
            choose_path(
                webview.window(),
                ProjectDialog::ExportDocument(DocumentExportFormat::Attachment, name),
                None,
            )
            .await?
        };
        #[cfg(target_os = "macos")]
        let selected = crate::macos::attachment_destination(&webview, name).await?;
        let Some(path) = selected else {
            return Ok(Response::new(Vec::<u8>::new()));
        };
        if !local(&clean(&path)) || path.try_exists().map_err(error)? {
            return Err("请选择未占用的新文件名。".into());
        }
        Some(path)
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || {
        if transfer
            .source
            .as_ref()
            .is_some_and(|p| !with(&label, |w| w.allowed.contains(p)))
        {
            return Err(String::from(DENIED));
        }
        if let Some(dest) = destination {
            let mut temp =
                tempfile::NamedTempFile::new_in(dest.parent().ok_or(INVALID)?).map_err(error)?;
            if let Some(source) = transfer.source {
                stable_copy(&source, &mut temp, u64::MAX)?;
            } else {
                temp.write_all(&payload).map_err(error)?;
                if fs::read(temp.path()).map_err(error)? != payload {
                    return Err(INVALID.into());
                }
            }
            temp.as_file().sync_all().map_err(error)?;
            temp.persist_noclobber(&dest).map_err(error)?;
            let path = grant(&label, dest)?;
            return Ok(Response::new(path.to_string_lossy().as_bytes().to_vec()));
        }
        if let Some(id) = transfer.ticket {
            let name = transfer.name.filter(|n| safe_name(n)).ok_or(INVALID)?;
            let dest = with(&label, |w| {
                w.export
                    .as_ref()
                    .filter(|e| e.id == id)
                    .map(|e| e.staging.path().join(name))
            })
            .ok_or(INVALID)?;
            let mut file = File::create_new(&dest).map_err(error)?;
            if let Some(source) = transfer.source {
                stable_copy(&source, &mut file, u64::MAX)?;
                file.sync_all().map_err(error)?;
                regular(&source)?;
                verify_copy(&source, &dest)?;
            } else {
                file.write_all(&payload).map_err(error)?;
                file.sync_all().map_err(error)?;
                if fs::read(&dest).map_err(error)? != payload {
                    return Err(INVALID.into());
                }
            }
            Ok(Response::new(Vec::<u8>::new()))
        } else {
            let mut bytes = Vec::new();
            stable_copy(
                &transfer.source.ok_or(INVALID)?,
                &mut bytes,
                mg_canvas_desktop::project_wire::ASSET_LIMIT as u64,
            )?;
            Ok(Response::new(bytes))
        }
    })
    .await
    .map_err(error)?
}
