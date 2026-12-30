use super::{
    desktop_project::{ProjectFile, ProjectLocation},
    desktop_project_watch::{CancelWatch, ProjectWatch},
    desktop_queue::Queue,
    desktop_settings::{OpenMode, PreferenceChange, ProjectPreferences, ProjectSettings},
};
use mg_canvas_desktop::desktop_control::Failure;
use serde_json::Value;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock,
    },
};
use tokio::sync::{watch, Notify};

#[derive(Default)]
pub struct ProjectFiles {
    pub protected_import: Option<(String, Arc<Vec<u8>>)>,
    pub current: Option<ProjectFile>,
    pub pending: Option<PendingProject>,
    pub external: Option<(String, Vec<u8>)>,
}

pub struct PendingProject {
    pub file: ProjectFile,
    pub bytes: Option<Vec<u8>>,
    pub recovery: Option<Vec<u8>>,
}

pub struct ProjectUpload {
    pub id: String,
    pub size: usize,
    pub bytes: Vec<u8>,
}

#[derive(Default)]
pub struct ProjectWindow {
    pub board: super::workbench::boards::Registration,
    pub sharing: OnceLock<Box<super::collaboration::Sharing>>,
    pub queue: Queue,
    pub files: tokio::sync::Mutex<ProjectFiles>,
    pub opening: tokio::sync::Mutex<()>,
    pub upload: Mutex<Option<ProjectUpload>>,
    pub close_ready: AtomicBool,
    pub reset_binding: AtomicBool,
    pub markdown_bridge: AtomicBool,
    pub minimized: AtomicBool,
    pub hidden_for_pins: AtomicBool,
    pub blank_start: AtomicBool,
    pub placement_ready: Notify,
}

pub enum OpenOrigin {
    Startup { restore_last: bool },
    Pins { main: bool },
    Picker(String),
    External,
}

pub struct OpeningProject {
    pub location: ProjectLocation,
    pub label: String,
    pub new_window: bool,
    pub restore_last: bool,
    pub pins: bool,
    foreground_joined: AtomicBool,
    result: watch::Sender<Option<Value>>,
}

impl OpeningProject {
    pub async fn result(&self) -> Value {
        let mut receiver = self.result.subscribe();
        // The reservation publishes exactly one result, including when its window closes.
        let result = receiver.wait_for(Option::is_some).await.unwrap();
        result.clone().unwrap()
    }
}

pub enum OpenRoute {
    Focus(String),
    Join(Arc<OpeningProject>),
    Load(Arc<OpeningProject>),
}

struct Workbench {
    label: String,
    state: Arc<ProjectWindow>,
    project: Option<ProjectLocation>,
    draft: Option<String>,
    watch: Option<CancelWatch>,
}

#[derive(Default)]
struct Windows {
    updating: bool,
    // Least to most recently active. A new workbench is inactive until focused.
    workbenches: Vec<Workbench>,
    openings: Vec<Arc<OpeningProject>>,
    settings: Arc<ProjectSettings>,
}

#[derive(Default)]
pub struct Workbenches {
    windows: Mutex<Windows>,
    serial: AtomicU64,
    pub disk_writes: Arc<Mutex<()>>,
    pub settings_changed: Notify,
}

pub fn closed_workbench() -> Failure {
    Failure::new(
        "NO_WINDOW",
        "工作台已关闭。 / The Map It Out workbench is closed.",
    )
}

impl Workbenches {
    pub fn id(&self) -> String {
        self.serial.fetch_add(1, Ordering::Relaxed).to_string()
    }

    pub fn register(&self, label: String) -> bool {
        let workbench = Workbench {
            label,
            state: Arc::default(),
            project: None,
            draft: None,
            watch: None,
        };
        let mut windows = self.windows.lock().unwrap();
        if windows.updating { return false; }
        windows.workbenches.insert(0, workbench);
        true
    }

    pub fn window_count(&self) -> usize {
        self.windows.lock().unwrap().workbenches.len()
    }

