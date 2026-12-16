//! UPnP IGD. Discovery, HTTP requests and control URLs are confined to the
//! selected gateway. Never replace a rule or remove one owned by another app.
use super::{
    public, Duration, External, Gateway, Ipv4Addr, Lease, Result, LIFETIME, REJECTED, UNAVAILABLE,
};
use crate::collaboration::{ports, wire};
use quick_xml::{events::Event, Reader};
use reqwest::{Client, Response, Url};
use std::{collections::HashMap, net::IpAddr};
use tokio::{net::UdpSocket, time::timeout};

const WAN2: &str = "urn:schemas-upnp-org:service:WANIPConnection:2";
const WAN1: &str = "urn:schemas-upnp-org:service:WANIPConnection:1";
const PPP: &str = "urn:schemas-upnp-org:service:WANPPPConnection:1";
const MAX_XML: usize = 256 * 1024;

fn trusted(url: &Url, ip: Ipv4Addr) -> bool {
    url.scheme() == "http"
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.host_str() == Some(ip.to_string().as_str())
        && url.port_or_known_default() != Some(0)
}

fn location(packet: &[u8], router: Ipv4Addr) -> Option<Url> {
    let text = std::str::from_utf8(packet).ok()?;
    let mut lines = text.lines();
    if lines.next()?.split_ascii_whitespace().nth(1) != Some("200") {
        return None;
    }
    let raw = lines
        .filter_map(|s| s.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("location"))?
        .1
        .trim();
    Url::parse(raw).ok().filter(|url| trusted(url, router))
}

async fn search(gateway: Gateway) -> Option<Url> {
    let socket = std::net::UdpSocket::bind((gateway.local, 0)).ok()?;
    socket2::SockRef::from(&socket)
        .set_multicast_if_v4(&gateway.local)
        .ok()?;
    socket.set_multicast_ttl_v4(1).ok()?;
    socket.set_nonblocking(true).ok()?;
    let socket = UdpSocket::from_std(socket).ok()?;
    for target in [
        "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
        "upnp:rootdevice",
    ] {
        let packet=format!("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: {target}\r\n\r\n");
        socket
            .send_to(packet.as_bytes(), (Ipv4Addr::new(239, 255, 255, 250), 1900))
            .await
            .ok()?;
    }
    let mut data = [0; 4096];
    loop {
        let (n, from) = socket.recv_from(&mut data).await.ok()?;
        if from.ip() == gateway.ip {
            if let Some(url) = location(&data[..n], gateway.ip) {
                return Some(url);
            }
        }
    }
}

#[derive(Default)]
struct Xml {
    services: Vec<(String, String)>,
    fields: HashMap<String, String>,
}

impl Xml {
    fn parse(text: &str) -> Result<Self> {
        let mut reader = Reader::from_str(text);
        let mut depth = 0usize;
        let mut data = Self::default();
        let mut service = String::new();
        let mut control = String::new();
        loop {
            match reader.read_event().map_err(|_| REJECTED)? {
                Event::Start(tag) => {
                    let local = tag.local_name();
                    let name = local.as_ref();
                    match name {
                        "serviceType"
                        | "controlURL"
                        | "URLBase"
                        | "errorCode"
                        | "NewExternalIPAddress"
                        | "NewReservedPort"
                        | "NewInternalPort"
                        | "NewInternalClient"
                        | "NewEnabled"
                        | "NewPortMappingDescription"
                        | "NewLeaseDuration" => {
                            let raw = reader.read_text(tag.name()).map_err(|_| REJECTED)?;
                            let raw = raw.xml10_content();
                            let value = quick_xml::escape::unescape(raw.trim())
                                .map_err(|_| REJECTED)?
                                .into_owned();
                            match name {
                                "serviceType" => service = value,
                                "controlURL" => control = value,
                                _ => {
                                    data.fields.insert(name.to_owned(), value);
                                }
                            }
                        }
                        _ => {
                            depth += 1;
                            if depth > 48 {
                                return Err(REJECTED.into());
                            }
                        }
                    }
                }
                Event::End(tag) => {
                    depth = depth.checked_sub(1).ok_or(REJECTED)?;
                    if tag.local_name().as_ref() == "service" {
                        if matches!(service.as_str(), WAN2 | WAN1 | PPP) && !control.is_empty() {
                            data.services
                                .push((std::mem::take(&mut service), std::mem::take(&mut control)));
                        }
                        service.clear();
                        control.clear();
                    }
                }
                Event::DocType(_) => return Err(REJECTED.into()),
                Event::Eof if depth == 0 => return Ok(data),
                Event::Eof => return Err(REJECTED.into()),
                _ => {}
            }
        }
    }

