#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
mod desktop_project;
#[cfg(windows)]
mod desktop_queue;

#[cfg(windows)]
mod workbench {
    use super::desktop_project::{choose_path, ProjectFile};
    use super::desktop_queue::{Job, Queue};
    use mg_canvas_desktop::desktop_control::{pipe, read_project, Failure, Request, PROJECT_LIMIT};
    use serde::Serialize;
    use serde_json::{json, Value};
    use std::{
        io,
        sync::{
            atomic::{AtomicBool, AtomicU64, Ordering},
            Arc, Mutex,
        },
        time::Duration,
    };
    use tauri::{AppHandle, Manager, Webview, WebviewWindow, WebviewWindowBuilder, WindowEvent};
    use tokio::{
        io::AsyncReadExt, net::windows::named_pipe::NamedPipeServer, task::JoinSet, time::timeout,
    };
    use windows_sys::Win32::{
        Foundation::ERROR_ACCESS_DENIED,
        UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR},
    };

    #[derive(Default)]
    struct ProjectWindow {
        queue: Queue,
        file: tokio::sync::Mutex<Option<ProjectFile>>,
        close_ready: AtomicBool,
    }

    #[derive(Default)]
    struct Workbenches {
        // Order is least to most recently focused. Requests keep the window chosen at dispatch.
        windows: Mutex<Vec<(String, Arc<ProjectWindow>)>>,
        serial: AtomicU64,
        disk_writes: Arc<Mutex<()>>,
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
    }

    fn workbench_page(url: &tauri::Url) -> bool {
        matches!(
            (url.scheme(), url.host_str()),
            ("http" | "https", Some("tauri.localhost")) | ("tauri", Some("localhost"))
        ) && url.port().is_none()
            && matches!(url.path(), "/" | "/index.html")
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
        let workbenches = app.state::<Workbenches>();
        let mut config = app.config().app.windows[0].clone();
        config.label = format!("project-{}", workbenches.id());
        let label = config.label.clone();
        workbenches.register(label.clone());
        if let Err(error) = WebviewWindowBuilder::from_config(&app, &config)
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
        if !webview.label().starts_with("project-") {
            return Err("Only a new project window uses this close action".into());
        }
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

    #[tauri::command]
    async fn desktop_save_project(
        webview: Webview,
        encoded: String,
        file_id: Option<String>,
        suggested_name: String,
    ) -> Result<Option<SavedProject>, String> {
        let state = authorize(&webview)?;
        if encoded.len() > PROJECT_LIMIT {
            return Err("工程文件超过 72 MiB。".into());
        }
        let workbenches = webview.state::<Workbenches>();
        let mut binding = state.file.lock().await;
        let existing = binding
            .as_ref()
            .filter(|file| Some(&file.id) == file_id.as_ref())
            .cloned();
        let selection = if existing.is_none() {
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
            let stem = name.trim_matches([' ', '.']);
            let suggested = if stem.is_empty() { "未命名" } else { stem };
            let Some(path) = choose_path(webview.window(), format!("{suggested}.mgcanvas")).await?
            else {
                return Ok(None);
            };
            Some((workbenches.id(), path))
        } else {
            None
        };
        let writes = workbenches.disk_writes.clone();
        let file = tokio::task::spawn_blocking(move || {
            let _guard = writes.lock().unwrap();
            let file = match selection {
                Some((id, path)) => ProjectFile::selected(id, path)?,
                None => existing.expect("already bound to a project"),
            };
            file.save(&encoded)
        })
        .await
        .map_err(|error| error.to_string())?
        .map_err(|failure| failure.message)?;
        let saved = SavedProject {
            file_id: file.id.clone(),
            file_name: file
                .path
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned(),
        };
        *binding = Some(file);
        Ok(Some(saved))
    }

    async fn dispatch(app: &AppHandle, request: Request) -> Value {
        let workbenches = app.state::<Workbenches>();
        let Some((window, state)) = workbenches.active(app) else {
            return Failure::new("NO_WINDOW", "The MG Canvas workbench is closed").result();
        };
        let queue = &state.queue;
        match request {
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
            Request::Open { path } => {
                if !path.is_absolute() {
                    return Failure::new("INVALID", "Open requires an absolute project path")
                        .result();
                }
                let Some(file_name) = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .map(str::to_owned)
                else {
                    return Failure::new("INVALID", "Expected a Unicode project filename").result();
                };
                match timeout(
                    pipe::TRANSFER_TIMEOUT,
                    tokio::task::spawn_blocking(move || {
                        read_project(&path).map(|encoded| (path, encoded))
                    }),
                )
                .await
                {
                    Ok(Ok(Ok((path, encoded)))) => {
                        let file = ProjectFile::opened(workbenches.id(), path, &encoded);
                        let mut binding = state.file.lock().await;
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                        let result = queue
                            .submit(
                                "open",
                                json!({"fileName":file_name,"encoded":encoded,"fileId":file.id}),
                                pipe::OPEN_TIMEOUT,
                            )
                            .await;
                        if result["ok"] == true {
                            *binding = Some(file);
                        }
                        result
                    }
                    Ok(Ok(Err(failure))) => failure.result(),
                    Ok(Err(error)) => Failure::new("IO", error.to_string()).result(),
                    Err(_) => Failure::new("IO", "Timed out reading the project file").result(),
                }
            }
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
            return Ok(Request::Focus);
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
            .manage(workbenches)
            .on_page_load(|webview, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                    if let Some(state) = webview.state::<Workbenches>().get(webview.label()) {
                        state.queue.reset_page();
                        state.close_ready.store(false, Ordering::Relaxed);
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
                    WindowEvent::CloseRequested { api, .. } if label.starts_with("project-") => {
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
                desktop_save_project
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
        .run(mg_canvas_desktop::desktop_context())
        .expect("could not start MG Canvas");
}
