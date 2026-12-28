//! Encrypted Windows file bindings. The only buffers passed to disk are sealed.
//! The normal journal can still describe a checkpoint in RAM, never a plaintext tail.
use super::*;

pub(super) struct Locked {
    main: Option<Vec<u8>>,
    sidecar: Option<Vec<u8>>,
}

fn recovery_bytes(
    key: &Key,
    base: Option<Revision>,
    archive: Arc<Vec<u8>>,
    draft: Option<&Value>,
) -> Result<(Vec<u8>, Journal), Failure> {
    let (header, hash, journal) = Journal::start(base, archive.clone(), draft)?;
    let bytes = key.seal(Purpose::Recovery, &[&header, &archive, &hash])?;
    Ok((bytes, journal))
}

fn recover(key: &Key, data: &[u8]) -> Result<(Option<Revision>, Recovery), Failure> {
    let bytes = key.open(Purpose::Recovery, data)?;
    decode_recovery(&bytes)
        .filter(|(_, r)| r.contents.starts_with(b"PK\x03\x04"))
        .ok_or_else(desktop_encryption::invalid)
}

pub(super) fn read_private_draft(bytes: &[u8], password: &Password) -> Result<Recovery, Failure> {
    let key = Key::unlock(password, bytes, Purpose::Recovery)?;
    let (_, mut recovery) = recover(&key, bytes)?;
    recovery.copy_only = true;
    Ok(recovery)
}

impl ProjectFile {
    pub(super) fn locked_version(id: String, path: PathBuf, bytes: Vec<u8>) -> Self {
        let mut file = Self::new(id, path);
        file.locked = Some(Arc::new(Locked {
            main: Some(bytes),
            sidecar: None,
        }));
        file
    }

    pub(super) fn truncated_main(&self) -> bool {
        self.locked.as_deref().is_some_and(|locked| {
            locked.sidecar.is_none()
                && locked
                    .main
                    .as_deref()
                    .is_some_and(desktop_encryption::damaged_project_header)
        })
    }

    pub fn encrypted(&self) -> bool {
        self.key.is_some() || self.locked.is_some()
    }

    pub(super) fn disk_limit(&self) -> usize {
        if self.encrypted() {
            DISK_LIMIT
        } else {
            PROJECT_LIMIT
        }
    }

    fn key(&self) -> Result<&Key, Failure> {
        self.key.as_deref().ok_or_else(desktop_encryption::invalid)
    }

    pub fn verify_password(&self, password: &Password) -> Result<(), Failure> {
        self.key()?.verify(password)
    }

    pub(super) fn open_locked(id: String, path: PathBuf) -> Result<Self, Failure> {
        let mut file = Self::new(id, path);
        let mut main = None;
        if let Some((data, version)) = read_file(&file.path, DISK_LIMIT)? {
            file.revision = Some(version);
            if data.starts_with(ENCRYPTED_MAGIC) {
                main = Some(data);
            }
        }
        let sidecar = match read_file(&file.path.with_extension(RECOVERY_EXT), RECOVERY_LIMIT) {
            Ok(Some((data, version))) if data.starts_with(ENCRYPTED_MAGIC) => {
                file.recovery = Some(version);
                Some(data)
            }
            Ok(None) => None,
            _ => {
                file.unreadable_recovery = true;
                None
            }
        };
        if main.is_none() && sidecar.is_none() {
            return Err(desktop_encryption::invalid());
        }
        file.locked = Some(Arc::new(Locked { main, sidecar }));
        Ok(file)
    }

    // Authenticate independently. A different password on a stale recovery must
    // neither lock the user out of the main file nor authorize overwriting it.
    pub fn unlock(
        &mut self,
        password: &Password,
    ) -> Result<(Option<Vec<u8>>, Option<Recovery>, bool), Failure> {
        let locked = self
            .locked
            .as_ref()
            .ok_or_else(desktop_encryption::invalid)?;
        let original = locked
            .main
            .as_deref()
            .map(|data| {
                let key = Key::unlock(password, data, Purpose::Project)?;
                let clear = key.open(Purpose::Project, data)?;
                if !clear.starts_with(b"PK\x03\x04") {
                    return Err(desktop_encryption::invalid());
                }
                Ok((key, clear))
            })
            .transpose();
        let (key, main) = match original {
            Ok(Some((key, bytes))) => (key, Some(bytes)),
            result => {
                let Some(data) = locked.sidecar.as_deref() else {
                    return Err(result.err().unwrap_or_else(desktop_encryption::invalid));
                };
                (Key::unlock(password, data, Purpose::Recovery)?, None)
            }
        };
        let mut recovery = None;
        if let Some(data) = locked.sidecar.as_deref() {
            match recover(&key, data) {
                Ok((base, mut record)) => {
                    record.copy_only = main.is_none() || base != self.revision.map(|v| v.hash);
                    if record.copy_only {
                        self.unreadable_recovery = true;
                    }
                    recovery = Some(record);
                }
                Err(error) if main.is_none() => return Err(error),
                Err(_) => self.unreadable_recovery = true,
            }
        }
        self.key = Some(Arc::new(key));
        self.locked = None;
        let (main, recovery) = opening_versions(&self.path, main, recovery);
        Ok((main, recovery, self.unreadable_recovery))
    }

