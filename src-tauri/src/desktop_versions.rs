//! Optional per-user versions are kept separately from projects and recovery
//! journals. The workbench only receives opaque IDs, never filesystem authority.
use super::*;

const HISTORY_EXT: &str = "mgcanvas-history";
const NAME: &str = "name.txt";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    id: String,
    board_id: String,
    file_name: String,
    time: u64,
    size: u64,
    encrypted: bool,
}

fn regular_directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| {
        meta.is_dir() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
    })
}

fn valid_id(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

pub fn board_id(path: &Path) -> String {
    if History::is_copy(path) {
        if let Some(id) = path
            .parent()
            .and_then(Path::file_stem)
            .and_then(|s| s.to_str())
            .filter(|id| valid_id(id))
        {
            return id.to_owned();
        }
    }
    // ProjectLocation already resolves the path before binding. Keep every
    // filename code unit, including case in case-sensitive directories. Unicode
    // uppercasing would merge distinct names, e.g. Straße and STRASSE.
    use std::path::{Component, Prefix};
    let mut bytes = Vec::new();
    let skip = match path.components().next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::VerbatimUNC(..) => {
                bytes.extend_from_slice(b"\\\0\\\0");
                r"\\?\UNC\".len()
            }
            Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => {
                bytes.extend_from_slice(&[letter.to_ascii_uppercase(), 0, b':', 0]);
                prefix.as_os_str().len() // ASCII drive prefix, with or without \\?\
            }
            _ => 0,
        },
        _ => 0,
    };
    bytes.extend(
        path.as_os_str()
            .encode_wide()
            .skip(skip)
            .flat_map(u16::to_le_bytes),
    );
    hex(digest(&bytes))
}

fn unavailable() -> Failure {
    Failure::new("INVALID", "找不到此历史版本，或副本已损坏。")
}

fn check_root(directory: &Path) -> Result<(), Failure> {
    if !regular_directory(directory) {
        return Err(unavailable());
    }
    Ok(())
}

fn anchor(directory: &Path, key: &str) -> PathBuf {
    directory.join(key).with_extension("mgcanvas")
}

fn checked_entry(directory: &Path, id: &str) -> Result<(PathBuf, Vec<u8>), Failure> {
    let (key, name) = id.split_once(':').ok_or_else(unavailable)?;
    if !valid_id(key) {
        return Err(unavailable());
    }
    let (_, expected) = History::version_name(name).ok_or_else(unavailable)?;
    check_root(directory)?;
    let folder = anchor(directory, key).with_extension(HISTORY_EXT);
    check_root(&folder)?;
    let path = folder.join(name);
    let mut file = open_version(&path)?;
    let (bytes, version) = read_snapshot(&mut file, DISK_LIMIT)?;
    if bytes.is_empty()
        || hex(version.hash) != expected
        || !bytes.starts_with(ENCRYPTED_MAGIC)
            && (bytes.len() > PROJECT_LIMIT || !valid_project_bytes(&bytes))
    {
        return Err(unavailable());
    }
    Ok((path, bytes))
}

fn open_version(path: &Path) -> Result<fs::File, Failure> {
    let file = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
        .open(path)
        .map_err(Failure::io)?;
    if !regular_metadata(&file.metadata().map_err(Failure::io)?) {
        return Err(unavailable());
    }
    Ok(file)
}

pub fn read(
    directory: &Path,
    id: &str,
    password: Option<&Password>,
    sharing: bool,
) -> Result<Vec<u8>, Failure> {
    let (_, bytes) = checked_entry(directory, id)?;
    if !bytes.starts_with(ENCRYPTED_MAGIC) {
        return if password.is_none() {
            Ok(bytes)
        } else {
            Err(unavailable())
        };
    }
    if sharing {
        return Err(Failure::new("ENCRYPTED", "请先停止共享，再打开加密画板。"));
    }
    let password = password.ok_or_else(|| Failure::new("ENCRYPTED", "ENCRYPTED_VERSION"))?;
    let key = Key::unlock(password, &bytes, Purpose::Project)?;
    let clear = key.open(Purpose::Project, &bytes)?;
    if !clear.starts_with(b"PK\x03\x04") {
        return Err(desktop_encryption::invalid());
    }
    Ok(clear)
}

