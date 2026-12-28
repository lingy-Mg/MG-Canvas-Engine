use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    collections::HashSet,
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Component, Path, PathBuf, Prefix},
    sync::{Mutex, OnceLock},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_INVALID_PARAMETER, FILETIME, HANDLE, MAX_PATH},
    Storage::FileSystem::{
        FileDispositionInfo, GetFileType, MoveFileExW, SetFileInformationByHandle, DELETE,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_DISPOSITION_INFO, FILE_FLAG_DELETE_ON_CLOSE,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_TYPE_DISK, MOVEFILE_WRITE_THROUGH,
        SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT,
    },
    System::Threading::{
        GetCurrentProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    },
};

#[cfg(windows)]
pub mod pipe;

pub fn instance_storage(directory: Option<PathBuf>) -> Option<PathBuf> {
    let instance = std::env::var("MGCANVAS_INSTANCE").unwrap_or_default();
    if instance.is_empty() {
        return directory;
    }
    let key = Sha256::digest(instance.as_bytes());
    Some(
        std::env::temp_dir()
            .join("mgcanvas-instances")
            .join(format!("{key:x}")),
    )
}

pub const PROJECT_LIMIT: usize = 72 * 1024 * 1024;
pub const ENCRYPTED_MAGIC: &[u8; 8] = b"\x89MGCE\r\n\x1a";

pub fn encrypted_path(path: &Path) -> Result<bool, Failure> {
    match std::fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(Failure::io(error)),
        Ok(_) => {}
    }
    let mut prefix = [0; ENCRYPTED_MAGIC.len()];
    match open_input(path)?.read_exact(&mut prefix) {
        Ok(()) => Ok(&prefix == ENCRYPTED_MAGIC),
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => Ok(false),
        Err(error) => Err(Failure::io(error)),
    }
}

pub fn require_unencrypted(path: &Path) -> Result<(), Failure> {
    if encrypted_path(path)? {
        Err(Failure::new(
            "ENCRYPTED",
            "加密画板需在 Windows 工作台中输入密码打开。",
        ))
    } else {
        Ok(())
    }
}
const ZIP_WIRE: &str = "MG-CANVAS-ZIP/1\n";
pub const PROJECT_WIRE_LIMIT: usize = PROJECT_LIMIT / 3 * 4 + ZIP_WIRE.len();
pub const ARGUMENT_LIMIT: usize = 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "action",
    content = "args",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Request {
    Focus,
    NewWindow,
    Join { link: String },
    Tools,
    Call { name: String, arguments: Value },
    Open { path: std::path::PathBuf },
    Snapshot,
}

#[derive(Debug, Serialize)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
}

impl Failure {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn io(error: io::Error) -> Self {
        Self::new("IO", error.to_string())
    }

