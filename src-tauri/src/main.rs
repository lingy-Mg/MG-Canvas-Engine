#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
mod desktop_mindmap;
#[cfg(windows)]
mod desktop_project;
#[cfg(windows)]
mod desktop_queue;
mod workbench_menu;

#[cfg(windows)]
mod workbench {
    use super::desktop_mindmap::{read_mindmap_file, save_mindmap_export, MindMapFormat};
    use super::desktop_project::{
        choose_path, draft_path, list_drafts, project_path, read_draft, read_import, save_draft,
        unused_desktop_project, ProjectDialog, ProjectFile,
    };
    use super::desktop_queue::{Job, Queue};
    use super::workbench_menu::{self, workbench_page};
    use mg_canvas_desktop::desktop_control::{pipe, Failure, Request, PROJECT_LIMIT};
    use serde::{Deserialize, Serialize};
    use serde_json::{json, Value};
    use std::{
        collections::HashMap,
        fs, io,
        path::PathBuf,
        sync::{
            atomic::{AtomicBool, AtomicU64, Ordering},
            Arc, Mutex,
        },
        time::Duration,
    };
    use tauri::{
        ipc::{InvokeBody, Request as InvokeRequest, Response},
        AppHandle, Manager, Webview, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    };
    use tokio::{
        io::AsyncReadExt, net::windows::named_pipe::NamedPipeServer, task::JoinSet, time::timeout,
    };
    use windows_sys::Win32::{
        Foundation::ERROR_ACCESS_DENIED,
        UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR},
    };

    #[derive(Default)]
    struct ProjectFiles {
        current: Option<ProjectFile>,
        pending: Option<ProjectFile>,
    }

    #[derive(Default)]
    struct ProjectWindow {
        queue: Queue,
        files: tokio::sync::Mutex<ProjectFiles>,
        opening: tokio::sync::Mutex<()>,
        close_ready: AtomicBool,
        reset_binding: AtomicBool,
    }

    #[derive(Default)]
    struct Workbenches {
        // Order is least to most recently focused. Requests keep the window chosen at dispatch.
        windows: Mutex<Vec<(String, Arc<ProjectWindow>)>>,
        serial: AtomicU64,
        disk_writes: Arc<Mutex<()>>,
        drafts: Mutex<HashMap<String, String>>,
    }

    impl Workbenches {
        fn id(&self) -> String {
            self.serial.fetch_add(1, Ordering::Relaxed).to_string()
        }

        fn register(&self, label: String) {
            self.windows
                .lock()
                .unwrap()
                .insert(0, (label, Arc::new(ProjectWindow::default())));
        }

        fn get(&self, label: &str) -> Option<Arc<ProjectWindow>> {
            self.windows
                .lock()
                .unwrap()
                .iter()
                .find(|(key, _)| key == label)
                .map(|(_, state)| state.clone())
        }

        fn focus(&self, label: &str) {
            let mut windows = self.windows.lock().unwrap();
            if let Some(index) = windows.iter().position(|(key, _)| key == label) {
                let window = windows.remove(index);
                windows.push(window);
            }
        }

        fn remove(&self, label: &str) {
            self.windows.lock().unwrap().retain(|(key, _)| key != label);
            self.drafts.lock().unwrap().remove(label);
        }

        fn active(&self, app: &AppHandle) -> Option<(WebviewWindow, Arc<ProjectWindow>)> {
            self.windows
                .lock()
                .unwrap()
                .iter()
                .rev()
                .find_map(|(label, state)| {
                    app.get_webview_window(label)
                        .map(|window| (window, state.clone()))
                })
        }

        fn claim_draft(&self, label: &str, key: &str) -> Result<(), String> {
            let mut drafts = self.drafts.lock().unwrap();
            if drafts.iter().any(|(owner, id)| owner != label && id == key) {
                return Err("这个恢复文件已在另一窗口中打开。".into());
            }
            drafts.insert(label.to_owned(), key.to_owned());
            Ok(())
        }
    }

    fn drafts_directory(webview: &Webview) -> Result<PathBuf, String> {
        webview
            .path()
            .app_local_data_dir()
            .map(|path| path.join("recovery"))
            .map_err(|e| e.to_string())
    }

    fn release_draft(webview: &Webview, remove: bool) {
        let key = webview
            .state::<Workbenches>()
            .drafts
            .lock()
            .unwrap()
            .remove(webview.label());
        if let Some(key) = key.filter(|_| remove) {
            if let Ok(path) = drafts_directory(webview)
                .and_then(|dir| draft_path(&dir, &key).map_err(|failure| failure.message))
            {
                let _ = fs::remove_file(path);
            }
        }
    }

    fn current_file(files: &ProjectFiles, id: Option<&str>) -> Result<Option<ProjectFile>, String> {
        if files.current.as_ref().map(|file| file.id.as_str()) != id {
            return Err("当前工程已切换，请重试。".into());
        }
        Ok(files.current.clone())
    }

    fn authorize(webview: &Webview) -> Result<Arc<ProjectWindow>, String> {
        if webview.url().is_ok_and(|url| workbench_page(&url)) {
            if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                return Ok(state);
            }
        }
        Err("This command is restricted to the local MG Canvas workbench".into())
    }

    #[tauri::command]
    async fn desktop_next(webview: Webview) -> Result<Option<Job>, String> {
        let state = authorize(&webview)?;
        if state.reset_binding.swap(false, Ordering::AcqRel) {
            state.files.lock().await.current = None;
            release_draft(&webview, false);
        }
        state.close_ready.store(true, Ordering::Relaxed);
        Ok(state.queue.next().await)
    }

    #[tauri::command]
    async fn desktop_complete(webview: Webview, id: String, result: Value) -> Result<(), String> {
        authorize(&webview)?
            .queue
            .complete(&id, result)
            .map_err(str::to_owned)
    }

    #[tauri::command]
    async fn desktop_new_project(webview: Webview, app: AppHandle) -> Result<(), String> {
        authorize(&webview)?;
        create_project_window(&app)
    }

    fn create_project_window(app: &AppHandle) -> Result<(), String> {
        let workbenches = app.state::<Workbenches>();
        let mut config = app.config().app.windows[0].clone();
        config.label = format!("project-{}", workbenches.id());
        let label = config.label.clone();
        workbenches.register(label.clone());
        if let Err(error) = WebviewWindowBuilder::from_config(app, &config)
            .and_then(|builder| builder.on_navigation(workbench_page).build())
        {
            workbenches.remove(&label);
            return Err(error.to_string());
        }
        Ok(())
    }

    #[tauri::command]
    async fn desktop_close_project(webview: Webview) -> Result<(), String> {
        authorize(&webview)?;
        release_draft(&webview, true);
        webview
            .window()
            .destroy()
            .map_err(|error| error.to_string())
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SavedProject {
        file_id: String,
        file_name: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    enum SaveMode {
        Current,
        Choose,
        Desktop,
    }

    fn workbench_file_name(suggested_name: &str, extension: &str) -> String {
        let name: String = suggested_name
            .chars()
            .take(120)
            .map(|c| {
                if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        let mut stem = name.trim_matches([' ', '.']);
        let first = stem
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_uppercase();
        if matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (first.starts_with("COM") || first.starts_with("LPT"))
                && matches!(
                    first.get(3..),
                    Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")
                )
        {
            stem = "未命名";
        }
        format!(
            "{}.{extension}",
            if stem.is_empty() { "未命名" } else { stem }
        )
    }

    #[tauri::command]
    async fn desktop_save_project(
        webview: Webview,
        encoded: String,
        file_id: Option<String>,
        suggested_name: String,
        mode: SaveMode,
    ) -> Result<Option<SavedProject>, String> {
        let state = authorize(&webview)?;
        if encoded.len() > PROJECT_LIMIT {
            return Err("工程文件超过 72 MiB。".into());
        }
        let workbenches = webview.state::<Workbenches>();
        let mut files = state.files.lock().await;
        let existing = current_file(&files, file_id.as_deref())?;
        let keep_binding = matches!(mode, SaveMode::Current);
        let suggested = workbench_file_name(&suggested_name, "mgcanvas");
        let selected = match mode {
            SaveMode::Current => None,
            SaveMode::Choose => {
                let Some(path) = choose_path(
                    webview.window(),
                    ProjectDialog::Save(suggested.clone()),
                    None,
                )
                .await?
                else {
                    return Ok(None);
                };
                Some((path, false))
            }
            SaveMode::Desktop => Some((
                webview
                    .path()
                    .desktop_dir()
                    .map_err(|error| error.to_string())?,
                true,
            )),
        };
        let writes = workbenches.disk_writes.clone();
        let id = workbenches.id();
        let (file, result) = tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            let mut file = match selected {
                Some((directory, true)) => {
                    ProjectFile::new(id, unused_desktop_project(&directory, &suggested)?)
                }
                Some((path, false)) if existing.as_ref().is_some_and(|file| file.path == path) => {
                    existing.unwrap()
                }
                Some((path, false)) => ProjectFile::selected(id, path)?,
                None => {
                    existing.ok_or_else(|| Failure::new("INVALID", "工程尚未选择保存位置。"))?
                }
            };
            let result = file.save(&encoded);
            Ok::<_, Failure>((file, result))
        })
        .await
        .map_err(|error| error.to_string())?
        .map_err(|failure| failure.message)?;
        if keep_binding || result.is_ok() {
            files.current = Some(file.clone());
        }
        result.map_err(|failure| failure.message)?;
        release_draft(&webview, true);
        Ok(Some(SavedProject {
            file_id: file.id.clone(),
            file_name: file
                .path
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned(),
        }))
    }

    #[tauri::command]
    async fn desktop_checkpoint(
        webview: Webview,
        file_id: Option<String>,
        draft_id: String,
        encoded: String,
        draft: Option<Value>,
    ) -> Result<Option<String>, String> {
        let state = authorize(&webview)?;
        let mut files = state.files.lock().await;
        let mut file = current_file(&files, file_id.as_deref())?;
        let workbenches = webview.state::<Workbenches>();
        let directory = drafts_directory(&webview)?;
        let path = draft_path(&directory, &draft_id).map_err(|failure| failure.message)?;
        let writes = workbenches.disk_writes.clone();
        let (file, encoded, draft, error) = tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            let error = file
                .as_mut()
                .and_then(|current| current.checkpoint(&encoded, draft.as_ref()).err());
            (file, encoded, draft, error)
        })
        .await
        .map_err(|error| error.to_string())?;
        let fallback = file.is_none() || error.is_some();
        files.current = file;
        if fallback {
            workbenches.claim_draft(webview.label(), &draft_id)?;
            let writes = workbenches.disk_writes.clone();
            tokio::task::spawn_blocking(move || {
                let _guard = writes.lock().unwrap();
                save_draft(&path, &encoded, draft.as_ref())
            })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.message)?;
        }
        Ok(error.map(|failure| failure.message))
    }

    #[tauri::command]
    async fn desktop_drafts(webview: Webview, draft_id: Option<String>) -> Result<Value, String> {
        authorize(&webview)?;
        let workbenches = webview.state::<Workbenches>();
        let directory = drafts_directory(&webview)?;
        let claimed = workbenches
            .drafts
            .lock()
            .unwrap()
            .values()
            .cloned()
            .collect::<Vec<_>>();
        tokio::task::spawn_blocking(move || {
            if let Some(id) = draft_id {
                if claimed.contains(&id) {
                    return Err("这个恢复文件正由另一窗口使用。".into());
                }
                let path = draft_path(&directory, &id).map_err(|failure| failure.message)?;
                return read_draft(&path)
                    .map(|draft| json!(draft))
                    .map_err(|failure| failure.message);
            }
            list_drafts(&directory)
                .map(|mut list| {
                    list.retain(|entry| !claimed.contains(&entry.id));
                    json!(list)
                })
                .map_err(|failure| failure.message)
        })
        .await
        .map_err(|error| error.to_string())?
    }

    #[tauri::command]
    async fn desktop_bind_project(
        webview: Webview,
        previous_id: Option<String>,
        file_id: Option<String>,
        draft_id: Option<String>,
    ) -> Result<(), String> {
        let state = authorize(&webview)?;
        let mut files = state.files.lock().await;
        current_file(&files, previous_id.as_deref())?;
        let candidate = if let Some(id) = file_id {
            let file = files
                .pending
                .as_ref()
                .filter(|file| file.id == id)
                .cloned()
                .ok_or("打开请求已过期。")?;
            let writes = webview.state::<Workbenches>().disk_writes.clone();
            Some(
                tokio::task::spawn_blocking(move || {
                    let _guard = writes.lock().unwrap();
                    file.verify().map(|()| file)
                })
                .await
                .map_err(|e| e.to_string())?
                .map_err(|failure| failure.message)?,
            )
        } else {
            None
        };
        if let Some(id) = draft_id {
            draft_path(&drafts_directory(&webview)?, &id).map_err(|failure| failure.message)?;
            webview
                .state::<Workbenches>()
                .claim_draft(webview.label(), &id)?;
        } else {
            release_draft(&webview, false);
        }
        files.current = candidate;
        files.pending = None;
        Ok(())
    }

    #[tauri::command]
    async fn desktop_open_project(webview: Webview, copy: Option<bool>) -> Result<Value, String> {
        let state = authorize(&webview)?;
        let copy = copy.unwrap_or(false);
        let purpose = if copy {
            ProjectDialog::Import
        } else {
            ProjectDialog::Open
        };
        let Some(path) = choose_path(webview.window(), purpose, None).await? else {
            return Ok(json!({"ok":false,"code":"CANCELLED"}));
        };
        if copy {
            let file_name = path
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or("无法识别文件名。")?
                .to_owned();
            let encoded = tokio::task::spawn_blocking(move || read_import(&path))
                .await
                .map_err(|error| error.to_string())?
                .map_err(|failure| failure.message)?;
            return Ok(json!({"ok":true,"fileName":file_name,"encoded":encoded}));
        }
        let window = webview
            .app_handle()
            .get_webview_window(webview.label())
            .ok_or("找不到当前窗口。")?;
        Ok(open_project(&window, &state, path).await)
    }

    async fn project_folder(state: &ProjectWindow) -> Option<PathBuf> {
        state
            .files
            .lock()
            .await
            .current
            .as_ref()
            .and_then(|file| file.path.parent())
            .map(|folder| folder.to_path_buf())
    }

    #[tauri::command]
    async fn desktop_import_mindmap(webview: Webview) -> Result<Response, String> {
        let state = authorize(&webview)?;
        let Some(path) = choose_path(
            webview.window(),
            ProjectDialog::ImportMindMap,
            project_folder(&state).await,
        )
        .await?
        else {
            return Ok(Response::new(Vec::<u8>::new()));
        };
        let bytes = tokio::task::spawn_blocking(move || read_mindmap_file(&path))
            .await
            .map_err(|error| error.to_string())?
            .map_err(|failure| failure.message)?;
        Ok(Response::new(bytes))
    }

    #[tauri::command]
    async fn desktop_export_mindmap(
        webview: Webview,
        request: InvokeRequest<'_>,
    ) -> Result<Option<String>, String> {
        let state = authorize(&webview)?;
        let header = |name: &str| {
            request
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        let format = header("x-mgcanvas-format")
            .and_then(MindMapFormat::parse)
            .ok_or("导出格式无效。")?;
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("导出文件内容无效。".into());
        };
        if !format.valid_bytes(bytes) {
            return Err("导出文件内容无效或过大。".into());
        }
        let title = percent_encoding::percent_decode_str(header("x-mgcanvas-title").unwrap_or(""))
            .decode_utf8_lossy();
        let suggested = workbench_file_name(&title, format.extension());
        let Some(path) = choose_path(
            webview.window(),
            ProjectDialog::ExportMindMap(format, suggested),
            project_folder(&state).await,
        )
        .await?
        else {
            return Ok(None);
        };
        let bytes = bytes.clone();
        let writes = webview.state::<Workbenches>().disk_writes.clone();
        tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            save_mindmap_export(&path, &bytes).map_err(|failure| failure.message)?;
            Ok(path
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_owned))
        })
        .await
        .map_err(|error| error.to_string())?
    }

    async fn open_project(window: &WebviewWindow, state: &ProjectWindow, path: PathBuf) -> Value {
        if !path.is_absolute() {
            return Failure::new("INVALID", "Open requires an absolute project path").result();
        }
        let path = project_path(path);
        let Some(file_name) = path
            .file_name()
            .and_then(|name| name.to_str())
            .map(str::to_owned)
        else {
            return Failure::new("INVALID", "Expected a Unicode project filename").result();
        };
        let _opening = state.opening.lock().await;
        let workbenches = window.state::<Workbenches>();
        let id = workbenches.id();
        let current = state.files.lock().await.current.clone();
        let read = timeout(
            pipe::TRANSFER_TIMEOUT,
            tokio::task::spawn_blocking(move || {
                if current.is_some_and(|file| file.path == path && file.verify().is_ok()) {
                    return Ok(None);
                }
                ProjectFile::open(id, path).map(Some)
            }),
        )
        .await;
        let candidate = match read {
            Ok(Ok(Ok(candidate))) => candidate,
            Ok(Ok(Err(failure))) => return failure.result(),
            Ok(Err(error)) => return Failure::new("IO", error.to_string()).result(),
            Err(_) => return Failure::new("IO", "Timed out reading the project file").result(),
        };
        let _ = window.unminimize();
        let _ = window.set_focus();
        let Some((file, encoded, recovery)) = candidate else {
            return json!({"ok":true,"fileName":file_name});
        };
        let id = file.id.clone();
        state.files.lock().await.pending = Some(file);
        let result = state
            .queue
            .submit(
                "open",
                json!({"fileName":file_name,"encoded":encoded,"fileId":id,"recovery":recovery}),
                pipe::OPEN_TIMEOUT,
            )
            .await;
        state.files.lock().await.pending = None;
        result
    }

    async fn dispatch(app: &AppHandle, request: Request) -> Value {
        if matches!(request, Request::NewWindow) {
            return match create_project_window(app) {
                Ok(()) => json!({"ok":true}),
                Err(error) => Failure::new("IO", error).result(),
            };
        }
        let workbenches = app.state::<Workbenches>();
        let Some((window, state)) = workbenches.active(app) else {
            return Failure::new("NO_WINDOW", "The MG Canvas workbench is closed").result();
        };
        let queue = &state.queue;
        match request {
            Request::NewWindow => unreachable!(),
            Request::Focus => {
                let _ = window.unminimize();
                let _ = window.set_focus();
                json!({"ok":true})
            }
            Request::Tools => {
                queue
                    .submit("tools", json!({}), pipe::COMMAND_TIMEOUT)
                    .await
            }
            Request::Call { name, arguments } => {
                if !name.starts_with("canvas_") || name.len() > 128 || !arguments.is_object() {
                    return Failure::new(
                        "INVALID",
                        "Expected a canvas tool name and an arguments object",
                    )
                    .result();
                }
                queue
                    .submit(
                        "call",
                        json!({ "name":name, "arguments":arguments }),
                        pipe::COMMAND_TIMEOUT,
                    )
                    .await
            }
            Request::Open { path } => open_project(&window, &state, path).await,
            Request::Snapshot => {
                queue
                    .submit("snapshot", json!({}), pipe::COMMAND_TIMEOUT)
                    .await
            }
        }
    }

    async fn handle(mut client: NamedPipeServer, app: AppHandle) {
        let response = match timeout(pipe::TRANSFER_TIMEOUT, pipe::read_request(&mut client)).await
        {
            Ok(Ok(request)) => dispatch(&app, request).await,
            Ok(Err(error)) => Failure::new("INVALID", error.to_string()).result(),
            Err(_) => return,
        };
        if let Ok(Ok(())) = timeout(
            pipe::TRANSFER_TIMEOUT,
            pipe::write_frame(&mut client, &response),
        )
        .await
        {
            let _ = timeout(Duration::from_secs(2), client.read_u8()).await;
        }
    }

    async fn listen(
        endpoint: pipe::Endpoint,
        mut server: NamedPipeServer,
        app: AppHandle,
    ) -> io::Result<()> {
        let mut tasks = JoinSet::new();
        loop {
            while tasks.try_join_next().is_some() {}
            if tasks.len() >= pipe::CAPACITY {
                let _ = tasks.join_next().await;
            }
            server.connect().await?;
            let connected = std::mem::replace(&mut server, endpoint.server(false)?);
            tasks.spawn(handle(connected, app.clone()));
        }
    }

    fn initial_request() -> Result<Request, Failure> {
        let mut args = std::env::args_os().skip(1);
        let Some(path) = args.next() else {
            return Ok(Request::NewWindow);
        };
        if args.next().is_some() {
            return Err(Failure::new("INVALID", "Expected one .mgcanvas file"));
        }
        let path = std::path::absolute(path).map_err(Failure::io)?;
        if path.to_str().is_none() {
            return Err(Failure::new("INVALID", "Expected a Unicode project path"));
        }
        Ok(Request::Open { path })
    }

    pub fn error_dialog(message: &str) {
        let title = "MG Canvas".encode_utf16().chain([0]).collect::<Vec<_>>();
        let message = message.encode_utf16().chain([0]).collect::<Vec<_>>();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                message.as_ptr(),
                title.as_ptr(),
                MB_ICONERROR,
            )
        };
    }

    fn show_failure(result: &Value) {
        if result["ok"] != true && result["code"] != "CANCELLED" {
            error_dialog(
                result["message"]
                    .as_str()
                    .or_else(|| result["error"]["message"].as_str())
                    .unwrap_or("MG Canvas could not open the project."),
            );
        }
    }

    pub fn run() -> Result<(), Box<dyn std::error::Error>> {
        let request = initial_request()?;
        let runtime = pipe::runtime()?;
        let endpoint = pipe::Endpoint::current()?;
        let mut claim_retried = false;
        let server = loop {
            let server = {
                let _context = runtime.enter();
                endpoint.server(true)
            };
            match server {
                Ok(server) => break server,
                Err(error) if error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32) => {
                    match runtime.block_on(endpoint.exchange(&request)) {
                        Ok(result) => {
                            show_failure(&result);
                            return Ok(());
                        }
                        // The primary can close between our claim and the connection attempt.
                        Err(failure) if failure.code == "NO_WINDOW" && !claim_retried => {
                            claim_retried = true;
                        }
                        Err(failure) => return Err(failure.into()),
                    }
                }
                Err(error) => return Err(error.into()),
            }
        };

        let workbenches = Workbenches::default();
        workbenches.register("main".into());
        let (start_server, startup) = std::sync::mpsc::sync_channel::<AppHandle>(1);
        let (stop_server, shutdown) = tokio::sync::oneshot::channel();
        let worker = std::thread::spawn(move || {
            if let Ok(app) = startup.recv() {
                runtime.block_on(async move {
                    let initial_app = app.clone();
                    tokio::spawn(async move {
                        if matches!(request, Request::Open { .. }) {
                            let result = dispatch(&initial_app, request).await;
                            if result["ok"] != true && result["code"] != "CANCELLED" {
                                let _ = std::thread::spawn(move || show_failure(&result));
                            }
                        }
                    });
                    tokio::spawn(async move {
                        if let Err(error) = listen(endpoint, server, app).await {
                            let _ = std::thread::spawn(move || error_dialog(&error.to_string()));
                        }
                    });
                    let _ = shutdown.await;
                });
            }
            runtime.shutdown_background();
        });

        let result = tauri::Builder::default()
            .menu(workbench_menu::build)
            .on_menu_event(workbench_menu::dispatch)
            .manage(workbenches)
            .on_page_load(|webview, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                    if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                        state.queue.reset_page();
                        if state.close_ready.swap(false, Ordering::AcqRel) {
                            state.reset_binding.store(true, Ordering::Release);
                        }
                    }
                }
            })
            .on_window_event(|window, event| {
                let workbenches = window.state::<Workbenches>();
                let label = window.label();
                match event {
                    WindowEvent::Focused(true) => workbenches.focus(label),
                    WindowEvent::Destroyed => {
                        if let Some(state) = workbenches.get(label) {
                            state.queue.reset_page();
                            workbenches.remove(label);
                        }
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        let ready = workbenches
                            .get(label)
                            .is_some_and(|state| state.close_ready.load(Ordering::Relaxed));
                        let Some(webview) = window.get_webview_window(label) else {
                            return;
                        };
                        if ready
                            && webview.url().is_ok_and(|url| workbench_page(&url))
                            && webview
                                .eval("window.dispatchEvent(new Event('mgcanvas-close-request'))")
                                .is_ok()
                        {
                            api.prevent_close();
                        }
                    }
                    _ => {}
                }
            })
            .invoke_handler(tauri::generate_handler![
                desktop_next,
                desktop_complete,
                desktop_new_project,
                desktop_close_project,
                desktop_save_project,
                desktop_checkpoint,
                desktop_drafts,
                desktop_bind_project,
                desktop_open_project,
                desktop_import_mindmap,
                desktop_export_mindmap
            ])
            .setup(move |app| {
                start_server.send(app.handle().clone())?;
                Ok(())
            })
            .run(mg_canvas_desktop::desktop_context());
        let _ = stop_server.send(());
        let _ = worker.join();
        result.map_err(Into::into)
    }
}

#[cfg(windows)]
fn main() {
    if let Err(error) = workbench::run() {
        workbench::error_dialog(&error.to_string());
        std::process::exit(1);
    }
}

#[cfg(not(windows))]
fn main() {
    tauri::Builder::default()
        .menu(workbench_menu::build)
        .on_menu_event(workbench_menu::dispatch)
        .run(mg_canvas_desktop::desktop_context())
        .expect("could not start MG Canvas");
}
