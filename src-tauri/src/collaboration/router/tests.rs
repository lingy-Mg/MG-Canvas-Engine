use super::*;
use crate::collaboration::tests::runtime;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, UdpSocket},
};

const LAN: u16 = 45870;
const WAN: u16 = 53008;
const EXTERNAL: Ipv4Addr = Ipv4Addr::new(1, 2, 3, 4);
const LOOPBACK: Gateway = Gateway {
    local: Ipv4Addr::LOCALHOST,
    ip: Ipv4Addr::LOCALHOST,
};

async fn request(listener: &TcpListener) -> (tokio::net::TcpStream, String) {
    let (mut stream, addr) = listener.accept().await.unwrap();
    assert!(addr.ip().is_loopback());
    let mut bytes = Vec::new();
    loop {
        let mut buffer = [0; 4096];
        let n = stream.read(&mut buffer).await.unwrap();
        assert!(n != 0 && bytes.len() < 16384);
        bytes.extend_from_slice(&buffer[..n]);
        let text = String::from_utf8_lossy(&bytes);
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let length = head
                .lines()
                .filter_map(|s| s.split_once(':'))
                .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
                .map_or(0, |(_, v)| v.trim().parse::<usize>().unwrap());
            if body.len() >= length {
                return (stream, text.into_owned());
            }
        }
    }
}

