use socket2::{Domain, Socket, Type};
#[cfg(windows)]
use std::os::windows::io::AsRawSocket;
use std::{
    io,
    net::{Ipv4Addr, Ipv6Addr, SocketAddr},
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc,
    },
};
use tokio::net::TcpListener;
#[cfg(windows)]
use windows_sys::Win32::Networking::WinSock::{
    setsockopt, WSAGetLastError, SOL_SOCKET, SO_EXCLUSIVEADDRUSE,
    WSAEADDRNOTAVAIL as ADDR_NOT_AVAILABLE, WSAEAFNOSUPPORT as FAMILY_UNSUPPORTED,
};

pub const FIRST: u16 = 45870;
pub const LAST: u16 = 45889;

// A router may still be removing a previous lease after the TCP listener closes.
// Keep the port reserved until the mapping worker has also finished.
static HELD: AtomicU32 = AtomicU32::new(0);
pub struct Port(u16);

impl Port {
    pub fn number(&self) -> u16 {
        self.0
    }
    fn claim(port: u16) -> Option<Self> {
        let bit = 1 << (port - FIRST);
        if HELD.fetch_or(bit, Ordering::AcqRel) & bit == 0 {
            Some(Self(port))
        } else {
            None
        }
    }
}

impl Drop for Port {
    fn drop(&mut self) {
        HELD.fetch_and(!(1 << (self.0 - FIRST)), Ordering::AcqRel);
    }
}

fn bind(addr: SocketAddr) -> io::Result<TcpListener> {
    let socket = Socket::new(Domain::for_address(addr), Type::STREAM, None)?;
    if addr.is_ipv6() {
        socket.set_only_v6(false)?;
    }
    #[cfg(windows)]
    let yes = 1_i32;
    // Windows otherwise permits another process using SO_REUSEADDR to take over a listener.
    #[cfg(windows)]
    unsafe {
        if setsockopt(
            socket.as_raw_socket() as _,
            SOL_SOCKET,
            SO_EXCLUSIVEADDRUSE,
            std::ptr::from_ref(&yes).cast(),
            size_of_val(&yes) as i32,
        ) != 0
        {
            return Err(io::Error::from_raw_os_error(WSAGetLastError()));
        }
    }
    socket.bind(&addr.into())?;
    socket.listen(32)?;
    socket.set_nonblocking(true)?;
    TcpListener::from_std(socket.into())
}

#[cfg(any(target_os = "android", target_os = "macos"))]
use libc::{EADDRNOTAVAIL as ADDR_NOT_AVAILABLE, EAFNOSUPPORT as FAMILY_UNSUPPORTED};

fn listen(port: u16, local: bool) -> io::Result<(TcpListener, bool)> {
    if local {
        return Ok((bind((Ipv4Addr::LOCALHOST, port).into())?, false));
    }
    match bind((Ipv6Addr::UNSPECIFIED, port).into()) {
        Ok(socket) => Ok((socket, true)),
        Err(e)
            if matches!(
                e.raw_os_error(),
                Some(FAMILY_UNSUPPORTED | ADDR_NOT_AVAILABLE)
            ) || e.kind() == io::ErrorKind::Unsupported =>
        {
            Ok((bind((Ipv4Addr::UNSPECIFIED, port).into())?, false))
        }
        Err(e) => Err(e),
    }
}

fn first_free<T>(mut attempt: impl FnMut(u16) -> Option<T>) -> Result<T, String> {
    (FIRST..=LAST).find_map(&mut attempt).ok_or_else(|| {
        format!(
            "TCP {FIRST}–{LAST} 均被占用或无法监听。请停止一个窗口的共享，或检查端口占用后重试。"
        )
    })
}

pub fn listener(local: bool) -> Result<(TcpListener, bool, Arc<Port>), String> {
    first_free(|port| {
        let held = Port::claim(port)?;
        let (socket, dual) = listen(port, local).ok()?;
        Some((socket, dual, Arc::new(held)))
    })
}

#[test]
fn allocation_starts_at_default_skips_busy_ports_and_never_escapes_range() {
    assert_eq!(first_free(Some).unwrap(), 45870);
    assert_eq!(first_free(|p| (p >= 45873).then_some(p)).unwrap(), 45873);
    let mut tried = vec![];
    assert!(first_free::<()>(|p| {
        tried.push(p);
        None
    })
    .unwrap_err()
    .contains("45870–45889"));
    assert_eq!(tried, (45870..=45889).collect::<Vec<_>>());
}
