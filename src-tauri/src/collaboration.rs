//! One transport per workbench. Only authenticated application frames reach the editor.
mod invite;
mod ports;
mod preview;
#[cfg(any(windows, target_os = "macos"))]
mod router;
#[cfg(test)]
mod tests;
mod web;
mod wire;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
pub use invite::Invite;
use preview::Preview;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{mpsc, Semaphore},
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use wire::Connection;

const CLOSED: &str = "共享已结束。";
const MAX_CONNECTIONS: usize = 16;
const HANDSHAKE: Duration = Duration::from_secs(4);
const IO_TIMEOUT: Duration = Duration::from_secs(35);
struct Peer {
    reliable: mpsc::Sender<String>,
    preview: Option<Arc<Preview>>,
    ready: bool,
    last: Option<Arc<str>>,
}
type Peers = Arc<Mutex<HashMap<u32, Peer>>>;

fn fanout(peers: &HashMap<u32, Peer>, member: u32, sample: Arc<str>) {
    for (&id, peer) in peers {
        if id != member && peer.ready {
            if let Some(preview) = &peer.preview {
                preview.push(member, sample.clone());
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Pending,
    Cancel,
    Open {
        link: String,
    },
    #[cfg(any(windows, target_os = "macos"))]
    OpenLocal {
        id: String,
    },
    Host {
        id: String,
        #[serde(default, rename = "localOnly")]
        local_only: bool,
        forward: Option<String>,
    },
    #[cfg(any(windows, target_os = "macos"))]
    Mapping {
        id: String,
        enabled: bool,
    },
    Forward {
        id: String,
        address: String,
    },
    Join {
        id: String,
    },
    Send {
        id: String,
        peer: u32,
        data: String,
    },
    Preview {
        id: String,
        member: u32,
        data: String,
    },
    View {
        id: String,
        member: u32,
        recipients: Vec<u32>,
        data: String,
    },
    Ready {
        id: String,
        peer: u32,
    },
    Receive {
        id: String,
    },
    Disconnect {
        id: String,
        peer: u32,
    },
    Stop {
        id: String,
    },
}

#[derive(Serialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Event {
    Connected {
        peer: u32,
        realtime: bool,
        web: bool,
        ip: Option<String>,
        #[serde(rename = "localIp")]
        local_ip: Option<String>,
    },
    Data {
        peer: u32,
        data: String,
    },
    Preview {
        peer: u32,
        data: String,
    },
    View {
        peer: u32,
        data: String,
    },
    #[serde(skip)]
    Latest {
        slot: Arc<Mutex<Option<Event>>>,
    },
    Left {
        peer: u32,
    },
    #[cfg(any(windows, target_os = "macos"))]
    Mapping {
        report: router::Report,
    },
}

struct Host {
    invite: Invite,
    _port: Arc<ports::Port>,
    #[cfg(any(windows, target_os = "macos"))]
    events: mpsc::WeakSender<Event>,
    #[cfg(any(windows, target_os = "macos"))]
    mapping: Option<mpsc::Sender<bool>>,
}

struct Session {
    id: String,
    host: Option<Host>,
    peers: Peers,
    events: Arc<tokio::sync::Mutex<mpsc::Receiver<Event>>>,
    task: JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Default)]
pub struct Sharing {
    invitation: Mutex<Option<Invite>>,
    session: Mutex<Option<Session>>,
}

enum Mode {
    Host {
        local_only: bool,
        forward: Option<invite::Forward>,
    },
    Join(Invite),
}

fn parse_forward(address: &str) -> Result<invite::Forward, &'static str> {
    invite::Forward::parse(address)
        .ok_or("请填写域名或 IP 和 1024–65535 的外部 TCP 端口，例如 frp.example.com:6000。")
}

fn forwarded(base: &Invite, forward: invite::Forward) -> Value {
    let mut invite = base.clone();
    invite.forward = Some(forward);
    json!({"link":invite.url(),"forward":invite.forward})
}

impl Sharing {
    #[cfg(any(windows, target_os = "macos"))]
    pub fn active(&self) -> bool {
        self.session.lock().unwrap().is_some()
    }

