//! One consent record, polling schedule and transfer for the whole application.
#[cfg(not(windows))]
mod handoff;
mod preferences;
#[cfg(test)]
mod tests;
mod transfer;

#[cfg(windows)]
pub(crate) use preferences::installer_active;
use preferences::{Preferences, Store, CURRENT, KEY};
use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::{fs::File, process::Command};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};
use tempfile::TempPath;
use transfer::Candidate;

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Action {
    Status,
    Notes,
    Prompt,
    Shown,
    Enable,
    Disable,
    Tick,
    Check,
    Cancel,
    Download,
    Review,
    Install,
    Later,
}

#[derive(Deserialize)]
pub(crate) struct Confirmation {
    version: String,
    pub windows: usize,
    #[cfg(windows)]
    pub save: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
enum Phase {
    #[default]
    Idle,
    Checking,
    Available,
    Downloading,
    Verifying,
    Ready,
    Latest,
    Error,
    Preparing,
    Cancelled,
}

#[derive(Serialize)]
pub(crate) struct Snapshot {
    supported: bool,
    #[serde(rename = "testBuild")]
    test_build: bool,
    enabled: bool,
    phase: Phase,
    current: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    later: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
    #[serde(rename = "notesId", skip_serializing_if = "Option::is_none")]
    notes_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notes: Option<transfer::Notes>,
    received: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    prompt: bool,
    updated: bool,
    windows: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dirty: Option<usize>,
    revision: u64,
}

impl Snapshot {
    #[cfg(windows)]
    pub(crate) fn ready(&self) -> bool {
        self.supported && self.phase == Phase::Ready
    }
    #[cfg(any(windows, target_os = "macos"))]
    pub(crate) fn not_claimed(&mut self) {
        self.prompt = false;
        self.updated = false;
    }
}

#[derive(Default)]
struct State {
    claim: Option<String>,
    later: Option<String>,
    store: Option<Store>,
    prefs: Preferences,
    revision: u64,
    phase: Phase,
    error: Option<String>,
    candidate: Option<Candidate>,
    received: u64,
    task: Option<Arc<AtomicBool>>,
    package: Option<Arc<TempPath>>,
    // Consumed only after an orderly, explicitly confirmed exit.
    #[cfg(windows)]
    launch: Option<File>,
    #[cfg(not(windows))]
    initialized: bool,
}

enum Work {
    Check,
    Download(Candidate),
    Prepare(Candidate, Arc<TempPath>),
}

impl State {
    fn complete(&mut self, cancel: &AtomicBool, update: impl FnOnce(&mut Self)) -> bool {
        if cancel.load(Ordering::Acquire) {
            return false;
        }
        update(self);
        self.revision += 1;
        true
    }

    fn reset(&mut self, phase: Phase) {
        if let Some(cancel) = self.task.take() {
            cancel.store(true, Ordering::Release);
        }
        self.phase = phase;
        self.error = None;
        self.received = 0;
        self.candidate = None;
        self.package = None;
    }

    fn persist(&mut self, change: impl FnOnce(&mut Preferences)) -> Result<(), String> {
        let mut prefs = self.prefs.clone();
        change(&mut prefs);
        self.store.as_ref().ok_or("preferences")?.save(&prefs)?;
        self.prefs = prefs;
        Ok(())
    }

    fn prompt(&self) -> bool {
        self.claim.is_none()
            && !self.updated()
            && self.store.as_ref().is_some_and(|s| s.fresh)
            && !self.prefs.prompted
            && !self.prefs.enabled
    }

    fn updated(&self) -> bool {
        self.prefs.installing.as_deref() == Some(CURRENT)
    }

    fn release_claim(&mut self, label: &str) -> bool {
        if self.claim.as_deref() != Some(label) {
            return false;
        }
        self.claim = None;
        self.revision += 1;
        true
    }

