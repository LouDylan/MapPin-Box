import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { createPlacePicker } from '../firmware/src/place-picker.mjs';
import { resetMapService } from '../firmware/src/map-service.mjs';
import { t as translate, getLanguage, setLanguage } from '../firmware/src/i18n.mjs';

const html = readFileSync(new URL('../firmware/src/portal.html', import.meta.url), 'utf8');

function fixture(t, fetchConfig = () => Response.json({ provider: 'amap' }), remote) {
  const oldDocument = globalThis.document, oldMedia = globalThis.matchMedia;
  const nodes = new Map();
  for (const [, id] of html.matchAll(/ id="([^"]+)"/g)) {
    nodes.set(id, {
      value: '', dataset: {}, classList: { toggle() {} },
      setAttribute() {}, removeAttribute() {}, addEventListener() {}, replaceChildren() {},
      querySelectorAll: () => [], focus() {},
      click() { if (!this.disabled) this.onclick(); },
    });
  }
  const $ = id => nodes.get(id);
  const examples = [...html.matchAll(/data-example="([^"]+)" data-i18n="([^"]+)"/g)]
    .map(([, example, key]) => ({ dataset: { example }, textContent: translate(key) }));
  $('offline-panel').querySelectorAll = () => examples;
  globalThis.document = { getElementById: $, querySelectorAll: () => [] };
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => {
    resetMapService();
    globalThis.document = oldDocument;
    globalThis.matchMedia = oldMedia;
  });
  const requests = [], actions = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    if (url === 'https://worker.example.test/config' && remote) return remote();
    if (url !== '/api/maps/config') throw Error('Unexpected internet request');
    return fetchConfig();
  });
  const state = { online: true, paired: true, provider: 'amap', favorites: [] };
  const update = values => { Object.assign(state, values); picker.update({ ...state }); };
  const picker = createPlacePicker({
    onApply: point => actions.push(['set', point]),
    onSave: point => actions.push(['save', point]),
    onSwitchProvider: name => actions.push(['switch', name]),
    onOfflineChange: offline => update({ offline }),
  });
  update({});
  return { $, picker, actions, requests, update, examples };
}

test('offline previews bypass a pending map load and ignore late config without switching regions', async t => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const { $, picker, examples, actions, requests } = fixture(t, () => waiting);
  $('offline-toggle').click();
  assert.equal($('offline-panel').hidden, false);
  assert.equal($('map-frame').hidden, true);
  assert.equal(picker.selected(), null);
  assert.equal(examples.length, 4);
  for (const button of examples) {
    button.onclick();
    assert.equal(picker.selected().name, button.textContent);
    assert.equal($('selected-name').textContent, button.textContent);
    assert.equal($('selected-address').hidden, true);
  }
  const selected = picker.selected();
  release(Response.json({ provider: 'amap', amap_origin: 'https://worker.example.test' }));
  await tick();
  await picker.reloadService();
  assert.equal(picker.selected(), selected);
  assert.deepEqual(requests, ['/api/maps/config']);
  assert.deepEqual(actions, []);
});

test('named examples require separate save and apply actions and respect device readiness', async t => {
  const { $, picker, actions, examples, update } = fixture(t);
  await tick();
  assert.equal($('map-warning').hidden, false);
  assert.ok($('map-warning-text').textContent.includes(translate('map_offline_hint')));
  $('map-offline').click();
  examples.find(button => button.dataset.example === 'hongqiao').onclick();
  assert.equal($('place-detail').hidden, false);
  const point = picker.selected();
  assert.deepEqual(point, { name: translate('example_hongqiao'), latitude: 31.1961169, longitude: 121.3161097, source: 'manual' });
  for (const blocked of [{ paired: false }, { busy: true }, { online: false }]) {
    update({ paired: true, online: true, busy: false, ...blocked });
    $('apply-selection').click();
  }
  assert.deepEqual(actions, []);
  update({ online: true });
  $('save-selection').click();
  $('apply-selection').click();
  assert.deepEqual(actions, [['save', point], ['set', point]]);
});

