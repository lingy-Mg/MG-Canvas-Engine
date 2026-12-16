//! Replaceable cursor/drag samples share the authenticated socket, but never
//! join the reliable document FIFO. Each connection has its own credit window.
use super::MAX_CONNECTIONS;
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{Arc, Mutex},
};
use tokio::sync::mpsc;

pub const MAX_SAMPLE: usize = 8192;
pub const MAX_VIEW: usize = 160;
const MEMBERS: usize = MAX_CONNECTIONS + 1;
pub const MAX_VIEWS: usize = MEMBERS * (MAX_VIEW + 1) + 1;
const MAX_BATCH: usize = MEMBERS * (MAX_SAMPLE + 1) + 1;
// At 60 Hz this covers 100 ms RTT. Beyond this, skip intermediate positions
// instead of allowing stale samples to fill the TCP send buffer.
const WINDOW: usize = 6;
const BYTE_WINDOW: usize = 32 * 1024;

// Only a single authenticated member's bounded numeric sample may bypass
// the WebView. Mirror app/share-presence.ts and reject spoofed IDs, extra
// samples, non-integers, and overflowing box/stroke deltas before relaying.
pub fn guest_sample(member: u32, batch: &str) -> Option<Arc<str>> {
    let sample = batch.strip_prefix('[')?.strip_suffix(']')?;
    if sample.len() > MAX_SAMPLE {
        return None;
    }
    let v: Vec<i64> = serde_json::from_str(sample).ok()?;
    if v.first() != Some(&i64::from(member)) {
        return None;
    }
    if v.len() == 1 {
        return Some(sample.into());
    }
    const LIMIT: i64 = 1_000_000_000 * 64;
    if v.len() < 5
        || !(0..=4).contains(&v[1])
        || !(0..=16).contains(&v[4])
        || v[2..].iter().any(|n| !(-2 * LIMIT..=2 * LIMIT).contains(n))
    {
        return None;
    }
    let stroke = 5 + 4 * v[4] as usize;
    if v.len() < stroke || v.len() > stroke + 384 || v.len() % 2 == 0 {
        return None;
    }
    let valid = |x: i64, y: i64| x.abs() <= LIMIT && y.abs() <= LIMIT;
    let (mut x, mut y) = (v[2], v[3]);
    if !valid(x, y)
        || v[5..stroke]
            .chunks_exact(2)
            .any(|p| !valid(x + p[0], y + p[1]))
    {
        return None;
    }
    for delta in v[stroke..].chunks_exact(2) {
        x += delta[0];
        y += delta[1];
        if !valid(x, y) {
            return None;
        }
    }
    Some(sample.into())
}

#[derive(Default)]
struct State {
    latest: BTreeMap<u32, Arc<str>>,
    views: BTreeMap<u32, Arc<str>>,
    prefer_views: bool,
    outstanding: VecDeque<usize>,
    received: usize,
    awake: bool,
}

pub struct Preview {
    state: Mutex<State>,
    wake: mpsc::WeakSender<String>,
}

impl Preview {
    pub fn new(out: &mpsc::Sender<String>) -> Self {
        Self {
            state: Mutex::default(),
            wake: out.downgrade(),
        }
    }

    fn notify(&self, state: &mut State) {
        if !state.awake {
            state.awake = true;
            if let Some(tx) = self.wake.upgrade() {
                // A full FIFO already guarantees the writer will call take().
                let _ = tx.try_send(String::new());
            }
        }
    }

    pub fn push(&self, member: u32, sample: Arc<str>) {
        self.replace(member, sample, false);
    }

    pub fn push_view(&self, member: u32, sample: Arc<str>) {
        self.replace(member, sample, true);
    }

    fn replace(&self, member: u32, sample: Arc<str>, view: bool) {
        let mut state = self.state.lock().unwrap();
        let pending = if view {
            &mut state.views
        } else {
            &mut state.latest
        };
        if pending.len() == MEMBERS && !pending.contains_key(&member) {
            return;
        }
        pending.insert(member, sample);
        if state.can_send() {
            self.notify(&mut state);
        }
    }

