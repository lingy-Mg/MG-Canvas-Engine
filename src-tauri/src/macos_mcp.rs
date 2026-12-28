//! The app executable serves MCP stdio before starting AppKit. Only the
//! transport differs from Windows. The editor still owns all tool state.
use crate::{desktop_mcp, desktop_queue::{Job, Queue}, macos_project};
use mg_canvas_desktop::project_wire::{Failure, Request, ARGUMENT_LIMIT};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap, fs, io,
    os::unix::fs::{DirBuilderExt, FileTypeExt, MetadataExt, OpenOptionsExt},
    path::PathBuf, sync::{Arc, Mutex}, time::Duration,
};
use tauri::{AppHandle, Manager, Webview};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{UnixListener, UnixStream}, sync::Semaphore, time::timeout,
};

pub const CAPACITY: usize = 8;
const COMMAND: Duration = Duration::from_secs(20);
const TRANSFER: Duration = Duration::from_secs(10);
const MAX_REPLY: usize = 160 * 1024 * 1024;

pub fn closed_workbench() -> Failure {
    Failure::new("NO_WINDOW", "请先打开图个明白的工作台窗口。")
}

#[derive(Default)]
pub struct Bridge {
    queues: Mutex<HashMap<String, Arc<Queue>>>,
    listener: Mutex<Option<Endpoint>>,
}

struct Endpoint {
    socket: PathBuf,
    _lock: fs::File,
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        // Release the name while still holding the instance lock.
        let _ = fs::remove_file(&self.socket);
    }
}

pub fn shutdown(app: &AppHandle) {
    let bridge = app.state::<Bridge>();
    bridge.listener.lock().unwrap().take();
    for (_, queue) in bridge.queues.lock().unwrap().drain() {
        queue.close();
    }
}

impl Bridge {
    fn queue(&self, view: &Webview) -> Result<Arc<Queue>, String> {
        if !view.url().is_ok_and(|url| crate::workbench_menu::workbench_page(&url)) {
            return Err("请在工作台操作。".into());
        }
        Ok(self.queues.lock().unwrap().entry(view.label().to_owned()).or_default().clone())
    }

    pub fn forget(&self, label: &str, closed: bool) {
        let mut queues = self.queues.lock().unwrap();
        if closed {
            if let Some(queue) = queues.remove(label) { queue.close(); }
        } else if let Some(queue) = queues.get(label) {
            queue.reset_page();
        }
    }
}

#[tauri::command]
pub async fn desktop_next(webview: Webview) -> Result<Option<Job>, String> {
    let queue = webview.state::<Bridge>().queue(&webview)?;
    Ok(queue.next().await)
}

#[tauri::command]
pub async fn desktop_complete(webview: Webview, id: String, result: Value) -> Result<(), String> {
    webview.state::<Bridge>().queue(&webview)?.complete(&id, result).map_err(String::from)
}

// Keep paths below sockaddr_un.sun_path even for deeply nested app bundles.
// Distinct installed copies and explicit test instances never share a socket.
fn endpoint() -> io::Result<PathBuf> {
    let exe = std::env::current_exe()?.canonicalize()?;
    let mut hash = Sha256::new();
    hash.update(exe.as_os_str().as_encoded_bytes());
    hash.update([0]);
    hash.update(std::env::var_os("MGCANVAS_INSTANCE").unwrap_or_default().as_encoded_bytes());
    // SAFETY: geteuid takes no arguments and cannot fail.
    let uid = unsafe { libc::geteuid() };
    let key = format!("{:x}", hash.finalize());
    let dir = PathBuf::from(format!("/private/tmp/mgcanvas-{uid}-{}", &key[..24]));
    match fs::DirBuilder::new().mode(0o700).create(&dir) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    let meta = fs::symlink_metadata(&dir)?;
    if !meta.is_dir() || meta.uid() != uid || meta.mode() & 0o077 != 0 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(dir.join("workbench.sock"))
}

