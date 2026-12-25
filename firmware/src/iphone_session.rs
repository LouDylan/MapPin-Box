// SPDX-License-Identifier: MIT
//! Keep the borrowed DVT channel and all its transport tasks on one Tokio thread.

use crate::sdk;
use idevice::{
    RsdService,
    dvt::{location_simulation::LocationSimulationClient, remote_server::RemoteServerClient},
    remote_pairing::{
        RemotePairingClient, RpPairingFile, RpPairingSocket, connect_tls_psk_tunnel_native,
    },
    rsd::RsdHandshake,
    tcp::adapter::Adapter,
};
use std::{
    error::Error,
    fmt::Display,
    net::IpAddr,
    sync::mpsc::{self, SyncSender},
    thread,
    time::{Duration, Instant},
};
use tokio::{net::TcpStream, runtime::Builder, sync::mpsc as queue, time::timeout_at};

const WAIT: Duration = Duration::from_secs(30);
const OPERATION: Duration = Duration::from_secs(8);
type Discover = fn(IpAddr) -> Result<u16, String>;
type Reply = SyncSender<Result<(), String>>;

pub(crate) fn spawn_worker(worker: impl FnOnce() + Send + 'static) -> Result<(), Box<dyn Error>> {
    const STACK: usize = 256 * 1024;
    let thread = thread::Builder::new()
        .name("mapinbox-iphone".into())
        .stack_size(STACK);

    // ESP-IDF stores the spawn configuration on the calling task. Both name pointers
    // remain valid across spawn, and a failed spawn must restore the caller too.
    let mut saved = unsafe { sdk::esp_pthread_get_default_config() };
    match unsafe { sdk::esp_pthread_get_cfg(&mut saved) } {
        sdk::ESP_OK => (),
        sdk::ESP_ERR_NOT_FOUND => saved = unsafe { sdk::esp_pthread_get_default_config() },
        code => return Err(format!("read pthread configuration: {code}").into()),
    }
    let config = sdk::esp_pthread_cfg_t {
        stack_size: STACK as _,
        stack_alloc_caps: (sdk::MALLOC_CAP_SPIRAM | sdk::MALLOC_CAP_8BIT) as _,
        thread_name: c"mapinbox-iphone".as_ptr() as _,
        inherit_cfg: false,
        ..saved
    };
    let code = unsafe { sdk::esp_pthread_set_cfg(&config) };
    if code != sdk::ESP_OK {
        return Err(format!("configure iPhone worker: {code}").into());
    }
    let spawned = thread.spawn(worker);
    let code = unsafe { sdk::esp_pthread_set_cfg(&saved) };
    if code != sdk::ESP_OK {
        return Err(format!("restore pthread configuration: {code}").into());
    }
    spawned?;
    Ok(())
}

enum Action {
    #[allow(dead_code)] // Bluetooth PAN probe only.
    Check,
    Set(f64, f64),
    Restore,
}

struct Request {
    action: Action,
    deadline: Instant,
    reply: Reply,
}

pub struct IphoneController {
    // The last sender going away wakes recv() and releases the entire runtime.
    commands: queue::Sender<Request>,
}

impl IphoneController {
    pub(crate) fn connect_remote(
        remote: RpPairingFile,
        address: IpAddr,
        discover: Option<Discover>,
    ) -> Result<Self, Box<dyn Error>> {
        let (commands, inbox) = queue::channel(1);
        let (ready, result) = mpsc::sync_channel(1);
        let deadline = Instant::now() + WAIT;
        spawn_worker(move || {
            let session = Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("start iPhone runtime: {e}"))
                .and_then(|rt| {
                    rt.block_on(Box::pin(serve(
                        remote, address, discover, deadline, &ready, inbox,
                    )))
                });
            if let Err(error) = session {
                let _ = ready.send(Err(error));
            }
        })?;
        wait(result, deadline)?;
        Ok(Self { commands })
    }

    #[allow(dead_code)] // Bluetooth PAN probe only.
    pub fn check(&self) -> Result<(), Box<dyn Error>> {
        self.call(Action::Check)
    }

    pub fn set(&mut self, latitude: f64, longitude: f64) -> Result<(), Box<dyn Error>> {
        self.call(Action::Set(latitude, longitude))
    }

    pub fn restore(&mut self) -> Result<(), Box<dyn Error>> {
        self.call(Action::Restore)
    }

    fn call(&self, action: Action) -> Result<(), Box<dyn Error>> {
        let (reply, result) = mpsc::sync_channel(1);
        let deadline = Instant::now() + WAIT;
        self.commands
            .try_send(Request {
                action,
                deadline,
                reply,
            })
            .map_err(|e| format!("iPhone command queue: {e}"))?;
        wait(result, deadline)
    }
}

