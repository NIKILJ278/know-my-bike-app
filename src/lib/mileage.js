// Fuel mileage maths. The database does the same calculation for the saved
// figures (supabase/migrations/20261228100000_accurate_mileage_and_odometer.sql);
// this copy powers the live preview, the estimate and the "how it's worked
// out" breakdown. Keep the two in step: mileage.test.js holds the shared cases.

export const round = (n, places = 2) => {
  const f = 10 ** places
  return Math.round((n + Number.EPSILON) * f) / f
}

// Fills at the same odometer reading are one visit to the pump.
function toVisits(fills) {
  const byKm = new Map()
  for (const f of fills) {
    const km = Number(f.odometer_km)
    const v = byKm.get(km) || { km, litres: 0, full: false, missed: false, fills: 0 }
    v.litres += Number(f.litres) || 0
    v.full = v.full || !!f.full_tank
    v.missed = v.missed || !!f.missed_fill
    v.fills += 1
    byKm.set(km, v)
  }
  return [...byKm.values()].sort((a, b) => a.km - b.km)
}

const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0)

function totals(tanks) {
  const km = round(sum(tanks, 'km'), 1)
  const litres = round(sum(tanks, 'litres'), 3)
  return litres > 0 ? { km, litres, kmpl: round(km / litres) } : null
}

/**
 * tanks     every full-tank-to-full-tank stretch, oldest first
 * confirmed all usable tanks together (the bike's real average), or null
 * recent    the last three usable tanks together, or null
 * pending   partial fills since the last full tank, waiting for the next one
 * estimate  rough average, only when there is no confirmed one yet
 */
export function computeMileage(fills = []) {
  const visits = toVisits(fills)
  const tanks = []
  let anchor = null
  let open = { litres: 0, fills: 0, missed: false }

  for (const v of visits) {
    open.litres += v.litres
    open.fills += v.fills
    open.missed = open.missed || v.missed
    if (!v.full) continue
    if (anchor != null && open.litres > 0) {
      const km = round(v.km - anchor, 1)
      const litres = round(open.litres, 3)
      tanks.push({
        fromKm: anchor, toKm: v.km, km, litres, fills: open.fills,
        missed: open.missed, kmpl: open.missed ? null : round(km / litres),
      })
    }
    anchor = v.km
    open = { litres: 0, fills: 0, missed: false }
  }

  const usable = tanks.filter((t) => !t.missed)
  const confirmed = totals(usable)
  const pending = open.fills > 0 ? { litres: round(open.litres, 3), fills: open.fills } : null

  // No confirmed figure yet: assume the rider refuels at about the same
  // level each time, so the fuel from the latest visit hasn't been used.
  let estimate = null
  if (!confirmed && visits.length > 1 && !visits.slice(1).some((v) => v.missed)) {
    const km = visits[visits.length - 1].km - visits[0].km
    const litres = sum(visits.slice(0, -1), 'litres')
    if (litres > 0) estimate = { km: round(km, 1), litres: round(litres, 3), kmpl: round(km / litres, 1) }
  }

  return { tanks, confirmed, recent: totals(usable.slice(-3)), pending, estimate }
}

/** What saving this fill would do, for the form's live preview. */
export function previewFill(fills, draft) {
  const others = fills.filter((f) => f.id !== draft.id)
  const after = computeMileage([...others, draft])
  const km = Number(draft.odometer_km)
  return {
    after,
    tank: draft.full_tank ? after.tanks.find((t) => t.toKm === km) || null : null,
  }
}

const day = (iso) => { const d = new Date(iso); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
const fmt = (n) => Number(n).toLocaleString('en-IN')

/** Things that look wrong about a fill. The rider can still save. */
export function checkFill(fills, draft) {
  const others = fills.filter((f) => f.id !== draft.id)
  const km = Number(draft.odometer_km)
  const on = day(draft.logged_at)
  const warnings = []

  const earlier = others.filter((f) => day(f.logged_at) < on).map((f) => Number(f.odometer_km))
  const later = others.filter((f) => day(f.logged_at) > on).map((f) => Number(f.odometer_km))
  const floor = earlier.length ? Math.max(...earlier) : null
  const ceiling = later.length ? Math.min(...later) : null
  if (floor != null && km < floor) warnings.push(`An earlier fill already reads ${fmt(floor)} km, which is higher than ${fmt(km)} km.`)
  if (ceiling != null && km > ceiling) warnings.push(`A later fill reads only ${fmt(ceiling)} km, which is lower than ${fmt(km)} km.`)
  if (warnings.length) return warnings

  const { tank } = previewFill(others, draft)
  if (tank?.kmpl != null) {
    const usual = computeMileage(others).confirmed?.kmpl
    const tooHigh = usual ? usual * 1.6 : 100
    const tooLow = usual ? usual * 0.5 : 5
    const compare = usual ? `, but your average is ${usual} km/l` : ''
    if (tank.kmpl > tooHigh) warnings.push(`This tank works out to ${tank.kmpl} km/l${compare}. Did you forget to log a fill? If so, switch on "I missed logging a fill".`)
    else if (tank.kmpl < tooLow) warnings.push(`This tank works out to only ${tank.kmpl} km/l${compare}. Check the litres and the odometer.`)
  }
  return warnings
}