    // '~', one ASCII credit count, then an optional JSON array of samples.
    // Credit-only records must never be acknowledged in turn.
    pub fn receive(&self, record: &str) -> Result<(), ()> {
        let credit = match record.as_bytes().get(1).copied() {
            Some(n @ b'0'..=b'9') => (n - b'0') as usize,
            _ => return Err(()),
        };
        let mut state = self.state.lock().unwrap();
        let has_data = record.len() > 2;
        if credit > state.outstanding.len()
            || record.len() > MAX_BATCH + 2
            || (has_data && state.received == WINDOW)
            || (!has_data && credit == 0)
        {
            return Err(());
        }
        state.outstanding.drain(..credit);
        if has_data {
            state.received += 1;
        }
        if has_data || state.pending() {
            self.notify(&mut state);
        }
        Ok(())
    }

    pub fn take(&self) -> Option<String> {
        let mut state = self.state.lock().unwrap();
        state.awake = false;
        let send = state.pending();
        if !send && state.received == 0 {
            return None;
        }
        let mut data = format!("~{}", state.received);
        state.received = 0;
        if send {
            // Camera batches use the same per-socket credits, with independent
            // replaceable slots. Alternate when both kinds are backlogged.
            let views = !state.views.is_empty() && (state.prefer_views || state.latest.is_empty());
            state.prefer_views = !views;
            let samples = if views {
                data.push('V');
                &mut state.views
            } else {
                &mut state.latest
            };
            data.push('[');
            for (i, sample) in samples.values().enumerate() {
                if i != 0 {
                    data.push(',');
                }
                data.push_str(sample);
            }
            data.push(']');
            samples.clear();
            state.outstanding.push_back(data.len());
            if state.pending() {
                self.notify(&mut state);
            }
        }
        Some(data)
    }
}

impl State {
    fn pending(&self) -> bool {
        (!self.latest.is_empty() || !self.views.is_empty()) && self.can_send()
    }

    fn can_send(&self) -> bool {
        self.outstanding.len() < WINDOW && self.outstanding.iter().sum::<usize>() < BYTE_WINDOW
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camera_and_pointer_have_distinct_slots_and_share_backpressure() {
        let (tx, _rx) = mpsc::channel(1);
        let preview = Preview::new(&tx);
        for _ in 0..WINDOW {
            preview.push(1, "[1]".into());
            assert!(preview.take().is_some());
        }
        for x in 1..=100 {
            preview.push_view(1, format!("[1,{x},0,1,800,600]").into());
            preview.push(1, format!("[1,0,{x},4,0]").into());
        }
        assert_eq!(preview.take(), None);
        preview.receive("~2").unwrap();
        assert_eq!(preview.take().unwrap(), "~0V[[1,100,0,1,800,600]]");
        assert_eq!(preview.take().unwrap(), "~0[[1,0,100,4,0]]");
        assert_eq!(preview.take(), None);
    }

    #[test]
    fn only_well_formed_samples_from_their_actual_source_can_be_relayed() {
        for ok in ["[[2]]", "[[2,2,9,0,1,-1,0,10,0,4,-2]]"] {
            assert!(guest_sample(2, ok).is_some());
        }
        for bad in [
            "[[1]]",
            "[[2],[1]]",
            "[[2,5,0,0,0]]",
            "[[2,1,0,0,1]]",
            "[[2,0,1.5,0,0]]",
            "[[2,0,64000000000,0,0,1,0]]",
            "[[2,0,0,0,0,-9223372036854775808,1]]",
        ] {
            assert!(guest_sample(2, bad).is_none());
        }
    }

    #[test]
    fn slow_receivers_only_get_the_last_sample_per_member_and_never_block_acks() {
        let (tx, _rx) = mpsc::channel(1);
        let slow = Preview::new(&tx);
        for _ in 0..WINDOW {
            slow.push(1, "[1]".into());
            assert_eq!(slow.take().unwrap(), "~0[[1]]");
        }
        for i in 0..1000 {
            slow.push(1, format!("[1,{i}]").into());
        }
        slow.push(2, "[2]".into());
        assert!(slow.take().is_none());
        slow.receive("~0[[3]]").unwrap();
        assert_eq!(slow.take().unwrap(), "~1");
        slow.receive("~2").unwrap();
        assert_eq!(slow.take().unwrap(), "~0[[1,999],[2]]");
        assert!(slow.take().is_none());
        for bad in ["~", "~0", "~9", "~?"] {
            assert!(slow.receive(bad).is_err());
        }
    }
}
