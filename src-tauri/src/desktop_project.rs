use super::desktop_documents::{DocumentExportFormat, OUTLINE_EXTENSIONS};
use mg_canvas_desktop::desktop_control::{open_input, stage_output, Failure, PROJECT_LIMIT};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    ffi::OsString,
    fs,
    io::{self, Read},
    os::windows::{
        ffi::{OsStrExt, OsStringExt},
        io::AsRawHandle,
    },
    path::{Path, PathBuf},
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
            FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT, FOS_STRICTFILETYPES,
            SIGDN_FILESYSPATH,
        },
    },
};
use windows_sys::Win32::Storage::FileSystem::{
    FileIdInfo, GetFileInformationByHandle, GetFileInformationByHandleEx, MoveFileExW,
    BY_HANDLE_FILE_INFORMATION, FILE_ID_INFO, MOVEFILE_WRITE_THROUGH,
};

type Revision = [u8; 32];
const RECOVERY_MAGIC: &str = "MG-CANVAS-RECOVERY/1";
const RECOVERY_EXT: &str = "mgcanvas-recovery";
const DRAFT_LIMIT: usize = 2 * 1024 * 1024;
const RECOVERY_LIMIT: usize = PROJECT_LIMIT + DRAFT_LIMIT + 256;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    pub encoded: String,
    pub draft: Option<Value>,
    pub copy_only: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftEntry {
    pub id: String,
    modified: u64,
}

#[derive(Clone)]
pub struct ProjectFile {
    pub id: String,
    pub path: PathBuf,
    pub automatic_name: Option<String>,
    revision: Option<Revision>,
    recovery: Option<Revision>,
    unreadable_recovery: bool,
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
        let identity = open_input(&path).ok().and_then(|file| {
            let handle = file.as_raw_handle();
            let mut info = FILE_ID_INFO::default();
            if unsafe {
                GetFileInformationByHandleEx(
                    handle,
                    FileIdInfo,
                    (&mut info as *mut FILE_ID_INFO).cast(),
                    std::mem::size_of_val(&info) as u32,
                )
            } != 0
                && info.FileId.Identifier != [0; 16]
            {
                return Some(FileIdentity::Wide(
                    info.VolumeSerialNumber,
                    info.FileId.Identifier,
                ));
            }
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            if unsafe { GetFileInformationByHandle(handle, &mut info) } != 0
                && (info.nFileIndexHigh != 0 || info.nFileIndexLow != 0)
            {
                return Some(FileIdentity::Legacy(
                    info.dwVolumeSerialNumber,
                    info.nFileIndexHigh,
                    info.nFileIndexLow,
                ));
            }
            None
        });
        Self { path, identity }
    }

    pub fn same_file(&self, other: &Self) -> bool {
        // Our atomic save replaces the file ID. The canonical path still belongs to the window.
        self.path == other.path || self.identity.is_some() && self.identity == other.identity
    }
}

impl ProjectFile {
    pub fn new(id: String, path: PathBuf) -> Self {
        Self {
            id,
            path,
            automatic_name: None,
            revision: None,
            recovery: None,
            unreadable_recovery: false,
        }
    }
    pub fn open(
        id: String,
        path: PathBuf,
    ) -> Result<(Self, Option<String>, Option<Recovery>), Failure> {
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
        {
            return Err(Failure::new("INVALID", "请选择 .mgcanvas 工程文件。"));
        }
        let stored_recovery = read_file(&path.with_extension(RECOVERY_EXT), RECOVERY_LIMIT);
        let unreadable_recovery = stored_recovery.is_err();
        let stored_recovery = stored_recovery.ok().flatten();
        let mut recovery = stored_recovery.as_deref().and_then(decode_recovery);
        let original = read_file(&path, PROJECT_LIMIT);
        let (revision, encoded) = match original {
            Ok(Some(bytes)) => {
                let revision = digest(&bytes);
                let encoded = String::from_utf8(bytes)
                    .map_err(|_| Failure::new("INVALID", "工程文件不是有效的 UTF-8。"));
                if recovery.is_none() && encoded.is_err() {
                    return Err(encoded.unwrap_err());
                }
                (Some(revision), encoded.ok())
            }
            Ok(None) if recovery.is_some() => (None, None),
            Err(_) if recovery.is_some() => (None, None),
            Ok(None) => return Err(Failure::new("IO", "找不到工程文件。")),
            Err(error) => return Err(error),
        };
        if let Some((base, candidate)) = &mut recovery {
            candidate.copy_only = base.as_ref().copied() != revision;
            if candidate.draft.is_none() && revision == Some(digest(candidate.encoded.as_bytes())) {
                recovery = None;
            }
        }
        let file = Self {
            id,
            path,
            automatic_name: None,
            revision,
            recovery: stored_recovery.as_deref().map(digest),
            unreadable_recovery,
        };
        Ok((file, encoded, recovery.map(|(_, value)| value)))
    }

