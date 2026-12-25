import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate as tick } from 'node:timers/promises';

const script = readFileSync(new URL('../pairing/pairing.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../pairing/index.html', import.meta.url), 'utf8');

async function assistant(initial, hash = '#session') {
  const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {
    children: [{}, {}, {}].map(() => ({classList:{toggle() {}}})),
    classList: {toggle() {}}, querySelector: () => ({}), parentElement: {}, nextElementSibling: {},
  }]));
  const $ = id => nodes.get(id);
  const actions = [];
  let refresh, clean = false;
  let state = initial;
  const errors = [];
  runInNewContext(script, {
    navigator: {language:'zh-CN'}, location: {hash},
    history: {replaceState(_, __, url) { clean = url === '/'; }},
    document: {documentElement:{},getElementById:$},
    setTimeout(fn) { refresh = fn; },
    async fetch(path, opts) {
      if (!clean || opts.headers['X-MapinBox'] !== 'session') errors.push('fragment or token');
      if (path === '/state') return {ok:true, json:async () => state};
      if (path !== '/action' || opts.method !== 'POST') errors.push('unexpected request');
      actions.push(JSON.parse(opts.body));
      return {ok:true};
    },
  });
  await tick();
  return { $, actions, errors, async show(next) { state = next; await refresh(); } };
}

test('launch removes the secret and only requests status until the user chooses a device action', async () => {
  const { $, actions, errors, show } = await assistant({stage:'connect', revision:1, phones:1, ports:2});
  assert.equal($('primary').disabled, true);
  assert.equal($('secondary').disabled, false);
  await show({stage:'connect', revision:2, phones:1, ports:1});
  assert.deepEqual(actions, []);
  assert.equal($('primary').disabled, false);
  await $('primary').onclick();
  assert.deepEqual(actions, [{action:'start', revision:2}]);
  await show({stage:'verified', revision:3, ios:'27.2', board:'esp32-s3', paired:false});
  $('lang').onclick();
  assert.match($('primary').textContent, /Continue/);
  assert.deepEqual(errors, []);
});

test('replacement approvals reset between attempts, first use needs only authorization', async () => {
  const ready = {stage:'ready', revision:7, phones:1, ports:1, board:'esp32-s3', ios:'27.2', paired:true};
  const { $, actions, show } = await assistant(ready);
  $('authorize').checked = true;
  $('authorize').onchange();
  assert.equal($('primary').disabled, true);
  $('restored').checked = true;
  $('restored').onchange();
  assert.equal($('primary').disabled, false);
  await $('primary').onclick();
  assert.deepEqual(actions, [{action:'write', revision:7, restored:true, authorize:true}]);
  await show({...ready, revision:8, paired:false});
  assert.equal($('restored').parentElement.hidden, true);
  assert.equal($('authorize').checked, false);
  assert.equal($('primary').disabled, true);
  $('authorize').checked = true;
  $('authorize').onchange();
  await $('primary').onclick();
  assert.deepEqual(actions[1], {action:'write', revision:8, authorize:true});
});

test('loading a page without the launch fragment cannot trigger pairing', async () => {
  const { $, actions, errors } = await assistant({}, '');
  assert.match($('title').textContent, /重新打开/);
  assert.equal($('primary').hidden, true);
  assert.deepEqual(actions, []);
  assert.deepEqual(errors, []);
});

test('download, trust and iPhone prompts can be cancelled but serial writes cannot', async () => {
  const { $, actions, show } = await assistant({stage:'image', revision:3, busy:true});
  for (const stage of ['trust', 'services', 'image', 'wireless', 'phonePairing', 'locationCheck', 'records']) {
    await show({stage, revision:3, busy:true});
    assert.equal($('secondary').hidden, false);
    assert.equal($('secondary').disabled, false);
    if (stage === 'phonePairing') assert.match($('title').textContent, /配对请求/);
  }
  await $('secondary').onclick();
  assert.deepEqual(actions, [{action:'cancel', revision:3}]);
  await show({stage:'writing', revision:4, busy:true});
  assert.equal($('secondary').hidden, true);
  assert.equal($('primary').hidden, true);
});
