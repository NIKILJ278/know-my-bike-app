import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeMileage, previewFill, checkFill } from './mileage.js'

let n = 0
const fill = (odometer_km, litres, full_tank, extra = {}) => ({ id: `f${++n}`, odometer_km, litres, full_tank, logged_at: '2026-12-01T06:30:00Z', ...extra })

// Made-up log: partial fills before, between and right up to full tanks.
const MIXED = [
  [1000, 6], [1120, 4], [1250, 8, true], [1400, 5], [1650, 7, true], [1800, 1], [1950, 5], [2150, 9.5, true],
].map(([km, l, full]) => fill(km, l, !!full))

test('mixed log: every litre between full tanks counts', () => {
  const m = computeMileage(MIXED)
  assert.deepEqual(m.confirmed, { km: 900, litres: 27.5, kmpl: 32.73 })
  assert.deepEqual(m.tanks.map((t) => t.kmpl), [33.33, 32.26])
  assert.equal(m.pending, null)
})

test('a 1 litre fill waits, then counts at the next full tank', () => {
  const full = [fill(1000, 10, true), fill(1300, 10, true)]
  const oneLitre = fill(1330, 1, false)
  const waiting = computeMileage([...full, oneLitre])
  assert.equal(waiting.confirmed.kmpl, 30)
  assert.deepEqual(waiting.pending, { litres: 1, fills: 1 })

  const closed = computeMileage([...full, oneLitre, fill(1600, 9, true)])
  assert.deepEqual(closed.tanks[1], { fromKm: 1300, toKm: 1600, km: 300, litres: 10, fills: 2, missed: false, kmpl: 30 })
  assert.deepEqual(closed.confirmed, { km: 600, litres: 20, kmpl: 30 })
})

test('topping up again at the same odometer is part of the same visit', () => {
  const m = computeMileage([fill(0, 5, true), fill(300, 9, true), fill(300, 1, true), fill(600, 10, true)])
  assert.deepEqual(m.tanks.map((t) => t.litres), [10, 10])
  assert.equal(m.confirmed.kmpl, 30)
})

test('a tank with a missed fill is left out', () => {
  const m = computeMileage([fill(0, 5, true), fill(300, 10, true), fill(900, 10, true, { missed_fill: true }), fill(1200, 10, true)])
  assert.deepEqual(m.tanks.map((t) => t.kmpl), [30, null, 30])
  assert.equal(m.confirmed.kmpl, 30)
})

test('before two full tanks there is only an estimate', () => {
  const m = computeMileage([fill(0, 5, false), fill(150, 5, false), fill(300, 5, false)])
  assert.equal(m.confirmed, null)
  assert.equal(m.estimate.kmpl, 30)
  assert.equal(computeMileage([fill(100, 5, true)]).estimate, null)
  assert.equal(computeMileage([]).confirmed, null)
})

test('preview works for new fills and edits', () => {
  const logs = [fill(0, 5, true), fill(300, 10, true)]
  assert.equal(previewFill(logs, { odometer_km: 600, litres: 12, full_tank: true }).tank.kmpl, 25)
  assert.equal(previewFill(logs, { ...logs[1], litres: 12 }).tank.kmpl, 25)
  assert.equal(previewFill(logs, { odometer_km: 400, litres: 1, full_tank: false }).tank, null)
})

test('checks catch typos and forgotten fills but not normal ones', () => {
  const logs = [fill(1000, 5, true, { logged_at: '2026-12-01T06:30:00Z' }), fill(1300, 10, true, { logged_at: '2026-12-05T06:30:00Z' })]
  const on = (odometer_km, litres, logged_at = '2026-12-10T06:30:00Z') => checkFill(logs, { odometer_km, litres, full_tank: true, logged_at })
  assert.equal(on(1600, 10).length, 0)
  assert.match(on(160, 10)[0], /earlier fill/)
  assert.match(on(1600, 10, '2026-12-03T06:30:00Z')[0], /later fill/)
  assert.match(on(1900, 10)[0], /forget to log/)
  assert.match(on(1350, 10)[0], /Check the litres/)
})