    pub fn selected(id: String, path: PathBuf) -> Result<Self, Failure> {
        require_no_recovery(&path)?;
        Ok(Self {
            id,
            revision: disk_revision(&path, PROJECT_LIMIT)?,
            path,
            automatic_name: None,
            recovery: None,
            unreadable_recovery: false,
        })
    }

    pub fn verify(&self) -> Result<(), Failure> {
        if disk_revision(&self.path, PROJECT_LIMIT)? != self.revision
            || !self.unreadable_recovery
                && disk_revision(&self.path.with_extension(RECOVERY_EXT), RECOVERY_LIMIT)?
                    != self.recovery
        {
            return Err(project_changed());
        }
        Ok(())
    }

    pub fn checkpoint(&mut self, encoded: &str, draft: Option<&Value>) -> Result<(), Failure> {
        if disk_revision(&self.path, PROJECT_LIMIT)? != self.revision {
            return Err(project_changed());
        }
        let recovery = self.path.with_extension(RECOVERY_EXT);
        if self.unreadable_recovery && recovery.try_exists().map_err(Failure::io)? {
            return Err(Failure::new("CONFLICT", "工程旁的恢复文件无法读取。"));
        }
        let bytes = recovery_bytes(self.revision, encoded, draft)?;
        self.recovery = Some(replace(&recovery, &bytes, self.recovery, RECOVERY_LIMIT)?);
        self.unreadable_recovery = false;
        Ok(())
    }

    pub fn save(&mut self, encoded: &str) -> Result<(), Failure> {
        check_project_size(encoded)?;
        // Publish a complete recovery snapshot before replacing a bound project.
        self.checkpoint(encoded, None)?;
        self.revision = Some(replace(
            &self.path,
            encoded.as_bytes(),
            self.revision,
            PROJECT_LIMIT,
        )?);
        let path = self.path.with_extension(RECOVERY_EXT);
        if disk_revision(&path, RECOVERY_LIMIT).ok() == Some(self.recovery) {
            if fs::remove_file(path).is_ok() {
                self.recovery = None;
            }
        }
        Ok(())
    }

    /// Publish to an unbound destination selected for this save.
    pub fn save_as(&mut self, encoded: &str) -> Result<(), Failure> {
        check_project_size(encoded)?;
        let bytes = encoded.as_bytes();
        let temp = stage_replacement(&self.path, bytes, self.revision, PROJECT_LIMIT)?;
        // A recovery created at the destination during staging still belongs to its project.
        require_no_recovery(&self.path)?;
        publish_replacement(temp, &self.path, self.revision.is_some())?;
        self.revision = Some(digest(bytes));
        Ok(())
    }

