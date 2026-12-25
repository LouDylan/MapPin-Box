import { makePlace } from './coordinates.mjs';

// A confirmed Google place survives as a reference, without a drawable point.
export function currentBoxPlace(state) {
  if (!state?.online || !state.paired || state.operation || state.restore_queued ||
      state.pairing_busy || state.network_busy || state.mode !== 'simulating') return null;
  const place = state.location;
  if (place?.source === 'google') {
    try { makePlace(place.name, place.latitude, place.longitude, place); }
    catch { return null; }
  } else if (!validPoint(place)) return null;
  return place;
}

function validPoint(place) {
  return Number.isFinite(place?.latitude) && Math.abs(place.latitude) <= 90 &&
    Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180;
}

export function currentBoxPosition(state) {
  const place = currentBoxPlace(state);
  return validPoint(place) ? { latitude: place.latitude, longitude: place.longitude } : null;
}

export function positionKey(point) {
  return point ? `${point.latitude},${point.longitude}` : '';
}
