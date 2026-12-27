//! Only an explicit settings change may create or remove a login item.
//! Prefer Service Management. A local ad-hoc build may report even its own
//! bundled service as NotFound. Use a per-user LaunchAgent in that case only,
//! never on a registration error or when macOS requires user approval.
use objc2::{
    msg_send,
    rc::Retained,
    runtime::{AnyClass, AnyObject, NSObject},
};
use objc2_foundation::{NSString, NSURL};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::PathBuf};

#[link(name = "ServiceManagement", kind = "framework")]
extern "C" {}

const HELPER: &str = "Library/LoginItems/MGLogin.app/Contents/MacOS/MGLogin";
const LABEL: &str = "app.mgcanvas.desktop.prewarm";
const FAILED: &str = "loginChangeFailed";

pub struct Login {
    path: PathBuf,
    helper: PathBuf,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Off,
    Enabled,
    Approval,
    Moved,
    Unavailable,
}

impl Status {
    fn from_system(value: isize) -> Self {
        match value {
            0 => Self::Off,
            1 => Self::Enabled,
            2 => Self::Approval,
            _ => Self::Unavailable,
        }
    }

    pub fn registered(self) -> bool {
        matches!(self, Self::Enabled | Self::Approval | Self::Moved)
    }
}

fn service() -> Option<Retained<AnyObject>> {
    let class = AnyClass::get(c"SMAppService")?;
    let identifier = NSString::from_str("app.mgcanvas.desktop.mglogin");
    // SAFETY: SMAppService.loginItemServiceWithIdentifier: takes an NSString.
    unsafe { msg_send![class, loginItemServiceWithIdentifier: &*identifier] }
}

fn status(item: &AnyObject) -> Status {
    // SAFETY: the service factory above returns an SMAppService. Its status is NSInteger.
    Status::from_system(unsafe { msg_send![item, status] })
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase", deny_unknown_fields)]
struct Agent {
    label: String,
    associated_bundle_identifiers: [String; 1],
    program_arguments: [PathBuf; 1],
    run_at_load: bool,
    limit_load_to_session_type: String,
}

impl Agent {
    fn new(helper: PathBuf) -> Self {
        Self {
            label: LABEL.into(),
            associated_bundle_identifiers: ["app.mgcanvas.desktop".into()],
            program_arguments: [helper],
            run_at_load: true,
            limit_load_to_session_type: "Aqua".into(),
        }
    }
}

impl Login {
    pub fn current(home: PathBuf) -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let helper = exe.parent()?.parent()?.join(HELPER);
        if !home.is_absolute() || !helper.is_file() || !objc2::available!(macos = 10.15) {
            return None;
        }
        Some(Self {
            path: home.join("Library/LaunchAgents").join(format!("{LABEL}.plist")),
            helper,
        })
    }

    // Refuse to replace an unrelated file, symlink or edited job at this path.
    fn agent(&self) -> Result<Option<Status>, String> {
        let meta = match fs::symlink_metadata(&self.path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Ok(m) => m,
            _ => return Err(FAILED.into()),
        };
        if !meta.is_file() || meta.len() > 16384 { return Err(FAILED.into()); }
        let job: Agent = plist::from_file(&self.path).map_err(|_| FAILED)?;
        let helper = &job.program_arguments[0];
        if !helper.is_absolute() || !helper.ends_with(HELPER) || job != Agent::new(helper.clone()) {
            return Err(FAILED.into());
        }
        if *helper != self.helper { return Ok(Some(Status::Moved)); }
        if let (Some(class), Some(url)) = (AnyClass::get(c"SMAppService"), NSURL::from_file_path(&self.path)) {
            // SAFETY: statusForLegacyURL: accepts a file URL and returns SMAppServiceStatus.
            let code: isize = unsafe { msg_send![class, statusForLegacyURL: &*url] };
            if Status::from_system(code) == Status::Approval {
                return Ok(Some(Status::Approval));
            }
        }
        Ok(Some(Status::Enabled))
    }

    pub fn status(&self) -> Status {
        match self.agent() {
            Ok(Some(value)) => value,
            Err(_) => Status::Unavailable,
            Ok(None) => match service().as_deref().map(status) {
                Some(Status::Enabled) => Status::Enabled,
                Some(Status::Approval) => Status::Approval,
                _ => Status::Off,
            },
        }
    }

    fn install_agent(&self) -> Result<(), String> {
        let dir = self.path.parent().ok_or(FAILED)?;
        fs::create_dir_all(dir).map_err(|_| FAILED)?;
        let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| FAILED)?;
        plist::to_writer_xml(&mut temp, &Agent::new(self.helper.clone())).map_err(|_| FAILED)?;
        temp.as_file().sync_all().map_err(|_| FAILED)?;
        temp.persist_noclobber(&self.path).map_err(|_| FAILED)?;
        Ok(())
    }

    pub fn set(&self, enabled: bool) -> Result<bool, String> {
        if self.agent()?.is_some() {
            if enabled { return Ok(false); }
            fs::remove_file(&self.path).map_err(|_| FAILED)?;
            return Ok(true);
        }
        let item = service();
        let before = item.as_deref().map_or(Status::Unavailable, status);
        if before.registered() == enabled { return Ok(false); }
        let Some(item) = item.filter(|_| before != Status::Unavailable) else {
            self.install_agent()?;
            return Ok(true);
        };
        // SAFETY: both SMAppService methods return BOOL and take NSError **.
        let result: Result<(), Retained<NSObject>> = unsafe {
            if enabled {
                msg_send![&*item, registerAndReturnError: _]
            } else {
                msg_send![&*item, unregisterAndReturnError: _]
            }
        };
        if result.is_err() && status(&item).registered() != enabled {
            return Err(FAILED.into());
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_approval_is_a_registration() {
        for (code, expected) in [(0, false), (1, true), (2, true), (3, false), (99, false)] {
            assert_eq!(Status::from_system(code).registered(), expected);
        }
    }

    #[test]
    fn per_user_agent_round_trips_paths_and_never_overwrites_foreign_jobs() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Library/LaunchAgents/test.plist");
        let helper = dir.path().join("图个明白 & A.app/Contents").join(HELPER);
        let mut login = Login { path: path.clone(), helper };
        login.install_agent().unwrap();
        assert!(login.agent().unwrap().unwrap().registered());
        assert!(login.install_agent().is_err());
        login.helper = dir.path().join("moved.app/Contents").join(HELPER);
        assert_eq!(login.agent().unwrap(), Some(Status::Moved));
        assert!(login.set(false).unwrap());
        assert!(!path.exists());
        fs::write(&path, b"foreign").unwrap();
        assert!(login.install_agent().is_err());
        assert!(login.set(false).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"foreign");
    }
}
