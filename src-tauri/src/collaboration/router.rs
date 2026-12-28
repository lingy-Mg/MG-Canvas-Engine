//! Only the host can request a mapping. Neither the gateway nor the internal port
//! is supplied by the WebView, an invitation or a network peer.
#[cfg(test)]
mod tests;
mod udp;
mod upnp;

use super::{invite::External, ports::Port, Event, Invite};
use serde::Serialize;
use std::{
    net::{IpAddr, Ipv4Addr},
    sync::Arc,
    time::Duration,
};
use tokio::{sync::mpsc, time::timeout};
#[cfg(windows)]
use windows_sys::Win32::{
    NetworkManagement::IpHelper::{GetBestRoute2, MIB_IPFORWARD_ROW2},
    Networking::WinSock::{AF_INET, SOCKADDR_INET},
};

const LIFETIME: u32 = 600;
const UNAVAILABLE: &str =
    "找不到支持自动映射的默认路由器。请检查 UPnP、PCP 或 NAT-PMP 设置，仍可在局域网内共享。";
const REJECTED: &str = "路由器未确认临时 TCP 映射。请检查路由器权限或端口占用。";
const CLEANUP: &str = "未能确认路由器已删除映射。请在路由器中核对，临时租约到期后不再续租。";
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(super) enum Report {
    Active {
        external: External,
        protocol: &'static str,
        link: String,
    },
    Failed {
        message: String,
    },
    Off {
        warning: Option<&'static str>,
    },
}

#[derive(Clone, Copy)]
struct Gateway {
    local: Ipv4Addr,
    ip: Ipv4Addr,
}

impl Gateway {
    #[cfg(windows)]
    fn route() -> Result<(Ipv4Addr, Ipv4Addr)> {
        // Windows routing-table lookup only. No probe is sent to the documentation address.
        let mut dst = SOCKADDR_INET::default();
        dst.Ipv4.sin_family = AF_INET;
        dst.Ipv4.sin_addr.S_un.S_addr = u32::from_ne_bytes([192, 0, 2, 1]);
        let mut route = MIB_IPFORWARD_ROW2::default();
        let mut source = SOCKADDR_INET::default();
        let (local, ip) = unsafe {
            if GetBestRoute2(
                std::ptr::null(),
                0,
                std::ptr::null(),
                &dst,
                0,
                &mut route,
                &mut source,
            ) != 0
                || route.Loopback
                || route.DestinationPrefix.PrefixLength != 0
                || source.si_family != AF_INET
                || route.NextHop.si_family != AF_INET
            {
                return Err(UNAVAILABLE.into());
            }
            (
                Ipv4Addr::from(source.Ipv4.sin_addr.S_un.S_addr.to_ne_bytes()),
                Ipv4Addr::from(route.NextHop.Ipv4.sin_addr.S_un.S_addr.to_ne_bytes()),
            )
        };
        Ok((local, ip))
    }

    #[cfg(target_os = "macos")]
    fn route() -> Result<(Ipv4Addr, Ipv4Addr)> {
        // Read the numeric IPv4 default route only. No shell, DNS lookup or
        // address supplied by a peer. Reject tunnels and off-link gateways.
        let output = std::process::Command::new("/sbin/route")
            .args(["-n", "get", "-inet", "default"])
            .env_clear()
            .output()
            .map_err(|_| UNAVAILABLE)?;
        if !output.status.success() {
            return Err(UNAVAILABLE.into());
        }
        let text = std::str::from_utf8(&output.stdout).map_err(|_| UNAVAILABLE)?;
        let (interface, ip) = mac_route(text).ok_or(UNAVAILABLE)?;
        let local = super::invite::gateway_source(interface, ip).ok_or(UNAVAILABLE)?;
        Ok((local, ip))
    }

    fn current(invite: &Invite) -> Result<Self> {
        let (local, ip) = Self::route()?;
        if !ip.is_private()
            || !local.is_private()
            || ip == local
            || !invite.ips.contains(&IpAddr::V4(local))
        {
            return Err(
                "未找到可用于映射的内网 IPv4 默认网关。请检查网络或 VPN，仍可使用原邀请。".into(),
            );
        }
        Ok(Self { local, ip })
    }
}

#[cfg(target_os = "macos")]
fn mac_route(output: &str) -> Option<(&str, Ipv4Addr)> {
    let field = |name| output.lines().find_map(|line| {
        let (key, value) = line.trim().split_once(':')?;
        (key == name).then(|| value.trim())
    });
    if field("destination")? != "default" || field("mask")? != "default" {
        return None;
    }
    let flags: Vec<_> = field("flags")?.trim_matches(['<', '>']).split(',').collect();
    if !flags.contains(&"UP") || !flags.contains(&"GATEWAY")
        || flags.iter().any(|flag| matches!(*flag, "REJECT" | "BLACKHOLE" | "HOST")) {
        return None;
    }
    Some((field("interface")?, field("gateway")?.parse().ok()?))
}

