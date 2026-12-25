import { api } from './api.mjs';
import { updatePanel } from './ota.mjs';
import { applyTranslations, getLanguage, onLanguageChange, t, toggleLanguage } from './i18n.mjs';
import { icons } from './lucide-icons.mjs';
import { storedPlace } from './coordinates.mjs';
import { mapChange, providers, providerNotes } from './map-service.mjs';
import { hotspotChange } from './hotspot.mjs';

const $ = id => document.getElementById(id);
const page = document.body.dataset.adminPage;
const staticDemo = document.documentElement.dataset.staticDemo === 'true';
const demoGuide = staticDemo && ['maps', 'network', 'help'].includes(page);
const text = (id, value) => { $(id).textContent = value ?? '—'; };
const node = (tag, content, css = '') => { const value = document.createElement(tag); value.className = css; if (content !== undefined) value.textContent = content; return value; };
const bytes = value => Number.isFinite(value) ? (value >= 1048576 ? (value / 1048576).toFixed(1) + ' MB' : (value / 1024).toFixed(1) + ' KB') : '—';
const uptime = value => value >= 3600 ? `${Math.floor(value / 3600)} 小时 ${Math.floor(value % 3600 / 60)} 分钟` : value >= 60 ? `${Math.floor(value / 60)} 分钟 ${value % 60} 秒` : `${value} 秒`;
let data = null, online = false, loading = true, posting = false, timer = null, inflight = null, toastTimer = null;
let lastWifiResult = null, lastLocationResult = null, ssidInitialized = false, mapsInitialized = false;
let backupPending = false, deviceBackup = null;
let networksSignature = '', eventsSignature = '', bluetoothSignature = '', confirmedHotspot = null;
let helpInitialized = false, scannedBluetooth = false;
const mapRegions = ['domestic', 'global'];
const mapElement = (region, name) => $(`map-${region}-${name}`);
const hotspotStorageSlot = 'mapinbox.hotspot.pending.v1';
let pendingHotspot = null;
try { pendingHotspot = JSON.parse(sessionStorage.getItem(hotspotStorageSlot)); } catch {}
if (typeof pendingHotspot?.ssid !== 'string' || !Number.isInteger(pendingHotspot?.jobId)) pendingHotspot = null;

