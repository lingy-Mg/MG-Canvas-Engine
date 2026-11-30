use mg_canvas_desktop::desktop_control::stage_output;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OpenMode {
    #[default]
    NewWindow,
    ReuseWindow,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Startup {
    #[default]
    Blank,
    LastProject,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ProjectPreferences {
    pub open_mode: OpenMode,
    pub startup: Startup,
}

#[derive(Deserialize)]
#[serde(tag = "key", content = "value", rename_all = "camelCase")]
pub enum PreferenceChange {
    OpenMode(OpenMode),
    Startup(Startup),
}

#[derive(Clone, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct StoredSettings {
    #[serde(flatten)]
    preferences: ProjectPreferences,
    last_project: Option<PathBuf>,
}

#[derive(Default)]
struct SettingsState {
    stored: StoredSettings,
    durable: StoredSettings,
}

#[derive(Default)]
pub struct ProjectSettings {
    file: Option<PathBuf>,
    state: Mutex<SettingsState>,
    writes: Mutex<()>,
}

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

impl ProjectSettings {
    pub fn for_app(directory: Option<PathBuf>) -> Self {
        Self::load(instance_storage(directory).map(|dir| dir.join("project-settings.json")))
    }

    pub(crate) fn load(file: Option<PathBuf>) -> Self {
        let stored: StoredSettings = file
            .as_ref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            file,
            state: Mutex::new(SettingsState {
                durable: stored.clone(),
                stored,
            }),
            writes: Mutex::new(()),
        }
    }

    pub fn preferences(&self) -> ProjectPreferences {
        self.state.lock().unwrap().stored.preferences
    }

    pub fn startup_project(&self) -> Option<PathBuf> {
        let state = self.state.lock().unwrap();
        match state.stored.preferences.startup {
            Startup::Blank => None,
            Startup::LastProject => state.stored.last_project.clone(),
        }
    }

    pub fn change(&self, change: PreferenceChange) -> Result<bool, String> {
        let _write = self.writes.lock().unwrap();
        let mut candidate = self.state.lock().unwrap().stored.clone();
        let before = candidate.preferences;
        match change {
            PreferenceChange::OpenMode(value) => candidate.preferences.open_mode = value,
            PreferenceChange::Startup(value) => candidate.preferences.startup = value,
        }
        if before == candidate.preferences {
            return Ok(false);
        }
        self.write(&candidate)?;
        let mut state = self.state.lock().unwrap();
        state.stored.preferences = candidate.preferences;
        state.durable = candidate;
        Ok(true)
    }

    pub fn remember(&self, path: &Path) -> bool {
        let mut state = self.state.lock().unwrap();
        if state.stored.last_project.as_deref() != Some(path) {
            state.stored.last_project = Some(path.to_owned());
        }
        state.stored != state.durable
    }

    pub fn flush(&self) -> Result<bool, String> {
        let _write = self.writes.lock().unwrap();
        let candidate = {
            let state = self.state.lock().unwrap();
            if state.stored == state.durable {
                return Ok(false);
            }
            state.stored.clone()
        };
        self.write(&candidate)?;
        self.state.lock().unwrap().durable = candidate;
        Ok(true)
    }

    fn write(&self, stored: &StoredSettings) -> Result<(), String> {
        let path = self.file.as_ref().ok_or("找不到设置目录。")?;
        fs::create_dir_all(path.parent().unwrap()).map_err(|error| error.to_string())?;
        let bytes = serde_json::to_vec(stored).map_err(|error| error.to_string())?;
        stage_output(path, &bytes)
            .map_err(|failure| failure.message)?
            .persist(path)
            .map_err(|error| error.error.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preferences_persist_independently_of_each_other_and_the_last_path() {
        let directory = tempfile::tempdir().unwrap();
        let file = Some(directory.path().join("project-settings.json"));
        let project = directory.path().join("上次使用的工程.mgcanvas");
        let settings = ProjectSettings::load(file.clone());
        assert!(settings.preferences().open_mode == OpenMode::NewWindow);
        assert!(settings.preferences().startup == Startup::Blank);
        settings.remember(&project);
        assert_eq!(settings.startup_project(), None);
        settings
            .change(PreferenceChange::OpenMode(OpenMode::ReuseWindow))
            .unwrap();
        assert_eq!(settings.startup_project(), None);
        settings
            .change(PreferenceChange::Startup(Startup::LastProject))
            .unwrap();

        let reopened = ProjectSettings::load(file.clone());
        assert!(reopened.preferences().open_mode == OpenMode::ReuseWindow);
        assert_eq!(reopened.startup_project(), Some(project.clone()));
        reopened
            .change(PreferenceChange::OpenMode(OpenMode::NewWindow))
            .unwrap();
        assert_eq!(ProjectSettings::load(file).startup_project(), Some(project));
    }

    #[test]
    fn focus_updates_coalesce_and_failed_writes_can_retry_the_same_path() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("settings.json");
        let first = directory.path().join("first.mgcanvas");
        let last = directory.path().join("last.mgcanvas");
        let settings = ProjectSettings::load(Some(file.clone()));
        for path in [&first, &last, &first, &last] {
            assert!(settings.remember(path));
        }
        assert!(!file.exists());
        fs::create_dir(&file).unwrap();
        assert!(settings.flush().is_err());
        fs::remove_dir(&file).unwrap();
        assert!(settings.remember(&last));
        assert!(settings.flush().unwrap());
        assert!(!settings.remember(&last));
        assert!(!settings.flush().unwrap());
        assert_eq!(
            ProjectSettings::load(Some(file))
                .state
                .into_inner()
                .unwrap()
                .stored
                .last_project,
            Some(last)
        );
    }
}
