// Rider data kept on this phone so the app still opens without signal.
// It belongs to one account, so it goes when that account signs out or a
// different one signs in.
const OWNER_KEY = 'know-my-bike-data-owner'
const ACTIVE_BIKE_KEY = 'know-my-bike-active-bike'
const CACHE_PREFIX = 'kmb-cache:'
const TILE_CACHE = 'know-my-bike-tiles-v1'

export function clearLocalData() {
  Object.keys(localStorage)
    .filter((key) => key.startsWith(CACHE_PREFIX) || key === ACTIVE_BIKE_KEY || key === OWNER_KEY)
    .forEach((key) => localStorage.removeItem(key))
  // Saved map tiles show where the rider has been looking.
  globalThis.caches?.delete(TILE_CACHE).catch(() => {})
}

function cachedOwner() {
  const owner = localStorage.getItem(OWNER_KEY)
  if (owner) return owner
  // Saved by an app version that didn't record the account.
  try {
    return JSON.parse(localStorage.getItem(`${CACHE_PREFIX}bikes`))?.[0]?.owner_id || null
  } catch {
    return null
  }
}

/** Call when an account becomes active. Returns true if old data was cleared. */
export function claimLocalData(userId) {
  const owner = cachedOwner()
  const stale = !!owner && owner !== userId
  if (stale) clearLocalData()
  try { localStorage.setItem(OWNER_KEY, userId) } catch { /* storage full */ }
  return stale
}
