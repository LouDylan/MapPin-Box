// SPDX-License-Identifier: MIT
//! UART adapter for the MapinBox provisioning protocol.

use crate::app::{App, PairingBusy};
use esp_idf_svc::hal::{delay::TickType, uart::UartDriver};
use mapinbox_model::serial_frames::{Decoder, Frame};
use sha2::{Digest, Sha256};
use std::{
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

pub fn start(uart: UartDriver<'static>, app: Arc<App>) -> Result<(), String> {
    thread::Builder::new()
        .name("mapinbox-usb".into())
        .stack_size(12 * 1024)
        .spawn(move || {
            let start = Instant::now();
            let mut decoder = Decoder::default();
            let mut buffer = [0u8; 256];
            let wait = TickType::new_millis(100).ticks();
            log::info!("MAPINBOX_PROVISION_READY");
            loop {
                let n = match uart.read(&mut buffer, wait) {
                    Ok(n) => n,
                    Err(e) if e.code() == crate::sdk::ESP_ERR_TIMEOUT => 0,
                    Err(_) => {
                        thread::sleep(Duration::from_millis(100));
                        0
                    }
                };
                decoder.feed(&buffer[..n], start.elapsed(), |frame| {
                    let response = reply(&app, frame);
                    let mut remaining = response.as_bytes();
                    while !remaining.is_empty() {
                        match uart.write(remaining) {
                            Ok(0) | Err(_) => {
                                log::warn!("USB provisioning reply interrupted");
                                break;
                            }
                            Ok(n) => remaining = &remaining[n..],
                        }
                    }
                });
            }
        })
        .map_err(|e| format!("start USB provisioning: {e}"))?;
    Ok(())
}

// Only the local USB client sees this opaque tag. Never export the raw MAC.
fn board_status(app: &App, prefix: &str) -> String {
    let mut mac = [0u8; 6];
    if unsafe { crate::sdk::esp_efuse_mac_get_default(mac.as_mut_ptr()) } != crate::sdk::ESP_OK {
        return String::new();
    }
    let hash = Sha256::new()
        .chain_update(b"MapinBox USB board v1")
        .chain_update(mac)
        .finalize();
    let id = u128::from_be_bytes(hash[..16].try_into().unwrap());
    let board = if cfg!(esp32s3) { "esp32-s3" } else { "wrover-e" };
    let paired = u8::from(app.is_paired());
    format!("{prefix}_BOARD/1 board={board} paired={paired} id={id:032x}\n")
}

fn reply(app: &App, frame: Frame) -> String {
    let (prefix, kind, digest, payload) = match frame {
        Frame::Info(prefix) => {
            let version = env!("CARGO_PKG_VERSION");
            // Keep the original INFO line intact for older desktop tools.
            let status = board_status(app, prefix);
            let info = format!("{status}{prefix}_INFO/1 version={version} protocol=1\n");
            return if env!("MAPINBOX_AMAP_ORIGIN").is_empty() {
                info
            } else {
                format!("{prefix}_AMAP/1 system\n{info}")
            };
        }
        Frame::Provision {
            prefix,
            kind,
            digest,
            payload,
        } => (prefix, kind, digest, payload),
    };
    let (outcome, status) = match (kind, payload) {
        (_, None) => ("ERROR", "checksum"),
        ("pairing", Some(bytes)) => match app.import_pairing(&bytes) {
            Ok(()) => ("OK", "saved"),
            Err(e) if e.is::<PairingBusy>() => ("ERROR", "busy"),
            Err(_) => ("ERROR", "rejected"),
        },
        ("amap", Some(bytes)) => match serde_json::from_slice(&bytes) {
            Ok(value) => match app.seed_amap(value) {
                Ok(true) => ("OK", "written"),
                Ok(false) => ("OK", "kept"),
                Err(e) if e.is::<PairingBusy>() => ("ERROR", "busy"),
                Err(_) => ("ERROR", "rejected"),
            },
            Err(_) => ("ERROR", "invalid"),
        },
        _ => ("ERROR", "invalid"),
    };
    format!("{prefix}_PROVISION_{outcome} {kind} {digest} {status}\n")
}
