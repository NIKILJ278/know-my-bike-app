import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDistanceMeter } from './odometer.js'

const M = 1 / 111195 // degrees of latitude per metre
const fix = (metres, seconds, accuracy = 8) => ({ lat: 12.97 + metres * M, lng: 77.59, accuracy, fixAt: seconds * 1000 })

test('adds up a steady ride', () => {
  const meter = createDistanceMeter()
  for (let s = 0; s <= 600; s++) meter.add(fix(s * 12.5, s)) // 45 km/h for 10 minutes
  assert.ok(Math.abs(meter.km - 7.5) < 0.03, `${meter.km}`)
})

test('ignores wobble while parked, vague fixes and GPS jumps', () => {
  const meter = createDistanceMeter()
  for (let s = 0; s < 300; s++) meter.add(fix(s % 2 ? 7 : 0, s))
  assert.equal(meter.km, 0)
  meter.add(fix(400, 301, 90))
  assert.equal(meter.km, 0)
  meter.add(fix(5000, 302))
  meter.add(fix(0, 303))
  assert.equal(meter.km, 0)
  meter.add(fix(30, 306))
  assert.ok(Math.abs(meter.km - 0.03) < 0.001)
})

test('continues from a restored ride', () => {
  assert.equal(createDistanceMeter(12.3).km, 12.3)
})
