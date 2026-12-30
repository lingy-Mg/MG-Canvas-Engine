//! Address open Windows editors by document ID and, for copies, opening session.
//! A subscription never holds an editor queue, file lock or window registry lock.
use super::{authorize, pipe, Failure, ProjectWindow, Workbenches};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{atomic::Ordering, Arc};
use std::time::Duration;
use tokio::sync::{watch, Semaphore};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Board {
    board_id: String,
    session_id: String,
    revision: String,
    title: String,
}

pub struct Registration(watch::Sender<Option<Board>>);

impl Default for Registration {
    fn default() -> Self {
        Self(watch::channel(None).0)
    }
}

impl Registration {
    pub fn clear(&self) {
        self.0.send_replace(None);
    }
}

#[tauri::command]
pub fn desktop_board_state(webview: tauri::Webview, board: Option<Board>) -> Result<(), String> {
    let window = authorize(&webview)?;
    if let Some(b) = &board {
        if b.board_id.is_empty()
            || b.board_id.len() > 512
            || b.session_id.is_empty()
            || b.session_id.len() > 128
            || b.title.len() > 640
            || !b
                .revision
                .rsplit_once('.')
                .is_some_and(|(id, n)| id == b.session_id && n.parse::<u64>().is_ok())
        {
            return Err("Invalid board identity".into());
        }
    }
    window.board.0.send_replace(board);
    Ok(())
}

pub fn is_routed(name: &str, args: &Value) -> bool {
    matches!(name, "canvas_boards" | "canvas_wait")
        || args.get("boardId").is_some()
        || args.get("sessionId").is_some()
}

pub fn describe(reply: &mut Value) {
    let Some(tools) = reply["tools"].as_array_mut() else {
        return;
    };
    let id = json!({"type":"string","minLength":1,"maxLength":512,"description":"Exact open board ID from canvas_boards. Omit for active window. Never focuses a window."});
    let session = json!({"type":"string","minLength":1,"maxLength":128,"description":"Pin an opening session from canvas_boards. Requires boardId. Required for duplicate IDs."});
    for tool in tools.iter_mut() {
        let props = &mut tool["inputSchema"]["properties"];
        props["boardId"] = id.clone();
        props["sessionId"] = session.clone();
    }
    tools.push(json!({"name":"canvas_boards","description":"List accessible open boards, session IDs and revisions without changing focus or reading content.",
        "inputSchema":{"type":"object","properties":{},"additionalProperties":false},"annotations":{"readOnlyHint":true}}));
    tools.push(json!({"name":"canvas_wait","description":"Wait for a document revision change (including persisted control interactions). Returns changed or timeout. Re-read the relevant IDs to verify a choice.",
        "inputSchema":{"type":"object","properties":{"boardId":id,"sessionId":session,
            "baseRevision":{"type":"string","minLength":1},"timeoutMs":{"type":"integer","minimum":1,"maximum":10000,"default":5000}},
            "required":["boardId","baseRevision"],"additionalProperties":false},"annotations":{"readOnlyHint":true}}));
}

fn invalid(msg: &str) -> Failure {
    Failure::new("INVALID", msg)
}
fn missing() -> Failure {
    Failure::new(
        "NOT_FOUND",
        "Board or session unavailable. Refresh canvas_boards.",
    )
}

// A window can be recycled or protected after the initial lookup. Check again
// before reporting changes. The renderer checks identity at execution time too.
async fn accessible(w: &ProjectWindow) -> Result<bool, Failure> {
    if w.hidden_for_pins.load(Ordering::Acquire) {
        return Ok(false);
    }
    // Autosave briefly locks the binding. Wait out that race, but don't let
    // a native save dialog stall the directory or other editor queues.
    let files = tokio::time::timeout(Duration::from_millis(350), w.files.lock())
        .await
        .map_err(|_| Failure::new("BUSY", "Window is changing files"))?;
    Ok(!files.current.as_ref().is_some_and(|f| f.encrypted())
        && !files.pending.as_ref().is_some_and(|p| p.file.encrypted()))
}

