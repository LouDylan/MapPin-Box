import { makePlace, samePosition, storedPlace } from './coordinates.mjs';
import { icons } from './lucide-icons.mjs';
import { createPlacePicker } from './place-picker.mjs';
import { api } from './api.mjs';
import { applyTranslations, onLanguageChange, t, toggleLanguage } from './i18n.mjs';
import { resolvePlace } from './places.mjs';

const $ = id => document.getElementById(id);

let state = null, online = false, loading = true, failures = 0, pollTimer = null, pollPromise = null;
let postingSet = false, postingRestore = false, editing = null, formPosting = false;
let snapshotAt = performance.now(), listSignature = '', lastResult = null, toastTimer = null;
let picker = null, editingPlace = null, savingSelection = false, lastButtonId = null, resolving = false, switchingMap = false;

function text(id, value) { if ($(id).textContent !== value) $(id).textContent = value; }
function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}
function icon(name, className = '') {
  const node = element('span', className);
  node.innerHTML = icons[name];
  return node;
}
function toast(message, error = false) {
  clearTimeout(toastTimer);
  text('toast', message); $('toast').dataset.error = String(error); $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 7000 : 4000);
}
function busy() { return resolving || postingSet || !!state?.operation || !!state?.network_busy || !!state?.pairing_busy; }
function ready() { return online && !!state?.paired; }

function schedulePoll() {
  clearTimeout(pollTimer);
  if (document.hidden) return;
  const delay = online ? (state?.operation ? 900 : 3000) : Math.min(10000, 1500 * 2 ** Math.min(failures, 3));
  pollTimer = setTimeout(() => refresh(), delay);
}
async function refresh(force = false) {
  if (pollPromise) { await pollPromise; return force ? refresh() : undefined; }
  clearTimeout(pollTimer);
  pollPromise = (async () => {
    try {
      const next = await api('/api/status');
      const newBoot = state && next.boot_id !== state.boot_id;
      if (!state || newBoot) { lastResult = next.result?.id ?? null; lastButtonId = next.button?.id ?? null; }
      if (next.button && next.button.id !== lastButtonId) {
        lastButtonId = next.button.id;
        if (!next.button.ok) toast(next.button.message, true);
      }
      state = next; online = true; failures = 0; snapshotAt = performance.now();
      if (next.result && next.result.id !== lastResult) {
        lastResult = next.result.id; toast(next.result.message, !next.result.ok);
      }
    } catch { online = false; failures += 1; }
    loading = false;
    render();
  })();
  try { await pollPromise; } finally { pollPromise = null; schedulePoll(); }
}
function render() {
  text('connection-label', loading ? t('connecting') : online ? t('online') : t('offline'));
  $('connection').dataset.online = String(online);
  $('preview-label').hidden = !state?.preview; $('preview-notice').hidden = !state?.preview;
  $('offline-banner').hidden = loading || (online && state?.paired);
  text('offline-text', online ? t('offline_unpaired') : t('offline_disconnected'));
  text('reconnect', online ? t('pair_iphone') : t('reconnect'));
  const op = online ? state?.operation : null;
  let mode = 'unknown', title = t('status_unknown_title'), label = t('status_unknown_label'), caption = '';
  if (loading) { title = t('connecting_title'); label = t('reading'); caption = ''; }
  else if (!online) { caption = t('status_offline_caption'); }
  else if (!state.paired) { title = t('status_unpaired_title'); label = t('status_unpaired_label'); caption = ''; }
  else if (state.pairing_busy) { mode = 'working'; title = t('status_pairing_title'); label = t('status_pairing_label'); caption = ''; }
  else if (state.network_busy) { mode = 'working'; title = t('status_network_title'); label = t('status_network_label'); caption = ''; }
  else if (op) { mode = 'working'; title = op.kind === 'restore' ? t('status_restoring_title') : t('status_setting_title', { label: op.label }); label = op.phase === 'queued' ? t('status_queued_label') : t('status_working_label'); caption = state.restore_queued ? t('caption_restore_queued') : state.preview ? t('caption_demo_working') : t('caption_keep_unlocked'); }
  else if (state.mode === 'simulating' && state.location) { mode = 'simulating'; title = state.location.name; label = t('status_applied_label'); caption = state.location.address || ''; }
  else if (state.mode === 'real') { mode = 'real'; title = t('status_real_title'); label = t('status_real_label'); caption = ''; }
  else if (state.result && !state.result.ok) { caption = t('caption_retry_hint'); }
  $('position-card').dataset.mode = mode;
  $('position-card').hidden = online && !state?.paired;
  text('current-title', title); text('mode-label', label); text('current-caption', caption); $('current-caption').hidden = !caption;
  $('activity').hidden = !op;
  if (op) text('activity-label', op.kind === 'restore' ? t('activity_restore') : t('activity_set'));
  updateElapsed();
  const failed = online && state?.result && !state.result.ok && !op;
  $('error-panel').hidden = !failed;
  if (failed) { text('error-message', state.result.message); text('error-detail', state.result.detail || t('error_detail_fallback')); }
  const restoring = state?.restore_queued || (op && op.kind === 'restore') || postingRestore;
  $('restore').disabled = !ready() || !!restoring || !!state?.network_busy || !!state?.pairing_busy;
  text('restore-label', state?.restore_queued ? t('restore_queued') : restoring ? t('restoring') : t('restore_real'));

  text('favorite-count', String(state?.favorites.length || 0));
  text('recent-count', String(state?.recent.length || 0));
  $('clear-history').hidden = !state?.recent.length;
  $('clear-history').disabled = !online;
  $('search-wrap').hidden = (state?.favorites.length || 0) < 5 && !$('search').value;
  renderLists(); renderDialogControls();
  picker?.update({ online, paired: !!state?.paired, busy: busy(), favorites: state?.favorites || [], operation: op,
    provider: state?.map_provider, regionalProviders: state?.regional_providers, switchingMap, mode: state?.mode, location: state?.location, restoreQueued: state?.restore_queued, preview: state?.preview, saving: savingSelection });
}
function updateElapsed() {
  if (!state?.operation || !online) return;
  const elapsed = Math.floor((state.operation.elapsed_ms + performance.now() - snapshotAt) / 1000);
  text('elapsed', t('elapsed_sec', { n: elapsed }));
}
function emptyState(title, hint) {
  const box = element('div', 'empty-state');
  box.append(element('strong', '', title));
  if (hint) box.append(element('p', '', hint));
  return box;
}

