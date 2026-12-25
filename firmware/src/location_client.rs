use crate::{
    iphone_session::IphoneController,
    pairing_store::{self, PairingStorage},
    persistent_storage::PersistentNvsPartition,
};
use mapinbox_model::Place;
use std::{error::Error, net::IpAddr};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

pub struct EspIdfBackend {
    records: PairingStorage,
    phone: Option<(IpAddr, u32)>,
    session: Option<IphoneController>,
}

impl EspIdfBackend {
    pub fn new(partition: PersistentNvsPartition) -> Result<Self> {
        Ok(Self {
            records: pairing_store::pairing_storage(partition)?,
            phone: None,
            session: None,
        })
    }

    pub fn select_phone(&mut self, address: IpAddr) {
        let selected = (address.to_canonical(), pairing_store::generation());
        if self.phone != Some(selected) {
            self.session = None;
            self.phone = Some(selected);
        }
    }

    pub fn set_location(&mut self, place: &Place) -> Result<()> {
        let (lat, lon) = place.point()?;
        self.execute(|controller| controller.set(lat, lon))
    }

    pub fn restore_location(&mut self) -> Result<()> {
        self.execute(IphoneController::restore)
    }

    fn execute(&mut self, action: impl FnOnce(&mut IphoneController) -> Result<()>) -> Result<()> {
        let Some((ip, _)) = self
            .phone
            .filter(|(_, epoch)| *epoch == pairing_store::generation())
        else {
            self.session = None;
            return Err("请先在 iPhone 网页上完成一次定位操作".into());
        };
        // Only keep the connection after a successful command.
        let mut controller = match self.session.take() {
            Some(controller) => controller,
            None => IphoneController::connect(&self.records, ip)?,
        };
        action(&mut controller)?;
        self.session = Some(controller);
        Ok(())
    }
}
