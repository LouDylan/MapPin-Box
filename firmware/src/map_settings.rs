use crate::persistent_storage::{PersistentNvsPartition, replace_blob};
use esp_idf_svc::nvs::{EspNvs, NvsCustom};
use mapinbox_model::{MapChange, MapConfig, MapCredentials};
use std::error::Error;

pub struct MapSettings {
    storage: EspNvs<NvsCustom>,
    value: MapConfig,
}

impl MapSettings {
    pub fn new(partition: PersistentNvsPartition) -> Result<Self, Box<dyn Error>> {
        let storage = EspNvs::new(partition, "maps", true)?;
        let mut value = Self::load(&storage)?;
        let origin = env!("MAPINBOX_AMAP_ORIGIN");
        value.amap_origin = (!origin.is_empty()).then_some(origin);
        Ok(Self { storage, value })
    }

    fn load(storage: &EspNvs<NvsCustom>) -> Result<MapConfig, Box<dyn Error>> {
        let mut buffer = [0_u8; 2048];
        if let Some(bytes) = storage.get_blob("config_v3", &mut buffer)? {
            return Ok(serde_json::from_slice(bytes)?);
        }
        if let Some(bytes) = storage.get_blob("config_v2", &mut buffer)? {
            return Ok(serde_json::from_slice::<MapConfig>(bytes)?.migrate_regions());
        }
        let amap = storage
            .get_blob("config_v1", &mut buffer)?
            .and_then(|bytes| serde_json::from_slice::<MapCredentials>(bytes).ok())
            .and_then(|value| value.validate().ok())
            .unwrap_or_default();
        Ok(MapConfig {
            amap,
            ..Default::default()
        })
    }

    pub fn get(&self) -> MapConfig {
        self.value.clone()
    }

    pub fn save(&mut self, change: MapChange) -> Result<(), Box<dyn Error>> {
        let value = self.value.change(change)?;
        self.store(value)
    }

    pub fn seed_amap(&mut self, credentials: MapCredentials) -> Result<bool, Box<dyn Error>> {
        let mut value = self.value.clone();
        if !value.seed_amap(credentials)? {
            return Ok(false);
        }
        self.store(value)?;
        Ok(true)
    }

    fn store(&mut self, mut value: MapConfig) -> Result<(), Box<dyn Error>> {
        value.revision = self.value.revision.wrapping_add(1);
        replace_blob(&self.storage, "config_v3", &serde_json::to_vec(&value)?)?;
        self.value = value;
        Ok(())
    }
}
