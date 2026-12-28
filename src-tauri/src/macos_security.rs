use super::*;

fn invalid() -> String {
    desktop_encryption::invalid().message
}

pub(super) fn unseal(key: &Key, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let data = key.open(Purpose::Project, bytes).map_err(|e| e.message)?;
    if !data.starts_with(b"PK\x03\x04") {
        return Err(invalid());
    }
    Ok(data)
}

impl Project {
    pub(super) fn password_save(
        &mut self,
        archive: &[u8],
        password: &Password,
        previous: Option<&Password>,
    ) -> Result<(), String> {
        if let Some(old) = previous {
            self.key()?.verify(old).map_err(|e| e.message)?;
        } else if self.encrypted {
            return Err(CHANGED.into());
        }
        let key = Key::create(password).map_err(|e| e.message)?;
        let sealed = key.seal(Purpose::Project, &[archive]).map_err(|e| e.message)?;
        let require_clean = || match fs::symlink_metadata(self.path.with_extension(RECOVERY)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            _ => Err("请先处理恢复文件，再保存加密画板。".to_string()),
        };
        require_clean()?;
        write_checked(&self.path, &[&sealed], previous.map(|_| self.base), DISK_LIMIT, |stage| {
            let staged = read(stage, DISK_LIMIT)?.ok_or(CHANGED)?;
            if unseal(&key, &staged)? != archive { return Err(invalid()); }
            require_clean()
        })?;
        self.base = digest(&sealed);
        self.stamp = stamp(&self.path);
        self.encrypted = true;
        self.key = Some(Arc::new(key));
        self.automatic = None;
        self.recovery = None;
        Ok(())
    }

    // An authenticated sidecar can rescue a damaged original, but must
    // never authorize binding or replacing that original.
    pub(super) fn unlock(&mut self, password: &Password) -> Result<Value, String> {
        if !self.encrypted || self.key.is_some() { return Err(SWITCHED.into()); }
        let main = verified(&self.path, DISK_LIMIT, self.base)?;
        let sidecar = read(&self.path.with_extension(RECOVERY), RECOVERY_LIMIT);
        let mut info = self.info();
        let original = Key::unlock(password, &main, Purpose::Project)
            .map_err(|e| e.message)
            .and_then(|key| unseal(&key, &main).map(|_| key));
        let (key, has_data) = match original {
            Ok(key) => (key, true),
            Err(error) => {
                let Ok(Some(bytes)) = &sidecar else { return Err(error) };
                (Key::unlock(password, bytes, Purpose::Recovery).map_err(|e| e.message)?, false)
            }
        };
        info["hasData"] = json!(has_data);
        match sidecar {
            Ok(Some(bytes)) => match desktop_encryption::recover(&key, &bytes) {
                Ok((base, record)) => {
                    let copy_only = !has_data || base != Some(self.base) || record.copy_only;
                    let hash = digest(&bytes);
                    if !copy_only { self.recovery = Some(hash); }
                    else { info["warning"] = json!(true); }
                    info["recovery"] = json!({"draft":record.draft, "copyOnly":copy_only, "key":hex(hash)});
                }
                Err(error) if !has_data => return Err(error.message),
                Err(_) => info["warning"] = json!(true),
            },
            Err(_) => info["warning"] = json!(true),
            Ok(None) => {}
        }
        self.recovery_only = !has_data;
        self.key = Some(Arc::new(key));
        Ok(info)
    }
}

