use super::{
    desktop_documents::{DocumentExportFormat, OUTLINE_EXTENSIONS},
    desktop_recovery::{
        decode_recovery, digest, hex, Journal, JournalFrame, Recovery, Revision, RECOVERY_LIMIT,
    },
};
use mg_canvas_desktop::desktop_control::{
    delete_open_file, lock_project, open_input, stage_output, stage_output_parts, Failure,
    StagedOutput, PROJECT_LIMIT,
};
#[cfg(test)]
use mg_canvas_desktop::desktop_control::{project_disk_bytes, project_wire};
use mg_canvas_desktop::project_history::History;
use mg_canvas_desktop::project_tail::{self, Layout};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    ffi::OsString,
    fs,
    io::{self, Read, Seek, SeekFrom, Write},
    os::windows::{
        ffi::{OsStrExt, OsStringExt},
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Path, PathBuf},
    sync::Arc,
    time::UNIX_EPOCH,
};
use tauri::Window;
use windows::{
    core::{w, HRESULT, HSTRING},
    Win32::{
        Foundation::ERROR_CANCELLED,
        System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER},
        UI::Shell::{
            Common::COMDLG_FILTERSPEC, FileOpenDialog, FileSaveDialog, IFileDialog,
            IFileOpenDialog, IFileSaveDialog, IShellItem, SHCreateItemFromParsingName,
            FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT, FOS_PICKFOLDERS,
            FOS_STRICTFILETYPES, SIGDN_FILESYSPATH,
        },
    },
};
use windows_sys::Win32::{
    Foundation::{FILETIME, GENERIC_READ},
    Storage::FileSystem::{
        FileBasicInfo, FileIdInfo, FileRemoteProtocolInfo, FileStandardInfo,
        GetFileInformationByHandle, GetFileInformationByHandleEx, GetFileType,
        GetVolumeInformationByHandleW, MoveFileExW, BY_HANDLE_FILE_INFORMATION, DELETE,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_BASIC_INFO, FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO,
        FILE_REMOTE_PROTOCOL_INFO, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_STANDARD_INFO,
        FILE_TYPE_DISK, MOVEFILE_WRITE_THROUGH, SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT,
    },
    System::SystemInformation::GetSystemTimeAsFileTime,
};

use super::desktop_storage::{local_root, recovery_path};
const RECOVERY_EXT: &str = "mgcanvas-recovery";
use super::desktop_encryption::{self, Key, Password, Purpose, DISK_LIMIT};
use mg_canvas_desktop::desktop_control::{encrypted_path, require_unencrypted, ENCRYPTED_MAGIC};
#[path = "protected_project.rs"]
mod protected;
#[path = "desktop_versions.rs"]
pub mod versions;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftEntry {
    pub id: String,
    modified: u64,
    size: u64,
}

#[derive(Clone)]
pub struct ProjectFile {
    locked: Option<Arc<protected::Locked>>,
    key: Option<Arc<Key>>,
    pub id: String,
    pub path: PathBuf,
    pub automatic_name: Option<String>,
    revision: Option<FileVersion>,
    observed: Option<FileVersion>,
    recovery: Option<FileVersion>,
    unreadable_recovery: bool,
    journal: Option<Journal>,
    journal_uses_tail: bool,
    tail: Option<TailBase>,
}

#[derive(Clone)]
struct TailBase {
    layout: Arc<Layout>,
    prefix: Option<Sha256>,
    checked_originals: bool,
}

pub enum ProjectUpdate {
    Current,
    Deleted,
    Changed {
        revision: String,
        data: Option<Vec<u8>>,
    },
    Invalid {
        revision: String,
    },
}

fn valid_project_bytes(bytes: &[u8]) -> bool {
    bytes.starts_with(b"PK\x03\x04") || std::str::from_utf8(bytes).is_ok()
}

// Reuse the normal "restore as copy" flow. Never bind a history path to a
// window, including an encrypted history file that has just been unlocked.
fn opening_versions(
    path: &Path,
    main: Option<Vec<u8>>,
    recovery: Option<Recovery>,
) -> (Option<Vec<u8>>, Option<Recovery>) {
    if !History::is_copy(path) {
        return (main, recovery);
    }
    let mut copy = recovery.or_else(|| {
        main.map(|contents| Recovery {
            contents,
            draft: None,
            copy_only: true,
        })
    });
    if let Some(copy) = &mut copy {
        copy.copy_only = true;
    }
    (None, copy)
}

pub fn project_path(path: PathBuf) -> PathBuf {
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(RECOVERY_EXT))
    {
        path.with_extension("mgcanvas")
    } else {
        path
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum FileIdentity {
    Wide(u64, [u8; 16]),
    Legacy(u32, u32, u32),
}

#[derive(Clone)]
pub struct ProjectLocation {
    pub path: PathBuf,
    identity: Option<FileIdentity>,
}

impl ProjectLocation {
    pub fn resolve(path: PathBuf) -> Result<Self, Failure> {
        let canonical = match fs::canonicalize(&path) {
            Ok(canonical) => canonical,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let name = path
                    .file_name()
                    .ok_or_else(|| Failure::new("INVALID", "请选择有效的工程文件名。"))?;
                fs::canonicalize(path.parent().unwrap())
                    .map_err(Failure::io)?
                    .join(name)
            }
            Err(error) => return Err(Failure::io(error)),
        };
        Ok(Self::at_canonical_path(canonical))
    }

    pub fn at_canonical_path(path: PathBuf) -> Self {
        let identity = open_input(&path).ok().and_then(|file| file_identity(&file));
        Self { path, identity }
    }

    pub fn same_file(&self, other: &Self) -> bool {
        // Our atomic save replaces the file ID. The canonical path still belongs to the window.
        self.path == other.path || self.identity.is_some() && self.identity == other.identity
    }
}

fn file_info<T>(file: &fs::File, kind: i32, info: &mut T) -> bool {
    unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            kind,
            (info as *mut T).cast(),
            std::mem::size_of::<T>() as u32,
        ) != 0
    }
}

