use crate::desktop_control::{lock_project, stage_output, Failure, PROJECT_LIMIT};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Path, PathBuf},
};
use windows_sys::Win32::Storage::FileSystem::{
    FileIdInfo, GetFileInformationByHandleEx, FILE_ATTRIBUTE_REPARSE_POINT,
    FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO, SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT,
};

const SIGNATURE: &[u8] = b"MGCANVAS-ZIP-TAIL/1\n";
const EXT: &str = "mgcanvas-tail";
const MAX_TAIL: usize = 8 * 1024 * 1024;

pub fn marker(path: &Path) -> PathBuf {
    path.with_extension(EXT)
}

fn conflict() -> Failure {
    Failure::new(
        "CONFLICT",
        "工程有一笔中断的增量保存，请先在工作台重新打开。",
    )
}

pub fn require_idle(path: &Path) -> Result<(), Failure> {
    match fs::symlink_metadata(marker(path)) {
        Ok(_) => Err(conflict()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(Failure::io(error)),
    }
}

fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        bytes.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<usize> {
    Some(u32::from_le_bytes(bytes.get(offset..offset + 4)?.try_into().ok()?) as usize)
}

/// Recognize the single-volume ZIP layout produced by the project writer.
#[derive(Clone)]
pub struct Layout {
    pub offset: usize,
    count: u16,
    assets: Vec<u8>,
    central: usize,
    manifest_entry: usize,
}

impl Layout {
    pub fn inspect(bytes: &[u8]) -> Option<Self> {
        Self::parse(bytes, false)
    }

    /// Verify the stored originals while walking the native ZIP layout. Other
    /// ZIP layouts must still go through the full archive reader in the worker.
    pub fn inspect_for_open(bytes: &[u8]) -> Option<Self> {
        Self::parse(bytes, true)
    }

    fn parse(bytes: &[u8], verify: bool) -> Option<Self> {
        if bytes.len() > PROJECT_LIMIT {
            return None;
        }
        let end = crate::zip_comment::end_record(bytes)?;
        let eocd = &bytes[end..];
        if u32_at(eocd, 4)? != 0 {
            return None;
        }
        let count = u16_at(eocd, 10)?;
        if count == 0 || count > 16_384 || u16_at(eocd, 8)? != count {
            return None;
        }
        let central = u32_at(eocd, 16)?;
        if central.checked_add(u32_at(eocd, 12)?)? != end {
            return None;
        }
        let mut next = central;
        let mut local = 0;
        for index in 0..count {
            let start = next;
            let entry = bytes.get(start..end)?;
            let flags = u16_at(entry, 8)?;
            let method = u16_at(entry, 10)?;
            let name_len = u16_at(entry, 28)? as usize;
            let extra_len = u16_at(entry, 30)? as usize;
            let name = entry.get(46..46 + name_len)?;
            if u32_at(entry, 0)? != 0x02014b50
                || flags & !0x0808 != 0
                || u16_at(entry, 34)? != 0
                || u32_at(entry, 42)? != local
                || u16_at(entry, 32)? != 0
            {
                return None;
            }
            let extra = entry.get(46 + name_len..46 + name_len + extra_len)?;
            if extra.starts_with(&[1, 0]) {
                return None;
            }
            next = start + 46 + name_len + extra_len;
            let manifest = index + 1 == count;
            if manifest {
                if name != b"board.json"
                    || method != 8
                    || next != end
                    || bytes.len() - local > MAX_TAIL
                {
                    return None;
                }
            } else if !name.starts_with(b"assets/") || !name.ends_with(b".bin") || method != 0 {
                return None;
            }
            let header = bytes.get(local..central)?;
            if u32_at(header, 0)? != 0x04034b50
                || u16_at(header, 6)? != flags
                || u16_at(header, 8)? != method
                || u16_at(header, 26)? as usize != name_len
                || header.get(30..30 + name_len)? != name
            {
                return None;
            }
            let data = local.checked_add(30 + name_len + u16_at(header, 28)? as usize)?;
            let size = u32_at(entry, 20)?;
            let end_data = data.checked_add(size)?;
            if verify
                && !manifest
                && (size != u32_at(entry, 24)?
                    || crc32fast::hash(bytes.get(data..end_data)?) != u32_at(entry, 16)? as u32)
            {
                return None;
            }
            let next_local = if flags & 8 == 0 {
                end_data
            } else if u32_at(bytes, end_data)? == 0x08074b50 {
                end_data.checked_add(16)?
            } else {
                end_data.checked_add(12)?
            };
            if manifest {
                if next_local != central {
                    return None;
                }
                return Some(Self {
                    offset: local,
                    count,
                    assets: bytes[central..start].to_vec(),
                    central,
                    manifest_entry: start,
                });
            }
            if next_local >= central {
                return None;
            }
            local = next_local;
        }
        None
    }

    pub fn replace_manifest(&self, standalone: &[u8]) -> Option<Vec<u8>> {
        let new = Self::inspect(standalone)?;
        if new.count != 1 || new.offset != 0 {
            return None;
        }
        let end = crate::zip_comment::end_record(standalone)?;
        let mut tail = Vec::with_capacity(standalone.len() + self.assets.len());
        tail.extend_from_slice(&standalone[..new.central]);
        tail.extend_from_slice(&self.assets);
        let directory_entry = tail.len();
        tail.extend_from_slice(&standalone[new.manifest_entry..end]);
        tail[directory_entry + 42..directory_entry + 46]
            .copy_from_slice(&(self.offset as u32).to_le_bytes());
        let directory_size = (tail.len() - new.central) as u32;
        let directory_offset = (self.offset + new.central) as u32;
        let eocd = tail.len();
        tail.extend_from_slice(&standalone[end..]);
        tail[eocd + 8..eocd + 10].copy_from_slice(&self.count.to_le_bytes());
        tail[eocd + 10..eocd + 12].copy_from_slice(&self.count.to_le_bytes());
        tail[eocd + 12..eocd + 16].copy_from_slice(&directory_size.to_le_bytes());
        tail[eocd + 16..eocd + 20].copy_from_slice(&directory_offset.to_le_bytes());
        (tail.len() <= MAX_TAIL && self.offset + tail.len() <= PROJECT_LIMIT).then_some(tail)
    }
}

fn identity(file: &File) -> io::Result<[u8; 24]> {
    let mut info = FILE_ID_INFO::default();
    if unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileIdInfo,
            (&mut info as *mut FILE_ID_INFO).cast(),
            std::mem::size_of::<FILE_ID_INFO>() as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    let mut id = [0; 24];
    id[..8].copy_from_slice(&info.VolumeSerialNumber.to_le_bytes());
    id[8..].copy_from_slice(&info.FileId.Identifier);
    Ok(id)
}

pub fn open_exclusive(path: &Path) -> io::Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
        .open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Expected a regular project file",
        ));
    }
    Ok(file)
}