    pub fn invite(&self, invitation: Invite) {
        *self.invitation.lock().unwrap() = Some(invitation);
    }

    #[cfg(any(windows, target_os = "macos"))]
    pub fn has_invitation(&self) -> bool {
        self.invitation.lock().unwrap().is_some()
    }

    #[cfg(any(windows, target_os = "macos", test))]
    pub fn local_member(&self, id: &str) -> Result<Invite, String> {
        self.current(id, |session| {
            session
                .host
                .as_ref()
                .map(|host| Invite::loopback(host.invite.port, host.invite.key))
        })?
        .ok_or_else(|| CLOSED.into())
    }

    pub fn reset(&self) {
        self.session.lock().unwrap().take();
    }

    fn start(&self, id: String, mode: Mode) -> Result<Value, String> {
        let mut current = self.session.lock().unwrap();
        if current.is_some() || id.is_empty() || id.len() > 64 {
            return Err("此窗口已在共享中。".into());
        }
        let peers = Peers::default();
        let (events, rx) = mpsc::channel(32);
        let (task, info, host) = match mode {
            Mode::Host {
                local_only,
                forward,
            } => {
                if local_only && forward.is_some() {
                    return Err("仅网络共享的主持窗口可以填写外部地址。".into());
                }
                let (server, dual, reservation) = ports::listener(local_only)?;
                let port = reservation.number();
                let key = wire::random().map_err(|_| "无法生成临时密钥。")?;
                let web_key = wire::random().map_err(|_| "无法生成临时密钥。")?;
                let invite = if local_only {
                    Invite::loopback(port, key)
                } else {
                    Invite::local(port, dual, key)?
                };
                let info = json!({"link":(!local_only).then(|| invite.url()),"port":port,
                                  "webToken":URL_SAFE_NO_PAD.encode(web_key),
                                  "ips":invite.ips,"localOnly":local_only,
                                  "manual":forward.map(|f| forwarded(&invite,f))});
                let host = Host {
                    invite,
                    _port: reservation,
                    #[cfg(any(windows, target_os = "macos"))]
                    events: events.downgrade(),
                    #[cfg(any(windows, target_os = "macos"))]
                    mapping: None,
                };
                (
                    tokio::spawn(serve(server, key, web_key, peers.clone(), events)),
                    info,
                    Some(host),
                )
            }
            Mode::Join(invite) => {
                let outgoing = peers.clone();
                let task = tokio::spawn(async move {
                    if let Ok(Ok(connection)) =
                        timeout(Duration::from_secs(15), connect(invite)).await
                    {
                        let ips = addresses(&connection.socket);
                        run_peer(0, connection, false, ips, outgoing, events).await;
                    }
                });
                (task, Value::Null, None)
            }
        };
        *current = Some(Session {
            id,
            host,
            peers,
            events: Arc::new(tokio::sync::Mutex::new(rx)),
            task,
        });
        Ok(info)
    }

    fn current<T>(&self, id: &str, read: impl FnOnce(&mut Session) -> T) -> Result<T, String> {
        let mut session = self.session.lock().unwrap();
        session
            .as_mut()
            .filter(|s| s.id == id)
            .map(read)
            .ok_or_else(|| CLOSED.into())
    }

