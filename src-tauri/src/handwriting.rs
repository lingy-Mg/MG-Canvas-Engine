//! Only these pinned, OFL-licensed subsets may be read by either WebView.
use crate::desktop_control::instance_storage;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

pub struct Font {
    pub name: &'static str,
    pub size: usize,
    digest: &'static str,
    writing: Mutex<()>,
}

impl Font {
    const fn new(name: &'static str, size: usize, digest: &'static str) -> Self {
        Self {
            name,
            size,
            digest,
            writing: Mutex::new(()),
        }
    }

    fn verify(&self, bytes: &[u8]) -> bool {
        bytes.len() == self.size
            && bytes.starts_with(b"wOF2")
            && format!("{:x}", Sha256::digest(bytes)) == self.digest
    }

    fn path(&self, dir: &Path) -> PathBuf {
        dir.join(format!("{}-{}.woff2", self.name, &self.digest[..16]))
    }

    pub fn cached(&self, dir: &Path) -> Option<Vec<u8>> {
        let file = File::open(self.path(dir)).ok()?;
        if file.metadata().ok()?.len() != self.size as u64 {
            return None;
        }
        let mut data = Vec::with_capacity(self.size);
        file.take(self.size as u64 + 1)
            .read_to_end(&mut data)
            .ok()?;
        self.verify(&data).then_some(data)
    }

    pub fn ensure(
        &self,
        dir: &Path,
        fetch: impl FnOnce(&Font) -> io::Result<Vec<u8>>,
    ) -> io::Result<Vec<u8>> {
        // Two windows asking for the same subset share a single transfer.
        let _guard = self.writing.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(bytes) = self.cached(dir) {
            return Ok(bytes);
        }
        let bytes = fetch(self)?;
        if !self.verify(&bytes) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Unexpected font content",
            ));
        }
        std::fs::create_dir_all(dir)?;
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        file.write_all(&bytes)?;
        file.persist(self.path(dir))?;
        Ok(bytes)
    }
}

#[rustfmt::skip]
pub static FONTS: [Font; 6] = [
    Font::new("Brush", 3325368, "418c299ad4f658af1cbda7b81d340e4ce0df56e1565fe1fe032758656d7b01ec"),
    Font::new("Draft", 17276, "abebf11af915bf70610d5fa74987cb59c596fceff1fe64ea54d07db9f89f4e0b"),
    Font::new("Fineline", 2324992, "9b4650c1ccfbc818a1717010f9d11684166702fc1545728eed2c8ff16783063c"),
    Font::new("Journal", 57712, "2017e9621973f136d435c1809edb4180a0d2f5cb57c996b0bc9fed5a9aeddba3"),
    Font::new("Notes", 1727116, "e8cad59163acd7ca142f88f3163d1659f3bcdc1ced47b1e716b428bd02d25b1f"),
    Font::new("Script", 20792, "246032aa472e427a024b9a7ee803a680f97b75a08036cdc8b9922e99dcc3ea0f"),
];

pub fn font(name: &str) -> Option<&'static Font> {
    FONTS.iter().find(|font| font.name == name)
}

pub fn directory(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    instance_storage(app.path().app_cache_dir().ok()).map(|dir| dir.join("handwriting"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn original(font: &Font) -> Vec<u8> {
        std::fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../assets/handwriting")
                .join(format!("{}.woff2", font.name)),
        )
        .unwrap()
    }

    #[test]
    fn pinned_subsets_match_the_offline_editor_and_reject_other_paths() {
        for font in &FONTS {
            assert!(font.verify(&original(font)), "{}", font.name);
        }
        for name in [
            "",
            "../Draft",
            "Brush.woff2",
            "https://example.org",
            "Draft/..",
        ] {
            assert!(font(name).is_none());
        }
    }

    #[test]
    fn simultaneous_requests_share_a_verified_file_and_repair_corruption() {
        let cache = tempfile::tempdir().unwrap();
        let dir = cache.path();
        let font = font("Draft").unwrap();
        let bytes = original(font);
        assert!(font.ensure(dir, |_| Ok(vec![0; font.size])).is_err());
        assert_eq!(dir.read_dir().unwrap().count(), 0);
        let calls = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|s| {
            for _ in 0..4 {
                s.spawn(|| {
                    let data = font
                        .ensure(dir, |_| {
                            calls.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            Ok(bytes.clone())
                        })
                        .unwrap();
                    assert_eq!(data, bytes);
                });
            }
        });
        assert_eq!(calls.into_inner(), 1);
        std::fs::write(font.path(dir), vec![0; font.size]).unwrap();
        assert!(font.cached(dir).is_none());
        assert_eq!(font.ensure(dir, |f| Ok(original(f))).unwrap(), bytes);
        assert_eq!(font.cached(dir).unwrap(), bytes);
        assert_eq!(dir.read_dir().unwrap().count(), 1);
    }
}
