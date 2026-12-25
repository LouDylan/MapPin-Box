//! MapinBox firmware for ESP32-S3 and Waveshare ESP32-WROVER-E.

mod admin_pages;
mod app;
mod bluetooth;
mod device_backup;
mod diagnostics;
mod iphone_session;
mod location_client;
mod ota;
mod pairing_store;

use esp_idf_svc::sys as sdk;

// Bind the standard ESP application descriptor to this Cargo package/version.
#[allow(unexpected_cfgs)]
mod app_descriptor {
    esp_idf_svc::sys::esp_app_desc!(true);
}

mod access_point;
mod location_store;
mod map_settings;
mod persistent_storage;
mod serial_provision;
mod status_led;
mod wifi_control;

mod portal;
#[cfg(esp32)]
mod wireless_pairing;

use esp_idf_svc::{
    hal::{
        delay::FreeRtos,
        gpio::{AnyIOPin, PinDriver, Pull},
        peripherals::Peripherals,
        uart::{UartDriver, config::Config},
    },
    io::vfs::MountedEventfs,
    mdns::EspMdns,
    nvs::EspDefaultNvsPartition,
};
#[cfg(esp32)]
use mapinbox_model::button::Action;
use mapinbox_model::{CONTROL_HOST, backup::BackupExport, button::Button, indicator::Pattern};
use status_led::StatusLed;
use std::{
    error::Error,
    sync::{Arc, Mutex},
    time::Instant,
};

fn run(led: &mut Option<StatusLed>) -> Result<(), Box<dyn Error>> {
    esp_idf_svc::sys::link_patches();
    esp_idf_svc::log::EspLogger::initialize_default();
    unsafe {
        esp_idf_svc::sys::esp_log_level_set(
            c"*".as_ptr(),
            esp_idf_svc::sys::esp_log_level_t_ESP_LOG_INFO,
        );
    }
    log::set_max_level(log::LevelFilter::Info);
    let peripherals = Peripherals::take()?;
    #[cfg(esp32s3)]
    let (pixel, tx, rx) = (
        peripherals.pins.gpio48,
        peripherals.pins.gpio43,
        peripherals.pins.gpio44,
    );
    #[cfg(esp32)]
    let (pixel, tx, rx) = (
        peripherals.pins.gpio27,
        peripherals.pins.gpio1,
        peripherals.pins.gpio3,
    );
    *led = StatusLed::new(pixel)
        .inspect_err(|error| log::warn!("MAPINBOX_LED_DISABLED: {error}"))
        .ok();
    StatusLed::show(led, Pattern::Starting, None, Instant::now());
    let _eventfs = MountedEventfs::mount(5)?;
    let button = PinDriver::input(peripherals.pins.gpio0, Pull::Up)?;
    let uart = UartDriver::new(
        peripherals.uart0,
        tx,
        rx,
        Option::<AnyIOPin>::None,
        Option::<AnyIOPin>::None,
        &Config::default().rx_fifo_size(4096),
    )?;
    let partition = persistent_storage::take_and_migrate(EspDefaultNvsPartition::take()?)?;
    let app = app::App::start(partition.clone())?;
    serial_provision::start(uart, app.clone())?;
    let wifi = access_point::WifiAccessPoint::start(peripherals.modem, partition)?;
    let label = wifi.display_label();
    let address = wifi.address();
    let _mdns = EspMdns::take()
        .and_then(|mut mdns| {
            mdns.set_hostname(CONTROL_HOST.trim_end_matches(".local"))?;
            log::info!("MAPINBOX_LOCAL_URL http://{CONTROL_HOST}/");
            Ok(mdns)
        })
        .inspect_err(|error| log::warn!("MAPINBOX_MDNS_UNAVAILABLE: {error}"))
        .ok();
    let network = wifi_control::WifiControl::start(wifi, app.clone())?;
    let backup = Arc::new(Mutex::new(BackupExport::default()));
    let _server = portal::start(app.clone(), network.clone(), backup.clone())?;
    #[cfg(esp32)]
    bluetooth::start();
    ota::confirm_ready()?;
    log::info!("MAPINBOX_READY: {} | http://{}", label, address);
    log::info!(
        "BOOT: short press restores real location; hold 3 seconds to replay the last successful location"
    );
    let mut control = Button::default();
    let button_clock = Instant::now();
    let mut cache_clock = Instant::now();
    loop {
        #[cfg(esp32)]
        wireless_pairing::commit_pending(&app);
        if cache_clock.elapsed().as_secs() >= 60 {
            app.expire_cached_location();
            cache_clock = Instant::now();
        }
        let now = Instant::now();
        let action = control.update(
            button.is_low(),
            now.duration_since(button_clock).as_millis() as u64,
        );
        let (action, export) = backup
            .lock()
            .map(|mut backup| {
                let action = backup.button(control.is_pressed(), action, now);
                (action, backup.status(now))
            })
            .unwrap_or((action, None));
        if let Some(action) = action {
            #[cfg(esp32)]
            let handled = action == Action::Replay
                && network.has_hotspot_client() == Some(false)
                && bluetooth::endpoint().is_none()
                && app.can_change_phone().is_ok()
                && bluetooth::button();
            #[cfg(not(esp32))]
            let handled = false;
            if !handled {
                app.button_action(action);
            }
        }
        if led.is_some()
            && let Some((pattern, since)) = bluetooth::button_pattern()
                .map(|pattern| (pattern, None))
                .or_else(|| {
                    let connected =
                        network.has_hotspot_client()? || bluetooth::endpoint().is_some();
                    app.led_pattern(connected, export, now)
                })
        {
            StatusLed::show(led, pattern, since, now);
        }
        FreeRtos::delay_ms(20);
    }
}

fn main() {
    let mut led = None;
    if let Err(error) = run(&mut led) {
        log::error!("MAPINBOX_STARTUP_ERROR: {error}");
        ota::rollback_failed_start();
        loop {
            StatusLed::show(&mut led, Pattern::StartupFailed, None, Instant::now());
            FreeRtos::delay_ms(50);
        }
    }
}
