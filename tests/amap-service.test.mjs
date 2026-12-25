import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { t as translate } from '../firmware/src/i18n.mjs';

const origin = 'https://worker.example.test', key = 'k'.repeat(32);
const primary = 'https://mapinbox.zapbird.com', backup = 'https://mapinbox.zapbird.workers.dev';
const official = [primary, backup];
const system = { provider: 'amap', amap_origin: origin };
const personal = { provider: 'amap', key: 'p'.repeat(32), security_code: 's'.repeat(32) };

function browser(t, local, remote = () => Response.json({ key }), allowed = [origin]) {
  const previous = globalThis.window, requests = [], loads = [];
  globalThis.window = { AMapLoader: { load: async options => {
    loads.push([options, window._AMapSecurityConfig]);
    return { Map: class {}, PlaceSearch: class {} };
  } } };
  t.after(() => { globalThis.window = previous; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push([url, options]);
    if (url === '/api/maps/config') return Response.json(local());
    assert.ok(allowed.some(host => url === host + '/config'));
    return remote(url);
  });
  return { requests, loads };
}

test('system AMap sets serviceHost before loading the SDK, with one public key request', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?system');
  const { requests, loads } = browser(t, () => system);
  await Promise.all([loadMapService(), loadMapService()]);
  assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config', origin + '/config']);
  assert.equal(requests[1][1].credentials, 'omit');
  assert.equal(requests[1][1].redirect, 'error');
  assert.equal(requests[1][1].cache, 'no-store');
  assert.deepEqual(loads, [[{ key, version: '2.0', plugins: ['AMap.PlaceSearch'] }, { serviceHost: origin + '/_AMapService' }]]);
});

test('a personal key always bypasses the Worker, even with a stale origin in the response', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?personal');
  const { requests, loads } = browser(t, () => ({ ...personal, amap_origin: backup }));
  await loadMapService();
  assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config']);
  assert.deepEqual(loads[0][1], { securityJsCode: personal.security_code });
  assert.equal(loads[0][0].key, personal.key);
});

for (const configured of official) {
  test('official origin ' + configured + ' starts with the custom domain and preserves board settings', async t => {
    const { loadMapService, readMapConfig } = await import('../firmware/src/map-service.mjs?official-' + official.indexOf(configured));
    const local = { ...system, amap_origin: configured };
    const { requests, loads } = browser(t, () => local, undefined, official);
    const service = await loadMapService();
    assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config', primary + '/config']);
    assert.deepEqual(service.config, { ...system, amap_origin: primary });
    assert.deepEqual(await readMapConfig(), local);
    assert.deepEqual(loads[0][1], { serviceHost: primary + '/_AMapService' });
  });
}

test('network failover binds the responding origin and key together and prefers that identity on return', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?official-fallback');
  let failed = primary, currentKey = key;
  const { requests, loads } = browser(t, () => ({ ...system, amap_origin: primary }), url => {
    if (url === failed + '/config') throw TypeError('unreachable');
    return Response.json({ key: currentKey });
  }, official);
  const urls = () => requests.filter(([url]) => url !== '/api/maps/config').map(([url]) => url);
  const service = await loadMapService();
  assert.deepEqual(service.config, { ...system, amap_origin: backup });
  assert.deepEqual(urls(), [primary + '/config', backup + '/config']);
  failed = null;
  resetMapService();
  await loadMapService();
  assert.deepEqual(urls(), [primary + '/config', backup + '/config', backup + '/config']);
  const bound = { serviceHost: backup + '/_AMapService' };
  assert.deepEqual(loads.map(([options, security]) => [options.key, security]), [[key, bound], [key, bound]]);
  failed = backup;
  resetMapService();
  const reload = error => error.action === 'reload' && error.messageKey === 'amap_config_changed';
  await assert.rejects(loadMapService(), reload);
  assert.deepEqual(urls().slice(-2), [backup + '/config', primary + '/config']);
  failed = null;
  currentKey = 'z'.repeat(32);
  await assert.rejects(loadMapService(), reload);
  assert.equal(loads.length, 2);
  assert.deepEqual(window._AMapSecurityConfig, bound);
});