fn display_name(folder: &Path) -> Option<String> {
    let mut name = String::new();
    open_version(&folder.join(NAME))
        .ok()?
        .take(1025)
        .read_to_string(&mut name)
        .ok()?;
    (name.len() <= 1024
        && Path::new(&name).file_name()?.to_str()? == name
        && !name.chars().any(char::is_control))
    .then_some(name)
}

pub fn list(directory: &Path, board: Option<&str>) -> Result<Vec<Entry>, Failure> {
    if !directory.try_exists().map_err(Failure::io)? {
        return Ok(Vec::new());
    }
    check_root(directory)?;
    let folders = if let Some(key) = board {
        if !valid_id(key) {
            return Err(unavailable());
        }
        vec![anchor(directory, key).with_extension(HISTORY_EXT)]
    } else {
        fs::read_dir(directory)
            .map_err(Failure::io)?
            .flatten()
            .map(|e| e.path())
            .collect()
    };
    let mut out = Vec::new();
    for folder in folders {
        if folder.extension().is_none_or(|ext| ext != HISTORY_EXT) || !regular_directory(&folder) {
            continue;
        }
        let Some(key) = folder
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|id| valid_id(id))
        else {
            continue;
        };
        let title = display_name(&folder).unwrap_or_else(|| format!("画板-{}.mgcanvas", &key[..8]));
        let entries = match fs::read_dir(&folder) {
            Ok(entries) => entries,
            // One inaccessible board must not hide all the others.
            Err(_) if board.is_none() => continue,
            Err(error) => return Err(Failure::io(error)),
        };
        for item in entries.flatten() {
            let name = item.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            let Some((time, _)) = History::version_name(name) else {
                continue;
            };
            let Ok(mut file) = open_version(&item.path()) else {
                continue;
            };
            let Ok(meta) = file.metadata() else { continue };
            if meta.len() == 0 || meta.len() > DISK_LIMIT as u64 {
                continue;
            }
            let mut header = [0; 8];
            if meta.len() >= 8 && file.read_exact(&mut header).is_err() {
                continue;
            }
            let encrypted = &header == ENCRYPTED_MAGIC;
            out.push(Entry {
                id: format!("{key}:{name}"),
                board_id: key.to_owned(),
                file_name: if encrypted {
                    format!("加密画板-{}.mgcanvas", &key[..8])
                } else {
                    title.clone()
                },
                time,
                size: meta.len(),
                encrypted,
            });
        }
    }
    out.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.time));
    Ok(out)
}