    pub fn result(&self) -> Value {
        json!({"ok":false,"code":self.code,"message":self.message})
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Failure {}

pub fn read_project(path: &Path) -> Result<String, Failure> {
    project_wire(read_project_bytes(path)?)
}

pub fn read_project_bytes(path: &Path) -> Result<Vec<u8>, Failure> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
    {
        return Err(Failure::new("INVALID", "Expected a .mgcanvas project file"));
    }
    crate::project_tail::require_idle(path)?;
    require_unencrypted(path)?;
    let file = open_input(path)?;
    let metadata = file.metadata().map_err(Failure::io)?;
    if !metadata.is_file() {
        return Err(Failure::new("INVALID", "Expected a regular project file"));
    }
    if metadata.len() > PROJECT_LIMIT as u64 {
        return Err(Failure::new(
            "TOO_LARGE",
            "Project exceeds the 72 MiB file limit",
        ));
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(PROJECT_LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(Failure::io)?;
    if bytes.len() > PROJECT_LIMIT {
        return Err(Failure::new(
            "TOO_LARGE",
            "Project exceeds the 72 MiB file limit",
        ));
    }
    Ok(bytes)
}

pub fn project_wire(bytes: Vec<u8>) -> Result<String, Failure> {
    if bytes.starts_with(ENCRYPTED_MAGIC) {
        return Err(Failure::new(
            "ENCRYPTED",
            "请在 Windows 工作台中打开加密画板。",
        ));
    }
    if bytes.starts_with(b"PK\x03\x04") {
        return Ok(zip_project_wire(&bytes));
    }
    String::from_utf8(bytes).map_err(|_| Failure::new("INVALID", "工程文件不是有效的 UTF-8。"))
}

pub fn zip_project_wire(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(ZIP_WIRE.len() + bytes.len().div_ceil(3) * 4);
    encoded.push_str(ZIP_WIRE);
    STANDARD.encode_string(bytes, &mut encoded);
    encoded
}

pub fn project_disk_bytes(encoded: &str) -> Result<Cow<'_, [u8]>, Failure> {
    let bytes = if let Some(base64) = encoded.strip_prefix(ZIP_WIRE) {
        if encoded.len() > PROJECT_WIRE_LIMIT {
            return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
        }
        let bytes = STANDARD
            .decode(base64)
            .map_err(|_| Failure::new("INVALID", "ZIP 工程数据无效。"))?;
        if !bytes.starts_with(b"PK\x03\x04") {
            return Err(Failure::new("INVALID", "ZIP 工程数据无效。"));
        }
        Cow::Owned(bytes)
    } else {
        Cow::Borrowed(encoded.as_bytes())
    };
    if bytes.len() > PROJECT_LIMIT {
        return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
    }
    Ok(bytes)
}

pub fn open_input(path: &Path) -> Result<File, Failure> {
    let file = OpenOptions::new()
        .read(true)
        .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
        .open(path)
        .map_err(Failure::io)?;
    if unsafe { GetFileType(file.as_raw_handle()) } != FILE_TYPE_DISK {
        return Err(Failure::new("INVALID", "Expected a regular disk file"));
    }
    Ok(file)
}

/// Serialize participating writers to a path for the duration of one operation.
pub fn lock_project(path: &Path) -> Result<File, Failure> {
    let mut name = path.as_os_str().to_owned();
    name.push(".mgcanvas.lock");
    let marker = PathBuf::from(name);
    OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
        .open(&marker)
        .map_err(|error| {
            if error.kind() == io::ErrorKind::AlreadyExists
                || std::fs::symlink_metadata(&marker).is_ok()
            {
                Failure::new("CONFLICT", "另一进程正在保存这个工程，请稍后重试。")
            } else {
                Failure::io(error)
            }
        })
}

pub fn read_utf8(reader: impl Read, limit: usize) -> Result<String, Failure> {
    let mut bytes = Vec::new();
    reader
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(Failure::io)?;
    if bytes.len() > limit {
        return Err(Failure::new(
            "TOO_LARGE",
            format!("Input exceeds {limit} bytes"),
        ));
    }
    let mut input =
        String::from_utf8(bytes).map_err(|_| Failure::new("INVALID", "Input must be UTF-8"))?;
    if input.starts_with('\u{feff}') {
        input.drain(..'\u{feff}'.len_utf8());
    }
    Ok(input)
}

const STAGE_PREFIX: &str = ".mgcanvas-stage-v1-";
static STAGE_OWNER: OnceLock<Option<(String, u64)>> = OnceLock::new();
static SCANNED_STAGE_DIRECTORIES: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();

fn process_times(process: HANDLE) -> Option<(u64, u64)> {
    let (mut created, mut exited, mut kernel, mut user) = (
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
    );
    if unsafe { GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user) } == 0 {
        return None;
    }
    let ticks =
        |time: FILETIME| u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime);
    Some((ticks(created), ticks(exited)))
}

fn stage_owner() -> Option<&'static (String, u64)> {
    STAGE_OWNER
        .get_or_init(|| {
            let name = std::env::var("COMPUTERNAME").ok()?.to_uppercase();
            if name.is_empty() {
                return None;
            }
            let hash = format!("{:x}", Sha256::digest(name.as_bytes()));
            let (created, _) = process_times(unsafe { GetCurrentProcess() })?;
            Some((hash[..24].to_owned(), created))
        })
        .as_ref()
}

fn stage_process_finished(pid: u32, created: u64) -> bool {
    if pid == 0 || pid == std::process::id() || created == 0 {
        return false;
    }
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() {
        return io::Error::last_os_error().raw_os_error() == Some(ERROR_INVALID_PARAMETER as i32);
    }
    let times = process_times(process);
    unsafe { CloseHandle(process) };
    times.is_some_and(|(start, exit)| start != created || exit != 0)
}

pub fn delete_open_file(file: &File) -> io::Result<()> {
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    if unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            (&info as *const FILE_DISPOSITION_INFO).cast(),
            std::mem::size_of_val(&info) as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn reap_staged_outputs(directory: &Path, host: &str) {
    if matches!(directory.components().next(), Some(Component::Prefix(prefix))
        if matches!(prefix.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..)))
    {
        return;
    }
    let seen = SCANNED_STAGE_DIRECTORIES.get_or_init(|| Mutex::new(HashSet::new()));
    if !seen.lock().unwrap().insert(directory.to_path_buf()) {
        return;
    }
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(parts) = name
            .to_str()
            .and_then(|name| name.strip_prefix(STAGE_PREFIX))
            .and_then(|name| name.strip_suffix(".tmp"))
        else {
            continue;
        };
        let mut parts = parts.split('-');
        let (Some(machine), Some(pid), Some(created), Some(nonce), None) = (
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
        ) else {
            continue;
        };
        if machine != host
            || pid.len() != 8
            || created.len() != 16
            || nonce.len() != 16
            || !nonce.bytes().all(|byte| byte.is_ascii_alphanumeric())
        {
            continue;
        }
        let (Ok(pid), Ok(created)) = (
            u32::from_str_radix(pid, 16),
            u64::from_str_radix(created, 16),
        ) else {
            continue;
        };
        if !stage_process_finished(pid, created) {
            continue;
        }
        if let Ok(file) = OpenOptions::new()
            .access_mode(DELETE)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(entry.path())
        {
            if file.metadata().is_ok_and(|meta| {
                meta.is_file() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
            }) {
                let _ = delete_open_file(&file);
            }
        }
    }
}