test('an expired official request cannot fail over while offline and retry gets a fresh two-request budget', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?official-offline');
  let reject, count = 0;
  const { requests, loads } = browser(t, () => ({ ...system, amap_origin: backup }), () => {
    if (++count === 1) return new Promise((_, fail) => { reject = fail; });
    if (count <= 3) throw TypeError('offline');
    return Response.json({ key });
  }, official);
  const stale = loadMapService();
  await tick();
  resetMapService();
  reject(TypeError('offline'));
  await assert.rejects(stale);
  assert.equal(count, 1);
  await assert.rejects(loadMapService(), error => error.messageKey === 'amap_auth_network');
  assert.equal(count, 3);
  assert.equal((await loadMapService()).config.amap_origin, primary);
  assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config', primary + '/config',
    '/api/maps/config', primary + '/config', backup + '/config', primary + '/config']);
  assert.equal(loads.length, 1);
});

test('only the exact official origins allow a second host', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?custom-origin');
  let configured;
  const { requests } = browser(t, () => ({ ...system, amap_origin: configured }), () => {
    throw TypeError('unreachable');
  }, [origin, primary + '.example.test', backup + '.example.test', ...official]);
  for (configured of [origin, primary + '.example.test', backup + '.example.test', backup.toUpperCase()]) {
    requests.length = 0;
    resetMapService();
    await assert.rejects(loadMapService(), error => error.messageKey === 'amap_auth_network');
    const only = configured.toLowerCase() + '/config';
    assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config', only, only]);
  }
});

test('official authorization errors and bad responses never trigger failover', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?official-errors');
  let reply;
  const { requests, loads } = browser(t, () => ({ ...system, amap_origin: backup }), () => reply, official);
  for (reply of [new Response(null, { status: 403 }), new Response(null, { status: 429 }),
    new Response(null, { status: 503 }), new Response('invalid'), Response.json({ key: 'bad' })]) {
    requests.length = 0;
    await assert.rejects(loadMapService(), error => error.action === 'openMap');
    assert.deepEqual(requests.filter(([url]) => url !== '/api/maps/config').map(([url]) => url), [primary + '/config']);
  }
  assert.equal(loads.length, 0);
});

test('a timed-out official response cannot replace the fallback key or serviceHost', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?official-timeout');
  let finish, expire;
  const original = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    if (ms === 6000) expire = fn;
    return original(fn, ms);
  });
  const { requests, loads } = browser(t, () => ({ ...system, amap_origin: primary }), url => {
    if (url === primary + '/config') return new Promise(resolve => { finish = resolve; });
    return Response.json({ key });
  }, official);
  const service = loadMapService();
  await tick();
  expire();
  await service;
  finish(Response.json({ key: 'z'.repeat(32) }));
  await tick();
  assert.deepEqual(requests.map(([url]) => url), ['/api/maps/config', primary + '/config', backup + '/config']);
  assert.equal(requests[1][1].signal.aborted, true);
  assert.equal(loads.length, 1);
  assert.equal(loads[0][0].key, key);
  assert.deepEqual(window._AMapSecurityConfig, { serviceHost: backup + '/_AMapService' });
});

test('changing key, security code or mode never reuses a live AMap SDK', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?change');
  let value = personal;
  const { loads } = browser(t, () => value);
  await loadMapService();
  for (value of [{ ...personal, key }, { ...personal, security_code: 't'.repeat(32) }, system]) {
    resetMapService();
    await assert.rejects(loadMapService(), error => error.action === 'reload');
  }
  assert.equal(loads.length, 1);
  assert.deepEqual(window._AMapSecurityConfig, { securityJsCode: personal.security_code });
});

