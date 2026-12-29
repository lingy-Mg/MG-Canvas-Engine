//! Completed saves must not consume the only copy of the previous board.
//! Always copy the verified on-disk bytes (including ciphertext), never a
//! re-encoding. Hard links would be changed by the next in-place ZIP update.
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeSet, HashSet},
    fs::{self, File},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

// Allow space for the encrypted envelope above the archive limit.
const LIMIT: u64 = crate::project_wire::PROJECT_LIMIT as u64 + 1024 * 1024;
// Older recovery journals may carry base64 data plus a draft and splice frames.
const RECORD_LIMIT: u64 = crate::project_wire::PROJECT_WIRE_LIMIT as u64 + 4 * 1024 * 1024;

pub fn verify_written(file: &mut File, parts: &[&[u8]]) -> io::Result<()> {
    file.rewind()?;
    let mut buffer = [0u8; 64 * 1024];
    for part in parts {
        for expected in part.chunks(buffer.len()) {
            file.read_exact(&mut buffer[..expected.len()])?;
            if &buffer[..expected.len()] != expected {
                return Err(io::Error::other("写入内容与原数据不一致。"));
            }
        }
    }
    if file.read(&mut buffer)? != 0 {
        return Err(io::Error::other("写入文件长度不一致。"));
    }
    Ok(())
}

fn revision(file: &mut File) -> io::Result<[u8; 32]> {
    #[cfg(test)]
    tests::HASH_PASSES.with(|count| count.set(count.get() + 1));
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("请选择普通工程文件。"));
    }
    file.rewind()?;
    let mut hash = Sha256::new();
    if io::copy(&mut file.take(RECORD_LIMIT + 1), &mut hash)? > RECORD_LIMIT {
        return Err(io::Error::other("原文件过大，请另存为新文件。"));
    }
    Ok(hash.finalize().into())
}

fn regular(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
    }
    #[cfg(not(windows))]
    {
        !metadata.is_symlink()
    }
}

// Ignore files added or edited by the user. On Windows delete through the
// verified handle so a concurrent replacement can never be deleted instead.
fn verify_history(path: &Path, expected: &str, delete: bool) -> io::Result<bool> {
    let metadata = fs::symlink_metadata(path)?;
    if !regular(&metadata) || !metadata.is_file() {
        return Ok(false);
    }
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::{
            Foundation::GENERIC_READ,
            Storage::FileSystem::{DELETE, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ},
        };
        options
            .access_mode(if delete {
                GENERIC_READ | DELETE
            } else {
                GENERIC_READ
            })
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(FILE_SHARE_READ);
    }
    let mut file = options.open(path)?;
    if !regular(&file.metadata()?) || hex(revision(&mut file)?) != expected {
        return Ok(false);
    }
    if !delete {
        return Ok(true);
    }
    // A user may have opened the backup and started to edit it.
    if path.extension().is_some_and(|ext| ext == "mgcanvas")
        && path.with_extension("mgcanvas-recovery").try_exists()?
        || path.with_extension("mgcanvas-tail").try_exists()?
    {
        return Ok(false);
    }
    #[cfg(windows)]
    crate::desktop_control::delete_open_file(&file)?;
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::MetadataExt;
        let live = fs::symlink_metadata(path)?;
        let verified = file.metadata()?;
        if live.ino() == verified.ino() && live.dev() == verified.dev() {
            fs::remove_file(path)?;
        }
    }
    Ok(false)
}

fn hex(hash: [u8; 32]) -> String {
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}

struct Snapshot {
    stamp: u64,
    hash: String,
    path: PathBuf,
    verified: bool,
}

#[derive(Clone, Copy)]
enum Kind {
    Board,
    Recovery,
}

impl Kind {
    fn pattern(self) -> (&'static str, &'static str) {
        match self {
            Self::Board => ("backup-v1-", ".mgcanvas"),
            Self::Recovery => ("recovery-v1-", ".mgcanvas-recovery"),
        }
    }

    fn parse(self, name: &str) -> Option<(u64, &str)> {
        let (prefix, suffix) = self.pattern();
        let (stamp, hash) = name
            .strip_prefix(prefix)?
            .strip_suffix(suffix)?
            .split_once('-')?;
        if stamp.len() != 20
            || !stamp.bytes().all(|c| c.is_ascii_digit())
            || hash.len() != 64
            || !hash
                .bytes()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        {
            return None;
        }
        Some((stamp.parse().ok()?, hash))
    }
}

