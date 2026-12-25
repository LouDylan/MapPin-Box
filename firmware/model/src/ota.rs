//! The signed payload is a fixed sequence of ASCII lines, independent of JSON formatting.
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};

pub const LAYOUT: &str = "dual-16m-v1";
pub const MAX_APP: usize = 0x7b0000;
pub const MAX_METADATA: usize = 512;
// Image header, first segment header and the first 80 bytes of esp_app_desc_t.
pub const HEADER_LEN: usize = 112;
const PUBLIC_KEY: &str = include_str!("../ota-public.hex");

/// Correlate a reboot only within the local admin session. Keep this tag
/// independent of the serial pairing fingerprint and release manifest.
pub fn device_tag(mac: [u8; 6]) -> String {
    let hash = Sha256::new()
        .chain_update(b"MapinBox local OTA v1")
        .chain_update(mac)
        .finalize();
    format!("{:016x}", u64::from_be_bytes(hash[..8].try_into().unwrap()))
}

pub fn confirm_target(
    boot: u32,
    device: &str,
    requested_boot: Option<&str>,
    requested_device: Option<&str>,
) -> Result<(), &'static str> {
    if requested_boot != Some(boot.to_string().as_str()) || requested_device != Some(device) {
        return Err("盒子已更换或重启，请重新检查更新");
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub board: String,
    pub layout: String,
    pub version: String,
    pub size: usize,
    pub sha256: String,
    pub signature: String,
}

fn stable(value: &str) -> Option<[u32; 3]> {
    let mut parts = value.split('.');
    let mut result = [0; 3];
    for item in &mut result {
        let text = parts.next()?;
        if text.len() > 1 && text.starts_with('0') || !text.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        *item = text.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

fn decode<const N: usize>(value: &str) -> Option<[u8; N]> {
    if value.len() != 2 * N
        || !value
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return None;
    }
    let mut bytes = [0; N];
    for (at, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[2 * at..2 * at + 2], 16).ok()?;
    }
    Some(bytes)
}

impl Manifest {
    fn message(&self) -> String {
        format!(
            "mapinbox-ota-v1\n{}\n{}\n{}\n{}\n{}\n",
            self.board, self.layout, self.version, self.size, self.sha256
        )
    }

    pub fn verify(&self, board: &str, current: &str) -> Result<Image, &'static str> {
        let key = decode(PUBLIC_KEY.trim()).ok_or("更新公钥无效")?;
        self.verify_with(board, current, &key)
    }

    fn verify_with(
        &self,
        board: &str,
        current: &str,
        public: &[u8; 32],
    ) -> Result<Image, &'static str> {
        let chip = match board {
            "esp32-s3" => 9,
            "wrover-e" => 0,
            _ => return Err("不支持此设备"),
        };
        if self.board != board
            || self.layout != LAYOUT
            || !(HEADER_LEN..=MAX_APP).contains(&self.size)
        {
            return Err("固件与当前设备不匹配");
        }
        let new = stable(&self.version).ok_or("固件版本无效")?;
        let old = stable(current).ok_or("当前版本不支持在线升级")?;
        let digest = decode(&self.sha256).ok_or("固件摘要无效")?;
        let error = "固件签名无效";
        let sig = Signature::from_bytes(&decode(&self.signature).ok_or(error)?);
        VerifyingKey::from_bytes(public)
            .and_then(|key| key.verify_strict(self.message().as_bytes(), &sig))
            .map_err(|_| error)?;
        Ok(Image {
            newer: new > old,
            version: self.version.clone(),
            chip,
            digest,
            size: self.size,
        })
    }
}

pub struct Image {
    pub newer: bool,
    version: String,
    chip: u16,
    digest: [u8; 32],
    size: usize,
}

impl Image {
    /// Check before opening an OTA handle or erasing any sector.
    pub fn begin(self, header: &[u8; HEADER_LEN], length: usize) -> Result<Stream, &'static str> {
        if !self.newer {
            return Err("只能安装更高的正式版本");
        }
        if self.size != length
            || header[0] != 0xe9
            || !(1..=16).contains(&header[1])
            || u16::from_le_bytes([header[12], header[13]]) != self.chip
            || header[23] != 1
            || header[32..36] != 0xabcd5432_u32.to_le_bytes()
            || self.version.len() >= 32
            || !header[48..80].starts_with(self.version.as_bytes())
            || header[48 + self.version.len()] != 0
            || !header[80..112].starts_with(b"mapinbox\0")
        {
            return Err("固件长度或型号错误");
        }
        Ok(Stream {
            remaining: length,
            hash: Sha256::new(),
            digest: self.digest,
        })
    }
}

pub struct Stream {
    remaining: usize,
    hash: Sha256,
    digest: [u8; 32],
}