    pub fn board_windows(&self) -> Vec<Arc<ProjectWindow>> {
        self.windows.lock().unwrap().workbenches.iter().map(|w| w.state.clone()).collect()
    }

    pub fn updating(&self) -> bool {
        self.windows.lock().unwrap().updating
    }

    pub fn cancel_update(&self) {
        self.windows.lock().unwrap().updating = false;
    }

    pub fn reserve_update(&self) -> Option<Vec<(String, Arc<ProjectWindow>)>> {
        let mut windows = self.windows.lock().unwrap();
        if windows.updating || !windows.openings.is_empty() || windows.workbenches.is_empty()
            || windows.workbenches.iter().any(|w| !w.state.close_ready.load(Ordering::Acquire)
                || w.state.sharing.get().is_some_and(|s| s.active() || s.has_invitation()))
        {
            return None;
        }
        windows.updating = true;
        Some(windows.workbenches.iter().rev()
            .map(|w| (w.label.clone(), w.state.clone())).collect())
    }

    pub fn get(&self, label: &str) -> Option<Arc<ProjectWindow>> {
        self.windows
            .lock()
            .unwrap()
            .workbenches
            .iter()
            .find(|window| window.label == label)
            .map(|window| window.state.clone())
    }

    // The per-window file lock spans disk writes and native save dialogs.
    // Placement only needs the path of the last successful binding.
    pub fn bound_path(&self, state: &Arc<ProjectWindow>) -> Option<PathBuf> {
        let windows = self.windows.lock().unwrap();
        windows.workbenches[windows.owner(state).ok()?]
            .project
            .as_ref()
            .map(|project| project.path.clone())
    }

    pub fn watch_project(&self, state: &Arc<ProjectWindow>) -> Result<ProjectWatch, String> {
        let mut windows = self.windows.lock().unwrap();
        // Serialize registration with cancellation, including late IPC from a
        // window that has not received the new preference yet.
        if !windows.settings.preferences().watch_external_changes {
            return Err("已关闭外部文件变化监听。".into());
        }
        let window = windows
            .workbenches
            .iter_mut()
            .find(|w| Arc::ptr_eq(&w.state, state) && w.project.is_some())
            .ok_or_else(|| closed_workbench().message)?;
        let (watch, cancel) = ProjectWatch::new().map_err(|e| e.to_string())?;
        window.watch = Some(cancel);
        Ok(watch)
    }

    pub fn can_prewarm(&self) -> bool {
        let windows = self.windows.lock().unwrap();
        windows.workbenches.is_empty() && windows.openings.is_empty()
    }

    pub fn active_label(&self) -> Option<String> {
        let windows = self.windows.lock().unwrap();
        windows
            .workbenches
            .iter()
            .rev()
            .find(|w| !w.state.hidden_for_pins.load(Ordering::Acquire))
            .or_else(|| windows.workbenches.last())
            .map(|window| window.label.clone())
    }

    pub fn focus(&self, label: &str) {
        let mut windows = self.windows.lock().unwrap();
        if let Some(index) = windows
            .workbenches
            .iter()
            .position(|window| window.label == label)
        {
            let window = windows.workbenches.remove(index);
            window.state.hidden_for_pins.store(false, Ordering::Release);
            if let Some(project) = &window.project {
                if windows.settings.remember(&project.path) {
                    self.settings_changed.notify_one();
                }
            }
            windows.workbenches.push(window);
        }
    }

    pub fn remove(&self, label: &str) {
        self.windows.lock().unwrap().remove(label);
    }

    pub fn init_settings(&self, settings: ProjectSettings) {
        self.windows.lock().unwrap().settings = Arc::new(settings);
    }

    pub fn startup_project(&self) -> Option<PathBuf> {
        self.windows.lock().unwrap().settings.startup_project()
    }