    pub fn rename_saved(&mut self, location: PathBuf) -> Result<(), Failure> {
        self.verify()?;
        if self
            .path
            .with_extension(RECOVERY_EXT)
            .try_exists()
            .map_err(Failure::io)?
            || location
                .with_extension(RECOVERY_EXT)
                .try_exists()
                .map_err(Failure::io)?
        {
            return Err(Failure::new(
                "CONFLICT",
                "有恢复文件占用工程位置，无法自动重命名。",
            ));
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

fn digest(bytes: &[u8]) -> Revision {
    Sha256::digest(bytes).into()
}

fn hex(revision: Revision) -> String {
    revision.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn parse_revision(value: &str) -> Option<Revision> {
    if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut revision = [0; 32];
    for (index, byte) in revision.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16).ok()?;
    }
    Some(revision)
}

fn check_project_size(encoded: &str) -> Result<(), Failure> {
    if encoded.len() > PROJECT_LIMIT {
        return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
    }
    Ok(())
}

fn recovery_bytes(
    base: Option<Revision>,
    encoded: &str,
    draft: Option<&Value>,
) -> Result<Vec<u8>, Failure> {
    check_project_size(encoded)?;
    let base = base.map(hex).unwrap_or_else(|| "-".into());
    let draft = draft.map_or_else(|| "null".into(), Value::to_string);
    if draft.len() > DRAFT_LIMIT {
        return Err(Failure::new("TOO_LARGE", "文字草稿超过恢复文件的容量。"));
    }
    let mut checksum = Sha256::new();
    checksum.update(base.as_bytes());
    checksum.update(b"\n");
    checksum.update(draft.as_bytes());
    checksum.update(b"\n");
    checksum.update(encoded.as_bytes());
    let checksum = hex(checksum.finalize().into());
    let mut bytes = format!("{RECOVERY_MAGIC}\n{checksum}\n{base}\n{draft}\n").into_bytes();
    bytes.extend_from_slice(encoded.as_bytes());
    Ok(bytes)
}

fn decode_recovery(bytes: &[u8]) -> Option<(Option<Revision>, Recovery)> {
    let (magic, rest) = std::str::from_utf8(bytes).ok()?.split_once('\n')?;
    let (checksum, payload) = rest.split_once('\n')?;
    if magic != RECOVERY_MAGIC || parse_revision(checksum)? != digest(payload.as_bytes()) {
        return None;
    }
    let (base, rest) = payload.split_once('\n')?;
    let base = if base == "-" {
        None
    } else {
        Some(parse_revision(base)?)
    };
    let (draft, encoded) = rest.split_once('\n')?;
    if draft.len() > DRAFT_LIMIT || check_project_size(encoded).is_err() {
        return None;
    }
    let draft = serde_json::from_str::<Option<Value>>(draft).ok()?;
    Some((
        base,
        Recovery {
            encoded: encoded.to_owned(),
            draft,
            copy_only: false,
        },
    ))
}

fn read_file(path: &Path, limit: usize) -> Result<Option<Vec<u8>>, Failure> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => {
            if metadata.len() > limit as u64 {
                return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
            }
            let mut bytes = Vec::new();
            open_input(path)?
                .take(limit as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(Failure::io)?;
            if bytes.len() > limit {
                return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
            }
            Ok(Some(bytes))
        }
        Ok(_) => Err(Failure::new("INVALID", "请选择普通的 .mgcanvas 工程文件。")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Failure::io(error)),
    }
}

pub fn read_import(path: &Path) -> Result<String, Failure> {
    let bytes = read_file(path, PROJECT_LIMIT)?
        .ok_or_else(|| Failure::new("IO", "找不到要导入的文件。"))?;
    String::from_utf8(bytes).map_err(|_| Failure::new("INVALID", "导入文件不是有效的 UTF-8。"))
}

fn disk_revision(path: &Path, limit: usize) -> Result<Option<Revision>, Failure> {
    Ok(read_file(path, limit)?.as_deref().map(digest))
}

fn require_no_recovery(path: &Path) -> Result<(), Failure> {
    match fs::symlink_metadata(path.with_extension(RECOVERY_EXT)) {
        Ok(_) => Err(Failure::new(
            "CONFLICT",
            "该位置已有恢复文件，请先打开相应工程或选择另一个文件名。",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(Failure::io(error)),
    }
}

fn replace(
    path: &Path,
    bytes: &[u8],
    expected: Option<Revision>,
    limit: usize,
) -> Result<Revision, Failure> {
    let temp = stage_replacement(path, bytes, expected, limit)?;
    publish_replacement(temp, path, expected.is_some())?;
    Ok(digest(bytes))
}

fn stage_replacement(
    path: &Path,
    bytes: &[u8],
    expected: Option<Revision>,
    limit: usize,
) -> Result<tempfile::NamedTempFile, Failure> {
    let temp = stage_output(path, bytes)?;
    if disk_revision(path, limit)? != expected {
        return Err(project_changed());
    }
    Ok(temp)
}

fn publish_replacement(
    temp: tempfile::NamedTempFile,
    path: &Path,
    replace_existing: bool,
) -> Result<(), Failure> {
    if replace_existing {
        temp.persist(path)
    } else {
        temp.persist_noclobber(path)
    }
    .map_err(|failure| {
        if failure.error.kind() == io::ErrorKind::AlreadyExists {
            project_changed()
        } else {
            Failure::io(failure.error)
        }
    })?;
    Ok(())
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
                .with_extension(RECOVERY_EXT)
                .try_exists()
                .map_err(Failure::io)?
        {
            return Ok(path);
        }
    }
    Err(Failure::new("IO", "桌面上没有可用的工程文件名。"))
}

pub fn draft_path(directory: &Path, id: &str) -> Result<PathBuf, Failure> {
    if !id.starts_with("draft-")
        || !(7..=100).contains(&id.len())
        || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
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
        let modified = entry
            .metadata()
            .ok()
            .and_then(|meta| meta.modified().ok())
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |time| time.as_millis() as u64);
        drafts.push(DraftEntry {
            id: id.to_owned(),
            modified,
        });
    }
    drafts.sort_by_key(|entry| std::cmp::Reverse(entry.modified));
    Ok(drafts)
}