function renderLists() {
  if (!state) {
    if (!loading) { $('favorites-list').replaceChildren(emptyState(t('favorites_unavailable'), '')); $('recent-list').replaceChildren(); }
    return;
  }
  const filter = $('search').value.trim().toLocaleLowerCase();
  const signature = JSON.stringify([state.favorites, state.recent, state.mode, state.location, online, busy(), state.paired, filter]);
  if (signature === listSignature) return;
  listSignature = signature;
  const favorites = state.favorites.filter(place => place.name.toLocaleLowerCase().includes(filter));
  const favoriteNodes = favorites.map(place => {
    const card = element('div', `place-card${state.mode === 'simulating' && online && samePosition(place, state.location) ? ' active' : ''}`);
    const button = element('button', 'place-apply'); button.type = 'button'; button.disabled = !ready() || busy();
    button.setAttribute('aria-label', place.name); button.onclick = () => useSavedPlace(place);
    const copy = element('span', 'place-copy'); copy.append(element('span', 'place-name', place.name), element('span', 'place-address', place.address || (place.source === 'google' ? t('google_maps') : '')));
    button.append(icon('map-pin','place-marker'), copy);
    if (state.mode === 'simulating' && online && samePosition(place, state.location)) button.append(element('span', 'active-tag', t('active_tag')));
    const edit = element('button', 'edit-place'); edit.type = 'button'; edit.setAttribute('aria-label', `${t('edit_favorite')}: ${place.name}`); edit.append(icon('pencil')); edit.onclick = () => openPlace(place, place.id);
    card.append(button, edit); return card;
  });
  if (!favoriteNodes.length) favoriteNodes.push(filter ? emptyState(t('no_matching_place'), t('try_other_name')) : emptyState(t('no_favorites'), ''));
  $('favorites-list').replaceChildren(...favoriteNodes);
  const recentNodes = state.recent.map(place => {
    const row = element('div', 'recent-row');
    const button = element('button', 'recent-apply'); button.type = 'button'; button.disabled = !ready() || busy();
    button.setAttribute('aria-label', place.name); button.onclick = () => useSavedPlace(place);
    const copy = element('span', 'place-copy'); copy.append(element('span', 'place-name', place.name), element('span', 'place-address', place.address || (place.source === 'google' ? t('google_maps') : '')));
    button.append(copy);
    const saved = state.favorites.some(item => samePosition(item, place));
    const star = element('button', `favorite-star${saved ? ' saved' : ''}`); star.type = 'button'; star.disabled = saved || !online;
    star.setAttribute('aria-label', `${saved ? t('favorited') : t('favorite')}: ${place.name}`); star.append(icon('star')); star.onclick = () => quickSave(place);
    row.append(button, star); return row;
  });
  if (!recentNodes.length) recentNodes.push(emptyState(t('no_recent'), ''));
  $('recent-list').replaceChildren(...recentNodes);
}
async function gps(kind, place) {
  if (!ready()) { toast(t('toast_connect_first'), true); return false; }
  if (kind === 'set' && busy()) { toast(t('toast_busy')); return false; }
  if (kind === 'restore') postingRestore = true; else postingSet = true;
  render();
  try {
    await api(kind === 'set' ? '/api/set' : '/api/restore', place || {});
    await refresh(true);
    return true;
  } catch (error) { toast(error.message, true); await refresh(true); return false; }
  finally { if (kind === 'set') postingSet = false; else postingRestore = false; render(); }
}
function apply(place) { return gps('set', makePlace(place.name, place.latitude, place.longitude, place)); }
async function useSavedPlace(place) {
  if (busy()) return;
  resolving = true; render();
  try {
    const resolved = await resolvePlace(place);
    picker.select(resolved, { scroll: false });
    resolving = false;
    await apply(resolved);
  } catch (error) { toast(error.message, true); }
  finally { resolving = false; render(); }
}
async function quickSave(place) {
  if (savingSelection) return;
  savingSelection = true; render();
  try { await api('/api/favorites', storedPlace(place)); toast(t('toast_saved_favorite')); await refresh(true); }
  catch (error) { toast(error.message, true); }
  finally { savingSelection = false; render(); }
}
function openPlace(place, id) {
  if (formPosting) { toast(t('toast_saving_wait')); return; }
  editing = id; editingPlace = place;
  $('place-form').reset(); $('form-error').hidden = true;
  $('place-name').removeAttribute('aria-invalid');
  text('saved-place-address', place.address || ''); $('saved-place-address').hidden = !place.address;
  $('place-name').value = place.name;
  $('place-dialog').showModal(); renderDialogControls();
  $('place-name').focus(); $('place-name').select();
}
function renderDialogControls() {
  $('save-place').disabled = formPosting || !online;
  $('delete-place').disabled = formPosting || !online;
}
function formError(error) {
  text('form-error', error.message); $('form-error').hidden = false;
  const input = $(`place-${error.field}`);
  if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
}
async function savePlace(event) {
  event.preventDefault(); if (formPosting) return;
  let place;
  try { place = storedPlace(makePlace($('place-name').value, editingPlace.latitude, editingPlace.longitude, { ...editingPlace, ...(editingPlace.source === 'google' ? { query: $('place-name').value.trim() } : {}) })); }
  catch (error) { formError(error); return; }
  formPosting = true; renderDialogControls();
  try {
    await api('/api/favorites', { ...place, id: editing });
    $('place-dialog').close(); toast(editing ? t('toast_favorite_updated') : t('toast_favorite_saved')); await refresh(true);
  } catch (error) { formError(error); }
  finally { formPosting = false; renderDialogControls(); }
}
async function deletePlace() {
  if (!editing || !confirm(t('confirm_delete_favorite', { name: $('place-name').value }))) return;
  formPosting = true; renderDialogControls();
  try { await api('/api/favorites/delete', { id: editing }); $('place-dialog').close(); toast(t('toast_favorite_deleted')); await refresh(true); }
  catch (error) { formError(error); }
  finally { formPosting = false; renderDialogControls(); }
}
$('close-dialog').onclick = () => $('place-dialog').close();
$('place-form').onsubmit = savePlace; $('delete-place').onclick = deletePlace;
$('place-form').addEventListener('input', event => event.target.removeAttribute('aria-invalid'));
$('search').addEventListener('input', renderLists);
$('restore').onclick = () => gps('restore');
$('reconnect').onclick = () => { if (online) { location.assign('/admin/help#iphone'); } else refresh(true); };
$('clear-history').onclick = async () => { if (!confirm(t('confirm_clear_history'))) return; try { await api('/api/history/clear', {}); toast(t('toast_history_cleared')); await refresh(true); } catch (error) { toast(error.message, true); } };
async function switchProvider(provider) {
  if (switchingMap || !online || provider === state?.map_provider) return;
  switchingMap = true; render();
  try {
    await api('/api/maps/config', { provider });
    await refresh(true);
    await picker.reloadService();
  } catch (error) { toast(error.message, true); }
  finally { switchingMap = false; render(); }
}
function openMapSettings() { location.assign('/admin/maps'); }
function showLibrary(which, focus = false) {
  const favorites = which === 'favorites';
  $('favorites-pane').hidden = !favorites; $('recent-pane').hidden = favorites;
  for (const name of ['favorites', 'recent']) {
    const tab = $(name + '-tab'), active = (name === which);
    tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
    if (active && focus) tab.focus();
  }
}
for (const name of ['favorites', 'recent']) {
  $(name + '-tab').onclick = () => showLibrary(name);
  $(name + '-tab').onkeydown = event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); showLibrary(event.key === 'Home' ? 'favorites' : event.key === 'End' ? 'recent' : name === 'favorites' ? 'recent' : 'favorites', true);
    }
  };
}
document.addEventListener('visibilitychange', () => { clearTimeout(pollTimer); if (!document.hidden) refresh(true); });
window.addEventListener('online', () => refresh(true));
setInterval(updateElapsed, 1000);
for (const node of document.querySelectorAll('[data-lucide]')) {
  if (icons[node.dataset.lucide]) node.innerHTML = icons[node.dataset.lucide];
}
if ($('lang-toggle')) $('lang-toggle').onclick = () => toggleLanguage();
onLanguageChange(() => { listSignature = ''; render(); });
applyTranslations();
picker = createPlacePicker({ onApply: apply, onSave: quickSave, onConfigureMap: openMapSettings, onSwitchProvider: switchProvider });
render(); refresh();
