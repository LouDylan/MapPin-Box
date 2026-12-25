import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { t as translate } from '../firmware/src/i18n.mjs';

const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const london = { name: 'Big Ben', latitude: 51.5007, longitude: -0.1246 };
const tokyo = { name: 'Shibuya', address: 'Tokyo, Japan', latitude: 35.6595, longitude: 139.7004 };

test('saved rows preview only, one confirmation posts once, restore stays available during set', async t => {
  const element = () => ({
    children: [], value: '', dataset: {}, classList: { toggle() {} },
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, querySelectorAll: () => [],
    append(...values) { this.children.push(...values); },
    replaceChildren(...values) { this.children = values; },
    click() { if (!this.disabled) return this.onclick(); },
  });
  const nodes = new Map([...source('firmware/src/portal.html').matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, element()]));
  const $ = id => nodes.get(id);
  const events = {}, posts = [];
  const status = { paired: true, mode: 'simulating', location: london, favorites: [london, tokyo], recent: [tokyo] };
  const globals = {
    document: { ...element(), createElement: element, getElementById: $, documentElement: element() },
    window: { addEventListener: (name, handler) => { events[name] = handler; } },
    matchMedia: () => ({ matches: false }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = globalThis[name];
    globalThis[name] = value;
    t.after(() => { globalThis[name] = previous; });
  }
  t.mock.method(globalThis, 'setInterval', () => 0);
  t.mock.method(globalThis, 'setTimeout', () => 0);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === '/api/status') return Response.json(status);
    if (url === '/api/maps/config') return Response.json({ provider: 'amap' });
    assert.ok(['/api/set', '/api/restore'].includes(url));
    posts.push([url, JSON.parse(init.body)]);
    if (url === '/api/set') status.operation = { kind: 'set', label: tokyo.name, elapsed_ms: 0 };
    else status.restore_queued = true;
    return Response.json({ ok: true }, { status: 202 });
  });
  await import('../firmware/src/portal.js');
  await tick();
  const favorite = i => $('favorites-list').children[i].children[0];
  await favorite(1).click();
  assert.equal($('selected-name').textContent, tokyo.name);
  assert.equal($('selected-address').textContent, tokyo.address);
  assert.equal($('selection-label').textContent, translate('selection_pending'));
  assert.equal($('current-title').textContent, london.name);
  await favorite(0).click();
  assert.equal($('place-detail').dataset.applied, 'true');
  $('recent-tab').click();
  await $('recent-list').children[0].children[0].click();
  assert.equal($('place-detail').dataset.applied, 'false');
  assert.deepEqual(posts, []);
  $('apply-selection').click();
  $('apply-selection').click();
  await tick();
  assert.deepEqual(posts, [['/api/set', tokyo]]);
  assert.equal($('favorites-list').children[0].className, 'place-card');
  await $('restore').click();
  assert.equal(posts.length, 2);
  assert.equal(posts[1][0], '/api/restore');
  assert.equal($('restore').disabled, true);
  Object.assign(status, { paired: false, pairing_busy: true, operation: null, restore_queued: false });
  await events.online();
  assert.equal($('current-title').textContent, translate('status_pairing_title'));
  assert.equal($('offline-banner').hidden, true);
  assert.equal($('position-card').hidden, false);
  assert.equal($('apply-selection').disabled, true);
  assert.equal($('restore').disabled, true);
  status.pairing_busy = false;
  await events.online();
  assert.match($('offline-text').textContent, /USB/);
  assert.equal($('offline-banner').hidden, false);
  const ref = { name: 'Crossing', query: 'Crossing', source: 'google', google_place_id: 'ChIJ_Shibuya' };
  Object.assign(status, { paired: true, favorites: [ref], location: { ...ref, name: 'Shibuya', query: 'Shibuya' } });
  await events.online();
  assert.equal($('favorites-list').children[0].className, 'place-card active');
  assert.equal($('map-recenter').disabled, true);
  $('offline-toggle').click();
  assert.equal(favorite(0).disabled, true);
  assert.equal(posts.length, 2);
});

