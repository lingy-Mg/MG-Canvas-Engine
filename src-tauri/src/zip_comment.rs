// ZIP comments leave the board manifest and its complete list of resources unchanged.
// Only inspect the end record and the bounded, ASCII preview. Never unpack board assets
// or open a path supplied by a project inside the Windows thumbnail host.
pub const PREFIX: &[u8] = b"MGCANVAS-PNG/1:";
pub const WINDOW: usize = 22 + u16::MAX as usize;

pub fn end_record(bytes: &[u8]) -> Option<usize> {
    let last = bytes.len().checked_sub(22)?;
    (bytes.len().saturating_sub(WINDOW)..=last)
        .rev()
        .find(|&i| {
            bytes[i..].starts_with(b"PK\x05\x06")
                && u16::from_le_bytes([bytes[i + 20], bytes[i + 21]]) as usize == last - i
                && (i == last || bytes[i + 22..].starts_with(PREFIX))
        })
}
