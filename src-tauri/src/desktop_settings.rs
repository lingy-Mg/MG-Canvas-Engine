#[cfg(target_os = "macos")]
use crate::macos_login::{Login, Status};
#[cfg(windows)]
use crate::{
    desktop_login::Login,
    file_display::{FileDisplay, FileIcon},
};
#[cfg(windows)]
pub use mg_canvas_desktop::desktop_control::instance_storage;
#[cfg(windows)]
use mg_canvas_desktop::desktop_control::stage_output;
use serde::{Deserialize, Serialize};
use std::{
    borrow::Cow,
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

#[derive(Clone, Copy, Deserialize, PartialEq, Eq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ProjectPreferences {
    #[cfg(windows)]
    #[serde(skip)]
    pub display: FileDisplay,
    pub open_mode: OpenMode,
    pub startup: Startup,
    pub prewarm: bool,
    #[cfg(target_os = "macos")]
    pub thumbnails: bool,
    pub watch_external_changes: bool,
    pub version_history: bool,
}

impl Default for ProjectPreferences {
    fn default() -> Self {
        Self {
            #[cfg(windows)]
            display: FileDisplay::default(),
            open_mode: OpenMode::default(),
            startup: Startup::default(),
            prewarm: false,
            #[cfg(target_os = "macos")]
            thumbnails: false,
            watch_external_changes: true,
            version_history: false,
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "key", content = "value", rename_all = "camelCase")]
pub enum PreferenceChange {
    #[cfg(windows)]
    FileIcon(FileIcon),
    Thumbnails(bool),
    OpenMode(OpenMode),
    Startup(Startup),
    Prewarm(bool),
    StartAtLogin(bool),
    #[cfg(windows)]
    PinStartAtLogin(bool),
    WatchExternalChanges(bool),
    VersionHistory(bool),
}

#[derive(Clone, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct StoredSettings {
    #[serde(flatten)]
    preferences: ProjectPreferences,
    #[serde(skip_serializing_if = "Option::is_none")]
    recovery_directory: Option<PathBuf>,
    last_project: Option<PathBuf>,
    recent_projects: Vec<PathBuf>,
}

const RECENT_PROJECT_LIMIT: usize = 8;

impl StoredSettings {
    fn remember(&mut self, path: &Path) {
        let key = recent_path_key(path);
        self.recent_projects
            .retain(|entry| recent_path_key(entry) != key);
        self.recent_projects.insert(0, path.to_owned());
        self.recent_projects.truncate(RECENT_PROJECT_LIMIT);
    }
}

fn recent_path_key(path: &Path) -> Cow<'_, Path> {
    let Some(text) = path.to_str() else {
        return Cow::Borrowed(path);
    };
    if let Some(tail) = text.strip_prefix(r"\\?\UNC\") {
        return Cow::Owned(PathBuf::from(format!(r"\\{tail}")));
    }
    if let Some(tail) = text.strip_prefix(r"\\?\") {
        let bytes = tail.as_bytes();
        if bytes.get(1..3) == Some(b":\\") {
            return Cow::Borrowed(Path::new(tail));
        }
    }
    Cow::Borrowed(path)
}

#[derive(Default)]
struct SettingsState {
    stored: StoredSettings,
    durable: StoredSettings,
}

#[derive(Default)]
pub struct ProjectSettings {
    file: Option<PathBuf>,
    login: Option<Login>,
    state: Mutex<SettingsState>,
    writes: Mutex<()>,
}

impl ProjectSettings {
    #[cfg(windows)]
    pub fn for_app(directory: Option<PathBuf>) -> Self {
        let mut settings =
            Self::load(instance_storage(directory).map(|dir| dir.join("project-settings.json")));
        settings.login = Login::current().ok();
        let state = settings.state.get_mut().unwrap();
        state.stored.preferences.display = FileDisplay::current();
        state.durable.preferences.display = state.stored.preferences.display;
        settings
    }