// A rapid series of successful autosaves must not age out the entire history
// in seconds. Keep actual time anchors even when undo returns to the same hash.
fn retained(versions: &[Snapshot]) -> BTreeSet<usize> {
    const HOUR: u64 = 3_600_000;
    const DAY: u64 = 24 * HOUR;
    let mut keep = BTreeSet::new();
    let Some(latest) = versions.last() else {
        return keep;
    };
    let mut hashes = HashSet::new();
    let mut hours = 0;
    for (index, version) in versions.iter().enumerate().rev() {
        if hashes.len() < 3 && hashes.insert(&version.hash) {
            keep.insert(index);
        }
        let first = |interval| {
            index == 0 || versions[index - 1].stamp / interval != version.stamp / interval
        };
        if hours < 2 && first(HOUR) {
            keep.insert(index);
            hours += 1;
        }
        if version.stamp / DAY == latest.stamp / DAY && first(DAY) {
            keep.insert(index);
        }
    }
    keep
}

/// Prepared copies survive a failed publication, but only the successful
/// publisher can retire older copies. Callers hold the project write lock.
pub struct History {
    kind: Kind,
    directory: PathBuf,
    versions: Vec<Snapshot>,
    replacing: bool,
    pins: HashSet<String>,
}

fn history_error(error: io::Error) -> io::Error {
    io::Error::other(format!(
        "无法保存画板历史，已停止写入。请另存到新位置。{error}"
    ))
}

impl History {
    #[cfg(windows)]
    pub fn version_name(name: &str) -> Option<(u64, &str)> {
        Kind::Board.parse(name)
    }

    // Independent opt-in versions are collected after the main file has
    // succeeded. They do not use or prune the project's adjacent history.
    #[cfg(windows)]
    pub fn store_version(path: &Path, source: &mut File, expected: [u8; 32]) -> io::Result<()> {
        const LIMIT_VERSIONS: usize = 10;
        let mut history = Self::open(path, Kind::Board, false)?;
        history.capture(expected, |out| {
            source.rewind()?;
            if io::copy(&mut source.take(LIMIT + 1), out)? > LIMIT {
                return Err(io::Error::other("原文件过大。"));
            }
            Ok(())
        })?;
        let mut hashes = HashSet::new();
        if history.versions.len() <= LIMIT_VERSIONS
            && history
                .versions
                .iter()
                .all(|v| hashes.insert(v.hash.clone()))
        {
            return Ok(());
        }
        // Count verified files only. Failed or interrupted writes cannot
        // displace a valid older copy. Undo promotes an older revision.
        hashes.clear();
        for entry in history.versions.iter_mut().rev() {
            if hashes.len() == LIMIT_VERSIONS || hashes.contains(&entry.hash) {
                // The delete handle verifies the complete file. If it cannot
                // be opened, report only failures for readable, valid copies.
                if let Err(error) = verify_history(&entry.path, &entry.hash, true) {
                    if entry.verify() {
                        return Err(error);
                    }
                }
            } else if entry.verify() {
                hashes.insert(entry.hash.clone());
            }
        }
        Ok(())
    }