function rememberHotspot(value) {
  pendingHotspot = value;
  try { if (value) sessionStorage.setItem(hotspotStorageSlot, JSON.stringify(value)); else sessionStorage.removeItem(hotspotStorageSlot); } catch {}
}
function toast(value, error = false) {
  clearTimeout(toastTimer); text('admin-toast', value);
  $('admin-toast').dataset.error = String(error); $('admin-toast').hidden = false;
  toastTimer = setTimeout(() => { $('admin-toast').hidden = true; }, error ? 7000 : 4000);
}
function message(id, value, error = false) {
  text(id, value); $(id).hidden = false;
  $(id).dataset.error = String(error); $(id).dataset.success = String(!error);
}
const updates = page === 'system' ? updatePanel({ $, demo: staticDemo, redraw: render, refresh }) : null;
function schedule() {
  clearTimeout(timer);
  const busy = updates?.restarting || data?.wifi.operation || data?.app.operation || data?.app.pairing_busy ||
    (page === 'help' && ['scanning', 'connecting', 'confirming', 'button_pairing'].includes(data?.bluetooth?.state));
  if (!document.hidden) timer = setTimeout(() => refresh(), online && busy ? 1000 : online ? 5000 : 3000);
}
async function refresh(force = false) {
  if (updates?.sending) return;
  if (inflight) { await inflight; return force ? refresh() : undefined; }
  clearTimeout(timer);
  inflight = (async () => {
    try {
      const next = await api('/api/admin/status');
      if (page === 'help' && next.link === 'bluetooth') {
        next.pairing = await api('/api/bluetooth/pairing').catch(() => null);
      }
      if (!data || data.app.boot_id !== next.app.boot_id) {
        lastWifiResult = next.wifi.result?.id ?? null;
        lastLocationResult = next.app.result?.id ?? null;
      }
      if (next.wifi.result && next.wifi.result.id !== lastWifiResult) {
        lastWifiResult = next.wifi.result.id;
        toast(next.wifi.result.message, !next.wifi.result.ok);
      }
      if (next.app.result && next.app.result.id !== lastLocationResult) {
        lastLocationResult = next.app.result.id; toast(next.app.result.message, !next.app.result.ok);
      }
      data = next; online = true;
    } catch (error) { online = false; text('admin-offline', error.message); }
    loading = false; render();
  })();
  try { await inflight; } finally { inflight = null; schedule(); }
}
function render() {
  text('admin-connection-label', loading ? t('connecting') : online ? t(staticDemo ? 'demo_connected' : 'online') : t('offline'));
  $('admin-connection').dataset.online = String(online); $('admin-offline').hidden = online || loading;
  if (!online && pendingHotspot) text('admin-offline', `请在手机 Wi-Fi 设置中重新加入“${pendingHotspot.ssid}”，页面会自动检测连接。`);
  $('admin-preview-label').hidden = staticDemo || !data?.app.preview; $('admin-preview-notice').hidden = !data?.app.preview;
  $('export-diagnostics').disabled = !data;
  if (!data) {
    for (const control of document.querySelectorAll('main button, main select, #admin-restore')) control.disabled = true;
    if (!staticDemo && page === 'network' && pendingHotspot) renderHotspotReconnect();
    return;
  }
  for (const control of document.querySelectorAll('main button, main select')) control.disabled = posting;
  const { app, wifi } = data;
  const networkBusy = !!wifi.operation || app.network_busy || app.pairing_busy;
  const restoring = !!app.restore_queued || app.operation?.kind === 'restore';
  $('admin-restore').disabled = updates?.sending || updates?.restarting || !online || posting || !app.paired || networkBusy || restoring;
  text('admin-restore-label', app.restore_queued ? t('restore_queued') : restoring ? t('restoring') : t('restore_real'));
  if (demoGuide) return;
  ({ system: renderSystem, network: renderNetwork, maps: renderMaps,
    help: renderHelp, location: renderLocation }[page])?.();
}
function renderSystem() {
  updates.render(data, online, posting);
  const { device: d, app } = data;
  text('dev-version', 'v' + app.version);
  text('dev-chip', `${d.chip} / ${d.cores} ${getLanguage() === 'en' ? 'cores' : '核'}`); text('dev-cpu', d.configured_cpu_mhz + ' MHz');
  text('dev-uptime', getLanguage() === 'en' ? t('elapsed_sec', { n: app.uptime }) : uptime(app.uptime)); text('dev-reset', d.reset_reason); text('dev-sdk', d.idf_version);
  text('dev-flash', bytes(d.flash_bytes)); text('dev-internal', bytes(d.internal_free));
  text('dev-minheap', bytes(d.internal_min_free)); text('dev-largest', bytes(d.internal_largest_block));
  text('dev-psram', bytes(d.psram_free) + ' / ' + bytes(d.psram_bytes));
}
function networkLocked() {
  return !online || posting || !!data.app.operation || data.app.mode === 'simulating' || !!data.wifi.operation || data.app.network_busy || data.app.pairing_busy;
}
function renderNetwork() {
  const { app, wifi } = data;
  $('network-link').hidden = !data.bluetooth;
  text('network-link', data.link === 'bluetooth' ? '当前通过蓝牙连接。以下是备用 Wi-Fi。' : '当前通过备用 Wi-Fi 连接。');
  text('wifi-ap-name', wifi.ssid); text('wifi-ap-address', 'http://' + wifi.address);
  text('wifi-channel', wifi.channel || '—'); text('wifi-client-count', wifi.client_count == null ? '读取失败' : wifi.client_count + ' 台');
  text('wifi-upstream-name', wifi.upstream.connected ? wifi.upstream.saved_ssid : wifi.upstream.saved_ssid ? wifi.upstream.saved_ssid + '（未连接）' : '未连接');
  text('wifi-upstream-address', wifi.upstream.connected ? (wifi.upstream.address || '—') + ' / ' + (wifi.upstream.dns || '—') : '—');
  $('wifi-clients').replaceChildren(...wifi.clients.map(client => node('li', `设备尾号 ${client.id}，${client.rssi} dBm`)));
  if (!ssidInitialized) {
    $('wifi-ssid').value = wifi.upstream.saved_ssid || ''; $('hotspot-ssid').value = wifi.ssid;
    ssidInitialized = true;
  }
  const locked = networkLocked(), locationBusy = !!app.operation || app.mode === 'simulating';
  for (const id of ['scan-wifi', 'connect-wifi', 'save-hotspot', 'confirm-hotspot']) $(id).disabled = locked;
  $('disconnect-wifi').disabled = locked || !wifi.upstream.saved_ssid;
  $('confirm-wifi-disconnect').disabled = locked || !wifi.upstream.saved_ssid;
  $('wifi-lock').hidden = !locationBusy && !wifi.operation && !app.network_busy && !app.pairing_busy;
  text('wifi-lock', locationBusy ? '请先恢复真实定位，再更改 Wi-Fi。' : app.pairing_busy ? '正在配对 iPhone。' : '正在调整 Wi-Fi，请稍候。');
  if (wifi.operation && wifi.operation.kind !== 'hotspot') message('wifi-message', ({ scan: '正在扫描附近网络', connect: '正在连接上游 Wi-Fi', disconnect: '正在断开上游 Wi-Fi' }[wifi.operation.kind] || '正在调整 Wi-Fi') + `，已等待 ${Math.floor(wifi.operation.elapsed_ms / 1000)} 秒`);
  else if (wifi.result && wifi.result.kind !== 'hotspot') message('wifi-message', wifi.result.message, !wifi.result.ok);
  else text('wifi-message', wifi.upstream.connected ? '盒子已连接上游 Wi-Fi。' : '尚未连接上游网络。');
  renderNetworks(locked); renderHotspotReconnect();
}
function renderHotspotReconnect() {
  const pending = pendingHotspot, wifi = data?.wifi;
  const sameBoot = pending && data?.app.boot_id === pending.bootId;
  const result = sameBoot && wifi?.result?.id === pending?.jobId ? wifi.result : null;
  if (pending && online && result && !result.ok) {
    rememberHotspot(null); message('hotspot-message', result.message, true);
  } else if (pending && online && wifi.ssid === pending.ssid && !wifi.operation && (result?.ok || !sameBoot)) {
    rememberHotspot(null); message('hotspot-message', '热点设置已保存，当前连接正常。');
    $('hotspot-ssid').value = wifi.ssid;
  }
  $('hotspot-reconnect').hidden = !pendingHotspot || data?.link === 'bluetooth';
  if (!pendingHotspot) return;
  text('hotspot-target', pendingHotspot.ssid);
  text('hotspot-reconnect-title', online ? '正在应用热点设置，请重新连接' : '热点已断开，请重新连接');
  $('check-hotspot').disabled = posting;
}
function renderNetworks(locked) {
  const signature = JSON.stringify([data.wifi.networks, locked]);
  if (signature === networksSignature) return;
  networksSignature = signature;
  $('wifi-networks').replaceChildren(...data.wifi.networks.map(network => {
    const row = node('div', undefined, 'network-row'), copy = node('div');
    copy.append(node('strong', network.ssid), node('small', `${network.secured ? '需要密码' : '开放网络'}，${network.rssi} dBm，信道 ${network.channel}`));
    const button = node('button', '选择', 'secondary'); button.type = 'button'; button.disabled = locked;
    button.setAttribute('aria-label', '选择网络' + network.ssid);
    button.onclick = () => { $('wifi-ssid').value = network.ssid; $('wifi-password').value = ''; $('wifi-password').focus(); };
    row.append(copy, button); return row;
  }));
}
function renderMaps() {
  if (!mapsInitialized) {
    for (const region of mapRegions) mapElement(region, 'provider').value = data.app.regional_providers?.[region] || (region === 'domestic' ? 'amap' : 'osm');
    mapsInitialized = true;
  }
  for (const region of mapRegions) {
    renderMapFields(region);
    mapElement(region, 'save').disabled = !online || posting;
  }
  text('backup-count', `${data.app.favorites.length} / ${data.app.limits.favorites} 个地点`);
  $('export-favorites').disabled = !data.app.favorites.length;
  $('import-favorites').disabled = !online || posting;
}
function renderDeviceBackup() {
  $('export-device-backup').disabled = backupPending || (!deviceBackup && (!online || posting));
  text('device-backup-label', deviceBackup ? '保存备份文件' : '导出完整备份');
}
function renderHelp() {
  const phone = data.app.phone;
  text('help-phone', phone?.name || (data.app.paired ? '已有配对资料' : '尚未接入'));
  text('help-model', phone ? [phone.product_type, phone.product_version && 'iOS ' + phone.product_version].filter(Boolean).join(' / ') : '');
  $('help-model').hidden = !phone;
  text('help-ssid', data.wifi.ssid);
  $('help-replace').hidden = !data.app.paired;
  renderBluetooth();
  renderDeviceBackup();
}
function renderBluetooth() {
  const { bluetooth: bt, link, app, pairing } = data;
  $('bluetooth-setup').hidden = !bt;
  if (!helpInitialized) {
    $('mac-setup').open = !bt || bt.state === 'unavailable';
    helpInitialized = true;
  }
  if (!bt) return;
  const onBluetooth = link === 'bluetooth', locked = networkLocked();
  const canScan = ['idle', 'failed'].includes(bt.state);
  $('bt-classic').hidden = onBluetooth || bt.state === 'unavailable' || bt.state === 'connected';
  $('bt-open').hidden = onBluetooth || !bt.address;
  if (bt.address) $('bt-address').href = 'http://' + bt.address + '/admin/help#iphone';
  $('bt-scan').disabled = locked || !canScan;
  $('bt-confirm').hidden = bt.state !== 'confirming';
  $('bt-confirm-code').disabled = locked;
  text('bt-code', bt.code);
  const status = {
    starting: '正在启动蓝牙…', scanning: '正在扫描蓝牙设备…',
    connecting: '正在接入 iPhone 的个人热点…', confirming: '请核对蓝牙配对码。',
    button_pairing: '正在通过 BOOT 配对。',
    connected: '蓝牙已连接。', failed: '蓝牙连接失败，请检查个人热点后重试。',
    unavailable: '蓝牙不可用，请用备用 Wi-Fi。',
  };
  text('bt-status', status[bt.state] || (scannedBluetooth && !bt.devices?.length ? '没有找到设备，请让 iPhone 停在蓝牙设置页再试。' : '蓝牙尚未连接。'));
  const signature = JSON.stringify([bt.devices, locked]);
  if (signature !== bluetoothSignature) {
    bluetoothSignature = signature;
    $('bt-devices').replaceChildren(...(bt.devices || []).map(device => {
      const button = node('button', device.name, 'secondary');
      button.type = 'button'; button.disabled = locked;
      button.onclick = () => post('/api/bluetooth', { action: 'connect', device: device.id });
      return button;
    }));
  }
  $('developer-pairing').hidden = !onBluetooth;
  $('developer-pair').disabled = locked || !pairing;
  text('developer-pair', app.paired ? '重新配对 iPhone' : '开始开发者配对');
  const stages = {
    preparing: '正在开启配对…',
    waiting: `盒子名称：${pairing?.name}。在 iPhone 的「设置 → 隐私与安全性 → 开发者模式」页面下方找到它，点「配对」，再回此页查看验证码。`,
    pin: `本次验证码：${pairing?.code}。回到 iPhone 的配对输入框填写。`,
    saving: '正在保存配对资料…', done: '配对已完成，可以开始定位。',
    failed: pairing?.message,
  };
  const notice = pairing ? stages[pairing.stage] : '暂时无法读取配对状态。';
  $('developer-status').hidden = !notice;
  if (notice) message('developer-status', notice, !pairing || pairing.stage === 'failed');
}
function renderLocation() {
  const { app, debug, wifi } = data;
  const mode = app.operation ? t('status_working_label') : t(({ real: 'status_real_title', simulating: 'status_applied_label' })[app.mode] || 'status_unknown_label');
  text('configured-phone', app.phone?.name || (app.paired ? '已有配对资料' : '尚未接入'));
  text('location-mode', mode); text('pairing-status', app.paired ? t('paired') : t('status_unpaired_label'));
  text('phone-address', debug.phone_ip || '尚未记录');
  text('last-location', app.last_location?.name || t('no_recent')); text('last-button', app.button?.message || t('no_recent'));
  if (app.operation) message('location-progress', t(app.operation.kind === 'restore' ? 'status_restoring_title' : 'status_setting_title', { label: app.operation.label }) + ' · ' + t('elapsed_sec', { n: Math.floor(app.operation.elapsed_ms / 1000) }));
  else if (app.result) message('location-progress', app.result.message, !app.result.ok);
  else text('location-progress', app.location?.name || t('status_unknown_label'));
  const disabled = !online || posting || !app.paired || !!app.operation || !!wifi.operation || app.network_busy || app.pairing_busy;
  $('replay-location').disabled = disabled || !app.last_location;
  renderEvents();
}
function renderEvents() {
  const events = data.debug.events, signature = JSON.stringify(events);
  $('clear-events').disabled = !online || posting || !events.length;
  if (signature === eventsSignature) return;
  eventsSignature = signature;
  const rows = [...events].reverse().map(event => {
    const row = node('li'); row.dataset.level = event.level;
    row.append(node('time', `${Math.floor(event.uptime / 60)}:${String(event.uptime % 60).padStart(2, '0')}`), node('span', event.message)); return row;
  });
  $('event-list').replaceChildren(...(rows.length ? rows : [node('li', t('no_recent'), 'empty-event')]));
}
async function post(path, value = {}, target = null) {
  if (posting) return false;
  posting = true; render();
  try {
    const result = await api(path, value);
    if (target) message(target, result.message || '操作已提交。');
    await refresh(true); return true;
  } catch (error) {
    if (target) message(target, error.message, true);
    toast(error.message, true); return false;
  } finally { posting = false; render(); }
}
function download(value, name) {
  const blob = value instanceof Blob ? value : new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const dateName = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });

