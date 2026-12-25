//! A local iPhone control network, optionally sharing the radio with a station.
use crate::persistent_storage::{PersistentNvsPartition, replace_blob};
use embedded_svc::{
    ipv4,
    wifi::{AccessPointConfiguration, AuthMethod, ClientConfiguration, Configuration},
};
use esp_idf_svc::{
    eventloop::EspSystemEventLoop,
    hal::modem::WifiModemPeripheral,
    handle::RawHandle,
    netif::{EspNetif, NetifConfiguration, NetifStack},
    nvs::{EspNvs, NvsCustom},
    sys::{self, EspError},
    wifi::{BlockingWifi, EspWifi, WifiDeviceId, WifiDriver},
};
use mapinbox_model::{HOTSPOT_IP, HotspotChange, HotspotConfig, WifiCredentials, overlaps_hotspot};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{error::Error, net::Ipv4Addr};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
type Settings = EspNvs<NvsCustom>;
const CONFIG: &str = "config_v1";
const CONFIG_LIMIT: usize = 512;

fn read<T: DeserializeOwned>(store: &Settings) -> Result<Option<T>> {
    let mut bytes = [0; CONFIG_LIMIT];
    Ok(store
        .get_blob(CONFIG, &mut bytes)?
        .map(serde_json::from_slice)
        .transpose()?)
}

fn write(store: &Settings, value: &impl Serialize) -> Result<()> {
    let bytes = serde_json::to_vec(value)?;
    if bytes.len() > CONFIG_LIMIT {
        return Err("Wi-Fi 配置过长".into());
    }
    replace_blob(store, CONFIG, &bytes)
}

// The phone must keep using cellular data for Internet traffic.
fn local_dhcp(ap: &EspNetif, mode: sys::esp_netif_dhcp_option_mode_t) -> Result<()> {
    for option in [
        sys::esp_netif_dhcp_option_id_t_ESP_NETIF_ROUTER_SOLICITATION_ADDRESS,
        sys::esp_netif_dhcp_option_id_t_ESP_NETIF_DOMAIN_NAME_SERVER,
    ] {
        let mut offer = 0u8;
        EspError::convert(unsafe {
            sys::esp_netif_dhcps_option(
                ap.handle(),
                mode,
                option,
                (&mut offer as *mut u8).cast(),
                1,
            )
        })?;
        if offer != 0 {
            return Err("热点不应向手机提供默认网关或 DNS".into());
        }
    }
    Ok(())
}

fn radio_config() -> Result<sys::wifi_config_t> {
    let mut config = sys::wifi_config_t::default();
    EspError::convert(unsafe {
        sys::esp_wifi_get_config(sys::wifi_interface_t_WIFI_IF_AP, &mut config)
    })?;
    Ok(config)
}

fn apply_radio(mut config: sys::wifi_config_t) -> Result<()> {
    EspError::convert(unsafe {
        sys::esp_wifi_set_config(sys::wifi_interface_t_WIFI_IF_AP, &mut config)
    })?;
    Ok(())
}

fn set_identity(mut config: sys::wifi_config_t, value: &HotspotConfig) -> Result<()> {
    // The SDK wrapper reserves a terminator, but an SSID may use all 32 bytes.
    let ap = unsafe { &mut config.ap };
    ap.ssid.fill(0);
    ap.ssid[..value.ssid.len()].copy_from_slice(value.ssid.as_bytes());
    ap.ssid_len = value.ssid.len() as u8;
    ap.password.fill(0);
    ap.password[..value.password.len()].copy_from_slice(value.password.as_bytes());
    apply_radio(config)
}

pub struct WifiAccessPoint {
    wifi: BlockingWifi<EspWifi<'static>>,
    hotspot: HotspotConfig,
    upstream: Option<WifiCredentials>,
    ap_store: Settings,
    sta_store: Settings,
}