    pub fn is_copy(path: &Path) -> bool {
        path.parent()
            .and_then(Path::extension)
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas-history"))
            && (path
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| Kind::Board.parse(name))
                .is_some()
                || path
                    .with_extension("mgcanvas-recovery")
                    .file_name()
                    .and_then(|name| name.to_str())
                    .and_then(|name| Kind::Recovery.parse(name))
                    .is_some())
    }

    fn open(path: &Path, kind: Kind, replacing: bool) -> io::Result<Self> {
        if Self::is_copy(path) {
            return Err(io::Error::other("历史副本不能直接覆盖，请另存到新位置。"));
        }
        let directory = path.with_extension("mgcanvas-history");
        let builder = fs::DirBuilder::new();
        #[cfg(unix)]
        let builder = {
            use std::os::unix::fs::DirBuilderExt;
            let mut builder = builder;
            builder.mode(0o700);
            builder
        };
        if let Err(error) = builder.create(&directory) {
            if error.kind() != io::ErrorKind::AlreadyExists {
                return Err(error);
            }
        }
        let metadata = fs::symlink_metadata(&directory)?;
        if !metadata.is_dir() || !regular(&metadata) {
            return Err(io::Error::other("历史记录目录已被占用。"));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if metadata.mode() & 0o022 != 0 {
                return Err(io::Error::other("历史记录目录可被其他用户写入。"));
            }
        }
        // tempfile's Windows publication uses Win32 paths. The timestamp and digest
        // can push the backup name over MAX_PATH even for ordinary project names.
        let directory = directory.canonicalize()?;
        let mut versions = Vec::new();
        let mut pins = HashSet::new();
        for entry in fs::read_dir(&directory)? {
            let entry = entry?;
            let name = entry.file_name();
            if let Some(hash) = name
                .to_str()
                .and_then(|s| s.strip_prefix("keep-v1-"))
                .and_then(|s| s.strip_suffix(".ref"))
            {
                if hash.len() == 64
                    && hash.bytes().all(|c| c.is_ascii_hexdigit())
                    && entry.file_type()?.is_file()
                    && entry.metadata()?.len() == 0
                {
                    pins.insert(hash.to_owned());
                }
                continue;
            }
            if let Some((stamp, hash)) = name.to_str().and_then(|name| kind.parse(name)) {
                if !entry.file_type()?.is_file() {
                    continue;
                }
                versions.push(Snapshot {
                    stamp,
                    hash: hash.to_owned(),
                    path: entry.path(),
                    verified: false,
                });
            }
        }

        versions.sort_unstable_by_key(|version| version.stamp);
        Ok(Self {
            kind,
            directory,
            versions,
            replacing,
            pins,
        })
    }

    fn capture(
        &mut self,
        expected: [u8; 32],
        write: impl FnOnce(&mut File) -> io::Result<()>,
    ) -> io::Result<()> {
        let hash = hex(expected);
        // An earlier identical file may be an hourly anchor. Keep its timestamp.
        let mut stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        if let Some(last) = self.versions.last_mut() {
            if last.hash == hash && last.verify() {
                return Ok(());
            }
            stamp = stamp.max(
                last.stamp
                    .checked_add(1)
                    .ok_or_else(|| io::Error::other("历史记录时间无效。"))?,
            );
        }
        let (prefix, suffix) = self.kind.pattern();
        let path = self
            .directory
            .join(format!("{prefix}{stamp:020}-{hash}{suffix}"));
        #[cfg(windows)]
        let mut stage = crate::desktop_control::stage_file(&self.directory)?;
        #[cfg(unix)]
        let mut stage = tempfile::NamedTempFile::new_in(&self.directory)?;
        write(stage.as_file_mut())?;
        stage.as_file().sync_all()?;
        if revision(stage.as_file_mut())? != expected {
            return Err(io::Error::other("备份回读校验失败。"));
        }
        #[cfg(windows)]
        crate::desktop_control::publish_new_stage(stage, &path)?;
        #[cfg(unix)]
        {
            stage.persist_noclobber(&path).map_err(|e| e.error)?;
            File::open(&self.directory)?.sync_all()?;
        }
        self.versions.push(Snapshot {
            stamp,
            hash,
            path,
            verified: true,
        });
        Ok(())
    }

    fn start(path: &Path, previous: Option<(&mut File, [u8; 32])>) -> io::Result<Self> {
        let mut history = Self::open(path, Kind::Board, previous.is_some())?;
        if let Some((file, expected)) = previous {
            // A failed publication may already have staged the next version.
            // Do not create another old/new pair on every retry.
            let hash = hex(expected);
            if !history
                .versions
                .iter_mut()
                .rev()
                .take(2)
                .any(|v| v.hash == hash && v.verify())
            {
                history.capture(expected, |out| {
                    file.rewind()?;
                    if io::copy(&mut file.take(LIMIT + 1), out)? > LIMIT {
                        return Err(io::Error::other("原文件过大。"));
                    }
                    Ok(())
                })?;
            }
        }
        Ok(history)
    }

    pub fn copy_for_rename(path: &Path, source: &mut File, expected: [u8; 32]) -> io::Result<()> {
        let mut history = Self::open(path, Kind::Board, false).map_err(history_error)?;
        history
            .capture(expected, |out| {
                source.rewind()?;
                io::copy(&mut source.take(LIMIT + 1), out)?;
                Ok(())
            })
            .map_err(history_error)
    }

    // A verified empty board can legitimately have many distinct encodings
    // (view changes, thumbnails, new encryption nonces). Keep the last version
    // before clearing outside normal rotation until a populated save succeeds.
    #[cfg(windows)]
    pub fn protect_before_clear(path: &Path, previous: [u8; 32]) -> io::Result<()> {
        let history = Self::open(path, Kind::Board, true).map_err(history_error)?;
        if history.pins.contains(&hex(previous))
            || history
                .versions
                .iter()
                .any(|v| history.pins.contains(&v.hash))
        {
            return Ok(());
        }
        let pin = history
            .directory
            .join(format!("keep-v1-{}.ref", hex(previous)));
        let stage = crate::desktop_control::stage_file(&history.directory)?;
        stage.as_file().sync_all()?;
        crate::desktop_control::publish_new_stage(stage, &pin).map_err(history_error)
    }

    #[cfg(windows)]
    pub fn resume_rotation(path: &Path) {
        let Ok(history) = Self::open(path, Kind::Board, true) else {
            return;
        };
        let empty_hash = hex(Sha256::digest([]).into());
        for pin in history.pins {
            let marker = history.directory.join(format!("keep-v1-{pin}.ref"));
            let _ = verify_history(&marker, &empty_hash, true);
        }
    }

    pub fn prepare(
        path: &Path,
        previous: Option<(&mut File, [u8; 32])>,
        next: [u8; 32],
        parts: &[&[u8]],
    ) -> io::Result<Self> {
        if parts
            .iter()
            .all(|part| part.iter().all(u8::is_ascii_whitespace))
        {
            return Err(io::Error::other("工程文件为空，已停止写入。"));
        }
        let mut history = Self::start(path, previous).map_err(history_error)?;
        history
            .capture(next, |out| {
                for part in parts {
                    out.write_all(part)?;
                }
                Ok(())
            })
            .map_err(history_error)?;
        Ok(history)
    }

    // A recovered or skipped sidecar belongs to an earlier session. Preserve the
    // original envelope (including any uncommitted text and encryption) before
    // handing that filename to a new writer. No copy per live journal frame.
    pub fn keep_recovery(path: &Path, file: &mut File, expected: [u8; 32]) -> io::Result<()> {
        let mut history = Self::open(path, Kind::Recovery, true).map_err(history_error)?;
        history
            .capture(expected, |out| {
                file.rewind()?;
                if io::copy(&mut file.take(RECORD_LIMIT + 1), out)? > RECORD_LIMIT {
                    return Err(io::Error::other("恢复记录过大。"));
                }
                Ok(())
            })
            .map_err(history_error)?;
        history.published();
        Ok(())
    }

    #[cfg(windows)]
    pub(crate) fn prepare_tail(
        path: &Path,
        file: &mut File,
        previous: [u8; 32],
        next: [u8; 32],
        offset: usize,
        tail: &[u8],
    ) -> io::Result<Self> {
        let mut history = Self::start(path, Some((file, previous))).map_err(history_error)?;
        history
            .capture(next, |out| {
                file.rewind()?;
                if io::copy(&mut file.take(offset as u64), out)? != offset as u64 {
                    return Err(io::Error::other("工程资源不完整。"));
                }
                out.write_all(tail)
            })
            .map_err(history_error)?;
        Ok(history)
    }

    pub fn published(mut self) {
        // A new project may be reusing a previous project's name.
        if !self.replacing {
            return;
        }
        // Do not count a damaged or unreadable file against a good snapshot's
        // retention slot. Skip historical hash scans while nothing can expire.
        let mut keep = self.selection();
        if keep.len() == self.versions.len() {
            return;
        }
        // Removing unselected files cannot change the newest distinct hashes,
        // time anchors, pins or recovery pair. Only a failed retention candidate
        // needs a full rescan. Otherwise hash old files only on the delete handle.
        if let Some(&invalid) = keep.iter().find(|&&i| !self.versions[i].verify()) {
            self.versions.remove(invalid);
            self.versions.retain_mut(Snapshot::verify);
            keep = self.selection();
        }
        for (index, old) in self.versions.iter().enumerate() {
            if !keep.contains(&index) {
                let _ = verify_history(&old.path, &old.hash, true);
            }
        }
    }

    fn selection(&self) -> BTreeSet<usize> {
        match self.kind {
            Kind::Recovery => {
                (self.versions.len().saturating_sub(2)..self.versions.len()).collect()
            }
            Kind::Board => {
                let mut keep = retained(&self.versions);
                for pin in &self.pins {
                    if let Some(index) = self.versions.iter().rposition(|v| &v.hash == pin) {
                        keep.insert(index);
                    }
                }
                keep
            }
        }
    }
}

