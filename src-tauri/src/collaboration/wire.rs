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
        let mut frame = Vec::with_capacity(data.len() + TAG + 4);
        frame.extend_from_slice(&(data.len() as u32).to_be_bytes());
        frame.extend_from_slice(data);
        let nonce = self.nonce()?;
        let tag = self
            .key
            .seal_in_place_separate_tag(nonce, aead::Aad::from(PROTOCOL), &mut frame[4..])
            .map_err(|_| invalid())?;
        frame.extend_from_slice(tag.as_ref());
        stream.write_all(&frame).await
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
        String::from_utf8(data).map_err(|_| invalid())
    }
}

pub struct Connection {
    pub socket: TcpStream,
    pub rx: Direction,
    pub tx: Direction,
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

pub async fn handshake(
    mut socket: TcpStream,
    token: &[u8; 32],
    host: bool,
) -> io::Result<Connection> {
    socket.set_nodelay(true)?;
    let mut challenge = [0; 64];
    if host {
        let mut magic = [0; PROTOCOL.len()];
        socket.read_exact(&mut magic).await?;
        if magic != PROTOCOL {
            return Err(invalid());
        }
        socket.read_exact(&mut challenge[..32]).await?;
        challenge[32..].copy_from_slice(&random()?);
        socket.write_all(&challenge[32..]).await?;
    } else {
        challenge[..32].copy_from_slice(&random()?);
        socket.write_all(PROTOCOL).await?;
        socket.write_all(&challenge[..32]).await?;
        socket.read_exact(&mut challenge[32..]).await?;
    }
    let prk = hkdf::Salt::new(hkdf::HKDF_SHA256, &challenge).extract(token);
    let mut from_host = Direction::new(&prk, b"host")?;
    let mut from_guest = Direction::new(&prk, b"guest")?;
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