pub fn prefix_hash(file: &mut File, offset: usize) -> io::Result<Sha256> {
    file.rewind()?;
    let mut hash = Sha256::new();
    let mut chunk = [0; 64 * 1024];
    let mut remaining = offset;
    while remaining != 0 {
        let take = remaining.min(chunk.len());
        file.read_exact(&mut chunk[..take])?;
        hash.update(&chunk[..take]);
        remaining -= take;
    }
    Ok(hash)
}

fn read_end(file: &mut File, offset: usize) -> io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(offset as u64))?;
    let mut bytes = Vec::new();
    file.take(MAX_TAIL as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > MAX_TAIL {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Project tail too large",
        ));
    }
    Ok(bytes)
}

fn write_end(file: &mut File, offset: usize, bytes: &[u8]) -> io::Result<()> {
    file.seek(SeekFrom::Start(offset as u64))?;
    file.write_all(bytes)?;
    file.set_len((offset + bytes.len()) as u64)?;
    file.sync_all()?;
    if read_end(file, offset)? != bytes {
        return Err(io::Error::other("增量保存回读校验失败。"));
    }
    Ok(())
}

fn write_marker(
    path: &Path,
    file: &File,
    offset: usize,
    prefix: &Sha256,
    old: &[u8],
    new: &[u8],
) -> Result<PathBuf, Failure> {
    let mut record = SIGNATURE.to_vec();
    record.extend_from_slice(&identity(file).map_err(Failure::io)?);
    record.extend_from_slice(&(offset as u32).to_le_bytes());
    record.extend_from_slice(&(old.len() as u32).to_le_bytes());
    record.extend_from_slice(&(new.len() as u32).to_le_bytes());
    record.extend_from_slice(&prefix.clone().finalize());
    record.extend_from_slice(old);
    record.extend_from_slice(new);
    let checksum = Sha256::digest(&record);
    record.extend_from_slice(&checksum);
    let marker = marker(path);
    stage_output(&marker, &record)?
        .publish_new_durably()
        .map_err(Failure::io)?;
    Ok(marker)
}