    pub async fn handle(&self, action: Action) -> Result<Value, String> {
        match action {
            Action::Pending => {
                if let Some(invite) = self.invitation.lock().unwrap().as_ref() {
                    return Ok(
                        json!({"port":invite.port,"ips":invite.ips,"external":invite.external,"forward":invite.forward,
                                     "localOnly":invite.ips[0].is_loopback()}),
                    );
                }
            }
            Action::Cancel => {
                self.invitation.lock().unwrap().take();
            }
            Action::Open { .. } => return Err(invite::INVALID.into()),
            #[cfg(any(windows, target_os = "macos"))]
            Action::OpenLocal { .. } => return Err(invite::INVALID.into()),
            Action::Host {
                id,
                local_only,
                forward,
            } => {
                // A malformed manual address must not start a listener.
                let forward = forward.as_deref().map(parse_forward).transpose()?;
                return self.start(
                    id,
                    Mode::Host {
                        local_only,
                        forward,
                    },
                );
            }
            Action::Forward { id, address } => {
                let forward = parse_forward(&address)?;
                return self.current(&id, |session| {
                    let host = session
                        .host
                        .as_ref()
                        .filter(|h| !h.invite.ips[0].is_loopback())
                        .ok_or_else(|| "仅网络共享的主持窗口可以填写外部地址。".to_owned())?;
                    Ok(forwarded(&host.invite, forward))
                })?;
            }
            #[cfg(any(windows, target_os = "macos"))]
            Action::Mapping { id, enabled } => {
                self.current(&id, |session| {
                    let host = session
                        .host
                        .as_mut()
                        .filter(|h| !h.invite.ips[0].is_loopback())
                        .ok_or("仅网络共享的主持窗口可以设置路由器映射。")?;
                    let tx = host.mapping.get_or_insert_with(|| {
                        router::spawn(host.invite.clone(), host._port.clone(), host.events.clone())
                    });
                    tx.try_send(enabled)
                        .map_err(|_| "正在更新路由器映射，请稍后重试。")
                })??;
            }
            Action::Join { id } => {
                let invite = self
                    .invitation
                    .lock()
                    .unwrap()
                    .take()
                    .ok_or(invite::INVALID)?;
                return self.start(id, Mode::Join(invite));
            }
            Action::Stop { id } => {
                let mut session = self.session.lock().unwrap();
                if session.as_ref().is_some_and(|s| s.id == id) {
                    session.take();
                }
            }
            Action::Receive { id } => {
                let events = self.current(&id, |s| s.events.clone())?;
                // Wait for the first event only. Drain a bounded burst in FIFO
                // order without an IPC round trip for every pointer or chunk.
                let mut rx = events.lock().await;
                let mut event = rx.recv().await.ok_or(CLOSED)?;
                let mut batch = Vec::new();
                let mut bytes = 0;
                loop {
                    if let Event::Latest { slot } = event {
                        event = slot.lock().unwrap().take().ok_or(CLOSED)?;
                    }
                    if let Event::Data { data, .. }
                    | Event::Preview { data, .. }
                    | Event::View { data, .. } = &event
                    {
                        bytes += data.len();
                    }
                    batch.push(event);
                    if batch.len() >= 32 || bytes >= 256 * 1024 {
                        break;
                    }
                    match rx.try_recv() {
                        Ok(next) => event = next,
                        Err(_) => break,
                    }
                }
                drop(rx);
                return Ok(json!(batch));
            }
            Action::Disconnect { id, peer } => {
                self.current(&id, |s| {
                    s.peers.lock().unwrap().remove(&peer);
                })?;
            }
            Action::Send { id, peer, data } => {
                if data.is_empty() || data.starts_with('~') || data.len() > wire::MAX_FRAME {
                    return Err("共享数据过长。".into());
                }
                let tx = self
                    .current(&id, |s| {
                        s.peers
                            .lock()
                            .unwrap()
                            .get(&peer)
                            .map(|p| p.reliable.clone())
                    })?
                    .ok_or(CLOSED)?;
                timeout(IO_TIMEOUT, tx.send(data))
                    .await
                    .map_err(|_| CLOSED)?
                    .map_err(|_| CLOSED)?;
            }
            Action::Preview { id, member, data } => {
                if data.len() > preview::MAX_SAMPLE || !data.starts_with('[') {
                    return Err("指针数据无效。".into());
                }
                self.current(&id, |s| {
                    fanout(&s.peers.lock().unwrap(), member, data.into());
                })?;
            }
            Action::View {
                id,
                member,
                recipients,
                data,
            } => {
                if recipients.len() > MAX_CONNECTIONS
                    || data.len() > preview::MAX_VIEW
                    || !data.starts_with('[')
                {
                    return Err("视野数据无效。".into());
                }
                let sample: Arc<str> = data.into();
                self.current(&id, |s| {
                    let peers = s.peers.lock().unwrap();
                    for id in recipients {
                        if let Some(peer) = peers.get(&id).filter(|p| p.ready) {
                            if let Some(preview) = &peer.preview {
                                preview.push_view(member, sample.clone());
                            }
                        }
                    }
                })?;
            }
            Action::Ready { id, peer } => {
                self.current(&id, |s| {
                    let mut peers = s.peers.lock().unwrap();
                    let Some(target) = peers.get_mut(&peer) else {
                        return;
                    };
                    if target.ready {
                        return;
                    }
                    target.ready = true;
                    let Some(preview) = target.preview.clone() else {
                        return;
                    };
                    for (&member, source) in peers.iter() {
                        if member != peer {
                            if let Some(last) = &source.last {
                                preview.push(member, last.clone());
                            }
                        }
                    }
                })?;
            }
        }
        Ok(Value::Null)
    }
}

