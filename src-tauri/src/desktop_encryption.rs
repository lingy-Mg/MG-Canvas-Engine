//! MGCE v1. The authenticated unit is one full archive or one complete recovery
//! checkpoint. Only the fixed header is parsed before authenticating the payload.
use argon2::{Algorithm, Argon2, Block, Params, Version};
use crate::desktop_recovery::{decode_recovery, Journal, Recovery, Revision};
use serde_json::Value;
use std::sync::Arc;
use mg_canvas_desktop::project_wire::{Failure, ENCRYPTED_MAGIC, PROJECT_LIMIT};
use ring::{
    aead, hkdf,
    rand::{SecureRandom, SystemRandom},
};
use std::sync::Mutex;
use subtle::ConstantTimeEq;
use unicode_normalization::UnicodeNormalization;
use zeroize::Zeroizing;

const HEADER: usize = 76;
const TAG: usize = 16;
pub const DISK_LIMIT: usize = PROJECT_LIMIT + HEADER + TAG;
const RECOVERY_PLAINTEXT: usize = PROJECT_LIMIT + 2 * 1024 * 1024 + 512;
const PROFILE: u8 = 1;
// Serialize expensive derivations across all windows. Never trust work factors from disk.
static DERIVING: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, PartialEq)]
#[repr(u8)]
pub enum Purpose {
    Project = 1,
    Recovery = 2,
}

impl Purpose {
    fn limit(self) -> usize {
        match self {
            Self::Project => PROJECT_LIMIT,
            Self::Recovery => RECOVERY_PLAINTEXT,
        }
    }
}

pub fn invalid() -> Failure {
    Failure::new("AUTH", "无法解锁，请检查密码或文件是否完整。")
}

fn random<const N: usize>() -> Result<[u8; N], Failure> {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| Failure::new("RANDOM", "无法获取安全随机数，已停止保存。"))?;
    Ok(bytes)
}

#[derive(serde::Deserialize)]
#[serde(from = "String")]
pub struct Password(Zeroizing<String>);

impl From<String> for Password {
    fn from(value: String) -> Self {
        Self(Zeroizing::new(value))
    }
}

pub struct Key {
    salt: [u8; 16],
    secret: Zeroizing<[u8; 32]>,
}

fn inspect(data: &[u8], purpose: Purpose) -> Result<[u8; 16], Failure> {
    if !(HEADER + TAG + 1..=purpose.limit() + HEADER + TAG).contains(&data.len())
        || !data.starts_with(ENCRYPTED_MAGIC)
    {
        return Err(invalid());
    }
    if data[8] != 1 || data[10] != PROFILE {
        return Err(Failure::new("VERSION", "此加密格式需要更新版本的工作台。"));
    }
    if data[9] != purpose as u8
        || data[11] != 0
        || u32::from_le_bytes(data[72..HEADER].try_into().unwrap()) as usize
            != data.len() - HEADER - TAG
    {
        return Err(invalid());
    }
    Ok(data[12..28].try_into().unwrap())
}

pub(crate) fn damaged_project_header(data: &[u8]) -> bool {
    // Leave a newer format to the normal version error on unlock.
    inspect(data, Purpose::Project).is_err_and(|error| error.code == "AUTH")
}