fn wait(
    result: mpsc::Receiver<Result<(), String>>,
    deadline: Instant,
) -> Result<(), Box<dyn Error>> {
    result
        .recv_timeout(deadline.saturating_duration_since(Instant::now()))
        .map_err(|e| format!("iPhone worker: {e}"))??;
    Ok(())
}

// Tokio may poll an immediately ready future even when its timer has expired.
async fn stage<T, E: Display>(
    label: &str,
    deadline: Instant,
    task: impl Future<Output = Result<T, E>>,
) -> Result<T, String> {
    if Instant::now() >= deadline {
        return Err(format!("{label}: deadline expired"));
    }
    timeout_at(deadline.into(), task)
        .await
        .map_err(|_| format!("{label}: timed out"))?
        .map_err(|e| format!("{label}: {e}"))
}

async fn serve(
    mut remote: RpPairingFile,
    address: IpAddr,
    discover: Option<Discover>,
    deadline: Instant,
    ready: &Reply,
    mut inbox: queue::Receiver<Request>,
) -> Result<(), String> {
    let first = deadline.min(Instant::now() + Duration::from_secs(3));
    let socket = match stage(
        "pairing port 49152",
        first,
        TcpStream::connect((address, 49152)),
    )
    .await
    {
        Ok(socket) => socket,
        Err(reason) => {
            let find = discover.ok_or_else(|| reason.clone())?;
            let port = find(address).map_err(|e| format!("{reason}; pairing discovery: {e}"))?;
            stage(
                "discovered pairing port",
                deadline,
                TcpStream::connect((address, port)),
            )
            .await?
        }
    };
    let mut peer = RemotePairingClient::new(RpPairingSocket::new(socket), "mapinbox");
    stage("begin verification", deadline, peer.attempt_pair_verify()).await?;
    stage(
        "verify pairing",
        deadline,
        peer.validate_pairing(&mut remote),
    )
    .await?;
    drop(remote);
    let port = stage(
        "create tunnel listener",
        deadline,
        peer.create_tcp_listener(),
    )
    .await?;
    let stream = stage(
        "connect tunnel",
        deadline,
        TcpStream::connect((address, port)),
    )
    .await?;
    let tunnel = stage(
        "TLS-PSK tunnel",
        deadline,
        connect_tls_psk_tunnel_native(stream, peer.encryption_key()),
    )
    .await?;

    let info = &tunnel.info;
    let rsd_port = info.server_rsd_port;
    let mss = usize::from(info.mtu).saturating_sub(60);
    let client = info
        .client_address
        .parse()
        .map_err(|e| format!("tunnel client address: {e}"))?;
    let server = info
        .server_address
        .parse()
        .map_err(|e| format!("tunnel server address: {e}"))?;
    let mut adapter = Adapter::new(Box::new(tunnel.into_inner()), client, server);
    adapter.set_mss(mss);
    let mut transport = adapter.to_async_handle();
    let rsd = stage("connect RSD", deadline, transport.connect(rsd_port)).await?;
    let mut handshake = stage("RSD handshake", deadline, RsdHandshake::new(rsd)).await?;
    let mut dvt = stage(
        "connect Instruments",
        deadline,
        RemoteServerClient::connect_rsd(&mut transport, &mut handshake),
    )
    .await?;
    drop(handshake);
    stage("Instruments greeting", deadline, dvt.read_message(0)).await?;
    let mut location = stage(
        "open location channel",
        deadline,
        LocationSimulationClient::new(&mut dvt),
    )
    .await?;
    if ready.send(Ok(())).is_err() {
        return Ok(());
    }

    while let Some(Request {
        action,
        deadline,
        reply,
    }) = inbox.recv().await
    {
        let until = deadline.min(Instant::now() + OPERATION);
        let result = match action {
            // Exercise the existing tunnel without changing the current location.
            Action::Check => stage("check RSD", until, transport.connect(rsd_port))
                .await
                .map(drop),
            Action::Set(lat, lon) => stage("set location", until, location.set(lat, lon)).await,
            Action::Restore => stage("restore location", until, location.clear()).await,
        };
        // An interrupted DVT exchange can leave a stale reply on the channel.
        let failed = result.is_err();
        if reply.send(result).is_err() || failed {
            break;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expired_work_is_never_polled() {
        let rt = Builder::new_current_thread().enable_time().build().unwrap();
        let mut ran = false;
        let result = rt.block_on(stage("expired", Instant::now(), async {
            ran = true;
            Ok::<_, &str>(())
        }));
        assert!(result.is_err());
        assert!(!ran);
    }
}
