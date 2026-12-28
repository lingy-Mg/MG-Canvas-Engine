use super::*;

pub(super) fn runtime() -> io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_current_thread().enable_all().build()
}

#[test]
fn invitations_cover_both_families_and_reject_unexpected_targets() {
    let invite = Invite {
        ips: vec![
            "10.1.2.3".parse().unwrap(),
            "2001:db8::4".parse().unwrap(),
            "fe80::c".parse().unwrap(),
        ],
        port: 53533,
        external: None,
        forward: None,
        key: [22; 32],
    };
    let url = invite.url();
    let parsed = Invite::parse(&url).unwrap();
    assert_eq!(parsed.ips, invite.ips);
    assert_eq!(parsed.key, invite.key);
    assert_eq!(parsed.port, invite.port);
    for bad in [
        "example.com",
        "127.0.0.1",
        "0.0.0.0",
        "224.1.2.3",
        "::ffff:127.0.0.1",
        "::1",
        "::",
    ] {
        assert!(Invite::parse(&url.replace("10.1.2.3", bad)).is_err());
    }
    for bad in [
        format!("{url}&port=1199"),
        format!("{url}#bad"),
        url.replace("53533", "65536"),
        url.replace("53533", "22"),
        url.replace("join", "view"),
        url[0..url.len() - 1].to_string(),
    ] {
        assert!(Invite::parse(&bad).is_err());
    }
}

#[test]
fn external_port_is_independent_of_lan_and_in_first_batch() {
    let mut invite = Invite {
        ips: vec!["10.0.0.2".parse().unwrap(), "fd00::1".parse().unwrap()],
        port: 45870,
        key: [7; 32],
        external: None,
        forward: None,
    };
    let original = invite.url();
    assert!(!original.contains("wan="));
    assert!(Invite::parse(&original).unwrap().external.is_none());
    invite.external = Some(invite::External {
        ip: "1.2.3.4".parse().unwrap(),
        port: 54812,
    });
    let link = invite.url();
    let parsed = Invite::parse(&link).unwrap();
    assert_eq!(parsed.key, invite.key);
    assert_eq!(parsed.external, invite.external);
    assert_eq!(
        parsed.endpoints(),
        ["1.2.3.4:54812", "10.0.0.2:45870", "[fd00::1]:45870"]
            .map(|s| s.parse::<std::net::SocketAddr>().unwrap())
    );
    for bad in [
        "1.2.3.4:0",
        "1.2.3.4:22",
        "1.2.3.4:65536",
        "localhost:54812",
        "127.0.0.1:54812",
        "192.168.1.2:54812",
        "100.64.0.2:54812",
        "1.2.3.4:54812&wan=1.2.3.5:54813",
    ] {
        assert!(Invite::parse(&link.replace("1.2.3.4:54812", bad)).is_err());
    }
}

#[test]
fn manual_forward_accepts_tcp_address_without_url_or_credentials() {
    let mut invitation = Invite {
        ips: vec!["10.2.3.4".parse().unwrap()],
        port: 45871,
        external: None,
        forward: None,
        key: [33; 32],
    };
    let plain = invitation.url();
    for (address, canonical) in [
        ("tcp://FRP.example.com:6000", "frp.example.com:6000"),
        ("192.168.90.22:45898", "192.168.90.22:45898"),
        ("[2001:db8::23]:65001", "[2001:db8::23]:65001"),
    ] {
        let via = invite::Forward::parse(address).unwrap();
        assert_eq!(via.address, canonical);
        invitation.forward = Some(via);
        let link = invitation.url();
        let parsed = Invite::parse(&link).unwrap();
        assert_eq!(parsed.forward, invitation.forward);
        assert_eq!(parsed.port, 45871);
        assert_eq!(parsed.ips, invitation.ips);
        assert_eq!(parsed.key, invitation.key);
        assert!(Invite::parse(&format!("{link}&via={address}")).is_err());
        assert!(Invite::parse(&format!("{link}&wan=1.2.3.4:6000")).is_err());
    }
    for bad in [
        "frp.example.com",
        "https://frp.example.com:6000",
        "frp.example.com:6000/path",
        "user@frp.example.com:6000",
        "frp.example.com:6000?bad",
        "a..test:6000",
        "localhost:6000",
        "test.localhost:6000",
        "127.0.0.1:6000",
        "[::1]:6000",
        "[::ffff:127.0.0.1]:6000",
        "[fe80::1%8]:6000",
        "0.0.0.0:6000",
        "1.2.3.999:6000",
        "example.org:0",
        "example.org:80",
        "example.org:65536",
    ] {
        assert!(
            Invite::parse(&format!("{plain}&via={bad}")).is_err(),
            "{bad}"
        );
    }
}