async fn find(
    windows: &Workbenches,
    id: &str,
    session: Option<&str>,
) -> Result<(Arc<ProjectWindow>, Board), Failure> {
    let mut found = None;
    for window in windows.board_windows() {
        let Some(b) = window.board.0.borrow().clone() else {
            continue;
        };
        if b.board_id != id
            || session.is_some_and(|s| s != b.session_id)
            || !accessible(&window).await?
        {
            continue;
        }
        if found.is_some() {
            return Err(Failure::new(
                "CONFLICT",
                "More than one window has this board ID. Pass sessionId from canvas_boards.",
            ));
        }
        found = Some((window, b));
    }
    found.ok_or_else(missing)
}

// Leave pipe slots available for short commands even with many observers.
static WAITERS: Semaphore = Semaphore::const_new(pipe::CAPACITY / 2);
async fn wait(w: &ProjectWindow, board: &Board, args: &Value) -> Result<Value, Failure> {
    let base = args["baseRevision"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| invalid("Expected baseRevision"))?;
    let ms = args
        .get("timeoutMs")
        .map_or(Some(5000), Value::as_u64)
        .filter(|t| (1..=10000).contains(t))
        .ok_or_else(|| invalid("Expected timeoutMs from 1 to 10000"))?;
    if args
        .as_object()
        .unwrap()
        .keys()
        .any(|k| !matches!(k.as_str(), "baseRevision" | "timeoutMs"))
    {
        return Err(invalid("Unknown canvas_wait option"));
    }
    let counter = |revision: &str| {
        revision
            .rsplit_once('.')
            .filter(|(id, _)| *id == board.session_id)
            .and_then(|(_, n)| n.parse::<u64>().ok())
    };
    let Some(since) = counter(base) else {
        return Err(Failure::new(
            "STALE",
            "Revision belongs to another board session",
        ));
    };
    let _permit = WAITERS
        .try_acquire()
        .map_err(|_| Failure::new("BUSY", "Too many concurrent waits"))?;
    let mut changes = w.board.0.subscribe();
    let _ = tokio::time::timeout(
        Duration::from_millis(ms),
        changes.wait_for(|current| {
            current.as_ref().is_none_or(|b| {
                b.board_id != board.board_id || counter(&b.revision).is_none_or(|n| n > since)
            })
        }),
    )
    .await;
    if !accessible(w).await? {
        return Err(missing());
    }
    let current = changes.borrow().clone().ok_or_else(missing)?;
    if current.board_id != board.board_id || current.session_id != board.session_id {
        return Err(missing());
    }
    if counter(&current.revision).is_none_or(|n| n < since) {
        return Err(Failure::new("STALE", "Revision is ahead of this session"));
    }
    Ok(
        json!({"ok":true,"boardId":board.board_id,"sessionId":board.session_id,
        "revision":current.revision,"event":if current.revision==base {"timeout"} else {"changed"}}),
    )
}

