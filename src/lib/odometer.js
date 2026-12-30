import { haversineKm } from './geo.js'

const MAX_ACCURACY_M = 35   // ignore vague fixes
const MIN_STEP_M = 12       // smaller moves are GPS wobble while standing still
const MAX_SPEED_KMH = 220   // faster than this is a GPS jump, not a ride

/**
 * Adds up distance from GPS fixes. Feed it every fix; it only counts a step
 * once the bike has clearly moved further than the GPS error.
 */
export function createDistanceMeter(startKm = 0) {
  let km = startKm
  let from = null
  return {
    get km() { return km },
    add({ lat, lng, accuracy, fixAt }) {
      if (accuracy != null && accuracy > MAX_ACCURACY_M) return km
      const here = { lat, lng, t: fixAt }
      if (!from) { from = here; return km }
      const stepKm = haversineKm(from.lat, from.lng, lat, lng)
      if (stepKm * 1000 < Math.max(MIN_STEP_M, accuracy || 0)) {
        // Keep the clock current while parked, or a later GPS jump would
        // look like a slow ride spread over the whole stop.
        from.t = fixAt
        return km
      }
      const hours = (fixAt - from.t) / 3600000
      if (hours <= 0) return km
      if (stepKm / hours > MAX_SPEED_KMH) {
        // Either this fix or the one we measured from is wrong. Restart
        // here without counting the jump.
        from = here
        return km
      }
      km += stepKm
      from = here
      return km
    },
  }
}

export function formatOdometer(bike) {
  const km = Number(bike?.odometer_km || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })
  return `${bike?.odometer_estimated ? '≈ ' : ''}${km} km`
}

// The ride in progress is kept on the phone, so closing the app by accident
// doesn't lose it. It is dropped once the odometer has moved on without it.
const RIDE_KEY = 'kmb-gps-ride'
const RIDE_MAX_AGE_MS = 12 * 3600000

export function loadRide(bike, now = Date.now()) {
  try {
    const ride = JSON.parse(localStorage.getItem(RIDE_KEY))
    const usable = ride && ride.bikeId === bike.id && ride.odometerKm === Number(bike.odometer_km || 0) && now - ride.savedAt < RIDE_MAX_AGE_MS
    return usable ? ride : null
  } catch {
    return null
  }
}

export function storeRide(bike, { km, startedAt }) {
  try {
    localStorage.setItem(RIDE_KEY, JSON.stringify({ bikeId: bike.id, odometerKm: Number(bike.odometer_km || 0), km, startedAt, savedAt: Date.now() }))
  } catch { /* storage full: the ride still counts while the screen is open */ }
}

export function clearRide() {
  try { localStorage.removeItem(RIDE_KEY) } catch { /* nothing stored */ }
}
