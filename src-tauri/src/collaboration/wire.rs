//! The invitation secret never crosses the socket. A fresh pair of challenges
//! derives two traffic keys. Counter zero in each direction proves possession.
use ring::{
    aead, hkdf,
    rand::{SecureRandom, SystemRandom},
};
use std::io;
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::TcpStream,
};

const PROTOCOL: &[u8] = b"MGCanvas/1";
// The first eight bytes of each 32-byte challenge advertise a single set of
// extensions. The remaining 192 random bits are fresh for every attempt. Both
// challenges are bound to the authenticated transcript, including these bytes.
const EXTENSIONS: &[u8; 8] = b"MGC/rt01";
const DEFLATE: u8 = 0xff; // Impossible first byte of a legacy UTF-8 frame.
const COMPRESS_AT: usize = 2048;
const TAG: usize = 16;
pub const MAX_FRAME: usize = 1024 * 1024;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid collaboration frame")
}

pub fn random() -> io::Result<[u8; 32]> {
    let mut bytes = [0; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| invalid())?;
    Ok(bytes)
}

pub struct Direction {
    key: aead::LessSafeKey,
    seq: u64,
    realtime: bool,
}

impl Direction {
    fn new(prk: &hkdf::Prk, label: &[u8]) -> io::Result<Self> {
        let mut bytes = [0; 32];
        prk.expand(&[PROTOCOL, label], hkdf::HKDF_SHA256)
            .and_then(|okm| okm.fill(&mut bytes))
            .map_err(|_| invalid())?;
        let key = aead::UnboundKey::new(&aead::CHACHA20_POLY1305, &bytes).map_err(|_| invalid())?;
        Ok(Self {
            key: aead::LessSafeKey::new(key),
            seq: 0,
            realtime: false,
        })
    }

    fn nonce(&mut self) -> io::Result<aead::Nonce> {
        let mut bytes = [0; 12];
        bytes[4..].copy_from_slice(&self.seq.to_be_bytes());
        self.seq = self.seq.checked_add(1).ok_or_else(invalid)?;
        Ok(aead::Nonce::assume_unique_for_key(bytes))
    }

    pub async fn send(
        &mut self,
        stream: &mut (impl AsyncWrite + Unpin),
        data: &[u8],
    ) -> io::Result<()> {
        if data.len() > MAX_FRAME {
            return Err(invalid());
        }
        let compressed;
        let data = if self.realtime && data.len() >= COMPRESS_AT {
            compressed = compress(data);
            compressed.as_deref().unwrap_or(data)
        } else {
            data
        };
        let mut frame = Vec::with_capacity(data.len() + TAG + 4);
        frame.extend_from_slice(&(data.len() as u32).to_be_bytes());
        frame.extend_from_slice(data);
        let nonce = self.nonce()?;
        let tag = self
            .key
            .seal_in_place_separate_tag(nonce, aead::Aad::from(PROTOCOL), &mut frame[4..])
            .map_err(|_| invalid())?;
        frame.extend_from_slice(tag.as_ref());
        stream.write_all(&frame).await?;
        stream.flush().await
    }

    pub async fn read(&mut self, stream: &mut (impl AsyncRead + Unpin)) -> io::Result<String> {
        let size = stream.read_u32().await? as usize;
        if size > MAX_FRAME || self.seq == 0 && size != 0 {
            return Err(invalid());
        }
        let mut data = vec![0; size + TAG];
        stream.read_exact(&mut data).await?;
        let nonce = self.nonce()?;
        self.key
            .open_in_place(nonce, aead::Aad::from(PROTOCOL), &mut data)
            .map_err(|_| invalid())?;
        data.truncate(size);
        if self.realtime && data.first() == Some(&DEFLATE) {
            data = miniz_oxide::inflate::decompress_to_vec_with_limit(&data[1..], MAX_FRAME)
                .map_err(|_| invalid())?;
            if data.is_empty() {
                return Err(invalid());
            }
        }
        String::from_utf8(data).map_err(|_| invalid())
    }
}

// Compress each record independently before encryption. Never retain a
// dictionary between messages or pay expansion on incompressible payloads.
fn compress(data: &[u8]) -> Option<Vec<u8>> {
    let mut packed = miniz_oxide::deflate::compress_to_vec(data, 1);
    if packed.len() + 1 >= data.len() - data.len() / 20 {
        return None;
    }
    packed.insert(0, DEFLATE);
    Some(packed)
}

pub struct Connection<S = TcpStream> {
    pub socket: S,
    pub rx: Direction,
    pub tx: Direction,
}

impl<S> Connection<S> {
    pub fn realtime(&self) -> bool {
        self.rx.realtime
    }
}