    fn snapshot(&self, windows: usize) -> Snapshot {
        Snapshot {
            supported: self.store.is_some(),
            test_build: cfg!(mg_local_test_build),
            current: CURRENT,
            enabled: self.prefs.enabled,
            phase: self.phase,
            error: self.error.clone(),
            windows,
            dirty: None,
            revision: self.revision,
            later: self.later.clone(),
            version: self.candidate.as_ref().map(|c| c.version.clone()),
            size: self.candidate.as_ref().map(|c| c.size),
            notes_id: self.notes().map(|n| n.id.clone()),
            notes: None,
            received: self.received,
            prompt: self.prompt(),
            updated: self.claim.is_none() && self.updated(),
        }
    }

    fn notes(&self) -> Option<&transfer::Notes> {
        self.candidate.as_ref()?.notes.as_deref()
    }

    fn apply(&mut self, action: Action, now: u64) -> Result<Option<Work>, String> {
        if self.store.is_none() || self.phase == Phase::Preparing {
            return Ok(None);
        }
        match action {
            Action::Enable if !self.prefs.enabled => {
                self.persist(|p| {
                    p.enabled = true;
                    p.prompted = true;
                    p.last_attempt = now;
                })?;
                if !self.updated() {
                    self.claim = None;
                }
                if self.phase == Phase::Available {
                    return self.apply(Action::Download, now);
                }
                if self.task.is_some() || self.phase == Phase::Ready {
                    return Ok(None);
                }
            }
            Action::Disable => {
                self.reset(Phase::Idle);
                if !self.updated() {
                    self.claim = None;
                }
                // Stop now even if the preference file has become unwritable.
                self.prefs.enabled = false;
                self.persist(|p| {
                    p.enabled = false;
                    p.prompted = true;
                })?;
                return Ok(None);
            }
            Action::Tick
                if self.task.is_none() && self.phase != Phase::Ready && self.prefs.due(now) =>
            {
                self.persist(|p| p.last_attempt = now)?;
            }
            Action::Check if self.task.is_none() && self.phase != Phase::Ready => {}
            Action::Cancel if self.task.is_some() => {
                let candidate = self.candidate.take();
                self.reset(if candidate.is_some() {
                    Phase::Available
                } else {
                    Phase::Cancelled
                });
                self.candidate = candidate;
                return Ok(None);
            }
            Action::Download if self.phase == Phase::Available => {
                if let Some(c) = self.candidate.clone() {
                    self.phase = Phase::Downloading;
                    return Ok(Some(Work::Download(c)));
                }
                return Ok(None);
            }
            Action::Install if self.phase == Phase::Ready => {
                if let (Some(c), Some(path)) = (self.candidate.clone(), self.package.clone()) {
                    self.later = None;
                    self.phase = Phase::Preparing;
                    self.error = None;
                    return Ok(Some(Work::Prepare(c, path)));
                }
                return Ok(None);
            }
            Action::Later if self.phase == Phase::Ready => {
                self.later = self.candidate.as_ref().map(|c| c.version.clone());
                self.error = None;
                return Ok(None);
            }
            _ => return Ok(None),
        }
        self.reset(Phase::Checking);
        Ok(Some(Work::Check))
    }

    fn fail(&mut self, code: String) {
        if self.phase == Phase::Preparing && code == "busy" {
            self.task = None;
            self.phase = Phase::Ready;
        } else {
            let details = if code == "space" {
                self.candidate.take()
            } else {
                None
            };
            self.reset(Phase::Error);
            self.candidate = details;
        }
        self.error = Some(code);
    }

    // Opening a system installer does not mean the user has completed it.
    // A denied permission can be retried without downloading the package again.
    #[cfg(any(not(windows), test))]
    fn finish_handoff(&mut self, version: String, result: Result<(), String>) {
        self.task = None;
        self.phase = Phase::Ready;
        match result {
            Ok(()) => self.later = Some(version),
            Err(code) => {
                let _ = self.persist(|p| p.installing = None);
                if matches!(code.as_str(), "permission" | "install" | "busy") {
                    self.error = Some(code);
                } else {
                    self.fail(code);
                }
            }
        }
    }

