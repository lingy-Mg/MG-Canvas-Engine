use base64::{engine::general_purpose::STANDARD, Engine};
use objc2::{runtime::ProtocolObject, MainThreadMarker};
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSPasteboard, NSPasteboardItem, NSSavePanel,
    NSWorkspace,
};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSString, NSURL};
use serde_json::{json, Value};
use tauri::{
    ipc::{InvokeBody, Request},
    Webview,
};

// Dock Quit sends an Apple event directly to AppKit. Hold its reply until
// every editor has used the common save-before-close path, or one cancels.
mod quit_event {
    use objc2::{define_class, msg_send, rc::Retained, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
    use objc2_foundation::{
        NSAppleEventDescriptor, NSAppleEventManager, NSAppleEventManagerSuspensionID, NSObject,
    };
    use std::cell::RefCell;
    use tauri::AppHandle;

    thread_local! {
        static PENDING: RefCell<Vec<NSAppleEventManagerSuspensionID>> = const { RefCell::new(Vec::new()) };
        static HANDLER: RefCell<Option<Retained<MGCanvasQuitHandler>>> = const { RefCell::new(None) };
    }

    define_class!(
        // SAFETY: NSObject permits subclassing. AppKit dispatches this selector on the main thread.
        #[unsafe(super = NSObject)]
        #[thread_kind = MainThreadOnly]
        #[ivars = AppHandle]
        struct MGCanvasQuitHandler;

        impl MGCanvasQuitHandler {
            #[unsafe(method(handleQuit:withReplyEvent:))]
            fn handle_quit(&self, _event: &NSAppleEventDescriptor, _reply: Option<&NSAppleEventDescriptor>) {
                let id = NSAppleEventManager::sharedAppleEventManager().suspendCurrentAppleEvent();
                if !id.is_null() { PENDING.with_borrow_mut(|items| items.push(id)); }
                crate::workbench_menu::quit(self.ivars());
            }
        }
    );

    pub fn install(app: &AppHandle) {
        let mtm = MainThreadMarker::new().expect("AppKit setup must run on the main thread");
        let object = MGCanvasQuitHandler::alloc(mtm).set_ivars(app.clone());
        // SAFETY: NSObject.init and the two-descriptor handler above use AppKit's
        // signatures. AEEventClass / AEEventID are big-endian four-character codes.
        unsafe {
            let handler: Retained<MGCanvasQuitHandler> = msg_send![super(object), init];
            let manager = NSAppleEventManager::sharedAppleEventManager();
            let _: () = msg_send![&manager,
                setEventHandler: &*handler,
                andSelector: sel!(handleQuit:withReplyEvent:),
                forEventClass: u32::from_be_bytes(*b"aevt"),
                andEventID: u32::from_be_bytes(*b"quit")
            ];
            HANDLER.with_borrow_mut(|slot| *slot = Some(handler));
        }
    }

    pub fn finish(cancelled: bool) {
        let pending = PENDING.with_borrow_mut(std::mem::take);
        for id in pending {
            let manager = NSAppleEventManager::sharedAppleEventManager();
            // SAFETY: Each suspension belongs to this thread and is resumed exactly
            // once. keyErrorNumber = 'errn', userCanceledErr = -128.
            unsafe {
                if cancelled {
                    let reply = manager.replyAppleEventForSuspensionID(id);
                    let error = NSAppleEventDescriptor::descriptorWithInt32(-128);
                    let _: () = msg_send![&reply, setParamDescriptor: &*error, forKeyword: u32::from_be_bytes(*b"errn")];
                }
                manager.resumeWithSuspensionID(id);
            }
        }
    }
}

pub(super) use quit_event::{finish as finish_quit, install as install_quit};

// On the final resize when leaving a fullscreen Space, AppKit can make
// the NSWindow itself the first responder. Never displace a field, sheet,
// another window or a webview which already has keyboard focus.
pub(super) fn restore_webview_focus(window: &tauri::Window) {
    use objc2_app_kit::{NSApplication, NSWindow};
    let Some(mtm) = MainThreadMarker::new() else { return };
    let Some(key) = NSApplication::sharedApplication(mtm).keyWindow() else { return };
    let ptr = std::ptr::from_ref::<NSWindow>(&key).cast::<std::ffi::c_void>();
    if !key.firstResponder().is_some_and(|r| std::ptr::from_ref(&*r).cast() == ptr)
        || !window.ns_window().is_ok_and(|handle| handle.cast_const() == ptr)
    {
        return;
    }
    if let Some(view) = tauri::Manager::get_webview_window(window, window.label()) {
        let _ = view.as_ref().set_focus();
    }
}

#[tauri::command]
pub fn desktop_fonts(webview: Webview) -> Result<Vec<String>, String> {
    authorize(&webview)?;
    let mtm = MainThreadMarker::new().ok_or("请在主窗口读取字体")?;
    let manager = objc2_app_kit::NSFontManager::sharedFontManager(mtm);
    let families = manager.availableFontFamilies();
    Ok((0..families.count())
        .map(|i| families.objectAtIndex(i).to_string())
        .collect())
}

const FORMATS: &[(&str, &str)] = &[
    ("text/plain", "public.utf8-plain-text"),
    ("text/html", "public.html"),
    ("image/gif", "com.compuserve.gif"),
    ("image/webp", "org.webmproject.webp"),
    ("image/avif", "public.avif"),
    ("image/jpeg", "public.jpeg"),
    ("image/bmp", "com.microsoft.bmp"),
    ("image/png", "public.png"),
    ("image/svg+xml", "public.svg-image"),
];

pub(super) fn authorize(view: &Webview) -> Result<(), String> {
    if view
        .url()
        .is_ok_and(|u| super::workbench_menu::workbench_page(&u))
        && view.window().is_focused().unwrap_or(false)
    {
        Ok(())
    } else {
        Err("请在当前工作台窗口操作。".into())
    }
}

#[tauri::command]
pub fn macos_clipboard(webview: Webview, request: Request<'_>) -> Result<Value, String> {
    authorize(&webview)?;
    let board = NSPasteboard::generalPasteboard();
    let InvokeBody::Raw(bytes) = request.body() else {
        let text = board
            .stringForType(&NSString::from_str(FORMATS[0].1))
            .map(|s| s.to_string());
        let html = board
            .stringForType(&NSString::from_str(FORMATS[1].1))
            .map(|s| s.to_string());
        let mut output = json!({"text":text,"html":html});
        if !html
            .as_deref()
            .is_some_and(|s| s.contains("data-mgcanvas-clipboard"))
        {
            // Some macOS screenshot tools offer only TIFF. Convert only on import
            // and only if there is no encoded representation the canvas can use.
            for &(mime, uti) in FORMATS[2..].iter().chain([&("image/png", "public.tiff")]) {
                if let Some(mut data) = board.dataForType(&NSString::from_str(uti)) {
                    if uti == "public.tiff" {
                        if data.length() > 128 * 1024 * 1024 {
                            return Err("剪贴板截图过大。".into());
                        }
                        let image = NSBitmapImageRep::imageRepWithData(&data)
                            .ok_or("无法读取剪贴板截图。")?;
                        if image.pixelsWide().saturating_mul(image.pixelsHigh()) > 268_435_456 {
                            return Err("剪贴板截图过大。".into());
                        }
                        // An empty dictionary requests AppKit's default PNG encoder.
                        data = unsafe {
                            image.representationUsingType_properties(
                                NSBitmapImageFileType::PNG,
                                &NSDictionary::new(),
                            )
                        }
                        .ok_or("无法导入剪贴板截图。")?;
                    }
                    if data.length() > mg_canvas_desktop::project_wire::ASSET_LIMIT {
                        return Err("剪贴板图片超过 192 MiB。".into());
                    }
                    output["mime"] = json!(mime);
                    output["data"] = json!(STANDARD.encode(data.to_vec()));
                    break;
                }
            }
        }
        return Ok(output);
    };
    let header = request
        .headers()
        .get("x-mgcanvas-parts")
        .ok_or("缺少剪贴板格式。")?;
    let parts: Vec<(String, usize)> =
        serde_json::from_slice(header.as_bytes()).map_err(|_| "剪贴板格式无效。")?;
    if parts.is_empty() || parts.len() > 4 || bytes.len() > mg_canvas_desktop::project_wire::PROJECT_LIMIT {
        return Err("剪贴板内容无效或过大。".into());
    }
    let mut remaining = bytes.as_slice();
    let item = NSPasteboardItem::new();
    for (mime, size) in parts {
        let (_, uti) = FORMATS
            .iter()
            .find(|(m, _)| *m == mime)
            .ok_or("不支持的剪贴板格式。")?;
        let (part, rest) = remaining
            .split_at_checked(size)
            .ok_or("剪贴板数据不完整。")?;
        if !item.setData_forType(&NSData::with_bytes(part), &NSString::from_str(uti)) {
            return Err("无法准备剪贴板内容。".into());
        }
        remaining = rest;
    }
    if !remaining.is_empty() {
        return Err("剪贴板数据长度不匹配。".into());
    }
    board.clearContents();
    if !board.writeObjects(&NSArray::from_slice(&[ProtocolObject::from_ref(&*item)])) {
        return Err("无法写入系统剪贴板。".into());
    }
    Ok(Value::Null)
}

#[tauri::command]
pub fn open_sticky_link(webview: Webview, url: String) -> Result<(), String> {
    authorize(&webview)?;
    let target = mg_canvas_desktop::sticky_link_url(&url)?;
    let url = NSURL::URLWithString(&NSString::from_str(target.as_str())).ok_or("网址无效。")?;
    if !NSWorkspace::sharedWorkspace().openURL(&url) {
        return Err("无法打开网址。".into());
    }
    Ok(())
}

mod printing {
    use objc2::{define_class, msg_send, rc::Retained, sel, ClassType, MainThreadOnly};
    use objc2_app_kit::{NSPaperOrientation, NSPrintInfo, NSPrintOperation, NSWindow};
    use objc2_foundation::{NSCopying, NSObject, NSObjectProtocol, NSSize};
    use std::{cell::RefCell, collections::HashMap, ffi::c_void};
    use tokio::sync::oneshot::Sender;