async fn serve(
    server: TcpListener,
    key: [u8; 32],
    web_key: [u8; 32],
    peers: Peers,
    events: mpsc::Sender<Event>,
) {
    let mut clients = JoinSet::new();
    let members = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let next_member = Arc::new(AtomicU32::new(1));
    loop {
        let Ok((mut socket, _)) = server.accept().await else {
            return;
        };
        while clients.try_join_next().is_some() {}
        // Asset downloads and idle browser preconnects aren't room members.
        if clients.len() >= MAX_CONNECTIONS + 12 {
            continue;
        }
        let members = members.clone();
        let next_member = next_member.clone();
        let peers = peers.clone();
        let events = events.clone();
        clients.spawn(async move {
            let ips = addresses(&socket);
            let request = timeout(HANDSHAKE, async {
                let mut first = [0];
                socket.peek(&mut first).await?;
                match first[0] {
                    b'M' => Ok(None),
                    b'G' => web::request(&mut socket).await.map(Some),
                    _ => Err(io::Error::from(io::ErrorKind::InvalidData)),
                }
            })
            .await;
            let request = match request {
                Ok(Ok(Some(request))) if request.uri().path() != "/socket" => {
                    let _ = timeout(IO_TIMEOUT, web::respond(socket, request)).await;
                    return;
                }
                Ok(Ok(request)) => request,
                _ => return,
            };
            let Ok(_member) = members.try_acquire() else {
                return;
            };
            let next = || next_member.fetch_add(1, Ordering::Relaxed);
            if let Some(request) = request {
                let handshake = async {
                    let stream = web::upgrade(socket, request).await?;
                    wire::web_handshake(stream, &web_key).await
                };
                if let Ok(Ok(connection)) = timeout(HANDSHAKE, handshake).await {
                    run_peer(next(), connection, true, ips, peers, events).await;
                }
            } else if let Ok(Ok(connection)) =
                timeout(HANDSHAKE, wire::handshake(socket, &key, true)).await
            {
                run_peer(next(), connection, false, ips, peers, events).await;
            }
        });
    }
}

async fn connect(invite: Invite) -> io::Result<Connection> {
    if let Some(forward) = &invite.forward {
        // Give an explicitly requested relay priority over local routes. Bound
        // resolution and the handshake so a stale proxy still permits LAN use.
        if let Ok(Ok(connection)) = timeout(Duration::from_secs(6), async {
            try_endpoints(forward.resolve().await, invite.key).await
        })
        .await
        {
            return Ok(connection);
        }
    }
    try_endpoints(invite.endpoints(), invite.key).await
}

async fn try_endpoints(
    addresses: Vec<std::net::SocketAddr>,
    key: [u8; 32],
) -> io::Result<Connection> {
    let mut candidates = addresses.into_iter();
    let mut attempts = JoinSet::new();
    loop {
        while attempts.len() < 6 {
            let Some(addr) = candidates.next() else {
                break;
            };
            attempts.spawn(timeout(HANDSHAKE, async move {
                let socket = TcpStream::connect(addr).await?;
                wire::handshake(socket, &key, false).await
            }));
        }
        match attempts.join_next().await {
            Some(Ok(Ok(Ok(mut connection)))) => {
                connection.tx.send(&mut connection.socket, &[]).await?;
                return Ok(connection);
            }
            None => return Err(io::Error::other("No reachable peer")),
            _ => {}
        }
    }
}

fn addresses(socket: &TcpStream) -> (Option<String>, Option<String>) {
    let address = |addr: io::Result<std::net::SocketAddr>| {
        addr.ok().map(|a| a.ip().to_canonical().to_string())
    };
    (address(socket.peer_addr()), address(socket.local_addr()))
}