fn file_identity(file: &fs::File) -> Option<FileIdentity> {
    let mut info = FILE_ID_INFO::default();
    if file_info(file, FileIdInfo, &mut info) && info.FileId.Identifier != [0; 16] {
        return Some(FileIdentity::Wide(
            info.VolumeSerialNumber,
            info.FileId.Identifier,
        ));
    }
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
        && (info.nFileIndexHigh != 0 || info.nFileIndexLow != 0)
    {
        return Some(FileIdentity::Legacy(
            info.dwVolumeSerialNumber,
            info.nFileIndexHigh,
            info.nFileIndexLow,
        ));
    }
    None
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct FileStamp {
    identity: FileIdentity,
    size: u64,
    links: u32,
    changed: i64,
    written: i64,
}

impl FileStamp {
    fn read(file: &fs::File) -> Option<Self> {
        let mut info = FILE_BASIC_INFO::default();
        if !file_info(file, FileBasicInfo, &mut info) || info.ChangeTime <= 0 {
            return None;
        }
        let mut standard = FILE_STANDARD_INFO::default();
        if !file_info(file, FileStandardInfo, &mut standard) {
            return None;
        }
        Some(Self {
            identity: file_identity(file)?,
            size: standard.EndOfFile.try_into().ok()?,
            links: standard.NumberOfLinks,
            changed: info.ChangeTime,
            written: info.LastWriteTime,
        })
    }
}

fn supports_fast_version(file: &fs::File) -> bool {
    let mut remote = FILE_REMOTE_PROTOCOL_INFO::default();
    if file_info(file, FileRemoteProtocolInfo, &mut remote) {
        return false;
    }
    let mut name = [0u16; 16];
    let available = unsafe {
        GetVolumeInformationByHandleW(
            file.as_raw_handle(),
            std::ptr::null_mut(),
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            name.as_mut_ptr(),
            name.len() as u32,
        )
    };
    available != 0 && name.starts_with(&[b'N' as u16, b'T' as u16, b'F' as u16, b'S' as u16, 0])
}

#[derive(Clone, Copy)]
struct FileVersion {
    stamp: Option<FileStamp>,
    same_tick: bool,
    hash: Revision,
}

impl FileVersion {
    fn new(file: &fs::File, hash: Revision) -> Self {
        Self::snapshot(file, FileStamp::read(file), hash)
    }

    fn snapshot(file: &fs::File, stamp: Option<FileStamp>, hash: Revision) -> Self {
        let stamp = stamp.filter(|_| supports_fast_version(file));
        // Two same-size writes in the current NTFS clock tick can share both
        // timestamps. Remember that ambiguity even if the next probe is later.
        let same_tick = stamp.is_some_and(|stamp| {
            let mut now = FILETIME::default();
            unsafe { GetSystemTimeAsFileTime(&mut now) };
            stamp.changed >= (i64::from(now.dwHighDateTime) << 32 | i64::from(now.dwLowDateTime))
        });
        Self {
            stamp,
            same_tick,
            hash,
        }
    }

    fn matches_stamp(&self, stamp: Option<FileStamp>) -> bool {
        !self.same_tick && stamp.is_some() && self.stamp == stamp
    }

    fn agrees(&self, file: &mut fs::File, limit: usize) -> Result<bool, Failure> {
        if self.matches_stamp(FileStamp::read(file)) {
            return Ok(true);
        }
        Ok(hash_snapshot(file, limit)?.hash == self.hash)
    }
}

impl ProjectFile {
    fn tail_base(version: FileVersion, bytes: &[u8]) -> Option<TailBase> {
        Self::inspect_tail(version, bytes, false)
    }

    fn inspect_tail(version: FileVersion, bytes: &[u8], opening: bool) -> Option<TailBase> {
        version.stamp?;
        let checked_originals = opening && bytes.len() >= 1024 * 1024;
        let layout = if checked_originals {
            Layout::inspect_for_open(bytes)?
        } else {
            Layout::inspect(bytes)?
        };
        (layout.offset != 0).then(|| TailBase {
            layout: Arc::new(layout),
            prefix: None,
            checked_originals,
        })
    }

    pub fn can_save_tail(&self) -> bool {
        local_root().is_none() && self.tail.is_some()
    }

    pub fn protect_before_clear(&self) -> Result<(), Failure> {
        if local_root().is_some() {
            return Ok(());
        }
        let Some(previous) = self.revision else {
            return Ok(());
        };
        let _lock = lock_project(&self.path)?;
        verify_path(&self.path, self.revision, self.disk_limit())?;
        History::protect_before_clear(&self.path, previous.hash).map_err(Failure::io)
    }

    pub fn resume_rotation(&self) {
        if local_root().is_some() {
            return;
        }
        if let Ok(_lock) = lock_project(&self.path) {
            if verify_path(&self.path, self.revision, self.disk_limit()).is_ok() {
                History::resume_rotation(&self.path);
            }
        }
    }

    // The ZIP layout was checked against the same immutable snapshot as the revision.
    // Keep small projects on the single-response path. Include enough of the prefix
    // for ZIP readers to scan past a maximum-length thumbnail comment.
    pub fn startup_prefix(&self) -> Option<usize> {
        let tail = self.tail.as_ref()?;
        let offset = tail.layout.offset;
        (tail.checked_originals && offset >= 1024 * 1024).then(|| offset - 65536)
    }

    pub fn new(id: String, path: PathBuf) -> Self {
        Self {
            locked: None,
            key: None,
            id,
            path,
            automatic_name: None,
            revision: None,
            observed: None,
            recovery: None,
            unreadable_recovery: false,
            journal: None,
            journal_uses_tail: false,
            tail: None,
        }
    }
    #[cfg(test)]
    fn open(
        id: String,
        path: PathBuf,
    ) -> Result<(Self, Option<String>, Option<Recovery>), Failure> {
        let (file, bytes, recovery) = Self::open_bytes(id, path)?;
        Ok((file, bytes.map(project_wire).transpose()?, recovery))
    }

    pub fn open_bytes(
        id: String,
        path: PathBuf,
    ) -> Result<(Self, Option<Vec<u8>>, Option<Recovery>), Failure> {
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
        {
            return Err(Failure::new("INVALID", "请选择 .mgcanvas 工程文件。"));
        }
        if encrypted_path(&path).unwrap_or(false)
            || encrypted_path(&recovery_path(&path)).unwrap_or(false)
        {
            return Self::open_locked(id, path).map(|file| (file, None, None));
        }
        let repaired = project_tail::repair(&path);
        let stored_recovery = read_file(&recovery_path(&path), RECOVERY_LIMIT);
        let unreadable_recovery = stored_recovery.is_err();
        let stored_recovery = stored_recovery.ok().flatten();
        let mut recovery = stored_recovery
            .as_ref()
            .and_then(|(bytes, _)| decode_recovery(bytes));
        let unreadable_recovery =
            unreadable_recovery || (stored_recovery.is_some() && recovery.is_none());
        let original = repaired.and_then(|()| read_file(&path, PROJECT_LIMIT));
        let (revision, contents) = match original {
            Ok(Some((bytes, version))) => {
                let valid = valid_project_bytes(&bytes);
                if recovery.is_none() && !valid {
                    return Err(Failure::new("INVALID", "工程文件不是有效的 UTF-8。"));
                }
                (Some(version), valid.then_some(bytes))
            }
            Ok(None) if recovery.is_some() => (None, None),
            Err(_) if recovery.is_some() => (None, None),
            Ok(None) => return Err(Failure::new("IO", "找不到工程文件。")),
            Err(error) => return Err(error),
        };
        if let Some((base, candidate)) = &mut recovery {
            candidate.copy_only =
                revision.is_none() || *base != revision.map(|version| version.hash);
            if candidate.draft.is_none()
                && revision.is_some_and(|version| version.hash == digest(&candidate.contents))
            {
                recovery = None;
            }
        }
        let (contents, recovery) =
            opening_versions(&path, contents, recovery.map(|(_, value)| value));
        let tail = revision
            .zip(contents.as_deref())
            .and_then(|(version, bytes)| Self::inspect_tail(version, bytes, recovery.is_none()));
        let file = Self {
            locked: None,
            key: None,
            id,
            path,
            automatic_name: None,
            revision,
            observed: None,
            recovery: stored_recovery
                .filter(|_| !unreadable_recovery)
                .map(|(_, version)| version),
            unreadable_recovery,
            journal: None,
            journal_uses_tail: false,
            tail,
        };
        Ok((file, contents, recovery))
    }

    pub fn selected(id: String, path: PathBuf) -> Result<Self, Failure> {
        require_no_recovery(&path)?;
        require_unencrypted(&path)?;
        Ok(Self {
            locked: None,
            key: None,
            id,
            revision: disk_version(&path, PROJECT_LIMIT)?,
            observed: None,
            path,
            automatic_name: None,
            recovery: None,
            unreadable_recovery: false,
            journal: None,
            journal_uses_tail: false,
            tail: None,
        })
    }

    pub fn can_watch_stamp(&self) -> bool {
        // A write via a hard link in another directory may not notify ours.
        self.revision
            .and_then(|version| version.stamp)
            .is_some_and(|stamp| stamp.links == 1)
    }

    // Only a trusted local stamp can suppress a trip to the editor. A missing
    // file, interrupted tail save or uncertain metadata needs a normal probe.
    pub fn stamp_unchanged(&self) -> bool {
        let Some(expected) = self.revision.filter(|version| version.stamp.is_some()) else {
            return false;
        };
        let Ok(Some(mut file)) = self.open_for_probe() else {
            return false;
        };
        FileStamp::read(&file) == expected.stamp
            && (!expected.same_tick
                || hash_snapshot(&mut file, self.disk_limit())
                    .is_ok_and(|actual| actual.hash == expected.hash))
    }

    fn open_for_probe(&self) -> Result<Option<fs::File>, Failure> {
        project_tail::require_idle(&self.path)?;
        open_regular(&self.path, self.disk_limit())
    }

    pub fn probe_external(
        &mut self,
        read: bool,
        rejected: Option<&str>,
    ) -> Result<ProjectUpdate, Failure> {
        let Some(mut file) = self.open_for_probe()? else {
            // A disconnected drive or unavailable directory is not a confirmed deletion.
            fs::metadata(self.path.parent().unwrap()).map_err(Failure::io)?;
            self.observed = None;
            return Ok(ProjectUpdate::Deleted);
        };
        let stamp = FileStamp::read(&file);
        if self
            .revision
            .is_some_and(|version| version.matches_stamp(stamp))
        {
            self.observed = None;
            return Ok(ProjectUpdate::Current);
        }
        if let Some(version) = self.observed.filter(|version| version.matches_stamp(stamp)) {
            let revision = hex(version.hash);
            if !read || Some(revision.as_str()) == rejected {
                return Ok(ProjectUpdate::Changed {
                    revision,
                    data: None,
                });
            }
        }
        let (bytes, version) = if read {
            let (bytes, version) = read_snapshot(&mut file, self.disk_limit())?;
            (Some(bytes), version)
        } else {
            (None, hash_snapshot(&mut file, self.disk_limit())?)
        };
        if self.revision.is_some_and(|base| base.hash == version.hash) {
            self.revision = Some(version);
            self.observed = None;
            return Ok(ProjectUpdate::Current);
        }
        if self.encrypted()
            || bytes
                .as_ref()
                .is_some_and(|data| data.starts_with(ENCRYPTED_MAGIC))
        {
            self.observed = None;
            return Ok(ProjectUpdate::Invalid {
                revision: hex(version.hash),
            });
        }
        self.observed = Some(version);
        let revision = hex(version.hash);
        let data = bytes.filter(|_| Some(revision.as_str()) != rejected);
        if data
            .as_deref()
            .is_some_and(|bytes| !valid_project_bytes(bytes))
        {
            return Ok(ProjectUpdate::Invalid { revision });
        }
        Ok(ProjectUpdate::Changed { revision, data })
    }

    pub fn accept_external(
        &mut self,
        revision: &str,
        bind: impl FnOnce(ProjectLocation) -> Result<(), Failure>,
    ) -> Result<bool, Failure> {
        let Some(candidate) = self
            .observed
            .filter(|version| hex(version.hash) == revision)
        else {
            return Ok(false);
        };
        // The reader validates the decoded project first. Recheck the disk before rebasing saves.
        let file = verified_file(&self.path, Some(candidate), PROJECT_LIMIT)?;
        bind(ProjectLocation {
            path: self.path.clone(),
            identity: file.as_ref().and_then(file_identity),
        })?;
        self.revision = Some(candidate);
        self.observed = None;
        self.journal = None;
        self.journal_uses_tail = false;
        self.tail = None;
        Ok(true)
    }

    pub fn verify(&self) -> Result<(), Failure> {
        if History::is_copy(&self.path) {
            return Err(Failure::new("CONFLICT", "请把历史版本恢复为副本。"));
        }
        if self.locked.is_some() {
            return Err(desktop_encryption::invalid());
        }
        verify_path(&self.path, self.revision, self.disk_limit())?;
        if !self.unreadable_recovery {
            verify_path(&recovery_path(&self.path), self.recovery, RECOVERY_LIMIT)?;
        }
        Ok(())
    }

    #[cfg(test)]
    fn checkpoint(&mut self, encoded: &str, draft: Option<&Value>) -> Result<(), Failure> {
        self.checkpoint_archive(
            Some(Arc::new(project_disk_bytes(encoded)?.into_owned())),
            draft,
        )
    }

    #[cfg(test)]
    fn checkpoint_cached(&mut self, draft: Option<&Value>) -> Result<(), Failure> {
        self.checkpoint_archive(None, draft)
    }

    pub fn checkpoint_archive(
        &mut self,
        archive: Option<Arc<Vec<u8>>>,
        draft: Option<&Value>,
    ) -> Result<(), Failure> {
        let _lock = lock_project(&self.path)?;
        let _original = verified_file(&self.path, self.revision, self.disk_limit())?;
        self.write_checkpoint(archive, draft)
    }

    fn write_checkpoint(
        &mut self,
        archive: Option<Arc<Vec<u8>>>,
        draft: Option<&Value>,
    ) -> Result<(), Failure> {
        let full_archive = archive.is_some();
        self.protect_recovery()?;
        if self.encrypted() {
            let archive = archive
                .or_else(|| self.journal.as_ref().map(Journal::snapshot))
                .ok_or_else(project_changed)?;
            return self.protected_checkpoint(archive, draft);
        }
        if let Some(journal) = &self.journal {
            if let Some(frame) = journal.frame(archive.as_deref().map(Vec::as_slice), draft)? {
                self.append_checkpoint(frame)?;
                self.journal_uses_tail &= !full_archive;
                return Ok(());
            }
        }
        let archive = match archive {
            Some(archive) => archive,
            None => self
                .journal
                .as_ref()
                .ok_or_else(|| Failure::new("CONFLICT", "恢复快照已更新，请重新发送工程。"))?
                .snapshot(),
        };
        self.start_checkpoint(archive, draft)?;
        self.journal_uses_tail &= !full_archive;
        Ok(())
    }

    fn protect_recovery(&self) -> Result<(), Failure> {
        if History::is_copy(&self.path) {
            return Err(Failure::new("CONFLICT", "请把历史版本恢复为副本。"));
        }
        let recovery = recovery_path(&self.path);
        if self.unreadable_recovery && recovery.try_exists().map_err(Failure::io)? {
            return Err(Failure::new("CONFLICT", "工程的恢复文件无法读取。"));
        }
        if let Some(version) = self.recovery.filter(|_| self.journal.is_none()) {
            let mut file = verified_file(&recovery, Some(version), RECOVERY_LIMIT)?
                .ok_or_else(project_changed)?;
            let anchor = local_root()
                .map(|root| root.join(versions::board_id(&self.path)))
                .unwrap_or_else(|| self.path.clone());
            History::keep_recovery(&anchor, &mut file, version.hash).map_err(Failure::io)?;
        }
        Ok(())
    }

    fn append_checkpoint(&mut self, frame: JournalFrame) -> Result<(), Failure> {
        let journal = self
            .journal
            .as_mut()
            .expect("checkpoint frame has a journal");
        let recovery = recovery_path(&self.path);
        let mut file = managed_file(&recovery, true)?;
        let current = self.recovery.expect("journal has a file version");
        if !current.agrees(&mut file, RECOVERY_LIMIT)? {
            return Err(project_changed());
        }
        let end = file.seek(SeekFrom::End(0)).map_err(Failure::io)?;
        if end != journal.len() {
            return Err(project_changed());
        }
        let written = (|| -> io::Result<()> {
            file.write_all(&frame.bytes)?;
            file.sync_all()?;
            file.seek(SeekFrom::Start(end))?;
            let mut check = [0u8; 8192];
            for part in frame.bytes.chunks(check.len()) {
                file.read_exact(&mut check[..part.len()])?;
                if &check[..part.len()] != part {
                    return Err(io::Error::other("恢复记录追加回读失败。"));
                }
            }
            Ok(())
        })();
        if let Err(error) = written {
            if file.set_len(end).and_then(|_| file.sync_all()).is_ok() {
                self.recovery = Some(FileVersion::new(&file, current.hash));
            }
            return Err(Failure::io(error));
        }
        self.recovery = Some(FileVersion::new(&file, journal.commit(frame)));
        Ok(())
    }

    fn start_checkpoint(
        &mut self,
        archive: Arc<Vec<u8>>,
        draft: Option<&Value>,
    ) -> Result<(), Failure> {
        let recovery = recovery_path(&self.path);
        let (version, journal) = replace_checkpoint(
            &recovery,
            self.recovery,
            self.revision.map(|version| version.hash),
            archive,
            draft,
        )?;
        self.recovery = Some(version);
        self.journal = Some(journal);
        self.unreadable_recovery = false;
        Ok(())
    }

    pub fn checkpoint_manifest(
        &mut self,
        manifest: &[u8],
        draft: Option<&Value>,
    ) -> Result<bool, Failure> {
        let Some(base) = &self.tail else {
            return Ok(false);
        };
        let Some(tail) = base.layout.replace_manifest(manifest) else {
            return Ok(false);
        };
        let offset = base.layout.offset;
        let _lock = lock_project(&self.path)?;
        let mut original =
            verified_file(&self.path, self.revision, PROJECT_LIMIT)?.ok_or_else(project_changed)?;
        self.protect_recovery()?;
        if let Some(journal) = self.journal.as_ref().filter(|_| self.journal_uses_tail) {
            if let Some(frame) = journal.frame_for_tail(offset, &tail, draft)? {
                self.append_checkpoint(frame)?;
                return Ok(true);
            }
        }
        // The recovery copy remains self-contained if the original is moved or replaced.
        original.rewind().map_err(Failure::io)?;
        let mut archive = Vec::with_capacity(offset + tail.len());
        (&mut original)
            .take(offset as u64)
            .read_to_end(&mut archive)
            .map_err(Failure::io)?;
        if archive.len() != offset {
            return Err(project_changed());
        }
        if let Some(base) = &mut self.tail {
            if base.prefix.is_none() {
                let mut prefix = Sha256::new();
                prefix.update(&archive);
                base.prefix = Some(prefix);
            }
        }
        archive.extend_from_slice(&tail);
        self.start_checkpoint(Arc::new(archive), draft)?;
        self.journal_uses_tail = true;
        Ok(true)
    }

    #[cfg(test)]
    pub fn save(&mut self, encoded: &str) -> Result<(), Failure> {
        self.save_archive(Arc::new(project_disk_bytes(encoded)?.into_owned()))
    }

    pub fn checkpoint_revision(&self) -> Option<String> {
        let journal = self.journal.as_ref()?;
        (!journal.has_draft()).then(|| hex(journal.revision()))
    }

    pub fn save_checkpoint(&mut self, receipt: &str) -> Result<(), Failure> {
        let _lock = lock_project(&self.path)?;
        let journal = self
            .journal
            .as_ref()
            .filter(|journal| !journal.has_draft() && hex(journal.revision()) == receipt)
            .ok_or_else(|| Failure::new("CONFLICT", "恢复快照已更新，请重新保存工程。"))?;
        if self.encrypted() {
            return self.publish_protected(&journal.snapshot());
        }
        if let Some(base) = self.tail.as_ref().filter(|_| self.journal_uses_tail) {
            let tail = journal.archive_tail(base.layout.offset);
            if self.save_tail_locked(&tail)? {
                return Ok(());
            }
        }
        let original = verified_file(&self.path, self.revision, PROJECT_LIMIT)?;
        let journal = self.journal.as_ref().expect("verified checkpoint receipt");
        let path = recovery_path(&self.path);
        let mut recovery = managed_file(&path, false)?;
        let version = self.recovery.expect("journal has a file version");
        if !version.agrees(&mut recovery, RECOVERY_LIMIT)? {
            return Err(project_changed());
        }
        let parts = journal.parts();
        let mut hash = Sha256::new();
        for part in &parts {
            hash.update(part);
        }
        drop(original);
        let version = replace(
            &self.path,
            &parts,
            self.revision,
            PROJECT_LIMIT,
            hash.finalize().into(),
        )?;
        // Keep the verified handle open through publication so another writer
        // cannot replace the recovery file while it protects this save.
        drop(recovery);
        if !self.journal_uses_tail {
            self.tail = Self::tail_base(version, &journal.snapshot());
        }
        self.finish_publication(version);
        Ok(())
    }

    pub fn save_manifest(&mut self, manifest: &[u8]) -> Result<bool, Failure> {
        let Some(tail) = self
            .tail
            .as_ref()
            .and_then(|base| base.layout.replace_manifest(manifest))
        else {
            return Ok(false);
        };
        let _lock = lock_project(&self.path)?;
        self.save_tail_locked(&tail)
    }

    fn save_tail_locked(&mut self, tail: &[u8]) -> Result<bool, Failure> {
        // In the single-file desktop store, publish by atomic replacement.
        if local_root().is_some() {
            return Ok(false);
        }
        project_tail::require_idle(&self.path)?;
        let mut original = match project_tail::open_exclusive(&self.path) {
            Ok(file) => file,
            Err(_) => return Ok(false),
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        if unsafe { GetFileInformationByHandle(original.as_raw_handle(), &mut info) } == 0
            || info.nNumberOfLinks != 1
            || !supports_fast_version(&original)
        {
            return Ok(false);
        }
        let version = self.revision.ok_or_else(project_changed)?;
        if !version.agrees(&mut original, PROJECT_LIMIT)? {
            return Err(project_changed());
        }
        self.protect_recovery()?;
        let recovery_path = recovery_path(&self.path);
        let recovery = if let Some(version) = self.recovery {
            let mut file = managed_file(&recovery_path, false)?;
            if !version.agrees(&mut file, RECOVERY_LIMIT)? {
                return Err(project_changed());
            }
            Some(file)
        } else {
            verified_file(&recovery_path, None, RECOVERY_LIMIT)?
        };
        let base = self.tail.as_mut().expect("tail save has a base");
        let offset = base.layout.offset;
        if base.prefix.is_none() {
            base.prefix =
                Some(project_tail::prefix_hash(&mut original, offset).map_err(Failure::io)?);
        }
        let hash = project_tail::publish(
            &self.path,
            &mut original,
            version.hash,
            offset,
            base.prefix.as_ref().unwrap(),
            tail,
        )?;
        let version = FileVersion::new(&original, hash);
        drop(recovery);
        self.finish_publication(version);
        Ok(true)
    }

    pub fn save_archive(&mut self, bytes: Arc<Vec<u8>>) -> Result<(), Failure> {
        let _lock = lock_project(&self.path)?;
        if self.encrypted() {
            self.verify()?;
            self.write_checkpoint(Some(bytes.clone()), None)?;
            return self.publish_protected(&bytes);
        }
        let original = verified_file(&self.path, self.revision, PROJECT_LIMIT)?;
        let hash = digest(&bytes);
        if self.recovery.is_none()
            && !self.unreadable_recovery
            && self.revision.is_some_and(|version| version.hash == hash)
        {
            self.tail = self
                .revision
                .and_then(|version| Self::tail_base(version, &bytes));
            return Ok(());
        }
        // Leave a durable checkpoint if publication fails after staging.
        self.write_checkpoint(Some(bytes.clone()), None)?;
        // Windows' replacement primitive requires the old destination handle to be closed.
        drop(original);
        let version = replace(&self.path, &[&bytes], self.revision, PROJECT_LIMIT, hash)?;
        self.finish_publication(version);
        self.tail = Self::tail_base(version, &bytes);
        Ok(())
    }

    // Only a user-initiated save may recreate a missing project. Keep the old
    // revision until a full archive has been published without replacing anything.
    pub fn recreate_archive(&mut self, bytes: &[u8]) -> Result<(), Failure> {
        let _lock = lock_project(&self.path)?;
        if self.encrypted() {
            self.protect_recovery()?;
            let sealed = self.seal_project(bytes)?;
            let _sidecar =
                verified_file(&recovery_path(&self.path), self.recovery, RECOVERY_LIMIT)?;
            let version = replace(&self.path, &[&sealed], None, DISK_LIMIT, digest(&sealed))?;
            drop(_sidecar);
            self.finish_publication(version);
            return Ok(());
        }
        let recovery = recovery_path(&self.path);
        let has_recovery = recovery.try_exists().map_err(Failure::io)?;
        if has_recovery {
            self.protect_recovery()?;
            verify_path(&recovery, self.recovery, RECOVERY_LIMIT)?;
        }
        let version = replace(&self.path, &[bytes], None, PROJECT_LIMIT, digest(bytes))?;
        if !has_recovery {
            self.recovery = None;
            self.unreadable_recovery = false;
        }
        self.finish_publication(version);
        self.tail = Self::tail_base(version, bytes);
        Ok(())
    }

    fn finish_publication(&mut self, version: FileVersion) {
        self.revision = Some(version);
        self.observed = None;
        self.journal = None;
        self.journal_uses_tail = false;
        let path = recovery_path(&self.path);
        if let Some(version) = self.recovery {
            if remove_if_current(&path, version).is_ok() {
                self.recovery = None;
            }
        }
    }

    /// Publish to an unbound destination selected for this save.
    #[cfg(test)]
    pub fn save_as(&mut self, encoded: &str) -> Result<(), Failure> {
        let bytes = project_disk_bytes(encoded)?;
        self.save_archive_as(&bytes)
    }

    pub fn save_archive_as(&mut self, bytes: &[u8]) -> Result<(), Failure> {
        if self.encrypted() {
            return Err(desktop_encryption::invalid());
        }
        if self.revision.is_some() && bytes.starts_with(ENCRYPTED_MAGIC) {
            return Err(Failure::new("CONFLICT", "请为加密副本选择新的文件名。"));
        }
        let _lock = lock_project(&self.path)?;
        let temp = stage_output(&self.path, bytes)?;
        require_no_recovery(&self.path)?;
        let hash = digest(bytes);
        let history =
            backup_before_replace(&self.path, self.revision, PROJECT_LIMIT, hash, &[bytes])?;
        // A recovery created at the destination during staging still belongs to its project.
        require_no_recovery(&self.path)?;
        let file = publish_replacement(temp, self.revision.is_some())?;
        if let Some(history) = history {
            history.published();
        }
        let version = FileVersion::new(&file, hash);
        self.revision = Some(version);
        self.tail = Self::tail_base(version, bytes);
        self.observed = None;
        Ok(())
    }

    pub fn rename_saved(&mut self, location: PathBuf) -> Result<(), Failure> {
        let _lock = lock_project(&self.path)?;
        let _destination_lock = if self.path == location
            || fs::canonicalize(&location).is_ok_and(|canonical| canonical == self.path)
        {
            None
        } else {
            Some(lock_project(&location)?)
        };
        let mut original = verified_file(&self.path, self.revision, self.disk_limit())?;
        project_tail::require_idle(&location)?;
        if recovery_path(&self.path)
            .try_exists()
            .map_err(Failure::io)?
            || recovery_path(&location).try_exists().map_err(Failure::io)?
        {
            return Err(Failure::new(
                "CONFLICT",
                "有恢复文件占用工程位置，无法重命名。",
            ));
        }
        if _destination_lock.is_some() {
            if location.try_exists().map_err(Failure::io)? {
                return Err(project_changed());
            }
            if local_root().is_none() {
                History::copy_for_rename(
                    &location,
                    original.as_mut().ok_or_else(project_changed)?,
                    self.revision.ok_or_else(project_changed)?.hash,
                )
                .map_err(Failure::io)?;
            }
            verify_path(&self.path, self.revision, self.disk_limit())?;
            require_no_recovery(&location)?;
        }
        let from: Vec<u16> = self.path.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = location.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
            return Err(Failure::io(io::Error::last_os_error()));
        }
        self.path = location;
        Ok(())
    }
}

fn open_regular(path: &Path, limit: usize) -> Result<Option<fs::File>, Failure> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => {}
        Ok(_) => return Err(Failure::new("INVALID", "请选择普通的 .mgcanvas 工程文件。")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(Failure::io(error)),
    }
    let file = match fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
        .open(path)
    {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(Failure::io(error)),
    };
    let metadata = file.metadata().map_err(Failure::io)?;
    if !metadata.is_file() || unsafe { GetFileType(file.as_raw_handle()) } != FILE_TYPE_DISK {
        return Err(Failure::new("INVALID", "请选择普通的 .mgcanvas 工程文件。"));
    }
    if metadata.len() > limit as u64 {
        return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
    }
    Ok(Some(file))
}