impl ProjectFile {
    // Import exact on-disk snapshots under their original timestamps. Cleanup is
    // separate, explicit and never removes a pinned or unverified file.
    pub fn migrate_history(&self, directory: &Path, cleanup: bool) -> Result<usize, Failure> {
        let _project = lock_project(&self.path)?;
        self.verify()?;
        let source = self.path.with_extension(HISTORY_EXT);
        if !source.try_exists().map_err(Failure::io)? {
            return Ok(0);
        }
        check_root(&source)?;
        fs::create_dir_all(directory).map_err(Failure::io)?;
        check_root(directory)?;
        let destination = anchor(directory, &board_id(&self.path));
        let _lock = lock_project(&destination)?;
        let target = destination.with_extension(HISTORY_EXT);
        fs::create_dir_all(&target).map_err(Failure::io)?;
        check_root(&target)?;
        let mut imported = 0;
        for item in fs::read_dir(&source).map_err(Failure::io)? {
            let path = item.map_err(Failure::io)?.path();
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let Some((_, hash)) = History::version_name(name) else {
                continue;
            };
            let out = target.join(name);
            if cleanup {
                if source
                    .join(format!("keep-v1-{hash}.ref"))
                    .try_exists()
                    .unwrap_or(true)
                    || path
                        .with_extension(RECOVERY_EXT)
                        .try_exists()
                        .unwrap_or(true)
                    || path
                        .with_extension("mgcanvas-tail")
                        .try_exists()
                        .unwrap_or(true)
                    || recovery_path(&path).try_exists().unwrap_or(true)
                {
                    continue;
                }
                let Ok(mut local) = open_version(&out) else {
                    continue;
                };
                let version = hash_snapshot(&mut local, DISK_LIMIT)?;
                if hex(version.hash) != hash {
                    continue;
                }
                let mut original = managed_file(&path, false)?;
                if hex(hash_snapshot(&mut original, DISK_LIMIT)?.hash) != hash {
                    continue;
                }
                delete_open_file(&original).map_err(Failure::io)?;
                imported += 1;
                continue;
            }
            if out.try_exists().map_err(Failure::io)? {
                continue;
            }
            let mut file = open_version(&path)?;
            let (bytes, rev) = read_snapshot(&mut file, DISK_LIMIT)?;
            if hex(rev.hash) != hash
                || (!bytes.starts_with(ENCRYPTED_MAGIC)
                    && (self.encrypted() || !valid_project_bytes(&bytes)))
            {
                continue;
            }
            stage_output(&out, &bytes)?
                .publish_new_durably()
                .map_err(Failure::io)?;
            imported += 1;
        }
        if cleanup && imported > 0 {
            // An empty folder may be removed. Never recurse or touch user files.
            let _ = fs::remove_dir(&source);
        }
        if !cleanup && imported > 0 && !self.encrypted() {
            let label = target.join(NAME);
            if !label.try_exists().map_err(Failure::io)? {
                if let Some(name) = self.path.file_name().and_then(|s| s.to_str()) {
                    stage_output(&label, name.as_bytes())?
                        .publish_new_durably()
                        .map_err(Failure::io)?;
                }
            }
        }
        Ok(imported)
    }

    // Only the successfully published bytes can enter the version store.
    // A concurrent external change causes a warning, never a stale backup.
    pub fn archive_version(&self, directory: &Path) -> Result<(), Failure> {
        fs::create_dir_all(directory).map_err(Failure::io)?;
        check_root(directory)?;
        let destination = anchor(directory, &board_id(&self.path));
        let _writer = lock_project(&destination)?;
        let expected = self.revision.ok_or_else(project_changed)?;
        let mut source = verified_file(&self.path, Some(expected), self.disk_limit())?
            .ok_or_else(project_changed)?;
        History::store_version(&destination, &mut source, expected.hash).map_err(Failure::io)?;
        if !self.encrypted() {
            let label = destination.with_extension(HISTORY_EXT).join(NAME);
            if !label.try_exists().map_err(Failure::io)? {
                if let Some(name) = self.path.file_name().and_then(|name| name.to_str()) {
                    stage_output(&label, name.as_bytes())?
                        .publish_new_durably()
                        .map_err(Failure::io)?;
                }
            }
        }
        Ok(())
    }
}

// Recent files can point to a folder that was deleted as a whole. Never use
// this fallback for save targets, which still require a canonical parent.
pub fn resolve_for_open(
    path: PathBuf,
    directory: Option<PathBuf>,
) -> Result<ProjectLocation, Failure> {
    ProjectLocation::resolve(path.clone()).or_else(|error| {
        if path.try_exists().is_ok_and(|found| !found)
            && directory.is_some_and(|dir| {
                list(&dir, Some(&board_id(&path))).is_ok_and(|items| !items.is_empty())
            })
        {
            Ok(ProjectLocation::at_canonical_path(path))
        } else {
            Err(error)
        }
    })
}

