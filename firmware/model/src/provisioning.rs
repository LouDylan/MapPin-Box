//! Wire and storage formats shared by the firmware, probes and host tests.
use plist::Data;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MAX_PAIRING_RECORD_BYTES: usize = 24 * 1024;
pub const MAX_STORED_BYTES: usize = 25 * 1024;

// These bytes identify historical data on the wire, independent of the device name.
const LEGACY_BUNDLE: &[u8] = b"ENIGMA-PAIR/2\0";
pub const USB_PREFIX: &str = "MAPINBOX";
pub const LEGACY_USB_PREFIX: &str = concat!("MAP", "PIN");

pub fn valid_payload(bytes: &[u8], length: usize, digest: &str) -> bool {
    bytes.len() == length
        && length > 0
        && length <= MAX_PAIRING_RECORD_BYTES
        && digest.eq_ignore_ascii_case(&format!("{:x}", Sha256::digest(bytes)))
}

#[derive(Clone, Deserialize, Serialize)]
pub struct PhoneInfo {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub product_type: String,
    #[serde(default)]
    pub product_version: String,
}

impl PhoneInfo {
    pub fn valid(&self) -> bool {
        [&self.name, &self.product_type, &self.product_version]
            .iter()
            .all(|s| s.chars().count() <= 64 && !s.chars().any(char::is_control))
    }
}

#[derive(Serialize, Deserialize)]
pub struct PairingRecord {
    pub remote: Data,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lockdown: Option<Data>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "read_phone"
    )]
    pub phone: Option<PhoneInfo>,
}

// A broken display name must not invalidate a usable phone identity.
fn read_phone<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<PhoneInfo>, D::Error> {
    let value = plist::Value::deserialize(input)?;
    Ok(plist::from_value(&value).ok().filter(PhoneInfo::valid))
}

impl PairingRecord {
    pub fn legacy(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() > MAX_PAIRING_RECORD_BYTES {
            return Err("pairing bundle is too large");
        }
        let (size, data) = bytes
            .strip_prefix(LEGACY_BUNDLE)
            .and_then(|body| body.split_first_chunk::<4>())
            .ok_or("unknown pairing format")?;
        let length = u32::from_be_bytes(*size) as usize;
        if length == 0 || length >= data.len() {
            return Err("incomplete pairing bundle");
        }
        let (lockdown, remote) = data.split_at(length);
        #[derive(Deserialize)]
        struct Metadata {
            #[serde(rename = "_I4Device")]
            phone: Option<PhoneInfo>,
        }
        let phone = plist::from_bytes::<Metadata>(lockdown)
            .ok()
            .and_then(|fields| fields.phone)
            .filter(PhoneInfo::valid);
        Ok(Self {
            remote: remote.to_vec().into(),
            lockdown: Some(lockdown.to_vec().into()),
            phone,
        })
    }

    pub fn stored(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() > MAX_STORED_BYTES || !bytes.starts_with(b"bplist00") {
            return Err("invalid stored pairing");
        }
        let record: Self = plist::from_bytes(bytes).map_err(|_| "invalid pairing plist")?;
        if record.remote.as_ref().is_empty() {
            return Err("missing remote identity");
        }
        Ok(record)
    }

    pub fn usb(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() > MAX_PAIRING_RECORD_BYTES {
            return Err("pairing payload is too large");
        }
        let record = if bytes.starts_with(LEGACY_BUNDLE) {
            Self::legacy(bytes)?
        } else {
            Self::stored(bytes)?
        };
        if record
            .lockdown
            .as_ref()
            .is_none_or(|data| data.as_ref().is_empty())
        {
            return Err("missing lockdown identity");
        }
        Ok(record)
    }

