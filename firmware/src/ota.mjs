import { api } from './api.mjs';
import { t } from './i18n.mjs';

const ROOT = 'https://loudylan.github.io/MapinBox/firmware/';
const LAYOUT = 'dual-16m-v1';
const BOARDS = ['esp32-s3', 'wrover-e'];
const SLOT_SIZE = 0x7b0000;
const stable = value => typeof value === 'string' && /^(0|[1-9]\d{0,9})(\.(0|[1-9]\d{0,9})){2}$/.test(value)
  && value.split('.').every(part => Number(part) <= 0xffffffff);
const validDevice = value => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
const validBoot = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const supported = ota => ota?.ready === true && ota.layout === LAYOUT && BOARDS.includes(ota.board) && validDevice(ota.device);
const sameTarget = (target, { app, ota }) => target && target.board === ota?.board
  && target.device === ota.device && target.boot === app.boot_id;

export function validRelease(info, board) {
  return BOARDS.includes(board) && info?.board === board && info.layout === LAYOUT && stable(info.version)
    && Object.keys(info).sort().join(',') === 'board,layout,sha256,signature,size,version'
    && Number.isInteger(info.size) && info.size >= 112 && info.size <= SLOT_SIZE
    && typeof info.sha256 === 'string' && /^[0-9a-f]{64}$/.test(info.sha256)
    && typeof info.signature === 'string' && /^[0-9a-f]{128}$/.test(info.signature);
}

export function installBlock({ app, wifi, bluetooth, ota }) {
  if (app.preview || !supported(ota)) return 'ota_unavailable';
  if (app.operation || app.restore_queued || app.network_busy || app.pairing_busy || wifi?.operation ||
      ['starting', 'scanning', 'connecting', 'confirming', 'button_pairing'].includes(bluetooth?.state)) return 'ota_busy';
  if (app.mode === 'simulating' || (app.paired && app.mode !== 'real')) return 'ota_restore';
  return null;
}

export function bootResult(pending, { app, ota }) {
  if (!supported(ota) || ota.board !== pending.board || ota.device !== pending.device
      || !validBoot(pending.boot) || !validBoot(app.boot_id)
      || app.boot_id === pending.boot || app.preview) return null;
  return app.version === pending.version ? 'ota_success' : 'ota_rollback';
}

async function download(name, limit, timeout, progress) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(ROOT + name, {
      redirect: 'error', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
    });
    if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > limit) throw new Error();
    const reader = response.body.getReader(), bytes = new Uint8Array(limit);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, offset);
      if (offset + value.length > limit) throw new Error();
      bytes.set(value, offset);
      offset += value.length;
      progress?.(Math.floor(100 * offset / limit));
    }
  } finally { controller.abort(); clearTimeout(timer); }
}

export async function checkRelease(ota) {
  if (!supported(ota)) throw new Error();
  const info = JSON.parse(new TextDecoder().decode(await download('ota-' + ota.board + '.json', 512, 15000)));
  if (!validRelease(info, ota.board)) throw new Error();
  // Local HTTP on Safari does not always expose WebCrypto. Verify on the box
  // before offering a download and recheck the signature on the install route.
  const checked = await api('/api/ota/check', info);
  if (checked.ok !== true || checked.version !== info.version || typeof checked.newer !== 'boolean') throw new Error();
  return checked.newer ? info : null;
}

export async function downloadApp(info, progress) {
  if (!validRelease(info, info?.board)) throw new Error();
  const bytes = await download('mapinbox-' + info.board + '-v' + info.version + '-app.bin', info.size, 120000, progress);
  if (bytes.length !== info.size || bytes[0] !== 0xe9 || bytes[12] !== (info.board === 'esp32-s3' ? 9 : 0) || bytes[13] !== 0) throw new Error();
  if (globalThis.crypto?.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== info.sha256) throw new Error();
  }
  const metadata = new TextEncoder().encode(JSON.stringify(info));
  const length = new Uint8Array([metadata.length >> 8, metadata.length & 255]);
  return new Blob([length, metadata, bytes], { type: 'application/octet-stream' });
}

function upload(target, body, progress) {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/ota/install');
    xhr.timeout = 250000;
    xhr.setRequestHeader('X-MapinBox-Install', target.version);
    xhr.setRequestHeader('X-MapinBox-Boot', String(target.boot));
    xhr.setRequestHeader('X-MapinBox-Device', target.device);
    xhr.setRequestHeader('Content-Type', body.type);
    xhr.upload.onprogress = event => progress(Math.floor(100 * event.loaded / body.size));
    xhr.onload = () => resolve(xhr.status === 202);
    // A reboot can close the connection before the response reaches Safari.
    // Only a subsequent status response can establish the result.
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => resolve(null);
    xhr.send(body);
  });
}

