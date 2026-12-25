import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.mjs';

const host = 'https://worker.example.test', origin = 'http://192.168.71.1';
const key = 'k'.repeat(32), code = 's'.repeat(32), callback = 'jsonp_2_123_';
const allow = { limit: async () => ({ success: true }) };
const env = { CLIENT_LIMITER: allow, GLOBAL_LIMITER: allow, AMAP_JS_KEY: key, AMAP_SECURITY_CODE: code };
const path = '/_AMapService/v3/place/text?key=' + key + '&callback=' + callback;
const script = { Referer: origin + '/?private=unused' };

function request(route, headers = { Origin: origin }, overrides = {}, method = 'GET') {
  return worker.fetch(new Request(host + route, { method, headers: { 'CF-Connecting-IP': '192.0.2.1', ...headers } }), { ...env, ...overrides });
}

test('Worker deployment binds both throttles and keeps previews and logging off', async () => {
  const config = JSON.parse(await readFile(new URL('../worker/wrangler.jsonc', import.meta.url)));
  assert.deepEqual(config.ratelimits.map(r => r.name), ['CLIENT_LIMITER', 'GLOBAL_LIMITER']);
  assert.equal(config.preview_urls, false);
  assert.equal(config.observability.enabled, false);
});

test('config discloses only the JS key to the local portal, never to arbitrary origins', async () => {
  for (const Origin of [origin, 'http://mapinbox.local', 'http://172.20.10.3']) {
    const response = await request('/config', { Origin });
    assert.deepEqual(await response.json(), { key });
    assert.equal(response.headers.get('access-control-allow-origin'), Origin);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  for (const headers of [{}, script, { Origin: 'null', ...script }, { Origin: 'http://mapinbox.local.evil' },
    { Origin: 'http://172.20.10.15' }, { Origin: origin + ':8080' }, { Origin: 'https://mapinbox.local' }]) {
    assert.equal((await request('/config', headers)).status, 403);
  }
  assert.equal((await request(path, {})).status, 403);
  assert.equal((await request(path, { Referer: origin + '.evil' })).status, 403);
  assert.equal((await request(path, { Origin: 'null', ...script })).status, 403);
  assert.equal((await request('/config?key=x')).status, 400);
});

test('both limits fail closed, including missing credentials and broken bindings', async () => {
  for (const overrides of [{ AMAP_SECURITY_CODE: '' }, { AMAP_JS_KEY: undefined }, { CLIENT_LIMITER: undefined },
    { GLOBAL_LIMITER: { limit: () => { throw Error(code); } } }, { CLIENT_LIMITER: { limit: () => ({}) } }]) {
    const response = await request('/config', undefined, overrides);
    assert.equal(response.status, 503);
    assert.equal(await response.text(), '');
  }
  for (const binding of ['CLIENT_LIMITER', 'GLOBAL_LIMITER']) {
    const result = await request('/config', undefined, { [binding]: { limit: () => ({ success: false }) } });
    assert.equal(result.status, 429);
  }
});

test('reject arbitrary paths, verbs, callback injection, encoded keys and credential smuggling', async t => {
  const spy = t.mock.method(globalThis, 'fetch', () => assert.fail('unapproved upstream'));
  assert.equal((await request('/_AMapService/v3/place/around')).status, 404);
  assert.equal((await request('/_AMapService/v4/map/styles')).status, 404);
  assert.equal((await request(path, script, {}, 'POST')).status, 405);
  for (const bad of ['&key=x', '&Key=x', '&jscode=x', '&%6a%73code=x', '&%256bey=x', '&keywords=x%26jscode%3Dx',
    '&keywords=x%253Bke%2579%253Dx', '&s=a&s=b&s=c', '&callback=foo', '&url=https://evil.test']) {
    assert.equal((await request(path + bad, script)).status, 400);
  }
  for (const bad of [path.replace(key, 'x'.repeat(32)), path.replace(callback, 'alert(1)'), path.replace(callback, 'x.y')]) {
    assert.equal((await request(bad, script)).status, 400);
  }
  assert.equal(spy.mock.callCount(), 0);
});

test('two SDK paths preserve repeated s, decode JSONP and isolate headers and credentials', async t => {
  const spy = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://restapi.amap.com');
    assert.deepEqual(url.searchParams.getAll('key'), [key]);
    assert.deepEqual(url.searchParams.getAll('jscode'), [code]);
    assert.deepEqual(options, { redirect: 'manual', cache: 'no-store' });
    if (url.pathname === '/v3/place/text') assert.deepEqual(url.searchParams.getAll('s'), ['rsv3', 'rsv3']);
    return new Response(callback + '&&' + callback + '({"status":"1"});', { headers: { 'X-Origin': code } });
  });
  for (const route of [path + '&keywords=上海&s=rsv3&s=rsv3&appname=http%253A%252F%252F192.168.71.1%252F',
    path.replace('/place/text', '/log/init') + '&eventId=1&scale=1']) {
    const response = await request(route, { ...script, Cookie: 'private' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Origin'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), callback + '({"status":"1"});');
  }
  assert.equal(spy.mock.callCount(), 2);
});

test('reject redirects, non-JSONP scripts, reflected secrets and exception details', async t => {
  const spy = t.mock.method(globalThis, 'fetch');
  for (const body of [code, '%73'.repeat(32), '\\u0073'.repeat(32), '");alert(1);//']) {
    spy.mock.mockImplementation(async () => new Response(callback + '({"x":"' + body + '"});'));
    const response = await request(path, script);
    assert.equal(response.status, 502);
    assert.equal(await response.text(), '');
  }
  // Decoding %ab would otherwise hide a literal secret starting with hex digits.
  const hexCode = 'ab'.repeat(16);
  for (const reflected of ['%' + hexCode, '%25' + '%61%62'.repeat(16)]) {
    spy.mock.mockImplementation(async () => new Response(callback + '({"x":"' + reflected + '"});'));
    const response = await request(path, script, { AMAP_SECURITY_CODE: hexCode });
    assert.equal(response.status, 502);
    assert.equal(await response.text(), '');
  }
  for (const fn of [() => Response.redirect(host + '/' + code), () => { throw Error(code); }]) {
    spy.mock.mockImplementation(fn);
    const response = await request(path, script);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('location'), null);
    assert.equal(await response.text(), '');
  }
});