struct Lease {
    external: External,
    seconds: u32,
}

fn public(ip: Ipv4Addr) -> Result<()> {
    if !(External { ip, port: 1024 }).valid() {
        return Err(format!("路由器报告的 WAN 地址 {ip} 不是可用公网 IPv4。可能存在多级路由或运营商 NAT，邀请保留原地址。"));
    }
    Ok(())
}

enum Control {
    Udp(udp::Control),
    Upnp(upnp::Control),
}

impl Control {
    async fn discover(gateway: Gateway, port: u16) -> Result<Self> {
        if let Some(client) = udp::discover(gateway, port).await? {
            return Ok(Self::Udp(client));
        }
        Ok(Self::Upnp(upnp::discover(gateway, port).await?))
    }

    fn protocol(&self) -> &'static str {
        match self {
            Self::Udp(c) => c.name(),
            Self::Upnp(_) => "UPnP",
        }
    }

    async fn renew(&mut self) -> Result<Lease> {
        let lease = match self {
            Self::Udp(c) => c.renew().await?,
            Self::Upnp(c) => c.renew().await?,
        };
        public(lease.external.ip)?;
        if !lease.external.valid() || !(15..=86_400).contains(&lease.seconds) {
            return Err(REJECTED.into());
        }
        Ok(lease)
    }

    async fn release(&mut self) -> Option<&'static str> {
        let result = match self {
            Self::Udp(c) => c.remove().await,
            Self::Upnp(c) => c.remove().await,
        };
        result.err().map(|_| CLEANUP)
    }
}

async fn notify(events: &mpsc::WeakSender<Event>, report: Report) -> bool {
    let Some(tx) = events.upgrade() else {
        return false;
    };
    matches!(
        timeout(Duration::from_secs(2), tx.send(Event::Mapping { report })).await,
        Ok(Ok(()))
    )
}

// One serial worker per opted-in host. A closed command channel means the
// workbench or session is gone. Even an in-flight add is followed by cleanup.
async fn worker<F: std::future::Future<Output = Result<Control>> + Send>(
    mut invite: Invite,
    mut commands: mpsc::Receiver<bool>,
    events: mpsc::WeakSender<Event>,
    discover: impl Fn(&Invite) -> F,
) {
    while let Some(enable) = commands.recv().await {
        if commands.is_closed() {
            break;
        }
        if !enable {
            notify(&events, Report::Off { warning: None }).await;
            continue;
        }
        let mut router = match discover(&invite).await {
            Ok(control) => control,
            Err(message) => {
                notify(&events, Report::Failed { message }).await;
                continue;
            }
        };
        // A cancellation queued during discovery must not create a mapping.
        if commands.is_closed() {
            break;
        }
        if matches!(commands.try_recv(), Ok(false)) {
            notify(&events, Report::Off { warning: None }).await;
            continue;
        }
        let mut previous = None;
        let mut failure = None;
        while !commands.is_closed() {
            let lease = match router.renew().await {
                Ok(lease) => lease,
                Err(msg) => {
                    failure = Some(msg);
                    break;
                }
            };
            if commands.is_closed() || matches!(commands.try_recv(), Ok(false)) {
                break;
            }
            if previous != Some(lease.external) {
                invite.external = Some(lease.external);
                let report = Report::Active {
                    external: lease.external,
                    protocol: router.protocol(),
                    link: invite.url(),
                };
                if !notify(&events, report).await {
                    break;
                }
                previous = Some(lease.external);
            }
            match timeout(
                Duration::from_secs((lease.seconds / 2).min(LIFETIME / 2) as u64),
                commands.recv(),
            )
            .await
            {
                Ok(Some(true)) | Err(_) => continue,
                _ => break,
            }
        }
        let warning = router.release().await;
        if commands.is_closed() {
            break;
        }
        let report = if let Some(mut message) = failure {
            if let Some(note) = warning {
                message.push_str(note);
            }
            Report::Failed { message }
        } else {
            Report::Off { warning }
        };
        notify(&events, report).await;
    }
}

pub(super) fn spawn(
    invite: Invite,
    port: Arc<Port>,
    events: mpsc::WeakSender<Event>,
) -> mpsc::Sender<bool> {
    let (tx, rx) = mpsc::channel(1);
    tokio::spawn(async move {
        worker(invite, rx, events, |invite| {
            let gateway = Gateway::current(invite);
            let number = port.number();
            async move { Control::discover(gateway?, number).await }
        })
        .await;
    });
    tx
}
