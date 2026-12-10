use mg_canvas_desktop::desktop_control::{Failure, PROJECT_LIMIT, PROJECT_WIRE_LIMIT};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::{Arc, OnceLock};

pub type Revision = [u8; 32];
const LEGACY_MAGIC: &str = "MG-CANVAS-RECOVERY/1";
const JOURNAL_MAGIC: &str = "MG-CANVAS-RECOVERY/2\n";
const DRAFT_LIMIT: usize = 2 * 1024 * 1024;
const TAIL_LIMIT: usize = 256 * 1024;
const FRAME_LIMIT: usize = 128;
pub const RECOVERY_LIMIT: usize = PROJECT_WIRE_LIMIT + DRAFT_LIMIT + TAIL_LIMIT + 512;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    pub encoded: String,
    pub draft: Option<Value>,
    pub copy_only: bool,
}

pub fn digest(bytes: &[u8]) -> Revision {
    Sha256::digest(bytes).into()
}

pub(crate) fn hex(revision: Revision) -> String {
    revision.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn parse_revision(value: &str) -> Option<Revision> {
    if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut revision = [0; 32];
    for (index, byte) in revision.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16).ok()?;
    }
    Some(revision)
}

pub fn check_project_size(encoded: &str) -> Result<(), Failure> {
    let limit = if encoded.starts_with("MG-CANVAS-ZIP/1\n") {
        PROJECT_WIRE_LIMIT
    } else {
        PROJECT_LIMIT
    };
    if encoded.len() > limit {
        return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
    }
    Ok(())
}

fn draft_json(draft: Option<&Value>) -> Result<String, Failure> {
    let draft = draft.map_or_else(|| "null".into(), Value::to_string);
    if draft.len() > DRAFT_LIMIT {
        return Err(Failure::new("TOO_LARGE", "文字草稿超过恢复文件的容量。"));
    }
    Ok(draft)
}

pub fn recovery_bytes(
    base: Option<Revision>,
    encoded: &str,
    draft: Option<&Value>,
) -> Result<Vec<u8>, Failure> {
    let header = recovery_header(base, encoded, draft)?;
    let mut bytes = Vec::with_capacity(header.len() + encoded.len());
    bytes.extend_from_slice(header.as_bytes());
    bytes.extend_from_slice(encoded.as_bytes());
    Ok(bytes)
}

fn recovery_header(
    base: Option<Revision>,
    encoded: &str,
    draft: Option<&Value>,
) -> Result<String, Failure> {
    check_project_size(encoded)?;
    let base = base.map(hex).unwrap_or_else(|| "-".into());
    let draft = draft_json(draft)?;
    let mut checksum = Sha256::new();
    checksum.update(base.as_bytes());
    checksum.update(b"\n");
    checksum.update(draft.as_bytes());
    checksum.update(b"\n");
    checksum.update(encoded.as_bytes());
    let checksum = hex(checksum.finalize().into());
    Ok(format!("{LEGACY_MAGIC}\n{checksum}\n{base}\n{draft}\n"))
}

fn legacy_recovery(bytes: &[u8]) -> Option<(Option<Revision>, Recovery)> {
    let (magic, rest) = std::str::from_utf8(bytes).ok()?.split_once('\n')?;
    let (checksum, payload) = rest.split_once('\n')?;
    if magic != LEGACY_MAGIC || parse_revision(checksum)? != digest(payload.as_bytes()) {
        return None;
    }
    let (base, rest) = payload.split_once('\n')?;
    let base = if base == "-" {
        None
    } else {
        Some(parse_revision(base)?)
    };
    let (draft, encoded) = rest.split_once('\n')?;
    if draft.len() > DRAFT_LIMIT || check_project_size(encoded).is_err() {
        return None;
    }
    Some((
        base,
        Recovery {
            encoded: encoded.to_owned(),
            draft: serde_json::from_str(draft).ok()?,
            copy_only: false,
        },
    ))
}

#[derive(Clone)]
struct Splice {
    prefix: usize,
    suffix: usize,
    inserted: Arc<str>,
}

