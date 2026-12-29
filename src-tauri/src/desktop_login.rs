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
pub const PIN_ARG: &str = "--desktop-pins";
const NAME: &str = "MapItOut";
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

pub struct Login {
    key: String,
    exe: std::path::PathBuf,
}

// A single Run value owns both switches. A separate command per switch could
// race at login, with the second launch suppressed by the single-instance pipe.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Flags {
    prewarm: bool,
    pins: bool,
}

impl Flags {
    fn command(self, exe: &Path) -> Option<String> {
        let args = match (self.prewarm, self.pins) {
            (true, true) => format!("{ARG} {PIN_ARG}"),
            (true, false) => ARG.to_owned(),
            (false, true) => PIN_ARG.to_owned(),
            (false, false) => return None,
        };
        Some(format!(r#""{}" {args}"#, exe.display()))
    }

    fn owned(exe: &Path, entry: &str) -> Option<Self> {
        [(true, false), (false, true), (true, true)]
            .into_iter()
            .map(|(prewarm, pins)| Self { prewarm, pins })
            .find(|flags| {
                flags
                    .command(exe)
                    .is_some_and(|cmd| cmd.eq_ignore_ascii_case(entry))
            })
    }
}

pub fn background_launch() -> (bool, bool) {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    match args.as_slice() {
        [arg] if arg == ARG => (true, false),
        [arg] if arg == PIN_ARG => (true, true),
        [first, second] if first == ARG && second == PIN_ARG => (true, true),
        _ => (false, false),
    }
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
            exe: std::env::current_exe()?,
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

    fn flags(&self) -> Result<Flags, String> {
        Ok(self
            .entry()?
            .and_then(|entry| Flags::owned(&self.exe, &entry))
            .unwrap_or_default())
    }

    pub fn registered(&self) -> Result<bool, String> {
        Ok(self.flags()?.prewarm)
    }

    pub fn pins_registered(&self) -> Result<bool, String> {
        Ok(self.flags()?.pins)
    }

    pub fn set(&self, enabled: bool) -> Result<bool, String> {
        self.update(|flags| flags.prewarm = enabled)
    }

    pub fn set_pins(&self, enabled: bool) -> Result<bool, String> {
        self.update(|flags| flags.pins = enabled)
    }

    fn update(&self, edit: impl FnOnce(&mut Flags)) -> Result<bool, String> {
        let entry = self.entry()?;
        let before = entry
            .as_deref()
            .and_then(|s| Flags::owned(&self.exe, s))
            .unwrap_or_default();
        let mut after = before;
        edit(&mut after);
        if before == after {
            return Ok(false);
        }
        if entry.is_some() && before == Flags::default() {
            return Err("已有其他位置的程序使用此启动项，请先在原程序中关闭开机自启动。".into());
        }
        let root = RegKey::predef(HKEY_CURRENT_USER);
        if let Some(command) = after.command(&self.exe) {
            if command.encode_utf16().count() > 260 {
                return Err("程序路径过长，无法登记 Windows 启动项。".into());
            }
            root.create_subkey_with_flags(&self.key, KEY_SET_VALUE)
                .and_then(|(key, _)| key.set_value(NAME, &command))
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
            Flags {
                prewarm: true,
                pins: false
            }
            .command(Path::new(r"C:\My Apps\图个明白.exe"))
            .unwrap(),
            r#""C:\My Apps\图个明白.exe" --prewarm"#
        );
        assert_eq!(key(""), RUN);
        assert!(!key("qa").contains("CurrentVersion"));
        assert_ne!(key("qa"), key("another instance"));
    }

    #[test]
    fn pin_login_and_prewarm_share_one_entry_without_claiming_other_apps() {
        let app = Path::new(r"C:\My Apps\图个明白.exe");
        assert!(Flags::default().command(app).is_none());
        for (prewarm, pins) in [(true, false), (false, true), (true, true)] {
            let flags = Flags { prewarm, pins };
            let command = flags.command(app).unwrap();
            assert_eq!(Flags::owned(app, &command), Some(flags));
            assert!(Flags::owned(Path::new(r"C:\Other.exe"), &command).is_none());
            assert!(Flags::owned(app, &(command + " extra")).is_none());
        }
    }
}
