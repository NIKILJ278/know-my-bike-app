/**
 * Running cost per km, over the distance the fuel log covers. Dividing by the
 * whole odometer would count km ridden before the rider started logging.
 * The first fill only sets the starting point: its fuel is burnt before the
 * next one, but the km before it are unknown.
 */
export function costPerKm(fuel, expenses) {
  let km = 0
  let spend = 0
  for (const bikeId of new Set(fuel.map((f) => f.bike_id))) {
    const fills = fuel.filter((f) => f.bike_id === bikeId && Number(f.odometer_km) > 0)
      .sort((a, b) => Number(a.odometer_km) - Number(b.odometer_km))
    if (fills.length < 2) continue
    const distance = Number(fills.at(-1).odometer_km) - Number(fills[0].odometer_km)
    if (distance <= 0) continue
    km += distance
    const costs = [...fills.slice(0, -1), ...expenses.filter((e) => e.bike_id === bikeId)]
    spend += costs.reduce((sum, c) => sum + Number(c.amount || 0), 0)
  }
  return km > 0 ? spend / km : null
}