    fn field(&self, key: &str) -> &str {
        self.fields.get(key).map(String::as_str).unwrap_or("")
    }

    fn endpoint(&self, url: &Url, router: Ipv4Addr) -> Option<(String, Url)> {
        let base = self.fields.get("URLBase").and_then(|s| Url::parse(s).ok());
        let base = base.as_ref().unwrap_or(url);
        if !trusted(base, router) {
            return None;
        }
        for kind in [WAN2, WAN1, PPP] {
            for (name, path) in &self.services {
                if name == kind {
                    if let Ok(control) = base.join(path) {
                        if trusted(&control, router) {
                            return Some((name.clone(), control));
                        }
                    }
                }
            }
        }
        None
    }
}

async fn xml(mut response: Response) -> Result<Xml> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| REJECTED)? {
        if bytes.len() + chunk.len() > MAX_XML {
            return Err(REJECTED.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Xml::parse(std::str::from_utf8(&bytes).map_err(|_| REJECTED)?)
}

pub(super) struct Control {
    client: Client,
    service: String,
    url: Url,
    local: Ipv4Addr,
    port: u16,
    assigned: Option<u16>,
    description: String,
}

pub(super) async fn discover(gateway: Gateway, port: u16) -> Result<Control> {
    let url = timeout(Duration::from_millis(1800), search(gateway))
        .await
        .ok()
        .flatten()
        .ok_or(UNAVAILABLE)?;
    describe(gateway, port, url).await
}

pub(super) async fn describe(gateway: Gateway, port: u16, url: Url) -> Result<Control> {
    if !trusted(&url, gateway.ip) {
        return Err(UNAVAILABLE.into());
    }
    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .http1_only()
        .local_address(IpAddr::V4(gateway.local))
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| UNAVAILABLE)?;
    let response = client
        .get(url.clone())
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(UNAVAILABLE.into());
    }
    let (service, url) = xml(response)
        .await?
        .endpoint(&url, gateway.ip)
        .ok_or(UNAVAILABLE)?;
    let random = wire::random().map_err(|_| REJECTED)?;
    let description = format!(
        "MGCanvas-{:016x}",
        u64::from_be_bytes(random[..8].try_into().unwrap())
    );
    Ok(Control {
        client,
        service,
        url,
        local: gateway.local,
        port,
        assigned: None,
        description,
    })
}

fn selector(port: u16) -> String {
    format!("<NewRemoteHost></NewRemoteHost><NewExternalPort>{port}</NewExternalPort><NewProtocol>TCP</NewProtocol>")
}

impl Control {
    async fn action(&self, action: &str, arguments: &str) -> Result<Xml> {
        let service = &self.service;
        let body=format!("<?xml version=\"1.0\"?>\
            <s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">\
            <s:Body><u:{action} xmlns:u=\"{service}\">{arguments}</u:{action}></s:Body></s:Envelope>");
        let response = self
            .client
            .post(self.url.clone())
            .header("Content-Type", "text/xml; charset=\"utf-8\"")
            .header("SOAPAction", format!("\"{service}#{action}\""))
            .body(body)
            .send()
            .await
            .map_err(|_| REJECTED)?;
        let success = response.status().is_success();
        let data = xml(response).await?;
        match (success, data.field("errorCode")) {
            (true, "") => Ok(data),
            (_, "714") if action == "GetSpecificPortMappingEntry" => Ok(data),
            (_, "725") => Err("路由器只支持永久映射。为避免遗留开放端口，未启用映射。".into()),
            _ => Err(REJECTED.into()),
        }
    }