/// Write-ahead journal is scoped to the file ID and unchanged resource prefix.
/// A fully written new ZIP is retained on reopen. An interrupted write rolls back.
pub fn publish(
    path: &Path,
    file: &mut File,
    previous: [u8; 32],
    offset: usize,
    prefix: &Sha256,
    new: &[u8],
) -> Result<[u8; 32], Failure> {
    let mut project_hash = prefix.clone();
    project_hash.update(new);
    let revision = project_hash.finalize().into();
    let old = read_end(file, offset).map_err(Failure::io)?;
    let history =
        crate::project_history::History::prepare_tail(path, file, previous, revision, offset, new)
            .map_err(Failure::io)?;
    if old == new {
        history.published();
        return Ok(revision);
    }
    let marker = write_marker(path, file, offset, prefix, &old, new)?;
    if let Err(error) = write_end(file, offset, new) {
        if write_end(file, offset, &old).is_ok() {
            let _ = fs::remove_file(&marker);
        }
        return Err(Failure::io(error));
    }
    fs::remove_file(marker).map_err(Failure::io)?;
    history.published();
    Ok(revision)
}

pub fn repair(path: &Path) -> Result<(), Failure> {
    match require_idle(path) {
        Ok(()) => return Ok(()),
        Err(error) if error.code != "CONFLICT" => return Err(error),
        _ => {}
    }
    let _lock = lock_project(path)?;
    if require_idle(path).is_ok() {
        return Ok(());
    }
    let marker = marker(path);
    let file = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
        .open(&marker)
        .map_err(Failure::io)?;
    let meta = file.metadata().map_err(Failure::io)?;
    if !meta.is_file() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(conflict());
    }
    let mut record = Vec::new();
    let limit = SIGNATURE.len() + 68 + 2 * MAX_TAIL + 32;
    (&file)
        .take(limit as u64 + 1)
        .read_to_end(&mut record)
        .map_err(Failure::io)?;
    if record.len() > limit
        || record.len() < SIGNATURE.len() + 68 + 32
        || !record.starts_with(SIGNATURE)
    {
        return Err(conflict());
    }
    let end = record.len() - 32;
    if Sha256::digest(&record[..end]).as_slice() != &record[end..] {
        return Err(conflict());
    }
    let data = &record[SIGNATURE.len()..end];
    let offset = u32_at(data, 24).ok_or_else(conflict)?;
    let old_size = u32_at(data, 28).ok_or_else(conflict)?;
    let new_size = u32_at(data, 32).ok_or_else(conflict)?;
    if offset > PROJECT_LIMIT
        || old_size > MAX_TAIL
        || new_size > MAX_TAIL
        || offset + old_size > PROJECT_LIMIT
        || offset + new_size > PROJECT_LIMIT
        || 68 + old_size + new_size != data.len()
    {
        return Err(conflict());
    }
    let mut project = open_exclusive(path).map_err(Failure::io)?;
    if identity(&project).map_err(Failure::io)? != data[..24]
        || prefix_hash(&mut project, offset)
            .map_err(Failure::io)?
            .finalize()
            .as_slice()
            != &data[36..68]
    {
        return Err(conflict());
    }
    let old = &data[68..68 + old_size];
    let new = &data[68 + old_size..];
    let live = read_end(&mut project, offset).map_err(Failure::io)?;
    if live != old && live != new {
        // Refuse an unrelated save on the same file, even if its assets match.
        if live.len() < old.len().min(new.len())
            || live
                .iter()
                .enumerate()
                .any(|(i, byte)| old.get(i) != Some(byte) && new.get(i) != Some(byte))
        {
            return Err(conflict());
        }
        write_end(&mut project, offset, old).map_err(Failure::io)?;
    }
    drop(file);
    fs::remove_file(marker).map_err(Failure::io)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest_zip() -> Vec<u8> {
        // Small single-entry ZIP with a deflated empty board.json.
        let mut zip = vec![0; 42 + 56 + 22];
        zip[..4].copy_from_slice(b"PK\x03\x04");
        zip[8] = 8;
        zip[18] = 2;
        zip[26] = 10;
        zip[30..40].copy_from_slice(b"board.json");
        zip[40] = 3;
        let central = &mut zip[42..];
        central[..4].copy_from_slice(b"PK\x01\x02");
        central[10] = 8;
        central[20] = 2;
        central[28] = 10;
        central[46..56].copy_from_slice(b"board.json");
        let end = &mut central[56..];
        end[..4].copy_from_slice(b"PK\x05\x06");
        end[8] = 1;
        end[10] = 1;
        end[12] = 56;
        end[16] = 42;
        zip
    }

    fn archive_with_asset() -> Vec<u8> {
        let board = manifest_zip();
        // A stored three-byte asset precedes the compressed manifest.
        let mut local = [0u8; 45];
        local[..4].copy_from_slice(b"PK\x03\x04");
        let crc = crc32fast::hash(b"abc").to_le_bytes();
        local[14..18].copy_from_slice(&crc);
        local[18] = 3;
        local[22] = 3;
        local[26] = 12;
        local[30..42].copy_from_slice(b"assets/a.bin");
        local[42..].copy_from_slice(b"abc");
        let mut entry = [0u8; 58];
        entry[..4].copy_from_slice(b"PK\x01\x02");
        entry[16..20].copy_from_slice(&crc);
        entry[20] = 3;
        entry[24] = 3;
        entry[28] = 12;
        entry[46..].copy_from_slice(b"assets/a.bin");
        let mut zip = [&local[..], &board[..42], &entry, &board[42..]].concat();
        let central = local.len() + 42;
        zip[central + entry.len() + 42] = local.len() as u8;
        let end = zip.len() - 22;
        zip[end + 8] = 2;
        zip[end + 10] = 2;
        zip[end + 12] = 114;
        zip[end + 16] = central as u8;
        zip
    }

    #[test]
    fn embedded_history_bypasses_tail_updates_and_round_trips_through_cli() {
        use crate::desktop_control::{project_disk_bytes, project_wire, read_project_bytes};
        let board = manifest_zip();
        let mut local = board[..42].to_vec();
        let mut entry = board[42..98].to_vec();
        let name = b"history/0.json";
        local[26] = name.len() as u8;
        local.splice(30..40, name.iter().copied());
        entry[28] = name.len() as u8;
        entry.splice(46..56, name.iter().copied());
        let mut zip = [&local[..], &board[..42], &entry[..], &board[42..]].concat();
        let central = local.len() + 42;
        zip[central + entry.len() + 42] = local.len() as u8;
        let end = zip.len() - 22;
        zip[end + 8] = 2;
        zip[end + 10] = 2;
        zip[end + 12] = (entry.len() + 56) as u8;
        zip[end + 16] = central as u8;
        assert!(Layout::inspect(&zip).is_none());
        assert!(Layout::inspect_for_open(&zip).is_none());
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("history.mgcanvas");
        fs::write(&path, &zip).unwrap();
        let wire = project_wire(read_project_bytes(&path).unwrap()).unwrap();
        assert_eq!(project_disk_bytes(&wire).unwrap().as_ref(), zip);
    }

    #[test]
    fn only_verified_stored_originals_may_skip_the_second_crc_pass() {
        let mut zip = archive_with_asset();
        let central = 45 + 42;
        assert_eq!(Layout::inspect_for_open(&zip).unwrap().offset, 45);
        zip[43] ^= 1;
        assert!(Layout::inspect(&zip).is_some());
        assert!(Layout::inspect_for_open(&zip).is_none());
        zip[43] ^= 1;
        zip[central + 24] = 2;
        assert!(Layout::inspect_for_open(&zip).is_none());
    }

    #[test]
    fn replacing_manifest_replaces_or_removes_its_preview() {
        let zip = manifest_zip();
        let mut preview = zip.clone();
        let comment = b"MGCANVAS-PNG/1:YWJj";
        preview[118..].copy_from_slice(&(comment.len() as u16).to_le_bytes());
        preview.extend(comment);
        let old = Layout::inspect(&zip).unwrap();
        assert_eq!(old.replace_manifest(&preview).unwrap(), preview);
        assert_eq!(
            Layout::inspect(&preview)
                .unwrap()
                .replace_manifest(&zip)
                .unwrap(),
            zip
        );
        preview.pop();
        assert!(old.replace_manifest(&preview).is_none());
    }

    #[test]
    fn tail_publication_keeps_an_independent_complete_archive_and_requires_history() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tail.mgcanvas");
        let history = path.with_extension("mgcanvas-history");
        let original = archive_with_asset();
        let previous = Sha256::digest(&original).into();
        let layout = Layout::inspect_for_open(&original).unwrap();
        let offset = layout.offset;
        let mut manifest = manifest_zip();
        let comment = b"MGCANVAS-PNG/1:YWJj";
        manifest[118..].copy_from_slice(&(comment.len() as u16).to_le_bytes());
        manifest.extend(comment);
        let tail = layout.replace_manifest(&manifest).unwrap();
        fs::write(&path, &original).unwrap();
        let mut file = open_exclusive(&path).unwrap();
        let prefix = prefix_hash(&mut file, offset).unwrap();
        fs::write(&history, b"occupied").unwrap();
        assert!(publish(&path, &mut file, previous, offset, &prefix, &tail).is_err());
        assert_eq!(read_end(&mut file, 0).unwrap(), original);
        assert!(!marker(&path).exists());
        fs::remove_file(&history).unwrap();
        publish(&path, &mut file, previous, offset, &prefix, &tail).unwrap();
        drop(file);
        let saved = fs::read(&path).unwrap();
        assert!(Layout::inspect_for_open(&saved).is_some());
        assert_eq!(saved, [&original[..offset], &tail].concat());
        fs::write(&path, b"truncated").unwrap();
        let mut copies = fs::read_dir(history)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect::<Vec<_>>();
        copies.sort();
        assert_eq!(copies.len(), 2);
        assert_eq!(fs::read(&copies[0]).unwrap(), original);
        assert_eq!(fs::read(&copies[1]).unwrap(), saved);
    }

    #[test]
    fn interrupted_tail_save_recovers_old_or_keeps_completed_save() {
        let dir = tempfile::tempdir().unwrap();
        let resource = b"unchanged asset";
        let old = b"original zip tail";
        let new = b"updated tail";
        let mixed = [&new[..6], &old[6..]].concat();
        for (live, expected) in [(old.as_slice(), old.as_slice()), (&mixed, old), (new, new)] {
            let path = dir.path().join("board.mgcanvas");
            fs::write(&path, [resource.as_slice(), old].concat()).unwrap();
            let mut file = open_exclusive(&path).unwrap();
            let prefix = prefix_hash(&mut file, resource.len()).unwrap();
            write_marker(&path, &file, resource.len(), &prefix, old, new).unwrap();
            write_end(&mut file, resource.len(), live).unwrap();
            drop(file);
            assert_eq!(require_idle(&path).unwrap_err().code, "CONFLICT");
            repair(&path).unwrap();
            assert_eq!(fs::read(&path).unwrap(), [resource, expected].concat());
            require_idle(&path).unwrap();
        }
    }

    #[test]
    fn tail_recovery_never_overwrites_an_unrelated_archive() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("board.mgcanvas");
        let original = b"resourceoriginal";
        fs::write(&path, original).unwrap();
        let mut file = open_exclusive(&path).unwrap();
        let prefix = prefix_hash(&mut file, 8).unwrap();
        write_marker(&path, &file, 8, &prefix, b"original", b"new value").unwrap();
        write_end(&mut file, 8, b"external save").unwrap();
        drop(file);
        assert_eq!(repair(&path).unwrap_err().code, "CONFLICT");
        assert_eq!(fs::read(&path).unwrap(), b"resourceexternal save");
        fs::rename(&path, dir.path().join("original.mgcanvas")).unwrap();
        fs::write(&path, original).unwrap();
        assert_eq!(repair(&path).unwrap_err().code, "CONFLICT");
        assert_eq!(fs::read(&path).unwrap(), original);
    }
}
