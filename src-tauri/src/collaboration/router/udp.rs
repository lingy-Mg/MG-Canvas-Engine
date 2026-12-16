//! RFC 6887 MAP and RFC 6886 TCP mappings on the default gateway's UDP port 5351.
use super::{public, Duration, External, Gateway, Lease, Result, LIFETIME, REJECTED};
use crate::collaboration::wire;
use std::net::{Ipv4Addr, Ipv6Addr};
use tokio::{net::UdpSocket, time::timeout};

enum Protocol {
    Pcp([u8; 12]),
    NatPmp,
}

pub(super) struct Control {
    socket: UdpSocket,
    gateway: Gateway,
    port: u16,
    protocol: Protocol,
    assigned: Option<External>,
}

async fn exchange(
    socket: &UdpSocket,
    request: &[u8],
    accepts: impl Fn(&[u8]) -> bool,
) -> Option<Vec<u8>> {
    for delay in [300, 600] {
        socket.send(request).await.ok()?;
        let packet = timeout(Duration::from_millis(delay), async {
            let mut data = [0; 1100];
            loop {
                let n = socket.recv(&mut data).await.ok()?;
                if accepts(&data[..n]) {
                    return Some(data[..n].to_vec());
                }
            }
        })
        .await;
        if let Ok(value) = packet {
            return value;
        }
    }
    None
}

fn header(client: Ipv4Addr, opcode: u8, seconds: u32) -> [u8; 24] {
    let mut packet = [0; 24];
    packet[..2].copy_from_slice(&[2, opcode]);
    packet[4..8].copy_from_slice(&seconds.to_be_bytes());
    packet[8..].copy_from_slice(&client.to_ipv6_mapped().octets());
    packet
}

async fn pmp_address(socket: &UdpSocket) -> Option<Ipv4Addr> {
    let data = exchange(socket, &[0, 0], |b| {
        b.len() == 12 && b.starts_with(&[0, 128, 0, 0])
    })
    .await?;
    Some(Ipv4Addr::new(data[8], data[9], data[10], data[11]))
}

pub(super) async fn discover(gateway: Gateway, port: u16) -> Result<Option<Control>> {
    let Ok(socket) = UdpSocket::bind((gateway.local, 0)).await else {
        return Ok(None);
    };
    if socket.connect((gateway.ip, 5351)).await.is_err() {
        return Ok(None);
    }
    probe(socket, gateway, port).await
}

pub(super) async fn probe(
    socket: UdpSocket,
    gateway: Gateway,
    port: u16,
) -> Result<Option<Control>> {
    // Only a discovery request is sent before choosing the mapping protocol.
    let reply = exchange(&socket, &header(gateway.local, 0, 0), |b| {
        (b.len() >= 24 && b.starts_with(&[2, 128]))
            || (b.len() == 8 && b.starts_with(&[0, 128, 0, 1]))
    })
    .await;
    let protocol = if reply.is_some_and(|p| p.starts_with(&[2, 128, 0, 0])) {
        let bytes = wire::random().map_err(|_| REJECTED)?;
        Protocol::Pcp(bytes[..12].try_into().unwrap())
    } else if let Some(ip) = pmp_address(&socket).await {
        public(ip)?;
        Protocol::NatPmp
    } else {
        return Ok(None);
    };
    Ok(Some(Control {
        socket,
        gateway,
        port,
        protocol,
        assigned: None,
    }))
}

impl Control {
    pub(super) fn name(&self) -> &'static str {
        match self.protocol {
            Protocol::Pcp(_) => "PCP",
            Protocol::NatPmp => "NAT-PMP",
        }
    }

    async fn request(&self, seconds: u32) -> Result<Lease> {
        let internal = self.port.to_be_bytes();
        let suggested = self.assigned.map_or(self.port, |addr| addr.port);
        match self.protocol {
            Protocol::Pcp(nonce) => {
                let mut packet = [0; 60];
                packet[..24].copy_from_slice(&header(self.gateway.local, 1, seconds));
                packet[24..36].copy_from_slice(&nonce);
                packet[36] = 6; // TCP
                packet[40..42].copy_from_slice(&internal);
                packet[42..44].copy_from_slice(&suggested.to_be_bytes());
                let ip = self.assigned.map_or(Ipv4Addr::UNSPECIFIED, |addr| addr.ip);
                packet[44..60].copy_from_slice(&ip.to_ipv6_mapped().octets());
                let data = exchange(&self.socket, &packet, |b| {
                    b.len() >= 60
                        && b.len() % 4 == 0
                        && b.starts_with(&[2, 129])
                        && b[24..37] == packet[24..37]
                        && b[40..42] == internal
                })
                .await
                .ok_or(REJECTED)?;
                if data[3] != 0 {
                    return Err(REJECTED.into());
                }
                let ip = Ipv6Addr::from(<[u8; 16]>::try_from(&data[44..60]).unwrap())
                    .to_ipv4_mapped()
                    .ok_or(REJECTED)?;
                Ok(Lease {
                    external: External {
                        ip,
                        port: u16::from_be_bytes([data[42], data[43]]),
                    },
                    seconds: u32::from_be_bytes(data[4..8].try_into().unwrap()),
                })
            }
            Protocol::NatPmp => {
                let ip = if seconds == 0 {
                    Ipv4Addr::UNSPECIFIED
                } else {
                    let ip = pmp_address(&self.socket).await.ok_or(REJECTED)?;
                    public(ip)?;
                    ip
                };
                let mut packet = [0; 12];
                packet[1] = 2; // TCP
                packet[4..6].copy_from_slice(&internal);
                if seconds != 0 {
                    packet[6..8].copy_from_slice(&suggested.to_be_bytes());
                }
                packet[8..12].copy_from_slice(&seconds.to_be_bytes());
                let data = exchange(&self.socket, &packet, |b| {
                    b.len() == 16 && b.starts_with(&[0, 130]) && b[8..10] == internal
                })
                .await
                .ok_or(REJECTED)?;
                if data[2..4] != [0, 0] {
                    return Err(REJECTED.into());
                }
                Ok(Lease {
                    external: External {
                        ip,
                        port: u16::from_be_bytes([data[10], data[11]]),
                    },
                    seconds: u32::from_be_bytes(data[12..16].try_into().unwrap()),
                })
            }
        }
    }

    pub(super) async fn renew(&mut self) -> Result<Lease> {
        let lease = self.request(LIFETIME).await?;
        self.assigned = Some(lease.external);
        Ok(lease)
    }

    pub(super) async fn remove(&mut self) -> Result<()> {
        if self.assigned.is_some() && self.request(0).await?.seconds != 0 {
            return Err(REJECTED.into());
        }
        Ok(())
    }
}