impl Splice {
    fn between(anchor: &str, encoded: &str) -> Self {
        const BLOCK: usize = 32 * 1024;
        let common = anchor.len().min(encoded.len());
        let anchor_bytes = anchor.as_bytes();
        let encoded_bytes = encoded.as_bytes();
        let mut prefix: usize = anchor_bytes[..common]
            .chunks(BLOCK)
            .zip(encoded_bytes[..common].chunks(BLOCK))
            .take_while(|(a, b)| a == b)
            .map(|(bytes, _)| bytes.len())
            .sum();
        prefix += anchor_bytes[prefix..common]
            .iter()
            .zip(&encoded_bytes[prefix..common])
            .take_while(|(a, b)| a == b)
            .count();
        while !anchor.is_char_boundary(prefix) || !encoded.is_char_boundary(prefix) {
            prefix -= 1;
        }
        let common = common - prefix;
        let mut suffix: usize = anchor_bytes[anchor.len() - common..]
            .rchunks(BLOCK)
            .zip(encoded_bytes[encoded.len() - common..].rchunks(BLOCK))
            .take_while(|(a, b)| a == b)
            .map(|(bytes, _)| bytes.len())
            .sum();
        suffix += anchor_bytes[anchor.len() - common..anchor.len() - suffix]
            .iter()
            .rev()
            .zip(
                encoded_bytes[encoded.len() - common..encoded.len() - suffix]
                    .iter()
                    .rev(),
            )
            .take_while(|(a, b)| a == b)
            .count();
        while !anchor.is_char_boundary(anchor.len() - suffix)
            || !encoded.is_char_boundary(encoded.len() - suffix)
        {
            suffix -= 1;
        }
        Self {
            prefix,
            suffix,
            inserted: Arc::from(&encoded[prefix..encoded.len() - suffix]),
        }
    }

    fn restore(&self, anchor: &str) -> String {
        let mut out = String::with_capacity(self.prefix + self.suffix + self.inserted.len());
        out.push_str(&anchor[..self.prefix]);
        out.push_str(&self.inserted);
        out.push_str(&anchor[anchor.len() - self.suffix..]);
        out
    }
}

fn frame_checksum(anchor: Revision, payload: &[u8]) -> Revision {
    let mut hash = Sha256::new();
    hash.update(anchor);
    hash.update(payload);
    hash.finalize().into()
}

#[derive(Clone)]
pub struct Journal {
    anchor: Arc<str>,
    anchor_revision: OnceLock<Revision>,
    latest: Splice,
    hash: Sha256,
    size: usize,
    tail: usize,
    frames: usize,
}

pub struct JournalFrame {
    pub bytes: Vec<u8>,
    splice: Splice,
}

impl Journal {
    pub fn start(
        base: Option<Revision>,
        encoded: &str,
        draft: Option<&Value>,
    ) -> Result<(Vec<u8>, Self), Failure> {
        let header = recovery_header(base, encoded, draft)?;
        let len = header.len() + encoded.len();
        let prefix = format!("{JOURNAL_MAGIC}{len}\n");
        let mut bytes = Vec::with_capacity(prefix.len() + len);
        bytes.extend_from_slice(prefix.as_bytes());
        bytes.extend_from_slice(header.as_bytes());
        bytes.extend_from_slice(encoded.as_bytes());
        let size = bytes.len();
        let mut hash = Sha256::new();
        hash.update(&bytes);
        let journal = Self {
            anchor: Arc::from(encoded),
            anchor_revision: OnceLock::new(),
            latest: Splice {
                prefix: encoded.len(),
                suffix: 0,
                inserted: Arc::from(""),
            },
            hash,
            size,
            tail: 0,
            frames: 0,
        };
        Ok((bytes, journal))
    }

    pub fn encoded(&self) -> String {
        self.latest.restore(&self.anchor)
    }

    pub fn len(&self) -> u64 {
        self.size as u64
    }

    pub fn revision(&self) -> Revision {
        self.hash.clone().finalize().into()
    }

    pub fn frame(
        &self,
        encoded: Option<&str>,
        draft: Option<&Value>,
    ) -> Result<Option<JournalFrame>, Failure> {
        let draft = draft_json(draft)?;
        if self.frames == FRAME_LIMIT {
            return Ok(None);
        }
        let splice = match encoded {
            Some(encoded) => {
                check_project_size(encoded)?;
                Splice::between(&self.anchor, encoded)
            }
            None => self.latest.clone(),
        };
        let len = 12 + draft.len() + splice.inserted.len();
        if self.tail + 36 + len > TAIL_LIMIT {
            return Ok(None);
        }
        let mut bytes = Vec::with_capacity(36 + len);
        bytes.extend_from_slice(&(len as u32).to_le_bytes());
        bytes.extend_from_slice(&[0; 32]);
        for n in [splice.prefix, splice.suffix, draft.len()] {
            bytes.extend_from_slice(&(n as u32).to_le_bytes());
        }
        bytes.extend_from_slice(draft.as_bytes());
        bytes.extend_from_slice(splice.inserted.as_bytes());
        let anchor = self
            .anchor_revision
            .get_or_init(|| digest(self.anchor.as_bytes()));
        let checksum = frame_checksum(*anchor, &bytes[36..]);
        bytes[4..36].copy_from_slice(&checksum);
        Ok(Some(JournalFrame { bytes, splice }))
    }

