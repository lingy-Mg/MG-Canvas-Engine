//! Desktop recovery uses the configured local store. A legacy sidecar still owns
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
static ROOT: std::sync::RwLock<Option<PathBuf>> = std::sync::RwLock::new(None);
#[cfg(test)]
thread_local! { static ROOT: std::cell::RefCell<Option<PathBuf>> = const {std::cell::RefCell::new(None)}; }

#[cfg(test)]
pub fn initialize(dir: PathBuf) {
    install(dir.join("recovery"));
}

pub fn install(root: PathBuf) {
    let _ = fs::create_dir_all(root.join("projects"));
    #[cfg(not(test))]
    {
        *ROOT.write().unwrap() = Some(root);
    }
    #[cfg(test)]
    ROOT.with(|slot| *slot.borrow_mut() = Some(root));
}
pub fn drafts_root() -> Result<PathBuf, String> {
    #[cfg(not(test))]
    let dir = ROOT.read().unwrap().clone();
    #[cfg(test)]
    let dir = ROOT.with(|slot| slot.borrow().clone());
    dir.ok_or_else(|| "找不到恢复文件目录。".to_string())
}

pub fn local_root() -> Option<PathBuf> {
    drafts_root().ok().map(|path| path.join("projects"))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LocationAction {
    Choose,
    Default,
}

// Only the native folder picker can supply a new parent. A dedicated directory
// avoids interpreting an unrelated folder's contents as drafts or trash.
pub const CUSTOM_FOLDER: &str = "MG-Canvas-Recovery";

fn managed_record(folder: &str, name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".mgcanvas-recovery") else {
        return false;
    };
    match folder {
        "projects" => stem.len() == 64 && stem.bytes().all(|b| b.is_ascii_hexdigit()),
        "trash" => stem.split_once('-').is_some_and(|(stamp, id)| {
            stamp.len() == 13 && stamp.bytes().all(|b| b.is_ascii_digit()) && valid_draft_id(id)
        }),
        _ => valid_draft_id(stem),
    }
}

fn safe_dir(dir: &Path) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(dir)?;
    if !meta.is_dir() || !plain(&meta) {
        return Err(std::io::Error::other("恢复目录不能是链接或普通文件。"));
    }
    Ok(())
}

fn record_bytes(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::{Error, Read};
    let meta = fs::symlink_metadata(path)?;
    if !plain(&meta) || !meta.is_file() {
        return Err(Error::other("恢复记录必须是普通文件。"));
    }
    let limit = crate::desktop_recovery::RECOVERY_LIMIT;
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > limit
        || !(bytes.starts_with(b"MG-CANVAS-RECOVERY/")
            || bytes.starts_with(mg_canvas_desktop::project_wire::ENCRYPTED_MAGIC))
    {
        return Err(Error::other("发现无法识别的恢复记录，已保留原目录。"));
    }
    Ok(bytes)
}

struct Transfer {
    from: PathBuf,
    to: PathBuf,
    hash: crate::desktop_recovery::Revision,
    created: bool,
}
impl Transfer {
    fn copy(from: PathBuf, to: PathBuf) -> std::io::Result<Self> {
        use std::io::{Error, Write};
        let bytes = record_bytes(&from)?;
        let hash = crate::desktop_recovery::digest(&bytes);
        let created = !to.try_exists()?;
        if created {
            let mut temp = tempfile::NamedTempFile::new_in(to.parent().unwrap())?;
            temp.write_all(&bytes)?;
            temp.as_file()
                .set_modified(fs::metadata(&from)?.modified()?)?;
            temp.as_file().sync_all()?;
            mg_canvas_desktop::project_history::verify_written(temp.as_file_mut(), &[&bytes])?;
            temp.persist_noclobber(&to).map_err(|e| e.error)?;
        } else if record_bytes(&to)? != bytes {
            return Err(Error::other(
                "目标目录存在不同内容的同名记录，请选择其他文件夹。",
            ));
        }
        Ok(Self {
            from,
            to,
            hash,
            created,
        })
    }

    // Never discard a file which changed while the settings were being written.
    fn unchanged(&self, path: &Path) -> bool {
        record_bytes(path).is_ok_and(|b| crate::desktop_recovery::digest(&b) == self.hash)
    }

    fn remove_duplicate(&self, path: &Path) {
        if self.unchanged(&self.from) && self.unchanged(&self.to) {
            let _ = fs::remove_file(path);
        }
    }
}

// The host serializes this transition with every native checkpoint. Leave the
// previous store usable until all copies and the new preference are durable.
pub fn relocate(
    old: &Path,
    next: &Path,
    commit: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let mut transfers = Vec::new();
    let mut copy = || -> std::io::Result<()> {
        use std::io::{Error, Write};
        fs::create_dir_all(next)?;
        safe_dir(next)?;
        let source_exists = old.try_exists()?;
        if source_exists {
            safe_dir(old)?;
            let a = fs::canonicalize(old)?;
            let b = fs::canonicalize(next)?;
            if a == b {
                return Ok(());
            }
            if a.starts_with(&b) || b.starts_with(&a) {
                return Err(Error::other("请选择当前恢复目录以外的位置。"));
            }
        }
        for folder in ["", "projects", "trash"] {
            let dest = next.join(folder);
            fs::create_dir_all(&dest)?;
            safe_dir(&dest)?;
            let mut probe = tempfile::NamedTempFile::new_in(&dest)?;
            probe.write_all(b"MG")?;
            probe.as_file().sync_all()?;
            let src = old.join(folder);
            if !source_exists || !src.try_exists()? {
                continue;
            }
            safe_dir(&src)?;
            // Mapped drives, aliases and differently cased names can refer to
            // the same folder even if the canonical path strings differ.
            if src.join(probe.path().file_name().unwrap()).try_exists()? {
                continue;
            }
            for entry in fs::read_dir(src)? {
                let entry = entry?;
                let name = entry.file_name();
                if name
                    .to_str()
                    .is_some_and(|name| managed_record(folder, name))
                {
                    transfers.push(Transfer::copy(entry.path(), dest.join(name))?);
                }
            }
        }
        Ok(())
    };
    let prepared = copy().map_err(|e| e.to_string()).and_then(|_| {
        for transfer in &transfers {
            if !transfer.unchanged(&transfer.from) || !transfer.unchanged(&transfer.to) {
                return Err("迁移时恢复记录已变化，请重试。".into());
            }
        }
        commit()
    });
    if let Err(error) = prepared {
        for item in transfers.iter().filter(|item| item.created) {
            item.remove_duplicate(&item.to);
        }
        return Err(error);
    }
    install(next.to_owned());
    for item in transfers {
        item.remove_duplicate(&item.from);
    }
    Ok(())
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