fn regular_metadata(metadata: &fs::Metadata) -> bool {
    metadata.is_file() && metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
}

fn read_contents(
    file: &mut fs::File,
    limit: usize,
) -> Result<(Vec<u8>, Option<FileStamp>), Failure> {
    let before = FileStamp::read(file);
    file.rewind().map_err(Failure::io)?;
    let capacity = before.map_or(0, |stamp| stamp.size.min(limit as u64) as usize);
    let mut bytes = Vec::with_capacity(capacity);
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(Failure::io)?;
    if bytes.len() > limit {
        return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
    }
    let stamp = FileStamp::read(file);
    if stamp != before {
        return Err(project_changed());
    }
    Ok((bytes, stamp))
}

fn read_snapshot(file: &mut fs::File, limit: usize) -> Result<(Vec<u8>, FileVersion), Failure> {
    let (bytes, stamp) = read_contents(file, limit)?;
    let version = FileVersion::snapshot(file, stamp, digest(&bytes));
    Ok((bytes, version))
}

fn hash_snapshot(file: &mut fs::File, limit: usize) -> Result<FileVersion, Failure> {
    let before = FileStamp::read(file);
    file.rewind().map_err(Failure::io)?;
    let mut hash = Sha256::new();
    let mut chunk = [0; 64 * 1024];
    let mut stream = file.take(limit as u64 + 1);
    loop {
        let count = stream.read(&mut chunk).map_err(Failure::io)?;
        if count == 0 {
            break;
        }
        hash.update(&chunk[..count]);
    }
    if stream.limit() == 0 {
        return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
    }
    let stamp = FileStamp::read(file);
    if stamp != before {
        return Err(project_changed());
    }
    Ok(FileVersion::snapshot(file, stamp, hash.finalize().into()))
}

fn read_file(path: &Path, limit: usize) -> Result<Option<(Vec<u8>, FileVersion)>, Failure> {
    open_regular(path, limit)?
        .map(|mut file| read_snapshot(&mut file, limit))
        .transpose()
}

pub fn read_import(path: &Path) -> Result<Vec<u8>, Failure> {
    project_tail::require_idle(path)?;
    let mut file = open_regular(path, DISK_LIMIT)?
        .ok_or_else(|| Failure::new("IO", "找不到要导入的文件。"))?;
    let (bytes, _) = read_contents(&mut file, DISK_LIMIT)?;
    if bytes.len() > PROJECT_LIMIT && !bytes.starts_with(ENCRYPTED_MAGIC) {
        return Err(Failure::new("TOO_LARGE", "工程文件过大。"));
    }
    Ok(bytes)
}