fn local(stream: &UnixStream) -> io::Result<()> {
    // SAFETY: geteuid takes no arguments. Compare it with the kernel's peer credentials.
    if stream.peer_cred()?.uid() != unsafe { libc::geteuid() } {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

async fn send(stream: &mut UnixStream, data: &[u8], limit: usize) -> io::Result<()> {
    if data.len() > limit { return Err(io::ErrorKind::InvalidInput.into()); }
    stream.write_u32_le(data.len() as u32).await?;
    stream.write_all(data).await
}

async fn receive(stream: &mut UnixStream, limit: usize) -> io::Result<Vec<u8>> {
    let size = stream.read_u32_le().await? as usize;
    if size == 0 || size > limit { return Err(io::ErrorKind::InvalidData.into()); }
    let mut frame = vec![0; size];
    stream.read_exact(&mut frame).await?;
    Ok(frame)
}

async fn dispatch(app: &AppHandle, command: Request) -> Result<Value, Failure> {
    let (action, args) = match command {
        Request::Tools => ("tools", json!({})),
        Request::Call { name, arguments }
            if name.starts_with("canvas_") && name.len() <= 128 && arguments.is_object() =>
                ("call", json!({"name":name,"arguments":arguments})),
        _ => return Err(Failure::new("INVALID", "Expected a canvas tool request")),
    };
    if app.state::<super::macos_standby::Standby>().inactive() {
        return Err(closed_workbench());
    }
    let label = macos_project::active_label(app);
    let check = || {
        if macos_project::is_private(app, &label) {
            return Err(Failure::new("ENCRYPTED", "加密画板不允许外部工具访问。"));
        }
        Ok(())
    };
    check()?;
    let bridge = app.state::<Bridge>();
    let queue = bridge.queues.lock().unwrap().get(&label).cloned().ok_or_else(closed_workbench)?;
    let result = queue.submit(action, args, COMMAND).await;
    check()?;
    Ok(result)
}

async fn handle(app: &AppHandle, mut stream: UnixStream) -> io::Result<()> {
    local(&stream)?;
    let bytes = timeout(TRANSFER, receive(&mut stream, ARGUMENT_LIMIT * 2)).await??;
    let request = serde_json::from_slice(&bytes)?;
    let value = dispatch(app, request).await.unwrap_or_else(|e| e.result());
    let mut frame = serde_json::to_vec(&value)?;
    if frame.len() > MAX_REPLY {
        frame = serde_json::to_vec(&Failure::new("TOO_LARGE", "响应超出大小限制。").result())?;
    }
    timeout(TRANSFER, send(&mut stream, &frame, MAX_REPLY)).await?
}

pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = listen(app).await {
            eprintln!("Local MCP unavailable: {err}");
        }
    });
}

async fn listen(app: AppHandle) -> io::Result<()> {
    let path = endpoint()?;
    let lock = fs::OpenOptions::new().create(true).write(true).truncate(false)
        .mode(0o600).custom_flags(libc::O_NOFOLLOW).open(path.with_extension("lock"))?;
    lock.try_lock()?;
    // Only the lock holder may replace its own socket after an unclean exit.
    if path.try_exists()? {
        if !fs::symlink_metadata(&path)?.file_type().is_socket() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::remove_file(&path)?;
    }
    let listener = UnixListener::bind(&path)?;
    *app.state::<Bridge>().listener.lock().unwrap() = Some(Endpoint { socket: path, _lock: lock });
    let slots = Arc::new(Semaphore::new(CAPACITY));
    loop {
        let permit = slots.clone().acquire_owned().await.unwrap();
        let (stream, _) = listener.accept().await?;
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _permit = permit;
            let _ = handle(&app, stream).await;
        });
    }
}

pub(super) fn runtime() -> io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_current_thread().enable_all().build()
}

async fn call(request: Request) -> Result<Value, Failure> {
    let path = endpoint().map_err(Failure::io)?;
    let mut stream = UnixStream::connect(path).await.map_err(|_| closed_workbench())?;
    local(&stream).map_err(Failure::io)?;
    let data = serde_json::to_vec(&request).map_err(|e| Failure::io(e.into()))?;
    timeout(TRANSFER, send(&mut stream, &data, ARGUMENT_LIMIT * 2)).await
        .map_err(|_| Failure::new("TIMEOUT", "工作台写入超时。"))?.map_err(Failure::io)?;
    let reply = timeout(COMMAND + TRANSFER, receive(&mut stream, MAX_REPLY)).await
        .map_err(|_| Failure::new("UNKNOWN_OUTCOME", "工作台尚未确认操作结果。"))?.map_err(Failure::io)?;
    let value: Value = serde_json::from_slice(&reply).map_err(|e| Failure::io(e.into()))?;
    if value["ok"] == false && value["code"] == "ENCRYPTED" {
        return Err(Failure::new("ENCRYPTED", "加密画板不允许外部工具访问。"));
    }
    Ok(value)
}

pub fn cli(args: &[String]) -> io::Result<()> {
    let rt = runtime()?;
    match args {
        [] => {}
        [flag] if flag == "--stdio" => {}
        _ => return Err(io::Error::new(io::ErrorKind::InvalidInput, "Usage: mg-canvas-desktop mcp [--stdio]")),
    }
    desktop_mcp::serve(|request| rt.block_on(call(request)))
}