    pub fn encode(&self) -> Result<Vec<u8>, &'static str> {
        let mut out = Vec::new();
        plist::to_writer_binary(&mut out, self).map_err(|_| "could not encode pairing")?;
        if out.len() > MAX_STORED_BYTES {
            return Err("stored pairing is too large");
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record() -> PairingRecord {
        PairingRecord {
            remote: vec![3, 4].into(),
            lockdown: Some(vec![1, 2].into()),
            phone: Some(PhoneInfo {
                name: "Test phone".into(),
                product_type: "iPhone".into(),
                product_version: "27.0".into(),
            }),
        }
    }

    fn bundle(length: u32, body: &[u8]) -> Vec<u8> {
        [LEGACY_BUNDLE, &length.to_be_bytes(), body].concat()
    }

    #[test]
    fn usb_accepts_binary_plist_with_separate_identities() {
        let bytes = record().encode().unwrap();
        let restored = PairingRecord::usb(&bytes).unwrap();
        assert_eq!(restored.remote.as_ref(), [3, 4]);
        assert_eq!(restored.lockdown.unwrap().as_ref(), [1, 2]);
        assert_eq!(restored.phone.unwrap().name, "Test phone");
    }

    #[test]
    fn stored_wireless_pairing_cannot_be_imported_as_a_usb_pair() {
        let mut native = record();
        native.lockdown = None;
        native.phone = None;
        let bytes = native.encode().unwrap();
        assert!(PairingRecord::stored(&bytes).unwrap().lockdown.is_none());
        assert!(PairingRecord::usb(&bytes).is_err());
        native.lockdown = Some(vec![].into());
        assert!(PairingRecord::usb(&native.encode().unwrap()).is_err());
        native.remote = vec![].into();
        assert!(PairingRecord::stored(&native.encode().unwrap()).is_err());
    }

    #[test]
    fn bad_phone_metadata_is_discarded_without_losing_the_identity() {
        for name in ["x\n".to_owned(), "名".repeat(65)] {
            let mut data = record();
            data.phone.as_mut().unwrap().name = name;
            let restored = PairingRecord::usb(&data.encode().unwrap()).unwrap();
            assert!(restored.phone.is_none());
            assert_eq!(restored.remote.as_ref(), [3, 4]);
        }
        let mut valid = record();
        valid.phone.as_mut().unwrap().name = "名".repeat(64);
        assert!(
            PairingRecord::usb(&valid.encode().unwrap())
                .unwrap()
                .phone
                .is_some()
        );
    }

    #[test]
    fn reads_legacy_lockdown_metadata_and_big_endian_length() {
        let metadata = plist::Value::from_reader_xml(
            br#"<plist version="1.0"><dict><key>_I4Device</key><dict><key>name</key><string>Earlier phone</string></dict></dict></plist>"#.as_slice()
        ).unwrap();
        let mut lockdown = Vec::new();
        metadata.to_writer_binary(&mut lockdown).unwrap();
        let bytes = bundle(lockdown.len() as u32, &[&lockdown[..], &[8, 9]].concat());
        let restored = PairingRecord::usb(&bytes).unwrap();
        assert_eq!(restored.lockdown.unwrap().as_ref(), lockdown);
        assert_eq!(restored.remote.as_ref(), [8, 9]);
        assert_eq!(restored.phone.unwrap().name, "Earlier phone");
    }

    #[test]
    fn rejects_single_records_truncation_and_impossible_lengths() {
        for bytes in [
            b"single record".to_vec(),
            LEGACY_BUNDLE.to_vec(),
            bundle(1, &[]),
            bundle(0, &[1, 2]),
            bundle(2, &[1, 2]),
            bundle(u32::MAX, &[1, 2]),
        ] {
            assert!(PairingRecord::usb(&bytes).is_err());
        }
        let mut bytes = bundle(1, &[0, 1]);
        bytes.resize(MAX_PAIRING_RECORD_BYTES, 2);
        assert!(PairingRecord::legacy(&bytes).is_ok());
        bytes.push(3);
        assert!(PairingRecord::legacy(&bytes).is_err());
        let mut large = record();
        large.remote = vec![0; MAX_STORED_BYTES].into();
        assert!(large.encode().is_err());
    }

    #[test]
    fn digest_checks_the_declared_frame_length_and_contents() {
        let hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(valid_payload(b"abc", 3, hash));
        assert!(valid_payload(b"abc", 3, &hash.to_ascii_uppercase()));
        assert!(!valid_payload(b"abc", 2, hash));
        assert!(!valid_payload(b"abd", 3, hash));
        assert!(!valid_payload(b"abc", 3, &hash[..63]));
    }
}