    // Keep the prepared SVG pages and their image URLs alive until AppKit has
    // finished with them. Each open document can have its own print sheet.
    type Reply = Sender<Result<(), String>>;
    thread_local! {
        static JOBS: RefCell<HashMap<*const NSPrintOperation, Reply>> = RefCell::default();
    }

    define_class!(
        // SAFETY: AppKit calls the documented completion selector on the main thread.
        #[unsafe(super = NSObject)]
        #[thread_kind = MainThreadOnly]
        struct MGCanvasPrintHandler;

        impl MGCanvasPrintHandler {
            #[unsafe(method(printOperationDidRun:success:contextInfo:))]
            fn finished(operation: &NSPrintOperation, _success: bool, _context: *mut c_void) {
                // AppKit also reports false when the user simply cancels.
                if let Some(reply) = JOBS.with_borrow_mut(|jobs| jobs.remove(&std::ptr::from_ref(operation))) {
                    let _ = reply.send(Ok(()));
                }
            }
        }
    );

    pub(super) fn start(view: tauri::webview::PlatformWebview, width: f64, height: f64, reply: Reply) {
        // SAFETY: Tauri passes the WKWebView and its host window on the main thread.
        let wk = unsafe { &*view.inner().cast::<NSObject>() };
        let window = unsafe { view.ns_window().cast::<NSWindow>().as_ref() };
        let Some(window) = window.filter(|_| wk.respondsToSelector(sel!(printOperationWithPrintInfo:))) else {
            let _ = reply.send(Err("当前系统不支持网页打印。".into()));
            return;
        };
        // NSPrintInfo is shared with the rest of the application. Only change a copy.
        let info = NSPrintInfo::sharedPrintInfo().copy();
        let points = |mm: f64| mm * 72.0 / 25.4;
        info.setPaperSize(NSSize::new(points(width.min(height)), points(width.max(height))));
        info.setOrientation(if width > height {
            NSPaperOrientation::Landscape
        } else {
            NSPaperOrientation::Portrait
        });
        info.setScalingFactor(1.0);
        info.setTopMargin(0.0);
        info.setBottomMargin(0.0);
        info.setLeftMargin(0.0);
        info.setRightMargin(0.0);
        // SAFETY: The selector above is available from macOS 11. Use a document
        // sheet so WebKit can render during printing. Blocking here can emit blank pages.
        unsafe {
            let operation: Retained<NSPrintOperation> = msg_send![wk, printOperationWithPrintInfo: &*info];
            operation.setCanSpawnSeparateThread(true);
            JOBS.with_borrow_mut(|jobs| jobs.insert(Retained::as_ptr(&operation), reply));
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                window,
                Some(MGCanvasPrintHandler::class().as_ref()),
                Some(sel!(printOperationDidRun:success:contextInfo:)),
                std::ptr::null_mut(),
            );
        }
    }
}