impl Key {
    fn derive(password: &Password, salt: [u8; 16], creating: bool) -> Result<Self, Failure> {
        if password.0.len() > 4096 {
            return Err(Failure::new("PASSWORD", "密码过长，最多 4096 字节。"));
        }
        let normalized = Zeroizing::new(password.0.nfc().collect::<String>());
        if creating && (normalized.chars().count() < 15 || normalized.trim().is_empty()) {
            return Err(Failure::new(
                "PASSWORD",
                "密码至少需要 15 个字符，且不能全为空格。",
            ));
        }
        let _guard = DERIVING.lock().map_err(|_| invalid())?;
        let params = Params::new(65536, 3, 4, Some(32)).map_err(|_| invalid())?;
        let mut memory = Zeroizing::new(Vec::<Block>::new());
        memory
            .try_reserve_exact(params.block_count())
            .map_err(|_| Failure::new("MEMORY", "内存不足，无法安全处理画板密码。"))?;
        memory.resize(params.block_count(), Block::default());
        let mut secret = Zeroizing::new([0u8; 32]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into_with_memory(
                normalized.as_bytes(),
                &salt,
                &mut *secret,
                memory.as_mut_slice(),
            )
            .map_err(|_| invalid())?;
        Ok(Self { salt, secret })
    }

    pub fn create(password: &Password) -> Result<Self, Failure> {
        Self::derive(password, random()?, true)
    }

    pub fn unlock(password: &Password, data: &[u8], purpose: Purpose) -> Result<Self, Failure> {
        Self::derive(password, inspect(data, purpose)?, false)
    }

    pub fn verify(&self, password: &Password) -> Result<(), Failure> {
        let supplied = Self::derive(password, self.salt, false)?;
        if bool::from(self.secret.ct_eq(&*supplied.secret)) {
            Ok(())
        } else {
            Err(invalid())
        }
    }

    fn cipher(&self, header: &[u8]) -> Result<(aead::LessSafeKey, aead::Nonce), Failure> {
        let salt = hkdf::Salt::new(hkdf::HKDF_SHA256, &header[28..60]);
        let prk = salt.extract(&*self.secret);
        let info: [&[u8]; 2] = [b"MGCanvas/MGCE", &header[8..12]];
        let mut bytes = Zeroizing::new([0u8; 32]);
        prk.expand(&info, &aead::AES_256_GCM)
            .map_err(|_| invalid())?
            .fill(&mut *bytes)
            .map_err(|_| invalid())?;
        let key = aead::UnboundKey::new(&aead::AES_256_GCM, &*bytes).map_err(|_| invalid())?;
        let nonce =
            aead::Nonce::try_assume_unique_for_key(&header[60..72]).map_err(|_| invalid())?;
        Ok((aead::LessSafeKey::new(key), nonce))
    }

    pub fn seal(&self, purpose: Purpose, parts: &[&[u8]]) -> Result<Vec<u8>, Failure> {
        let size = parts
            .iter()
            .try_fold(0usize, |len, part| len.checked_add(part.len()))
            .ok_or_else(invalid)?;
        if size == 0 || size > purpose.limit() {
            return Err(Failure::new("TOO_LARGE", "工程或恢复文件过大。"));
        }
        let mut out = Vec::with_capacity(HEADER + size + TAG);
        out.extend_from_slice(ENCRYPTED_MAGIC);
        out.extend_from_slice(&[1, purpose as u8, PROFILE, 0]);
        out.extend_from_slice(&self.salt);
        out.extend_from_slice(&random::<32>()?);
        out.extend_from_slice(&random::<12>()?);
        out.extend_from_slice(&(size as u32).to_le_bytes());
        for part in parts {
            out.extend_from_slice(part);
        }
        let (header, body) = out.split_at_mut(HEADER);
        let (key, nonce) = self.cipher(header)?;
        let tag = key
            .seal_in_place_separate_tag(nonce, aead::Aad::from(&*header), body)
            .map_err(|_| Failure::new("ENCRYPT", "加密失败，未保存。"))?;
        out.extend_from_slice(tag.as_ref());
        Ok(out)
    }

    pub fn open(&self, purpose: Purpose, data: &[u8]) -> Result<Vec<u8>, Failure> {
        if inspect(data, purpose)? != self.salt {
            return Err(invalid());
        }
        let (header, body) = data.split_at(HEADER);
        let (key, nonce) = self.cipher(header)?;
        let mut clear = body.to_vec();
        key.open_in_place(nonce, aead::Aad::from(header), &mut clear)
            .map_err(|_| invalid())?;
        clear.truncate(body.len() - TAG);
        Ok(clear)
    }
}

pub(crate) fn recovery_bytes(
    key: &Key,
    base: Option<Revision>,
    archive: Arc<Vec<u8>>,
    draft: Option<&Value>,
) -> Result<(Vec<u8>, Journal), Failure> {
    let (header, hash, journal) = Journal::start(base, archive.clone(), draft)?;
    let bytes = key.seal(Purpose::Recovery, &[&header, &archive, &hash])?;
    Ok((bytes, journal))
}

pub(crate) fn recover(key: &Key, data: &[u8]) -> Result<(Option<Revision>, Recovery), Failure> {
    let bytes = key.open(Purpose::Recovery, data)?;
    decode_recovery(&bytes)
        .filter(|(_, r)| r.contents.starts_with(b"PK\x03\x04"))
        .ok_or_else(invalid)
}

pub(crate) fn read_private_draft(bytes: &[u8], password: &Password) -> Result<Recovery, Failure> {
    let key = Key::unlock(password, bytes, Purpose::Recovery)?;
    let (_, mut recovery) = recover(&key, bytes)?;
    recovery.copy_only = true;
    Ok(recovery)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Generated independently with argon2-cffi + cryptography HKDF and AESGCM,
    // NFC password, header salt/nonce bytes 0..59. Includes leading/trailing spaces.
    #[test]
    fn python_container_and_unicode_normalization() {
        let hex = "894d4743450d0a1a01010100000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b12000000d8a937eabf3ed2191c678c9994fb93130717052faf243d17e2c03fb1b56b81400856";
        let data: Vec<u8> = (0..hex.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
            .collect();
        let pass: Password = "  测试 abcdefg re\u{301}sume\u{301} ".to_owned().into();
        let key = Key::unlock(&pass, &data, Purpose::Project).unwrap();
        assert_eq!(
            key.open(Purpose::Project, &data).unwrap(),
            b"PK\x03\x04sample payload"
        );
        for i in 0..data.len() {
            let mut corrupt = data.clone();
            corrupt[i] ^= 1;
            assert!(key.open(Purpose::Project, &corrupt).is_err(), "byte {i}");
            assert!(key.open(Purpose::Project, &data[..i]).is_err());
        }
        let mut extra = data.clone();
        extra.push(0);
        assert!(key.open(Purpose::Project, &extra).is_err());
        assert!(key.open(Purpose::Recovery, &data).is_err());
        assert!(Key::create(&"短密码".to_string().into()).is_err());
        assert!(Key::create(&" ".repeat(18).into()).is_err());
        assert!(Key::create(&"x".repeat(4097).into()).is_err());
    }
}