pub struct StagedOutput {
    file: tempfile::NamedTempFile,
    destination: PathBuf,
}

impl StagedOutput {
    pub fn path(&self) -> &Path {
        self.file.path()
    }

    pub fn publish(self, replace_existing: bool) -> io::Result<File> {
        if replace_existing {
            self.file.persist(&self.destination)
        } else {
            self.file.persist_noclobber(&self.destination)
        }
        .map_err(|error| error.error)
    }

    pub fn publish_new_durably(self) -> io::Result<()> {
        let from: Vec<u16> = self
            .file
            .path()
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        let to: Vec<u16> = self
            .destination
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

pub fn stage_output(path: &Path, data: &[u8]) -> Result<StagedOutput, Failure> {
    stage_output_parts(path, &[data])
}

pub(crate) fn publish_new_stage(
    file: tempfile::NamedTempFile,
    destination: &Path,
) -> io::Result<()> {
    StagedOutput {
        file,
        destination: destination.to_owned(),
    }
    .publish_new_durably()
}

pub fn stage_output_parts(path: &Path, parts: &[&[u8]]) -> Result<StagedOutput, Failure> {
    let path = std::path::absolute(path).map_err(Failure::io)?;
    let parent = path
        .parent()
        .ok_or_else(|| Failure::new("INVALID", "Choose a file as the output target"))?
        .canonicalize()
        .map_err(Failure::io)?;
    // The staging filename is longer than most destinations. Use the extended path
    // for that file so tempfile's Windows publication calls can also open it.
    let destination = if path.as_os_str().encode_wide().count() >= MAX_PATH as usize {
        let name = path
            .file_name()
            .ok_or_else(|| Failure::new("INVALID", "Choose a file as the output target"))?;
        parent.join(name)
    } else {
        path
    };
    let mut temp = stage_file(&parent).map_err(Failure::io)?;
    for part in parts {
        temp.write_all(part).map_err(Failure::io)?;
    }
    temp.as_file().sync_all().map_err(Failure::io)?;
    if destination.extension().is_some_and(|ext| {
        ext.eq_ignore_ascii_case("mgcanvas")
            || ext.eq_ignore_ascii_case("mgcanvas-recovery")
            || ext.eq_ignore_ascii_case("mgcanvas-tail")
    }) {
        crate::project_history::verify_written(temp.as_file_mut(), parts).map_err(Failure::io)?;
    }
    Ok(StagedOutput {
        file: temp,
        destination,
    })
}

pub(crate) fn stage_file(parent: &Path) -> io::Result<tempfile::NamedTempFile> {
    if let Some((host, created)) = stage_owner() {
        reap_staged_outputs(parent, host);
        tempfile::Builder::new()
            .prefix(&format!(
                "{STAGE_PREFIX}{host}-{:08x}-{created:016x}-",
                std::process::id()
            ))
            .rand_bytes(16)
            .suffix(".tmp")
            .tempfile_in(parent)
    } else {
        tempfile::NamedTempFile::new_in(parent)
    }
}

pub fn write_new(path: &Path, data: &[u8]) -> Result<(), Failure> {
    let temp = stage_output(path, data)?;
    temp.publish(false).map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            Failure::new("EXISTS", "Output already exists")
        } else {
            Failure::io(error)
        }
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_limited_utf8_with_optional_bom() {
        assert_eq!(read_utf8("\u{feff}审批".as_bytes(), 9).unwrap(), "审批");
        assert_eq!(
            read_utf8("审批".as_bytes(), 5).unwrap_err().code,
            "TOO_LARGE"
        );
        assert_eq!(read_utf8(&[0xff][..], 1).unwrap_err().code, "INVALID");
    }

    #[test]
    fn output_never_clobbers_existing_file() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("已有.mgcanvas");
        write_new(&path, b"first").unwrap();
        assert_eq!(write_new(&path, b"second").unwrap_err().code, "EXISTS");
        assert_eq!(std::fs::read(path).unwrap(), b"first");
    }

    #[test]
    fn publishes_from_long_staging_paths_and_to_long_destinations() {
        let root = tempfile::tempdir().unwrap();
        let root_length = root.path().as_os_str().encode_wide().count();
        for (length, segment) in [(181usize, "a"), (250, "b")] {
            let padding = length.saturating_sub(root_length + 1).max(1);
            let parent = root.path().join(segment.repeat(padding));
            std::fs::create_dir(&parent).unwrap();
            let path = parent.join("深目录导出示例.mgcanvas");
            write_new(&path, b"original").unwrap();
            assert_eq!(write_new(&path, b"conflict").unwrap_err().code, "EXISTS");
            assert_eq!(std::fs::read(&path).unwrap(), b"original");
            stage_output(&path, b"replacement")
                .unwrap()
                .publish(true)
                .unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), b"replacement");
        }
    }
}