    fn action(
        &mut self,
        action: Action,
        now: u64,
        windows: usize,
        label: &str,
    ) -> (Snapshot, Option<(Work, Arc<AtomicBool>)>) {
        // Transfer progress is broadcast to every workbench. Keep large notes
        // out of that loop, including when a new editor opens mid-download.
        if action == Action::Notes {
            let mut result = self.snapshot(windows);
            result.notes = self.notes().cloned();
            return (result, None);
        }
        if action == Action::Prompt {
            let mut result = self.snapshot(windows);
            if result.prompt || result.updated {
                self.claim = Some(label.to_owned());
                self.revision += 1;
            }
            result.revision = self.revision;
            return (result, None);
        }
        if action == Action::Shown && self.claim.as_deref() == Some(label) {
            // Only the window that mounted the notice can consume it. Closing
            // or reloading before that leaves the next window a chance to show it.
            if self
                .persist(|p| {
                    p.prompted = true;
                    if p.installing.as_deref() == Some(CURRENT) {
                        p.installing = None;
                    }
                })
                .is_ok()
            {
                self.claim = None;
            }
        }
        let work = match self.apply(action, now) {
            Ok(w) => w.map(|work| {
                let cancel = Arc::new(AtomicBool::new(false));
                self.task = Some(cancel.clone());
                (work, cancel)
            }),
            Err(code) => {
                self.fail(code);
                None
            }
        };
        if !matches!(action, Action::Status | Action::Review)
            && (action != Action::Tick || work.is_some() || self.phase == Phase::Error)
        {
            self.revision += 1;
        }
        (self.snapshot(windows), work)
    }
}

#[derive(Clone, Default)]
pub(crate) struct Updates(Arc<Mutex<State>>);

#[cfg(not(windows))]
#[tauri::command]
pub(crate) async fn desktop_software_update(
    webview: tauri::Webview,
    action: Action,
    confirmation: Option<Confirmation>,
) -> Result<Snapshot, String> {
    handoff::request(webview, action, confirmation).await
}

impl Updates {
    #[cfg(windows)]
    pub fn initialize(&self, directory: Option<PathBuf>) {
        if let Some((store, prefs)) = Store::open(directory) {
            transfer::cleanup();
            let mut state = self.0.lock().unwrap();
            state.store = Some(store);
            state.prefs = prefs;
            if state.prefs.installing.is_some() && !state.updated() {
                // A failed or interrupted installer left the old application
                // intact. Never retry an installation on the user's behalf.
                let _ = state.persist(|p| p.installing = None);
                state.fail("install".into());
            }
        }
    }

    pub fn release_prompt(&self, app: &AppHandle, label: &str) {
        let released = self.0.lock().unwrap().release_claim(label);
        if released {
            notify(app);
        }
    }

    pub fn run(
        &self,
        app: &AppHandle,
        action: Action,
        windows: usize,
        label: &str,
        confirmation: Option<Confirmation>,
    ) -> Result<Snapshot, String> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let (result, run) = {
            let mut state = self.0.lock().unwrap();
            if matches!(action, Action::Install | Action::Later)
                && !confirmation.as_ref().is_some_and(|c| {
                    state.phase == Phase::Ready
                        && (action == Action::Later || c.windows == windows)
                        && state
                            .candidate
                            .as_ref()
                            .is_some_and(|target| target.version == c.version)
                })
            {
                return Err("busy".into());
            }
            state.action(action, now, windows, label)
        };
        if run.is_some()
            || !matches!(
                action,
                Action::Status | Action::Notes | Action::Review | Action::Tick | Action::Prompt
            )
        {
            notify(app);
        }
        if let Some((work, cancel)) = run {
            let app = app.clone();
            let updates = self.clone();
            tauri::async_runtime::spawn(async move {
                if let Work::Prepare(candidate, path) = work {
                    updates
                        .prepare(
                            &app,
                            candidate,
                            path,
                            confirmation.expect("checked install"),
                        )
                        .await;
                    return;
                }
                let worker = app.clone();
                let task = cancel.clone();
                let owner = updates.clone();
                let result =
                    tokio::task::spawn_blocking(move || owner.transfer(&worker, &task, work)).await;
                if let Err(code) = result.unwrap_or_else(|_| Err("network".into())) {
                    updates.complete(&app, &cancel, |state| state.fail(code));
                }
            });
        }
        Ok(result)
    }

