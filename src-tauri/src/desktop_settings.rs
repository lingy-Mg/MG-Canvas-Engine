use mg_canvas_desktop::desktop_control::stage_output;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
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

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct StoredSettings {
    #[serde(flatten)]
    preferences: ProjectPreferences,
    last_project: Option<PathBuf>,
}

#[derive(Default)]
pub struct ProjectSettings {
    file: Option<PathBuf>,
    stored: StoredSettings,
}

impl ProjectSettings {
    pub fn for_app(directory: Option<PathBuf>) -> Self {
        let instance = std::env::var("MGCANVAS_INSTANCE").unwrap_or_default();
        let directory = if instance.is_empty() {
            directory
        } else {
            // The existing private workbench instance also isolates its startup state.
            let key = Sha256::digest(instance.as_bytes());
            Some(
                std::env::temp_dir()
                    .join("mgcanvas-instances")
                    .join(format!("{key:x}")),
            )
        };
        Self::load(directory.map(|dir| dir.join("project-settings.json")))
    }

    pub(crate) fn load(file: Option<PathBuf>) -> Self {
        let stored = file
            .as_ref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self { file, stored }
    }

    pub fn preferences(&self) -> ProjectPreferences {
        self.stored.preferences
    }

    pub fn startup_project(&self) -> Option<PathBuf> {
        match self.stored.preferences.startup {
            Startup::Blank => None,
            Startup::LastProject => self.stored.last_project.clone(),
        }
    }

    pub fn change(&mut self, change: PreferenceChange) -> Result<bool, String> {
        let before = self.stored.preferences;
        match change {
            PreferenceChange::OpenMode(value) => self.stored.preferences.open_mode = value,
            PreferenceChange::Startup(value) => self.stored.preferences.startup = value,
        }
        if before == self.stored.preferences {
            return Ok(false);
        }
        if let Err(error) = self.write() {
            self.stored.preferences = before;
            return Err(error);
        }
        Ok(true)
    }

    pub fn remember(&mut self, path: &Path) {
        if self.stored.last_project.as_deref() != Some(path) {
            self.stored.last_project = Some(path.to_owned());
            let _ = self.write();
        }
    }

    fn write(&self) -> Result<(), String> {
        let path = self.file.as_ref().ok_or("找不到设置目录。")?;
        fs::create_dir_all(path.parent().unwrap()).map_err(|error| error.to_string())?;
        let bytes = serde_json::to_vec(&self.stored).map_err(|error| error.to_string())?;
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
        let mut settings = ProjectSettings::load(file.clone());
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

        let mut reopened = ProjectSettings::load(file.clone());
        assert!(reopened.preferences().open_mode == OpenMode::ReuseWindow);
        assert_eq!(reopened.startup_project(), Some(project.clone()));
        reopened
            .change(PreferenceChange::OpenMode(OpenMode::NewWindow))
            .unwrap();
        assert_eq!(ProjectSettings::load(file).startup_project(), Some(project));
    }
}
