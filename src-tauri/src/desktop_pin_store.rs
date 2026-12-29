//! Per-instance window placements, separate from both project contents and
//! backup files. Only the host supplies canonical, already-bound project paths.
use mg_canvas_desktop::desktop_control::{encrypted_path, instance_storage, stage_output};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
pub struct PinRegion {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinSpec {
    pub id: String,
    pub mode: String,
    #[serde(default = "default_side")]
    pub side: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
    // Physical attachment point, independent of the larger expanded window.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<(i32, i32)>,
    pub region: PinRegion,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub transparent: bool,
    #[serde(default)]
    pub pass_through: bool,
}

fn default_side() -> String {
    "right".into()
}

impl PinSpec {
    pub fn validate(&self) -> Result<(), String> {
        if self.id.len() != 36
            || !self.id.bytes().enumerate().all(|(i, b)| match i {
                8 | 13 | 18 | 23 => b == b'-',
                _ => b.is_ascii_hexdigit(),
            })
            || !matches!(self.mode.as_str(), "top" | "desk" | "edge")
            || !matches!(self.side.as_str(), "left" | "right" | "top" | "bottom")
            || self
                .display
                .as_ref()
                .is_some_and(|id| id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()))
            || (self.collapsed && self.mode != "edge")
        {
            return Err("无法识别固定窗口或固定方式。".into());
        }
        let PinRegion {
            x,
            y,
            width,
            height,
        } = self.region;
        let size = |n| n == 0 || (120..=16384).contains(&n);
        if ![x, y, width, height, x + width, y + height]
            .iter()
            .all(|n| n.is_finite())
            || x + width <= x
            || y + height <= y
            || !size(self.width)
            || !size(self.height)
            || self.x.checked_add(self.width as i32).is_none()
            || self.y.checked_add(self.height as i32).is_none()
        {
            return Err("固定区域或窗口尺寸无效，请重新框选。".into());
        }
        Ok(())
    }
}

type Boards = BTreeMap<PathBuf, Vec<PinSpec>>;

pub struct PinStore {
    file: Option<PathBuf>,
    boards: Mutex<Result<Boards, String>>,
}

fn project_path(path: &Path) -> bool {
    path.is_absolute()
        && path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas"))
}

pub fn restorable(path: &Path) -> bool {
    // Probe on a worker before reserving a window. Recheck the actual file in
    // load_open as an external writer may have replaced it since this probe.
    project_path(path) && path.is_file() && matches!(encrypted_path(path), Ok(false))
}

fn read(file: &Path) -> Result<Boards, String> {
    let bytes = match fs::read(file) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Boards::new()),
        Err(e) => return Err(format!("无法读取桌面固定设置。{e}")),
    };
    let saved: BTreeMap<PathBuf, Vec<serde_json::Value>> = serde_json::from_slice(&bytes)
        .map_err(|e| format!("无法识别桌面固定设置，已保留原文件。{e}"))?;
    let mut ids = HashSet::new();
    let mut boards = Boards::new();
    for (path, entries) in saved {
        if !project_path(&path) {
            continue;
        }
        for pin in entries
            .into_iter()
            .filter_map(|entry| serde_json::from_value::<PinSpec>(entry).ok())
        {
            if pin.validate().is_ok() && ids.insert(pin.id.clone()) {
                boards.entry(path.clone()).or_default().push(pin);
            }
        }
    }
    Ok(boards)
}

impl PinStore {
    pub fn for_app(directory: Option<PathBuf>) -> Self {
        Self::load(instance_storage(directory).map(|dir| dir.join("desktop-pins.json")))
    }

    fn load(file: Option<PathBuf>) -> Self {
        let boards = file
            .as_deref()
            .ok_or_else(|| "找不到桌面固定设置目录。".to_owned())
            .and_then(read);
        Self {
            file,
            boards: Mutex::new(boards),
        }
    }

    pub fn list(&self, path: &Path) -> Vec<PinSpec> {
        self.boards
            .lock()
            .unwrap()
            .as_ref()
            .ok()
            .and_then(|b| b.get(path))
            .cloned()
            .unwrap_or_default()
    }

    pub fn paths(&self) -> Vec<PathBuf> {
        self.boards
            .lock()
            .unwrap()
            .as_ref()
            .map(|b| b.keys().cloned().collect())
            .unwrap_or_default()
    }

    pub fn upsert(&self, path: &Path, pin: PinSpec) -> Result<(), String> {
        if !project_path(path) {
            return Err("请先保存为本机画板。".into());
        }
        pin.validate()?;
        self.update(|boards| {
            if boards
                .iter()
                .any(|(p, pins)| p != path && pins.iter().any(|other| other.id == pin.id))
            {
                return Err("固定窗口属于另一张画板。".into());
            }
            let pins = boards.entry(path.to_owned()).or_default();
            match pins.iter_mut().find(|other| other.id == pin.id) {
                Some(existing) => *existing = pin,
                None => pins.push(pin),
            }
            Ok(())
        })
    }

    pub fn remove(&self, path: &Path, id: &str) -> Result<(), String> {
        self.update(|boards| {
            if let Some(pins) = boards.get_mut(path) {
                pins.retain(|pin| pin.id != id);
                if pins.is_empty() {
                    boards.remove(path);
                }
            }
            Ok(())
        })
    }