    pub fn preferences(
        &self,
        update: Option<PreferenceChange>,
    ) -> Result<(ProjectPreferences, bool), String> {
        let settings = self.project_settings();
        let disabling_watch = matches!(update, Some(PreferenceChange::WatchExternalChanges(false)));
        let changed = match update {
            Some(change) => settings.change(change)?,
            None => false,
        };
        let preferences = settings.preferences();
        if disabling_watch && changed && !preferences.watch_external_changes {
            let mut windows = self.windows.lock().unwrap();
            for window in &mut windows.workbenches {
                window.watch = None;
            }
        }
        Ok((preferences, changed))
    }

    pub fn project_settings(&self) -> Arc<ProjectSettings> {
        self.windows.lock().unwrap().settings.clone()
    }

    pub fn route(
        &self,
        location: ProjectLocation,
        origin: OpenOrigin,
    ) -> Result<OpenRoute, Failure> {
        let mut windows = self.windows.lock().unwrap();
        if windows.updating {
            return Err(Failure::new("BUSY", "正在准备软件更新。"));
        }
        if let Some(opening) = windows
            .openings
            .iter()
            .find(|opening| opening.location.same_file(&location))
        {
            if opening.pins
                && matches!(
                    origin,
                    OpenOrigin::External
                        | OpenOrigin::Picker(_)
                        | OpenOrigin::Startup { restore_last: false }
                )
            {
                opening.foreground_joined.store(true, Ordering::Release);
            }
            return Ok(OpenRoute::Join(opening.clone()));
        }
        if let Some(window) = windows.workbenches.iter().find(|window| {
            window
                .project
                .as_ref()
                .is_some_and(|project| project.same_file(&location))
        }) {
            return Ok(OpenRoute::Focus(window.label.clone()));
        }

        let restore_last = matches!(origin, OpenOrigin::Startup { restore_last: true });
        let pins = matches!(origin, OpenOrigin::Pins { .. });
        let reuse = windows.settings.preferences().open_mode == OpenMode::ReuseWindow;
        let target = match origin {
            OpenOrigin::Startup { .. } => Some("main".to_owned()),
            OpenOrigin::Pins { main: true }
                if windows.workbenches.iter().any(|w| {
                    w.label == "main"
                        && w.state.hidden_for_pins.load(Ordering::Acquire)
                        && w.project.is_none()
                }) =>
            {
                Some("main".to_owned())
            }
            OpenOrigin::Picker(label) if reuse => Some(label),
            OpenOrigin::External if reuse => windows
                .workbenches
                .iter()
                .rev()
                .find(|w| !w.state.hidden_for_pins.load(Ordering::Acquire))
                .map(|window| window.label.clone()),
            _ => None,
        };
        let new_window = target.is_none();
        let label = target.unwrap_or_else(|| format!("project-open-{}", self.id()));
        if !new_window
            && !windows
                .workbenches
                .iter()
                .any(|window| window.label == label)
        {
            return Err(closed_workbench());
        }
        let opening = Arc::new(OpeningProject {
            location,
            label,
            new_window,
            restore_last,
            pins,
            foreground_joined: AtomicBool::new(false),
            result: watch::channel(None).0,
        });
        windows.openings.push(opening.clone());
        Ok(OpenRoute::Load(opening))
    }

    pub fn finish_open(&self, opening: &Arc<OpeningProject>, result: Value) {
        self.windows.lock().unwrap().finish_open(opening, result);
    }

    // A recovery choice cannot be answered by unattended login. Either a
    // manual open already joined this load, or release the reservation before
    // another caller can join a load we have decided to skip.
    pub fn skip_unattended_pin(&self, opening: &Arc<OpeningProject>) -> Option<Value> {
        let mut windows = self.windows.lock().unwrap();
        if opening.foreground_joined.load(Ordering::Acquire) {
            return None;
        }
        let result = Failure::new("CANCELLED", "请手动打开画板后恢复桌面固定区域。").result();
        windows.finish_open(opening, result.clone());
        Some(result)
    }

