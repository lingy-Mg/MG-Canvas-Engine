use mg_canvas_desktop::desktop_control::{read_project, stage_output, Failure, PROJECT_LIMIT};
use sha2::{Digest, Sha256};
use std::{
    ffi::OsString,
    fs, io,
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use tauri::Window;
use windows::{
    core::{w, HRESULT, HSTRING},
    Win32::{
        Foundation::ERROR_CANCELLED,
        System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER},
        UI::Shell::{
            Common::COMDLG_FILTERSPEC, FileSaveDialog, IFileSaveDialog, FOS_FORCEFILESYSTEM,
            FOS_OVERWRITEPROMPT, FOS_STRICTFILETYPES, SIGDN_FILESYSPATH,
        },
    },
};

type Revision = [u8; 32];

#[derive(Clone)]
pub struct ProjectFile {
    pub id: String,
    pub path: PathBuf,
    revision: Option<Revision>,
}

impl ProjectFile {
    pub fn opened(id: String, path: PathBuf, encoded: &str) -> Self {
        Self {
            id,
            path,
            revision: Some(Sha256::digest(encoded.as_bytes()).into()),
        }
    }

    pub fn selected(id: String, path: PathBuf) -> Result<Self, Failure> {
        Ok(Self {
            id,
            revision: disk_revision(&path)?,
            path,
        })
    }

    pub fn save(mut self, encoded: &str) -> Result<Self, Failure> {
        if encoded.len() > PROJECT_LIMIT {
            return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
        }
        let temp = stage_output(&self.path, encoded.as_bytes())?;
        if disk_revision(&self.path)? != self.revision {
            return Err(project_changed());
        }
        if self.revision.is_some() {
            temp.persist(&self.path)
        } else {
            temp.persist_noclobber(&self.path)
        }
        .map_err(|failure| {
            if failure.error.kind() == io::ErrorKind::AlreadyExists {
                project_changed()
            } else {
                Failure::io(failure.error)
            }
        })?;
        self.revision = Some(Sha256::digest(encoded.as_bytes()).into());
        Ok(self)
    }
}

fn disk_revision(path: &Path) -> Result<Option<Revision>, Failure> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => {
            Ok(Some(Sha256::digest(read_project(path)?.as_bytes()).into()))
        }
        Ok(_) => Err(Failure::new("INVALID", "请选择普通的 .mgcanvas 工程文件。")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Failure::io(error)),
    }
}

fn project_changed() -> Failure {
    Failure::new(
        "CONFLICT",
        "磁盘上的工程文件已更改，请重新打开工程或导出当前副本。",
    )
}

pub async fn choose_path(
    window: Window,
    suggested_name: String,
) -> Result<Option<PathBuf>, String> {
    let (send, reply) = tokio::sync::oneshot::channel();
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            // The Windows event loop owns the STA and the dialog's parent window.
            let _ = send.send(show_dialog(&owner, &suggested_name));
        })
        .map_err(|error| error.to_string())?;
    reply.await.map_err(|error| error.to_string())?
}

fn show_dialog(owner: &Window, suggested_name: &str) -> Result<Option<PathBuf>, String> {
    let owner = owner.hwnd().map_err(|error| error.to_string())?;
    let path = (|| unsafe {
        let dialog: IFileSaveDialog =
            CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_STRICTFILETYPES | FOS_OVERWRITEPROMPT,
        )?;
        dialog.SetTitle(w!("未保存：选择工程文件的保存位置"))?;
        dialog.SetFileTypes(&[COMDLG_FILTERSPEC {
            pszName: w!("MG Canvas 工程 (*.mgcanvas)"),
            pszSpec: w!("*.mgcanvas"),
        }])?;
        dialog.SetDefaultExtension(w!("mgcanvas"))?;
        dialog.SetFileName(&HSTRING::from(suggested_name))?;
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
    if path.as_ref().is_some_and(|path| {
        !path.is_absolute()
            || path.file_name().and_then(|name| name.to_str()).is_none()
            || !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
    }) {
        return Err("请选择有效的 .mgcanvas 文件名。".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_chinese_paths_repeatedly_and_detects_external_changes() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("图纸 初稿.mgcanvas");
        let file = ProjectFile::selected("first".into(), path.clone()).unwrap();
        let file = file.save("{\"title\":\"初稿\"}").unwrap();
        assert_eq!(read_project(&path).unwrap(), "{\"title\":\"初稿\"}");
        let file = file.save("{\"title\":\"新版\"}").unwrap();
        fs::write(&path, b"external change").unwrap();
        assert_eq!(file.save("{}").err().unwrap().code, "CONFLICT");
        assert_eq!(read_project(&path).unwrap(), "external change");
    }

    #[test]
    fn a_new_file_cannot_replace_a_file_created_after_selection() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("new.mgcanvas");
        let file = ProjectFile::selected("first".into(), path.clone()).unwrap();
        fs::write(&path, b"existing").unwrap();
        assert_eq!(file.save("{}").err().unwrap().code, "CONFLICT");
        assert_eq!(read_project(&path).unwrap(), "existing");
    }
}
