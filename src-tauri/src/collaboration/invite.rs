use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use std::{
    io,
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV4, SocketAddrV6},
};
#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::ERROR_BUFFER_OVERFLOW,
    NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp},
    Networking::WinSock::*,
};

pub const INVALID: &str = "共享链接无效，请复制完整的 mgcanvas:// 邀请。";
const PREFIX: &str = "mgcanvas://join/v1?";
const MAX_ADDRESSES: usize = 128;

/// A manually provided TCP proxy. Parse and display literally without touching
/// DNS until the recipient explicitly joins the invitation.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Forward {
    pub address: String,
    pub port: u16,
}

impl Forward {
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        let text = text.strip_prefix("tcp://").unwrap_or(text);
        let (name, raw_port) = text.rsplit_once(':')?;
        if name.len() > 253 || !raw_port.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let port = raw_port.parse::<u16>().ok().filter(|p| *p >= 1024)?;
        let host = if let Ok(socket) = text.parse::<SocketAddr>() {
            if !forwardable(socket.ip()) || text.contains('%') {
                return None;
            }
            socket.to_string()
        } else {
            if !name.contains('.')
                || name.ends_with('.')
                || name.eq_ignore_ascii_case("localhost")
                || name.to_ascii_lowercase().ends_with(".localhost")
                || !name
                    .rsplit('.')
                    .next()?
                    .bytes()
                    .any(|c| c.is_ascii_alphabetic())
                || name.split('.').any(|label| {
                    label.is_empty()
                        || label.len() > 63
                        || label.starts_with('-')
                        || label.ends_with('-')
                        || !label
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
                })
            {
                return None;
            }
            format!("{}:{port}", name.to_ascii_lowercase())
        };
        Some(Self {
            address: host,
            port,
        })
    }

    pub async fn resolve(&self) -> Vec<SocketAddr> {
        let mut result = Vec::new();
        if let Ok(answers) = tokio::net::lookup_host(self.address.as_str()).await {
            for target in answers {
                if target.port() == self.port
                    && forwardable(target.ip())
                    && !result.contains(&target)
                {
                    result.push(target);
                    if result.len() == 6 {
                        break;
                    }
                }
            }
        }
        result
    }
}

