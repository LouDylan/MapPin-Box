// Only the two JSONP calls made by the standard JS API 2.0 map and PlaceSearch.
const common = 'platform s logversion key sdkversion appname csid callback';
const routes = new Map([
  ['/_AMapService/v3/log/init', new Set((common + ' eventId product t resolution mob vt dpr scale').split(' '))],
  ['/_AMapService/v3/place/text', new Set((common + ' city page offset extensions children type_ antiCrab keywords').split(' '))],
]);
const local = /^http:\/\/(?:mapinbox\.local\.?|192\.168\.71\.1|172\.20\.10\.(?:[2-9]|1[0-4]))$/;
const credential = /^[a-zA-Z0-9_-]{16,128}$/;

function clientOrigin(request, jsonp) {
  const origin = request.headers.get('Origin');
  if (origin !== null) return local.test(origin) ? origin : null;
  // A cross-origin <script> for JSONP normally sends only Referer.
  if (!jsonp) return null;
  try {
    const ref = new URL(request.headers.get('Referer'));
    if (!ref.username && !ref.password && local.test(ref.origin)) return ref.origin;
  } catch {}
  return null;
}

// Account for the SDK's nested URL encoding, including its appname parameter.
function matchesEncoding(value, test) {
  if (test(value)) return true;
  for (let depth = 0; depth < 3 && value.includes('%'); depth++) {
    value = value.replace(/%([0-9a-f]{2})/ig, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (test(value)) return true;
  }
  return false;
}

function upstreamUrl(url, env) {
  const allowed = routes.get(url.pathname);
  const values = url.searchParams;
  // Reject encoded names, aliases and duplicates before rebuilding the query.
  // The JS SDK itself repeats s=rsv3 in PlaceSearch requests.
  if (!allowed || !url.search.slice(1).split('&').every(pair => /^[a-zA-Z_]+=/.test(pair))
      || values.get('key') !== env.AMAP_JS_KEY
      || !/^jsonp_\d+_\d+_$/.test(values.get('callback'))) return null;
  const target = new URL(url.pathname.slice('/_AMapService'.length), 'https://restapi.amap.com');
  for (const [name, value] of values) {
    if (!allowed.has(name) || values.getAll(name).length > (name === 's' ? 2 : 1)
        || matchesEncoding(value, text => /[\x00-\x1f\x7f]|[?&;]\s*(?:key|jscode)\s*=/i.test(text))) return null;
    if (name !== 'key') target.searchParams.append(name, value);
  }
  target.searchParams.set('key', env.AMAP_JS_KEY);
  target.searchParams.set('jscode', env.AMAP_SECURITY_CODE);
  return target;
}

async function proxy(target, headers, secret) {
  const upstream = await fetch(target, { redirect: 'manual', cache: 'no-store' });
  if (!upstream.ok || upstream.redirected) throw new Error();
  // Never pass through headers, errors or arbitrary executable upstream scripts.
  const callback = target.searchParams.get('callback');
  const script = (await upstream.text()).trim();
  const match = script.match(/^([\w]+)\s*(?:&&\s*\1\s*)?\(([\s\S]*)\)\s*;?$/);
  if (!match || match[1] !== callback) throw new Error();
  const payload = JSON.stringify(JSON.parse(match[2]));
  if (matchesEncoding(payload, text => text.includes(secret))) throw new Error();
  return new Response(callback + '(' + payload + ');', {
    headers: { ...headers, 'Content-Type': 'application/javascript; charset=utf-8' },
  });
}

export default {
  async fetch(request, env) {
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin, Referer',
    };
    const fail = status => new Response(null, { status, headers });
    const url = new URL(request.url);
    const jsonp = routes.has(url.pathname);
    if (!jsonp && url.pathname !== '/config') return fail(404);
    const origin = clientOrigin(request, jsonp);
    if (!origin) return fail(403);
    headers['Access-Control-Allow-Origin'] = origin;
    if (request.method !== 'GET') return fail(405);
    if (request.url.length > 4096 || (!jsonp && url.search)) return fail(400);
    if (![env.AMAP_JS_KEY, env.AMAP_SECURITY_CODE].every(value => typeof value === 'string' && credential.test(value))
        || env.AMAP_JS_KEY === env.AMAP_SECURITY_CODE) return fail(503);
    const target = jsonp && upstreamUrl(url, env);
    if (jsonp && !target) return fail(400);
    try {
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return fail(503);
      for (const [limiter, key] of [[env.CLIENT_LIMITER, ip], [env.GLOBAL_LIMITER, 'all']]) {
        const { success } = await limiter.limit({ key });
        if (success !== true) return fail(success === false ? 429 : 503);
      }
    } catch { return fail(503); }
    if (!jsonp) return Response.json({ key: env.AMAP_JS_KEY }, { headers });
    try { return await proxy(target, headers, env.AMAP_SECURITY_CODE); }
    catch { return fail(502); }
  },
};