    async fn owned(&self, port: u16) -> Result<Option<Xml>> {
        let entry = self
            .action("GetSpecificPortMappingEntry", &selector(port))
            .await?;
        if entry.field("errorCode") == "714" {
            return Ok(None);
        }
        if entry.field("NewInternalClient").parse::<Ipv4Addr>() != Ok(self.local)
            || entry.field("NewInternalPort").parse::<u16>() != Ok(self.port)
            || entry.field("NewPortMappingDescription") != self.description
        {
            return Err("外部端口已有其他映射，已保留原规则。".into());
        }
        Ok(Some(entry))
    }

    pub(super) async fn renew(&mut self) -> Result<Lease> {
        let wan = self.action("GetExternalIPAddress", "").await?;
        let ip = wan
            .field("NewExternalIPAddress")
            .parse()
            .map_err(|_| REJECTED)?;
        public(ip)?;
        let any = self.assigned.is_none() && self.service == WAN2;
        let mut desired = self.assigned.unwrap_or(self.port);
        if self.assigned.is_some() {
            self.owned(desired).await?;
        } else {
            // v1 has no AddAnyPortMapping. Try a small number of other free external ports.
            for attempt in 0..4 {
                let entry = self
                    .action("GetSpecificPortMappingEntry", &selector(desired))
                    .await?;
                if entry.field("errorCode") == "714" {
                    break;
                }
                if attempt == 3 {
                    return Err("路由器上的候选端口已被占用，原映射已保留。".into());
                }
                desired = if desired == ports::LAST {
                    ports::FIRST
                } else {
                    desired + 1
                };
            }
        }
        let arguments = format!(
            "{}<NewInternalPort>{}</NewInternalPort><NewInternalClient>{}</NewInternalClient>\
            <NewEnabled>1</NewEnabled><NewPortMappingDescription>{}</NewPortMappingDescription>\
            <NewLeaseDuration>{LIFETIME}</NewLeaseDuration>",
            selector(desired),
            self.port,
            self.local,
            self.description
        );
        let added = self
            .action(
                if any {
                    "AddAnyPortMapping"
                } else {
                    "AddPortMapping"
                },
                &arguments,
            )
            .await?;
        let port = if any {
            added
                .field("NewReservedPort")
                .parse::<u16>()
                .map_err(|_| REJECTED)?
        } else {
            desired
        };
        self.assigned = Some(port);
        let entry = self.owned(port).await?.ok_or(REJECTED)?;
        if !matches!(entry.field("NewEnabled"), "1" | "true") {
            return Err(REJECTED.into());
        }
        let seconds = entry
            .field("NewLeaseDuration")
            .parse()
            .map_err(|_| REJECTED)?;
        Ok(Lease {
            external: External { ip, port },
            seconds,
        })
    }

    pub(super) async fn remove(&mut self) -> Result<()> {
        if let Some(port) = self.assigned {
            if self.owned(port).await?.is_some() {
                self.action("DeletePortMapping", &selector(port)).await?;
            }
            self.assigned = None;
        }
        Ok(())
    }
}

#[test]
fn discovery_and_control_urls_cannot_leave_the_gateway() {
    let gw = Ipv4Addr::new(192, 168, 1, 1);
    let url = location(
        b"HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.1:9000/device.xml\r\n",
        gw,
    )
    .unwrap();
    for path in [
        "//192.168.1.2/ctl",
        "http://localhost/",
        "http://x@192.168.1.1/",
        "file:///abc",
        "http://[::1]/",
    ] {
        let xml = Xml::parse(&format!(
            "<service><serviceType>{WAN1}</serviceType><controlURL>{path}</controlURL></service>"
        ))
        .unwrap();
        assert!(xml.endpoint(&url, gw).is_none());
    }
    assert!(Xml::parse("<!DOCTYPE x><service/>").is_err());
    assert!(location(
        b"HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.2/device.xml\r\n",
        gw
    )
    .is_none());
}
