//! A one-shot directory notification for a bound Windows project.
use super::desktop_project::ProjectFile;
use mg_canvas_desktop::project_tail;
use std::{
    fs::OpenOptions,
    io,
    os::windows::{
        ffi::OsStrExt,
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    ptr::{null, null_mut},
    sync::{Arc, Weak},
};
use windows_sys::Win32::{
    Foundation::{HANDLE, WAIT_OBJECT_0},
    Globalization::{CompareStringOrdinal, CSTR_EQUAL},
    Storage::FileSystem::{
        ReadDirectoryChangesW, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OVERLAPPED,
        FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_ATTRIBUTES, FILE_NOTIFY_CHANGE_FILE_NAME,
        FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SECURITY, FILE_NOTIFY_CHANGE_SIZE,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
    },
    System::{
        Threading::{CreateEventW, SetEvent, WaitForMultipleObjects, INFINITE},
        IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED},
    },
};

fn event() -> io::Result<OwnedHandle> {
    let raw = unsafe { CreateEventW(null(), 1, 0, null()) };
    if raw.is_null() {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { OwnedHandle::from_raw_handle(raw) })
}

pub struct ProjectWatch(Arc<OwnedHandle>);
pub struct CancelWatch(Weak<OwnedHandle>);

impl Drop for CancelWatch {
    fn drop(&mut self) {
        if let Some(stop) = self.0.upgrade() {
            unsafe { SetEvent(stop.as_raw_handle()) };
        }
    }
}

// A cancelled overlapped read may still be writing into the stack buffers.
// Drain it before either the buffer or the OVERLAPPED goes out of scope.
struct PendingRead {
    directory: HANDLE,
    operation: *mut OVERLAPPED,
    completed: bool,
}

impl Drop for PendingRead {
    fn drop(&mut self) {
        if self.completed {
            return;
        }
        unsafe {
            CancelIoEx(self.directory, self.operation);
            GetOverlappedResult(self.directory, self.operation, &mut 0, 1);
        }
    }
}

#[repr(align(4))]
struct Buffer([u16; 8192]);

impl ProjectWatch {
    pub fn new() -> io::Result<(Self, CancelWatch)> {
        let stop = Arc::new(event()?);
        let cancel = CancelWatch(Arc::downgrade(&stop));
        Ok((Self(stop), cancel))
    }

    pub fn wait(self, file: ProjectFile) -> io::Result<()> {
        let parent = file.path.parent().ok_or(io::ErrorKind::InvalidInput)?.to_owned();
        let names = [&file.path, &project_tail::marker(&file.path)].map(|path| {
            path.file_name()
                .unwrap_or_default()
                .encode_wide()
                .collect::<Vec<_>>()
        });
        self.watch_names(&parent, &names, Some(file), || false)
    }

