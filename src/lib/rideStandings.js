// Works out who is ahead and who has dropped back on a group ride. Pure
// functions only (no GPS, network or React), so it can be tested directly:
// see rideStandings.test.js.

export const BEHIND_KM = 2 // alert once a rider is this far back…
export const CAUGHT_UP_KM = 1.5 // …and only reset once they're this close again
export const BEHIND_DWELL_MS = 20_000 // must stay back this long, so one bad GPS fix can't alert
export const STALE_MS = 90_000 // no update for this long = we don't really know where they are

const MOVING_KMH = 10 // below this, GPS heading is mostly noise
const toRad = (deg) => (deg * Math.PI) / 180

export function distanceKm(a, b) {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Flat km offsets from `origin`: accurate enough at group-ride distances.
function toXY(p, origin) {
  return {
    x: toRad(p.lng - origin.lng) * Math.cos(toRad(origin.lat)) * 6371,
    y: toRad(p.lat - origin.lat) * 6371,
  }
}

/**
 * How far along the planned stops a rider is, in km. Negative before the
 * first stop, larger than the route length after the last one.
 */
export function routeProgressKm(rider, stops) {
  if (stops.length === 1) return -distanceKm(rider, stops[0])
  let best = null
  let travelled = 0
  for (let i = 0; i < stops.length - 1; i++) {
    const end = toXY(stops[i + 1], stops[i])
    const p = toXY(rider, stops[i])
    const len = Math.hypot(end.x, end.y)
    if (len > 0) {
      const raw = (p.x * end.x + p.y * end.y) / (len * len)
      const t = Math.min(1, Math.max(0, raw))
      const off = Math.hypot(p.x - t * end.x, p.y - t * end.y)
      if (!best || off < best.off) {
        let km = travelled + t * len
        if (i === 0 && raw < 0) km = -off
        if (i === stops.length - 2 && raw > 1) km = travelled + len + off
        best = { off, km }
      }
      travelled += len
    }
  }
  return best ? best.km : -distanceKm(rider, stops[0])
}

/** The next planned stop for a rider, with straight-line distance. */
export function nextStop(rider, stops) {
  if (!stops.length) return null
  if (stops.length === 1) return { stop: stops[0], km: distanceKm(rider, stops[0]) }
  const progress = routeProgressKm(rider, stops)
  let at = 0
  for (let i = 0; i < stops.length; i++) {
    if (i > 0) at += distanceKm(stops[i - 1], stops[i])
    // Within 100 m of a stop counts as having reached it.
    if (at > progress + 0.1) return { stop: stops[i], km: distanceKm(rider, stops[i]) }
  }
  return null
}

// Direction the group is travelling, as a unit vector (x east, y north), or
// null if nobody is moving or riders are heading different ways.
function groupAxis(riders) {
  const moving = riders.filter((r) => r.heading != null && (r.speedKmh ?? 0) >= MOVING_KMH)
  if (!moving.length) return null
  const x = moving.reduce((s, r) => s + Math.sin(toRad(r.heading)), 0) / moving.length
  const y = moving.reduce((s, r) => s + Math.cos(toRad(r.heading)), 0) / moving.length
  const len = Math.hypot(x, y)
  return len > 0.5 ? { x: x / len, y: y / len } : null
}

/**
 * Ranks riders and measures each one's gap to the front.
 *
 * - With planned stops, order comes from progress along them.
 * - Without stops, from the direction the group is moving in. `prevAxis`
 *   (the `axis` returned last time) keeps the order steady at a halt.
 * - With neither, nobody can be called "behind", so the gap is simply the
 *   distance from the middle of the group (`ordered: false`).
 *
 * Returns { ordered, axis, leaderId, gaps: { [userId]: km } }.
 */
export function computeStandings(riders, stops = [], prevAxis = null) {
  if (!riders.length) return { ordered: false, axis: prevAxis, leaderId: null, gaps: {} }

  let axis = prevAxis
  let score
  if (stops.length) {
    score = (r) => routeProgressKm(r, stops)
  } else {
    axis = groupAxis(riders) || prevAxis
    if (axis) {
      score = (r) => { const p = toXY(r, riders[0]); return p.x * axis.x + p.y * axis.y }
    }
  }

  const ordered = !!score
  if (!score) {
    score = (r) => -riders.reduce((sum, o) => sum + distanceKm(r, o), 0)
  }

  const scored = riders
    .map((r) => ({ r, s: score(r) }))
    .sort((a, b) => b.s - a.s || (a.r.userId < b.r.userId ? -1 : 1))
  const lead = scored[0]
  const gaps = {}
  scored.forEach(({ r, s }) => {
    const apart = distanceKm(r, lead.r)
    // Never report more than the real distance apart: on an out-and-back
    // route two riders side by side can match opposite legs.
    gaps[r.userId] = ordered ? Math.min(lead.s - s, apart) : apart
  })
  return { ordered, axis, leaderId: lead.r.userId, gaps }
}

/**
 * Turns a stream of gaps into one alert per rider per time they drop back.
 * update(gaps, now) returns { behind: Set, newlyBehind: [userId] }.
 */
export function createBehindTracker() {
  const since = new Map() // userId -> when they first crossed BEHIND_KM
  const behind = new Set()
  return {
    update(gaps, now = Date.now()) {
      const newlyBehind = []
      for (const id of since.keys()) if (!(id in gaps)) since.delete(id)
      for (const [id, km] of Object.entries(gaps)) {
        if (behind.has(id)) {
          if (km < CAUGHT_UP_KM) behind.delete(id)
        } else if (km >= BEHIND_KM) {
          if (!since.has(id)) since.set(id, now)
          if (now - since.get(id) >= BEHIND_DWELL_MS) {
            behind.add(id)
            since.delete(id)
            newlyBehind.push(id)
          }
        } else {
          since.delete(id)
        }
      }
      return { behind: new Set(behind), newlyBehind }
    },
    forget(id) { behind.delete(id); since.delete(id) },
  }
}

export function formatKm(km) {
  return km < 1 ? `${Math.max(0, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`
}