#[test]
fn authenticated_records_reject_modified_replayed_and_wrong_direction_data() {
    mg_canvas_desktop::desktop_control::pipe::runtime()
        .unwrap()
        .block_on(async {
            let prk = hkdf::Salt::new(hkdf::HKDF_SHA256, &[1; 64]).extract(&[2; 32]);
            let direction = || Direction::new(&prk, b"guest").unwrap();
            let (mut tx, mut rx) = (direction(), direction());
            let mut hello = Vec::new();
            tx.send(&mut hello, &[]).await.unwrap();
            rx.read(&mut hello.as_slice()).await.unwrap();
            let mut record = Vec::new();
            tx.send(&mut record, b"canvas").await.unwrap();
            assert_eq!(rx.read(&mut record.as_slice()).await.unwrap(), "canvas");
            assert!(rx.read(&mut record.as_slice()).await.is_err());
            let mut fresh = direction();
            fresh.read(&mut hello.as_slice()).await.unwrap();
            record[4] ^= 1;
            assert!(fresh.read(&mut record.as_slice()).await.is_err());
            let mut other = Direction::new(&prk, b"host").unwrap();
            assert!(other.read(&mut hello.as_slice()).await.is_err());
        });
}

pub async fn handshake(socket: TcpStream, token: &[u8; 32], host: bool) -> io::Result<Connection> {
    negotiate(socket, token, host, true).await
}

#[test]
fn negotiated_compression_and_mixed_version_connections() {
    mg_canvas_desktop::desktop_control::pipe::runtime()
        .unwrap()
        .block_on(async {
            for (guest_offer, host_offer) in [(false, true), (true, false), (true, true)] {
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                let addr = listener.local_addr().unwrap();
                let task = tokio::spawn(async move {
                    let (socket, _) = listener.accept().await.unwrap();
                    negotiate(socket, &[4; 32], true, host_offer).await.unwrap()
                });
                let mut guest = negotiate(
                    TcpStream::connect(addr).await.unwrap(),
                    &[4; 32],
                    false,
                    guest_offer,
                )
                .await
                .unwrap();
                guest.tx.send(&mut guest.socket, &[]).await.unwrap();
                let mut host = task.await.unwrap();
                let enabled = guest_offer && host_offer;
                assert_eq!(guest.realtime(), enabled);
                assert_eq!(host.realtime(), enabled);
                let data = ".共享节点🖊".repeat(10000);
                let mut record = Vec::new();
                host.tx.send(&mut record, data.as_bytes()).await.unwrap();
                if enabled {
                    assert!(record.len() < data.len() / 10);
                } else {
                    assert_eq!(record.len(), data.len() + TAG + 4);
                }
                assert_eq!(guest.rx.read(&mut record.as_slice()).await.unwrap(), data);
                if enabled {
                    let oversized = compress(&vec![0; MAX_FRAME + 1]).unwrap();
                    // Inject validly authenticated data whose expansion exceeds the limit.
                    host.tx.realtime = false;
                    let mut record = Vec::new();
                    host.tx.send(&mut record, &oversized).await.unwrap();
                    assert!(guest.rx.read(&mut record.as_slice()).await.is_err());
                }
            }
        });
}

async fn negotiate(
    socket: TcpStream,
    token: &[u8; 32],
    host: bool,
    offer: bool,
) -> io::Result<Connection> {
    socket.set_nodelay(true)?;
    exchange(socket, token, host, offer).await
}

pub async fn web_handshake<S: AsyncRead + AsyncWrite + Unpin>(
    socket: S,
    token: &[u8; 32],
) -> io::Result<Connection<S>> {
    let mut connection = exchange(socket, token, true, true).await?;
    if !connection.realtime() {
        return Err(invalid());
    }
    // Browsers use the realtime preview channel but don't need a raw DEFLATE decoder.
    connection.tx.realtime = false;
    Ok(connection)
}

async fn exchange<S: AsyncRead + AsyncWrite + Unpin>(
    mut socket: S,
    token: &[u8; 32],
    host: bool,
    offer: bool,
) -> io::Result<Connection<S>> {
    let mut challenge = [0; 64];
    if host {
        let mut magic = [0; PROTOCOL.len()];
        socket.read_exact(&mut magic).await?;
        if magic != PROTOCOL {
            return Err(invalid());
        }
        socket.read_exact(&mut challenge[..32]).await?;
        challenge[32..].copy_from_slice(&random()?);
        if offer && challenge.starts_with(EXTENSIONS) {
            challenge[32..40].copy_from_slice(EXTENSIONS);
        }
        socket.write_all(&challenge[32..]).await?;
    } else {
        challenge[..32].copy_from_slice(&random()?);
        if offer {
            challenge[..8].copy_from_slice(EXTENSIONS);
        }
        socket
            .write_all(&[PROTOCOL, &challenge[..32]].concat())
            .await?;
        socket.read_exact(&mut challenge[32..]).await?;
    }
    let prk = hkdf::Salt::new(hkdf::HKDF_SHA256, &challenge).extract(token);
    let mut from_host = Direction::new(&prk, b"host")?;
    let mut from_guest = Direction::new(&prk, b"guest")?;
    let realtime =
        offer && challenge.starts_with(EXTENSIONS) && challenge[32..].starts_with(EXTENSIONS);
    from_host.realtime = realtime;
    from_guest.realtime = realtime;
    if host {
        from_host.send(&mut socket, &[]).await?;
        from_guest.read(&mut socket).await?;
        Ok(Connection {
            socket,
            rx: from_guest,
            tx: from_host,
        })
    } else {
        // Only the winning candidate sends its proof, so a dual-stack join produces one member.
        from_host.read(&mut socket).await?;
        Ok(Connection {
            socket,
            rx: from_host,
            tx: from_guest,
        })
    }
}
