use super::*;
use mg_canvas_desktop::desktop_control::pipe;

#[test]
fn invitations_cover_both_families_and_reject_unexpected_targets() {
    let invite = Invite {
        ips: vec![
            "10.1.2.3".parse().unwrap(),
            "2001:db8::4".parse().unwrap(),
            "fe80::c".parse().unwrap(),
        ],
        port: 53533,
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

async fn receive(room: &Sharing, id: &str) -> Value {
    timeout(
        Duration::from_secs(3),
        room.handle(Action::Receive { id: id.into() }),
    )
    .await
    .unwrap()
    .unwrap()
}

fn local(port: u16, key: [u8; 32], v6: bool) -> Invite {
    Invite {
        ips: vec![if v6 { "::1" } else { "127.0.0.1" }.parse().unwrap()],
        port,
        key,
    }
}

#[test]
fn pending_links_belong_to_one_window_and_join_through_the_advertised_addresses() {
    pipe::runtime().unwrap().block_on(async {
        let (host, guest) = (Sharing::default(), Sharing::default());
        let info = host
            .handle(Action::Host {
                id: "window-1".into(),
                local_only: false,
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
    pipe::runtime().unwrap().block_on(async {
        let (a, b) = (Sharing::default(), Sharing::default());
        let first = a
            .start("A".into(), Mode::Host { local_only: false })
            .unwrap();
        let second = b
            .start("B".into(), Mode::Host { local_only: false })
            .unwrap();
        let one = Invite::parse(first["link"].as_str().unwrap()).unwrap();
        let two = Invite::parse(second["link"].as_str().unwrap()).unwrap();
        assert_ne!(one.port, two.port);
        assert_ne!(one.key, two.key);
        assert!(connect(local(one.port, two.key, false)).await.is_err());
        assert!(a
            .start("extra".into(), Mode::Host { local_only: true })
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
    pipe::runtime().unwrap().block_on(async {
        let (socket, _) = listener(true).unwrap();
        assert!(socket.local_addr().unwrap().ip().is_loopback());
        let (host, guest) = (Sharing::default(), Sharing::default());
        let info = host
            .handle(Action::Host {
                id: "test".into(),
                local_only: true,
            })
            .await
            .unwrap();
        assert!(info["link"].is_null());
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