    pub fn check_save(
        &self,
        state: &Arc<ProjectWindow>,
        location: &ProjectLocation,
    ) -> Result<(), Failure> {
        let windows = self.windows.lock().unwrap();
        let label = windows.workbenches[windows.owner(state)?].label.as_str();
        if windows.occupied(Some(label), location) {
            return Err(Failure::new(
                "CONFLICT",
                "这个工程已在另一窗口中打开或正在打开。",
            ));
        }
        if windows
            .openings
            .iter()
            .any(|opening| opening.label == label && opening.location.same_file(location))
        {
            return Err(Failure::new("BUSY", "这个工程正在打开。"));
        }
        Ok(())
    }

    pub fn check_project_export(&self, location: &ProjectLocation) -> Result<(), Failure> {
        if self.windows.lock().unwrap().occupied(None, location) {
            return Err(Failure::new(
                "CONFLICT",
                "此工程正在打开或已在工作台中打开，请选择其他导出位置。",
            ));
        }
        Ok(())
    }

    #[cfg(test)]
    pub fn bind(&self, label: &str, location: Option<ProjectLocation>) -> Result<(), Failure> {
        self.bind_window(&self.get(label).ok_or_else(closed_workbench)?, location)
    }

    pub fn bind_window(
        &self,
        state: &Arc<ProjectWindow>,
        location: Option<ProjectLocation>,
    ) -> Result<(), Failure> {
        let mut windows = self.windows.lock().unwrap();
        let index = windows.owner(state)?;
        let label = windows.workbenches[index].label.as_str();
        if location
            .as_ref()
            .is_some_and(|project| windows.occupied(Some(label), project))
        {
            return Err(Failure::new(
                "CONFLICT",
                "这个工程已在另一窗口中打开或正在打开。",
            ));
        }
        let active = index + 1 == windows.workbenches.len()
            && !state.hidden_for_pins.load(Ordering::Acquire);
        let window = &mut windows.workbenches[index];
        // Saving can rename the same file ID. Dropping the registration also
        // interrupts the old directory wait on reload, unbind and window removal.
        window.watch = None;
        window.project = location.clone();
        if let Some(project) = location.filter(|_| active) {
            if windows.settings.remember(&project.path) {
                self.settings_changed.notify_one();
            }
        }
        Ok(())
    }

    pub fn claim_draft(&self, state: &Arc<ProjectWindow>, key: &str) -> Result<(), String> {
        let mut windows = self.windows.lock().unwrap();
        let index = windows.owner(state).map_err(|error| error.message)?;
        if windows
            .workbenches
            .iter()
            .enumerate()
            .any(|(i, w)| i != index && w.draft.as_deref() == Some(key))
        {
            return Err("这个恢复文件已在另一窗口中打开。".into());
        }
        windows.workbenches[index].draft = Some(key.to_owned());
        Ok(())
    }

    pub fn take_draft(&self, state: &Arc<ProjectWindow>) -> Option<String> {
        let mut windows = self.windows.lock().unwrap();
        let index = windows.owner(state).ok()?;
        windows.workbenches[index].draft.take()
    }

    pub fn claimed_drafts(&self) -> Vec<String> {
        self.windows
            .lock()
            .unwrap()
            .workbenches
            .iter()
            .filter_map(|window| window.draft.clone())
            .collect()
    }
}

impl Windows {
    fn finish_open(&mut self, opening: &Arc<OpeningProject>, result: Value) {
        if let Some(index) = self
            .openings
            .iter()
            .position(|entry| Arc::ptr_eq(entry, opening))
        {
            self.openings.remove(index);
            if opening.new_window && result["ok"] != true {
                self.remove(&opening.label);
            }
            opening.result.send_replace(Some(result));
        }
    }

    // The standby workbench can reuse "main" while a slow save from the
    // previous window is still finishing. Only the original instance owns it.
    fn owner(&self, state: &Arc<ProjectWindow>) -> Result<usize, Failure> {
        self.workbenches
            .iter()
            .position(|w| Arc::ptr_eq(&w.state, state))
            .ok_or_else(closed_workbench)
    }