    pub fn watch_names(
        self,
        parent: &std::path::Path,
        names: &[Vec<u16>],
        mut initial: Option<ProjectFile>,
        mut changed: impl FnMut() -> bool,
    ) -> io::Result<()> {
        let folder = OpenOptions::new()
            .access_mode(FILE_LIST_DIRECTORY)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED)
            .open(parent)?;
        let directory = folder.as_raw_handle();
        let ready = event()?;
        let handles = [self.0.as_raw_handle(), ready.as_raw_handle()];
        let mut buffer = Buffer([0; 8192]);
        loop {
            let mut operation = OVERLAPPED {
                hEvent: ready.as_raw_handle(),
                ..Default::default()
            };
            let operation = &raw mut operation;
            // The aligned buffer, operation, folder and event all outlive
            // PendingRead, including error returns and cancellation.
            let started = unsafe {
                ReadDirectoryChangesW(
                    directory,
                    buffer.0.as_mut_ptr().cast(),
                    std::mem::size_of::<Buffer>() as u32,
                    0,
                    FILE_NOTIFY_CHANGE_FILE_NAME
                        | FILE_NOTIFY_CHANGE_LAST_WRITE
                        | FILE_NOTIFY_CHANGE_SIZE
                        | FILE_NOTIFY_CHANGE_ATTRIBUTES
                        | FILE_NOTIFY_CHANGE_SECURITY,
                    null_mut(),
                    operation,
                    None,
                )
            };
            if started == 0 {
                return Err(io::Error::last_os_error());
            }
            let mut pending = PendingRead {
                directory,
                operation,
                completed: false,
            };
            // Close the gap between the editor's probe and arming this handle.
            // Windows buffers subsequent changes for the lifetime of the handle.
            if initial
                .take()
                .is_some_and(|snapshot| !snapshot.stamp_unchanged())
            {
                return Ok(());
            }
            let result = unsafe { WaitForMultipleObjects(2, handles.as_ptr(), 0, INFINITE) };
            if result == WAIT_OBJECT_0 {
                return Ok(());
            }
            if result != WAIT_OBJECT_0 + 1 {
                return Err(io::Error::last_os_error());
            }
            let mut bytes = 0;
            if unsafe { GetOverlappedResult(directory, operation, &mut bytes, 1) } == 0 {
                return Err(io::Error::last_os_error());
            }
            pending.completed = true;
            if relevant(&buffer.0[..bytes as usize / 2], names) && !changed() {
                return Ok(());
            }
        }
    }
}