fn forwardable(ip: IpAddr) -> bool {
    usable(ip)
        && match ip {
            IpAddr::V4(v4) => !v4.is_link_local() && v4.octets()[0] < 224,
            IpAddr::V6(v6) => !v6.is_unicast_link_local() && v6.to_ipv4().is_none(),
        }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct External {
    pub ip: Ipv4Addr,
    pub port: u16,
}

impl External {
    pub fn valid(self) -> bool {
        // Never advertise private, CGNAT, documentation or special-use addresses as public.
        self.port >= 1024
            && !self.ip.is_private()
            && !self.ip.is_loopback()
            && !self.ip.is_link_local()
            && !self.ip.is_documentation()
            && !matches!(
                self.ip.octets(),
                [0 | 224..=255, ..]
                    | [100, 64..=127, ..]
                    | [192, 0, 0, _]
                    | [192, 88, 99, _]
                    | [198, 18..=19, ..]
            )
    }
}

#[derive(Clone)]
pub struct Invite {
    pub ips: Vec<IpAddr>,
    pub port: u16,
    pub external: Option<External>,
    pub forward: Option<Forward>,
    pub key: [u8; 32],
}

fn usable(ip: IpAddr) -> bool {
    !ip.is_unspecified()
        && !ip.is_loopback()
        && !ip.is_multicast()
        && match ip {
            IpAddr::V4(addr) => !addr.is_broadcast() && addr.octets()[0] != 0,
            IpAddr::V6(addr) => addr.to_ipv4_mapped().is_none(),
        }
}

impl Invite {
    // Only an active host window can issue this invitation. External links
    // still have to pass usable(), which excludes all loopback addresses.
    pub fn loopback(port: u16, key: [u8; 32]) -> Self {
        Self {
            ips: vec![IpAddr::V4(Ipv4Addr::LOCALHOST)],
            port,
            external: None,
            forward: None,
            key,
        }
    }

    pub fn local(port: u16, ipv6: bool, key: [u8; 32]) -> Result<Self, String> {
        let mut ips: Vec<_> = interfaces()
            .map_err(|_| "无法读取本机网卡。")?
            .into_iter()
            .map(|(ip, _)| ip)
            .filter(|ip| ipv6 || ip.is_ipv4())
            .collect();
        ips.sort_unstable();
        ips.dedup();
        if ips.is_empty() {
            return Err("没有可共享的网络地址，请先连接局域网。".into());
        }
        if ips.len() > MAX_ADDRESSES {
            return Err("网络地址过多，无法生成完整邀请。".into());
        }
        Ok(Self {
            ips,
            port,
            key,
            external: None,
            forward: None,
        })
    }

    pub fn url(&self) -> String {
        let mut url = format!("{PREFIX}port={}", self.port);
        for ip in &self.ips {
            url.push_str(&format!("&ip={ip}"));
        }
        if let Some(forward) = &self.forward {
            url.push_str(&format!("&via={}", forward.address));
        } else if let Some(External { ip, port }) = self.external {
            url.push_str(&format!("&wan={ip}:{port}"));
        }
        format!("{url}&token={}", URL_SAFE_NO_PAD.encode(self.key))
    }

    pub fn parse(link: &str) -> Result<Self, &'static str> {
        if link.len() > 8192
            || !link.starts_with(PREFIX)
            || link.bytes().any(|c| !c.is_ascii_graphic() || c == b'#')
        {
            return Err(INVALID);
        }
        let url = tauri::Url::parse(link).map_err(|_| INVALID)?;
        let mut ips = Vec::new();
        let mut port = None;
        let mut external = None;
        let mut forward = None;
        let mut key = None;
        for (name, value) in url.query_pairs() {
            match name.as_ref() {
                "port" if port.is_none() => {
                    let n = value.parse::<u16>().map_err(|_| INVALID)?;
                    if n < 1024 {
                        return Err(INVALID);
                    }
                    port = Some(n);
                }
                "ip" if ips.len() < MAX_ADDRESSES => {
                    let ip = value.parse::<IpAddr>().map_err(|_| INVALID)?;
                    if !usable(ip) || ips.contains(&ip) {
                        return Err(INVALID);
                    }
                    ips.push(ip);
                }
                "via" if forward.is_none() && external.is_none() => {
                    forward = Some(Forward::parse(&value).ok_or(INVALID)?);
                }
                "wan" if external.is_none() && forward.is_none() => {
                    let addr = value.parse::<SocketAddrV4>().map_err(|_| INVALID)?;
                    let wan = External {
                        ip: *addr.ip(),
                        port: addr.port(),
                    };
                    if !wan.valid() {
                        return Err(INVALID);
                    }
                    external = Some(wan);
                }
                "token" if key.is_none() => {
                    key = Some(
                        URL_SAFE_NO_PAD
                            .decode(value.as_bytes())
                            .map_err(|_| INVALID)?
                            .try_into()
                            .map_err(|_| INVALID)?,
                    );
                }
                _ => return Err(INVALID),
            }
        }
        if ips.is_empty() {
            return Err(INVALID);
        }
        Ok(Self {
            ips,
            external,
            forward,
            port: port.ok_or(INVALID)?,
            key: key.ok_or(INVALID)?,
        })
    }

    pub fn endpoints(&self) -> Vec<SocketAddr> {
        let mut targets = Vec::new();
        // Include the router's actual endpoint in the first parallel batch.
        if let Some(wan) = self.external {
            targets.push(SocketAddr::from((wan.ip, wan.port)));
        }
        let mut scoped = Vec::new();
        for &ip in &self.ips {
            if let IpAddr::V6(v6) = ip {
                if v6.is_unicast_link_local() {
                    scoped.push(v6);
                    continue;
                }
            }
            let target = SocketAddr::new(ip, self.port);
            if targets.first() != Some(&target) {
                targets.push(target);
            }
        }
        // Interface indices belong to the joining machine, not the sender.
        if !scoped.is_empty() {
            let mut indices: Vec<_> = interfaces()
                .unwrap_or_default()
                .into_iter()
                .filter_map(|(ip, index)| (ip.is_ipv6() && index != 0).then_some(index))
                .collect();
            indices.sort_unstable();
            indices.dedup();
            for index in indices {
                for &ip in &scoped {
                    if targets.len() >= MAX_ADDRESSES * 2 {
                        return targets;
                    }
                    targets.push(SocketAddr::V6(SocketAddrV6::new(ip, self.port, 0, index)));
                }
            }
        }
        targets
    }
}