impl Snapshot {
    fn verify(&mut self) -> bool {
        if !self.verified {
            self.verified = verify_history(&self.path, &self.hash, false).unwrap_or(false);
        }
        self.verified
    }
}

// macOS uses the system export panel rather than a bound Windows project.
// Keep this file operation independent from AppKit so it can be fault-tested.
#[cfg(any(target_os = "macos", test))]
pub fn export_board(path: &Path, bytes: &[u8]) -> io::Result<()> {
    const ENCRYPTED_MAGIC: &[u8] = b"\x89MGCE\r\n\x1a";
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::other("保存位置无效。"))?;
    let check_sidecars = || -> io::Result<()> {
        for extension in ["mgcanvas-recovery", "mgcanvas-tail"] {
            if path.with_extension(extension).try_exists()? {
                return Err(io::Error::other("目标工程有恢复文件，请另存到新位置。"));
            }
        }
        Ok(())
    };
    let open_target = || -> io::Result<Option<File>> {
        match fs::symlink_metadata(path) {
            Ok(meta) if meta.is_file() && regular(&meta) => File::open(path).map(Some),
            Ok(_) => Err(io::Error::other("请选择普通工程文件。")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    };
    check_sidecars()?;
    let previous = open_target()?;
    #[cfg(unix)]
    if let Some(file) = &previous {
        file.try_lock()
            .map_err(|_| io::Error::other("目标工程正在保存，请稍后重试。"))?;
    }
    let mut temp = tempfile::NamedTempFile::new_in(directory)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    verify_written(temp.as_file_mut(), &[bytes])?;
    let hash = Sha256::digest(bytes).into();
    let history = if let Some(mut file) = previous {
        let mut prefix = [0; 8];
        if file.metadata()?.len() >= 8 {
            file.read_exact(&mut prefix)?;
        }
        if prefix == ENCRYPTED_MAGIC || bytes.starts_with(ENCRYPTED_MAGIC) {
            return Err(io::Error::other("加密画板不能覆盖，请使用新文件名。"));
        }
        let expected = revision(&mut file)?;
        let history = History::prepare(path, Some((&mut file, expected)), hash, &[bytes])?;
        #[cfg(windows)]
        drop(file);
        check_sidecars()?;
        if open_target()?.as_mut().map(revision).transpose()? != Some(expected) {
            return Err(io::Error::other("目标工程已改变，请另存到新位置。"));
        }
        temp.persist(path).map_err(|e| e.error)?;
        #[cfg(unix)]
        drop(file);
        history
    } else {
        let history = History::prepare(path, None, hash, &[bytes])?;
        check_sidecars()?;
        temp.persist_noclobber(path).map_err(|e| e.error)?;
        history
    };
    #[cfg(unix)]
    File::open(directory)?.sync_all()?;
    history.published();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    thread_local! {
        pub(super) static HASH_PASSES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    }

    fn seed(path: &Path, kind: Kind, contents: &[u8]) -> History {
        let history = History::open(path, kind, true).unwrap();
        let (prefix, suffix) = kind.pattern();
        for (stamp, &byte) in contents.iter().enumerate() {
            let hash = hex(Sha256::digest([byte]).into());
            let name = format!("{prefix}{stamp:020}-{hash}{suffix}");
            fs::write(history.directory.join(name), [byte]).unwrap();
        }
        History::open(path, kind, true).unwrap()
    }

    #[test]
    fn rotation_hashes_once_and_spares_pins_sidecars_and_modified_files() {
        let dir = tempfile::tempdir().unwrap();
        let mut history = seed(
            &dir.path().join("board.mgcanvas"),
            Kind::Board,
            b"ABCDEFGHI",
        );
        history.pins.insert(history.versions[1].hash.clone());
        let paths: Vec<_> = history.versions.iter().map(|v| v.path.clone()).collect();
        fs::write(&paths[2], b"user").unwrap();
        fs::write(paths[3].with_extension("mgcanvas-tail"), b"tail").unwrap();
        fs::write(paths[4].with_extension("mgcanvas-recovery"), b"draft").unwrap();
        HASH_PASSES.set(0);
        history.published();
        assert_eq!(HASH_PASSES.get(), paths.len());
        for (index, path) in paths.iter().enumerate() {
            assert_eq!(path.exists(), index != 5, "{path:?}");
        }
        assert_eq!(fs::read(&paths[2]).unwrap(), b"user");
    }

    #[test]
    fn corrupt_hourly_anchor_promotes_the_prior_hour_before_pruning() {
        let dir = tempfile::tempdir().unwrap();
        let mut history = seed(&dir.path().join("board.mgcanvas"), Kind::Board, b"ABCDEFGH");
        for (v, hour) in history.versions.iter_mut().zip([0, 2, 3, 6, 6, 6, 6, 6]) {
            v.stamp += hour * 3_600_000;
        }
        let paths: Vec<_> = history.versions.iter().map(|v| v.path.clone()).collect();
        fs::write(&paths[2], b"bad").unwrap();
        history.published();
        for (index, path) in paths.iter().enumerate() {
            assert_eq!(path.exists(), index != 4, "{path:?}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn locked_and_corrupt_recoveries_never_displace_the_last_good_pair() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let history = seed(&dir.path().join("board.mgcanvas"), Kind::Recovery, b"ABCDE");
        let paths: Vec<_> = history.versions.iter().map(|v| v.path.clone()).collect();
        fs::write(&paths[3], b"bad").unwrap();
        let lock = File::options()
            .read(true)
            .share_mode(0)
            .open(&paths[4])
            .unwrap();
        history.published();
        drop(lock);
        assert!(!paths[0].exists());
        assert!(paths[1..].iter().all(|p| p.exists()));
    }

    #[cfg(windows)]
    #[test]
    fn version_rotation_verifies_each_file_once_and_respects_delete_locks() {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("versions.mgcanvas");
        let history = seed(&path, Kind::Board, b"0123456789");
        let store = |bytes: &[u8]| {
            let mut source = tempfile::tempfile().unwrap();
            source.write_all(bytes).unwrap();
            History::store_version(&path, &mut source, Sha256::digest(bytes).into())
        };
        HASH_PASSES.set(0);
        store(b"3").unwrap();
        assert_eq!(HASH_PASSES.get(), 11); // ten originals and one staged copy
        assert!(!history.versions[3].path.exists());
        fs::write(&history.versions[9].path, b"bad").unwrap();
        store(b"A").unwrap();
        let oldest = &history.versions[0].path;
        let lock = File::options()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(oldest)
            .unwrap();
        assert!(store(b"B").is_err());
        drop(lock);
        assert!(oldest.exists());
        store(b"B").unwrap();
        assert!(!oldest.exists());
        assert!(history.versions[1].path.exists());
        assert_eq!(fs::read(&history.versions[9].path).unwrap(), b"bad");
    }

    #[test]
    fn verify_rejects_short_long_and_changed_staged_files() {
        let mut file = tempfile::tempfile().unwrap();
        std::io::Write::write_all(&mut file, b"abcdef").unwrap();
        verify_written(&mut file, &[b"ab", b"", b"cdef"]).unwrap();
        for expected in [b"abcde".as_slice(), b"abcdex", b"abcdefg"] {
            assert!(verify_written(&mut file, &[expected]).is_err());
        }
    }

    #[test]
    fn frequent_autosaves_keep_two_hourly_and_one_daily_anchor_and_three_recent_versions() {
        let mut entries = Vec::new();
        for hour in [1_u64, 5, 9, 10] {
            for index in 0..50 {
                let stamp = hour * 3_600_000 + index * 5_000;
                entries.push(Snapshot {
                    stamp,
                    hash: stamp.to_string(),
                    path: PathBuf::new(),
                    verified: true,
                });
                let keep = retained(&entries);
                let mut i = 0;
                entries.retain(|_| {
                    let keep = keep.contains(&i);
                    i += 1;
                    keep
                });
                assert!(entries.len() <= 6);
            }
        }
        let stamps: Vec<_> = entries.iter().map(|v| v.stamp).collect();
        assert_eq!(
            stamps,
            [3_600_000, 32_400_000, 36_000_000, 36_235_000, 36_240_000, 36_245_000]
        );
    }

    #[test]
    fn latest_undo_is_recorded_even_when_the_digest_matches_the_day_anchor() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("undo.mgcanvas");
        let snapshots = || {
            let entries = History::open(&path, Kind::Board, true).unwrap().versions;
            entries
                .into_iter()
                .map(|v| fs::read(v.path).unwrap())
                .collect::<Vec<_>>()
        };
        for bytes in [b"A", b"B", b"A"] {
            export_board(&path, bytes).unwrap();
        }
        assert_eq!(snapshots(), [b"A", b"B", b"A"]);
        fs::write(&path, b"broken").unwrap();
        assert_eq!(snapshots().last().unwrap(), b"A");
    }

    #[test]
    fn corrupt_recent_snapshot_never_counts_toward_the_three_good_revisions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recent.mgcanvas");
        for bytes in [b"A", b"B", b"C", b"D"] {
            export_board(&path, bytes).unwrap();
        }
        let versions = History::open(&path, Kind::Board, true).unwrap().versions;
        fs::write(&versions[2].path, b"bad").unwrap();
        export_board(&path, b"E").unwrap();
        assert_eq!(fs::read(&versions[2].path).unwrap(), b"bad");
        assert_eq!(fs::read(&versions[1].path).unwrap(), b"B");
    }

    #[test]
    fn interrupted_publications_preserve_prior_copies_and_retries_do_not_accumulate() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("failed.mgcanvas");
        for bytes in [b"A", b"B", b"C", b"D"] {
            export_board(&path, bytes).unwrap();
        }
        let current = Sha256::digest(b"D").into();
        let next = Sha256::digest(b"E").into();
        for _ in 0..5 {
            drop(
                History::prepare(
                    &path,
                    Some((&mut File::open(&path).unwrap(), current)),
                    next,
                    &[b"E"],
                )
                .unwrap(),
            );
        }
        assert_eq!(fs::read(&path).unwrap(), b"D");
        let prior = History::open(&path, Kind::Board, true).unwrap().versions;
        assert_eq!(prior.len(), 5);
        assert_eq!(fs::read(&prior.last().unwrap().path).unwrap(), b"E");
        export_board(&path, b"E").unwrap();
        let after = History::open(&path, Kind::Board, true).unwrap().versions;
        assert!((4..=5).contains(&after.len()));
        assert_eq!(fs::read(&after[0].path).unwrap(), b"A");
    }

    #[test]
    fn export_keeps_first_latest_and_previous_revisions_without_pruning_user_files() {
        let dir = tempfile::tempdir().unwrap();
        let board = dir.path().join("样例.mgcanvas");
        let history = board.with_extension("mgcanvas-history");
        export_board(&board, b"one").unwrap();
        let edited = fs::read_dir(&history)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert_eq!(fs::read(&edited).unwrap(), b"one");
        export_board(&board, b"two").unwrap();
        fs::write(&edited, b"user modified").unwrap();
        let foreign = history.join("user.mgcanvas");
        fs::write(&foreign, b"user content").unwrap();
        for content in [b"three".as_slice(), b"three", b"four", b"five"] {
            export_board(&board, content).unwrap();
        }
        let mut prior: Vec<_> = fs::read_dir(history)
            .unwrap()
            .map(|entry| fs::read(entry.unwrap().path()).unwrap())
            .collect();
        prior.sort();
        assert_eq!(
            prior,
            [
                b"five".as_slice(),
                b"four",
                b"three",
                b"two",
                b"user content",
                b"user modified"
            ]
        );
        assert_eq!(fs::read(&board).unwrap(), b"five");
    }

    #[test]
    fn failed_backup_or_protected_target_blocks_export_without_replacing_any_file() {
        let dir = tempfile::tempdir().unwrap();
        let board = dir.path().join("board.mgcanvas");
        let history = board.with_extension("mgcanvas-history");
        let sealed = b"\x89MGCE\r\n\x1aprivate";
        fs::write(&board, sealed).unwrap();
        assert!(export_board(&board, b"user data").is_err());
        assert_eq!(fs::read(&board).unwrap(), sealed);
        fs::write(&board, b"user data").unwrap();
        assert!(export_board(&board, sealed).is_err());
        assert!(export_board(&board, b"").is_err());
        assert!(export_board(&board, b"   ").is_err());
        assert_eq!(fs::read(&board).unwrap(), b"user data");
        assert!(!history.exists());
        assert!(History::prepare(&board, None, [0; 32], &[b"bad stage"]).is_err());
        assert_eq!(fs::read_dir(&history).unwrap().count(), 0);
        fs::remove_dir(&history).unwrap();
        fs::write(&history, b"conflict").unwrap();
        assert!(export_board(&board, b"replacement").is_err());
        assert_eq!(fs::read(&board).unwrap(), b"user data");
        assert_eq!(fs::read(&history).unwrap(), b"conflict");
    }
}