function demoFixture() {
  const store = () => {
    const values = new Map();
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  };
  const sessionStorage = store(), localStorage = store();
  let now = 1_000_000;
  function open(path, lang = 'zh-CN') {
    const window = { location: new URL('https://example.test/MapinBox/demo/' + path), fetch: () => assert.fail('external fetch') };
    const document = { documentElement: { lang, dataset: {} } };
    runInNewContext(source('site/demo-bridge.js'), {
      URL, Response, structuredClone, Date: { now: () => now }, performance, window, document, sessionStorage, localStorage,
    });
    assert.equal(document.documentElement.dataset.staticDemo, 'true');
    const request = async (route, body) => {
      const response = await window.fetch('/api/' + route, body && { method: 'POST', body: JSON.stringify(body) });
      return { status: response.status, ...await response.json() };
    };
    request.setLanguage = value => { document.documentElement.lang = value; };
    return request;
  }
  return { open, sessionStorage, advance: ms => { now += ms; } };
}

test('static demo queues restore, rejects a conflicting set and keeps state across settings and Safari back', async () => {
  const { open, advance } = demoFixture();
  const home = open('');
  await home('set', tokyo);
  assert.equal((await home('set', london)).status, 409);
  const settings = open('admin/index.html');
  assert.equal((await settings('restore', {})).queued, true);
  assert.equal((await settings('admin/status')).app.restore_queued, true);
  advance(950);
  const during = await home('status');
  assert.equal(during.operation.kind, 'restore');
  assert.equal(during.location.name, tokyo.name);
  advance(950);
  const back = open('');
  const restored = await back('status');
  assert.equal(restored.operation, null);
  assert.equal(restored.mode, 'real');
  assert.equal(restored.location, null);
  assert.match(restored.result.message, /演示已恢复/);
  assert.equal(restored.recent[0].name, tokyo.name);
  await back('history/clear', {});
  assert.deepEqual((await open('')('status')).recent, []);
});

test('static demo retains favorites and finishes a set while navigating away', async () => {
  const { open, advance } = demoFixture();
  const home = open('', 'en');
  await home('favorites', tokyo);
  await home('set', tokyo);
  advance(1800);
  const { app } = await open('admin/location.html', 'en')('admin/status');
  assert.equal(app.location.name, tokyo.name);
  assert.equal(app.favorites.at(-1).name, tokyo.name);
  assert.match(app.result.message, /Demo set to Shibuya/);
});

test('demo formats completed operations and activity in the current language after the head script ran', async () => {
  const { open, advance, sessionStorage } = demoFixture();
  await open('', 'en')('set', tokyo);
  advance(950);
  // The bridge runs in the head of a zh-CN shell, before translation modules.
  const settings = open('admin/location.html');
  settings.setLanguage('en');
  const first = await settings('admin/status');
  assert.match(first.app.result.message, /Demo set to Shibuya/);
  assert.equal(first.debug.events.at(-1).message, first.app.result.message);
  assert.equal(JSON.parse(sessionStorage.getItem('mapinbox_demo_session_v1')).result.message, undefined);
  settings.setLanguage('zh-CN');
  const switched = await settings('admin/status');
  assert.match(switched.app.result.message, /演示已定位到“Shibuya”/);
  assert.equal(switched.debug.events.at(-1).message, switched.app.result.message);
  await settings('restore', {});
  settings.setLanguage('en');
  assert.equal((await settings('status')).operation.label, 'Real location');
  advance(950);
  const next = open('admin/location.html');
  next.setLanguage('en');
  const restored = await next('admin/status');
  assert.match(restored.app.result.message, /Demo restored/);
  assert.equal(restored.debug.events.at(-1).message, restored.app.result.message);
  next.setLanguage('zh-CN');
  assert.match((await next('status')).result.message, /演示已恢复/);
});

test('a demo session saved before per-request translation keeps the outcome, not the old wording', async () => {
  const { open, sessionStorage } = demoFixture();
  const key = 'mapinbox_demo_session_v1';
  open('');
  const saved = JSON.parse(sessionStorage.getItem(key));
  saved.result = { id: 7, ok: true, message: '演示已定位', detail: null };
  sessionStorage.setItem(key, JSON.stringify(saved));
  let status = await open('', 'en')('status');
  assert.equal(status.result.id, 7);
  assert.match(status.result.message, /Demo set to Big Ben/);
  Object.assign(saved, { mode: 'real', location: null });
  sessionStorage.setItem(key, JSON.stringify(saved));
  status = await open('', 'en')('status');
  assert.match(status.result.message, /Demo restored/);
});