#[cfg(windows)]
fn interfaces() -> io::Result<Vec<(IpAddr, u32)>> {
    let mut size = 15 * 1024;
    for _ in 0..3 {
        // GetAdaptersAddresses returns a linked list whose nodes point into this aligned buffer.
        let mut storage = vec![0u64; (size as usize).div_ceil(8)];
        let mut adapter = storage.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        unsafe {
            let result = GetAdaptersAddresses(
                AF_UNSPEC.into(),
                GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                std::ptr::null(),
                adapter,
                &mut size,
            );
            if result == ERROR_BUFFER_OVERFLOW {
                continue;
            }
            if result != 0 {
                return Err(io::Error::from_raw_os_error(result as i32));
            }
            let mut result = Vec::new();
            while let Some(nic) = adapter.as_ref() {
                adapter = nic.Next;
                if nic.OperStatus != IfOperStatusUp {
                    continue;
                }
                let mut current = nic.FirstUnicastAddress;
                while let Some(item) = current.as_ref() {
                    current = item.Next;
                    if item.DadState != IpDadStatePreferred && item.DadState != IpDadStateDeprecated
                    {
                        continue;
                    }
                    let addr = item.Address.lpSockaddr;
                    if addr.is_null() {
                        continue;
                    }
                    let len = item.Address.iSockaddrLength;
                    let ip = match (*addr).sa_family {
                        AF_INET if len >= size_of::<SOCKADDR_IN>() as i32 => {
                            IpAddr::V4(Ipv4Addr::from(
                                (*addr.cast::<SOCKADDR_IN>())
                                    .sin_addr
                                    .S_un
                                    .S_addr
                                    .to_ne_bytes(),
                            ))
                        }
                        AF_INET6 if len >= size_of::<SOCKADDR_IN6>() as i32 => IpAddr::V6(
                            Ipv6Addr::from((*addr.cast::<SOCKADDR_IN6>()).sin6_addr.u.Byte),
                        ),
                        _ => continue,
                    };
                    if usable(ip) {
                        result.push((ip, nic.Ipv6IfIndex));
                    }
                }
            }
            return Ok(result);
        }
    }
    Err(io::Error::other("Network interfaces changed repeatedly"))
}

#[cfg(any(target_os = "android", target_os = "macos"))]
fn interfaces() -> io::Result<Vec<(IpAddr, u32)>> {
    let mut list = std::ptr::null_mut();
    let mut result = Vec::new();
    // getifaddrs owns the linked list and all sockaddr values until freeifaddrs.
    // Copy only active unicast addresses and the local scope for link-local IPv6.
    unsafe {
        if libc::getifaddrs(&mut list) != 0 {
            return Err(io::Error::last_os_error());
        }
        let mut next = list;
        while let Some(entry) = next.as_ref() {
            next = entry.ifa_next;
            let addr = entry.ifa_addr;
            if addr.is_null() || entry.ifa_flags & libc::IFF_UP as u32 == 0 {
                continue;
            }
            let (ip, index) = match (*addr).sa_family as i32 {
                libc::AF_INET => {
                    let v4 = &*addr.cast::<libc::sockaddr_in>();
                    (
                        IpAddr::V4(Ipv4Addr::from(v4.sin_addr.s_addr.to_ne_bytes())),
                        0,
                    )
                }
                libc::AF_INET6 => {
                    let v6 = &*addr.cast::<libc::sockaddr_in6>();
                    (
                        IpAddr::V6(Ipv6Addr::from(v6.sin6_addr.s6_addr)),
                        v6.sin6_scope_id,
                    )
                }
                _ => continue,
            };
            if usable(ip) {
                result.push((ip, index));
            }
        }
        libc::freeifaddrs(list);
    }
    Ok(result)
}

