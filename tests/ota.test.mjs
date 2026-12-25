import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bootResult, checkRelease, downloadApp, installBlock, updatePanel, validRelease } from '../firmware/src/ota.mjs';
import { t } from '../firmware/src/i18n.mjs';

const root = 'https://loudylan.github.io/MapinBox/firmware/';
const ota = { device: '0123456789abcdef', board: 'esp32-s3', layout: 'dual-16m-v1', ready: true };
const app = { version: '0.16.0', boot_id: 19, paired: true, mode: 'real' };
const image = new Uint8Array(512);
image[0] = 0xe9;
image[12] = 9;
const release = {
  board: ota.board, layout: ota.layout, version: '0.17.0', size: image.length,
  sha256: createHash('sha256').update(image).digest('hex'), signature: 'ab'.repeat(64),
};

function mockNetwork(ctx, info = release) {
  const calls = [];
  ctx.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    if (url === '/api/ota/check') {
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), info);
      return Response.json({ ok: true, newer: true, version: info.version });
    }
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    if (url === root + 'ota-esp32-s3.json') return Response.json(info);
    if (url === root + 'mapinbox-esp32-s3-v0.17.0-app.bin') return new Response(image);
    throw new Error('Unexpected URL');
  });
  return calls;
}

test('rejects arbitrary paths, untrusted shapes, unstable versions and wrong board before app download', async ctx => {
  const calls = mockNetwork(ctx, { ...release, url: 'https://example.test/other.bin' });
  await assert.rejects(checkRelease({ ...ota, board: '../other' }));
  assert.deepEqual(calls, []);
  await assert.rejects(checkRelease(ota));
  assert.deepEqual(calls, [root + 'ota-esp32-s3.json']);
  for (const invalid of [
    { signature: '' }, { version: '0.17.0-rc.1' }, { version: '0.18.0+dev' }, { version: '0.17.01' },
    { version: '1.2.3/path' }, { version: '4294967296.1.0' }, { layout: 'factory' }, { board: 'wrover-e' },
    { size: 0x7b0001 }, { size: 10 }, { sha256: 'FF'.repeat(32) }, { url: 'https://example.test/app' },
  ]) assert.equal(validRelease({ ...release, ...invalid }, ota.board), false);
});

test('check is separate from the fixed application download, upload framing binds the exact app', async ctx => {
  const calls = mockNetwork(ctx);
  assert.deepEqual(await checkRelease(ota), release);
  assert.deepEqual(calls, [root + 'ota-esp32-s3.json', '/api/ota/check']);
  const body = await downloadApp(release);
  assert.equal(calls[2], root + 'mapinbox-esp32-s3-v0.17.0-app.bin');
  const bytes = new Uint8Array(await body.arrayBuffer());
  const n = new DataView(bytes.buffer).getUint16(0);
  assert.equal(body.type, 'application/octet-stream');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes.subarray(2, 2 + n))), release);
  assert.deepEqual(bytes.subarray(2 + n), image);
  await assert.rejects(downloadApp({ ...release, size: image.length + 1 }));
  await assert.rejects(downloadApp({ ...release, size: image.length - 1 }));
});

test('pending or failed restore, work in progress and previews block installation', () => {
  assert.equal(installBlock({ app, ota }), null);
  for (const block of [
    { mode: 'unknown' }, { mode: 'simulating' }, { network_busy: true }, { pairing_busy: true },
    { preview: true }, { restore_queued: true }, { operation: { kind: 'restore' } },
  ]) assert.ok(installBlock({ app: { ...app, ...block }, ota }));
  assert.ok(installBlock({ app, ota, bluetooth: { state: 'confirming' } }));
  assert.ok(installBlock({ app, ota, wifi: { operation: { kind: 'connect' } } }));
  assert.ok(installBlock({ app, ota: { ...ota, ready: false } }));
});