pub(super) fn ensure_not_shared(view: &Webview) -> Result<(), String> {
    if view.state::<super::super::macos_share::Shares>().active(view.label()) {
        return Err("请先停止共享，再加密画板。".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn desktop_unlock_project(webview: Webview, file_id: String, password: Password) -> Result<Value, String> {
    super::super::macos::authorize(&webview)?;
    ensure_not_shared(&webview)?;
    run(webview, move |s, _| {
        s.pending.as_mut().filter(|p| p.id == file_id).ok_or(SWITCHED)?.unlock(&password)
    }).await
}

fn secret(frame: &[u8]) -> Result<(Password, &[u8]), String> {
    let length = u32::from_le_bytes(frame.get(..4).ok_or_else(invalid)?.try_into().unwrap()) as usize;
    let (password, bytes) = frame[4..].split_at_checked(length).ok_or_else(invalid)?;
    Ok((std::str::from_utf8(password).map_err(|_| invalid())?.to_owned().into(), bytes))
}

#[tauri::command]
pub async fn desktop_unlock_copy(webview: Webview, request: Request<'_>) -> Result<Response, String> {
    super::super::macos::authorize(&webview)?;
    ensure_not_shared(&webview)?;
    let InvokeBody::Raw(frame) = request.body() else { return Err(invalid()) };
    let (password, bytes) = secret(frame)?;
    if bytes.len() > DISK_LIMIT { return Err(invalid()); }
    let bytes = bytes.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        let key = Key::unlock(&password, &bytes, Purpose::Project).map_err(|e| e.message)?;
        unseal(&key, &bytes).map(Response::new)
    }).await.map_err(message)?
}

// Prepare before opening the panel. A password only authorizes one explicit
// plaintext export. Normal project copies always use the current key.
pub struct Export {
    file_id: Option<String>,
    protected: bool,
    bytes: Vec<u8>,
}

impl Export {
    pub async fn prepare(view: &Webview, request: &Request<'_>) -> Result<Self, String> {
        let InvokeBody::Raw(data) = request.body() else { return Err(invalid()) };
        let bytes = data.to_vec();
        let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default();
        let owner = header("x-mgcanvas-owner").to_owned();
        let format = header("x-mgcanvas-format").to_owned();
        let plain = header("x-mgcanvas-plaintext") == "1";
        let confirmed = header("x-mgcanvas-confirmed") == "1";
        run(view.clone(), move |session, _| {
            let file_id = session.current.as_ref().map(|f| f.id.clone());
            if let Some(file) = session.current.as_ref().filter(|f| f.encrypted) {
                if file.id != owner { return Err(SWITCHED.into()); }
                let key = file.key()?;
                let bytes = match format.as_str() {
                    "mgcanvas" | "mgcanvas-editable" if plain => {
                        let (password, data) = secret(&bytes)?;
                        key.verify(&password).map_err(|e| e.message)?;
                        data.to_vec()
                    }
                    "mgcanvas" if bytes.starts_with(b"PK\x03\x04") => {
                        key.seal(Purpose::Project, &[&bytes]).map_err(|e| e.message)?
                    }
                    "attachment" if !plain && confirmed => bytes,
                    _ => return Err("请先确认导出未加密内容。".into()),
                };
                Ok(Self { file_id, protected: true, bytes })
            } else {
                if !owner.is_empty() || plain { return Err(SWITCHED.into()); }
                Ok(Self { file_id, protected: false, bytes })
            }
        }).await
    }

    pub async fn save(self, view: Webview, path: PathBuf) -> Result<Option<String>, String> {
        run(view, move |session, others| {
            session.check(self.file_id.as_deref())?;
            available(others, &path)?;
            if session.current.iter().chain(&session.pending).any(|f| same_file(&f.path, &path))
                || path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(RECOVERY)) {
                return Err("请为导出文件选择新的文件名。".into());
            }
            if self.protected {
                if path.try_exists().map_err(message)? {
                    return Err("请为导出文件选择新的文件名。".into());
                }
                write(&path, &[&self.bytes], None, DISK_LIMIT)?;
            } else if path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("mgcanvas")) {
                mg_canvas_desktop::project_history::export_board(&path, &self.bytes).map_err(message)?;
            } else {
                let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("保存位置无效。")?).map_err(message)?;
                temp.write_all(&self.bytes).map_err(message)?;
                if path.try_exists().map_err(message)? {
                    if encrypted_path(&path)? {
                        return Err("无法覆盖加密画板。".into());
                    }
                }
                temp.persist(&path).map_err(message)?;
            }
            Ok(path.file_name().map(|s| s.to_string_lossy().into_owned()))
        }).await
    }
}
