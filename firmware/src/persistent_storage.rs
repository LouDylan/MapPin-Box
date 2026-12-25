//! Preserve the original records so older firmware remains usable after rollback.
use esp_idf_svc::{
    handle::RawHandle,
    nvs::{EspCustomNvsPartition, EspDefaultNvsPartition, EspKeyValueStorage, EspNvs, NvsCustom},
    sys::{self, EspError},
};
use mapinbox_model::provisioning::MAX_PAIRING_RECORD_BYTES;

pub type PersistentNvsPartition = EspCustomNvsPartition;

// The SDK wrapper erases a key before setting it. These settings are always blobs,
// so let NVS replace the previous value without a separate erase operation.
pub fn replace_blob(
    storage: &EspNvs<NvsCustom>,
    key: &str,
    bytes: &[u8],
) -> Result<(), Box<dyn std::error::Error>> {
    let key = std::ffi::CString::new(key)?;
    let handle = storage.handle();
    EspError::convert(unsafe {
        sys::nvs_set_blob(handle, key.as_ptr(), bytes.as_ptr().cast(), bytes.len())
    })?;
    EspError::convert(unsafe { sys::nvs_commit(handle) })?;
    Ok(())
}

pub fn take_and_migrate(
    default: EspDefaultNvsPartition,
) -> Result<PersistentNvsPartition, EspError> {
    // Do not let the SDK wrapper erase userdata when initialization fails.
    EspError::convert(unsafe { sys::nvs_flash_init_partition(c"userdata".as_ptr()) })?;
    let partition = PersistentNvsPartition::take("userdata")?;
    for (namespace, keys, limit) in [
        (
            "idevice",
            &["pair_record", "rp_record"][..],
            MAX_PAIRING_RECORD_BYTES,
        ),
        ("upstream", &["ssid", "password"][..], 64),
        (
            "locations",
            &[
                "recent0", "recent1", "recent2", "recent3", "recent4", "recent5",
            ][..],
            128,
        ),
        ("citymaps", &["active"][..], 128),
    ] {
        let source = match EspNvs::new(default.clone(), namespace, false) {
            Ok(nvs) => EspKeyValueStorage::new(nvs),
            Err(e) if e.code() == sys::ESP_ERR_NVS_NOT_FOUND => continue,
            Err(e) => return Err(e),
        };
        let dest = EspKeyValueStorage::new(EspNvs::new(partition.clone(), namespace, true)?);
        let mut buffer = vec![0; limit];
        for key in keys {
            if !dest.contains(key)?
                && let Some(value) = source.get_raw(key, &mut buffer)?
            {
                dest.set_raw(key, value)?;
            }
        }
    }
    Ok(partition)
}
