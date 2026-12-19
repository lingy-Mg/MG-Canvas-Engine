//! The login entry belongs to this executable, not to an open document.
//! Its actual registration is the source of truth. Never restore a deleted
//! entry on launch or override a user's choice in Windows Startup Apps.
use sha2::{Digest, Sha256};
use std::{io, path::Path};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE},
    RegKey,
};

pub const ARG: &str = "--prewarm";
const NAME: &str = "MapItOut";
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

pub struct Login {
    key: String,
    command: String,
}

fn command(exe: &Path) -> String {
    format!(r#""{}" {ARG}"#, exe.display())
}

fn key(instance: &str) -> String {
    if instance.is_empty() {
        RUN.to_owned()
    } else {
        // Integration tests use the same registry operations without creating
        // a Run entry or touching an installed copy.
        let digest = Sha256::digest(instance.as_bytes());
        format!(r"Software\app.mgcanvas.desktop\Tests\{digest:x}")
    }
}

impl Login {
    pub fn current() -> io::Result<Self> {
        Ok(Self {
            key: key(&std::env::var("MGCANVAS_INSTANCE").unwrap_or_default()),
            command: command(&std::env::current_exe()?),
        })
    }

    fn entry(&self) -> Result<Option<String>, String> {
        let result = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(&self.key, KEY_QUERY_VALUE)
            .and_then(|key| key.get_value::<String, _>(NAME));
        match result {
            Ok(value) => Ok(Some(value)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("无法读取 Windows 启动项。{error}")),
        }
    }

    pub fn registered(&self) -> Result<bool, String> {
        Ok(self
            .entry()?
            .is_some_and(|value| value.eq_ignore_ascii_case(&self.command)))
    }

    pub fn set(&self, enabled: bool) -> Result<bool, String> {
        let entry = self.entry()?;
        let owned = entry
            .as_ref()
            .is_some_and(|s| s.eq_ignore_ascii_case(&self.command));
        if enabled == owned {
            return Ok(false);
        }
        let root = RegKey::predef(HKEY_CURRENT_USER);
        if enabled {
            if entry.is_some() {
                return Err("已有其他位置的程序使用此启动项，请先在原程序中关闭开机预热。".into());
            }
            if self.command.encode_utf16().count() > 260 {
                return Err("程序路径过长，无法登记 Windows 启动项。".into());
            }
            root.create_subkey_with_flags(&self.key, KEY_SET_VALUE)
                .and_then(|(key, _)| key.set_value(NAME, &self.command))
        } else {
            root.open_subkey_with_flags(&self.key, KEY_SET_VALUE)
                .and_then(|key| key.delete_value(NAME))
        }
        .map_err(|error| format!("无法更改 Windows 启动项。{error}"))?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_is_quoted_and_isolated_instances_never_use_windows_run() {
        assert_eq!(
            command(Path::new(r"C:\My Apps\图个明白.exe")),
            r#""C:\My Apps\图个明白.exe" --prewarm"#
        );
        assert_eq!(key(""), RUN);
        assert!(!key("qa").contains("CurrentVersion"));
        assert_ne!(key("qa"), key("another instance"));
    }
}