async fn receive(room: &Sharing, id: &str) -> Value {
    let batch = timeout(
        Duration::from_secs(3),
        room.handle(Action::Receive { id: id.into() }),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(batch.as_array().unwrap().len(), 1);
    batch[0].clone()
}

fn local(port: u16, key: [u8; 32], v6: bool) -> Invite {
    Invite {
        ips: vec![if v6 { "::1" } else { "127.0.0.1" }.parse().unwrap()],
        port,
        external: None,
        forward: None,
        key,
    }
}

#[test]
fn manual_address_is_validated_before_hosting_and_only_used_for_the_forwarded_link() {
    runtime().unwrap().block_on(async {
        let host = Sharing::default();
        let request = |address: &str, local_only| Action::Host {
            id: "manual".into(),
            local_only,
            forward: Some(address.into()),
        };
        assert!(host
            .handle(request("https://invalid", false))
            .await
            .is_err());
        assert!(host
            .handle(request("frp.example.com:6000", true))
            .await
            .is_err());
        assert!(host.session.lock().unwrap().is_none());
        let info = host
            .handle(request("tcp://FRP.example.com:6000", false))
            .await
            .unwrap();
        assert_eq!(info["manual"]["forward"]["address"], "frp.example.com:6000");
        let link = info["link"].as_str().unwrap();
        assert!(!link.contains("via="));
        let mut via = Invite::parse(info["manual"]["link"].as_str().unwrap()).unwrap();
        assert_eq!(via.forward.take().unwrap().address, "frp.example.com:6000");
        assert_eq!(via.url(), link);
        let session = host.session.lock().unwrap();
        let active = session.as_ref().unwrap().host.as_ref().unwrap();
        assert!(active.mapping.is_none());
    });
}

#[test]
fn pending_links_belong_to_one_window_and_join_through_the_advertised_addresses() {
    runtime().unwrap().block_on(async {
        let (host, guest) = (Sharing::default(), Sharing::default());
        let info = host
            .handle(Action::Host {
                id: "window-1".into(),
                local_only: false,
                forward: None,
            })
            .await
            .unwrap();
        let link = info["link"].as_str().unwrap().to_owned();
        guest.invite(Invite::parse(&link).unwrap());
        assert_eq!(host.handle(Action::Pending).await.unwrap(), Value::Null);
        let details = guest.handle(Action::Pending).await.unwrap();
        assert_eq!(details["ips"], info["ips"]);
        assert_eq!(details["port"], info["port"]);
        assert!(details.get("link").is_none());
        guest
            .handle(Action::Join {
                id: "window-2".into(),
            })
            .await
            .unwrap();
        assert_eq!(guest.handle(Action::Pending).await.unwrap(), Value::Null);
        assert_eq!(receive(&guest, "window-2").await["kind"], "connected");
        assert_eq!(receive(&host, "window-1").await["kind"], "connected");
        assert!(host
            .handle(Action::Receive {
                id: "window-2".into()
            })
            .await
            .is_err());
        guest.reset();
        assert_eq!(receive(&host, "window-1").await["kind"], "left");
    });
}

#[test]
fn independent_rooms_authenticate_sync_and_close_in_isolation() {
    runtime().unwrap().block_on(async {
        let (a, b) = (Sharing::default(), Sharing::default());
        let first = a
            .start(
                "A".into(),
                Mode::Host {
                    local_only: false,
                    forward: None,
                },
            )
            .unwrap();
        let second = b
            .start(
                "B".into(),
                Mode::Host {
                    local_only: false,
                    forward: None,
                },
            )
            .unwrap();
        let one = Invite::parse(first["link"].as_str().unwrap()).unwrap();
        let two = Invite::parse(second["link"].as_str().unwrap()).unwrap();
        assert_ne!(one.port, two.port);
        assert_ne!(one.key, two.key);
        assert!(connect(local(one.port, two.key, false)).await.is_err());
        assert!(a
            .start(
                "extra".into(),
                Mode::Host {
                    local_only: true,
                    forward: None
                }
            )
            .is_err());
        let (c, d) = (Sharing::default(), Sharing::default());
        c.start("C".into(), Mode::Join(local(one.port, one.key, false)))
            .unwrap();
        d.start("D".into(), Mode::Join(local(two.port, two.key, true)))
            .unwrap();
        assert_eq!(receive(&c, "C").await["kind"], "connected");
        let connected = receive(&a, "A").await;
        assert_eq!(connected["kind"], "connected");
        assert_eq!(connected["peer"], 1);
        assert_eq!(receive(&d, "D").await["kind"], "connected");
        let peer = receive(&b, "B").await["peer"].as_u64().unwrap() as u32;
        a.reset();
        assert_eq!(receive(&c, "C").await["kind"], "left");
        assert!(connect(local(one.port, one.key, false)).await.is_err());
        b.handle(Action::Stop { id: "A".into() }).await.unwrap();
        d.handle(Action::Send {
            id: "D".into(),
            peer: 0,
            data: "你好".into(),
        })
        .await
        .unwrap();
        assert_eq!(
            receive(&b, "B").await,
            json!({"kind":"data","peer":peer,"data":"你好"})
        );
        b.handle(Action::Send {
            id: "B".into(),
            peer,
            data: "ack".into(),
        })
        .await
        .unwrap();
        assert_eq!(receive(&d, "D").await["data"], "ack");
        d.reset();
        assert_eq!(receive(&b, "B").await["kind"], "left");
    });
}

#[test]
fn local_members_require_a_live_host_and_a_single_use_window_invitation() {
    runtime().unwrap().block_on(async {
        let (socket, _, _port) = ports::listener(true).unwrap();
        assert!(socket.local_addr().unwrap().ip().is_loopback());
        let (host, guest) = (Sharing::default(), Sharing::default());
        let info = host
            .handle(Action::Host {
                id: "test".into(),
                local_only: true,
                forward: None,
            })
            .await
            .unwrap();
        assert!(info["link"].is_null());
        let web_key = URL_SAFE_NO_PAD
            .decode(info["webToken"].as_str().unwrap())
            .unwrap();
        assert_eq!(web_key.len(), 32);
        assert_ne!(web_key, host.local_member("test").unwrap().key);
        assert!(host
            .handle(Action::Forward {
                id: "test".into(),
                address: "frp.example.com:6000".into()
            })
            .await
            .is_err());
        assert!(host
            .handle(Action::Mapping {
                id: "test".into(),
                enabled: true
            })
            .await
            .is_err());
        assert_eq!(info["ips"], json!(["127.0.0.1"]));
        assert!(host.local_member("another").is_err());
        let invite = host.local_member("test").unwrap();
        assert!(Invite::parse(&invite.url()).is_err());
        guest.invite(invite);
        let pending = guest.handle(Action::Pending).await.unwrap();
        assert_eq!(pending["localOnly"], true);
        assert!(pending.get("link").is_none());
        guest.handle(Action::Cancel).await.unwrap();
        assert!(guest
            .handle(Action::Join { id: "guest".into() })
            .await
            .is_err());
        guest.invite(host.local_member("test").unwrap());
        guest
            .handle(Action::Join { id: "guest".into() })
            .await
            .unwrap();
        assert_eq!(receive(&guest, "guest").await["kind"], "connected");
        assert_eq!(receive(&host, "test").await["kind"], "connected");
        assert!(guest.local_member("guest").is_err());
        assert_eq!(guest.handle(Action::Pending).await.unwrap(), Value::Null);
        host.reset();
        assert!(host.local_member("test").is_err());
        assert_eq!(receive(&guest, "guest").await["kind"], "left");
    });
}

#[test]
fn web_assets_and_native_invites_end_with_the_loopback_room() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    async fn get(port: u16, path: &str) -> String {
        let mut socket = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        socket
            .write_all(format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut response = String::new();
        socket.read_to_string(&mut response).await.unwrap();
        response
    }
    pipe::runtime().unwrap().block_on(async {
        let host = Sharing::default();
        let start = || {
            host.handle(Action::Host {
                id: "loop".into(),
                local_only: true,
                forward: None,
            })
        };
        let first = start().await.unwrap();
        let old = host.local_member("loop").unwrap();
        let page = get(old.port, "/join").await;
        assert!(page.starts_with("HTTP/1.1 200 OK") && page.contains("mgcanvas-join"));
        assert!(
            page.contains("Cache-Control: no-store")
                && !page.contains(first["webToken"].as_str().unwrap())
        );
        assert!(get(old.port, "/app/sharing.js")
            .await
            .contains("text/javascript"));
        for path in [
            "/",
            "/desktop_share",
            "/app/../Cargo.toml",
            "/app/%2e%2e/main.js",
            "/app/missing.js",
        ] {
            assert!(get(old.port, path).await.starts_with("HTTP/1.1 404"));
        }
        assert!(host
            .session
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .peers
            .lock()
            .unwrap()
            .is_empty());
        let guest = Sharing::default();
        guest
            .start("local".into(), Mode::Join(old.clone()))
            .unwrap();
        assert_eq!(receive(&host, "loop").await["peer"], 1);
        assert_eq!(receive(&guest, "local").await["kind"], "connected");
        host.handle(Action::Stop { id: "loop".into() })
            .await
            .unwrap();
        assert_eq!(receive(&guest, "local").await["kind"], "left");
        assert!(TcpStream::connect(("127.0.0.1", old.port)).await.is_err());
        let next = start().await.unwrap();
        assert_ne!(first["webToken"], next["webToken"]);
        assert_ne!(old.key, host.local_member("loop").unwrap().key);
    });
}

// scripts/check-web-sharing.py drives the real host UI through this test-only
// stdio channel. No host controls are reachable from the HTTP listener.
#[test]
#[ignore = "requires the headless browser harness"]
fn browser_loopback_host() {
    use std::io::{BufRead, Write};
    pipe::runtime().unwrap().block_on(async {
        let host = Arc::new(Sharing::default());
        let (tx, mut rx) = mpsc::channel(32);
        tokio::task::spawn_blocking(move || {
            for line in io::stdin().lock().lines() {
                let request: (u64, Action) = serde_json::from_str(&line.unwrap()).unwrap();
                if tx.blocking_send(request).is_err() {
                    break;
                }
            }
        });
        println!("BROWSER {}", env!("CARGO_PKG_VERSION"));
        io::stdout().flush().unwrap();
        while let Some((id, action)) = rx.recv().await {
            assert!(matches!(
                &action,
                Action::Host {
                    local_only: true,
                    forward: None,
                    ..
                } | Action::Send { .. }
                    | Action::Ready { .. }
                    | Action::Preview { .. }
                    | Action::View { .. }
                    | Action::Receive { .. }
                    | Action::Disconnect { .. }
                    | Action::Stop { .. }
            ));
            let host = host.clone();
            tokio::spawn(async move {
                let result = host.handle(action).await;
                println!("REPLY {}", json!([id, result]));
                io::stdout().flush().unwrap();
            });
        }
        host.reset();
    });
}

#[test]
fn preview_fanout_skips_the_author_and_preserves_document_chunks() {
    runtime().unwrap().block_on(async {
        let host = Sharing::default();
        host.start(
            "H".into(),
            Mode::Host {
                local_only: true,
                forward: None,
            },
        )
        .unwrap();
        let join = |id: &str| {
            let guest = Sharing::default();
            guest
                .start(id.into(), Mode::Join(host.local_member("H").unwrap()))
                .unwrap();
            guest
        };
        let a = join("A");
        let connected = receive(&a, "A").await;
        assert_eq!(connected["realtime"], true);
        assert_eq!(connected["ip"], "127.0.0.1");
        let connected = receive(&host, "H").await;
        assert_eq!(connected["peer"], 1);
        assert_eq!(connected["ip"], "127.0.0.1");
        assert_eq!(connected["localIp"], "127.0.0.1");
        let b = join("B");
        assert_eq!(receive(&b, "B").await["realtime"], true);
        assert_eq!(receive(&host, "H").await["peer"], 2);
        let preview = |id: &str| Action::Preview {
            id: id.into(),
            member: 1,
            data: "[1,0,3,4,0]".into(),
        };
        let view = |id: &str, peer| Action::View {
            id: id.into(),
            member: 1,
            recipients: vec![peer],
            data: "[1,300,-40,1.25,1280,900]".into(),
        };
        a.handle(view("A", 0)).await.unwrap();
        assert_eq!(
            receive(&host, "H").await,
            json!({"kind":"view","peer":1,"data":"[[1,300,-40,1.25,1280,900]]"})
        );
        a.handle(preview("A")).await.unwrap();
        let event = receive(&host, "H").await;
        assert_eq!(
            event,
            json!({"kind":"preview","peer":1,"data":"[[1,0,3,4,0]]"})
        );
        let chunk = format!("+{}", "节点".repeat(40000));
        for data in [&chunk[..], ".last"] {
            host.handle(Action::Send {
                id: "H".into(),
                peer: 2,
                data: data.into(),
            })
            .await
            .unwrap();
            if data.starts_with('+') {
                assert_eq!(receive(&b, "B").await["data"], chunk);
                host.handle(Action::Ready {
                    id: "H".into(),
                    peer: 2,
                })
                .await
                .unwrap();
                assert_eq!(receive(&b, "B").await["kind"], "preview");
                host.handle(view("H", 2)).await.unwrap();
                assert_eq!(
                    receive(&b, "B").await,
                    json!({"kind":"view","peer":0,"data":"[[1,300,-40,1.25,1280,900]]"})
                );
                // B sees A before the host even polls IPC.
                a.handle(preview("A")).await.unwrap();
                assert_eq!(receive(&b, "B").await["data"], "[[1,0,3,4,0]]");
                assert_eq!(receive(&host, "H").await["kind"], "preview");
            }
        }
        assert_eq!(receive(&b, "B").await["data"], ".last");
        host.handle(Action::Send {
            id: "H".into(),
            peer: 1,
            data: ".commit".into(),
        })
        .await
        .unwrap();
        assert_eq!(receive(&a, "A").await["data"], ".commit");
        host.handle(Action::Disconnect {
            id: "H".into(),
            peer: 2,
        })
        .await
        .unwrap();
        assert_eq!(receive(&b, "B").await["kind"], "left");
    });
}

#[test]
fn full_room_keeps_a_fast_reader_live_while_the_host_ui_and_other_readers_stall() {
    runtime().unwrap().block_on(async {
        let host = Sharing::default();
        host.start(
            "H".into(),
            Mode::Host {
                local_only: true,
                forward: None,
            },
        )
        .unwrap();
        let mut guests = Vec::new();
        for member in 1..=MAX_CONNECTIONS {
            let guest = Sharing::default();
            guest
                .start("G".into(), Mode::Join(host.local_member("H").unwrap()))
                .unwrap();
            assert_eq!(receive(&guest, "G").await["realtime"], true);
            assert_eq!(receive(&host, "H").await["peer"], member);
            host.handle(Action::Ready {
                id: "H".into(),
                peer: member as u32,
            })
            .await
            .unwrap();
            guests.push(guest);
        }
        let sample = |x| format!("[1,0,{x},0,0]");
        let send = |data| Action::Preview {
            id: "G".into(),
            member: 1,
            data,
        };
        // Only member 2 polls. The other readers will fill their bounded IPC
        // queues and must continue to coalesce instead of delaying member 2.
        for x in 1..=96 {
            guests[0].handle(send(sample(x))).await.unwrap();
            assert_eq!(
                receive(&guests[1], "G").await["data"],
                format!("[{}]", sample(x))
            );
            if x == 64 {
                host.handle(Action::Send {
                    id: "H".into(),
                    peer: MAX_CONNECTIONS as u32,
                    data: ".committed".into(),
                })
                .await
                .unwrap();
            }
        }
        let last = format!("[{}]", sample(96));
        assert_eq!(receive(&host, "H").await["data"], last);
        let mut edits = 0;
        let mut samples = 0;
        timeout(Duration::from_secs(3), async {
            loop {
                let batch = guests
                    .last()
                    .unwrap()
                    .handle(Action::Receive { id: "G".into() })
                    .await
                    .unwrap();
                for event in batch.as_array().unwrap() {
                    if event["kind"] == "data" {
                        assert_eq!(event["data"], ".committed");
                        edits += 1;
                    } else {
                        samples += 1;
                        if event["data"] == last {
                            return;
                        }
                    }
                }
            }
        })
        .await
        .unwrap();
        assert_eq!(edits, 1);
        assert!(samples < 96);
        // An invalid member ID must terminate only its sender.
        guests[0].handle(send("[2]".into())).await.unwrap();
        assert_eq!(receive(&host, "H").await, json!({"kind":"left","peer":1}));
        host.handle(Action::Send {
            id: "H".into(),
            peer: 2,
            data: ".still-live".into(),
        })
        .await
        .unwrap();
        assert_eq!(receive(&guests[1], "G").await["data"], ".still-live");
    });
}