    fn remove(&mut self, label: &str) {
        self.workbenches.retain(|window| {
            if window.label != label {
                return true;
            }
            if let Some(sharing) = window.state.sharing.get() {
                sharing.reset();
            }
            window.state.board.clear();
            window.state.queue.close();
            false
        });
        self.openings.retain(|opening| {
            if opening.label != label {
                return true;
            }
            opening
                .result
                .send_replace(Some(closed_workbench().result()));
            false
        });
    }

    fn occupied(&self, except: Option<&str>, location: &ProjectLocation) -> bool {
        self.workbenches.iter().any(|window| {
            Some(window.label.as_str()) != except
                && window
                    .project
                    .as_ref()
                    .is_some_and(|project| project.same_file(location))
        }) || self.openings.iter().any(|opening| {
            Some(opening.label.as_str()) != except && opening.location.same_file(location)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_settings::Startup;
    use mg_canvas_desktop::desktop_control::pipe;
    use serde_json::json;
    use std::{fs, path::Path};

    fn file(folder: &Path, name: &str) -> ProjectLocation {
        let path = folder.join(name);
        fs::write(&path, "{}").unwrap();
        ProjectLocation::resolve(path).unwrap()
    }

    fn loading(route: OpenRoute) -> Arc<OpeningProject> {
        let OpenRoute::Load(opening) = route else {
            panic!("Expected a new open reservation")
        };
        opening
    }

    #[test]
    fn update_needs_all_editors_and_blocks_new_projects_until_cancelled() {
        let root = tempfile::tempdir().unwrap();
        let board = file(root.path(), "new.mgcanvas");
        let windows = Workbenches::default();
        assert!(windows.reserve_update().is_none());
        for name in ["main", "pin"] {
            assert!(windows.register(name.into()));
            assert!(windows.reserve_update().is_none());
            windows.get(name).unwrap().close_ready.store(true, Ordering::Release);
        }
        let pin = windows.get("pin").unwrap();
        pin.hidden_for_pins.store(true, Ordering::Release);
        let editors = windows.reserve_update().unwrap();
        assert_eq!(editors.len(), 2);
        assert!(editors.iter().any(|(_, state)| Arc::ptr_eq(&pin, state)));
        assert!(windows.reserve_update().is_none());
        assert!(!windows.register("extra".into()));
        assert!(windows.route(board.clone(), OpenOrigin::External).is_err());
        windows.cancel_update();
        assert!(windows.register("extra".into()));
        windows.get("extra").unwrap().close_ready.store(true, Ordering::Release);
        let opening = loading(windows.route(board, OpenOrigin::External).unwrap());
        assert!(windows.reserve_update().is_none());
        windows.finish_open(&opening, json!({"ok":false}));
        assert_eq!(windows.reserve_update().unwrap().len(), 3);
    }

    #[test]
    fn placement_uses_committed_path_during_a_stalled_save_and_never_reuses_a_label() {
        let root = tempfile::tempdir().unwrap();
        let windows = Workbenches::default();
        windows.register("main".into());
        let state = windows.get("main").unwrap();
        let board = file(root.path(), "one.mgcanvas");
        windows.bind_window(&state, Some(board.clone())).unwrap();
        let _saving = state.files.try_lock().unwrap();
        assert_eq!(windows.bound_path(&state), Some(board.path));
        windows.remove("main");
        windows.register("main".into());
        windows.bind("main", Some(file(root.path(), "two.mgcanvas"))).unwrap();
        assert_eq!(windows.bound_path(&state), None);
    }

    #[test]
    fn a_late_save_cannot_bind_or_release_the_replacement_windows_draft() {
        let root = tempfile::tempdir().unwrap();
        let location = file(root.path(), "late.mgcanvas");
        let windows = Workbenches::default();
        windows.register("main".into());
        let old = windows.get("main").unwrap();
        windows.claim_draft(&old, "first").unwrap();
        windows.remove("main");
        windows.register("main".into());
        let new = windows.get("main").unwrap();
        windows.claim_draft(&new, "second").unwrap();

        assert!(windows.check_save(&old, &location).is_err());
        assert!(windows.bind_window(&old, Some(location.clone())).is_err());
        assert!(windows.claim_draft(&old, "first").is_err());
        assert!(windows.take_draft(&old).is_none());
        assert!(windows.check_project_export(&location).is_ok());
        assert_eq!(windows.claimed_drafts(), vec!["second"]);
        assert_eq!(windows.take_draft(&new).as_deref(), Some("second"));
    }

    #[test]
    fn concurrent_duplicate_open_joins_the_first_load_and_failure_releases_it() {
        let root = tempfile::tempdir().unwrap();
        let a = file(root.path(), "a.mgcanvas");
        let alias = root.path().join("alias.mgcanvas");
        fs::hard_link(&a.path, &alias).unwrap();
        let alias = ProjectLocation::resolve(alias).unwrap();
        let windows = Workbenches::default();
        windows.register("main".into());
        let first = loading(windows.route(a.clone(), OpenOrigin::External).unwrap());
        assert!(first.new_window);
        let OpenRoute::Join(same) = windows
            .route(alias.clone(), OpenOrigin::Picker("main".into()))
            .unwrap()
        else {
            panic!("Duplicate did not join the active load")
        };
        assert!(Arc::ptr_eq(&first, &same));
        assert!(windows
            .check_save(&windows.get("main").unwrap(), &alias)
            .is_err());
        assert!(windows.check_project_export(&alias).is_err());
        windows.register(first.label.clone());
        windows.finish_open(&first, json!({"ok":false,"code":"INVALID"}));
        assert_eq!(
            pipe::runtime().unwrap().block_on(same.result())["code"],
            "INVALID"
        );
        assert!(windows.get(&first.label).is_none());
        assert!(windows.check_project_export(&alias).is_ok());

        let retry = loading(windows.route(a.clone(), OpenOrigin::External).unwrap());
        windows.register(retry.label.clone());
        windows.bind(&retry.label, Some(a.clone())).unwrap();
        windows.finish_open(&retry, json!({"ok":true}));
        assert!(windows.check_project_export(&a).is_err());
        assert!(windows.check_project_export(&alias).is_err());
        assert!(
            matches!(windows.route(alias, OpenOrigin::External).unwrap(), OpenRoute::Focus(label) if label == retry.label)
        );
        windows.remove(&retry.label);
        assert!(matches!(
            windows.route(a, OpenOrigin::External).unwrap(),
            OpenRoute::Load(_)
        ));
    }

    #[test]
    fn reuse_routes_to_picker_or_most_recent_workbench_and_changes_binding_on_success() {
        let root = tempfile::tempdir().unwrap();
        let a = file(root.path(), "a.mgcanvas");
        let b = file(root.path(), "b.mgcanvas");
        let c = file(root.path(), "c.mgcanvas");
        let d = file(root.path(), "d.mgcanvas");
        let windows = Workbenches::default();
        windows.init_settings(ProjectSettings::load(Some(
            root.path().join("settings.json"),
        )));
        windows.register("main".into());
        windows.register("second".into());
        windows
            .preferences(Some(PreferenceChange::OpenMode(OpenMode::ReuseWindow)))
            .unwrap();
        windows
            .preferences(Some(PreferenceChange::Startup(Startup::LastProject)))
            .unwrap();
        windows.bind("main", Some(a.clone())).unwrap();
        windows.bind("second", Some(b.clone())).unwrap();
        windows.focus("main");
        windows.focus("second");
        assert_eq!(windows.startup_project(), Some(b.path.clone()));

        let via_picker = loading(
            windows
                .route(c.clone(), OpenOrigin::Picker("main".into()))
                .unwrap(),
        );
        assert_eq!(via_picker.label, "main");
        windows.finish_open(&via_picker, json!({"ok":false,"code":"CANCELLED"}));
        assert!(
            matches!(windows.route(a, OpenOrigin::External).unwrap(), OpenRoute::Focus(label) if label == "main")
        );
        let via_cli = loading(windows.route(c.clone(), OpenOrigin::External).unwrap());
        assert_eq!(via_cli.label, "second");
        windows.bind("second", Some(c.clone())).unwrap();
        windows.finish_open(&via_cli, json!({"ok":true}));
        assert_eq!(windows.startup_project(), Some(c.path));
        assert!(matches!(
            windows.route(b, OpenOrigin::External).unwrap(),
            OpenRoute::Load(_)
        ));
        let startup = loading(
            windows
                .route(
                    d,
                    OpenOrigin::Startup {
                        restore_last: false,
                    },
                )
                .unwrap(),
        );
        assert_eq!(startup.label, "main");
    }

    #[test]
    fn pin_restore_does_not_replace_the_active_board_or_duplicate_an_owner() {
        let root = tempfile::tempdir().unwrap();
        let a = file(root.path(), "a.mgcanvas");
        let b = file(root.path(), "b.mgcanvas");
        let c = file(root.path(), "c.mgcanvas");
        let windows = Workbenches::default();
        windows.init_settings(ProjectSettings::load(Some(
            root.path().join("settings.json"),
        )));
        windows.register("main".into());
        windows
            .preferences(Some(PreferenceChange::OpenMode(OpenMode::ReuseWindow)))
            .unwrap();
        windows
            .preferences(Some(PreferenceChange::Startup(Startup::LastProject)))
            .unwrap();
        windows.bind("main", Some(a.clone())).unwrap();
        let restore = loading(
            windows
                .route(b.clone(), OpenOrigin::Pins { main: false })
                .unwrap(),
        );
        assert!(restore.pins && restore.new_window);
        assert!(matches!(
            windows.route(b.clone(), OpenOrigin::External).unwrap(),
            OpenRoute::Join(_)
        ));
        windows.register(restore.label.clone());
        windows
            .get(&restore.label)
            .unwrap()
            .hidden_for_pins
            .store(true, Ordering::Release);
        windows.bind(&restore.label, Some(b.clone())).unwrap();
        windows.finish_open(&restore, json!({"ok":true}));
        assert_eq!(windows.startup_project(), Some(a.path));
        windows.focus(&restore.label);
        windows
            .get(&restore.label)
            .unwrap()
            .hidden_for_pins
            .store(true, Ordering::Release);
        assert_eq!(windows.active_label().as_deref(), Some("main"));
        assert!(
            matches!(windows.route(b, OpenOrigin::External).unwrap(), OpenRoute::Focus(label) if label == restore.label)
        );
        windows.remove("main");
        assert_eq!(
            windows.active_label().as_deref(),
            Some(restore.label.as_str())
        );
        let fresh = loading(windows.route(c, OpenOrigin::External).unwrap());
        assert!(fresh.new_window);
        windows.focus(&restore.label);
        assert!(!windows
            .get(&restore.label)
            .unwrap()
            .hidden_for_pins
            .load(Ordering::Acquire));
    }

    #[test]
    fn foreground_join_preserves_a_pin_load_that_needs_user_input() {
        let root = tempfile::tempdir().unwrap();
        let board = file(root.path(), "recovery.mgcanvas");
        for origin in [OpenOrigin::External, OpenOrigin::Picker("main".into())] {
            let windows = Workbenches::default();
            windows.register("main".into());
            let pin = loading(
                windows
                    .route(board.clone(), OpenOrigin::Pins { main: false })
                    .unwrap(),
            );
            windows.register(pin.label.clone());
            let OpenRoute::Join(manual) = windows.route(board.clone(), origin).unwrap() else {
                panic!("The user should join the pending owner");
            };
            assert!(windows.skip_unattended_pin(&pin).is_none());
            assert!(windows.get(&pin.label).is_some());
            windows.bind(&pin.label, Some(board.clone())).unwrap();
            windows.finish_open(&pin, json!({"ok":true}));
            assert_eq!(
                pipe::runtime().unwrap().block_on(manual.result())["ok"],
                true
            );
            assert!(
                matches!(windows.route(board.clone(), OpenOrigin::External).unwrap(),
                OpenRoute::Focus(label) if label == pin.label)
            );
        }
    }

    #[test]
    fn a_second_background_restore_never_prompts_or_swallows_a_later_open() {
        let root = tempfile::tempdir().unwrap();
        let board = file(root.path(), "locked.mgcanvas");
        let windows = Workbenches::default();
        windows.register("main".into());
        let background = || {
            windows
                .route(board.clone(), OpenOrigin::Pins { main: false })
                .unwrap()
        };
        let pin = loading(background());
        windows.register(pin.label.clone());
        assert!(matches!(background(), OpenRoute::Join(_)));
        assert!(matches!(
            windows.route(board.clone(), OpenOrigin::Startup { restore_last: true }).unwrap(),
            OpenRoute::Join(_)
        ));
        let skipped = windows.skip_unattended_pin(&pin).unwrap();
        assert_eq!(skipped["code"], "CANCELLED");
        assert!(windows.get(&pin.label).is_none());
        let manual = loading(windows.route(board.clone(), OpenOrigin::External).unwrap());
        assert!(!manual.pins);
        // Completion from the old worker cannot drop the new reservation.
        windows.finish_open(&pin, skipped);
        assert!(
            matches!(windows.route(board, OpenOrigin::External).unwrap(),
            OpenRoute::Join(other) if Arc::ptr_eq(&manual, &other))
        );
    }

    #[test]
    fn pin_login_can_claim_only_a_hidden_unbound_main() {
        let root = tempfile::tempdir().unwrap();
        let windows = Workbenches::default();
        windows.register("main".into());
        windows
            .get("main")
            .unwrap()
            .hidden_for_pins
            .store(true, Ordering::Release);
        let board = file(root.path(), "owner.mgcanvas");
        let first = loading(
            windows
                .route(board.clone(), OpenOrigin::Pins { main: true })
                .unwrap(),
        );
        assert!(first.pins && !first.new_window);
        assert_eq!(first.label, "main");
        windows.bind("main", Some(board)).unwrap();
        windows.finish_open(&first, json!({"ok":true}));
        assert!(windows.project_settings().recent_projects().is_empty());
        let other = file(root.path(), "other.mgcanvas");
        let second = loading(
            windows
                .route(other, OpenOrigin::Pins { main: true })
                .unwrap(),
        );
        assert!(second.new_window && second.label != "main");
    }

    #[test]
    fn final_flush_persists_the_latest_active_binding_after_windows_are_removed() {
        let root = tempfile::tempdir().unwrap();
        let settings_file = root.path().join("settings.json");
        let a = file(root.path(), "a.mgcanvas");
        let b = file(root.path(), "b.mgcanvas");
        let c = file(root.path(), "c.mgcanvas");
        let windows = Workbenches::default();
        windows.init_settings(ProjectSettings::load(Some(settings_file.clone())));
        windows.register("main".into());
        windows.register("second".into());
        windows.bind("main", Some(a.clone())).unwrap();
        windows
            .preferences(Some(PreferenceChange::Startup(Startup::LastProject)))
            .unwrap();
        let settings = windows.project_settings();

        windows.focus("second");
        windows.bind("second", Some(b.clone())).unwrap();
        windows.bind("main", Some(c.clone())).unwrap();
        assert_eq!(windows.startup_project(), Some(b.path));
        windows.focus("main");
        windows.remove("second");
        windows.remove("main");
        assert_eq!(
            ProjectSettings::load(Some(settings_file.clone())).startup_project(),
            Some(a.path)
        );
        assert!(settings.flush().unwrap());
        assert_eq!(
            ProjectSettings::load(Some(settings_file)).startup_project(),
            Some(c.path)
        );
        assert!(!settings.flush().unwrap());
    }
}
