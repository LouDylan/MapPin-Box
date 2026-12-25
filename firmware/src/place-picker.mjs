import { icons } from './lucide-icons.mjs';
import { makePlace, samePosition } from './coordinates.mjs';
import { searchPlaces } from './places.mjs';
import { loadMapService, mapServiceError, MapServiceError, providers, resetMapService } from './map-service.mjs';
import { needsWorldMap } from './map-coordinates.mjs';
import { createMapView } from './map-view.mjs';
import { currentBoxPlace, currentBoxPosition, positionKey } from './current-location.mjs';
import { getLanguage, t } from './i18n.mjs';

const examples = {
  shanghai: { latitude: 31.2304, longitude: 121.4737 },
  hongqiao: { latitude: 31.1961169, longitude: 121.3161097 },
  london: { latitude: 51.5007, longitude: -0.1246 },
  tokyo: { latitude: 35.6595, longitude: 139.7004 },
};

export function createPlacePicker({ onApply, onSave, onConfigureMap, onSwitchProvider, onOfflineChange, onIntent }) {
  const $ = id => document.getElementById(id);
  let selected = null, selectionExpiry = 0, context = {}, map = null, service = null;
  let request = 0, controller = null, searchTimer = null, mapTimer = null, contentTimer = null;
  let mapLoading = false, mapReady = false, mapAction = 'retry', mapGeneration = 0;
  let currentPositionKey = '', warningText = '', warningKey = null;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const node = (tag, css, text) => { const n = document.createElement(tag); n.className = css; if (text !== undefined) n.textContent = text; return n; };
  const icon = name => { const n = node('span', ''); n.innerHTML = icons[name]; return n; };
  function mapWarning(error) {
    const outside = map && needsWorldMap(service?.provider, selected || currentBoxPosition(context));
    const message = outside ? new MapServiceError(t('map_outside_amap'), 'worldMap')
      : service?.config?.amap_origin && !(error instanceof MapServiceError)
        ? new MapServiceError(t('amap_map_failed'), 'openMap', 'amap_map_failed')
        : mapServiceError(error, service?.provider);
    if (!outside) clearTimeout(mapTimer);
    mapAction = message.action;
    $('place-map').dataset.state = ({ configure: 'configuration-required', worldMap: 'coverage' })[mapAction] || 'error';
    warningText = message.message;
    warningKey = message.messageKey;
    renderWarning();
    $('map-warning').hidden = false; $('map-loading').hidden = true;
  }
  function renderWarning() {
    const detail = (warningKey && t(warningKey)) || { worldMap: t('map_outside_amap'), openMap: t('map_network_required') }[mapAction]
      || (getLanguage() === 'en' ? t(mapAction === 'configure' ? 'check_map_config' : 'map_warning_default') : warningText);
    $('map-warning-text').textContent = mapAction === 'worldMap' ? detail : detail + ' ' + t('map_offline_hint');
    $('map-retry').hidden = mapAction === 'worldMap';
    $('map-retry').textContent = t(mapAction === 'reload' ? 'reload_retry' : 'retry');
    const alternative = { configure: 'map_settings', openMap: 'use_osm', worldMap: 'use_global_map' }[mapAction];
    $('map-alternative').hidden = !alternative;
    if (alternative) $('map-alternative').textContent = t(alternative);
  }
  async function initMap() {
    if (context.offline || mapLoading || map) return;
    mapLoading = true; const generation = ++mapGeneration;
    warningText = ''; warningKey = null; mapAction = 'retry';
    $('map-warning-text').textContent = '';
    $('place-map').dataset.state = 'loading'; $('map-loading').hidden = false; $('map-warning').hidden = true;
    try {
      const loaded = await loadMapService();
      if (generation !== mapGeneration) return;
      service = loaded;
      $('search-credit').textContent = providers[service.provider].credit;
      mapTimer = setTimeout(() => { if (generation === mapGeneration) mapWarning(new Error('map timeout')); }, 15000);
      map = createMapView(service, $('place-map'), {
        onReady() {
          if (generation !== mapGeneration) return;
          mapReady = true;
          clearTimeout(mapTimer); $('place-map').dataset.state = 'ready';
          $('map-warning').hidden = true; $('map-loading').hidden = true; render();
        },
        onError(error) { if (generation === mapGeneration) mapWarning(error); },
        onPoint(point) {
          if (generation === mapGeneration)
            select(makePlace(t('dropped_pin'), point.latitude, point.longitude, { source: 'manual' }), { scroll: false });
        },
      });
      if (selected) map.show(selected);
      currentPositionKey = ''; updateCurrentPosition();
    } catch (error) { if (generation === mapGeneration) mapWarning(error); }
    finally { if (generation === mapGeneration) { mapLoading = false; render(); } }
  }
  function select(place, { scroll = true } = {}) {
    if (context.offline && place.source === 'google') return;
    onIntent?.();
    selected = makePlace(place.name, place.latitude, place.longitude, place);
    selectionExpiry = selected.source === 'google' ? place.expiresAt : 0;
    if (selected.latitude == null || selected.longitude == null || expired()) return clearSelection();
    $('selected-name').textContent = selected.name;
    $('selected-address').textContent = selected.address || '';
    $('selected-address').hidden = !selected.address;
    $('place-detail').hidden = false;
    if (!context.offline) {
      if ($('map-warning').hidden) initMap();
      map?.show(selected);
    }
    render();
    if (selected.source === 'google') expireGoogleContent(place.expiresAt);
    if (matchMedia('(max-width: 680px)').matches) {
      $('destination-query').blur();
      $('place-detail').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: scroll ? 'center' : 'nearest' });
    }
    for (const button of $('search-results').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.position === pointKey(selected)));
  }
  function pointKey(place) { return place.google_place_id || place.latitude + ',' + place.longitude; }
  function expired() { return selected?.source === 'google' && !(selectionExpiry > Date.now()); }
  function clearSelection() { onIntent?.(); selected = null; map?.clear(); $('place-detail').hidden = true; render(); }
  function expireGoogleContent(expiresAt = Date.now() + 15 * 60 * 1000) {
    clearTimeout(contentTimer);
    contentTimer = setTimeout(() => {
      $('search-results').replaceChildren();
      if (selected?.source === 'google') clearSelection();
      if (service?.provider === 'google' && !$('search-view').hidden) {
        $('result-count').textContent = ''; $('search-message').textContent = t('results_expired'); $('search-message').hidden = false;
      }
    }, Math.max(0, expiresAt - Date.now()));
  }
  function render() {
    $('offline-toggle').textContent = t(context.offline ? 'online_map' : 'offline_pick');
    if (!$('map-warning').hidden) renderWarning();
    updateCurrentPosition();
    if (map && needsWorldMap(service?.provider, selected || currentBoxPosition(context))) mapWarning();
    else if (mapAction === 'worldMap') {
      mapAction = 'retry'; $('map-warning').hidden = true;
      $('place-map').dataset.state = mapReady ? 'ready' : 'loading';
    }
    const global = ['google', 'osm'].includes(context.provider);
    $('region-domestic').setAttribute('aria-pressed', String(!global));
    $('region-global').setAttribute('aria-pressed', String(global));
    for (const region of ['domestic', 'global']) $('region-' + region).disabled = !context.online || !!context.switchingMap || !!context.busy;
    $('region-progress').hidden = context.offline || !context.switchingMap;
    const saved = selected && context.favorites?.some(place => samePosition(place, selected));
    $('save-selection').disabled = !selected || !context.online || !!saved || !!context.saving;
    $('save-selection').classList.toggle('saved', !!saved);
    $('save-selection-label').textContent = saved ? t('favorited') : context.saving ? t('saving') : t('favorite');
    $('save-selection').setAttribute('aria-label', saved ? t('favorited') : t('favorite'));
    const applied = samePosition(selected, currentBoxPlace(context));
    $('place-detail').dataset.applied = String(applied);
    // With an ID-only status the selected pin is the sole temporary map marker.
    $('map-frame').dataset.applied = applied && !currentBoxPosition(context) ? 'preview' : String(applied);
    $('selection-label').textContent = t(applied ? 'status_applied_label' : 'selection_pending');
    $('apply-selection').disabled = !selected || !context.online || !context.paired || !!context.busy || !!context.switchingMap;
    $('apply-selection-label').textContent = context.busy ? t('working_ellipsis') : applied ? t('reapply') : t('apply_here');
    $('map-recenter').disabled = !currentBoxPosition(context) || !map; $('map-zoom-in').disabled = !map; $('map-zoom-out').disabled = !map;
    const status = !context.online ? t('selection_offline') : !context.paired ? t('selection_unpaired') : '';
    $('selection-status').textContent = status; $('selection-status').hidden = !status;
  }
  function updateCurrentPosition() {
    if (!map) return;
    const current = currentBoxPosition(context), key = positionKey(current);
    if (key === currentPositionKey) return;
    currentPositionKey = key;
    map.current(current, !!current && !selected);
  }
  function cancelSearch() {
    request += 1; controller?.abort(); clearTimeout(searchTimer);
    $('destination-submit').disabled = false; $('destination-submit').textContent = t('search_btn');
    $('clear-query').hidden = !$('destination-query').value;
    $('search-results').removeAttribute('aria-busy');
    $('search-globally').hidden = true;
  }
  function closeSearch() {
    cancelSearch(); $('destination-query').value = ''; $('clear-query').hidden = true;
    $('search-view').hidden = true; $('library-view').hidden = false;
  }
  async function search() {
    if (context.offline) return;
    const query = $('destination-query').value.trim();
    if (!query) { focus(); return; }
    cancelSearch(); clearSelection(); const id = request; controller = new AbortController(); const active = controller;
    let timedOut = false;
    searchTimer = setTimeout(() => { timedOut = true; active.abort(); }, 30000);
    $('search-view').hidden = false; $('library-view').hidden = true;
    $('search-results').replaceChildren(); $('search-results').setAttribute('aria-busy', 'true');
    $('result-count').textContent = ''; $('search-message').hidden = false;
    $('search-message').textContent = t('searching_msg'); $('search-message').dataset.error = 'false';
    $('destination-submit').disabled = true; $('destination-submit').textContent = t('searching_btn');
    try {
      let notice = '';
      const places = await searchPlaces(query, { signal: active.signal, map, onNotice: value => { notice = value; } });
      if (id !== request) return;
      $('result-count').textContent = String(places.length);
      $('search-message').textContent = notice || (places.length ? '' : t('search_empty')); $('search-message').hidden = !!places.length && !notice;
      $('search-globally').hidden = places.length > 0 || ['google', 'osm'].includes(service?.provider);
      const buttons = places.map(place => {
        const button = node('button', 'result-button'); button.type = 'button'; button.dataset.position = pointKey(place);
        button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-label', place.name + (place.address ? ', ' + place.address : ''));
        const copy = node('span', 'place-copy'); copy.append(node('span', 'place-name', place.name));
        if (place.address) copy.append(node('span', 'place-address', place.address));
        button.append(icon('map-pin'), copy); button.onclick = () => select(place); return button;
      });
      $('search-results').replaceChildren(...buttons);
      if (service?.provider === 'google') expireGoogleContent(places[0]?.expiresAt);
    } catch (error) {
      if (id !== request) return;
      $('search-message').hidden = false; $('search-message').dataset.error = 'true';
      $('search-message').textContent = timedOut ? t('search_timeout') : mapServiceError(error, service?.provider).message;
      if (error.action === 'configure') mapWarning(error);
    } finally {
      if (id === request) { clearTimeout(searchTimer); $('destination-submit').disabled = false; $('destination-submit').textContent = t('search_btn'); $('search-results').removeAttribute('aria-busy'); }
    }
  }
  function resetMap() {
    ++mapGeneration;
    cancelSearch(); clearTimeout(mapTimer); clearTimeout(contentTimer);
    $('search-results').replaceChildren();
    map?.destroy(); map = null; service = null; mapLoading = false; mapReady = false;
    mapAction = 'retry';
    resetMapService();
    clearSelection();
  }
  function changeMode(offline) {
    closeSearch();
    resetMap();
    $('workspace').classList.toggle('offline-mode', offline);
    for (const id of ['offline-panel', 'offline-title', 'offline-hint']) $(id).hidden = !offline;
    for (const id of ['region-domestic', 'region-global', 'destination-form', 'map-frame']) $(id).hidden = offline;
    $('offline-toggle').setAttribute('aria-expanded', String(offline));
    $('map-warning').hidden = true;
    if (!offline) void initMap();
  }
  $('offline-toggle').onclick = () => onOfflineChange(!context.offline);
  $('map-offline').onclick = () => onOfflineChange(true);
  for (const button of $('offline-panel').querySelectorAll('[data-example]')) {
    button.onclick = () => {
      if (context.offline) select({ name: button.textContent, ...examples[button.dataset.example], source: 'manual' });
    };
  }
  function focus() { closeSearch(); $('destination-query').focus(); $('destination-form').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'center' }); }
  $('destination-form').onsubmit = event => { event.preventDefault(); search(); };
  function switchRegion(region) { onSwitchProvider(context.regionalProviders?.[region] || (region === 'global' ? 'osm' : 'amap')); }
  $('region-domestic').onclick = () => switchRegion('domestic');
  $('region-global').onclick = () => switchRegion('global');
  $('search-globally').onclick = () => switchRegion('global');
  $('destination-query').addEventListener('keydown', event => { if (event.key === 'Enter' && event.isComposing) event.preventDefault(); });
  $('destination-query').addEventListener('input', () => { cancelSearch(); clearSelection(); $('search-view').hidden = true; $('library-view').hidden = false; });
  $('clear-query').onclick = () => { closeSearch(); clearSelection(); $('destination-query').focus(); };
  $('map-zoom-in').onclick = () => map?.zoomIn(); $('map-zoom-out').onclick = () => map?.zoomOut(); $('map-recenter').onclick = () => { const current = currentBoxPosition(context); if (current) map?.current(current, true); };
  $('map-alternative').onclick = () => {
    if (mapAction === 'configure') { onConfigureMap(); return; }
    if (mapAction === 'openMap') { onSwitchProvider('osm'); return; }
    if (mapAction === 'worldMap') { switchRegion('global'); return; }
  };
  $('map-retry').onclick = () => {
    if (mapAction === 'reload') { location.reload(); return; }
    resetMapService();
    ++mapGeneration; clearTimeout(mapTimer); map?.destroy(); map = null; service = null;
    mapReady = false; mapLoading = false; initMap();
  };
  $('apply-selection').onclick = () => {
    if (expired()) return clearSelection();
    if (selected && !$('apply-selection').disabled) onApply(selected);
  };
  $('save-selection').onclick = () => {
    if (expired()) return clearSelection();
    if (selected && !$('save-selection').disabled) onSave(selected);
  };
  initMap();
  return { select, focus, async reloadService() {
    if (context.offline) return;
    resetMap();
    const pending = initMap(), generation = mapGeneration;
    await pending;
    if (generation === mapGeneration && $('destination-query').value.trim()) await search();
  }, update(next) {
    const changed = !!context.offline !== !!next.offline;
    const restoring = next.restoreQueued || next.operation?.kind === 'restore' || (context.mode !== 'real' && next.mode === 'real');
    context = next;
    if (changed) changeMode(!!next.offline);
    else if (selected?.source === 'google' && (expired() || restoring || next.switchingMap)) return clearSelection();
    render();
  }, selected: () => selected };
}