export function updatePanel({ $, demo, redraw, refresh }) {
  const storage = 'mapinbox.ota.pending.v1';
  let status, online, locked, info, body, pending, checked, percent;
  let phase = 'ota_intro';
  const remember = value => {
    pending = value;
    try { if (value) sessionStorage.setItem(storage, JSON.stringify(value)); else sessionStorage.removeItem(storage); } catch {}
  };
  if (!demo) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storage));
      if (stable(saved?.version) && BOARDS.includes(saved.board) && validBoot(saved.boot)
          && validDevice(saved.device) && Number.isFinite(saved.until)) {
        pending = saved;
        phase = 'ota_wait';
      }
    } catch {}
  }
  const clear = message => { phase = message; info = body = checked = null; remember(null); };
  const busy = () => ['ota_checking', 'ota_downloading', 'ota_uploading', 'ota_wait'].includes(phase);
  const progress = value => { percent = value; redraw(); };
  const allowed = () => !demo && online && !locked && !status?.app.preview && supported(status?.ota) && validBoot(status.app.boot_id);

  $('ota-check').onclick = async () => {
    if (!allowed() || busy()) return;
    clear('ota_checking');
    checked = { board: status.ota.board, device: status.ota.device, boot: status.app.boot_id };
    redraw();
    try {
      info = await checkRelease(status.ota);
      phase = info ? 'ota_available' : 'ota_current';
    } catch { clear('ota_check_failed'); }
    redraw();
  };
  $('ota-download').onclick = async () => {
    if (!allowed() || !info || busy() || !sameTarget(checked, status)) return;
    phase = 'ota_downloading';
    progress(0);
    try {
      body = await downloadApp(info, progress);
      phase = 'ota_downloaded';
    } catch { clear('ota_download_failed'); }
    redraw();
  };
  $('ota-cancel').onclick = () => { if (!busy()) { clear('ota_intro'); redraw(); } };
  $('ota-install').onclick = async () => {
    if (!allowed() || !body || busy() || installBlock(status) || !sameTarget(checked, status)) return;
    const target = { ...checked, version: info.version };
    phase = 'ota_uploading';
    progress(0);
    remember({ ...target, until: Date.now() + 370000 });
    const accepted = await upload(target, body, progress).catch(() => false);
    if (accepted === false) clear('ota_rejected');
    else {
      remember({ ...target, until: Date.now() + 120000 });
      body = null;
      phase = 'ota_wait';
    }
    redraw();
    refresh(true);
  };

  return {
    get sending() { return phase === 'ota_uploading'; },
    get restarting() { return phase === 'ota_wait'; },
    render(data, connected, posting) {
      status = data; online = connected; locked = posting;
      const preview = demo || data.app.preview;
      if (phase === 'ota_wait') {
        const result = online && bootResult(pending, data);
        if (result) clear(result);
        else if (Date.now() > pending.until) clear('ota_unknown');
      } else if (!busy() && checked && !sameTarget(checked, data)) clear('ota_intro');
      const details = { v: info?.version, size: (info?.size / 1048576).toFixed(1), percent, current: data.app.version };
      const message = preview ? 'ota_demo' : !supported(data.ota) && phase !== 'ota_wait' ? 'ota_unavailable' : phase;
      $('ota-message').textContent = t(message, details);
      $('ota-message').dataset.error = String(['ota_check_failed', 'ota_download_failed', 'ota_rejected', 'ota_unknown', 'ota_rollback'].includes(message));
      $('ota-message').dataset.success = String(['ota_current', 'ota_success'].includes(message));
      $('ota-check').hidden = preview || !supported(data.ota) || busy() || !!body;
      $('ota-check').disabled = !allowed() || busy();
      $('ota-download').hidden = phase !== 'ota_available';
      $('ota-download').disabled = !allowed() || busy();
      $('ota-confirm').hidden = phase !== 'ota_downloaded';
      const block = installBlock(data);
      $('ota-advice').textContent = t(block || 'ota_confirm', details);
      $('ota-install').disabled = !allowed() || !!block || busy();
      $('ota-cancel').disabled = busy();
    },
  };
}