    fn complete(&self, app: &AppHandle, cancel: &AtomicBool, update: impl FnOnce(&mut State)) {
        let changed = self.0.lock().unwrap().complete(cancel, update);
        if changed {
            notify(app);
        }
    }

    fn transfer(&self, app: &AppHandle, cancel: &AtomicBool, work: Work) -> Result<(), String> {
        let candidate = match work {
            Work::Check => {
                let found = transfer::check(CURRENT, KEY, cancel)?;
                let mut download = None;
                self.complete(app, cancel, |state| {
                    state.candidate = found;
                    if state.candidate.is_some() && state.prefs.enabled {
                        state.phase = Phase::Downloading;
                        download = state.candidate.clone();
                    } else {
                        state.phase = if state.candidate.is_some() {
                            Phase::Available
                        } else {
                            Phase::Latest
                        };
                        state.task = None;
                    }
                });
                let Some(c) = download else { return Ok(()) };
                c
            }
            Work::Download(c) => c,
            Work::Prepare(..) => unreachable!(),
        };
        let path = transfer::download(
            #[cfg(not(windows))]
            self.download_folder()?,
            &candidate,
            KEY,
            cancel,
            |received| {
                self.complete(app, cancel, |state| {
                    state.received = received;
                    if received >= candidate.size {
                        state.phase = Phase::Verifying;
                    }
                });
            },
        )?;
        self.complete(app, cancel, |state| {
            // A cancelled transfer must never replace or delete a later
            // download of the same version, even if both passed verification.
            #[cfg(not(windows))]
            let path = match transfer::promote(path, &candidate.version) {
                Ok(path) => path,
                Err(code) => return state.fail(code),
            };
            state.task = None;
            state.phase = Phase::Ready;
            state.package = Some(Arc::new(path));
        });
        Ok(())
    }

    #[cfg(windows)]
    async fn prepare(
        &self,
        app: &AppHandle,
        candidate: Candidate,
        path: Arc<TempPath>,
        confirmation: Confirmation,
    ) {
        let version = candidate.version.clone();
        let lock = tokio::task::spawn_blocking(move || {
            if !preferences::installed() {
                return Err("install".to_owned());
            }
            transfer::lock_verified(&path, &candidate, KEY)
        })
        .await
        .unwrap_or_else(|_| Err("install".into()));
        let result = match lock {
            Ok(file) => {
                crate::workbench::prepare_update(app, confirmation, || {
                    let mut state = self.0.lock().unwrap();
                    state.persist(|p| p.installing = Some(version))?;
                    state.launch = Some(file);
                    Ok(())
                })
                .await
            }
            Err(code) => Err(code),
        };
        if let Err(code) = result {
            let mut state = self.0.lock().unwrap();
            state.fail(code);
            state.revision += 1;
            drop(state);
            notify(app);
        }
    }

    // The signed NSIS process waits for this process to release the application
    // files. Only its success handler may restart the installed workbench.
    #[cfg(windows)]
    pub fn launch(&self) -> Result<(), String> {
        let mut state = self.0.lock().unwrap();
        let Some(_guard) = state.launch.take() else {
            return Ok(());
        };
        let package = state.package.as_ref().ok_or("更新包已失效。")?;
        let exe: &std::path::Path = package.as_ref().as_ref();
        if !preferences::installed() {
            return Err("当前安装位置已变化，已取消更新。".into());
        }
        Command::new(exe)
            .current_dir(exe.parent().ok_or("更新目录已失效。")?)
            .args(["/UPDATE", "/P", "/R"])
            .spawn()
            .map_err(|_| "启动更新失败，请重新打开图个明白后重试。".to_string())?;
        Ok(())
    }
}

pub(crate) fn notify(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        #[cfg(windows)]
        let workbench = app
            .state::<crate::desktop_windows::Workbenches>()
            .get(&label)
            .is_some();
        #[cfg(not(windows))]
        let workbench = label == "main" || label.starts_with("project-");
        if workbench {
            let _ = window.eval("window.dispatchEvent(new Event('mgcanvas-software-update'))");
        }
    }
}
