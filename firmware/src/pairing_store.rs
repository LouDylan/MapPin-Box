use crate::{
    iphone_session::IphoneController,
    persistent_storage::{PersistentNvsPartition, replace_blob},
    sdk,
};
use esp_idf_svc::nvs::{EspNvs, NvsCustom};
use idevice::{pairing_file::PairingFile, remote_pairing::RpPairingFile};
pub use mapinbox_model::provisioning::PhoneInfo;
use mapinbox_model::provisioning::{MAX_STORED_BYTES, PairingRecord};
use std::{
    error::Error,
    net::{IpAddr, Ipv6Addr},
    sync::atomic::{AtomicU32, Ordering},
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
pub type PairingStorage = EspNvs<NvsCustom>;
const CURRENT: &str = "pairing_v3";
static GENERATION: AtomicU32 = AtomicU32::new(0);

pub fn generation() -> u32 {
    GENERATION.load(Ordering::Acquire)
}

pub fn pairing_storage(partition: PersistentNvsPartition) -> Result<PairingStorage> {
    Ok(EspNvs::new(partition, "idevice", true)?)
}

pub struct SavedPairing(PairingRecord);

impl SavedPairing {
    pub fn serial(bytes: &[u8]) -> Result<Self> {
        let record = PairingRecord::usb(bytes)?;
        let lockdown = record
            .lockdown
            .as_ref()
            .ok_or("missing lockdown identity")?;
        PairingFile::from_bytes(lockdown.as_ref())?;
        RpPairingFile::from_bytes(record.remote.as_ref())?;
        Ok(Self(record))
    }

    #[cfg(esp32)]
    pub fn native(remote: &RpPairingFile, phone: PhoneInfo) -> Self {
        Self(PairingRecord {
            remote: remote.to_bytes().into(),
            lockdown: None,
            phone: phone.valid().then_some(phone),
        })
    }

    pub fn save(self, storage: &PairingStorage) -> Result<Option<PhoneInfo>> {
        let bytes = self.0.encode()?;
        replace_blob(storage, CURRENT, &bytes)?;
        GENERATION.fetch_add(1, Ordering::Release);
        Ok(self.0.phone)
    }

    pub fn inspect(storage: &PairingStorage) -> Result<(bool, Option<PhoneInfo>)> {
        Ok(match load(storage)? {
            Some(record) => (true, record.phone),
            None => (false, None),
        })
    }
}

fn load(storage: &PairingStorage) -> Result<Option<PairingRecord>> {
    let mut buffer = vec![0; MAX_STORED_BYTES];
    for key in [CURRENT, "pan_pair_v1", "pair_bundle_v2", "rp_record"] {
        let Some(bytes) = storage.get_blob(key, &mut buffer)? else {
            continue;
        };
        // Never fall through to an earlier phone if the latest record is damaged.
        let record = match key {
            CURRENT => PairingRecord::stored(bytes).ok(),
            "pair_bundle_v2" => PairingRecord::legacy(bytes).ok(),
            _ => Some(PairingRecord {
                remote: bytes.to_vec().into(),
                lockdown: None,
                phone: None,
            }),
        };
        return Ok(record.filter(|item| RpPairingFile::from_bytes(item.remote.as_ref()).is_ok()));
    }
    Ok(None)
}

#[allow(dead_code)] // Read-only preflight in the USB NCM probe.
pub fn has_pairing_record(storage: &PairingStorage) -> Result<bool> {
    Ok(load(storage)?.is_some())
}

impl IphoneController {
    pub fn connect(storage: &PairingStorage, ip: IpAddr) -> Result<Self> {
        let record = load(storage)?.ok_or("pairing is missing")?;
        let remote = RpPairingFile::from_bytes(record.remote.as_ref())?;
        Self::connect_remote(remote, ip, Some(discover_port))
    }
}

fn discover_port(ip: IpAddr) -> std::result::Result<u16, String> {
    // Some AP descriptions are not recognized by the high-level mDNS wrapper.
    // Inspect only addresses and ports, and free the complete list once.
    let mut head = std::ptr::null_mut();
    let status = unsafe {
        sdk::mdns_query_ptr(
            c"_remotepairing".as_ptr(),
            c"_tcp".as_ptr(),
            5000,
            4,
            &mut head,
        )
    };
    let mut result = head;
    let mut port = None;
    while let Some(service) = unsafe { result.as_ref() } {
        let mut addr = service.addr;
        while let Some(entry) = unsafe { addr.as_ref() } {
            let candidate = match entry.addr.type_ as u32 {
                sdk::ESP_IPADDR_TYPE_V4 => Some(IpAddr::from(
                    unsafe { entry.addr.u_addr.ip4.addr }.to_ne_bytes(),
                )),
                sdk::ESP_IPADDR_TYPE_V6 => {
                    let mut bytes = [0; 16];
                    for (part, word) in bytes
                        .chunks_exact_mut(4)
                        .zip(unsafe { entry.addr.u_addr.ip6.addr })
                    {
                        part.copy_from_slice(&word.to_ne_bytes());
                    }
                    Some(Ipv6Addr::from(bytes).to_canonical())
                }
                _ => None,
            };
            if candidate == Some(ip.to_canonical()) && service.port != 0 {
                port = Some(service.port);
                break;
            }
            addr = entry.next;
        }
        if port.is_some() {
            break;
        }
        result = service.next;
    }
    if !head.is_null() {
        unsafe { sdk::mdns_query_results_free(head) };
    }
    sdk::EspError::convert(status).map_err(|e| e.to_string())?;
    port.ok_or_else(|| "iPhone remote pairing service not found".to_owned())
}