// Preserve the normal sidecar recovery route. The independent store is a
// fallback when the OS cannot supply the main project or its recovery file.
pub fn open_with_fallback(
    id: String,
    path: PathBuf,
    directory: Option<PathBuf>,
) -> Result<(ProjectFile, Option<Vec<u8>>, Option<Recovery>), Failure> {
    let result = ProjectFile::open_bytes(id.clone(), path.clone());
    let Some(directory) = directory else {
        return result;
    };
    if History::is_copy(&path) {
        return result;
    }
    let encrypted = match &result {
        Ok((_, _, Some(_))) => return result,
        Ok((file, _, _)) if file.encrypted() => {
            if !file.truncated_main() {
                return result;
            }
            true
        }
        Ok((_, Some(bytes), _)) if !bytes.iter().all(u8::is_ascii_whitespace) => return result,
        _ => {
            encrypted_path(&path).unwrap_or(false)
                || encrypted_path(&recovery_path(&path)).unwrap_or(false)
        }
    };
    if let Ok(entries) = list(&directory, Some(&board_id(&path))) {
        let protected = encrypted || entries.first().is_some_and(|v| v.encrypted);
        for entry in entries {
            if protected && !entry.encrypted {
                continue;
            }
            let Ok((copy_path, bytes)) = checked_entry(&directory, &entry.id) else {
                continue;
            };
            if bytes.starts_with(ENCRYPTED_MAGIC) {
                return Ok((
                    ProjectFile::locked_version(id, copy_path, bytes),
                    None,
                    None,
                ));
            }
            if protected {
                continue;
            }
            let copy = Recovery {
                contents: bytes,
                draft: None,
                copy_only: true,
            };
            return Ok((ProjectFile::new(id, copy_path), None, Some(copy)));
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_preserve_distinct_windows_names_but_normalize_drive_and_unc_prefixes() {
        let key = |name: &str| board_id(Path::new(name));
        assert_ne!(key(r"C:\Straße.mgcanvas"), key(r"C:\STRASSE.mgcanvas"));
        assert_ne!(key(r"C:\Board.mgcanvas"), key(r"C:\board.mgcanvas"));
        assert_eq!(key(r"c:\Straße.mgcanvas"), key(r"\\?\C:\Straße.mgcanvas"));
        assert_eq!(
            key(r"\\server\share\画板.mgcanvas"),
            key(r"\\?\UNC\server\share\画板.mgcanvas")
        );
        let raw = |code| board_id(Path::new(&OsString::from_wide(&[code])));
        assert_ne!(raw(0xd800), raw(0xd801));
    }

    #[test]
    fn unicode_case_expansions_do_not_merge_histories_or_restore_a_different_board() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("versions");
        let mut files = Vec::new();
        for name in ["Straße.mgcanvas", "STRASSE.mgcanvas"] {
            let path = ProjectLocation::resolve(root.path().join(name))
                .unwrap()
                .path;
            let mut file = ProjectFile::new(name.to_owned(), path.clone());
            file.save(name).unwrap();
            file.archive_version(&dir).unwrap();
            files.push((path, name));
        }
        for (path, name) in files {
            let records = list(&dir, Some(&board_id(&path))).unwrap();
            assert_eq!(records.len(), 1);
            assert_eq!(records[0].file_name, name);
            fs::remove_file(&path).unwrap();
            let (_, _, recovery) =
                open_with_fallback("read".into(), path, Some(dir.clone())).unwrap();
            assert_eq!(recovery.unwrap().contents, name.as_bytes());
        }
    }

    #[test]
    fn ten_distinct_saved_versions_per_path_survive_original_deletion() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("versions");
        // The workbench resolves the parent even for a brand-new board. TEMP
        // itself can use a different spelling than its canonical directory.
        let path = ProjectLocation::resolve(root.path().join("测试.mgcanvas"))
            .unwrap()
            .path;
        let key = board_id(&path);
        let mut file = ProjectFile::new("file".into(), path.clone());
        for n in 0..12 {
            file.save(&format!("snapshot {n}")).unwrap();
            file.archive_version(&dir).unwrap();
        }
        assert_eq!(key, board_id(&path.canonicalize().unwrap()));
        let latest = list(&dir, Some(&key)).unwrap();
        assert_eq!(latest.len(), 10);
        assert_eq!(latest[0].file_name, "测试.mgcanvas");
        assert_eq!(
            read(&dir, &latest[9].id, None, false).unwrap(),
            b"snapshot 2"
        );
        file.archive_version(&dir).unwrap();
        assert_eq!(latest[0].id, list(&dir, None).unwrap()[0].id);
        file.save("snapshot 5").unwrap();
        file.archive_version(&dir).unwrap();
        let other = root.path().join("anotherfolder");
        fs::create_dir(&other).unwrap();
        let mut second = ProjectFile::new("second".into(), other.join("测试.mgcanvas"));
        second.save("another board").unwrap();
        second.archive_version(&dir).unwrap();
        fs::remove_file(&path).unwrap();
        let promoted = list(&dir, Some(&key)).unwrap();
        assert_eq!(list(&dir, None).unwrap().len(), 11);
        assert_eq!(promoted.len(), 10);
        assert_eq!(
            read(&dir, &promoted[0].id, None, false).unwrap(),
            b"snapshot 5"
        );
        let (copy, original, recovery) =
            open_with_fallback("open".into(), path.clone(), Some(dir.clone())).unwrap();
        assert_eq!(board_id(&copy.path), key);
        assert!(original.is_none() && copy.verify().is_err());
        let recovery = recovery.unwrap();
        assert!(recovery.copy_only);
        assert_eq!(recovery.contents, b"snapshot 5");
        assert!(!path.exists());
        fs::write(copy.path, b"broken").unwrap();
        assert!(read(&dir, &promoted[0].id, None, false).is_err());
        fs::write(&path, b"").unwrap();
        let (_, _, previous) = open_with_fallback("retry".into(), path.clone(), Some(dir)).unwrap();
        assert_eq!(previous.unwrap().contents, b"snapshot 11");
        assert_eq!(fs::metadata(path).unwrap().len(), 0);
    }

    #[test]
    fn corrupt_versions_cannot_consume_one_of_the_ten_good_slots() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("versions");
        let path = root.path().join("board.mgcanvas");
        let mut file = ProjectFile::new("file".into(), path);
        for n in 0..10 {
            file.save(&format!("snapshot {n}")).unwrap();
            file.archive_version(&dir).unwrap();
        }
        let list_before = list(&dir, None).unwrap();
        let (bad, _) = checked_entry(&dir, &list_before[0].id).unwrap();
        fs::write(&bad, b"changed").unwrap();
        file.save("snapshot 10").unwrap();
        file.archive_version(&dir).unwrap();
        assert_eq!(
            read(&dir, &list_before[9].id, None, false).unwrap(),
            b"snapshot 0"
        );
        file.save("snapshot 11").unwrap();
        file.archive_version(&dir).unwrap();
        assert!(read(&dir, &list_before[9].id, None, false).is_err());
        assert_eq!(fs::read(bad).unwrap(), b"changed");
        assert_eq!(
            list(&dir, None)
                .unwrap()
                .iter()
                .filter(|v| read(&dir, &v.id, None, false).is_ok())
                .count(),
            10
        );
    }

    #[test]
    fn protected_versions_keep_only_ciphertext_and_require_authentication() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("secret-title.mgcanvas");
        let dir = root.path().join("versions");
        let pass = Password::from("an example password".to_owned());
        let mut file = ProjectFile::new("file".into(), path.clone());
        let plaintext = b"PK\x03\x04secret text";
        file.save_with_password(plaintext, &pass, None).unwrap();
        file.archive_version(&dir).unwrap();
        let entries = list(&dir, None).unwrap();
        assert_eq!(entries.len(), 1);
        let entry = &entries[0];
        assert!(entry.encrypted && !entry.file_name.contains("secret-title"));
        let (copy, saved) = checked_entry(&dir, &entry.id).unwrap();
        assert_eq!(saved, fs::read(&path).unwrap());
        assert!(!copy.parent().unwrap().join(NAME).exists());
        assert_eq!(
            read(&dir, &entry.id, None, false).unwrap_err().message,
            "ENCRYPTED_VERSION"
        );
        assert!(read(&dir, &entry.id, Some(&pass), true).is_err());
        assert_eq!(
            read(&dir, &entry.id, Some(&pass), false).unwrap(),
            plaintext
        );
        fs::write(&path, ENCRYPTED_MAGIC).unwrap();
        let (mut copy, main, recovery) =
            open_with_fallback("recovered".into(), path.clone(), Some(dir)).unwrap();
        assert!(copy.encrypted() && main.is_none() && recovery.is_none());
        let (main, recovery, _) = copy.unlock(&pass).unwrap();
        let record = recovery.unwrap();
        assert!(main.is_none() && record.copy_only && copy.verify().is_err());
        assert_eq!(record.contents, plaintext);
        assert_eq!(fs::read(path).unwrap(), ENCRYPTED_MAGIC);
    }

    #[test]
    fn an_unavailable_store_or_unexpected_source_cannot_publish_or_modify_the_main_file() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        let dir = root.path().join("versions");
        let mut file = ProjectFile::new("file".into(), path.clone());
        file.save("published").unwrap();
        assert!(file.archive_version(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"published");
        file.archive_version(&dir).unwrap();
        let id = list(&dir, None).unwrap().remove(0).id;
        let (_, name) = id.split_once(':').unwrap();
        assert!(read(&dir, &format!("..:{name}"), None, false).is_err());
        assert!(read(&dir, &format!("{}:../{name}", board_id(&path)), None, false).is_err());
        fs::write(&path, b"external update").unwrap();
        assert!(file.archive_version(&dir).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external update");
        assert_eq!(list(&dir, None).unwrap().len(), 1);
        assert_eq!(read(&dir, &id, None, false).unwrap(), b"published");
    }

    #[test]
    fn recent_path_can_recover_after_its_whole_folder_is_gone() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("versions");
        let path = root.path().join("gone").join("board.mgcanvas");
        fs::create_dir(path.parent().unwrap()).unwrap();
        let mut file = ProjectFile::new("file".into(), path.clone());
        file.save("saved").unwrap();
        file.archive_version(&dir).unwrap();
        fs::rename(path.parent().unwrap(), root.path().join("moved")).unwrap();
        assert!(ProjectLocation::resolve(path.clone()).is_err());
        assert!(resolve_for_open(path.clone(), None).is_err());
        let opening = resolve_for_open(path.clone(), Some(dir.clone())).unwrap();
        let (_, _, recovery) = open_with_fallback("read".into(), opening.path, Some(dir)).unwrap();
        let recovery = recovery.unwrap();
        assert!(recovery.copy_only);
        assert_eq!(recovery.contents, b"saved");
        assert!(!path.parent().unwrap().exists());
    }

    #[test]
    fn a_newer_recovery_record_takes_precedence_over_saved_versions() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        let dir = root.path().join("versions");
        let mut file = ProjectFile::new("file".into(), path.clone());
        file.save("saved").unwrap();
        file.archive_version(&dir).unwrap();
        file.checkpoint("newer recovery", None).unwrap();
        fs::remove_file(&path).unwrap();
        let (_, main, record) = open_with_fallback("read".into(), path, Some(dir)).unwrap();
        let record = record.unwrap();
        assert!(main.is_none() && record.copy_only);
        assert_eq!(record.contents, b"newer recovery");
    }
}
