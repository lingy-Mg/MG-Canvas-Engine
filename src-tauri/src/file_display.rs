use serde::{Deserialize, Serialize};
use std::{io, path::Path, ptr::null};
use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_WRITE},
    RegKey,
};

const SETTINGS: &str = r"Software\app.mgcanvas.desktop\FileDisplay";
const ICON: &str = r"Software\Classes\MGCanvas.Project\DefaultIcon";
const COMMAND: &str = r"Software\Classes\MGCanvas.Project\shell\open\command";
const HANDLER: &str = r"Software\Classes\.mgcanvas\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}";
const CLASS: &str = "{679E50BA-16CC-4A1D-A785-2CB224F469BB}";

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FileIcon {
    Face,
    #[default]
    Branch,
    Tag,
}

impl FileIcon {
    fn name(self) -> &'static str {
        match self {
            Self::Face => "face",
            Self::Branch => "branch",
            Self::Tag => "tag",
        }
    }
}

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct FileDisplay {
    pub icon: FileIcon,
    pub thumbnails: bool,
    pub installed: bool,
}

fn value(root: &RegKey, key: &str) -> io::Result<String> {
    root.open_subkey(key)?.get_value("")
}

impl FileDisplay {
    // Keep these two choices in HKCU so NSIS can restore them during an upgrade
    // even before the first launch. Never let a test instance reconfigure Explorer.
    pub fn current() -> Self {
        if std::env::var_os("MGCANVAS_INSTANCE").is_some_and(|s| !s.is_empty()) {
            return Self::default();
        }
        let Ok(exe) = std::env::current_exe() else {
            return Self::default();
        };
        Self::read(&RegKey::predef(HKEY_CURRENT_USER), &exe)
    }

    fn read(root: &RegKey, exe: &Path) -> Self {
        let settings = root.open_subkey(SETTINGS).ok();
        let icon = match settings
            .as_ref()
            .and_then(|k| k.get_value::<String, _>("Icon").ok())
            .as_deref()
        {
            Some("tag") => FileIcon::Tag,
            Some("face") => FileIcon::Face,
            _ => FileIcon::Branch,
        };
        let thumbnails = settings.and_then(|k| k.get_value::<u32, _>("Thumbnails").ok()) == Some(1);
        let installed = value(root, COMMAND)
            .is_ok_and(|s| s.eq_ignore_ascii_case(&format!(r#""{}" "%1""#, exe.display())));
        Self {
            icon,
            thumbnails,
            installed,
        }
    }

    fn register(&self, root: &RegKey, exe: &Path, previous: Self) -> io::Result<()> {
        let folder = exe.parent().ok_or(io::ErrorKind::InvalidInput)?;
        let settings = root.create_subkey(SETTINGS)?.0;
        if self.icon != previous.icon {
            let icon = folder.join(format!("board-{}.ico", self.icon.name()));
            if !icon.is_file() {
                return Err(io::ErrorKind::NotFound.into());
            }
            root.open_subkey_with_flags(ICON, KEY_WRITE)?
                .set_value("", &format!(r#""{}",0"#, icon.display()))?;
            settings.set_value("Icon", &self.icon.name())?;
        }
        if self.thumbnails != previous.thumbnails {
            let own = match value(root, HANDLER) {
                Ok(s) if s.eq_ignore_ascii_case(CLASS) => true,
                Ok(_) => return Err(io::Error::other("其他程序已注册画板缩略图。")),
                Err(e) if e.kind() == io::ErrorKind::NotFound => false,
                Err(e) => return Err(e),
            };
            if self.thumbnails {
                if !folder.join("mgcanvas_thumbnail.dll").is_file() {
                    return Err(io::ErrorKind::NotFound.into());
                }
                root.create_subkey(HANDLER)?.0.set_value("", &CLASS)?;
            } else if own {
                root.open_subkey_with_flags(HANDLER, KEY_WRITE)?
                    .delete_value("")?;
            }
            settings.set_value("Thumbnails", &u32::from(self.thumbnails))?;
        }
        Ok(())
    }

    pub fn apply(self, previous: Self) -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let root = RegKey::predef(HKEY_CURRENT_USER);
        if !self.installed || !Self::read(&root, &exe).installed {
            return Err("请在安装版中设置工程文件图标。".into());
        }
        if let Err(e) = self.register(&root, &exe, previous) {
            let _ = previous.register(&root, &exe, self);
            return Err(e.to_string());
        }
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED as i32, SHCNF_IDLIST, null(), null()) }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_choices_are_independent_and_respect_another_handler() {
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("workbench.exe");
        for name in [
            "board-branch.ico",
            "board-tag.ico",
            "board-face.ico",
            "mgcanvas_thumbnail.dll",
        ] {
            std::fs::write(temp.path().join(name), []).unwrap();
        }
        // Use an isolated, unique subtree. Never touch the user's Classes or defaults.
        let parent = RegKey::predef(HKEY_CURRENT_USER);
        let key = format!(
            r"Software\MGCanvasTest-{}",
            temp.path().file_name().unwrap().to_string_lossy()
        );
        let (root, created) = parent.create_subkey(&key).unwrap();
        assert_eq!(created, winreg::enums::REG_CREATED_NEW_KEY);
        let run = || -> io::Result<()> {
            root.create_subkey(COMMAND)?
                .0
                .set_value("", &format!(r#""{}" "%1""#, exe.display()))?;
            root.create_subkey(ICON)?;
            let mut current = FileDisplay::read(&root, &exe);
            assert_eq!(
                current,
                FileDisplay {
                    installed: true,
                    ..Default::default()
                }
            );
            for (icon, thumbnails) in [
                (FileIcon::Face, false),
                (FileIcon::Face, true),
                (FileIcon::Tag, true),
                (FileIcon::Branch, true),
                (FileIcon::Branch, false),
            ] {
                let next = FileDisplay {
                    icon,
                    thumbnails,
                    installed: true,
                };
                next.register(&root, &exe, current)?;
                assert_eq!(
                    value(&root, HANDLER).ok().as_deref(),
                    thumbnails.then_some(CLASS)
                );
                assert!(value(&root, ICON)?.ends_with(&format!("board-{}.ico\",0", icon.name())));
                current = FileDisplay::read(&root, &exe);
                assert_eq!(current, next);
            }
            root.create_subkey(HANDLER)?.0.set_value("", &"other")?;
            assert!(FileDisplay {
                thumbnails: true,
                ..current
            }
            .register(&root, &exe, current)
            .is_err());
            assert_eq!(value(&root, HANDLER)?, "other");
            Ok(())
        };
        let result = run();
        drop(root);
        parent.delete_subkey_all(&key).unwrap();
        result.unwrap();
    }
}