#[tauri::command]
pub async fn desktop_export_document(
    webview: Webview,
    width_mm: f64,
    height_mm: f64,
) -> Result<(), String> {
    authorize(&webview)?;
    if ![width_mm, height_mm].into_iter().all(|mm| (25.0..=2000.0).contains(&mm)) {
        return Err("纸张尺寸无效。".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    webview
        .with_webview(move |view| printing::start(view, width_mm, height_mm, tx))
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn macos_export(
    webview: Webview,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    authorize(&webview)?;
    let export = super::macos_project::security::Export::prepare(&webview, &request).await?;
    if let Some(ticket) = request.headers().get("x-mgcanvas-folder").and_then(|h| h.to_str().ok()) {
        let path = crate::attachment_files::stage_board(&webview, ticket)?;
        return export.save(webview, path).await;
    }
    let name = request
        .headers()
        .get("x-mgcanvas-name")
        .ok_or("缺少文件名。")?;
    let name: String = serde_json::from_slice(name.as_bytes()).map_err(|_| "文件名无效。")?;
    let Some(path) = attachment_destination(&webview,name).await? else {return Ok(None);};
    export.save(webview, path).await
}

pub(super) async fn attachment_destination(webview:&Webview,name:String)->Result<Option<std::path::PathBuf>,String>{
    authorize(webview)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    webview
        .run_on_main_thread(move || {
            let panel = NSSavePanel::savePanel(MainThreadMarker::new().unwrap());
            panel
                .setNameFieldStringValue(&NSString::from_str(&name.replace(['/', ':', '\0'], "_")));
            let path = if panel.runModal() == 1 {
                panel.URL().and_then(|url| url.to_file_path())
            } else {
                None
            };
            let _ = tx.send(path);
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}
