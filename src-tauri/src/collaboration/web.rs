//! The workbench and authenticated collaboration socket share the native port.
//! Never serve a filesystem path or expose a Tauri command over HTTP.
use super::wire;
use futures_util::{future::ready, SinkExt, StreamExt};
use std::{io, sync::OnceLock};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::TcpStream,
};
use tokio_tungstenite::{
    tungstenite::{
        handshake::{
            machine::TryParse,
            server::{create_response, write_response, Request},
        },
        protocol::{Role, WebSocketConfig},
        Message,
    },
    WebSocketStream,
};
use tokio_util::io::{CopyToBytes, SinkWriter, StreamReader};

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid sharing request")
}

fn asset(path: &str) -> Option<(&'static str, Vec<u8>)> {
    let (key, mime) = match path {
        "/join" => ("/index.html", "text/html; charset=utf-8"),
        "/brand-icon.png" => (path, "image/png"),
        "/app/style.css" | "/app/share.css" | "/app/layout-editor.css" => (path, "text/css"),
        _ => {
            let name = path.strip_prefix("/app/")?.strip_suffix(".js")?;
            let name = name.strip_prefix("latex/").unwrap_or(name);
            if name.is_empty()
                || !name
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
            {
                return None;
            }
            (path, "text/javascript")
        }
    };
    // Use the same compiled asset map as the WebView, without the application
    // handle, CSP rewriting for IPC, or the fallback to index.html on a miss.
    static ASSETS: OnceLock<Box<dyn tauri::Assets<tauri::Wry>>> = OnceLock::new();
    let assets = ASSETS.get_or_init(|| {
        #[cfg(target_os = "android")]
        use crate::desktop_context;
        #[cfg(any(windows, target_os = "macos"))]
        use mg_canvas_desktop::desktop_context;
        desktop_context().set_assets(Box::new(tauri::utils::assets::EmbeddedAssets::new(
            Default::default(),
            &[],
            Default::default(),
        )))
    });
    let bytes = assets.get(&key.into())?;
    let data = if path == "/join" {
        std::str::from_utf8(&bytes)
            .ok()?
            .replacen(
                "<head>",
                concat!(
                    "<head><meta name=\"mgcanvas-join\" content=\"",
                    env!("CARGO_PKG_VERSION"),
                    "\">"
                ),
                1,
            )
            .into_bytes()
    } else {
        bytes.into_owned()
    };
    Some((mime, data))
}

pub async fn request(socket: &mut TcpStream) -> io::Result<Request> {
    let mut buffer = vec![0; 16 * 1024];
    let mut used = 0;
    loop {
        let count = socket.read(&mut buffer[used..]).await?;
        if count == 0 {
            return Err(invalid());
        }
        used += count;
        if !buffer[..used].ends_with(b"\r\n\r\n") {
            continue;
        }
        let (size, request) = Request::try_parse(&buffer[..used])
            .map_err(|_| invalid())?
            .ok_or_else(invalid)?;
        let headers = request.headers();
        if size != used
            || request.uri().authority().is_some()
            || request.uri().query().is_some()
            || headers.get_all("host").iter().count() != 1
            || headers.contains_key("transfer-encoding")
            || headers.contains_key("content-length")
        {
            return Err(invalid());
        }
        // Only a canonical hostname/IP and port can enter the browser policy.
        let host = headers["host"].to_str().map_err(|_| invalid())?;
        let origin = format!("http://{host}");
        if tauri::Url::parse(&origin)
            .map_err(|_| invalid())?
            .origin()
            .ascii_serialization()
            != origin
        {
            return Err(invalid());
        }
        return Ok(request);
    }
}

pub async fn respond(mut socket: TcpStream, request: Request) -> io::Result<()> {
    let host = request.headers()["host"].to_str().map_err(|_| invalid())?;
    let path = request.uri().path().to_owned();
    // Large editor modules are compressed in the executable. Keep their
    // decompression off the runtime threads serving active editors.
    let Some((mime, data)) = tokio::task::spawn_blocking(move || asset(&path)).await? else {
        return socket
            .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
            .await;
    };
    let header = format!(
        "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: {mime}\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n\
         Cross-Origin-Resource-Policy: same-origin\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; \
         worker-src blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; \
         font-src 'self' data:; connect-src 'self' ws://{host} blob:; frame-src http: https: blob:; \
         frame-ancestors 'none'; form-action 'none'; base-uri 'none'\r\n\r\n", data.len());
    socket.write_all(header.as_bytes()).await?;
    socket.write_all(&data).await
}

pub async fn upgrade(
    mut socket: TcpStream,
    request: Request,
) -> io::Result<impl AsyncRead + AsyncWrite + Unpin> {
    let headers = request.headers();
    let host = headers["host"].to_str().map_err(|_| invalid())?;
    if headers.get_all("origin").iter().count() != 1
        || headers["origin"] != format!("http://{host}")
    {
        return Err(invalid());
    }
    let response = create_response(&request).map_err(|_| invalid())?;
    let mut bytes = Vec::new();
    write_response(&mut bytes, &response).map_err(|_| invalid())?;
    socket.set_nodelay(true)?;
    socket.write_all(&bytes).await?;
    let limit = Some(wire::MAX_FRAME + 20);
    let config = WebSocketConfig::default()
        .max_frame_size(limit)
        .max_message_size(limit)
        .read_buffer_size(8192)
        .write_buffer_size(0);
    let ws = WebSocketStream::from_raw_socket(socket, Role::Server, Some(config)).await;
    let (outgoing, incoming) = ws.split();
    let read = StreamReader::new(incoming.filter_map(|frame| {
        ready(match frame {
            Ok(Message::Binary(data)) => Some(Ok(data)),
            Ok(Message::Ping(_) | Message::Pong(_)) => None,
            _ => Some(Err(invalid())),
        })
    }));
    let messages = outgoing
        .with(|data| {
            ready(Ok::<_, tokio_tungstenite::tungstenite::Error>(
                Message::Binary(data),
            ))
        })
        .sink_map_err(|_| invalid());
    let write = SinkWriter::new(CopyToBytes::new(messages));
    Ok(tokio::io::join(read, write))
}