async fn run_peer<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static>(
    peer: u32,
    connection: Connection<S>,
    web: bool,
    (ip, local_ip): (Option<String>, Option<String>),
    peers: Peers,
    events: mpsc::Sender<Event>,
) {
    let realtime = connection.realtime();
    let Connection {
        socket,
        mut rx,
        mut tx,
    } = connection;
    let (mut read, mut write) = tokio::io::split(socket);
    let (out, mut outgoing) = mpsc::channel::<String>(3);
    let preview = realtime.then(|| Arc::new(Preview::new(&out)));
    peers.lock().unwrap().insert(
        peer,
        Peer {
            reliable: out,
            preview: preview.clone(),
            // Do not consume a joining member's bandwidth with previews until
            // they have validated and opened the initial document.
            ready: peer == 0,
            last: None,
        },
    );
    if events
        .send(Event::Connected {
            peer,
            realtime,
            web,
            ip,
            local_ip,
        })
        .await
        .is_err()
    {
        return;
    }
    let incoming = events.clone();
    let mut tasks = JoinSet::new();
    let feedback = preview.clone();
    let recipients = peers.clone();
    tasks.spawn(async move {
        let pointer = Arc::new(Mutex::new(None));
        let view = Arc::new(Mutex::new(None));
        while let Ok(Ok(mut data)) = timeout(IO_TIMEOUT, rx.read(&mut read)).await {
            if data.is_empty() {
                continue;
            }
            let event = if data.starts_with('~') {
                let Some(ref feedback) = feedback else { break };
                if feedback.receive(&data).is_err() {
                    break;
                }
                if data.len() == 2 {
                    continue;
                }
                data.drain(..2);
                if data.starts_with('V') {
                    // Unlike pointers, only the host UI knows which recipients
                    // negotiated views and who is following this connection.
                    data.remove(0);
                    let limit = if peer == 0 {
                        preview::MAX_VIEWS
                    } else {
                        preview::MAX_VIEW + 2
                    };
                    if data.len() > limit {
                        break;
                    }
                    Event::View { peer, data }
                } else if peer == 0 {
                    Event::Preview { peer, data }
                } else {
                    // A slow or backgrounded host UI must not stall pointer
                    // delivery between guests. Never relay document messages.
                    let Some(sample) = preview::guest_sample(peer, &data) else {
                        break;
                    };
                    let mut peers = recipients.lock().unwrap();
                    let Some(source) = peers.get_mut(&peer) else {
                        break;
                    };
                    source.last = Some(sample.clone());
                    fanout(&peers, peer, sample);
                    drop(peers);
                    Event::Preview { peer, data }
                }
            } else {
                Event::Data { peer, data }
            };
            // A guest sends exactly one source. While the host UI is busy,
            // retain only its latest pointer and camera independently.
            let event = match event {
                Event::Preview { .. } | Event::View { .. } if peer != 0 => {
                    let slot = if matches!(event, Event::View { .. }) {
                        &view
                    } else {
                        &pointer
                    };
                    if slot.lock().unwrap().replace(event).is_some() {
                        continue;
                    }
                    Event::Latest { slot: slot.clone() }
                }
                other => other,
            };
            if incoming.send(event).await.is_err() {
                break;
            }
        }
    });
    tasks.spawn(async move {
        loop {
            let reliable = match timeout(Duration::from_secs(10), outgoing.recv()).await {
                Ok(Some(data)) => (!data.is_empty()).then_some(data),
                Ok(None) => break,
                Err(_) => Some(String::new()),
            };
            // At most one preview batch between consecutive reliable chunks.
            for frame in reliable
                .into_iter()
                .chain(std::iter::once_with(|| preview.as_ref().and_then(|p| p.take())).flatten())
            {
                if !matches!(
                    timeout(IO_TIMEOUT, tx.send(&mut write, frame.as_bytes())).await,
                    Ok(Ok(()))
                ) {
                    return;
                }
            }
        }
    });
    tasks.join_next().await;
    tasks.shutdown().await;
    peers.lock().unwrap().remove(&peer);
    let _ = events.send(Event::Left { peer }).await;
}