    pub(crate) fn load(file: Option<PathBuf>) -> Self {
        let mut stored: StoredSettings = file
            .as_ref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if let Some(last) = stored.last_project.clone() {
            stored.remember(&last);
        }
        Self {
            file,
            login: None,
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

    #[cfg(target_os = "macos")]
    pub fn for_app(file: Option<PathBuf>, home: Option<PathBuf>) -> Self {
        let mut settings = Self::load(file);
        settings.login = home.and_then(Login::current);
        settings
    }

    #[cfg(target_os = "macos")]
    pub fn login_status(&self) -> Status {
        self.login.as_ref().map_or(Status::Unavailable, Login::status)
    }

    fn login(&self) -> Result<&Login, String> {
        self.login
            .as_ref()
            .ok_or_else(|| "无法确定当前程序的启动路径。".into())
    }

    #[cfg(windows)]
    pub fn start_at_login(&self) -> Result<bool, String> {
        if !self.preferences().prewarm {
            return Ok(false);
        }
        self.login()?.registered()
    }

    #[cfg(windows)]
    pub fn pin_start_at_login(&self) -> Result<bool, String> {
        self.login()?.pins_registered()
    }

    fn default_recovery(&self) -> Option<PathBuf> {
        Some(self.file.as_ref()?.parent()?.join("recovery"))
    }

    pub fn recovery_directory(&self) -> Option<PathBuf> {
        self.state
            .lock()
            .unwrap()
            .stored
            .recovery_directory
            .clone()
            .filter(|dir| dir.is_absolute() && dir.ends_with(crate::desktop_storage::CUSTOM_FOLDER))
            .or_else(|| self.default_recovery())
    }

    pub fn custom_recovery(&self) -> bool {
        self.recovery_directory() != self.default_recovery()
    }

    // Only called with a native picker result, under the host's disk lock.
    pub fn set_recovery_directory(&self, parent: Option<PathBuf>) -> Result<bool, String> {
        use crate::desktop_storage::{relocate, CUSTOM_FOLDER};
        let _write = self.writes.lock().unwrap();
        let old = self.recovery_directory().ok_or("找不到应用数据目录。")?;
        let selected = match parent {
            Some(path) => {
                if !path.is_absolute() || !path.is_dir() || path.to_str().is_none() {
                    return Err("请选择可用的本机文件夹。".into());
                }
                Some(if path.ends_with(CUSTOM_FOLDER) {
                    path
                } else {
                    path.join(CUSTOM_FOLDER)
                })
            }
            None => None,
        };
        let next = selected
            .clone()
            .or_else(|| self.default_recovery())
            .ok_or("找不到应用数据目录。")?;
        if next == old {
            return Ok(false);
        }
        let mut candidate = self.state.lock().unwrap().stored.clone();
        candidate.recovery_directory = selected.clone();
        relocate(&old, &next, || self.write(&candidate))?;
        let mut state = self.state.lock().unwrap();
        state.stored.recovery_directory = selected;
        state.durable = candidate;
        Ok(true)
    }

    pub fn startup_project(&self) -> Option<PathBuf> {
        let state = self.state.lock().unwrap();
        match state.stored.preferences.startup {
            Startup::Blank => None,
            Startup::LastProject => state.stored.last_project.clone(),
        }
    }

    pub fn recent_projects(&self) -> Vec<PathBuf> {
        self.state.lock().unwrap().stored.recent_projects.clone()
    }

    pub fn change(&self, change: PreferenceChange) -> Result<bool, String> {
        let _write = self.writes.lock().unwrap();
        let mut candidate = self.state.lock().unwrap().stored.clone();
        let before = candidate.preferences;
        match change {
            PreferenceChange::OpenMode(value) => candidate.preferences.open_mode = value,
            PreferenceChange::Startup(value) => candidate.preferences.startup = value,
            PreferenceChange::Prewarm(value) => candidate.preferences.prewarm = value,
            PreferenceChange::StartAtLogin(value) => {
                if value && !before.prewarm {
                    return Err("请先开启后台预热。".into());
                }
                return self.login()?.set(value);
            }
            #[cfg(windows)]
            PreferenceChange::PinStartAtLogin(value) => return self.login()?.set_pins(value),
            PreferenceChange::WatchExternalChanges(value) => {
                candidate.preferences.watch_external_changes = value
            }
            PreferenceChange::VersionHistory(value) => {
                candidate.preferences.version_history = value
            }
            #[cfg(windows)]
            PreferenceChange::FileIcon(value) => candidate.preferences.display.icon = value,
            #[cfg(target_os = "macos")]
            PreferenceChange::Thumbnails(value) => candidate.preferences.thumbnails = value,
            #[cfg(windows)]
            PreferenceChange::Thumbnails(value) => candidate.preferences.display.thumbnails = value,
        }
        if before == candidate.preferences {
            return Ok(false);
        }
        #[cfg(windows)]
        if before.display != candidate.preferences.display {
            candidate.preferences.display.apply(before.display)?;
            let mut state = self.state.lock().unwrap();
            state.stored.preferences.display = candidate.preferences.display;
            state.durable.preferences.display = candidate.preferences.display;
            return Ok(true);
        }
        // Serialize both switches with settings writes. If saving fails, leave
        // the user's previous login choice intact.
        let removed = before.prewarm
            && !candidate.preferences.prewarm
            && self
                .login
                .as_ref()
                .map(|login| login.set(false))
                .transpose()?
                .unwrap_or(false);
        if let Err(error) = self.write(&candidate) {
            if removed {
                self.login()?.set(true)?;
            }
            return Err(error);
        }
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
        state.stored.remember(path);
        state.stored != state.durable
    }

    #[cfg(target_os = "macos")]
    pub fn renamed(&self, old: &Path, new: &Path) {
        let mut state = self.state.lock().unwrap();
        let stored = &mut state.stored;
        if stored.last_project.as_deref() == Some(old) {
            stored.last_project = Some(new.to_owned());
        }
        if stored.recent_projects.iter().any(|path| path == old) {
            stored.recent_projects.retain(|path| path != new);
            for path in &mut stored.recent_projects {
                if path == old { *path = new.to_owned(); }
            }
        }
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
        #[cfg(windows)]
        stage_output(path, &bytes)
            .map_err(|failure| failure.message)?
            .publish(true)
            .map_err(|error| error.to_string())?;
        #[cfg(target_os = "macos")]
        {
            use std::io::Write;
            let mut temp = tempfile::NamedTempFile::new_in(path.parent().unwrap())
                .map_err(|error| error.to_string())?;
            temp.write_all(&bytes).map_err(|error| error.to_string())?;
            temp.as_file().sync_all().map_err(|error| error.to_string())?;
            temp.persist(path).map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_history_is_opt_in_for_new_and_upgraded_profiles() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("settings.json");
        let load = || ProjectSettings::load(Some(path.clone()));
        assert!(!load().preferences().version_history);
        fs::write(&path, r#"{"watchExternalChanges":false}"#).unwrap();
        assert!(!load().preferences().version_history);
        let change = serde_json::from_str(r#"{"key":"versionHistory","value":true}"#).unwrap();
        assert!(load().change(change).unwrap());
        assert!(load().preferences().version_history);
        assert!(!load().preferences().watch_external_changes);
        load()
            .change(PreferenceChange::VersionHistory(false))
            .unwrap();
        assert!(!load().preferences().version_history);
    }

    #[test]
    fn external_watch_defaults_on_for_new_and_upgraded_profiles_and_remembers_opt_out() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("project-settings.json");
        let load = || ProjectSettings::load(Some(path.clone()));
        assert!(load().preferences().watch_external_changes);
        fs::write(&path, r#"{"openMode":"reuseWindow","prewarm":true}"#).unwrap();
        let settings = load();
        assert!(settings.preferences().watch_external_changes);
        settings
            .change(PreferenceChange::WatchExternalChanges(false))
            .unwrap();
        let reopened = load();
        assert!(!reopened.preferences().watch_external_changes);
        assert!(reopened.preferences().prewarm);
        assert!(reopened.preferences().open_mode == OpenMode::ReuseWindow);
        reopened
            .change(PreferenceChange::WatchExternalChanges(true))
            .unwrap();
        assert!(load().preferences().watch_external_changes);
    }

    #[test]
    fn preferences_persist_independently_of_each_other_and_the_last_path() {
        let directory = tempfile::tempdir().unwrap();
        let file = Some(directory.path().join("project-settings.json"));
        let project = directory.path().join("上次使用的工程.mgcanvas");
        let settings = ProjectSettings::load(file.clone());
        assert!(settings.preferences().open_mode == OpenMode::NewWindow);
        assert!(settings.preferences().startup == Startup::Blank);
        assert!(!settings.preferences().prewarm);
        #[cfg(windows)]
        assert!(!settings.start_at_login().unwrap());
        assert!(settings
            .change(PreferenceChange::StartAtLogin(true))
            .is_err());
        settings.change(PreferenceChange::Prewarm(true)).unwrap();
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
        assert!(reopened.preferences().prewarm);
        reopened.change(PreferenceChange::Prewarm(false)).unwrap();
        assert!(!ProjectSettings::load(file.clone()).preferences().prewarm);
        assert_eq!(reopened.startup_project(), Some(project.clone()));
        reopened
            .change(PreferenceChange::OpenMode(OpenMode::NewWindow))
            .unwrap();
        assert_eq!(ProjectSettings::load(file).startup_project(), Some(project));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn finder_previews_are_opt_in_and_independent_of_prewarm() {
        let directory = tempfile::tempdir().unwrap();
        let path = Some(directory.path().join("工程 偏好.json"));
        let settings = ProjectSettings::load(path.clone());
        assert!(!settings.preferences().thumbnails);
        assert!(settings.change(PreferenceChange::Thumbnails(true)).unwrap());
        assert!(!settings.change(PreferenceChange::Thumbnails(true)).unwrap());
        let reopened = ProjectSettings::load(path);
        assert!(reopened.preferences().thumbnails);
        assert!(!reopened.preferences().prewarm);
    }

    #[test]
    fn recent_projects_migrate_the_last_path_and_keep_eight_unique_entries() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("project-settings.json");
        fs::write(
            &file,
            r#"{"lastProject":"旧工程.mgcanvas","startup":"lastProject"}"#,
        )
        .unwrap();
        let settings = ProjectSettings::load(Some(file.clone()));
        assert_eq!(
            settings.recent_projects(),
            [PathBuf::from("旧工程.mgcanvas")]
        );
        let projects: Vec<_> = (0..9)
            .map(|index| PathBuf::from(format!("{index}.mgcanvas")))
            .collect();
        for path in &projects {
            settings.remember(path);
        }
        settings.remember(&projects[5]);
        assert!(settings.flush().unwrap());
        let reopened = ProjectSettings::load(Some(file));
        let ordered: Vec<_> = [5, 8, 7, 6, 4, 3, 2, 1]
            .map(|index| projects[index].clone())
            .into();
        assert_eq!(reopened.recent_projects(), ordered);
        assert_eq!(reopened.startup_project(), Some(projects[5].clone()));
    }

    #[test]
    fn opening_a_legacy_path_replaces_it_with_the_canonical_recent_path() {
        let settings = ProjectSettings::default();
        for (original, canonical) in [
            (
                r"C:\Boards\旧工程.mgcanvas",
                r"\\?\C:\Boards\旧工程.mgcanvas",
            ),
            (
                r"\\server\Boards\旧工程.mgcanvas",
                r"\\?\UNC\server\Boards\旧工程.mgcanvas",
            ),
        ] {
            settings.remember(Path::new(original));
            settings.remember(Path::new(canonical));
            let paths = settings.recent_projects();
            assert_eq!(paths[0], Path::new(canonical));
            assert!(!paths.contains(&PathBuf::from(original)));
        }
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