    pub fn seal_project(&self, archive: &[u8]) -> Result<Vec<u8>, Failure> {
        self.key()?.seal(Purpose::Project, &[archive])
    }

    // New files are always create-only. Password changes publish one verified
    // replacement, and cannot leave an old-password checkpoint alongside it.
    pub fn save_with_password(
        &mut self,
        archive: &[u8],
        password: &Password,
        previous: Option<&Password>,
    ) -> Result<(), Failure> {
        if !archive.starts_with(b"PK\x03\x04") {
            return Err(desktop_encryption::invalid());
        }
        if let Some(old) = previous {
            self.verify_password(old)?;
        } else if self.revision.is_some() || self.encrypted() {
            return Err(Failure::new("CONFLICT", "请为加密副本选择新的文件名。"));
        }
        let key = Arc::new(Key::create(password)?);
        let sealed = key.seal(Purpose::Project, &[archive])?;
        let _lock = lock_project(&self.path)?;
        require_no_recovery(&self.path)?;
        let temp = stage_output(&self.path, &sealed)?;
        let staged = fs::read(temp.path()).map_err(Failure::io)?;
        if key.open(Purpose::Project, &staged)? != archive {
            return Err(desktop_encryption::invalid());
        }
        let hash = digest(&sealed);
        let history =
            backup_before_replace(&self.path, self.revision, DISK_LIMIT, hash, &[&sealed])?;
        require_no_recovery(&self.path)?;
        let file = publish_replacement(temp, self.revision.is_some())?;
        history.published();
        self.revision = Some(FileVersion::new(&file, hash));
        self.key = Some(key);
        self.tail = None;
        self.journal = None;
        self.recovery = None;
        self.observed = None;
        self.automatic_name = None;
        Ok(())
    }

    pub(super) fn protected_checkpoint(
        &mut self,
        archive: Arc<Vec<u8>>,
        draft: Option<&Value>,
    ) -> Result<(), Failure> {
        let (bytes, journal) =
            recovery_bytes(self.key()?, self.revision.map(|v| v.hash), archive, draft)?;
        let path = self.path.with_extension(RECOVERY_EXT);
        self.recovery = Some(replace(
            &path,
            &[&bytes],
            self.recovery,
            RECOVERY_LIMIT,
            digest(&bytes),
        )?);
        self.journal = Some(journal);
        Ok(())
    }

    pub fn save_private_draft(
        &self,
        path: &Path,
        archive: Arc<Vec<u8>>,
        draft: Option<&Value>,
    ) -> Result<(), Failure> {
        let (bytes, _) = recovery_bytes(self.key()?, None, archive, draft)?;
        fs::create_dir_all(path.parent().unwrap()).map_err(Failure::io)?;
        let _lock = lock_project(path)?;
        let expected = disk_version(path, RECOVERY_LIMIT)?;
        replace(path, &[&bytes], expected, RECOVERY_LIMIT, digest(&bytes))?;
        Ok(())
    }