// Darwin can omit trailing zero bytes from a sockaddr netmask. In
// particular, a /24 mask may be only seven bytes including the header.
#[cfg(target_os = "macos")]
fn same_subnet(local: Ipv4Addr, gateway: Ipv4Addr, raw: &[u8]) -> bool {
    let start = std::mem::offset_of!(libc::sockaddr_in, sin_addr);
    let Some(bytes) = raw.get(start..raw.len().min(start + 4)) else {
        return false;
    };
    let mut mask = [0; 4];
    mask[..bytes.len()].copy_from_slice(bytes);
    let mask = u32::from_be_bytes(mask);
    mask != 0 && mask.leading_ones() == mask.count_ones()
        && (u32::from(local) ^ u32::from(gateway)) & mask == 0
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn darwin_accepts_short_netmasks_only_for_the_same_subnet() {
    let local = Ipv4Addr::new(192, 168, 1, 22);
    let gateway = Ipv4Addr::new(192, 168, 1, 1);
    let short = [7, 2, 0, 0, 255, 255, 255];
    assert!(same_subnet(local, gateway, &short));
    assert!(same_subnet(local, gateway, &[16, 2, 0, 0, 255, 255, 255, 0, 0]));
    assert!(!same_subnet(local, Ipv4Addr::new(192, 168, 2, 1), &short));
    assert!(!same_subnet(local, gateway, &short[..3]));
    assert!(!same_subnet(local, gateway, &[7, 2, 0, 0, 255, 0, 255]));
    assert!(!same_subnet(local, gateway, &[0; 8]));
}

#[cfg(target_os = "macos")]
pub(super) fn gateway_source(interface: &str, gateway: Ipv4Addr) -> Option<Ipv4Addr> {
    let mut list = std::ptr::null_mut();
    let mut source = None;
    // SAFETY: getifaddrs supplies the interface name, address and netmask
    // for the duration of this walk. Only inspect IPv4 broadcast interfaces.
    unsafe {
        if libc::getifaddrs(&mut list) != 0 {
            return None;
        }
        let mut next = list;
        while let Some(entry) = next.as_ref() {
            next = entry.ifa_next;
            let flags = entry.ifa_flags as i32;
            if flags & (libc::IFF_UP | libc::IFF_BROADCAST) != (libc::IFF_UP | libc::IFF_BROADCAST)
                || flags & (libc::IFF_LOOPBACK | libc::IFF_POINTOPOINT) != 0
                || entry.ifa_name.is_null()
                || std::ffi::CStr::from_ptr(entry.ifa_name).to_bytes() != interface.as_bytes()
                || entry.ifa_addr.is_null()
                || entry.ifa_netmask.is_null()
                || (*entry.ifa_addr).sa_family as i32 != libc::AF_INET
                || ((*entry.ifa_addr).sa_len as usize) < std::mem::size_of::<libc::sockaddr_in>()
                || (*entry.ifa_netmask).sa_family as i32 != libc::AF_INET
            {
                continue;
            }
            let local = (*entry.ifa_addr.cast::<libc::sockaddr_in>()).sin_addr.s_addr;
            let local = Ipv4Addr::from(local.to_ne_bytes());
            let mask = std::slice::from_raw_parts(
                entry.ifa_netmask.cast::<u8>(),
                (*entry.ifa_netmask).sa_len as usize,
            );
            if same_subnet(local, gateway, mask) {
                source = Some(local);
                break;
            }
        }
        libc::freeifaddrs(list);
    }
    source
}