pub async fn dispatch(windows: &Workbenches, name: &str, args: &Value) -> Result<Value, Failure> {
    if !name.starts_with("canvas_") || name.len() > 128 || !args.is_object() {
        return Err(invalid("Invalid canvas call"));
    }
    if name == "canvas_boards" {
        if !args.as_object().unwrap().is_empty() {
            return Err(invalid("canvas_boards takes no arguments"));
        }
        let available = futures_util::future::join_all(windows.board_windows().into_iter().map(
            |window| async move {
                if !accessible(&window).await.unwrap_or(false) {
                    return None;
                }
                let current = window.board.0.borrow().clone();
                current
            },
        ))
        .await;
        let boards: Vec<_> = available.into_iter().flatten().collect();
        return Ok(json!({"ok":true,"boards":boards}));
    }
    let id = args["boardId"]
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 512)
        .ok_or_else(|| invalid("Expected boardId"))?;
    let session = args
        .get("sessionId")
        .map(|s| {
            s.as_str()
                .filter(|s| !s.is_empty() && s.len() <= 128)
                .ok_or_else(|| invalid("Expected sessionId"))
        })
        .transpose()?;
    let (window, board) = find(windows, id, session).await?;
    let mut arguments = args.clone();
    let fields = arguments.as_object_mut().unwrap();
    fields.remove("boardId");
    fields.remove("sessionId");
    if name == "canvas_wait" {
        return wait(&window, &board, &arguments).await;
    }
    let job = json!({"name":name,"arguments":arguments,"boardId":id,"sessionId":board.session_id});
    Ok(window
        .queue
        .submit("call", job, pipe::COMMAND_TIMEOUT)
        .await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn register(windows: &Workbenches, label: &str) -> Arc<ProjectWindow> {
        assert!(windows.register(label.into()));
        let window = windows.get(label).unwrap();
        window.board.0.send_replace(Some(Board {
            board_id: "same".into(),
            session_id: label.into(),
            revision: format!("{label}.0"),
            title: "未命名".into(),
        }));
        window
    }

    #[test]
    fn duplicate_ids_require_a_session_and_closed_targets_never_fall_back() {
        pipe::runtime().unwrap().block_on(async {
            let windows = Workbenches::default();
            let one = register(&windows, "one");
            let two = register(&windows, "two");
            assert_eq!(
                find(&windows, "same", None).await.err().unwrap().code,
                "CONFLICT"
            );
            assert!(Arc::ptr_eq(
                &one,
                &find(&windows, "same", Some("one")).await.unwrap().0
            ));
            windows.remove("one");
            assert!(one.board.0.borrow().is_none());
            assert_eq!(
                find(&windows, "same", Some("one"))
                    .await
                    .err()
                    .unwrap()
                    .code,
                "NOT_FOUND"
            );
            assert!(Arc::ptr_eq(
                &two,
                &find(&windows, "same", None).await.unwrap().0
            ));
            two.hidden_for_pins.store(true, Ordering::Release);
            assert!(find(&windows, "same", None).await.is_err());
        });
    }

    #[test]
    fn a_brief_save_does_not_drop_a_board_or_its_waiter() {
        pipe::runtime().unwrap().block_on(async {
            let windows = Workbenches::default();
            let one = register(&windows, "one");
            let saving = tokio::spawn(async move {
                let _lock = one.files.lock().await;
                tokio::time::sleep(Duration::from_millis(35)).await;
            });
            tokio::task::yield_now().await;
            let result = dispatch(
                &windows,
                "canvas_wait",
                &json!({"boardId":"same","baseRevision":"one.0","timeoutMs":5}),
            )
            .await
            .unwrap();
            assert_eq!(result["event"], "timeout");
            saving.await.unwrap();
        });
    }

    #[test]
    fn waits_do_not_miss_changes_or_survive_window_reuse() {
        pipe::runtime().unwrap().block_on(async {
            let windows = Arc::new(Workbenches::default());
            let one = register(&windows, "one");
            let args = json!({"baseRevision":"one.0","boardId":"same","timeoutMs":2000});
            let mut updated = one.board.0.borrow().clone().unwrap();
            updated.revision = "one.1".into();
            one.board.0.send_replace(Some(updated));
            assert_eq!(
                dispatch(&windows, "canvas_wait", &args).await.unwrap()["event"],
                "changed"
            );
            for args in [
                json!({"boardId":null}),
                json!({"sessionId":"one"}),
                json!({"boardId":"same","sessionId":""}),
            ] {
                assert_eq!(
                    dispatch(&windows, "canvas_read", &args)
                        .await
                        .unwrap_err()
                        .code,
                    "INVALID"
                );
            }
            let watcher = windows.clone();
            let pending = tokio::spawn(async move {
                dispatch(
                    &watcher,
                    "canvas_wait",
                    &json!({"baseRevision":"one.1","boardId":"same","timeoutMs":2000}),
                )
                .await
            });
            tokio::time::timeout(Duration::from_secs(1), async {
                while one.board.0.receiver_count() == 0 {
                    tokio::task::yield_now().await;
                }
            })
            .await
            .unwrap();
            windows.remove("one");
            register(&windows, "one");
            assert_eq!(pending.await.unwrap().unwrap_err().code, "NOT_FOUND");
        });
    }
}