    pub fn rename(&self, old: &Path, new: &Path) -> Result<(), String> {
        self.update(|boards| {
            if let Some(pins) = boards.remove(old) {
                boards.insert(new.to_owned(), pins);
            }
            Ok(())
        })
    }

    // Serialize writes from different owners. Publish in-memory state only
    // after the atomic replacement, avoiding a phantom add/remove on failure.
    fn update(&self, edit: impl FnOnce(&mut Boards) -> Result<(), String>) -> Result<(), String> {
        let mut guard = self.boards.lock().unwrap();
        let boards = guard.as_mut().map_err(|error| error.clone())?;
        let mut candidate = boards.clone();
        edit(&mut candidate)?;
        if candidate == *boards {
            return Ok(());
        }
        let file = self.file.as_deref().ok_or("找不到桌面固定设置目录。")?;
        fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
        let bytes = serde_json::to_vec(&candidate).map_err(|e| e.to_string())?;
        stage_output(file, &bytes)
            .map_err(|e| e.message)?
            .publish(true)
            .map_err(|e| e.to_string())?;
        *boards = candidate;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mg_canvas_desktop::desktop_control::ENCRYPTED_MAGIC;

    fn pin(id: u32) -> PinSpec {
        PinSpec {
            id: format!("{id:08x}-2e06-4bb4-94ab-b36022cba23b"),
            mode: "top".to_owned(),
            side: default_side(),
            display: None,
            anchor: None,
            region: PinRegion {
                x: -10.5,
                y: 145.0,
                width: 45.5,
                height: 850.0,
            },
            x: -1550,
            y: 30,
            width: 220,
            height: 345,
            collapsed: false,
            transparent: true,
            pass_through: false,
        }
    }

    #[test]
    fn old_pins_use_right_and_unknown_placement_is_rejected() {
        let mut raw = serde_json::to_value(pin(1)).unwrap();
        raw.as_object_mut().unwrap().remove("side");
        let mut saved: PinSpec = serde_json::from_value(raw).unwrap();
        assert_eq!(saved.side, "right");
        assert_eq!(saved.anchor, None);
        assert!(saved.validate().is_ok());
        saved.side = "center".into();
        assert!(saved.validate().is_err());
        saved.side = "left".into();
        saved.display = Some("unknown".into());
        assert!(saved.validate().is_err());
    }

    #[test]
    fn one_owner_per_path_and_changes_survive_a_cold_restart() {
        let dir = tempfile::tempdir().unwrap();
        let load = || PinStore::load(Some(dir.path().join("pins.json")));
        let a = dir.path().join("清单.mgcanvas");
        let b = dir.path().join("图表.mgcanvas");
        let c = dir.path().join("改名.mgcanvas");
        let store = load();
        store.upsert(&a, pin(1)).unwrap();
        store.upsert(&a, pin(2)).unwrap();
        assert!(store.upsert(&b, pin(1)).is_err());
        let mut updated = pin(2);
        updated.mode = "edge".to_owned();
        updated.side = "bottom".into();
        updated.display = Some("ab".repeat(32));
        updated.anchor = Some((-1200, 1439));
        updated.collapsed = true;
        updated.pass_through = true;
        store.upsert(&a, updated.clone()).unwrap();
        store.upsert(&b, pin(3)).unwrap();
        store.rename(&a, &c).unwrap();
        let store = load();
        assert_eq!(store.paths().len(), 2);
        assert_eq!(store.list(&c), vec![pin(1), updated]);
        assert!(store.list(&a).is_empty());
        store.remove(&b, &pin(1).id).unwrap();
        assert_eq!(store.list(&b), vec![pin(3)]);
        store.remove(&b, &pin(3).id).unwrap();
        assert_eq!(load().paths(), vec![c]);
    }

    #[test]
    fn startup_skips_missing_encrypted_and_non_project_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("图表.mgcanvas");
        assert!(!restorable(&path));
        fs::write(&path, ENCRYPTED_MAGIC).unwrap();
        assert!(!restorable(&path));
        fs::write(&path, b"{}").unwrap();
        assert!(restorable(&path));
        let other = path.with_extension("json");
        fs::write(&other, b"{}").unwrap();
        assert!(!restorable(&other));
    }

    #[test]
    fn invalid_window_state_and_failed_write_never_replace_last_good_state() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("pins.json");
        let board = dir.path().join("图表.mgcanvas");
        let store = PinStore::load(Some(file.clone()));
        for mode in ["top", "desk", "edge"] {
            let mut valid = pin(1);
            valid.mode = mode.to_owned();
            valid.width = 0;
            valid.height = 0;
            valid.validate().unwrap();
        }
        let mut bad = pin(1);
        bad.region.x = f64::INFINITY;
        assert!(bad.validate().is_err());
        bad = pin(1);
        bad.id = "../test".to_owned();
        assert!(bad.validate().is_err());
        bad = pin(1);
        bad.width = 16385;
        assert!(bad.validate().is_err());
        store.upsert(&board, pin(2)).unwrap();
        fs::remove_file(&file).unwrap();
        fs::create_dir(&file).unwrap();
        assert!(store.remove(&board, &pin(2).id).is_err());
        assert_eq!(store.list(&board), vec![pin(2)]);
    }
}
