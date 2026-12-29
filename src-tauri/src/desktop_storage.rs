//! Desktop recovery is private to the app profile. A legacy sidecar still owns
//! its original path until it has been recovered or explicitly superseded.
#[cfg(not(windows))]
use crate::desktop_recovery::{digest, hex};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[cfg(not(test))]
static ROOT: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
#[cfg(test)]
thread_local! { static ROOT: std::cell::RefCell<Option<PathBuf>> = const {std::cell::RefCell::new(None)}; }

pub fn initialize(dir: PathBuf) {
    let root = dir.join("recovery").join("projects");
    // A missing profile must produce a visible save error, never a silent
    // switch back to writing recovery data alongside a shared document.
    let _ = fs::create_dir_all(&root);
    #[cfg(not(test))]
    let _ = ROOT.set(root);
    #[cfg(test)]
    ROOT.with(|slot| *slot.borrow_mut() = Some(root));
}
pub fn local_root() -> Option<PathBuf> {
    #[cfg(not(test))]
    return ROOT.get().cloned();
    #[cfg(test)]
    ROOT.with(|slot| slot.borrow().clone())
}
pub fn recovery_path(path: &Path) -> PathBuf {
    let legacy = path.with_extension("mgcanvas-recovery");
    // Version entries share the original's board ID for listing only.
    // Never substitute the active project's journal for an older snapshot.
    #[cfg(windows)]
    if mg_canvas_desktop::project_history::History::is_copy(path) {
        return legacy;
    }
    let Some(dir) = local_root() else {
        return legacy;
    };
    #[cfg(windows)]
    let key = crate::desktop_project::versions::board_id(path);
    #[cfg(not(windows))]
    let key = hex(digest(path.as_os_str().as_encoded_bytes()));
    let local = dir.join(key).with_extension("mgcanvas-recovery");
    if !local.try_exists().unwrap_or(true) && legacy.try_exists().unwrap_or(true) {
        legacy
    } else {
        local
    }
}

const MONTH: u64 = 30 * 24 * 60 * 60 * 1000;
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn modified(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .unwrap_or(UNIX_EPOCH)
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn plain(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !meta.is_symlink()
}
pub fn valid_draft_id(id: &str) -> bool {
    id.starts_with("draft-")
        && (7..=100).contains(&id.len())
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
fn trash(dir: &Path) -> Result<PathBuf, String> {
    let path = dir.join("trash");
    if let Ok(meta) = fs::symlink_metadata(&path) {
        if !meta.is_dir() || !plain(&meta) {
            return Err("回收站目录不可用。".into());
        }
    }
    Ok(path)
}
// Only process our own timestamped records. No arbitrary paths cross the bridge.
pub fn trashed(dir: &Path, clock: u64) -> Result<Vec<Value>, String> {
    let path = trash(dir)?;
    let mut rows = vec![];
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(rows);
    }
    for entry in fs::read_dir(path).map_err(|e| e.to_string())?.flatten() {
        let file = entry.path();
        let Some((time, id)) = file
            .file_name()
            .and_then(|s| s.to_str())
            .and_then(|s| s.strip_suffix(".mgcanvas-recovery"))
            .and_then(|s| s.split_once('-'))
        else {
            continue;
        };
        let Ok(deleted) = time.parse::<u64>() else {
            continue;
        };
        if !valid_draft_id(id) || deleted.to_string() != time || time.len() != 13 {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&file) else {
            continue;
        };
        if !meta.is_file() || !plain(&meta) {
            continue;
        }
        if clock.saturating_sub(deleted) >= MONTH && fs::remove_file(&file).is_ok() {
            continue;
        }
        rows.push(json!({"id":id,"modified":modified(&meta),"deleted":deleted,"size":meta.len()}));
    }
    rows.sort_by_key(|row| std::cmp::Reverse(row["deleted"].as_u64()));
    Ok(rows)
}
pub fn move_note(
    dir: &Path,
    id: &str,
    expected: u64,
    deleted: Option<u64>,
    clock: u64,
) -> Result<(), String> {
    if !valid_draft_id(id) {
        return Err("恢复文件编号无效。".into());
    }
    let folder = trash(dir)?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let live = dir.join(id).with_extension("mgcanvas-recovery");
    let bin = folder.join(format!(
        "{}-{id}.mgcanvas-recovery",
        deleted.unwrap_or(clock)
    ));
    let (from, to) = if deleted.is_some() {
        (bin, live)
    } else {
        (live, bin)
    };
    let meta = fs::symlink_metadata(&from).map_err(|e| e.to_string())?;
    if !meta.is_file()
        || !plain(&meta)
        || modified(&meta) != expected
        || to.try_exists().map_err(|e| e.to_string())?
    {
        return Err("笔记已改变，请刷新后重试。".into());
    }
    // Both locations are on the same volume. Refuse to replace an existing note.
    #[cfg(windows)]
    {
        fs::rename(from, to).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        fs::hard_link(&from, &to).map_err(|e| e.to_string())?;
        fs::remove_file(from).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn trash_is_reversible_and_only_expires_deleted_notes() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let live = dir.join("draft-test.mgcanvas-recovery");
        fs::write(&live, "note").unwrap();
        let stamp = modified(&fs::metadata(&live).unwrap());
        let t = now();
        assert!(move_note(dir, "draft-../x", stamp, None, t).is_err());
        assert!(move_note(dir, "draft-test", stamp + 1, None, t).is_err());
        move_note(dir, "draft-test", stamp, None, t).unwrap();
        assert!(!live.exists());
        assert_eq!(trashed(dir, t + MONTH - 1).unwrap().len(), 1);
        move_note(dir, "draft-test", stamp, Some(t), t).unwrap();
        assert_eq!(fs::read(&live).unwrap(), b"note");
        move_note(dir, "draft-test", stamp, None, t).unwrap();
        fs::write(&live, "newer").unwrap();
        assert!(move_note(dir, "draft-test", stamp, Some(t), t).is_err());
        assert!(trashed(dir, t + MONTH).unwrap().is_empty());
        assert_eq!(fs::read(live).unwrap(), b"newer");
    }
}
