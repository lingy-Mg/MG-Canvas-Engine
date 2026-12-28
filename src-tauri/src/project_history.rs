//! Completed saves must not consume the only copy of the previous board.
//! Always copy the verified on-disk bytes (including ciphertext), never a
//! re-encoding. Hard links would be changed by the next in-place ZIP update.
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Seek},
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

// Allow space for the encrypted envelope above the 72 MiB archive limit.
const LIMIT: u64 = 73 * 1024 * 1024;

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
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("请选择普通工程文件。"));
    }
    file.rewind()?;
    let mut hash = Sha256::new();
    if io::copy(&mut file.take(LIMIT + 1), &mut hash)? > LIMIT {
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
fn prune(path: &Path, expected: &str, keep: bool) -> io::Result<bool> {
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
            .access_mode(GENERIC_READ | DELETE)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(FILE_SHARE_READ);
    }
    let mut file = options.open(path)?;
    if !regular(&file.metadata()?) || hex(revision(&mut file)?) != expected {
        return Ok(false);
    }
    if keep {
        return Ok(true);
    }
    // A user may have opened the backup and started to edit it.
    if path.with_extension("mgcanvas-recovery").try_exists()?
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

/// Caller owns the project write lock and rechecks the target before replacing it.
pub fn preserve(path: &Path, original: &mut File, expected: [u8; 32]) -> io::Result<()> {
    preserve_inner(path, original, expected).map_err(|error| {
        io::Error::other(format!(
            "无法备份上一版，已停止覆盖。请另存到新位置。{error}"
        ))
    })
}

fn preserve_inner(path: &Path, original: &mut File, expected: [u8; 32]) -> io::Result<()> {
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
    // tempfile's Windows publication uses Win32 paths. The timestamp and digest
    // can push the backup name over MAX_PATH even for ordinary project names.
    let directory = directory.canonicalize()?;
    let mut prior = Vec::new();
    for entry in fs::read_dir(&directory)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some((stamp, hash)) = name
            .to_str()
            .and_then(|s| s.strip_prefix("backup-v1-"))
            .and_then(|s| s.strip_suffix(".mgcanvas"))
            .and_then(|s| s.split_once('-'))
        else {
            continue;
        };
        if stamp.len() == 20
            && stamp.bytes().all(|c| c.is_ascii_digit())
            && hash.len() == 64
            && hash.bytes().all(|c| c.is_ascii_hexdigit())
        {
            prior.push((
                stamp.parse::<u128>().unwrap(),
                hash.to_owned(),
                entry.path(),
            ));
        }
    }
    prior.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let stamp = now.max(prior.first().map_or(0, |entry| entry.0 + 1));
    let hash = hex(expected);
    let target = directory.join(format!("backup-v1-{stamp:020}-{hash}.mgcanvas"));
    let mut stage = tempfile::NamedTempFile::new_in(&directory)?;
    original.rewind()?;
    if io::copy(&mut original.take(LIMIT + 1), &mut stage)? > LIMIT {
        return Err(io::Error::other("原文件过大。"));
    }
    stage.as_file().sync_all()?;
    if revision(stage.as_file_mut())? != expected {
        return Err(io::Error::other("备份回读校验失败。"));
    }
    stage.persist_noclobber(&target).map_err(|e| e.error)?;
    #[cfg(unix)]
    File::open(&directory)?.sync_all()?;

    // The new version is durable before pruning any older copies. Preserve one
    // additional distinct revision, including across retries and clock changes.
    let mut retained = false;
    for (_, old_hash, old_path) in prior {
        if prune(&old_path, &old_hash, !retained && old_hash != hash).unwrap_or(false) {
            retained = true;
        }
    }
    Ok(())
}

// macOS uses the system export panel rather than a bound Windows project.
// Keep this file operation independent from AppKit so it can be fault-tested.
#[cfg(any(target_os = "macos", test))]
pub fn export_board(path: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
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
    if let Some(mut file) = previous {
        let mut prefix = [0; 8];
        if file.metadata()?.len() >= 8 {
            file.read_exact(&mut prefix)?;
        }
        if prefix == ENCRYPTED_MAGIC || bytes.starts_with(ENCRYPTED_MAGIC) {
            return Err(io::Error::other("加密画板不能覆盖，请使用新文件名。"));
        }
        let expected = revision(&mut file)?;
        preserve(path, &mut file, expected)?;
        #[cfg(windows)]
        drop(file);
        check_sidecars()?;
        if open_target()?.as_mut().map(revision).transpose()? != Some(expected) {
            return Err(io::Error::other("目标工程已改变，请另存到新位置。"));
        }
        temp.persist(path).map_err(|e| e.error)?;
        #[cfg(unix)]
        drop(file);
    } else {
        check_sidecars()?;
        temp.persist_noclobber(path).map_err(|e| e.error)?;
    }
    #[cfg(unix)]
    File::open(directory)?.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn export_retains_two_distinct_revisions_and_never_prunes_foreign_files() {
        let dir = tempfile::tempdir().unwrap();
        let board = dir.path().join("样例.mgcanvas");
        let history = board.with_extension("mgcanvas-history");
        export_board(&board, b"one").unwrap();
        assert!(!history.exists());
        export_board(&board, b"two").unwrap();
        let edited = fs::read_dir(&history)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert_eq!(fs::read(&edited).unwrap(), b"one");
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
                b"four".as_slice(),
                b"three",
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
        assert!(!history.exists());
        assert!(preserve(&board, &mut File::open(&board).unwrap(), [0; 32]).is_err());
        assert_eq!(fs::read_dir(&history).unwrap().count(), 0);
        fs::remove_dir(&history).unwrap();
        fs::write(&history, b"conflict").unwrap();
        assert!(export_board(&board, b"replacement").is_err());
        assert_eq!(fs::read(&board).unwrap(), b"user data");
        assert_eq!(fs::read(&history).unwrap(), b"conflict");
    }
}