function setupNetwork() {
  $('scan-wifi').onclick = () => post('/api/wifi/scan');
  $('wifi-form').onsubmit = async event => {
    event.preventDefault();
    const value = { ssid: $('wifi-ssid').value, password: $('wifi-password').value };
    if (!value.ssid || new TextEncoder().encode(value.ssid).length > 32 || /[\u0000-\u001f\u007f-\u009f]/u.test(value.ssid)) { message('wifi-message', 'Wi-Fi 名称需要1至32字节，不能包含控制字符。', true); return; }
    const size = new TextEncoder().encode(value.password).length;
    if ((size && (size < 8 || size > 63)) || /[\u0000-\u001f\u007f-\u009f]/u.test(value.password)) { message('wifi-message', 'Wi-Fi 密码需要8至63字节，开放网络请留空。', true); return; }
    if (await post('/api/wifi/connect', value, 'wifi-message')) $('wifi-password').value = '';
  };
  $('disconnect-wifi').onclick = () => { $('wifi-disconnect-confirm').hidden = false; $('confirm-wifi-disconnect').focus(); };
  $('cancel-wifi-disconnect').onclick = () => { $('wifi-disconnect-confirm').hidden = true; $('disconnect-wifi').focus(); };
  $('confirm-wifi-disconnect').onclick = async () => { if (await post('/api/wifi/disconnect')) $('wifi-disconnect-confirm').hidden = true; };
  $('show-hotspot-password').onchange = event => { $('hotspot-password').type = event.target.checked ? 'text' : 'password'; };
  const cancel = () => { confirmedHotspot = null; $('hotspot-confirm').hidden = true; };
  for (const id of ['hotspot-ssid', 'hotspot-password']) $(id).oninput = cancel;
  $('cancel-hotspot').onclick = () => { cancel(); $('save-hotspot').focus(); };
  $('hotspot-form').onsubmit = event => {
    event.preventDefault();
    try {
      confirmedHotspot = hotspotChange($('hotspot-ssid').value, $('hotspot-password').value);
      if (confirmedHotspot.ssid === data.wifi.ssid && !confirmedHotspot.password) { message('hotspot-message', '热点设置没有变化。'); return; }
      text('hotspot-confirm-text', data.link === 'bluetooth'
        ? `将备用热点改为“${confirmedHotspot.ssid}”。`
        : `修改后请重新连接“${confirmedHotspot.ssid}”${confirmedHotspot.password ? '，并使用新密码' : '，密码保持不变'}。`);
      $('hotspot-confirm').hidden = false; $('confirm-hotspot').focus();
    } catch (error) { message('hotspot-message', error.message, true); }
  };
  $('confirm-hotspot').onclick = async () => {
    if (posting || !confirmedHotspot) return;
    posting = true; render();
    try {
      const result = await api('/api/wifi/hotspot', confirmedHotspot);
      rememberHotspot({ ssid: result.ssid, jobId: result.job_id, bootId: data.app.boot_id });
      cancel(); $('hotspot-password').value = ''; $('show-hotspot-password').checked = false; $('hotspot-password').type = 'password';
      $('hotspot-message').hidden = true;
      await refresh(true);
    } catch (error) { message('hotspot-message', error.message, true); }
    finally { posting = false; render(); }
  };
  $('check-hotspot').onclick = () => refresh(true);
}
function renderMapFields(region) {
  const provider = mapElement(region, 'provider').value, info = providers[provider];
  const configured = !!data?.app.configured_providers?.[provider];
  mapElement(region, 'credentials').hidden = provider === 'osm'; mapElement(region, 'security-field').hidden = provider !== 'amap';
  const system = provider === 'amap' && data?.app.amap_mode === 'system';
  const personal = provider === 'amap' && data?.app.amap_mode === 'personal';
  if (region === 'domestic') {
    $('map-use-system').hidden = !(personal && data.app.system_amap_available);
    $('map-use-system').disabled = !online || posting;
  }
  mapElement(region, 'help').textContent = system
    ? '无需填写。地图初始化和搜索经系统服务转发。服务不可用时可切换到开源地图，也可填写个人凭证。'
    : providerNotes[provider];
  mapElement(region, 'key-label').textContent = info.keyLabel || 'API Key';
  mapElement(region, 'state').textContent = system ? '系统高德' : personal ? '个人高德' : configured ? '已配置' : '待配置';
  const placeholder = system ? '选填，留空使用系统高德' : configured ? '已保存，留空沿用' : '';
  mapElement(region, 'key').placeholder = placeholder || '粘贴 Key';
  mapElement(region, 'security-code').placeholder = placeholder || '粘贴同组安全密钥';
  mapElement(region, 'console').hidden = !info.console;
  if (info.console) mapElement(region, 'console').href = info.console;
}
function setupMaps() {
  $('map-use-system').onclick = async () => {
    if (!confirm('清除盒子保存的个人高德 Key 和安全密钥，改用系统高德？')) return;
    if (await post('/api/maps/config', { provider: 'amap', region: 'domestic', use_system_amap: true }, 'map-domestic-message')) {
      mapElement('domestic', 'key').value = '';
      mapElement('domestic', 'security-code').value = '';
      message('map-domestic-message', '已改用系统高德。请刷新已打开的地图页面。');
    }
  };
  for (const region of mapRegions) {
    mapElement(region, 'provider').onchange = () => {
      mapElement(region, 'key').value = ''; mapElement(region, 'security-code').value = '';
      mapElement(region, 'message').hidden = true; renderMapFields(region);
    };
    mapElement(region, 'form').onsubmit = async event => {
    event.preventDefault();
    try {
      const provider = mapElement(region, 'provider').value, target = `map-${region}-message`;
      const value = mapChange(provider, mapElement(region, 'key').value, mapElement(region, 'security-code').value, !!data?.app.configured_providers?.[provider], region);
      if (await post('/api/maps/config', value, target)) {
        mapElement(region, 'key').value = ''; mapElement(region, 'security-code').value = ''; renderMapFields(region);
        message(target, (region === 'domestic' ? '国内' : '国外') + '地图已设为' + providers[provider].label + '。');
      }
    } catch (error) { message(`map-${region}-message`, error.message, true); }
    };
  }
  setupFavoriteBackup();
}
function setupFavoriteBackup() {
  $('export-favorites').onclick = () => {
    download({ version: 2, favorites: data.app.favorites.map(storedPlace) }, `MapinBox收藏-${dateName()}.json`);
    message('backup-message', '收藏已导出。');
  };
  $('import-favorites').onclick = () => $('import-file').click();
  $('import-file').onchange = async event => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    if (file.size > 16384) { message('backup-message', '备份文件最多16KB，请选择盒子导出的 JSON 文件。', true); return; }
    let value;
    try { value = JSON.parse(await file.text()); } catch { message('backup-message', '文件不是有效的 JSON 收藏备份。', true); return; }
    await post('/api/favorites/import', value, 'backup-message');
  };
}