test('a late Worker response cannot take over a newer personal session', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?late');
  let value = system, resolveResponse, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const { loads } = browser(t, () => value, () => new Promise(resolve => { resolveResponse = resolve; started(); }));
  const stale = loadMapService();
  await waiting;
  value = personal;
  resetMapService();
  await loadMapService();
  resolveResponse(Response.json({ key }));
  await assert.rejects(stale, error => error.action === 'reload');
  assert.equal(loads.length, 1);
  assert.equal(loads[0][0].key, personal.key);
});

test('authorization errors keep distinct, localized and redacted guidance without retrying HTTP or invalid content', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?failure');
  let reply;
  const { loads, requests } = browser(t, () => system, () => reply());
  for (const [response, reason, count] of [
    [() => { throw TypeError('private detail'); }, 'amap_auth_network', 2],
    [() => new Response('private', { status: 429 }), 'amap_auth_limit', 1],
    [() => new Response('private', { status: 503 }), 'amap_auth_unavailable', 1],
    [() => new Response('private', { status: 403 }), 'amap_auth_config', 1],
    [() => new Response('private'), 'amap_auth_config', 1],
    [() => Response.json({ key: 'bad' }), 'amap_auth_config', 1],
  ]) {
    reply = response;
    requests.length = 0;
    await assert.rejects(loadMapService(), error => {
      assert.equal(error.action, 'openMap');
      assert.equal(error.messageKey, reason);
      assert.equal(error.message, translate(reason));
      assert.doesNotMatch(error.message, /private|worker.example|https:/);
      return true;
    });
    assert.equal(requests.filter(([url]) => url === origin + '/config').length, count);
  }
  assert.equal(loads.length, 0);
});

test('one network retry recovers without a second SDK load or a persistent key cache', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?network-retry');
  let count = 0;
  const { loads } = browser(t, () => system, () => {
    if (++count === 1) throw TypeError('Connection failed');
    return Response.json({ key });
  });
  await Promise.all([loadMapService(), loadMapService()]);
  assert.equal(count, 2);
  assert.equal(loads.length, 1);
  resetMapService();
  await loadMapService();
  assert.equal(count, 3);
});

test('timeouts cover response bodies even if abort is ignored, with one six-second retry', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?timeout');
  const timers = new Map();
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { timers.set(fn, ms); return fn; });
  t.mock.method(globalThis, 'clearTimeout', fn => timers.delete(fn));
  const { requests } = browser(t, () => system, () => ({ ok: true, json: () => new Promise(() => {}) }));
  const failed = assert.rejects(loadMapService(), error => error.messageKey === 'amap_auth_timeout');
  for (let attempt = 1; attempt <= 2; attempt++) {
    await tick();
    assert.equal(requests.length, attempt + 1);
    assert.deepEqual([...timers.values()], [6000]);
    timers.keys().next().value();
    assert.equal(requests.at(-1)[1].signal.aborted, true);
  }
  await failed;
  assert.equal(timers.size, 0);
});

test('a stale attempt never retries after switching maps', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?cancel-retry');
  let reject;
  const { requests, loads } = browser(t, () => system, () => new Promise((_, fail) => { reject = fail; }));
  const pending = loadMapService();
  await tick();
  resetMapService();
  reject(TypeError('private detail'));
  await assert.rejects(pending);
  assert.equal(requests.length, 2);
  assert.equal(loads.length, 0);
});

test('a failed loader script is removed and a same-page retry can load it again', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?script-failure');
  browser(t, () => system);
  const previous = globalThis.document, loader = window.AMapLoader;
  delete window.AMapLoader;
  let removed = false;
  globalThis.document = {
    createElement: () => ({ remove() { removed = true; } }),
    head: { append(node) { if (removed) { window.AMapLoader = loader; node.onload(); } else node.onerror(); } },
  };
  t.after(() => { globalThis.document = previous; });
  await assert.rejects(loadMapService(), error => error.messageKey === 'amap_loader_failed' && error.action === 'openMap');
  assert.equal(removed, true);
  assert.equal((await loadMapService()).provider, 'amap');
});