    pub fn commit(&mut self, frame: JournalFrame) -> Revision {
        self.latest = frame.splice;
        self.hash.update(&frame.bytes);
        self.size += frame.bytes.len();
        self.tail += frame.bytes.len();
        self.frames += 1;
        self.revision()
    }
}

fn as_usize(data: &[u8]) -> Option<usize> {
    Some(u32::from_le_bytes(data.try_into().ok()?) as usize)
}

fn next_frame<'a>(
    data: &mut &'a [u8],
    anchor: &str,
    revision: Revision,
) -> Option<(Splice, Option<Value>)> {
    let len = as_usize(data.get(..4)?)?;
    if !(12..=TAIL_LIMIT).contains(&len) {
        return None;
    }
    let payload = data.get(36..36 + len)?;
    if frame_checksum(revision, payload) != data[4..36] {
        return None;
    }
    let prefix = as_usize(&payload[..4])?;
    let suffix = as_usize(&payload[4..8])?;
    let draft_len = as_usize(&payload[8..12])?;
    let start_suffix = anchor.len().checked_sub(suffix)?;
    if prefix > start_suffix
        || !anchor.is_char_boundary(prefix)
        || !anchor.is_char_boundary(start_suffix)
        || draft_len > DRAFT_LIMIT
    {
        return None;
    }
    let draft = serde_json::from_slice(payload.get(12..12 + draft_len)?).ok()?;
    let inserted = std::str::from_utf8(payload.get(12 + draft_len..)?).ok()?;
    if prefix + suffix + inserted.len() > PROJECT_WIRE_LIMIT {
        return None;
    }
    *data = &data[36 + len..];
    Some((
        Splice {
            prefix,
            suffix,
            inserted: Arc::from(inserted),
        },
        draft,
    ))
}

pub fn decode_recovery(bytes: &[u8]) -> Option<(Option<Revision>, Recovery)> {
    let Some(rest) = bytes.strip_prefix(JOURNAL_MAGIC.as_bytes()) else {
        return legacy_recovery(bytes);
    };
    let end = rest
        .get(..rest.len().min(12))?
        .iter()
        .position(|byte| *byte == b'\n')?;
    let len: usize = std::str::from_utf8(&rest[..end]).ok()?.parse().ok()?;
    let rest = &rest[end + 1..];
    let (base, mut recovery) = legacy_recovery(rest.get(..len)?)?;
    let mut remaining = &rest[len..];
    remaining = &remaining[..remaining.len().min(TAIL_LIMIT)];
    if !remaining.is_empty() {
        let revision = digest(recovery.encoded.as_bytes());
        let mut latest = None;
        for _ in 0..FRAME_LIMIT {
            let Some(frame) = next_frame(&mut remaining, &recovery.encoded, revision) else {
                break;
            };
            latest = Some(frame);
        }
        // A terminated append cannot displace the most recent checked frame.
        if let Some((splice, draft)) = latest {
            recovery.encoded = splice.restore(&recovery.encoded);
            recovery.draft = draft;
        }
    }
    Some((base, recovery))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn small_utf8_frames_keep_the_image_and_a_torn_frame_keeps_the_last_checkpoint() {
        let asset = "a".repeat(1024 * 1024);
        let initial = format!(r#"{{"title":"甲字","assets":{{"pic":"{asset}"}}}}"#);
        let changed = initial.replacen("甲字", "电工🧰", 1);
        let base = Some(digest(initial.as_bytes()));
        let (mut bytes, mut journal) = Journal::start(base, &initial, None).unwrap();
        let frame = journal
            .frame(Some(&changed), Some(&json!({"value":"草稿"})))
            .unwrap()
            .unwrap();
        assert!(frame.bytes.len() < 160);
        bytes.extend_from_slice(&frame.bytes);
        assert_eq!(journal.commit(frame), digest(&bytes));
        let stable = journal
            .frame(None, Some(&json!({"value":"最新"})))
            .unwrap()
            .unwrap();
        bytes.extend_from_slice(&stable.bytes);
        journal.commit(stable);
        let torn = journal
            .frame(None, Some(&json!({"value":"中断"})))
            .unwrap()
            .unwrap();
        bytes.extend_from_slice(&torn.bytes[..torn.bytes.len() - 1]);
        let (expected, recovered) = decode_recovery(&bytes).unwrap();
        assert_eq!(expected, base);
        assert_eq!(recovered.encoded, changed);
        assert_eq!(recovered.draft, Some(json!({"value":"最新"})));
        assert_eq!(journal.encoded(), changed);
        assert_eq!(
            decode_recovery(&recovery_bytes(base, &initial, None).unwrap())
                .unwrap()
                .1
                .encoded,
            initial
        );
    }
}