pub fn read_draft(path: &Path) -> Result<Recovery, Failure> {
    let bytes =
        read_file(path, RECOVERY_LIMIT)?.ok_or_else(|| Failure::new("IO", "找不到恢复文件。"))?;
    decode_recovery(&bytes)
        .filter(|(base, _)| base.is_none())
        .map(|(_, value)| value)
        .ok_or_else(|| Failure::new("INVALID", "恢复文件不完整或校验失败。"))
}

pub fn save_draft(path: &Path, encoded: &str, draft: Option<&Value>) -> Result<(), Failure> {
    fs::create_dir_all(path.parent().unwrap()).map_err(Failure::io)?;
    let expected = disk_revision(path, RECOVERY_LIMIT)?;
    replace(
        path,
        &recovery_bytes(None, encoded, draft)?,
        expected,
        RECOVERY_LIMIT,
    )?;
    Ok(())
}

fn project_changed() -> Failure {
    Failure::new(
        "CONFLICT",
        "磁盘上的工程文件已更改，请重新打开工程或导出当前副本。",
    )
}

pub enum ProjectDialog {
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
    let (title, extension, filter, save_name) = match &purpose {
        ProjectDialog::Save(name) => (
            w!("选择工程文件的保存位置"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("MG Canvas 工程 (*.mgcanvas)"),
                pszSpec: w!("*.mgcanvas"),
            },
            Some(name),
        ),
        ProjectDialog::Open => (
            w!("打开 MG Canvas 工程"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("MG Canvas 工程和恢复文件"),
                pszSpec: w!("*.mgcanvas;*.mgcanvas-recovery"),
            },
            None,
        ),
        ProjectDialog::Import => (
            w!("导入文件为副本"),
            w!("mgcanvas"),
            COMDLG_FILTERSPEC {
                pszName: w!("MG Canvas 工程和 Markdown 文档"),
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
        let options = dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_STRICTFILETYPES;
        if let Some(name) = save_name {
            dialog.SetOptions(options | FOS_OVERWRITEPROMPT)?;
            dialog.SetFileName(&HSTRING::from(name.as_str()))?;
        } else {
            dialog.SetOptions(options | FOS_FILEMUSTEXIST)?;
        }
        dialog.SetTitle(title)?;
        dialog.SetFileTypes(&[filter])?;
        if !matches!(purpose, ProjectDialog::ImportMindMap) {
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
        ProjectDialog::Save(_) => &["mgcanvas"],
        ProjectDialog::Open => &["mgcanvas", RECOVERY_EXT],
        ProjectDialog::Import => &["mgcanvas", "json", "md", "markdown"],
        ProjectDialog::ImportMindMap => OUTLINE_EXTENSIONS,
        ProjectDialog::ExportDocument(format, _) => {
            export_extension = format.extension();
            std::slice::from_ref(&export_extension)
        }
    };
    if path.as_ref().is_some_and(|path| {
        !path.is_absolute()
            || path.file_name().and_then(|name| name.to_str()).is_none()
            || !path.extension().is_some_and(|ext| {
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
    use mg_canvas_desktop::desktop_control::read_project;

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
        assert_eq!(recovery.encoded, "continued at target");
        reopened.save(&recovery.encoded).unwrap();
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
        assert_eq!(recovery.encoded, "target recovery");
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
        assert!(file.rename_saved(renamed.clone()).is_err());
        assert_eq!(fs::read_to_string(&renamed).unwrap(), "late collision");
        assert_eq!(file.path, original);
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
                .next()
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
        assert_eq!(recovered.encoded, "checkpoint");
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
        save_draft(&draft, "untitled", None).unwrap();
        assert_eq!(read_draft(&draft).unwrap().encoded, "untitled");
        assert_eq!(list_drafts(root.path()).unwrap()[0].id, "draft-test");
        fs::write(root.path().join("未命名.mgcanvas"), "existing").unwrap();
        fs::write(root.path().join("未命名 (2).mgcanvas-recovery"), "pending").unwrap();
        assert_eq!(
            unused_desktop_project(root.path(), "未命名.mgcanvas", None).unwrap(),
            root.path().join("未命名 (3).mgcanvas")
        );
    }
}
