import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
async function landing({ mobile = false, metadata, clipboard } = {}) {
  const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {
    setAttribute(key, val) { this[key] = val; },
    removeAttribute(key) { delete this[key]; },
  }]));
  const demo = {};
  const events = {};
  nodes.get('platform').value = 'macos-arm64';
  nodes.get('flash-result').hidden = true;
  nodes.get('pairing').focus = () => {};
  nodes.get('pairing').scrollIntoView = () => { nodes.get('pairing').scrolled = true; };
  const document = {
    documentElement: {}, getElementById: id => nodes.get(id), querySelector: () => ({}),
    querySelectorAll: selector => selector.includes('nav_demo') ? [demo] : [],
  };
  // A bare VM has no module loader, so the desktop installer can't reach a CDN.
  runInNewContext(script, {
    document, URL, AbortController, setTimeout, clearTimeout, requestAnimationFrame: fn => fn(),
    location: { href: 'https://example.test/MapinBox/' },
    window: { isSecureContext: true, addEventListener(name, fn) { events[name] = fn; } },
    navigator: { serial: {}, userAgent: mobile ? 'iPhone' : 'Desktop', language: 'en', clipboard },
    fetch: async () => metadata ? Response.json(metadata) : new Response('', { status: 503 }),
  });
  await tick();
  return { $: document.getElementById, demo, events };
}

const s3 = { version: '0.16.0', boards: { 'esp32-s3': { manifest: './firmware/manifest-esp32-s3.json', version: '0.15.0' } } };

test('iPhone hands setup to a computer, uses the board release version and carries language to demo', async () => {
  const { $, demo } = await landing({ mobile: true, metadata: s3 });
  assert.equal($('install-button').hidden, true);
  assert.equal($('handoff').hidden, false);
  assert.equal($('version-pill').textContent, 'v0.15.0');
  assert.equal(demo.href, './demo/?lang=en');
  $('lang-toggle').onclick();
  assert.equal(demo.href, './demo/?lang=zh');
  await $('copy-link').onclick();
  assert.equal($('setup-url').href, 'https://example.test/MapinBox/#flasher');
  assert.equal($('setup-url').hidden, false);
});

test('missing metadata, absent selected board and failed installer have separate safe fallbacks', async () => {
  for (const [metadata, reason] of [
    [null, /firmware details/],
    [{ version: '0.16.0', boards: { 'wrover-e': { manifest: './firmware/manifest-wrover-e.json', version: '0.15.0' } } }, /No image/],
    [s3, /installer/],
  ]) {
    const { $ } = await landing({ metadata });
    assert.equal($('install-button').hidden, true);
    assert.equal($('install-button').manifest, undefined);
    assert.equal($('flash-fallback').hidden, false);
    assert.match($('fallback-text').textContent, reason);
  }
});

test('installer handoff requires the actual finished state for the selected manifest', async () => {
  const { $, events } = await landing({metadata:s3});
  const dialog = {localName:'ewt-install-dialog', manifestPath:s3.boards['esp32-s3'].manifest};
  const close = () => events.closed({composedPath:() => [dialog]});
  for (const state of [undefined, 'error', 'writing']) {
    dialog._installState = state ? {state} : undefined;
    close();
    assert.equal($('flash-result').hidden, true);
    assert.ok(!$('pairing').scrolled);
  }
  dialog._installState = {state:'finished'};
  dialog.manifestPath = './firmware/manifest-wrover-e.json';
  close();
  assert.equal($('flash-result').hidden, true);
  dialog.manifestPath = s3.boards['esp32-s3'].manifest;
  close();
  assert.equal($('flash-result').hidden, false);
  assert.equal($('pairing').scrolled, true);
  $('install-button').onclick();
  assert.equal($('flash-result').hidden, true);
});

test('download stays available independently of flashing and only points at published packages', async () => {
  const pairing = ['mapinbox-pairing-macos-arm64.zip', 'mapinbox-pairing-windows-x86_64.zip'];
  const { $ } = await landing({metadata:{...s3,boards:{},pairing}});
  assert.match($('download').href, /latest\/download\/mapinbox-pairing-macos-arm64\.zip$/);
  $('platform').value = 'windows-x86_64';
  $('platform').onchange();
  assert.match($('download').href, /mapinbox-pairing-windows-x86_64\.zip$/);
  $('lang-toggle').onclick();
  assert.match($('pair-instructions').textContent, /Apple 设备/);
  $('platform').value = 'macos-x86_64';
  $('platform').onchange();
  assert.match($('download').href, /MapinBox\/releases$/);
  assert.doesNotMatch(html, /mapinbox\.py|Python|localhost:\d+|127\.0\.0\.1/);
});