test('a cached SDK failure and missing search plugin reset independently and recover on retry', async t => {
  const { loadMapService } = await import('../firmware/src/map-service.mjs?sdk-failure');
  browser(t, () => system);
  let resets = 0;
  window.AMapLoader = {
    reset() { ++resets; },
    async load() {
      if (!resets) throw Error('private https://worker.example.test');
      if (resets === 1) return { Map: class {} };
      return { Map: class {}, PlaceSearch: class {} };
    },
  };
  for (const reason of ['amap_sdk_failed', 'amap_plugin_failed']) {
    await assert.rejects(loadMapService(), error => error.messageKey === reason && error.message === translate(reason));
  }
  assert.equal((await loadMapService()).provider, 'amap');
  assert.equal(resets, 2);
});

test('old firmware, non-AMap providers and invalid origins never contact the Worker', async t => {
  const { readMapConfig, resetMapService } = await import('../firmware/src/map-service.mjs?disabled');
  let value = { provider: 'amap' };
  const { requests } = browser(t, () => value);
  await assert.rejects(readMapConfig(), error => error.action === 'configure');
  for (const invalid of ['http://worker.example.test', origin + '/private', origin + '?key=x', 'https://user@worker.example.test']) {
    value = { ...system, amap_origin: invalid };
    await assert.rejects(readMapConfig());
  }
  value = { provider: 'osm' };
  assert.equal((await readMapConfig()).provider, 'osm');
  resetMapService();
  assert.ok(requests.every(([url]) => url === '/api/maps/config'));
});

test('an SDK failure while offline clears the cached failure before returning to AMap', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?offline-sdk');
  browser(t, () => system);
  let reject, resets = 0;
  const stalled = new Promise((_, fail) => { reject = fail; });
  window.AMapLoader = {
    load: () => resets ? { Map: class {}, PlaceSearch: class {} } : stalled,
    reset() { resets++; },
  };
  const first = loadMapService();
  await tick();
  resetMapService();
  reject(Error('SDK unavailable'));
  await assert.rejects(first, error => error.messageKey === 'amap_sdk_failed');
  assert.equal(resets, 1);
  resetMapService();
  assert.equal((await loadMapService()).provider, 'amap');
});

test('a superseded failure cannot reset a more recent successful load of the same SDK', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?late-sdk');
  let value = system;
  browser(t, () => value);
  const loaded = { Map: class {}, PlaceSearch: class {} };
  let reject, attempts = 0, resets = 0;
  window.AMapLoader = {
    load: () => ++attempts === 1 ? new Promise((_, fail) => { reject = fail; }) : loaded,
    reset() { resets++; },
  };
  const old = loadMapService();
  await tick();
  resetMapService();
  assert.equal((await loadMapService()).api, loaded);
  reject(Error('late failure'));
  await assert.rejects(old);
  assert.equal(resets, 0);
  assert.equal((await loadMapService()).api, loaded);
  value = personal;
  resetMapService();
  await assert.rejects(loadMapService(), error => error.action === 'reload');
  assert.deepEqual(window._AMapSecurityConfig, { serviceHost: origin + '/_AMapService' });
});

test('only the latest failed load resets the SDK and an older rejection cannot erase a personal session', async t => {
  const { loadMapService, resetMapService } = await import('../firmware/src/map-service.mjs?late-personal');
  let value = system;
  browser(t, () => value);
  let resets = 0;
  const failures = [];
  window.AMapLoader = {
    load: options => options.key === personal.key ? { Map: class {}, PlaceSearch: class {} }
      : new Promise((_, fail) => failures.push(fail)),
    reset() { resets++; },
  };
  const old = loadMapService();
  await tick();
  resetMapService();
  const recent = loadMapService();
  await tick();
  failures[1](Error('recent failure'));
  await assert.rejects(recent);
  assert.equal(resets, 1);
  value = personal;
  resetMapService();
  const current = await loadMapService();
  failures[0](Error('late failure'));
  await assert.rejects(old);
  assert.equal(resets, 1);
  assert.equal(await loadMapService(), current);
  assert.deepEqual(window._AMapSecurityConfig, { securityJsCode: personal.security_code });
});