// FILE_NOTIFY_INFORMATION stores byte offsets and non-terminated UTF-16 names.
// Overflow (zero bytes), ambiguous short names or an incomplete record must
// trigger the normal probe rather than possibly swallowing a replacement.
fn relevant(mut records: &[u16], names: &[Vec<u16>]) -> bool {
    while records.len() >= 6 {
        let next = records[0] as usize | ((records[1] as usize) << 16);
        let bytes = records[4] as usize | ((records[5] as usize) << 16);
        if bytes == 0 || bytes % 2 != 0 || bytes / 2 > records.len() - 6 {
            return true;
        }
        let name = &records[6..6 + bytes / 2];
        if name.contains(&(b'~' as u16))
            || names.iter().any(|target| unsafe {
                CompareStringOrdinal(
                    name.as_ptr(),
                    name.len() as i32,
                    target.as_ptr(),
                    target.len() as i32,
                    1,
                ) == CSTR_EQUAL
            })
        {
            return true;
        }
        if next == 0 {
            return false;
        }
        if next % 4 != 0 || next < 12 + bytes || next / 2 >= records.len() {
            return true;
        }
        records = &records[next / 2..];
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_project::{ProjectLocation, ProjectUpdate};
    use crate::desktop_windows::Workbenches;
    use std::{fs, path::Path, sync::mpsc, thread, time::Duration};

    fn project(path: &Path) -> ProjectFile {
        ProjectFile::open_bytes("test".into(), path.to_owned())
            .unwrap()
            .0
    }

    fn start(watch: ProjectWatch, file: ProjectFile) -> mpsc::Receiver<io::Result<()>> {
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || tx.send(watch.wait(file)).unwrap());
        rx
    }

    fn pending(rx: &mpsc::Receiver<io::Result<()>>) {
        assert!(matches!(
            rx.recv_timeout(Duration::from_millis(100)),
            Err(mpsc::RecvTimeoutError::Timeout)
        ));
    }

    fn finished(rx: mpsc::Receiver<io::Result<()>>) {
        rx.recv_timeout(Duration::from_secs(3)).unwrap().unwrap();
    }

    #[test]
    fn watches_only_the_bound_name_and_its_tail_marker() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("中文 Draft.mgcanvas");
        let other = root.path().join("临时文件.tmp");
        fs::write(&path, "first").unwrap();
        for action in ["write", "replace", "tail", "delete"] {
            let file = project(&path);
            if !file.can_watch_stamp() {
                return;
            } // Some CI temp volumes lack NTFS stamps.
            let (watch, _cancel) = ProjectWatch::new().unwrap();
            let rx = start(watch, file);
            pending(&rx);
            fs::write(&other, "third").unwrap();
            pending(&rx);
            match action {
                "write" => fs::write(&path, "other").unwrap(),
                "replace" => fs::rename(&other, &path).unwrap(),
                "tail" => fs::write(project_tail::marker(&path), "saving").unwrap(),
                _ => fs::remove_file(&path).unwrap(),
            }
            finished(rx);
            if action == "tail" {
                fs::remove_file(project_tail::marker(&path)).unwrap();
            }
        }
    }

    #[test]
    fn catches_a_write_between_probe_and_registration() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        fs::write(&path, "one").unwrap();
        let mut file = project(&path);
        fs::write(&path, "two").unwrap();
        let (watch, _cancel) = ProjectWatch::new().unwrap();
        finished(start(watch, file.clone()));
        assert!(matches!(
            file.probe_external(true, None).unwrap(),
            ProjectUpdate::Changed { data: Some(data), .. } if data == b"two"
        ));
    }

    #[test]
    fn rebind_and_close_cancel_the_previous_directory_wait() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        fs::write(&path, "one").unwrap();
        let windows = Workbenches::default();
        windows.register("test".into());
        let state = windows.get("test").unwrap();
        for close in [false, true] {
            windows
                .bind(
                    "test",
                    Some(ProjectLocation::resolve(path.clone()).unwrap()),
                )
                .unwrap();
            let watch = windows.watch_project(&state).unwrap();
            let rx = start(watch, project(&path));
            if close {
                windows.remove("test");
            } else {
                windows.bind("test", None).unwrap();
            }
            finished(rx);
            assert!(windows.watch_project(&state).is_err());
        }
    }

    #[test]
    fn switching_off_cancels_all_windows_and_blocks_late_registrations() {
        use crate::desktop_settings::{PreferenceChange, ProjectSettings};
        let root = tempfile::tempdir().unwrap();
        let windows = Workbenches::default();
        windows.init_settings(ProjectSettings::load(Some(
            root.path().join("settings.json"),
        )));
        let waits = ["one", "two"].map(|label| {
            let path = root.path().join(format!("{label}.mgcanvas"));
            fs::write(&path, "board").unwrap();
            windows.register(label.into());
            windows
                .bind(label, Some(ProjectLocation::resolve(path.clone()).unwrap()))
                .unwrap();
            let state = windows.get(label).unwrap();
            let rx = start(windows.watch_project(&state).unwrap(), project(&path));
            pending(&rx);
            (state, rx)
        });
        windows
            .preferences(Some(PreferenceChange::WatchExternalChanges(false)))
            .unwrap();
        for (state, rx) in waits {
            finished(rx);
            assert!(windows.watch_project(&state).is_err());
        }
        windows
            .preferences(Some(PreferenceChange::WatchExternalChanges(true)))
            .unwrap();
        assert!(windows.watch_project(&windows.get("one").unwrap()).is_ok());
    }

    #[test]
    fn files_with_multiple_hard_links_need_the_fallback() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("board.mgcanvas");
        fs::write(&path, "one").unwrap();
        fs::hard_link(&path, root.path().join("alias.mgcanvas")).unwrap();
        assert!(!project(&path).can_watch_stamp());
    }

    #[test]
    fn handles_batches_case_differences_overflow_and_truncation() {
        let names = ["画板.MGCanvas", "画板.mgcanvas-tail"].map(|s| s.encode_utf16().collect());
        let mut records = vec![0, 0, 3, 0, 4, 0, 97, 98];
        assert!(!relevant(&records, &names));
        records[0] = 16;
        records.extend([0, 0, 5, 0, 22, 0]);
        records.extend("画板.mgcanvas".encode_utf16());
        assert!(relevant(&records, &names));
        assert!(relevant(&[], &names));
        assert!(relevant(&records[..12], &names));
        records[0] = 2;
        assert!(relevant(&records, &names));
    }
}