fn disk_version(path: &Path, limit: usize) -> Result<Option<FileVersion>, Failure> {
    open_regular(path, limit)?
        .map(|mut file| hash_snapshot(&mut file, limit))
        .transpose()
}

fn verify_path(path: &Path, expected: Option<FileVersion>, limit: usize) -> Result<(), Failure> {
    verified_file(path, expected, limit).map(|_| ())
}

fn verified_file(
    path: &Path,
    expected: Option<FileVersion>,
    limit: usize,
) -> Result<Option<fs::File>, Failure> {
    if limit == PROJECT_LIMIT || limit == DISK_LIMIT {
        project_tail::require_idle(path)?;
    }
    match (open_regular(path, limit)?, expected) {
        (None, None) => Ok(None),
        (Some(mut file), Some(version)) => {
            if version.agrees(&mut file, limit)? {
                Ok(Some(file))
            } else {
                Err(project_changed())
            }
        }
        _ => Err(project_changed()),
    }
}

fn managed_file(path: &Path, writable: bool) -> Result<fs::File, Failure> {
    let mut options = fs::OpenOptions::new();
    options
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION);
    if writable {
        options.read(true).write(true);
    } else {
        options.access_mode(GENERIC_READ | DELETE);
    }
    let file = options.open(path).map_err(Failure::io)?;
    if !regular_metadata(&file.metadata().map_err(Failure::io)?) {
        return Err(project_changed());
    }
    Ok(file)
}

fn remove_if_current(path: &Path, version: FileVersion) -> Result<(), Failure> {
    let mut file = managed_file(path, false)?;
    if !version.agrees(&mut file, RECOVERY_LIMIT)? {
        return Err(project_changed());
    }
    delete_open_file(&file).map_err(Failure::io)
}

fn require_no_recovery(path: &Path) -> Result<(), Failure> {
    project_tail::require_idle(path)?;
    match fs::symlink_metadata(recovery_path(&path)) {
        Ok(_) => Err(Failure::new(
            "CONFLICT",
            "该位置已有恢复文件，请先打开相应工程或选择另一个文件名。",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(Failure::io(error)),
    }
}

fn backup_before_replace(
    path: &Path,
    expected: Option<FileVersion>,
    limit: usize,
    next: Revision,
    parts: &[&[u8]],
) -> Result<Option<History>, Failure> {
    let mut original = verified_file(path, expected, limit)?;
    let previous = original.as_mut().zip(expected.map(|version| version.hash));
    let history = if local_root().is_none() {
        Some(History::prepare(path, previous, next, parts).map_err(Failure::io)?)
    } else {
        None
    };
    // An external process can rename the file during backup.
    verify_path(path, expected, limit)?;
    Ok(history)
}

fn replace(
    path: &Path,
    parts: &[&[u8]],
    expected: Option<FileVersion>,
    limit: usize,
    hash: Revision,
) -> Result<FileVersion, Failure> {
    let temp = stage_output_parts(path, parts)?;
    let history = if limit == PROJECT_LIMIT || limit == DISK_LIMIT {
        backup_before_replace(path, expected, limit, hash, parts)?
    } else {
        verify_path(path, expected, limit)?;
        None
    };
    let file = publish_replacement(temp, expected.is_some())?;
    if let Some(history) = history {
        history.published();
    }
    Ok(FileVersion::new(&file, hash))
}

fn replace_checkpoint(
    path: &Path,
    expected: Option<FileVersion>,
    base: Option<Revision>,
    contents: Arc<Vec<u8>>,
    draft: Option<&Value>,
) -> Result<(FileVersion, Journal), Failure> {
    let (header, checksum, journal) = Journal::start(base, contents.clone(), draft)?;
    let version = replace(
        path,
        &[&header, &contents, &checksum],
        expected,
        RECOVERY_LIMIT,
        journal.revision(),
    )?;
    Ok((version, journal))
}

fn publish_replacement(temp: StagedOutput, replace_existing: bool) -> Result<fs::File, Failure> {
    temp.publish(replace_existing).map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            project_changed()
        } else {
            Failure::io(error)
        }
    })
}

pub fn unused_desktop_project(
    directory: &Path,
    name: &str,
    current: Option<&Path>,
) -> Result<PathBuf, Failure> {
    let stem = name.strip_suffix(".mgcanvas").unwrap_or(name);
    for index in 1..=10_000 {
        let path = directory.join(if index == 1 {
            name.to_owned()
        } else {
            format!("{stem} ({index}).mgcanvas")
        });
        let exists = path.try_exists().map_err(Failure::io)?;
        if exists
            && current.is_some_and(|current| {
                path == current
                    || fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_file())
                        && fs::canonicalize(&path).is_ok_and(|canonical| canonical == current)
            })
        {
            return Ok(path);
        }
        if !exists
            && !path
                .with_extension("mgcanvas-history")
                .try_exists()
                .map_err(Failure::io)?
            && !recovery_path(&path).try_exists().map_err(Failure::io)?
        {
            return Ok(path);
        }
    }
    Err(Failure::new("IO", "桌面上没有可用的工程文件名。"))
}

pub fn draft_path(directory: &Path, id: &str) -> Result<PathBuf, Failure> {
    if !super::desktop_storage::valid_draft_id(id) {
        return Err(Failure::new("INVALID", "恢复文件编号无效。"));
    }
    Ok(directory.join(id).with_extension(RECOVERY_EXT))
}

pub fn list_drafts(directory: &Path) -> Result<Vec<DraftEntry>, Failure> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(Failure::io(error)),
    };
    let mut drafts = Vec::new();
    for entry in entries {
        let entry = entry.map_err(Failure::io)?;
        let path = entry.path();
        let Some(id) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if !path.extension().is_some_and(|ext| ext == RECOVERY_EXT)
            || draft_path(directory, id).is_err()
            || !entry.file_type().map_err(Failure::io)?.is_file()
        {
            continue;
        }
        let metadata = entry.metadata().map_err(Failure::io)?;
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |time| time.as_millis() as u64);
        drafts.push(DraftEntry {
            id: id.to_owned(),
            modified,
            size: metadata.len(),
        });
    }
    drafts.sort_by_key(|entry| std::cmp::Reverse(entry.modified));
    Ok(drafts)
}

#[cfg(test)]
pub fn read_draft(path: &Path) -> Result<Recovery, Failure> {
    read_draft_with_password(path, None)
}

pub fn read_draft_with_password(
    path: &Path,
    password: Option<&Password>,
) -> Result<Recovery, Failure> {
    let (bytes, _) =
        read_file(path, RECOVERY_LIMIT)?.ok_or_else(|| Failure::new("IO", "找不到恢复文件。"))?;
    if bytes.starts_with(ENCRYPTED_MAGIC) {
        let pass = password.ok_or_else(|| Failure::new("LOCKED", "ENCRYPTED_DRAFT"))?;
        return protected::read_private_draft(&bytes, pass);
    }
    if password.is_some() {
        return Err(project_changed());
    }
    decode_recovery(&bytes)
        .filter(|(base, _)| base.is_none())
        .map(|(_, value)| value)
        .ok_or_else(|| Failure::new("INVALID", "恢复文件不完整或校验失败。"))
}

pub fn save_draft(
    path: &Path,
    archive: Arc<Vec<u8>>,
    draft: Option<&Value>,
) -> Result<(), Failure> {
    fs::create_dir_all(path.parent().unwrap()).map_err(Failure::io)?;
    let _lock = lock_project(path)?;
    require_unencrypted(path)?;
    let expected = disk_version(path, RECOVERY_LIMIT)?;
    replace_checkpoint(path, expected, None, archive, draft)?;
    Ok(())
}

fn project_changed() -> Failure {
    Failure::new(
        "CONFLICT",
        "磁盘上的工程文件已更改，请重新打开工程或导出当前副本。",
    )
}

pub enum ProjectDialog {
    AttachmentFolder,
    AttachmentFile,
    RecoveryFolder,
    Open,
    Import,
    Save(String),
    ImportMindMap,
    ExportDocument(DocumentExportFormat, String),
}

pub async fn choose_path(
    window: Window,
    purpose: ProjectDialog,
    start_in: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    let (send, reply) = tokio::sync::oneshot::channel();
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            // The Windows event loop owns the STA and the dialog's parent window.
            let _ = send.send(show_dialog(&owner, purpose, start_in.as_deref()));
        })
        .map_err(|error| error.to_string())?;
    reply.await.map_err(|error| error.to_string())?
}