async function exportDeviceBackup() {
  if (deviceBackup) {
    download(deviceBackup, `MapinBox完整备份-${dateName()}.mapinboxbackup`);
    deviceBackup = null;
    message('device-backup-message', '备份文件已提交下载。');
    renderDeviceBackup();
    return;
  }
  backupPending = true;
  renderDeviceBackup();
  try {
    const { token, expires_in } = await api('/api/backup/export', {});
    const deadline = Date.now() + expires_in * 1000;
    message('device-backup-message', `请在 ${expires_in} 秒内按住盒子的 BOOT 键至少 6 秒，直到页面提示保存。`);
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 850));
      const result = await api('/api/backup/export', { token }, { binary: true });
      if (result instanceof Blob) {
        deviceBackup = result;
        message('device-backup-message', '备份已就绪，请点击保存备份文件。');
        return;
      }
    }
    throw new Error('备份确认已过期，请重新导出。');
  } catch (error) {
    message('device-backup-message', error.message, true);
  } finally {
    backupPending = false;
    renderDeviceBackup();
  }
}
function setupLocation() {
  $('clear-events').onclick = () => post('/api/events/clear');
  $('replay-location').onclick = () => post('/api/replay');
}
$('refresh-admin').onclick = () => refresh(true);
$('admin-restore').onclick = () => post('/api/restore');
$('export-diagnostics').onclick = () => {
  const { app, wifi, debug, device } = data;
  download({ version: 1, captured_at: new Date().toISOString(), preview: !!app.preview, online,
    device, app: { version: app.version, uptime: app.uptime, mode: app.mode, paired: app.paired, maps_configured: app.maps_configured, map_provider: app.map_provider, operation: app.operation, restore_queued: app.restore_queued, network_busy: app.network_busy, button: app.button, result: app.result, favorites_count: app.favorites.length, recent_count: app.recent.length },
    wifi: { ssid: wifi.ssid, address: wifi.address, channel: wifi.channel, client_count: wifi.client_count, local_only: wifi.local_only, upstream: wifi.upstream }, events: debug.events
  }, `MapinBox诊断-${dateName()}.json`);
  toast('诊断已导出，不含配对资料、地图凭证或 Wi-Fi 密码。');
};
if (staticDemo) $('export-diagnostics').hidden = true;
if (demoGuide) {
  const section = node('section', undefined, 'admin-section');
  const heading = node('h2'), hint = node('p');
  heading.dataset.i18n = 'nav_' + page;
  hint.dataset.i18n = 'demo_' + page;
  section.append(heading, hint);
  if (page === 'help') {
    $('device-backup').remove();
    $('iphone').replaceChildren(hint);
  } else {
    document.querySelector('.admin-content').replaceChildren(section);
  }
} else ({ network: setupNetwork, maps: setupMaps, location: setupLocation }[page])?.();
if (!staticDemo && page === 'help') {
  $('export-device-backup').onclick = exportDeviceBackup;
  $('bt-scan').onclick = () => { scannedBluetooth = true; return post('/api/bluetooth', { action: 'scan' }); };
  $('bt-confirm-code').onclick = () => post('/api/bluetooth', { action: 'confirm', code: Number(data.bluetooth.code) });
  $('developer-pair').onclick = () => post('/api/bluetooth/pairing');
}
for (const icon of document.querySelectorAll('[data-lucide]')) if (icons[icon.dataset.lucide]) icon.innerHTML = icons[icon.dataset.lucide];
const pagePath = path => path.replace(/\/index\.html$/, '/');
for (const option of $('admin-page-select').options) {
  option.selected = pagePath(new URL(option.value, location.href).pathname) === pagePath(location.pathname);
}
$('admin-page-select').onchange = event => location.assign(event.target.value);
for (const link of document.querySelectorAll('.admin-nav a')) if (pagePath(link.pathname) === pagePath(location.pathname)) link.setAttribute('aria-current', 'page');
document.addEventListener('visibilitychange', () => { clearTimeout(timer); if (!document.hidden) refresh(true); });
window.addEventListener('online', () => refresh(true));
if ($('lang-toggle')) $('lang-toggle').onclick = () => toggleLanguage();
onLanguageChange(() => render());
applyTranslations();
render(); refresh();