    pub(super) fn publish_protected(&mut self, archive: &[u8]) -> Result<(), Failure> {
        let sealed = self.seal_project(archive)?;
        let path = self.path.with_extension(RECOVERY_EXT);
        let sidecar = verified_file(&path, self.recovery, RECOVERY_LIMIT)?;
        let version = replace(
            &self.path,
            &[&sealed],
            self.revision,
            DISK_LIMIT,
            digest(&sealed),
        )?;
        drop(sidecar);
        self.finish_publication(version);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending(path: &Path) -> ProjectFile {
        let (file, bytes, recovery) =
            ProjectFile::open_bytes("new".into(), path.to_owned()).unwrap();
        assert!(file.encrypted() && !file.can_save_tail());
        assert!(bytes.is_none() && recovery.is_none());
        file
    }
    const ONE: &[u8] = b"PK\x03\x04private-attachment-v1";
    const TWO: &[u8] = b"PK\x03\x04private-attachment-v2";
    fn password() -> Password {
        "sample board password 123".to_owned().into()
    }
    fn changed() -> Password {
        "new board password 456".to_owned().into()
    }

    #[test]
    fn encrypted_checkpoint_draft_fallback_and_missing_original() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("测试.mgcanvas");
        let mut file = ProjectFile::new("1".into(), path.clone());
        file.save_with_password(ONE, &password(), None).unwrap();
        assert!(ProjectFile::selected("other".into(), path.clone()).is_err());
        assert!(mg_canvas_desktop::desktop_control::read_project_bytes(&path).is_err());
        let draft = serde_json::json!({"text":"not-for-export"});
        let fallback = dir.path().join("draft-other.mgcanvas-recovery");
        file.checkpoint_archive(Some(Arc::new(TWO.to_vec())), Some(&draft))
            .unwrap();
        assert!(file.checkpoint_revision().is_none());
        file.save_private_draft(&fallback, Arc::new(TWO.to_vec()), Some(&draft))
            .unwrap();
        for p in [&path, &path.with_extension(RECOVERY_EXT), &fallback] {
            let raw = fs::read(p).unwrap();
            assert!(raw.starts_with(ENCRYPTED_MAGIC));
            assert!(!String::from_utf8_lossy(&raw).contains("private-attachment"));
            assert!(!String::from_utf8_lossy(&raw).contains("not-for-export"));
        }
        assert!(read_draft(&fallback).is_err());
        assert_eq!(
            read_draft_with_password(&fallback, Some(&password()))
                .unwrap()
                .draft,
            Some(draft.clone())
        );
        let mut reopened = pending(&path);
        let (main, side, warning) = reopened.unlock(&password()).unwrap();
        assert!(!warning);
        assert_eq!(main.unwrap(), ONE);
        let side = side.unwrap();
        assert_eq!(side.contents, TWO);
        assert_eq!(side.draft, Some(draft.clone()));
        assert!(!side.copy_only);
        let raw = fs::read(path.with_extension(RECOVERY_EXT)).unwrap();
        reopened
            .checkpoint_archive(Some(Arc::new(ONE.to_vec())), None)
            .unwrap();
        let saved = fs::read_dir(path.with_extension("mgcanvas-history"))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|file| file.extension().is_some_and(|ext| ext == RECOVERY_EXT))
            .unwrap();
        assert_eq!(fs::read(&saved).unwrap(), raw);
        assert!(raw.starts_with(ENCRYPTED_MAGIC));
        let (original, recovered, _) = pending(&project_path(saved)).unlock(&password()).unwrap();
        assert!(original.is_none());
        let recovered = recovered.unwrap();
        assert!(recovered.copy_only);
        assert_eq!(recovered.contents, TWO);
        assert_eq!(recovered.draft, Some(draft));
        fs::remove_file(&path).unwrap();
        let (main, side, _) = pending(&path).unlock(&password()).unwrap();
        assert!(main.is_none() && side.unwrap().copy_only);
    }

    #[test]
    fn encrypted_atomic_publish_and_password_rotation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.mgcanvas");
        let mut file = ProjectFile::new("1".into(), path.clone());
        file.save_with_password(ONE, &password(), None).unwrap();
        let first = fs::read(&path).unwrap();
        assert!(pending(&path).unlock(&changed()).is_err());
        file.save_archive(Arc::new(ONE.to_vec())).unwrap();
        assert_ne!(fs::read(&path).unwrap(), first);
        file.checkpoint_archive(Some(Arc::new(TWO.to_vec())), None)
            .unwrap();
        assert!(file.save_checkpoint("stale").is_err());
        file.save_checkpoint(&file.checkpoint_revision().unwrap())
            .unwrap();
        assert!(!path.with_extension(RECOVERY_EXT).exists());
        assert!(!path.with_extension("mgcanvas-tail").exists());
        let original = fs::read(&path).unwrap();
        assert!(file
            .save_with_password(TWO, &changed(), Some(&changed()))
            .is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
        file.save_with_password(TWO, &changed(), Some(&password()))
            .unwrap();
        let history: Vec<_> = fs::read_dir(path.with_extension("mgcanvas-history"))
            .unwrap()
            .map(|entry| fs::read(entry.unwrap().path()).unwrap())
            .collect();
        assert_eq!(history.len(), 4);
        assert!(history.contains(&first));
        assert!(history.contains(&fs::read(&path).unwrap()));
        assert!(history.contains(&original));
        assert!(history
            .iter()
            .all(|bytes| bytes.starts_with(ENCRYPTED_MAGIC)));
        let old = fs::read_dir(path.with_extension("mgcanvas-history"))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| fs::read(path).unwrap() == first)
            .unwrap();
        let (original, copy, _) = pending(&old).unlock(&password()).unwrap();
        assert!(original.is_none());
        let copy = copy.unwrap();
        assert!(copy.copy_only);
        assert_eq!(copy.contents, ONE);
        let mut other = pending(&path);
        assert!(other.unlock(&password()).is_err());
        assert_eq!(other.unlock(&changed()).unwrap().0.unwrap(), TWO);
        fs::write(&path, ONE).unwrap();
        assert!(matches!(
            other.probe_external(true, None).unwrap(),
            ProjectUpdate::Invalid { .. }
        ));
        assert!(other.save_archive(Arc::new(TWO.to_vec())).is_err());
        assert_eq!(fs::read(&path).unwrap(), ONE);
    }
}
