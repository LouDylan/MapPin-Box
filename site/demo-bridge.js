/* Pure browser-side API mock for the static GitHub Pages interactive demo. */
(() => {
  const realFetch = window.fetch.bind(window);
  const VERSION = '__MAPPIN_VERSION__';
  const STORAGE_KEY = 'mappin_demo_state_v1';
  const START = performance.now();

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
    ssid: 'MapPin-DEMO',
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
    chip: 'ESP32-WROVER-E',
    cores: 2,
    configured_cpu_mhz: 240,
    idf_version: 'v6.1-pan',
    flash_bytes: 16777216,
    psram_bytes: 8388608,
    internal_free: 172032,
    internal_min_free: 143360,
    internal_largest_block: 98304,
    psram_free: 7143424,
    reset_reason: 'Demo boot',
    reset_code: 1,
  };

  const events = [{ uptime: 0, level: 'info', message: 'Browser interactive demo ready' }];
  let nextJob = 1;
  let nextFavorite = Math.max(0, ...state.favorites.map(p => p.id || 0)) + 1;

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ favorites: state.favorites })); } catch {}
  }
  function logEvent(message, level = 'info') {
    events.push({ uptime: Math.floor((performance.now() - START) / 1000), level, message });
    if (events.length > 32) events.splice(0, events.length - 32);
  }
  function same(a, b) {
    return a && b && Number(a.latitude) === Number(b.latitude) && Number(a.longitude) === Number(b.longitude);
  }
  function snapshot() {
    const out = structuredClone(state);
    out.uptime = Math.floor((performance.now() - START) / 1000);
    out.last_location = out.recent[0] ? structuredClone(out.recent[0]) : null;
    if (out.operation) out.operation.elapsed_ms = Math.floor(performance.now() - out.operation.started);
    return out;
  }
  function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  function scheduleLocationJob(kind, place) {
    const id = nextJob++;
    const label = kind === 'set' ? place.name : 'Real Location';
    state.operation = { id, kind, label, phase: 'working', elapsed_ms: 0, started: performance.now() };
    state.revision += 1;
    logEvent(kind === 'set' ? `Demo: setting ${place.name}` : 'Demo: restoring real location');
    setTimeout(() => {
      if (kind === 'set') {
        state.location = { ...place };
        state.mode = 'simulating';
        state.recent = [{ ...place }, ...state.recent.filter(x => !same(x, place))].slice(0, 6);
        state.result = { id, ok: true, message: `Demo set to "${place.name}" (no phone modified)`, detail: null };
      } else {
        state.location = null;
        state.mode = 'real';
        state.result = { id, ok: true, message: 'Demo restored real location (no phone modified)', detail: null };
      }
      state.operation = null;
      state.restore_queued = false;
      state.revision += 1;
      logEvent(state.result.message);
    }, 900);
    return id;
  }

  window.fetch = async function demoFetch(input, init) {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.includes('/api/')) {
      return realFetch(input, init);
    }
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
          debug: { phone_ip: '192.168.71.2', events: structuredClone(events) },
        });
      }
      return jsonResponse({ ok: false, message: 'Not found' }, 404);
    }

    let body = {};
    try { body = init?.body ? JSON.parse(init.body) : {}; } catch {}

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
      if (!state.recent.length) return jsonResponse({ ok: false, message: 'No recent location yet.' }, 400);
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
      if (!item.name) return jsonResponse({ ok: false, message: 'Place name is required.' }, 400);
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
      return jsonResponse({ ok: false, message: 'Demo mode uses OpenStreetMap without API keys.' }, 400);
    }
    return jsonResponse({ ok: false, message: 'Demo mode only simulates device operations.' }, 400);
  };
})();