test('offline saved-place previews ignore Google references and exit to the same provider', async t => {
  const { $, picker, requests, actions } = fixture(t);
  $('offline-toggle').click();
  picker.select({ name: 'Google', source: 'google', google_place_id: 'ref', query: 'test' });
  assert.equal(picker.selected(), null);
  const saved = { name: 'Saved', address: 'Tokyo, Japan', latitude: 35, longitude: 139 };
  picker.select(saved);
  assert.deepEqual(picker.selected(), saved);
  assert.equal($('selected-address').textContent, saved.address);
  assert.deepEqual(requests, ['/api/maps/config']);
  $('offline-toggle').click();
  await tick();
  assert.equal(picker.selected(), null);
  assert.equal($('map-frame').hidden, false);
  assert.deepEqual(requests, ['/api/maps/config', '/api/maps/config']);
  assert.deepEqual(actions, []);
});


test('portal and location diagnostics do not ask people for numeric locations', () => {
  const admin = readFileSync(new URL('../firmware/src/admin/location.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html + admin, /manual-coordinates|coordinate-input|latitude|longitude|WGS84|经度|纬度|坐标/i);
  assert.doesNotMatch(admin, /<input/);
  assert.match(admin, /replay-location/);
});

test('only a live same-ID Google preview can display a filled selection pin without a device point', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const { $, picker, actions, update } = fixture(t);
  await tick();
  const location = Object.freeze({ name: 'Crossing', source: 'google', google_place_id: 'ChIJ_Shibuya', query: 'Crossing' });
  const preview = { ...location, name: 'Shibuya Crossing', latitude: 35.6595, longitude: 139.7004, expiresAt: now + 1000 };
  update({ provider: 'google', mode: 'simulating', location, favorites: [location] });
  picker.select({ ...preview, google_place_id: 'Other' });
  assert.equal($('place-detail').dataset.applied, 'false');
  picker.select(preview);
  assert.equal($('map-frame').dataset.applied, 'preview');
  assert.equal($('selection-label').textContent, translate('status_applied_label'));
  assert.equal($('save-selection').disabled, true);
  update({ operation: { kind: 'set' }, busy: true });
  assert.equal($('map-frame').dataset.applied, 'false');
  update({ operation: null, busy: false });
  assert.equal($('map-frame').dataset.applied, 'preview');
  // A suspended Safari timer must not extend the useful lifetime of a preview.
  now += 1001;
  $('apply-selection').click();
  assert.equal(picker.selected(), null);
  assert.equal($('map-frame').dataset.applied, 'false');
  assert.deepEqual(actions, []);
  assert.equal(location.latitude, undefined);
  for (const change of [{ switchingMap: true }, { operation: { kind: 'restore' } }, { mode: 'real', location: null }]) {
    update({ mode: 'simulating', location, switchingMap: false, operation: null });
    picker.select({ ...preview, expiresAt: now + 1000 });
    update(change);
    assert.equal(picker.selected(), null);
    assert.equal($('place-detail').hidden, true);
  }
});

test('a shared AMap warning keeps its cause in both languages and retry clears the failure without changing the provider', async t => {
  const previous = globalThis.window, language = getLanguage();
  const local = () => Response.json({provider:'amap', amap_origin:'https://worker.example.test'});
  let count = 0;
  const { $, actions, update } = fixture(t, local, () => ++count === 1
    ? new Response(null, {status:429}) : Response.json({key:'k'.repeat(32)}));
  globalThis.window = {AMapLoader:{load:async () => ({
    Map:class { on(name, fn) { if (name === 'complete') queueMicrotask(fn); } }, PlaceSearch:class {},
  })}};
  t.after(() => { globalThis.window = previous; setLanguage(language); });
  await tick();
  for (const lang of ['zh-CN', 'en']) {
    setLanguage(lang);
    update({});
    assert.equal($('map-warning-text').textContent, translate('amap_auth_limit') + ' ' + translate('map_offline_hint'));
    assert.equal($('map-alternative').textContent, translate('use_osm'));
    assert.equal($('map-retry').hidden, false);
  }
  $('map-retry').click();
  await tick();
  assert.equal(count, 2);
  assert.equal($('map-warning').hidden, true);
  assert.equal($('map-warning-text').textContent, '');
  assert.equal($('place-map').dataset.state, 'ready');
  assert.deepEqual(actions, []);
});