test('success requires a confirmed boot on the expected board and version', () => {
  const pending = { device: ota.device, board: ota.board, version: release.version, boot: app.boot_id };
  const updated = { ...app, boot_id: 20, version: release.version };
  assert.equal(bootResult(pending, { app, ota }), null);
  assert.equal(bootResult(pending, { app: updated, ota: { ...ota, ready: false } }), null);
  assert.equal(bootResult(pending, { app: updated, ota: { ...ota, board: 'wrover-e' } }), null);
  assert.equal(bootResult(pending, { app: updated, ota: { ...ota, device: 'fedcba9876543210' } }), null);
  assert.equal(bootResult(pending, { app: updated, ota: { ...ota, device: undefined } }), null);
  assert.equal(bootResult({ ...pending, device: undefined }, { app: updated, ota }), null);
  assert.equal(bootResult(pending, { app: { ...app, boot_id: 20 }, ota }), 'ota_rollback');
  assert.equal(bootResult(pending, { app: updated, ota }), 'ota_success');
});

test('static demo never contacts the release service or starts an upload', async ctx => {
  const calls = mockNetwork(ctx);
  const elements = {}, $ = id => elements[id] ??= { dataset: {} };
  const panel = updatePanel({ $, demo: true, redraw() {}, refresh() {} });
  panel.render({ app, ota }, true, false);
  assert.equal($('ota-check').hidden, true);
  await $('ota-check').onclick();
  await $('ota-download').onclick();
  await $('ota-install').onclick();
  assert.deepEqual(calls, []);
});

test('no upload until explicit confirmation after restore, accepted responses wait for reboot', async ctx => {
  const calls = mockNetwork(ctx);
  const elements = {}, $ = id => elements[id] ??= { dataset: {} };
  let data = { app: { ...app, mode: 'simulating' }, ota };
  const redraw = () => panel.render(data, true, false);
  const panel = updatePanel({ $, demo: false, redraw, refresh: redraw });
  const oldXHR = globalThis.XMLHttpRequest;
  ctx.after(() => { if (oldXHR) globalThis.XMLHttpRequest = oldXHR; else delete globalThis.XMLHttpRequest; });
  globalThis.XMLHttpRequest = class {
    upload = {}; headers = {};
    open(method, path) { assert.equal(method, 'POST'); calls.push(path); }
    setRequestHeader(name, value) { this.headers[name] = value; }
    send(body) {
      assert.equal(this.headers['X-MapinBox-Install'], release.version);
      assert.equal(this.headers['X-MapinBox-Boot'], String(app.boot_id));
      assert.equal(this.headers['X-MapinBox-Device'], ota.device);
      assert.ok(body instanceof Blob);
      this.status = 202;
      this.onload();
    }
  };
  redraw();
  await $('ota-check').onclick();
  await $('ota-download').onclick();
  assert.equal($('ota-confirm').hidden, false);
  assert.equal($('ota-install').disabled, true);
  await $('ota-install').onclick();
  assert.equal(calls.length, 3);
  data = { app, ota };
  redraw();
  assert.equal($('ota-install').disabled, false);
  assert.equal(calls.length, 3);
  await $('ota-install').onclick();
  assert.equal(calls[3], '/api/ota/install');
  assert.equal(panel.restarting, true);
  assert.equal($('ota-message').dataset.success, 'false');
  data = { app: { ...app, version: release.version, boot_id: 21 }, ota: { ...ota, ready: false } };
  redraw();
  assert.equal(panel.restarting, true);
  data.ota.ready = true;
  redraw();
  assert.equal($('ota-message').textContent, t('ota_success', { current: release.version }));
  assert.equal($('ota-message').dataset.success, 'true');
});

test('switching to another same-model device or restarting clears an unconfirmed download', async ctx => {
  const calls = mockNetwork(ctx);
  const elements = {}, $ = id => elements[id] ??= { dataset: {} };
  let data;
  const redraw = () => panel.render(data, true, false);
  const panel = updatePanel({ $, demo: false, redraw, refresh: redraw });
  for (const changed of [{ app, ota: { ...ota, device: 'fedcba9876543210' } }, { app: { ...app, boot_id: 20 }, ota }]) {
    data = { app, ota };
    redraw();
    await $('ota-check').onclick();
    await $('ota-download').onclick();
    assert.equal($('ota-confirm').hidden, false);
    data = changed;
    redraw();
    assert.equal($('ota-confirm').hidden, true);
    await $('ota-install').onclick();
    assert.equal(panel.restarting, false);
    assert.equal(calls.includes('/api/ota/install'), false);
  }
});