impl Stream {
    pub fn update(&mut self, data: &[u8]) -> Result<(), &'static str> {
        self.remaining = self.remaining.checked_sub(data.len()).ok_or("固件过长")?;
        self.hash.update(data);
        Ok(())
    }

    pub fn finish(self) -> Result<(), &'static str> {
        if self.remaining != 0 || self.hash.finalize()[..] != self.digest {
            return Err("固件不完整或校验失败");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn confirmation_requires_the_original_device_and_boot() {
        let tag = device_tag([1; 6]);
        let other = device_tag([2; 6]);
        assert_eq!(tag.len(), 16);
        assert_eq!(tag, device_tag([1; 6]));
        assert_ne!(tag, other);
        assert!(confirm_target(19, &tag, Some("19"), Some(&tag)).is_ok());
        assert!(confirm_target(19, &tag, Some("19"), Some(&other)).is_err());
        assert!(confirm_target(19, &tag, Some("19"), None).is_err());
        for boot in [Some("18"), Some("019"), Some(""), Some("4294967296"), None] {
            assert!(confirm_target(19, &tag, boot, Some(&tag)).is_err());
        }
    }

    fn fixture() -> (Manifest, [u8; 32], [u8; 320]) {
        // Ephemeral test-only identity, unrelated to the release trust root.
        let key = SigningKey::from_bytes(&[8; 32]);
        let mut data = [0; 320];
        data[..2].copy_from_slice(&[0xe9, 1]);
        data[12] = 9;
        data[23] = 1;
        data[32..36].copy_from_slice(&0xabcd5432_u32.to_le_bytes());
        data[48..54].copy_from_slice(b"0.17.0");
        data[80..88].copy_from_slice(b"mapinbox");
        let mut manifest = Manifest {
            board: "esp32-s3".to_owned(),
            layout: LAYOUT.into(),
            version: "0.17.0".into(),
            size: data.len(),
            sha256: format!("{:x}", Sha256::digest(data)),
            signature: String::new(),
        };
        manifest.signature = key
            .sign(manifest.message().as_bytes())
            .to_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        (manifest, key.verifying_key().to_bytes(), data)
    }

    #[test]
    fn verify_strict_binds_each_field_and_rejects_foreign_keys() {
        let (m, key, _) = fixture();
        assert!(m.verify_with("esp32-s3", "0.16.0", &key).unwrap().newer);
        assert!(m.verify("esp32-s3", "0.16.0").is_err());
        assert!(m.verify_with("wrover-e", "0.16.0", &key).is_err());
        for field in 0..6 {
            let (mut m, _, _) = fixture();
            match field {
                0 => m.board = "wrover-e".into(),
                1 => m.layout.push('x'),
                2 => m.version = "0.18.0".into(),
                3 => m.size += 1,
                4 => m.sha256 = "01".repeat(32),
                _ => m.signature = "00".repeat(64),
            };
            assert!(m.verify_with(&m.board, "0.16.0", &key).is_err());
        }
        assert!(serde_json::from_str::<Manifest>(r#"{"url":"https://example.org","board":"esp32-s3","layout":"dual-16m-v1","version":"0.17.0","size":80,"sha256":"","signature":""}"#).is_err());
    }

    #[test]
    fn only_newer_stable_versions_are_installable() {
        for bad in [
            "",
            "01.2.3",
            "1.2",
            "1.2.0+dev",
            "1.2.0-rc",
            "1.+2.0",
            "1.2.0\n",
            "4294967296.2.0",
        ] {
            assert!(stable(bad).is_none(), "{bad}");
        }
        let (m, key, data) = fixture();
        for current in ["0.17.0", "1.0.0", "0.100.0"] {
            let image = m.verify_with("esp32-s3", current, &key).unwrap();
            assert!(!image.newer);
            assert!(
                image
                    .begin(data[..HEADER_LEN].try_into().unwrap(), data.len())
                    .is_err()
            );
        }
    }

    #[test]
    fn rejects_bad_headers_size_truncation_and_changed_payloads() {
        let (m, key, data) = fixture();
        let image = || m.verify_with("esp32-s3", "0.9.0", &key).unwrap();
        let header = data[..HEADER_LEN].try_into().unwrap();
        assert!(image().begin(header, 319).is_err());
        for offset in [0, 1, 12, 23, 32, 48, 54, 80, 88] {
            let mut bad = *header;
            bad[offset] ^= 1;
            assert!(image().begin(&bad, 320).is_err());
        }
        let mut stream = image().begin(header, 320).unwrap();
        for chunk in data.chunks(7) {
            stream.update(chunk).unwrap();
        }
        stream.finish().unwrap();
        let mut stream = image().begin(header, 320).unwrap();
        assert!(stream.update(&[0; 321]).is_err());
        stream.update(&data[..319]).unwrap();
        assert!(stream.finish().is_err());
        let mut stream = image().begin(header, 320).unwrap();
        stream.update(&[0; 320]).unwrap();
        assert!(stream.finish().is_err());
    }
}