impl WifiAccessPoint {
    pub fn start(
        modem: impl WifiModemPeripheral + 'static,
        partition: PersistentNvsPartition,
    ) -> Result<Self> {
        let ap_store = Settings::new(partition.clone(), "hotspot", true)?;
        let sta_store = Settings::new(partition, "upstream", true)?;
        let events = EspSystemEventLoop::take()?;
        let driver = WifiDriver::new(modem, events.clone(), None)?;
        let ap = EspNetif::new_with_conf(&NetifConfiguration {
            ip_configuration: Some(ipv4::Configuration::Router(ipv4::RouterConfiguration {
                subnet: ipv4::Subnet {
                    gateway: HOTSPOT_IP,
                    mask: ipv4::Mask(24),
                },
                dhcp_enabled: true,
                dns: None,
                secondary_dns: None,
            })),
            ..NetifConfiguration::wifi_default_router()
        })?;
        let radio = EspWifi::wrap_all(driver, EspNetif::new(NetifStack::Sta)?, ap)?;
        let mac = radio.get_mac(WifiDeviceId::Ap)?;
        let hotspot = read::<HotspotConfig>(&ap_store)?
            .unwrap_or_else(|| HotspotConfig {
                ssid: format!("MapinBox-{:02X}{:02X}", mac[4], mac[5]),
                password: "88888888".into(),
            })
            .validate()?;
        // A stale or corrupt upstream profile must not lock the owner out of the AP.
        let upstream = read::<WifiCredentials>(&sta_store)
            .unwrap_or_else(|_| {
                log::warn!("Ignoring unreadable upstream Wi-Fi settings");
                None
            })
            .and_then(|value| value.validate().ok());
        let mut wifi = BlockingWifi::wrap(radio, events)?;
        wifi.set_configuration(&Configuration::AccessPoint(AccessPointConfiguration {
            ssid: "MapinBox".try_into().unwrap(),
            password: hotspot
                .password
                .as_str()
                .try_into()
                .map_err(|_| "热点密码过长")?,
            auth_method: AuthMethod::WPA2Personal,
            channel: 6,
            max_connections: 4,
            ..Default::default()
        }))?;
        set_identity(radio_config()?, &hotspot)?;
        local_dhcp(
            wifi.wifi().ap_netif(),
            sys::esp_netif_dhcp_option_mode_t_ESP_NETIF_OP_SET,
        )?;
        wifi.start()?;
        wifi.wait_netif_up()?;
        let ap = Self {
            wifi,
            hotspot,
            upstream,
            ap_store,
            sta_store,
        };
        ap.check_dhcp()?;
        Ok(ap)
    }

    pub fn display_label(&self) -> String {
        self.hotspot.ssid.clone()
    }
    pub fn address(&self) -> Ipv4Addr {
        HOTSPOT_IP
    }
    pub fn saved_credentials(&self) -> Option<WifiCredentials> {
        self.upstream.clone()
    }

    fn check_dhcp(&self) -> Result<()> {
        local_dhcp(
            self.wifi.wifi().ap_netif(),
            sys::esp_netif_dhcp_option_mode_t_ESP_NETIF_OP_GET,
        )
    }

    fn station(&mut self, request: Option<ClientConfiguration>) -> Result<()> {
        let ap = match self.wifi.get_configuration()? {
            Configuration::AccessPoint(config) | Configuration::Mixed(_, config) => config,
            _ => return Err("热点未启动".into()),
        };
        let mode = match request {
            Some(sta) => Configuration::Mixed(sta, ap),
            None => Configuration::AccessPoint(ap),
        };
        self.wifi.set_configuration(&mode)?;
        self.check_dhcp()
    }

    pub fn scan(&mut self) -> Result<Vec<Value>> {
        let temporary = !self.wifi.wifi().driver().is_sta_enabled()?;
        let scan = (|| -> Result<_> {
            if temporary {
                self.station(Some(ClientConfiguration::default()))?;
            }
            Ok(self.wifi.scan_n::<32>()?.0)
        })();
        if temporary {
            self.station(None)?;
        }
        let mut networks = scan?;
        networks.sort_unstable_by(|a, b| b.signal_strength.cmp(&a.signal_strength));
        let mut rows = Vec::new();
        for ap in networks {
            let ssid = ap.ssid.as_str();
            if ssid.is_empty()
                || ssid == self.hotspot.ssid
                || rows.iter().any(|row: &Value| row["ssid"] == ssid)
            {
                continue;
            }
            rows.push(
                json!({"ssid": ssid, "channel": ap.channel, "rssi": ap.signal_strength,
                "secured": ap.auth_method != Some(AuthMethod::None)}),
            );
        }
        Ok(rows)
    }

