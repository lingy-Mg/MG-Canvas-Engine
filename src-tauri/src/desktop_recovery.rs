use mg_canvas_desktop::desktop_control::{
    project_disk_bytes, Failure, PROJECT_LIMIT, PROJECT_WIRE_LIMIT,
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::Arc;

pub type Revision = [u8; 32];
const LEGACY_MAGIC: &str = "MG-CANVAS-RECOVERY/1";
const TEXT_JOURNAL_MAGIC: &[u8] = b"MG-CANVAS-RECOVERY/2\n";
const JOURNAL_MAGIC: &[u8] = b"MG-CANVAS-RECOVERY/3\n";
const HEADER_FIELDS: usize = 1 + 32 + 4;
const REUSE_CHECKPOINT: u32 = u32::MAX;
const DRAFT_LIMIT: usize = 2 * 1024 * 1024;
const TAIL_LIMIT: usize = 256 * 1024;
const FRAME_LIMIT: usize = 128;
pub const RECOVERY_LIMIT: usize = PROJECT_WIRE_LIMIT + DRAFT_LIMIT + TAIL_LIMIT + 512;

pub struct Recovery {
    pub contents: Vec<u8>,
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

fn check_project_size(encoded: &str) -> Result<(), Failure> {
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

#[cfg(test)]
pub(crate) fn legacy_recovery_bytes(
    base: Option<Revision>,
    encoded: &str,
    draft: Option<&Value>,
) -> Result<Vec<u8>, Failure> {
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
    let mut bytes = format!("{LEGACY_MAGIC}\n{checksum}\n{base}\n{draft}\n").into_bytes();
    bytes.extend_from_slice(encoded.as_bytes());
    Ok(bytes)
}

fn legacy_recovery(bytes: &[u8]) -> Option<(Option<Revision>, &str, Option<Value>)> {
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
    Some((base, encoded, serde_json::from_str(draft).ok()?))
}

#[derive(Clone)]
struct Splice {
    prefix: usize,
    suffix: usize,
    inserted: Arc<[u8]>,
}

impl Splice {
    fn between(anchor: &[u8], contents: &[u8], limit: usize) -> Option<Self> {
        const BLOCK: usize = 32 * 1024;
        let common = anchor.len().min(contents.len());
        let mut prefix: usize = anchor[..common]
            .chunks(BLOCK)
            .zip(contents[..common].chunks(BLOCK))
            .take_while(|(a, b)| a == b)
            .map(|(bytes, _)| bytes.len())
            .sum();
        prefix += anchor[prefix..common]
            .iter()
            .zip(&contents[prefix..common])
            .take_while(|(a, b)| a == b)
            .count();
        let common = common - prefix;
        let mut suffix: usize = anchor[anchor.len() - common..]
            .rchunks(BLOCK)
            .zip(contents[contents.len() - common..].rchunks(BLOCK))
            .take_while(|(a, b)| a == b)
            .map(|(bytes, _)| bytes.len())
            .sum();
        suffix += anchor[anchor.len() - common..anchor.len() - suffix]
            .iter()
            .rev()
            .zip(
                contents[contents.len() - common..contents.len() - suffix]
                    .iter()
                    .rev(),
            )
            .take_while(|(a, b)| a == b)
            .count();
        let inserted = &contents[prefix..contents.len() - suffix];
        (inserted.len() <= limit).then(|| Self {
            prefix,
            suffix,
            inserted: Arc::from(inserted),
        })
    }

    fn restore(&self, anchor: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.prefix + self.suffix + self.inserted.len());
        out.extend_from_slice(&anchor[..self.prefix]);
        out.extend_from_slice(&self.inserted);
        out.extend_from_slice(&anchor[anchor.len() - self.suffix..]);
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
    anchor: Arc<Vec<u8>>,
    anchor_revision: Revision,
    latest: Splice,
    has_draft: bool,
    hash: Sha256,
    size: usize,
    tail: usize,
    frames: usize,
}

pub struct JournalFrame {
    pub bytes: Vec<u8>,
    splice: Option<Splice>,
    has_draft: bool,
}

impl Journal {
    pub fn start(
        base: Option<Revision>,
        anchor: Arc<Vec<u8>>,
        draft: Option<&Value>,
    ) -> Result<(Vec<u8>, Revision, Self), Failure> {
        if anchor.len() > PROJECT_LIMIT {
            return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
        }
        let draft = draft_json(draft)?;
        let len = HEADER_FIELDS + draft.len() + anchor.len();
        let mut header = Vec::with_capacity(JOURNAL_MAGIC.len() + 4 + HEADER_FIELDS + draft.len());
        header.extend_from_slice(JOURNAL_MAGIC);
        header.extend_from_slice(&(len as u32).to_le_bytes());
        header.push(u8::from(base.is_some()));
        header.extend_from_slice(&base.unwrap_or_default());
        header.extend_from_slice(&(draft.len() as u32).to_le_bytes());
        header.extend_from_slice(draft.as_bytes());

        // The checksum follows the anchor, so the same hash state can also
        // track the version of the full sidecar as frames are appended.
        let mut hash = Sha256::new();
        hash.update(&header);
        hash.update(&*anchor);
        let anchor_revision = hash.clone().finalize().into();
        hash.update(anchor_revision);
        let size = header.len() + anchor.len() + 32;
        let journal = Self {
            anchor_revision,
            latest: Splice {
                prefix: anchor.len(),
                suffix: 0,
                inserted: Arc::from([]),
            },
            anchor,
            has_draft: draft != "null",
            hash,
            size,
            tail: 0,
            frames: 0,
        };
        Ok((header, anchor_revision, journal))
    }

    pub fn snapshot(&self) -> Arc<Vec<u8>> {
        if self.latest.prefix == self.anchor.len() && self.latest.inserted.is_empty() {
            self.anchor.clone()
        } else {
            Arc::new(self.latest.restore(&self.anchor))
        }
    }

    pub fn parts(&self) -> [&[u8]; 3] {
        [
            &self.anchor[..self.latest.prefix],
            &self.latest.inserted,
            &self.anchor[self.anchor.len() - self.latest.suffix..],
        ]
    }

    pub fn archive_tail(&self, mut offset: usize) -> Vec<u8> {
        let mut tail = Vec::new();
        for part in self.parts() {
            let skip = offset.min(part.len());
            tail.extend_from_slice(&part[skip..]);
            offset -= skip;
        }
        tail
    }

    pub fn has_draft(&self) -> bool {
        self.has_draft
    }

    pub fn len(&self) -> u64 {
        self.size as u64
    }

    pub fn revision(&self) -> Revision {
        self.hash.clone().finalize().into()
    }

    pub fn frame(
        &self,
        contents: Option<&[u8]>,
        draft: Option<&Value>,
    ) -> Result<Option<JournalFrame>, Failure> {
        let draft = draft_json(draft)?;
        let Some(limit) = self.frame_capacity(&draft) else {
            return Ok(None);
        };
        let splice = match contents {
            Some(contents) => {
                if contents.len() > PROJECT_LIMIT {
                    return Err(Failure::new("TOO_LARGE", "工程文件超过 72 MiB。"));
                }
                let Some(splice) = Splice::between(&self.anchor, contents, limit) else {
                    return Ok(None);
                };
                Some(splice)
            }
            None => None,
        };
        Ok(Some(self.encode_frame(splice, &draft)))
    }

    pub fn frame_for_tail(
        &self,
        offset: usize,
        tail: &[u8],
        draft: Option<&Value>,
    ) -> Result<Option<JournalFrame>, Failure> {
        let draft = draft_json(draft)?;
        let Some(limit) = self.frame_capacity(&draft) else {
            return Ok(None);
        };
        let Some(mut splice) = self
            .anchor
            .get(offset..)
            .and_then(|anchor| Splice::between(anchor, tail, limit))
        else {
            return Ok(None);
        };
        splice.prefix += offset;
        Ok(Some(self.encode_frame(Some(splice), &draft)))
    }

    fn frame_capacity(&self, draft: &str) -> Option<usize> {
        if self.frames == FRAME_LIMIT {
            return None;
        }
        TAIL_LIMIT.checked_sub(self.tail + 36 + 12 + draft.len())
    }

    fn encode_frame(&self, splice: Option<Splice>, draft: &str) -> JournalFrame {
        let (prefix, suffix, inserted) =
            splice
                .as_ref()
                .map_or((REUSE_CHECKPOINT, 0, &[][..]), |splice| {
                    (
                        splice.prefix as u32,
                        splice.suffix as u32,
                        &splice.inserted[..],
                    )
                });
        let len = 12 + draft.len() + inserted.len();
        let mut bytes = Vec::with_capacity(36 + len);
        bytes.extend_from_slice(&(len as u32).to_le_bytes());
        bytes.extend_from_slice(&[0; 32]);
        for n in [prefix, suffix, draft.len() as u32] {
            bytes.extend_from_slice(&n.to_le_bytes());
        }
        bytes.extend_from_slice(draft.as_bytes());
        bytes.extend_from_slice(inserted);
        let checksum = frame_checksum(self.anchor_revision, &bytes[36..]);
        bytes[4..36].copy_from_slice(&checksum);
        JournalFrame {
            bytes,
            splice,
            has_draft: draft != "null",
        }
    }

    pub fn commit(&mut self, frame: JournalFrame) -> Revision {
        if let Some(splice) = frame.splice {
            self.latest = splice;
        }
        self.has_draft = frame.has_draft;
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
    anchor_len: usize,
    revision: Revision,
    legacy: Option<&str>,
) -> Option<(Option<Splice>, Option<Value>)> {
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
    if draft_len > DRAFT_LIMIT {
        return None;
    }
    let draft = serde_json::from_slice(payload.get(12..12 + draft_len)?).ok()?;
    let inserted = payload.get(12 + draft_len..)?;
    if legacy.is_none() && prefix == REUSE_CHECKPOINT as usize && suffix == 0 && inserted.is_empty()
    {
        *data = &data[36 + len..];
        return Some((None, draft));
    }
    let start_suffix = anchor_len.checked_sub(suffix)?;
    if prefix > start_suffix {
        return None;
    }
    if let Some(anchor) = legacy {
        if !anchor.is_char_boundary(prefix) || !anchor.is_char_boundary(start_suffix) {
            return None;
        }
        std::str::from_utf8(inserted).ok()?;
    }
    let limit = if legacy.is_some() {
        PROJECT_WIRE_LIMIT
    } else {
        PROJECT_LIMIT
    };
    if prefix + suffix + inserted.len() > limit {
        return None;
    }
    *data = &data[36 + len..];
    Some((
        Some(Splice {
            prefix,
            suffix,
            inserted: Arc::from(inserted),
        }),
        draft,
    ))
}

fn last_frame(
    tail: &[u8],
    anchor_len: usize,
    revision: Revision,
    legacy: Option<&str>,
) -> Option<(Option<Splice>, Option<Value>)> {
    let mut remaining = &tail[..tail.len().min(TAIL_LIMIT)];
    let mut latest = None;
    for _ in 0..FRAME_LIMIT {
        let Some((splice, draft)) = next_frame(&mut remaining, anchor_len, revision, legacy) else {
            break;
        };
        latest = Some((splice.or(latest.and_then(|(previous, _)| previous)), draft));
    }
    // A terminated append cannot displace the most recent checked frame.
    latest
}

fn decode_binary(bytes: &[u8]) -> Option<(Option<Revision>, Recovery)> {
    let start = JOURNAL_MAGIC.len() + 4;
    let len = as_usize(bytes.get(JOURNAL_MAGIC.len()..start)?)?;
    if !(HEADER_FIELDS..=HEADER_FIELDS + DRAFT_LIMIT + PROJECT_LIMIT).contains(&len) {
        return None;
    }
    let end = start + len;
    let payload = bytes.get(start..end)?;
    let checksum: Revision = bytes.get(end..end + 32)?.try_into().ok()?;
    if checksum != digest(&bytes[..end]) {
        return None;
    }
    let base = match payload[0] {
        0 => None,
        1 => Some(payload[1..33].try_into().ok()?),
        _ => return None,
    };
    let draft_len = as_usize(&payload[33..HEADER_FIELDS])?;
    if draft_len > DRAFT_LIMIT {
        return None;
    }
    let draft_end = HEADER_FIELDS + draft_len;
    let draft = serde_json::from_slice(payload.get(HEADER_FIELDS..draft_end)?).ok()?;
    let anchor = payload.get(draft_end..)?;
    if anchor.len() > PROJECT_LIMIT {
        return None;
    }
    let (contents, draft) = match last_frame(&bytes[end + 32..], anchor.len(), checksum, None) {
        Some((splice, draft)) => (
            splice.map_or_else(|| anchor.to_vec(), |splice| splice.restore(anchor)),
            draft,
        ),
        None => (anchor.to_vec(), draft),
    };
    Some((
        base,
        Recovery {
            contents,
            draft,
            copy_only: false,
        },
    ))
}

pub fn decode_recovery(bytes: &[u8]) -> Option<(Option<Revision>, Recovery)> {
    if bytes.starts_with(JOURNAL_MAGIC) {
        return decode_binary(bytes);
    }
    let (initial, tail) = if let Some(rest) = bytes.strip_prefix(TEXT_JOURNAL_MAGIC) {
        let end = rest[..rest.len().min(12)]
            .iter()
            .position(|byte| *byte == b'\n')?;
        let len: usize = std::str::from_utf8(&rest[..end]).ok()?.parse().ok()?;
        rest[end + 1..].split_at_checked(len)?
    } else {
        (bytes, &[][..])
    };
    let (base, anchor, mut draft) = legacy_recovery(initial)?;
    let restored;
    let encoded = if !tail.is_empty() {
        if let Some((Some(splice), latest_draft)) =
            last_frame(tail, anchor.len(), digest(anchor.as_bytes()), Some(anchor))
        {
            restored = splice.restore(anchor.as_bytes());
            draft = latest_draft;
            std::str::from_utf8(&restored).ok()?
        } else {
            anchor
        }
    } else {
        anchor
    };
    let contents = project_disk_bytes(encoded).ok()?.into_owned();
    Some((
        base,
        Recovery {
            contents,
            draft,
            copy_only: false,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn small_binary_frames_keep_the_resource_and_a_torn_frame_keeps_the_last_checkpoint() {
        let mut initial = b"PK\x03\x04original".to_vec();
        initial.resize(1024 * 1024, 0xff);
        let mut changed = initial.clone();
        changed[5..100_000].fill(0x80);
        let base = Some(digest(&initial));
        let (mut bytes, checksum, mut journal) =
            Journal::start(base, Arc::new(initial.clone()), None).unwrap();
        bytes.extend_from_slice(&initial);
        bytes.extend_from_slice(&checksum);
        assert_eq!(journal.revision(), digest(&bytes));
        let frame = journal
            .frame(Some(&changed), Some(&json!({"value":"草稿"})))
            .unwrap()
            .unwrap();
        assert!(frame.bytes.len() > 99_000);
        bytes.extend_from_slice(&frame.bytes);
        assert_eq!(journal.commit(frame), digest(&bytes));
        let stable = journal
            .frame(None, Some(&json!({"value":"最新"})))
            .unwrap()
            .unwrap();
        assert!(stable.bytes.len() < 96);
        bytes.extend_from_slice(&stable.bytes);
        journal.commit(stable);
        let torn = journal
            .frame(None, Some(&json!({"value":"中断"})))
            .unwrap()
            .unwrap();
        bytes.extend_from_slice(&torn.bytes[..torn.bytes.len() - 1]);
        let (expected, recovered) = decode_recovery(&bytes).unwrap();
        assert_eq!(expected, base);
        assert_eq!(recovered.contents, changed);
        assert_eq!(recovered.draft, Some(json!({"value":"最新"})));
        assert_eq!(*journal.snapshot(), changed);
        bytes[JOURNAL_MAGIC.len() + 4 + HEADER_FIELDS + 5] ^= 0x80;
        assert!(decode_recovery(&bytes).is_none());
    }

    #[test]
    fn text_recovery_and_text_journal_frames_convert_old_zip_envelopes() {
        use mg_canvas_desktop::desktop_control::zip_project_wire;
        let original = b"PK\x03\x04old\x00\xff";
        let changed = b"PK\x03\x04new\n\x80";
        let anchor = zip_project_wire(original);
        let encoded = zip_project_wire(changed);
        let initial = legacy_recovery_bytes(None, &anchor, None).unwrap();
        assert_eq!(decode_recovery(&initial).unwrap().1.contents, original);
        let mut journal = format!("MG-CANVAS-RECOVERY/2\n{}\n", initial.len()).into_bytes();
        journal.extend_from_slice(&initial);
        let mut payload = [0u32.to_le_bytes(), 0u32.to_le_bytes(), 4u32.to_le_bytes()].concat();
        payload.extend_from_slice(b"null");
        payload.extend_from_slice(encoded.as_bytes());
        journal.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        journal.extend_from_slice(&frame_checksum(digest(anchor.as_bytes()), &payload));
        journal.extend_from_slice(&payload);
        assert_eq!(decode_recovery(&journal).unwrap().1.contents, changed);
    }
}
