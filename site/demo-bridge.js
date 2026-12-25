/* Pure browser-side API mock for the static GitHub Pages interactive demo. */
(() => {
  const realFetch = window.fetch.bind(window);
  const VERSION = '__MAPINBOX_VERSION__';
  const STORAGE_KEY = 'mapinbox_demo_state_v1';
  const START = performance.now();
  const SESSION_KEY = 'mapinbox_demo_session_v1';
  const text = (zh, en) => document.documentElement.lang.startsWith('zh') ? zh : en;
  document.documentElement.dataset.staticDemo = 'true';

  const DEFAULT_FAVORITES = [
    { id: 1, name: 'Big Ben, London', latitude: 51.5007, longitude: -0.1246, address: 'Westminster, London, UK', source: 'openstreetmap' },
    { id: 2, name: 'Shibuya Crossing', latitude: 35.6595, longitude: 139.7004, address: 'Shibuya, Tokyo, Japan', source: 'openstreetmap' },
    { id: 3, name: 'Shanghai Center', latitude: 31.2304, longitude: 121.4737, address: 'Shanghai, China', source: 'manual' },
  ];

  const state = {
    preview: true,
    boot_id: Math.floor(Date.now() / 1000),
    version: VERSION,
    revision: 1,
    paired: true,
    maps_configured: true,
    map_provider: 'osm',
    configured_providers: { amap: false, osm: true, google: false, tianditu: false },
    regional_providers: { domestic: null, global: 'osm' },
    network_busy: false,
    pairing_busy: false,
    button: null,
    phone: { name: 'Demo iPhone', product_type: 'iPhone16,2', product_version: '27.0.1' },
    mode: 'simulating',
    location: { ...DEFAULT_FAVORITES[0] },
    operation: null,
    restore_queued: false,
    result: null,
    favorites: DEFAULT_FAVORITES.map(p => ({ ...p })),
    recent: [{ ...DEFAULT_FAVORITES[0] }, { ...DEFAULT_FAVORITES[1] }],
    limits: { favorites: 20, recent: 6, name: 64 },
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && Array.isArray(saved.favorites) && saved.favorites.length <= 20) {
      state.favorites = saved.favorites;
    }
  } catch {}

  const wifi = {
    ssid: 'MapinBox-DEMO',
    address: '192.168.71.1',
    channel: 6,
    client_count: 1,
    clients: [{ index: 1, id: '12:34:56', rssi: -43 }],
    local_only: true,
    upstream: { connected: false, saved_ssid: null, address: null, dns: null },
    operation: null,
    result: null,
    networks: [],
  };

  const device = {
    chip: 'ESP32-S3',
    cores: 2,
    configured_cpu_mhz: 240,
    idf_version: 'v5.5.3',
    flash_bytes: 16777216,
    psram_bytes: 8388608,
    internal_free: 172032,
    internal_min_free: 143360,
    internal_largest_block: 98304,
    psram_free: 7143424,
    reset_reason: 'Demo boot',
    reset_code: 1,
  };

  const events = [{ uptime: 0, level: 'info' }];
  // Keep jobs and history in this tab. Reconcile by wall clock on each request,
  // including after Safari restores a page from the back-forward cache.
  const sessionFields = ['boot_id', 'revision', 'mode', 'location', 'recent', 'operation', 'restore_queued', 'result'];
  function persistSession() {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(Object.fromEntries(sessionFields.map(k => [k, state[k]])))); } catch {}
  }
  function resumeSession() {
    try {
      const previous = JSON.parse(sessionStorage.getItem(SESSION_KEY));
      if (previous && Array.isArray(previous.recent)) {
        for (const k of sessionFields) state[k] = previous[k];
        // Older tabs saved the translated message instead of the completed action.
        if (state.result && !state.result.kind) {
          state.result = { id: state.result.id, kind: state.mode === 'real' ? 'restore' : 'set', name: state.location?.name };
        }
        if (state.operation) delete state.operation.label;
      }
    } catch {}
    const op = state.operation;
    if (!op || Date.now() < op.started + 900) return;
    if (op.kind === 'set') {
      state.location = op.place;
      state.mode = 'simulating';
      state.recent = [op.place, ...state.recent.filter(x => !same(x, op.place))].slice(0, state.limits.recent);
    } else {
      state.location = null;
      state.mode = 'real';
    }
    state.result = { id: op.id, kind: op.kind, name: op.place?.name };
    state.revision++;
    state.operation = null;
    logEvent(state.result);
    if (state.restore_queued) {
      state.restore_queued = false;
      scheduleLocationJob('restore', null, op.started + 900);
      resumeSession();
    } else persistSession();
  }
  let nextFavorite = Math.max(0, ...state.favorites.map(p => p.id || 0)) + 1;

  function persist() {
    persistSession();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ favorites: state.favorites })); } catch {}
  }
  function logEvent(result) {
    events.push({ uptime: Math.floor((performance.now() - START) / 1000), level: 'info', result });
    if (events.length > 32) events.splice(0, events.length - 32);
  }
  function same(a, b) {
    return a && b && Number(a.latitude) === Number(b.latitude) && Number(a.longitude) === Number(b.longitude);
  }
  function resultMessage({ kind, name }) {
    return kind === 'set'
      ? text(`演示已定位到“${name}”，手机位置未变。`, `Demo set to ${name}. Your phone is unchanged.`)
      : text('演示已恢复真实定位，手机位置未变。', 'Demo restored. Your phone is unchanged.');
  }
  function snapshot() {
    const out = structuredClone(state);
    out.uptime = Math.floor((performance.now() - START) / 1000);
    out.last_location = out.recent[0] ? structuredClone(out.recent[0]) : null;
    if (out.result) out.result = { id: out.result.id, ok: true, message: resultMessage(out.result), detail: null };
    if (out.operation) {
      out.operation.label = out.operation.kind === 'set' ? out.operation.place.name : text('真实定位', 'Real location');
      out.operation.elapsed_ms = Math.max(0, Date.now() - out.operation.started);
      delete out.operation.place;
    }
    return out;
  }
  function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  function scheduleLocationJob(kind, place, started = Date.now()) {
    const id = ++state.revision;
    state.operation = { id, kind, phase: 'working', started, place };
    persistSession();
    return id;
  }
  resumeSession();
  persistSession();

  window.fetch = async function demoFetch(input, init) {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.includes('/api/')) {
      return realFetch(input, init);
    }
    resumeSession();
    const apiPath = url.pathname.slice(url.pathname.indexOf('/api/'));
    const method = (init?.method || 'GET').toUpperCase();

    if (method === 'GET') {
      if (apiPath === '/api/status') return jsonResponse(snapshot());
      if (apiPath === '/api/maps/config') {
        return jsonResponse({
          provider: state.map_provider,
          configured: true,
          configured_providers: state.configured_providers,
          regional_providers: state.regional_providers,
        });
      }
      if (apiPath === '/api/admin/status') {
        return jsonResponse({
          device,
          app: snapshot(),
          wifi: structuredClone(wifi),
          debug: { phone_ip: '192.168.71.2', events: events.map(({ uptime, level, result }) => ({
            uptime, level, message: result ? resultMessage(result) : text('演示已就绪。', 'Browser interactive demo ready'),
          })) },
        });
      }
      return jsonResponse({ ok: false, message: 'Not found' }, 404);
    }

    let body = {};
    try { body = init?.body ? JSON.parse(init.body) : {}; } catch {}

    if (state.operation && ['/api/set', '/api/replay', '/api/restore'].includes(apiPath)) {
      if (apiPath !== '/api/restore') return jsonResponse({ ok: false, message: text('请等当前操作完成。', 'Wait for the current operation to finish.') }, 409);
      if (state.operation.kind === 'set') {
        state.restore_queued = true;
        persistSession();
      }
      return jsonResponse({ ok: true, queued: state.restore_queued }, 202);
    }
    if (apiPath === '/api/set') {
      const id = scheduleLocationJob('set', {
        name: String(body.name || 'Dropped Pin').trim().slice(0, 64),
        latitude: Number(body.latitude),
        longitude: Number(body.longitude),
        address: body.address ? String(body.address).slice(0, 96) : undefined,
        source: body.source || 'manual',
      });
      return jsonResponse({ ok: true, job_id: id }, 202);
    }
    if (apiPath === '/api/restore') {
      const id = scheduleLocationJob('restore', null);
      return jsonResponse({ ok: true, job_id: id }, 202);
    }
    if (apiPath === '/api/replay') {
      if (!state.recent.length) return jsonResponse({ ok: false, message: text('还没有最近使用的地点。', 'No recent location yet.') }, 400);
      const id = scheduleLocationJob('set', state.recent[0]);
      return jsonResponse({ ok: true, job_id: id }, 202);
    }
    if (apiPath === '/api/favorites') {
      const item = {
        id: body.id || nextFavorite++,
        name: String(body.name || '').trim().slice(0, 64),
        latitude: Number(body.latitude),
        longitude: Number(body.longitude),
        address: body.address ? String(body.address).slice(0, 96) : undefined,
        source: body.source || 'manual',
      };
      if (!item.name) return jsonResponse({ ok: false, message: text('请输入地点名称。', 'Enter a place name.') }, 400);
      const idx = state.favorites.findIndex(x => x.id === item.id);
      if (idx >= 0) state.favorites[idx] = item;
      else state.favorites.push(item);
      state.revision += 1;
      persist();
      return jsonResponse({ ok: true });
    }
    if (apiPath === '/api/favorites/delete') {
      state.favorites = state.favorites.filter(x => x.id !== body.id);
      state.revision += 1;
      persist();
      return jsonResponse({ ok: true });
    }
    if (apiPath === '/api/history/clear') {
      state.recent = [];
      state.revision += 1;
      persistSession();
      return jsonResponse({ ok: true });
    }
    if (apiPath === '/api/events/clear') {
      events.length = 0;
      return jsonResponse({ ok: true });
    }
    if (apiPath === '/api/maps/config') {
      if (body.provider === 'osm') {
        state.map_provider = 'osm';
        state.revision += 1;
        return jsonResponse({ ok: true, message: 'Map provider saved (OpenStreetMap)' });
      }
      return jsonResponse({ ok: false, message: text('演示只提供国外地图。国内地图可在盒子上使用。', 'The demo uses the global map. China maps are available on the board.') }, 400);
    }
    return jsonResponse({ ok: false, message: text('请连接盒子后使用这项功能。', 'Connect to the board to use this feature.') }, 400);
  };
})();