    pub fn connect_upstream(&mut self, value: WifiCredentials) -> Result<()> {
        let value = value.validate()?;
        if value.ssid == self.hotspot.ssid {
            return Err("目标 Wi-Fi 不能是盒子自己的热点".into());
        }
        let client = ClientConfiguration {
            ssid: value
                .ssid
                .as_str()
                .try_into()
                .map_err(|_| "Wi-Fi 名称过长")?,
            password: value
                .password
                .as_str()
                .try_into()
                .map_err(|_| "Wi-Fi 密码过长")?,
            auth_method: if value.password.is_empty() {
                AuthMethod::None
            } else {
                AuthMethod::WPA2Personal
            },
            ..Default::default()
        };
        let result = (|| -> Result<()> {
            if self.wifi.wifi().driver().is_sta_enabled()? && self.wifi.is_connected()? {
                self.wifi.disconnect()?;
            }
            self.station(Some(client))?;
            self.wifi.connect()?;
            self.wifi.wait_netif_up()?;
            let sta = self.wifi.wifi().sta_netif();
            let info = sta.get_ip_info()?;
            if overlaps_hotspot(info.ip, info.subnet.mask.0) {
                return Err("目标 Wi-Fi 与盒子热点网段重叠，请换一个网络".into());
            }
            EspError::convert(unsafe { sys::esp_netif_set_default_netif(sta.handle()) })?;
            self.check_dhcp()?;
            write(&self.sta_store, &value)
        })();
        if let Err(error) = result {
            self.station(None)?;
            return Err(error);
        }
        self.upstream = Some(value);
        Ok(())
    }

    pub fn disconnect_upstream(&mut self) -> Result<()> {
        self.station(None)?;
        self.sta_store.remove(CONFIG)?;
        self.upstream = None;
        Ok(())
    }

    pub fn update_hotspot(&mut self, change: HotspotChange) -> Result<()> {
        let next = change.resolve(&self.hotspot)?;
        if next == self.hotspot {
            return Ok(());
        }
        if self.upstream.as_ref().is_some_and(|v| v.ssid == next.ssid) {
            return Err("热点名称不能与已保存的上游 Wi-Fi 相同".into());
        }
        let before = radio_config()?;
        let previous = read::<HotspotConfig>(&self.ap_store)?;
        let mut saved = false;
        let update = (|| -> Result<()> {
            set_identity(before, &next)?;
            self.check_dhcp()?;
            write(&self.ap_store, &next)?;
            saved = true;
            EspError::convert(unsafe { sys::esp_wifi_deauth_sta(0) })?;
            Ok(())
        })();
        if let Err(error) = update {
            let rollback = apply_radio(before);
            if saved {
                match previous {
                    Some(value) => write(&self.ap_store, &value)?,
                    None => {
                        self.ap_store.remove(CONFIG)?;
                    }
                }
            }
            rollback?;
            self.check_dhcp()?;
            return Err(error);
        }
        self.hotspot = next;
        Ok(())
    }

    pub fn snapshot(&self) -> Value {
        let mut stations = sys::wifi_sta_list_t::default();
        let readable = unsafe { sys::esp_wifi_ap_get_sta_list(&mut stations) } == sys::ESP_OK;
        let clients: Vec<_> = stations
            .sta
            .iter()
            .take(stations.num.max(0) as usize)
            .enumerate()
            .map(|(i, client)| {
                let mac = client.mac;
                json!({"index": i+1, "rssi": client.rssi,
                    "id": format!("{:02X}:{:02X}:{:02X}", mac[3], mac[4], mac[5])})
            })
            .collect();
        let radio = self.wifi.wifi();
        let info = (radio.driver().is_sta_enabled().unwrap_or(false)
            && self.wifi.is_connected().unwrap_or(false))
        .then(|| radio.sta_netif().get_ip_info().ok())
        .flatten()
        .filter(|info| !info.ip.is_unspecified());
        let mut channel = 0;
        let mut secondary = 0;
        unsafe { sys::esp_wifi_get_channel(&mut channel, &mut secondary) };
        json!({
            "ssid": self.hotspot.ssid, "address": HOTSPOT_IP, "channel": channel,
            "client_count": readable.then_some(clients.len()), "clients": clients, "local_only": self.check_dhcp().is_ok(),
            "upstream": {
                "connected": info.is_some(), "saved_ssid": self.upstream.as_ref().map(|v| &v.ssid),
                "address": info.as_ref().map(|i| i.ip), "dns": info.and_then(|i| i.dns),
            }
        })
    }
}
