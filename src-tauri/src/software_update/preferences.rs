//! Consent is local to the installed application. No board, renderer or portable
//! executable can opt the installed copy in by opening a project.
use super::transfer;
use mg_canvas_desktop::desktop_control::stage_output;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const UNINSTALL: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Uninstall\图个明白 · Map It Out";
const MARKER: &str = r"Software\app.mgcanvas.desktop\Updates";
pub(super) const CURRENT: &str = env!("CARGO_PKG_VERSION");
pub(super) const KEY: &str = match option_env!("MGCANVAS_UPDATE_PUBKEY") {
    Some(value) => value,
    None => "",
};

// The installer owns this session-local handle while replacing installed files.
pub(crate) fn installer_active() -> bool {
    use windows_sys::{
        core::w,
        Win32::{
            Foundation::CloseHandle,
            System::Threading::{OpenMutexW, MUTEX_MODIFY_STATE},
        },
    };
    unsafe {
        let handle = OpenMutexW(MUTEX_MODIFY_STATE, 0, w!("Local\\MapItOut.InstallUpdate"));
        if handle.is_null() {
            return false;
        }
        CloseHandle(handle);
        true
    }
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Preferences {
    pub enabled: bool,
    pub prompted: bool,
    pub last_attempt: u64,
    #[serde(default)]
    pub installing: Option<String>,
}

impl Preferences {
    pub fn due(&self, now: u64) -> bool {
        self.enabled && (self.last_attempt > now || now - self.last_attempt >= 86400)
    }
}

pub(super) struct Store {
    pub path: PathBuf,
    pub fresh: bool,
}

fn same_exe(dir: &str, exe: &Path) -> bool {
    !dir.is_empty()
        && Path::new(dir.trim_matches('"'))
            .join("mg-canvas-desktop.exe")
            .as_os_str()
            .eq_ignore_ascii_case(exe.as_os_str())
}

pub(super) fn installed() -> bool {
    if !cfg!(target_arch = "x86_64")
        || KEY.is_empty()
        || !transfer::valid_key(KEY)
        || std::env::var_os("MGCANVAS_INSTANCE").is_some_and(|s| !s.is_empty())
    {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(UNINSTALL) else {
        return false;
    };
    key.get_value::<String, _>("InstallLocation")
        .is_ok_and(|dir| same_exe(&dir, &exe))
        && key
            .get_value::<String, _>("DisplayVersion")
            .is_ok_and(|version| version == CURRENT)
}

impl Store {
    pub fn open(dir: Option<PathBuf>) -> Option<(Self, Preferences)> {
        if !installed() {
            return None;
        }
        let path = dir?.join("software-update.json");
        let mut fresh = false;
        let prefs = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let exe = std::env::current_exe().ok()?;
                fresh = RegKey::predef(HKEY_CURRENT_USER)
                    .open_subkey(MARKER)
                    .and_then(|k| k.get_value::<String, _>("FirstInstall"))
                    .is_ok_and(|dir| same_exe(&dir, &exe));
                Preferences::default()
            }
            Err(_) => return None,
        };
        Some((Self { path, fresh }, prefs))
    }

    pub fn save(&self, prefs: &Preferences) -> Result<(), String> {
        let bytes = serde_json::to_vec(prefs).map_err(|_| "preferences")?;
        fs::create_dir_all(self.path.parent().unwrap()).map_err(|_| "preferences")?;
        stage_output(&self.path, &bytes)
            .map_err(|_| "preferences")?
            .publish(true)
            .map_err(|_| "preferences")?;
        #[cfg(not(test))]
        if self.fresh && prefs.prompted {
            if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(MARKER, winreg::enums::KEY_SET_VALUE)
            {
                let _ = key.delete_value("FirstInstall");
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_location_matches_the_installed_binary_only() {
        let exe = Path::new(r"C:\Program Files\MG Canvas\mg-canvas-desktop.exe");
        assert!(same_exe(r#""C:\Program Files\MG Canvas""#, exe));
        assert!(!same_exe(r"C:\Temp", exe));
        assert!(!same_exe("", exe));
    }

    #[test]
    fn daily_limit_and_clock_changes() {
        let mut p = Preferences::default();
        assert!(!p.due(100000));
        p.enabled = true;
        p.last_attempt = 100000;
        assert!(!p.due(186399));
        assert!(p.due(186400));
        assert!(p.due(95000));
    }
}