fn show_dialog(
    owner: &Window,
    purpose: ProjectDialog,
    start_in: Option<&Path>,
) -> Result<Option<PathBuf>, String> {
    let owner = owner.hwnd().map_err(|error| error.to_string())?;
    let folder_picker = matches!(purpose, ProjectDialog::RecoveryFolder | ProjectDialog::AttachmentFolder);
    let attachment = matches!(
        purpose,
        ProjectDialog::ExportDocument(DocumentExportFormat::Attachment, _) | ProjectDialog::AttachmentFile
    );
    let (title, extension, filter, save_name) = match &purpose {
        ProjectDialog::AttachmentFolder => (w!("选择附件文件夹 · Select folder"),w!(""),COMDLG_FILTERSPEC::default(),None),
        ProjectDialog::AttachmentFile => (w!("选择引用的文件 · Select source file"),w!(""),COMDLG_FILTERSPEC {pszName:w!("所有文件"),pszSpec:w!("*.*")},None),
        ProjectDialog::RecoveryFolder => (
            w!("选择自动保存文件夹"),
            w!(""),
            COMDLG_FILTERSPEC::default(),
            None,
        ),
        ProjectDialog::Save(name) => (
            w!("选择工程文件的保存位置"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("图个明白工程 · Map It Out project (*.mgcanvas)"),
                pszSpec: w!("*.mgcanvas"),
            },
            Some(name),
        ),
        ProjectDialog::Open => (
            w!("打开工程 · Open Map It Out project"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("图个明白工程和恢复文件 · Projects and recovery files"),
                pszSpec: w!("*.mgcanvas;*.mgcanvas-recovery"),
            },
            None,
        ),
        ProjectDialog::Import => (
            w!("导入文件为副本"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("图个明白工程和 Markdown 文档 · Projects and Markdown files"),
                pszSpec: w!("*.mgcanvas;*.json;*.md;*.markdown"),
            },
            None,
        ),
        ProjectDialog::ImportMindMap => (
            w!("导入脑图文件"),
            w!(""),
            COMDLG_FILTERSPEC {
                pszName: w!("脑图大纲 (Markdown、OPML、Word)"),
                pszSpec: w!("*.md;*.markdown;*.opml;*.docx"),
            },
            None,
        ),
        ProjectDialog::ExportDocument(format, name) => {
            let (title, extension, filter) = format.dialog();
            (title, extension, filter, Some(name))
        }
    };
    let path = (|| unsafe {
        let dialog: IFileDialog = if save_name.is_some() {
            let save: IFileSaveDialog =
                CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
            save.into()
        } else {
            let open: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            open.into()
        };
        let mut options = dialog.GetOptions()? | FOS_FORCEFILESYSTEM;
        if folder_picker {
            options |= FOS_PICKFOLDERS;
        } else if !attachment {
            options |= FOS_STRICTFILETYPES;
        }
        if folder_picker {
            dialog.SetOptions(options)?;
        } else if save_name.is_some() {
            dialog.SetOptions(options | FOS_OVERWRITEPROMPT)?;
        } else {
            dialog.SetOptions(options | FOS_FILEMUSTEXIST)?;
        }
        dialog.SetTitle(title)?;
        if !folder_picker {
            dialog.SetFileTypes(&[filter])?;
        }
        if !folder_picker && !attachment && !matches!(purpose, ProjectDialog::ImportMindMap) {
            dialog.SetDefaultExtension(extension)?;
        }
        if let Some(folder) = start_in {
            if let Ok(location) = SHCreateItemFromParsingName::<_, _, IShellItem>(
                &HSTRING::from(folder.as_os_str()),
                None,
            ) {
                let _ = dialog.SetFolder(&location);
            }
        }
        if let Some(name) = save_name {
            dialog.SetFileName(&HSTRING::from(name.as_str()))?;
        }
        match dialog.Show(Some(owner)) {
            Ok(()) => {
                let name = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
                let path = PathBuf::from(OsString::from_wide(name.as_wide()));
                CoTaskMemFree(Some(name.0.cast()));
                Ok(Some(path))
            }
            Err(error) if error.code() == HRESULT::from_win32(ERROR_CANCELLED.0) => Ok(None),
            Err(error) => Err(error),
        }
    })()
    .map_err(|error| error.to_string())?;
    let export_extension;
    let allowed: &[&str] = match purpose {
        ProjectDialog::RecoveryFolder | ProjectDialog::AttachmentFolder => return Ok(path),
        ProjectDialog::AttachmentFile => &[],
        ProjectDialog::Save(_) => &["mgcanvas"],
        ProjectDialog::Open => &["mgcanvas", RECOVERY_EXT],
        ProjectDialog::Import => &["mgcanvas", "json", "md", "markdown"],
        ProjectDialog::ImportMindMap => OUTLINE_EXTENSIONS,
        ProjectDialog::ExportDocument(DocumentExportFormat::Attachment, _) => &[],
        ProjectDialog::ExportDocument(format, _) => {
            export_extension = format.extension();
            std::slice::from_ref(&export_extension)
        }
    };
    if path.as_ref().is_some_and(|path| {
        !path.is_absolute()
            || path.file_name().and_then(|name| name.to_str()).is_none()
            || !allowed.is_empty()
                && !path.extension().is_some_and(|ext| {
                    allowed
                        .iter()
                        .any(|allowed| ext.eq_ignore_ascii_case(allowed))
                })
    }) {
        return Err("请选择有效的文件名及扩展名。".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_recovery::legacy_recovery_bytes;
    use mg_canvas_desktop::desktop_control::read_project;
    use std::{
        process::{Child, Command},
        thread,
        time::{Duration, Instant},
    };

    #[test]
    #[ignore = "manual Windows project I/O benchmark"]
    fn bench_native_project_io() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("bench.mgcanvas");
        let mut bytes = vec![0xa5; 45 * 1024 * 1024];
        bytes[..4].copy_from_slice(b"PK\x03\x04");
        let initial = Arc::new(bytes.clone());
        let mut file = ProjectFile::new("bench".into(), path.clone());
        file.save_archive_as(&initial).unwrap();
        let mut opens = Vec::new();
        let mut saves = Vec::new();
        let mut checkpoints = Vec::new();
        let mut reuse = Vec::new();
        for i in 0..9 {
            let end = bytes.len() - 1;
            bytes[end] = i;
            let start = Instant::now();
            let (mut reopened, ..) = ProjectFile::open_bytes("bench".into(), path.clone()).unwrap();
            let open = start.elapsed();
            let start = Instant::now();
            reopened
                .checkpoint_archive(Some(initial.clone()), None)
                .unwrap();
            let checkpoint = start.elapsed();
            let start = Instant::now();
            reopened.save_archive(Arc::new(bytes.clone())).unwrap();
            let save = start.elapsed();
            reopened
                .checkpoint_archive(Some(initial.clone()), None)
                .unwrap();
            let receipt = reopened.checkpoint_revision().unwrap();
            let start = Instant::now();
            reopened.save_checkpoint(&receipt).unwrap();
            if i >= 2 {
                opens.push(open);
                checkpoints.push(checkpoint);
                saves.push(save);
                reuse.push(start.elapsed());
            }
        }
        fn median_ms(mut samples: Vec<Duration>) -> f64 {
            samples.sort_unstable();
            samples[samples.len() / 2].as_secs_f64() * 1000.0
        }
        println!(
            "45 MiB, 7 samples: open {:.1} ms, first checkpoint {:.1} ms, save after checkpoint {:.1} ms, save reusing checkpoint {:.1} ms",
            median_ms(opens),
            median_ms(checkpoints),
            median_ms(saves),
            median_ms(reuse)
        );
    }

    #[test]
    #[ignore = "run through scripts/bench-project-tail.ts with generated fixtures"]
    fn bench_tail_publication() {
        #[derive(serde::Deserialize)]
        struct Case {
            mib: usize,
            original: String,
            replacement: String,
            manifests: [String; 2],
            offset: usize,
        }
        fn stats(mut times: Vec<f64>) -> Value {
            times.sort_by(f64::total_cmp);
            let n = times.len();
            serde_json::json!({
                "medianMs": (times[(n - 1) / 2] + times[n / 2]) / 2.0,
                "p95Ms": times[(n as f64 * 0.95).ceil() as usize - 1],
            })
        }
        let inputs = PathBuf::from(std::env::var_os("MGCANVAS_TAIL_QA").unwrap());
        let samples: usize = std::env::var("MGCANVAS_TAIL_SAMPLES")
            .unwrap()
            .parse()
            .unwrap();
        let cases: Vec<Case> =
            serde_json::from_slice(&fs::read(inputs.join("cases.json")).unwrap()).unwrap();
        let disk = tempfile::tempdir().unwrap();
        let mut results = Vec::new();
        for case in cases {
            let before = Arc::new(fs::read(inputs.join(case.original)).unwrap());
            let after = Arc::new(fs::read(inputs.join(case.replacement)).unwrap());
            assert_eq!(before[..case.offset], after[..case.offset]);
            let full_path = disk.path().join(format!("full-{}.mgcanvas", case.mib));
            let tail_path = disk.path().join(format!("tail-{}.mgcanvas", case.mib));
            let mut full = ProjectFile::new("benchmark".into(), full_path.clone());
            full.save_archive_as(&before).unwrap();
            let mut tail = ProjectFile::new("benchmark".into(), tail_path.clone());
            tail.save_archive_as(&before).unwrap();
            let manifests = case
                .manifests
                .map(|name| fs::read(inputs.join(name)).unwrap());
            let started = Instant::now();
            let first_tail_ms = if case.mib > 0 {
                assert!(tail.save_manifest(&manifests[1]).unwrap());
                let time = started.elapsed().as_secs_f64() * 1000.0;
                assert!(tail.save_manifest(&manifests[0]).unwrap());
                Some(time)
            } else {
                assert!(!tail.save_manifest(&manifests[1]).unwrap());
                None
            };
            let (header, checksum, _) =
                Journal::start(Some(full.revision.unwrap().hash), after.clone(), None).unwrap();
            let full_writes = after.len() * 2 + header.len() + checksum.len();
            let mut full_times = Vec::new();
            let mut tail_times = Vec::new();
            let mut expected = &before;
            for i in 0..samples + 2 {
                expected = if i % 2 == 0 { &after } else { &before };
                for is_full in [i % 2 == 0, i % 2 != 0] {
                    let started = Instant::now();
                    if is_full {
                        full.save_archive(expected.clone()).unwrap();
                    } else if case.mib > 0 {
                        assert!(tail
                            .save_manifest(&manifests[usize::from(i % 2 == 0)])
                            .unwrap());
                    } else {
                        continue;
                    }
                    if i >= 2 {
                        let times = if is_full {
                            &mut full_times
                        } else {
                            &mut tail_times
                        };
                        times.push(started.elapsed().as_secs_f64() * 1000.0);
                    }
                }
            }
            assert_eq!(fs::read(&full_path).unwrap(), **expected);
            if case.mib > 0 {
                assert_eq!(fs::read(&tail_path).unwrap(), **expected);
                assert_eq!(full.revision.unwrap().hash, tail.revision.unwrap().hash);
                let edited = usize::from(Arc::ptr_eq(expected, &before));
                assert!(tail
                    .checkpoint_manifest(&manifests[1 - edited], None)
                    .unwrap());
                assert!(tail.checkpoint_manifest(&manifests[edited], None).unwrap());
                let (_, _, recovery) =
                    ProjectFile::open_bytes("reopen".into(), tail_path.clone()).unwrap();
                let recovered = recovery.expect("edited archive remains recoverable");
                assert!(!recovered.copy_only);
                assert_eq!(recovered.contents, **[&before, &after][edited]);
            }
            results.push(serde_json::json!({
                "mib":case.mib,"firstTailMs":first_tail_ms,"fullWriteBytes":full_writes,
                "full":stats(full_times),"tail":(!tail_times.is_empty()).then(|| stats(tail_times)),
            }));
        }
        println!("TAIL_BENCHMARK {}", Value::Array(results));
    }

    struct RecoveryProcess(Child);
    impl Drop for RecoveryProcess {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    impl RecoveryProcess {
        fn start(path: &Path, mode: &str) -> Self {
            Self(
                Command::new(std::env::current_exe().unwrap())
                    .args([
                        "--exact",
                        "desktop_project::tests::recovery_process",
                        "--ignored",
                    ])
                    .env("MGCANVAS_TEST_PROJECT", path)
                    .env("MGCANVAS_TEST_MODE", mode)
                    .spawn()
                    .unwrap(),
            )
        }
    }

    #[test]
    #[ignore = "subprocess entry point for the interrupted recovery test"]
    fn recovery_process() {
        let path = PathBuf::from(std::env::var_os("MGCANVAS_TEST_PROJECT").unwrap());
        let root = path.parent().unwrap();
        if std::env::var("MGCANVAS_TEST_MODE").as_deref() == Ok("scan") {
            stage_output(&path, b"independent writer").unwrap();
            return;
        }
        let (mut file, Some(project), _) = ProjectFile::open("child".into(), path.clone()).unwrap()
        else {
            panic!("missing initial test project")
        };
        file.checkpoint(&project, Some(&serde_json::json!({"value":"草稿 1"})))
            .unwrap();
        for i in 2..=5 {
            file.checkpoint_cached(Some(&serde_json::json!({"value":format!("草稿 {i}")})))
                .unwrap();
        }
        let owned = stage_output(&path, b"unfinished publication").unwrap();
        let _lock = lock_project(&path).unwrap();
        fs::write(
            root.join("ready"),
            owned.path().file_name().unwrap().to_str().unwrap(),
        )
        .unwrap();
        thread::sleep(Duration::from_secs(30));
    }

    #[test]
    fn interrupted_writer_releases_the_lock_reaps_its_stage_and_keeps_the_latest_draft() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("shared.mgcanvas");
        let sidecar = path.with_extension(RECOVERY_EXT);
        let foreign = root.path().join(".tmp-user-file");
        let original = format!(
            r#"{{"title":"原始","assets":{{"image":"{}"}}}}"#,
            "a".repeat(4 * 1024 * 1024)
        );
        fs::write(&path, &original).unwrap();
        fs::write(&foreign, "leave this alone").unwrap();
        let (mut stale, _, _) = ProjectFile::open("stale".into(), path.clone()).unwrap();
        let mut writer = RecoveryProcess::start(&path, "write");
        let deadline = Instant::now() + Duration::from_secs(15);
        let owned = loop {
            if let Ok(name) = fs::read_to_string(root.path().join("ready")) {
                if !name.is_empty() {
                    break root.path().join(name);
                }
            }
            assert!(Instant::now() < deadline && writer.0.try_wait().unwrap().is_none());
            thread::sleep(Duration::from_millis(25));
        };
        assert!(owned.is_file());
        assert_eq!(stale.save("rival").unwrap_err().code, "CONFLICT");
        let mut reviewer = RecoveryProcess::start(&path, "scan");
        assert!(reviewer.0.wait().unwrap().success());
        assert!(
            owned.is_file(),
            "an active writer's staging file was removed"
        );
        writer.0.kill().unwrap();
        writer.0.wait().unwrap();
        assert_eq!(read_project(&path).unwrap(), original);
        assert!(sidecar.metadata().unwrap().len() < original.len() as u64 + 1024);

        let (mut reopened, _, recovery) =
            ProjectFile::open("restore".into(), path.clone()).unwrap();
        let recovery = recovery.unwrap();
        assert!(!recovery.copy_only);
        assert_eq!(recovery.contents, original.as_bytes());
        assert_eq!(recovery.draft.unwrap()["value"], "草稿 5");
        let changed = original.replacen("原始", "授权保存", 1);
        reopened.save(&changed).unwrap();
        assert!(!sidecar.exists());
        assert!(!owned.exists());
        assert_eq!(fs::read_to_string(foreign).unwrap(), "leave this alone");
        assert_eq!(read_project(&path).unwrap(), changed);
        assert_eq!(stale.save("stale process").unwrap_err().code, "CONFLICT");

        let before = path.metadata().unwrap().modified().unwrap();
        reopened.save(&changed).unwrap();
        assert_eq!(path.metadata().unwrap().modified().unwrap(), before);
        assert!(!sidecar.exists());
    }

    #[test]
    fn recovery_cleanup_preserves_a_replacement_written_by_an_external_process() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("project.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, ..) = ProjectFile::open("one".into(), path.clone()).unwrap();
        file.checkpoint("checkpoint", None).unwrap();
        let prior = file.recovery.unwrap();
        let recovery = path.with_extension(RECOVERY_EXT);
        fs::remove_file(&recovery).unwrap();
        let other = legacy_recovery_bytes(Some(digest(b"original")), "other draft", None).unwrap();
        fs::write(&recovery, &other).unwrap();
        assert_eq!(
            remove_if_current(&recovery, prior).unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(fs::read(&recovery).unwrap(), other);
    }

    #[test]
    fn project_identity_tracks_aliases_and_a_replaced_path() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("图纸 Draft.mgcanvas");
        let alias = root.path().join("alias.mgcanvas");
        let other = root.path().join("other");
        fs::create_dir(&other).unwrap();
        fs::write(&path, b"original").unwrap();
        fs::hard_link(&path, &alias).unwrap();
        fs::copy(&path, other.join(path.file_name().unwrap())).unwrap();
        let original = ProjectLocation::resolve(path.clone()).unwrap();
        let spelling =
            ProjectLocation::resolve(other.join("..").join("图纸 draft.MGCANVAS")).unwrap();
        let hard_link = ProjectLocation::resolve(alias).unwrap();
        let same_name = ProjectLocation::resolve(other.join(path.file_name().unwrap())).unwrap();
        assert!(original.same_file(&spelling));
        assert!(original.same_file(&hard_link));
        assert!(!original.same_file(&same_name));

        let mut file = ProjectFile::selected("test".into(), original.path.clone()).unwrap();
        file.save("edited").unwrap();
        let saved = ProjectLocation::resolve(path).unwrap();
        assert!(original.same_file(&saved));
        assert!(!saved.same_file(&hard_link));
    }

    #[test]
    fn clearing_does_not_age_out_the_last_populated_board_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clear.mgcanvas");
        let history = path.with_extension("mgcanvas-history");
        let mut file = ProjectFile::new("start".into(), path.clone());
        file.save_as("day start").unwrap();
        file.save("populated board").unwrap();
        for index in 0..12 {
            let (mut reopened, ..) =
                ProjectFile::open_bytes("reopened".into(), path.clone()).unwrap();
            reopened.protect_before_clear().unwrap();
            reopened.save(&format!("empty view {index}")).unwrap();
        }
        let versions = || {
            fs::read_dir(&history)
                .unwrap()
                .map(|entry| entry.unwrap().path())
                .filter(|path| History::is_copy(path))
                .map(|path| fs::read(path).unwrap())
                .collect::<Vec<_>>()
        };
        assert!(versions().contains(&b"populated board".to_vec()));
        assert!(versions().len() <= 7);
        assert_eq!(fs::read(&path).unwrap(), b"empty view 11");
        let (mut resumed, ..) = ProjectFile::open_bytes("resumed".into(), path).unwrap();
        resumed.save("new populated board").unwrap();
        resumed.resume_rotation();
        assert!(!fs::read_dir(history).unwrap().any(|entry| entry
            .unwrap()
            .path()
            .extension()
            .unwrap()
            == "ref"));
    }

    #[test]
    fn first_publication_survives_corruption_and_history_only_opens_as_a_copy() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("首次保存.mgcanvas");
        let history = path.with_extension("mgcanvas-history");
        fs::create_dir(&history).unwrap();
        fs::write(history.join("other.mgcanvas"), "user file").unwrap();
        let mut file = ProjectFile::selected("first".into(), path.clone()).unwrap();
        file.save_as("first content").unwrap();
        fs::write(&path, b"partial").unwrap();
        let saved = fs::read_dir(&history)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| History::is_copy(path))
            .unwrap();
        let (mut opened, original, recovery) =
            ProjectFile::open_bytes("copy".into(), saved.clone()).unwrap();
        assert!(original.is_none());
        let recovered = recovery.unwrap();
        assert!(recovered.copy_only);
        assert_eq!(recovered.contents, b"first content");
        assert!(opened.verify().is_err());
        assert!(opened.checkpoint("overwrite", None).is_err());
        assert!(!saved.with_extension(RECOVERY_EXT).exists());
        assert_eq!(fs::read(&saved).unwrap(), b"first content");
        assert_eq!(fs::read(&path).unwrap(), b"partial");
        assert_eq!(
            fs::read(history.join("other.mgcanvas")).unwrap(),
            b"user file"
        );
    }

    #[test]
    fn replacing_an_inherited_journal_preserves_its_draft_as_a_standalone_recovery() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("before.mgcanvas");
        let history = path.with_extension("mgcanvas-history");
        fs::write(&path, b"original").unwrap();
        let draft = serde_json::json!({"text":"输入中的草稿"});
        let (mut file, ..) = ProjectFile::open_bytes("first".into(), path.clone()).unwrap();
        file.checkpoint("unsaved", Some(&draft)).unwrap();
        let raw = fs::read(path.with_extension(RECOVERY_EXT)).unwrap();
        let (mut reopened, ..) = ProjectFile::open_bytes("second".into(), path.clone()).unwrap();
        fs::write(&history, b"occupied").unwrap();
        assert!(reopened.checkpoint("fresh", None).is_err());
        assert_eq!(fs::read(path.with_extension(RECOVERY_EXT)).unwrap(), raw);
        fs::remove_file(&history).unwrap();
        reopened.checkpoint("fresh", None).unwrap();
        let previous = fs::read_dir(&history)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert_eq!(previous.extension().unwrap(), RECOVERY_EXT);
        assert_eq!(fs::read(&previous).unwrap(), raw);
        let (copy, main, recovered) =
            ProjectFile::open_bytes("history".into(), project_path(previous)).unwrap();
        assert!(main.is_none() && copy.verify().is_err());
        let recovered = recovered.unwrap();
        assert!(recovered.copy_only);
        assert_eq!(recovered.draft, Some(draft));
        assert_eq!(recovered.contents, b"unsaved");
        for text in ["session A", "session B", "session C"] {
            let (mut opened, ..) = ProjectFile::open_bytes("next".into(), path.clone()).unwrap();
            opened.checkpoint(text, None).unwrap();
            opened.checkpoint(text, None).unwrap();
        }
        let mut prior = fs::read_dir(history)
            .unwrap()
            .map(|entry| {
                let path = project_path(entry.unwrap().path());
                ProjectFile::open_bytes("review".into(), path)
                    .unwrap()
                    .2
                    .unwrap()
                    .contents
            })
            .collect::<Vec<_>>();
        prior.sort();
        assert_eq!(prior, [b"session A", b"session B"]);
    }

    #[test]
    fn completed_saves_keep_history_and_backup_failure_leaves_the_checkpoint() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("历史.mgcanvas");
        let history = path.with_extension("mgcanvas-history");
        let mut file = ProjectFile::new("test".into(), path.clone());
        file.save_as("original").unwrap();
        let first = fs::read_dir(&history)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert_eq!(fs::read(&first).unwrap(), b"original");
        file.checkpoint("checkpoint", None).unwrap();
        file.save_checkpoint(&file.checkpoint_revision().unwrap())
            .unwrap();
        file.save("manual").unwrap();
        super::super::desktop_documents::save_document_export(&path, b"export").unwrap();
        let mut entries: Vec<_> = fs::read_dir(&history)
            .unwrap()
            .map(|entry| fs::read(entry.unwrap().path()).unwrap())
            .collect();
        entries.sort();
        assert_eq!(
            entries,
            [b"checkpoint".as_slice(), b"export", b"manual", b"original"]
        );
        let (mut file, ..) = ProjectFile::open_bytes("retry".into(), path.clone()).unwrap();
        fs::rename(&history, root.path().join("kept")).unwrap();
        fs::write(&history, b"other file").unwrap();
        assert!(file.save("new edit").is_err());
        assert_eq!(fs::read(&history).unwrap(), b"other file");
        assert_eq!(fs::read(&path).unwrap(), b"export");
        let (_, _, recovery) = ProjectFile::open_bytes("reopen".into(), path).unwrap();
        assert_eq!(recovery.unwrap().contents, b"new edit");
    }

    #[test]
    fn malformed_recovery_is_not_overwritten_and_sealed_export_requires_a_new_path() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        fs::write(&path, b"original").unwrap();
        assert!(
            super::super::desktop_documents::save_document_export(&path, ENCRYPTED_MAGIC).is_err()
        );
        assert!(!path.with_extension("mgcanvas-history").exists());
        let recovery = path.with_extension(RECOVERY_EXT);
        fs::write(&recovery, b"broken").unwrap();
        let (mut file, ..) = ProjectFile::open_bytes("user".into(), path.clone()).unwrap();
        assert_eq!(file.save("next").unwrap_err().code, "CONFLICT");
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert_eq!(fs::read(&recovery).unwrap(), b"broken");
    }

    #[test]
    fn saves_chinese_paths_repeatedly_and_detects_external_changes() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("图纸 初稿.mgcanvas");
        let mut file = ProjectFile::selected("first".into(), path.clone()).unwrap();
        file.save_as("{\"title\":\"初稿\"}").unwrap();
        assert_eq!(read_project(&path).unwrap(), "{\"title\":\"初稿\"}");
        file.save("{\"title\":\"新版\"}").unwrap();
        fs::write(&path, b"external change").unwrap();
        assert_eq!(file.save("{}").err().unwrap().code, "CONFLICT");
        assert_eq!(read_project(&path).unwrap(), "external change");
    }

    #[test]
    fn publish_reuses_the_latest_verified_checkpoint_and_rejects_a_stale_receipt() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("复用.mgcanvas");
        let mut file = ProjectFile::new("one".into(), path.clone());
        let original = Arc::new(b"PK\x03\x04before".to_vec());
        let edited = Arc::new(b"PK\x03\x04after\xff".to_vec());
        file.save_archive_as(&original).unwrap();
        file.checkpoint_archive(Some(original.clone()), None)
            .unwrap();
        let stale = file.checkpoint_revision().unwrap();
        file.checkpoint_archive(Some(edited.clone()), Some(&Value::Bool(true)))
            .unwrap();
        assert!(file.checkpoint_revision().is_none());
        assert_eq!(file.save_checkpoint(&stale).unwrap_err().code, "CONFLICT");
        file.checkpoint_cached(None).unwrap();
        let latest = file.checkpoint_revision().unwrap();
        assert_eq!(fs::read(&path).unwrap(), *original);
        file.save_checkpoint(&latest).unwrap();
        assert_eq!(fs::read(&path).unwrap(), *edited);
        assert!(!path.with_extension(RECOVERY_EXT).exists());
        assert_eq!(file.save_checkpoint(&latest).unwrap_err().code, "CONFLICT");

        file.checkpoint_archive(Some(original), None).unwrap();
        let replaced = file.checkpoint_revision().unwrap();
        let sidecar = path.with_extension(RECOVERY_EXT);
        fs::write(&sidecar, b"external recovery file").unwrap();
        assert_eq!(
            file.save_checkpoint(&replaced).unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(fs::read(&path).unwrap(), *edited);
        assert_eq!(fs::read(&sidecar).unwrap(), b"external recovery file");
    }

    #[test]
    fn archive_project_saves_raw_bytes_and_reopens_through_the_same_transport() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("archive.mgcanvas");
        let first = b"PK\x03\x04first\x00\xff".to_vec();
        let encoded = project_wire(first.clone()).unwrap();
        let mut file = ProjectFile::new("test".into(), path.clone());
        file.save(&encoded).unwrap();
        assert_eq!(fs::read(&path).unwrap(), first);

        let (mut reopened, disk, recovery) =
            ProjectFile::open("reopen".into(), path.clone()).unwrap();
        assert_eq!(disk.as_deref(), Some(encoded.as_str()));
        assert!(recovery.is_none());
        let second = b"PK\x03\x04second\x00\x80".to_vec();
        fs::write(&path, &second).unwrap();
        let ProjectUpdate::Changed {
            revision,
            data: Some(remote),
        } = reopened.probe_external(true, None).unwrap()
        else {
            panic!("expected the external ZIP revision");
        };
        assert_eq!(remote, second);
        assert_eq!(reopened.save(&encoded).unwrap_err().code, "CONFLICT");
        assert!(reopened.accept_external(&revision, |_| Ok(())).unwrap());
        assert_eq!(fs::read(&path).unwrap(), second);
    }

    #[test]
    fn idle_stamp_check_falls_back_on_uncertainty_and_detects_same_size_replacement() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("watch.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, _, _) = ProjectFile::open("watch".into(), path.clone()).unwrap();
        assert_eq!(file.stamp_unchanged(), file.can_watch_stamp());
        let marker = project_tail::marker(&path);
        fs::write(&marker, b"pending").unwrap();
        assert!(!file.stamp_unchanged());
        fs::remove_file(marker).unwrap();
        let other = root.path().join("other");
        fs::write(&other, "replaced").unwrap();
        fs::rename(&other, &path).unwrap();
        assert!(!file.stamp_unchanged());
        assert!(matches!(
            file.probe_external(true, None).unwrap(),
            ProjectUpdate::Changed { data: Some(_), .. }
        ));
        fs::remove_file(&path).unwrap();
        assert!(!file.stamp_unchanged());
        file.revision.as_mut().unwrap().stamp = None;
        assert!(!file.can_watch_stamp());
        assert!(!file.stamp_unchanged());
    }

    #[test]
    fn deleted_project_requires_an_explicit_full_save_and_reopens_with_its_assets() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("已删除.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, _, _) = ProjectFile::open("test".into(), path.clone()).unwrap();
        file.checkpoint("local", None).unwrap();
        let receipt = file.checkpoint_revision().unwrap();
        fs::remove_file(&path).unwrap();
        for read in [true, false] {
            assert!(matches!(
                file.probe_external(read, None).unwrap(),
                ProjectUpdate::Deleted
            ));
        }
        assert!(file.save_checkpoint(&receipt).is_err());
        assert!(file.save("automatic").is_err());
        assert!(!path.exists());
        let bytes = b"PK\x03\x04edited\x00\xff";
        file.recreate_archive(bytes).unwrap();
        assert!(!path.with_extension(RECOVERY_EXT).exists());
        assert!(matches!(
            file.probe_external(true, None).unwrap(),
            ProjectUpdate::Current
        ));
        let (_, disk, recovery) = ProjectFile::open_bytes("check".into(), path.clone()).unwrap();
        assert_eq!(disk.as_deref(), Some(bytes.as_slice()));
        assert!(recovery.is_none());
        file.save("next edit").unwrap();
        assert_eq!(read_project(&path).unwrap(), "next edit");
    }

    #[test]
    fn recreating_a_project_cannot_replace_an_external_file_or_foreign_recovery() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("race.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, _, _) = ProjectFile::open("test".into(), path.clone()).unwrap();
        fs::remove_file(&path).unwrap();
        assert!(matches!(
            file.probe_external(false, None).unwrap(),
            ProjectUpdate::Deleted
        ));
        fs::write(&path, "external").unwrap();
        assert_eq!(
            file.recreate_archive(b"local").unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(fs::read(&path).unwrap(), b"external");
        fs::remove_file(&path).unwrap();
        let recovery = path.with_extension(RECOVERY_EXT);
        fs::write(&recovery, "foreign").unwrap();
        assert_eq!(
            file.recreate_archive(b"local").unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(fs::read(recovery).unwrap(), b"foreign");
        assert!(!path.exists());
    }

    #[test]
    fn unavailable_directory_and_interrupted_write_are_not_deletion_notifications() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("folder");
        fs::create_dir(&folder).unwrap();
        let path = folder.join("board.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, _, _) = ProjectFile::open("test".into(), path.clone()).unwrap();
        fs::remove_file(&path).unwrap();
        let marker = project_tail::marker(&path);
        fs::write(&marker, "pending").unwrap();
        assert!(file.probe_external(false, None).is_err());
        assert!(file.recreate_archive(b"local").is_err());
        fs::remove_file(marker).unwrap();
        fs::remove_dir(&folder).unwrap();
        assert!(file.probe_external(true, None).is_err());
    }

    #[test]
    fn observing_a_change_keeps_save_protection_until_the_exact_snapshot_is_accepted() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("同步.mgcanvas");
        fs::write(&path, "original").unwrap();
        let (mut file, _, _) = ProjectFile::open("test".into(), path.clone()).unwrap();
        file.checkpoint("recovery", None).unwrap();

        fs::write(&path, "changed").unwrap();
        let ProjectUpdate::Changed {
            revision,
            data: None,
        } = file.probe_external(false, None).unwrap()
        else {
            panic!("the revision can be checked without transferring the file");
        };
        assert!(matches!(
            file.probe_external(true, Some(&revision)).unwrap(),
            ProjectUpdate::Changed { data: None, .. }
        ));
        assert_eq!(file.save("local").err().unwrap().code, "CONFLICT");
        assert_eq!(read_project(&path).unwrap(), "changed");

        let replacement = root.path().join("replacement");
        fs::write(&replacement, "atomic edit").unwrap();
        fs::rename(&replacement, &path).unwrap();
        assert_eq!(
            file.accept_external(&revision, |_| Ok(()))
                .err()
                .unwrap()
                .code,
            "CONFLICT"
        );
        assert_eq!(file.save("local").err().unwrap().code, "CONFLICT");

        let ProjectUpdate::Changed {
            revision,
            data: Some(data),
        } = file.probe_external(true, None).unwrap()
        else {
            panic!("the replaced path should provide the latest snapshot");
        };
        assert_eq!(data, b"atomic edit");
        assert!(file.accept_external(&revision, |_| Ok(())).unwrap());
        assert!(matches!(
            file.probe_external(true, None).unwrap(),
            ProjectUpdate::Current
        ));
        let (_, _, recovery) = ProjectFile::open("inspect".into(), path.clone()).unwrap();
        let recovery = recovery.unwrap();
        assert!(recovery.copy_only);
        assert_eq!(recovery.contents, b"recovery");
        file.save("saved after sync").unwrap();
        assert_eq!(read_project(&path).unwrap(), "saved after sync");
    }

    #[test]
    fn a_new_file_cannot_replace_a_file_created_after_selection() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("new.mgcanvas");
        let mut file = ProjectFile::selected("first".into(), path.clone()).unwrap();
        fs::write(&path, b"existing").unwrap();
        assert_eq!(file.save_as("{}").unwrap_err().code, "CONFLICT");
        assert_eq!(read_project(&path).unwrap(), "existing");
        assert!(!path.with_extension(RECOVERY_EXT).exists());
    }

    #[test]
    fn failed_save_as_preserves_both_projects_and_can_be_retried() {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

        let root = tempfile::tempdir().unwrap();
        let source_path = root.path().join("来源.mgcanvas");
        let target_path = root.path().join("目标.mgcanvas");
        fs::write(&source_path, r#"{"title":"来源原工程"}"#).unwrap();
        fs::write(&target_path, r#"{"title":"目标原工程"}"#).unwrap();
        let (mut source, _, _) = ProjectFile::open("source".into(), source_path.clone()).unwrap();
        let source_edit = r#"{"title":"来源修改"}"#;
        let draft = serde_json::json!({"value":"来源草稿"});
        source.checkpoint(source_edit, Some(&draft)).unwrap();
        let source_sidecar = source_path.with_extension(RECOVERY_EXT);
        let prior_recovery = fs::read(&source_sidecar).unwrap();
        let target_sidecar = target_path.with_extension(RECOVERY_EXT);

        let mut target = ProjectFile::selected("target".into(), target_path.clone()).unwrap();
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(&target_path)
            .unwrap();
        assert_eq!(target.save_as(source_edit).unwrap_err().code, "IO");
        target.verify().unwrap();
        let (_, original, recovery) =
            ProjectFile::open("reopen".into(), target_path.clone()).unwrap();
        assert_eq!(original.as_deref(), Some(r#"{"title":"目标原工程"}"#));
        assert!(recovery.is_none());
        assert!(!target_sidecar.exists());
        source.verify().unwrap();
        assert_eq!(fs::read(&source_sidecar).unwrap(), prior_recovery);
        drop(held);

        let mut target = ProjectFile::selected("retry".into(), target_path.clone()).unwrap();
        target.save_as(source_edit).unwrap();
        target.verify().unwrap();
        assert_eq!(target.path, target_path);
        assert_eq!(read_project(&target_path).unwrap(), source_edit);
        assert!(!target_sidecar.exists());
        assert_eq!(fs::read(&source_sidecar).unwrap(), prior_recovery);

        target.checkpoint("continued at target", None).unwrap();
        let (mut reopened, original, recovery) =
            ProjectFile::open("restart".into(), target_path).unwrap();
        assert_eq!(original.as_deref(), Some(source_edit));
        let recovery = recovery.unwrap();
        assert!(!recovery.copy_only);
        assert_eq!(recovery.contents, b"continued at target");
        reopened.save_archive(Arc::new(recovery.contents)).unwrap();
        assert!(!target_sidecar.exists());
        let (_, _, recovery) = ProjectFile::open("source".into(), source_path).unwrap();
        assert_eq!(recovery.unwrap().draft, Some(draft));
    }

    #[test]
    fn save_as_preserves_a_recovery_created_after_selection() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("target.mgcanvas");
        let sidecar = path.with_extension(RECOVERY_EXT);
        fs::write(&path, "target original").unwrap();
        let mut destination = ProjectFile::selected("destination".into(), path.clone()).unwrap();
        let (mut target, _, _) = ProjectFile::open("target".into(), path.clone()).unwrap();
        target.checkpoint("target recovery", None).unwrap();
        let saved_recovery = fs::read(&sidecar).unwrap();

        assert_eq!(
            destination.save_as("source snapshot").unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(
            ProjectFile::selected("retry".into(), path.clone())
                .err()
                .unwrap()
                .code,
            "CONFLICT"
        );
        assert_eq!(read_project(&path).unwrap(), "target original");
        assert_eq!(fs::read(&sidecar).unwrap(), saved_recovery);
        let (_, _, recovery) = ProjectFile::open("reopen".into(), path).unwrap();
        let recovery = recovery.unwrap();
        assert!(!recovery.copy_only);
        assert_eq!(recovery.contents, b"target recovery");
    }

    #[test]
    fn automatic_rename_preserves_collisions_and_rebinds_the_existing_file() {
        let root = tempfile::tempdir().unwrap();
        let directory = fs::canonicalize(root.path()).unwrap();
        let original = directory.join("旧名.mgcanvas");
        let taken = directory.join("新名.mgcanvas");
        let mut file = ProjectFile::new("id".into(), original.clone());
        file.save("first version").unwrap();
        fs::write(&taken, "other project").unwrap();
        fs::write(taken.with_extension(RECOVERY_EXT), "other recovery").unwrap();
        let renamed = unused_desktop_project(&directory, "新名.mgcanvas", Some(&original)).unwrap();
        assert_eq!(renamed, directory.join("新名 (2).mgcanvas"));
        fs::write(&renamed, "late collision").unwrap();
        file.save("saved before the late collision").unwrap();
        assert!(file.rename_saved(renamed.clone()).is_err());
        assert_eq!(fs::read_to_string(&renamed).unwrap(), "late collision");
        assert_eq!(file.path, original);
        assert_eq!(
            read_project(&original).unwrap(),
            "saved before the late collision"
        );
        fs::remove_file(&renamed).unwrap();
        file.save("renamed version").unwrap();
        file.rename_saved(renamed.clone()).unwrap();
        assert!(!original.exists());
        assert_eq!(file.id, "id");
        assert_eq!(file.path, renamed);
        file.save("continued editing").unwrap();
        assert_eq!(
            ProjectFile::open("reopen".into(), renamed)
                .unwrap()
                .1
                .as_deref(),
            Some("continued editing")
        );
        assert_eq!(fs::read_to_string(taken).unwrap(), "other project");
    }

    #[test]
    fn manual_rename_after_saving_a_checkpoint_keeps_the_reopened_content() {
        let root = tempfile::tempdir().unwrap();
        let directory = fs::canonicalize(root.path()).unwrap();
        let old = directory.join("原名.mgcanvas");
        let new = directory.join("手动命名.mgcanvas");
        let mut file = ProjectFile::selected("id".into(), old.clone()).unwrap();
        file.save("original").unwrap();
        file.checkpoint("recent edits", None).unwrap();
        assert!(file.rename_saved(new.clone()).is_err());
        let receipt = file.checkpoint_revision().unwrap();
        file.save_checkpoint(&receipt).unwrap();
        file.rename_saved(new.clone()).unwrap();
        assert!(!old.exists() && !old.with_extension(RECOVERY_EXT).exists());
        let history = fs::read_dir(new.with_extension("mgcanvas-history"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap();
        assert_eq!(fs::read(history.path()).unwrap(), b"recent edits");
        let (_, content, recovery) = ProjectFile::open("reopen".into(), new).unwrap();
        assert_eq!(content.as_deref(), Some("recent edits"));
        assert!(recovery.is_none());
    }

    #[test]
    fn automatic_rename_can_change_only_the_filename_case() {
        let root = tempfile::tempdir().unwrap();
        let directory = fs::canonicalize(root.path()).unwrap();
        let original = directory.join("Project.mgcanvas");
        let mut file = ProjectFile::new("id".into(), original.clone());
        file.save("version").unwrap();
        let renamed =
            unused_desktop_project(&directory, "project.mgcanvas", Some(&original)).unwrap();
        assert_eq!(renamed, directory.join("project.mgcanvas"));
        file.rename_saved(renamed).unwrap();
        assert_eq!(
            fs::read_dir(directory)
                .unwrap()
                .find(|entry| entry.as_ref().is_ok_and(|entry| entry.path().is_file()))
                .unwrap()
                .unwrap()
                .file_name(),
            "project.mgcanvas"
        );
    }

    #[test]
    fn interrupted_writes_keep_the_last_valid_snapshot_and_finished_save_clears_it() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("画板.mgcanvas");
        let sidecar = path.with_extension(RECOVERY_EXT);
        let mut file = ProjectFile::selected("1".into(), path.clone()).unwrap();
        file.save("original").unwrap();
        let draft = serde_json::json!({"value":"正在编辑"});
        file.checkpoint("checkpoint", Some(&draft)).unwrap();
        // Death while staging another write leaves both published files intact.
        let half = root.path().join(".tmp-pending");
        fs::write(&half, b"MG-CANVAS-RECOVERY/1\npartial").unwrap();
        let (mut reopened, original, recovered) =
            ProjectFile::open("2".into(), path.clone()).unwrap();
        let recovered = recovered.unwrap();
        assert!(!recovered.copy_only);
        assert_eq!(original.as_deref(), Some("original"));
        assert_eq!(recovered.contents, b"checkpoint");
        assert_eq!(recovered.draft, Some(draft));
        reopened.save("checkpoint").unwrap();
        assert!(!sidecar.exists());
        assert_eq!(read_project(&path).unwrap(), "checkpoint");
    }

    #[test]
    fn altered_recovery_is_ignored_and_an_external_edit_requires_recovering_a_copy() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("external.mgcanvas");
        let sidecar = path.with_extension(RECOVERY_EXT);
        let mut file = ProjectFile::selected("1".into(), path.clone()).unwrap();
        file.save("original").unwrap();
        file.checkpoint("checkpoint", None).unwrap();
        let (_, _, copy) = ProjectFile::open("2".into(), path.clone()).unwrap();
        assert!(!copy.unwrap().copy_only);
        fs::write(&path, "external edit").unwrap();
        let (_, original, copy) = ProjectFile::open("3".into(), path.clone()).unwrap();
        assert_eq!(original.as_deref(), Some("external edit"));
        assert!(copy.unwrap().copy_only);
        let mut storage = fs::read(&sidecar).unwrap();
        storage.pop();
        fs::write(&sidecar, storage).unwrap();
        assert!(ProjectFile::open("4".into(), path).unwrap().2.is_none());
    }

    #[test]
    fn unreadable_recovery_allows_the_original_and_is_preserved_for_inspection() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("original.mgcanvas");
        let sidecar = path.with_extension(RECOVERY_EXT);
        let mut file = ProjectFile::selected("1".into(), path.clone()).unwrap();
        file.save("original").unwrap();
        fs::File::create(&sidecar)
            .unwrap()
            .set_len((RECOVERY_LIMIT + 1) as u64)
            .unwrap();
        let (mut reopened, original, recovery) =
            ProjectFile::open("2".into(), project_path(sidecar.clone())).unwrap();
        reopened.verify().unwrap();
        assert_eq!(original.as_deref(), Some("original"));
        assert!(recovery.is_none());
        assert_eq!(
            reopened.checkpoint("checkpoint", None).unwrap_err().code,
            "CONFLICT"
        );
        assert_eq!(
            sidecar.metadata().unwrap().len(),
            (RECOVERY_LIMIT + 1) as u64
        );
    }

    #[test]
    fn untitled_recovery_stays_recoverable_and_desktop_names_skip_occupied_pairs() {
        let root = tempfile::tempdir().unwrap();
        let draft = draft_path(root.path(), "draft-test").unwrap();
        assert!(draft_path(root.path(), "draft-../../other").is_err());
        save_draft(&draft, Arc::new(b"untitled".to_vec()), None).unwrap();
        assert_eq!(read_draft(&draft).unwrap().contents, b"untitled");
        assert_eq!(list_drafts(root.path()).unwrap()[0].id, "draft-test");
        fs::write(root.path().join("未命名.mgcanvas"), "existing").unwrap();
        fs::write(root.path().join("未命名 (2).mgcanvas-recovery"), "pending").unwrap();
        assert_eq!(
            unused_desktop_project(root.path(), "未命名.mgcanvas", None).unwrap(),
            root.path().join("未命名 (3).mgcanvas")
        );
    }

    #[test]
    fn custom_location_preserves_live_journal_notes_trash_and_settings() {
        use crate::desktop_settings::ProjectSettings;
        use crate::desktop_storage::{drafts_root, move_note, now, trashed};
        let temp = tempfile::tempdir().unwrap();
        let profile = temp.path().join("profile");
        let settings_file = profile.join("project-settings.json");
        let load = || ProjectSettings::load(Some(settings_file.clone()));
        let settings = load();
        crate::desktop_storage::initialize(profile.clone());
        let old = drafts_root().unwrap();
        assert!(!settings.custom_recovery());
        assert_eq!(old, profile.join("recovery"));
        let board = temp.path().join("board.mgcanvas");
        let mut file = ProjectFile::new("file".into(), board.clone());
        file.save_as("before").unwrap();
        file.checkpoint("after", None).unwrap();
        let receipt = file.checkpoint_revision().unwrap();
        let draft = draft_path(&old, "draft-note-a").unwrap();
        save_draft(&draft, Arc::new(b"first".to_vec()), None).unwrap();
        let entry = list_drafts(&old).unwrap().remove(0);
        let time = now();
        move_note(&old, &entry.id, entry.modified, None, time).unwrap();
        let live = draft_path(&old, "draft-note-b").unwrap();
        save_draft(&live, Arc::new(b"next".to_vec()), None).unwrap();
        fs::write(old.join("other.txt"), "user").unwrap();
        let parent = temp.path().join("自定义 位置");
        fs::create_dir(&parent).unwrap();
        assert!(settings
            .set_recovery_directory(Some(parent.clone()))
            .unwrap());
        let dir = drafts_root().unwrap();
        assert_eq!(dir, parent.join("MG-Canvas-Recovery"));
        assert_eq!(load().recovery_directory().unwrap(), dir);
        assert!(load().custom_recovery());
        assert_eq!(fs::read(old.join("other.txt")).unwrap(), b"user");
        assert!(!live.exists());
        assert_eq!(
            read_draft(&draft_path(&dir, "draft-note-b").unwrap())
                .unwrap()
                .contents,
            b"next"
        );
        assert_eq!(trashed(&dir, time).unwrap().len(), 1);
        assert!(recovery_path(&board).starts_with(&dir));
        assert_eq!(
            ProjectFile::open_bytes("resume".into(), board.clone())
                .unwrap()
                .2
                .unwrap()
                .contents,
            b"after"
        );
        file.save_checkpoint(&receipt).unwrap();
        assert_eq!(fs::read(&board).unwrap(), b"after");
        assert!(settings.set_recovery_directory(None).unwrap());
        assert_eq!(drafts_root().unwrap(), old);
        assert!(!load().custom_recovery());
        assert_eq!(read_draft(&live).unwrap().contents, b"next");
        move_note(&old, &entry.id, entry.modified, Some(time), time).unwrap();
        assert_eq!(read_draft(&draft).unwrap().contents, b"first");
    }

    #[test]
    fn failed_relocation_keeps_recovery_and_never_overwrites_destination() {
        use crate::desktop_storage::{drafts_root, relocate};
        let temp = tempfile::tempdir().unwrap();
        crate::desktop_storage::initialize(temp.path().to_owned());
        let old = drafts_root().unwrap();
        let next = temp.path().join("other");
        let first = draft_path(&old, "draft-note-first").unwrap();
        let second = draft_path(&next, "draft-note-first").unwrap();
        save_draft(&first, Arc::new(b"old".to_vec()), None).unwrap();
        assert!(relocate(&old, &next, || Err("settings not writable".into())).is_err());
        assert!(first.exists() && !second.exists());
        save_draft(&second, Arc::new(b"other".to_vec()), None).unwrap();
        assert!(relocate(&old, &next, || panic!("must not commit")).is_err());
        assert_eq!(read_draft(&first).unwrap().contents, b"old");
        assert_eq!(read_draft(&second).unwrap().contents, b"other");
        assert_eq!(drafts_root().unwrap(), old);
        assert!(relocate(&old, &second, || panic!("file is not a directory")).is_err());
        assert!(relocate(&old, &old.join("nested"), || panic!("nested path")).is_err());
    }

    #[test]
    fn two_untitled_notes_keep_independent_text_selection_and_content() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("recovery");
        let first = draft_path(&dir, "draft-note-one").unwrap();
        let second = draft_path(&dir, "draft-note-two").unwrap();
        let selection = serde_json::json!({"value":"临时输入","start":1,"end":3});
        save_draft(&first, Arc::new(b"one".to_vec()), Some(&selection)).unwrap();
        save_draft(&second, Arc::new(b"two".to_vec()), None).unwrap();
        save_draft(&second, Arc::new(b"newer".to_vec()), None).unwrap();
        let notes = list_drafts(&dir).unwrap();
        assert_eq!(notes.len(), 2);
        assert!(notes.iter().all(|entry| entry.size > 0));
        let recovered = read_draft(&first).unwrap();
        assert_eq!(recovered.draft, Some(selection));
        assert_eq!(recovered.contents, b"one");
        assert_eq!(read_draft(&second).unwrap().contents, b"newer");
    }

    #[test]
    fn private_store_preserves_drafts_without_adjacent_files() {
        let temp = tempfile::tempdir().unwrap();
        let boards = temp.path().join("boards");
        fs::create_dir(&boards).unwrap();
        let path = boards.join("notes.mgcanvas");
        crate::desktop_storage::initialize(temp.path().join("profile"));
        let mut file = ProjectFile::new("test".into(), path.clone());
        file.save_as("one").unwrap();
        file.checkpoint("two", None).unwrap();
        assert!(recovery_path(&path).is_file());
        assert_eq!(fs::read_dir(&boards).unwrap().count(), 1);
        let (mut reopened, _, record) =
            ProjectFile::open_bytes("again".into(), path.clone()).unwrap();
        assert_eq!(record.unwrap().contents, b"two");
        reopened.save("three").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"three");
        assert!(!recovery_path(&path).exists());
        assert_eq!(fs::read_dir(&boards).unwrap().count(), 1);
        let new = boards.join("renamed.mgcanvas");
        reopened.rename_saved(new.clone()).unwrap();
        assert_eq!(fs::read_dir(&boards).unwrap().count(), 1);
        assert!(new.exists());
    }

    #[test]
    fn old_sidecar_and_local_recovery_are_independent_of_history_copies() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("old.mgcanvas");
        let mut file = ProjectFile::new("old".into(), path.clone());
        file.save_as("first").unwrap();
        file.checkpoint("edit", None).unwrap();
        let legacy = path.with_extension(RECOVERY_EXT);
        assert!(legacy.is_file());

        crate::desktop_storage::initialize(temp.path().join("profile"));
        let (mut reopened, _, record) =
            ProjectFile::open_bytes("new".into(), path.clone()).unwrap();
        assert_eq!(record.unwrap().contents, b"edit");
        reopened.save("restored").unwrap();
        assert!(!legacy.exists());
        reopened.checkpoint("latest", None).unwrap();
        assert!(!legacy.exists());
        let private = recovery_path(&path);
        assert!(private.is_file());
        let history = private.with_extension("mgcanvas-history");
        let journal = fs::read_dir(history)
            .unwrap()
            .find_map(|entry| {
                let path = entry.ok()?.path();
                path.extension()
                    .is_some_and(|ext| ext == RECOVERY_EXT)
                    .then_some(path)
            })
            .unwrap();
        let (_, _, record) = ProjectFile::open_bytes("copy".into(), project_path(journal)).unwrap();
        let copy = record.unwrap();
        assert!(copy.copy_only);
        assert_eq!(copy.contents, b"edit");

        fs::write(&path, b"external").unwrap();
        assert!(reopened
            .save_checkpoint(&reopened.checkpoint_revision().unwrap())
            .is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external");
        let (_, _, record) = ProjectFile::open_bytes("conflict".into(), path).unwrap();
        let copy = record.unwrap();
        assert!(copy.copy_only);
        assert_eq!(copy.contents, b"latest");
    }

    #[test]
    fn legacy_migration_keeps_originals_until_explicit_verified_cleanup() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("notes.mgcanvas");
        let legacy = path.with_extension("mgcanvas-history");
        let mut file = ProjectFile::new("id".into(), path.clone());
        file.save_as("first").unwrap();
        file.protect_before_clear().unwrap();
        file.save("second").unwrap();
        fs::write(legacy.join("mine.txt"), "user").unwrap();
        let local = temp.path().join("versions");
        crate::desktop_storage::initialize(temp.path().join("profile"));
        assert_eq!(file.migrate_history(&local, false).unwrap(), 2);
        assert_eq!(file.migrate_history(&local, false).unwrap(), 0);
        assert_eq!(fs::read_dir(&legacy).unwrap().count(), 4);
        assert_eq!(file.migrate_history(&local, true).unwrap(), 1);
        assert_eq!(fs::read_dir(&legacy).unwrap().count(), 3);
        assert_eq!(fs::read(legacy.join("mine.txt")).unwrap(), b"user");
        assert_eq!(fs::read(&path).unwrap(), b"second");
    }
}
