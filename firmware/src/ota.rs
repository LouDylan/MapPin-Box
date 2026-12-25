//! Signed application updates. The bootloader and data partitions are never OTA targets.
use crate::{app::App, sdk};
use esp_idf_svc::http::server::{EspHttpConnection, Request};
use mapinbox_model::ota::{
    HEADER_LEN, LAYOUT, MAX_APP, MAX_METADATA, Manifest, confirm_target, device_tag,
};
use serde_json::{Value, json};
use std::{
    error::Error,
    ffi::CStr,
    ptr,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
type Partition = *const sdk::esp_partition_t;

#[cfg(esp32)]
const BOARD: &str = "wrover-e";
#[cfg(esp32s3)]
const BOARD: &str = "esp32-s3";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const PENDING: u32 = sdk::esp_ota_img_states_t_ESP_OTA_IMG_PENDING_VERIFY;
const VALID: u32 = sdk::esp_ota_img_states_t_ESP_OTA_IMG_VALID;
static READY: AtomicBool = AtomicBool::new(false);

// Refuse to build an updater against an SDK without application-confirmed rollback.
#[cfg(esp32s3)]
const _: () = assert!(sdk::CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE == 1);
#[cfg(esp32)]
const _: () = assert!(
    sdk::CONFIG_BOOTLOADER_APP_ROLLBACK == 1
        && sdk::CONFIG_BOOTLOADER_APP_ROLLBACK_CONFIRM_BY_APP == 1
);

struct Slots {
    running: Partition,
    spare: Partition,
}

/// IDF owns the partition descriptors for the lifetime of the app. Match the
/// whole table, including labels and flags, before touching any OTA records.
fn slots() -> Option<Slots> {
    let expected = [
        (c"nvs", 1, 2, 0x9000, 0x16000),
        (c"phy_init", 1, 1, 0x1f000, 0x1000),
        (c"ota_0", 0, 16, 0x20000, 0x800000),
        (c"userdata", 1, 2, 0x820000, 0x20000),
        (c"otadata", 1, 0, 0x840000, 0x2000),
        (c"ota_1", 0, 17, 0x850000, MAX_APP as u32),
    ];
    unsafe {
        let mut capacity = 0;
        if sdk::esp_flash_get_size(sdk::esp_flash_default_chip, &mut capacity) != sdk::ESP_OK
            || capacity != 0x1000000
        {
            return None;
        }
        let mut it = sdk::esp_partition_find(
            sdk::esp_partition_type_t_ESP_PARTITION_TYPE_ANY,
            sdk::esp_partition_subtype_t_ESP_PARTITION_SUBTYPE_ANY,
            ptr::null(),
        );
        let mut apps = [ptr::null(); 2];
        for (name, kind, subtype, offset, size) in expected {
            if it.is_null() {
                return None;
            }
            let part = sdk::esp_partition_get(it);
            let p = &*part;
            if p.flash_chip != sdk::esp_flash_default_chip
                || p.encrypted
                || p.readonly
                || p.type_ != kind
                || p.subtype != subtype
                || p.address != offset
                || p.size != size
                || CStr::from_ptr(p.label.as_ptr()) != name
            {
                sdk::esp_partition_iterator_release(it);
                return None;
            }
            if kind == 0 {
                apps[(subtype - 16) as usize] = part;
            }
            it = sdk::esp_partition_next(it);
        }
        if !it.is_null() {
            sdk::esp_partition_iterator_release(it);
            return None;
        }
        let running = sdk::esp_ota_get_running_partition();
        let spare = sdk::esp_ota_get_next_update_partition(running);
        if !apps.contains(&running)
            || !apps.contains(&spare)
            || running == spare
            || sdk::esp_ota_get_boot_partition() != running
        {
            return None;
        }
        Some(Slots { running, spare })
    }
}

fn state(part: Partition) -> Option<u32> {
    let mut state = 0;
    (unsafe { sdk::esp_ota_get_state_partition(part, &mut state) } == sdk::ESP_OK).then_some(state)
}

pub fn confirm_ready() -> Result<()> {
    // Legacy layouts can still run the control page, with updates disabled.
    let Some(slots) = slots() else {
        return Ok(());
    };
    if state(slots.running) == Some(PENDING) {
        sdk::EspError::convert(unsafe { sdk::esp_ota_mark_app_valid_cancel_rollback() })?;
    }
    READY.store(state(slots.running) == Some(VALID), Ordering::Release);
    Ok(())
}

pub fn rollback_failed_start() {
    if let Some(slots) = slots()
        && state(slots.running) == Some(PENDING)
    {
        // Even if the mark fails, reboot so the bootloader sees PENDING_VERIFY.
        unsafe {
            sdk::esp_ota_mark_app_invalid_rollback_and_reboot();
            sdk::esp_restart();
        }
    }
}

fn local_device() -> Option<String> {
    let mut mac = [0u8; 6];
    (unsafe { sdk::esp_efuse_mac_get_default(mac.as_mut_ptr()) } == sdk::ESP_OK && mac != [0; 6])
        .then(|| device_tag(mac))
}

pub fn status() -> Value {
    let device = local_device();
    let ready = device.is_some() && READY.load(Ordering::Acquire);
    json!({"board":BOARD, "layout":LAYOUT, "ready":ready, "device":device})
}

fn target() -> Result<Partition> {
    if READY.load(Ordering::Acquire)
        && let Some(slots) = slots()
        && state(slots.running) == Some(VALID)
    {
        return Ok(slots.spare);
    }
    Err("当前启动状态或分区不支持更新，请先通过 USB 安装双分区固件".into())
}

pub fn check(manifest: Manifest) -> Result<Value> {
    target()?;
    let image = manifest.verify(BOARD, VERSION)?;
    Ok(json!({"ok":true, "newer":image.newer, "version":manifest.version}))
}

struct Upload(Option<sdk::esp_ota_handle_t>);

impl Drop for Upload {
    fn drop(&mut self) {
        if let Some(handle) = self.0.take() {
            unsafe {
                sdk::esp_ota_abort(handle);
            }
        }
    }
}

impl Upload {
    fn write(&self, bytes: &[u8]) -> Result<()> {
        let handle = self.0.ok_or("升级会话已结束")?;
        sdk::EspError::convert(unsafe {
            sdk::esp_ota_write(handle, bytes.as_ptr().cast(), bytes.len())
        })?;
        Ok(())
    }

    fn finish(mut self) -> Result<()> {
        // esp_ota_end releases its handle on both success and failure.
        let handle = self.0.take().ok_or("升级会话已结束")?;
        sdk::EspError::convert(unsafe { sdk::esp_ota_end(handle) })?;
        Ok(())
    }
}

/// Body = big-endian u16 JSON length, signed JSON, exact application bytes.
/// HTTPD also bounds each blocking socket read. Enforce an overall deadline
/// between reads, including partial reads from a slow or disconnected phone.
pub fn install(app: &App, request: &mut Request<&mut EspHttpConnection<'_>>) -> Result<()> {
    use embedded_svc::http::Headers;
    let deadline = Instant::now() + Duration::from_secs(240);
    let length = request.content_len().ok_or("缺少请求长度")?;
    if length > (2 + MAX_METADATA + MAX_APP) as u64
        || request.header("Transfer-Encoding").is_some()
        || request.header("Content-Type") != Some("application/octet-stream")
    {
        return Err("升级请求格式错误".into());
    }
    let confirm = request
        .header("X-MapinBox-Install")
        .ok_or("请先确认升级")?
        .to_owned();
    confirm_target(
        app.boot_id(),
        &local_device().ok_or("无法确认当前盒子")?,
        request.header("X-MapinBox-Boot"),
        request.header("X-MapinBox-Device"),
    )?;
    let mut read = |mut buffer: &mut [u8]| -> Result<()> {
        while !buffer.is_empty() {
            let n = request.read(buffer)?;
            if n == 0 || Instant::now() >= deadline {
                return Err("升级超时或传输中断".into());
            }
            buffer = &mut buffer[n..];
        }
        Ok(())
    };
    let mut prefix = [0; 2];
    read(&mut prefix)?;
    let n = u16::from_be_bytes(prefix) as usize;
    if n == 0 || n > MAX_METADATA || length < (2 + n + HEADER_LEN) as u64 {
        return Err("固件清单长度错误".into());
    }
    let mut metadata = vec![0; n];
    read(&mut metadata)?;
    let manifest: Manifest = serde_json::from_slice(&metadata)?;
    if confirm != manifest.version {
        return Err("请确认目标版本".into());
    }
    let spare = target()?;
    let image = manifest.verify(BOARD, VERSION)?;
    let mut header = [0; HEADER_LEN];
    read(&mut header)?;
    let mut stream = image.begin(&header, length as usize - n - 2)?;

    // HTTPD serializes portal writes. Reserve the app's network lock as well
    // to exclude BOOT replay, serial pairing and concurrent Wi-Fi/location jobs.
    app.begin_update()?;
    let result = (|| -> Result<()> {
        let mut handle = 0;
        sdk::EspError::convert(unsafe {
            sdk::esp_ota_begin(spare, sdk::OTA_WITH_SEQUENTIAL_WRITES as usize, &mut handle)
        })?;
        let upload = Upload(Some(handle));
        stream.update(&header)?;
        upload.write(&header)?;
        let mut remaining = manifest.size - HEADER_LEN;
        let mut buffer = vec![0; 4096];
        while remaining > 0 {
            let n = buffer.len().min(remaining);
            read(&mut buffer[..n])?;
            stream.update(&buffer[..n])?;
            upload.write(&buffer[..n])?;
            remaining -= n;
        }
        stream.finish()?;
        upload.finish()?;
        sdk::EspError::convert(unsafe { sdk::esp_ota_set_boot_partition(spare) })?;
        Ok(())
    })();
    if result.is_err() {
        app.end_network_change();
    }
    result
}
