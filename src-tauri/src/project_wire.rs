use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{borrow::Cow, io};

pub const ARGUMENT_LIMIT: usize = 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "action",
    content = "args",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Request {
    Focus,
    NewWindow,
    Join { link: String },
    Tools,
    Call { name: String, arguments: Value },
    Open { path: std::path::PathBuf },
    Snapshot,
}

// Match platform/project-format.ts and features/image-assets.ts, including
// Base64 expansion when the original resources are written as editable JSON.
pub const PROJECT_LIMIT: usize = 288 * 1024 * 1024;
pub const ASSET_LIMIT: usize = 192 * 1024 * 1024;
pub const ENCRYPTED_MAGIC: &[u8; 8] = b"\x89MGCE\r\n\x1a";
const ZIP_WIRE: &str = "MG-CANVAS-ZIP/1\n";
pub const PROJECT_WIRE_LIMIT: usize = PROJECT_LIMIT / 3 * 4 + ZIP_WIRE.len();

#[derive(Debug, Serialize)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
}

impl Failure {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn io(error: io::Error) -> Self {
        Self::new("IO", error.to_string())
    }

    pub fn result(&self) -> Value {
        json!({"ok":false,"code":self.code,"message":self.message})
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Failure {}

pub fn project_wire(bytes: Vec<u8>) -> Result<String, Failure> {
    if bytes.starts_with(ENCRYPTED_MAGIC) {
        return Err(Failure::new(
            "ENCRYPTED",
            "请在支持加密画板的桌面工作台中打开。",
        ));
    }
    if bytes.starts_with(b"PK\x03\x04") {
        return Ok(zip_project_wire(&bytes));
    }
    String::from_utf8(bytes).map_err(|_| Failure::new("INVALID", "工程文件不是有效的 UTF-8。"))
}

pub fn zip_project_wire(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(ZIP_WIRE.len() + bytes.len().div_ceil(3) * 4);
    encoded.push_str(ZIP_WIRE);
    STANDARD.encode_string(bytes, &mut encoded);
    encoded
}

pub fn project_disk_bytes(encoded: &str) -> Result<Cow<'_, [u8]>, Failure> {
    let bytes = if let Some(base64) = encoded.strip_prefix(ZIP_WIRE) {
        if encoded.len() > PROJECT_WIRE_LIMIT {
            return Err(Failure::new("TOO_LARGE", "工程文件超过 288 MiB。"));
        }
        let bytes = STANDARD
            .decode(base64)
            .map_err(|_| Failure::new("INVALID", "ZIP 工程数据无效。"))?;
        if !bytes.starts_with(b"PK\x03\x04") {
            return Err(Failure::new("INVALID", "ZIP 工程数据无效。"));
        }
        Cow::Owned(bytes)
    } else {
        Cow::Borrowed(encoded.as_bytes())
    };
    if bytes.len() > PROJECT_LIMIT {
        return Err(Failure::new("TOO_LARGE", "工程文件超过 288 MiB。"));
    }
    Ok(bytes)
}