async fn response(mut stream: tokio::net::TcpStream, status: &str, body: &str) {
    let reply=format!("HTTP/1.1 {status}\r\nContent-Type: text/xml\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
    stream.write_all(reply.as_bytes()).await.unwrap();
}

async fn igd(version: u8, replaced: bool) {
    let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let url = format!("http://{}/description.xml", server.local_addr().unwrap())
        .parse()
        .unwrap();
    let responder = tokio::spawn(async move {
        let (stream, get) = request(&server).await;
        assert!(get.starts_with("GET /description.xml"));
        let xml=format!("<root><device><serviceList><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:{version}</serviceType><controlURL>/wan</controlURL></service></serviceList></device></root>");
        response(stream, "200 OK", &xml).await;
        let mut description = String::new();
        let mut reads = 0;
        let mut adds = 0;
        let port = if version == 2 { WAN } else { LAN + 1 };
        loop {
            let (stream, req) = request(&server).await;
            assert!(req.starts_with("POST /wan "));
            let mut status = "200 OK";
            let body = if req.contains("#GetExternalIPAddress\"") {
                format!("<NewExternalIPAddress>{EXTERNAL}</NewExternalIPAddress>")
            } else if req.contains("#GetSpecificPortMappingEntry\"") {
                if description.is_empty() {
                    if version == 1 && req.contains(&format!(">{LAN}</NewExternalPort>")) {
                        "<NewInternalClient>10.0.0.1</NewInternalClient>".to_owned()
                    } else {
                        status = "500 Error";
                        "<errorCode>714</errorCode>".to_owned()
                    }
                } else {
                    reads += 1;
                    assert!(req.contains(&format!(">{port}</NewExternalPort>")));
                    let owner = if replaced && reads > 1 {
                        "someone-else"
                    } else {
                        &description
                    };
                    format!("<NewInternalClient>127.0.0.1</NewInternalClient><NewInternalPort>{LAN}</NewInternalPort><NewEnabled>1</NewEnabled><NewLeaseDuration>400</NewLeaseDuration><NewPortMappingDescription>{owner}</NewPortMappingDescription>")
                }
            } else if req.contains("#Add") {
                assert!(req.contains(&format!(">{LAN}</NewInternalPort>")));
                assert!(req.contains(">TCP</NewProtocol>"));
                assert!(req.contains(">600</NewLeaseDuration>"));
                let name = req
                    .split("<NewPortMappingDescription>")
                    .nth(1)
                    .unwrap()
                    .split('<')
                    .next()
                    .unwrap();
                if adds > 0 {
                    assert_eq!(description, name);
                }
                description = name.into();
                adds += 1;
                if version == 2 && adds == 1 {
                    assert!(req.contains("#AddAnyPortMapping\""));
                    format!("<NewReservedPort>{port}</NewReservedPort>")
                } else {
                    assert!(
                        req.contains("#AddPortMapping\"")
                            && req.contains(&format!(">{port}</NewExternalPort>"))
                    );
                    String::new()
                }
            } else {
                assert!(!replaced);
                assert_eq!(adds, 2);
                assert!(
                    req.contains("#DeletePortMapping\"")
                        && req.contains(&format!(">{port}</NewExternalPort>"))
                );
                response(stream, "200 OK", "<Deleted/>").await;
                return;
            };
            response(
                stream,
                status,
                &format!("<s:Envelope><s:Body><response>{body}</response></s:Body></s:Envelope>"),
            )
            .await;
            if replaced && reads == 2 {
                assert!(timeout(Duration::from_millis(250), server.accept())
                    .await
                    .is_err());
                return;
            }
        }
    });
    let mut control = upnp::describe(LOOPBACK, LAN, url).await.unwrap();
    let lease = control.renew().await.unwrap();
    assert_eq!(lease.seconds, 400);
    assert_eq!(
        lease.external.port,
        if version == 2 { WAN } else { LAN + 1 }
    );
    if replaced {
        assert!(control.remove().await.is_err());
    } else {
        assert_eq!(control.renew().await.unwrap().external, lease.external);
        control.remove().await.unwrap();
    }
    responder.await.unwrap();
}

#[test]
fn igd_assigned_port_conflict_renewal_and_ownership_checked_cleanup() {
    runtime().unwrap().block_on(async {
        timeout(Duration::from_secs(10), async {
            igd(2, false).await;
            igd(1, false).await;
            igd(2, true).await;
        })
        .await
        .unwrap();
    });
}

async fn sockets() -> (UdpSocket, UdpSocket) {
    let server = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let client = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    client.connect(server.local_addr().unwrap()).await.unwrap();
    server.connect(client.local_addr().unwrap()).await.unwrap();
    (server, client)
}

#[test]
fn pcp_confirms_nonce_actual_endpoint_renewal_and_deletion() {
    runtime().unwrap().block_on(async {
        let (server, client) = sockets().await;
        let responder = tokio::spawn(async move {
            let mut packet = [0; 60];
            assert_eq!(server.recv(&mut packet).await.unwrap(), 24);
            assert_eq!(packet[..2], [2, 0]);
            server
                .send(&[2, 128].into_iter().chain([0; 22]).collect::<Vec<_>>())
                .await
                .unwrap();
            let mut nonce = None;
            for (requested, assigned, lifetime) in [
                (LAN, WAN, LIFETIME),
                (WAN, WAN + 1, LIFETIME),
                (WAN + 1, WAN + 1, 0),
            ] {
                assert_eq!(server.recv(&mut packet).await.unwrap(), 60);
                assert_eq!(&packet[..2], &[2, 1]);
                assert_eq!(packet[4..8], lifetime.to_be_bytes());
                assert_eq!(packet[36], 6);
                assert_eq!(packet[40..42], LAN.to_be_bytes());
                assert_eq!(packet[42..44], requested.to_be_bytes());
                assert_eq!(
                    nonce.get_or_insert_with(|| packet[24..36].to_vec()),
                    &packet[24..36]
                );
                packet[1] = 129;
                packet[24] ^= 1;
                server.send(&packet).await.unwrap();
                packet[24] ^= 1;
                packet[42..44].copy_from_slice(&assigned.to_be_bytes());
                packet[44..60].copy_from_slice(&EXTERNAL.to_ipv6_mapped().octets());
                server.send(&packet).await.unwrap();
            }
        });
        let mut c = udp::probe(client, LOOPBACK, LAN).await.unwrap().unwrap();
        assert_eq!(c.name(), "PCP");
        assert_eq!(
            c.renew().await.unwrap().external,
            External {
                ip: EXTERNAL,
                port: WAN
            }
        );
        assert_eq!(c.renew().await.unwrap().external.port, WAN + 1);
        c.remove().await.unwrap();
        responder.await.unwrap();
    });
}

#[test]
fn disabling_while_discovering_sends_no_mapping_request() {
    runtime().unwrap().block_on(async {
        let (server,client)=sockets().await;
        let invite=Invite::loopback(LAN,[47;32]);
        let (tx,rx)=mpsc::channel(1);
        let (events,mut messages)=mpsc::channel(2);
        let client=std::sync::Mutex::new(Some(client));
        let job=tokio::spawn(worker(invite,rx,events.downgrade(),move |_| {
            let socket=client.lock().unwrap().take().unwrap();
            async move {Ok(Control::Udp(udp::probe(socket,LOOPBACK,LAN).await?.unwrap()))}
        }));
        tx.send(true).await.unwrap();
        let mut packet=[0;60];
        assert_eq!(timeout(Duration::from_secs(2),server.recv(&mut packet)).await.unwrap().unwrap(),24);
        tx.send(false).await.unwrap();
        packet[1]=128;
        server.send(&packet[..24]).await.unwrap();
        let notice=timeout(Duration::from_secs(2),messages.recv()).await.unwrap();
        assert!(matches!(notice,Some(Event::Mapping{report:Report::Off{warning:None}})));
        assert!(matches!(server.try_recv(&mut packet),Err(e) if e.kind()==std::io::ErrorKind::WouldBlock));
        drop(tx);
        job.await.unwrap();
    });
}

#[test]
fn pmp_worker_uses_router_assigned_port_and_revokes_on_window_close() {
    runtime().unwrap().block_on(async {
        let (server, client) = sockets().await;
        let responder = tokio::spawn(async move {
            let mut b = [0; 60];
            assert_eq!(server.recv(&mut b).await.unwrap(), 24);
            server.send(&[0, 128, 0, 1, 0, 0, 0, 0]).await.unwrap();
            for _ in 0..2 {
                assert_eq!(server.recv(&mut b).await.unwrap(), 2);
                assert_eq!(&b[..2], &[0, 0]);
                server
                    .send(&[0, 128, 0, 0, 0, 0, 0, 1, 1, 2, 3, 4])
                    .await
                    .unwrap();
            }
            for (port, seconds) in [(LAN, LIFETIME), (0, 0)] {
                assert_eq!(server.recv(&mut b).await.unwrap(), 12);
                assert_eq!(b[..2], [0, 2]);
                assert_eq!(b[4..6], LAN.to_be_bytes());
                assert_eq!(b[6..8], port.to_be_bytes());
                assert_eq!(b[8..12], seconds.to_be_bytes());
                let mut reply = [0; 16];
                reply[1] = 130;
                reply[8..10].copy_from_slice(&(LAN + 1).to_be_bytes());
                reply[10..12].copy_from_slice(&WAN.to_be_bytes());
                reply[12..16].copy_from_slice(&seconds.to_be_bytes());
                server.send(&reply).await.unwrap();
                reply[8..10].copy_from_slice(&LAN.to_be_bytes());
                server.send(&reply).await.unwrap();
            }
        });
        let client = std::sync::Mutex::new(Some(client));
        let invite = Invite {
            ips: vec!["10.0.0.3".parse().unwrap()],
            port: LAN,
            external: None,
            forward: None,
            key: [21; 32],
        };
        let (tx, rx) = mpsc::channel(1);
        let (publish, mut events) = mpsc::channel(4);
        let weak = publish.downgrade();
        let job = tokio::spawn(worker(invite, rx, weak, move |_| {
            let socket = client.lock().unwrap().take().unwrap();
            async move {
                Ok(Control::Udp(
                    udp::probe(socket, LOOPBACK, LAN).await?.unwrap(),
                ))
            }
        }));
        tx.send(true).await.unwrap();
        let Some(Event::Mapping {
            report:
                Report::Active {
                    external,
                    protocol,
                    link,
                },
        }) = timeout(Duration::from_secs(5), events.recv())
            .await
            .unwrap()
        else {
            panic!("missing mapping")
        };
        assert_eq!(protocol, "NAT-PMP");
        assert_eq!(
            external,
            External {
                ip: EXTERNAL,
                port: WAN
            }
        );
        let parsed = Invite::parse(&link).unwrap();
        assert_eq!(parsed.port, LAN);
        assert_eq!(parsed.external, Some(external));
        drop(tx);
        timeout(Duration::from_secs(5), job).await.unwrap().unwrap();
        timeout(Duration::from_secs(5), responder)
            .await
            .unwrap()
            .unwrap();
    });
}

#[test]
fn never_advertise_an_internal_or_reserved_address_as_public() {
    for ip in [
        "192.168.1.1",
        "10.0.0.1",
        "172.16.0.1",
        "127.0.0.1",
        "100.64.23.1",
        "100.127.255.255",
        "169.254.12.1",
        "198.18.0.1",
        "192.0.2.1",
        "203.0.113.1",
        "224.0.0.1",
        "0.0.0.0",
    ] {
        assert!(public(ip.parse().unwrap()).is_err(), "{ip}");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn mac_only_uses_a_numeric_default_gateway_on_an_active_route() {
    let table = "destination: default\nmask: default\n gateway: 192.168.1.1\n interface: en0\nflags: <UP,GATEWAY,DONE,STATIC>";
    assert_eq!(mac_route(table), Some(("en0", Ipv4Addr::new(192, 168, 1, 1))));
    for invalid in [
        table.replace("default", "10.0.0.0"),
        table.replace("192.168.1.1", "router.local"),
        table.replace("UP,", ""),
        table.replace("GATEWAY", "REJECT"),
        table.replace("STATIC", "BLACKHOLE"),
    ] {
        assert!(mac_route(&invalid).is_none());
    }
}
