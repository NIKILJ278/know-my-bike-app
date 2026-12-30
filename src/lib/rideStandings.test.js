import test from 'node:test'
import assert from 'node:assert/strict'
import { computeStandings, createBehindTracker, distanceKm, nextStop, routeProgressKm } from './rideStandings.js'

// Around Bengaluru: 0.009° of latitude is about 1 km.
const KM = 1 / 111.19
const at = (userId, northKm, extra = {}) => ({ userId, lat: 13 + northKm * KM, lng: 77.6, ...extra })
const stop = (label, northKm) => ({ label, lat: 13 + northKm * KM, lng: 77.6 })
const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) < tol, `${a} is not close to ${b}`)

test('distance is right for a known pair', () => {
  near(distanceKm({ lat: 12.9716, lng: 77.5946 }, { lat: 13.0827, lng: 80.2707 }), 290, 2)
})

test('with stops, the rider furthest along leads', () => {
  const s = computeStandings([at('a', 8), at('b', 5), at('c', 7.5)], [stop('Start', 0), stop('End', 20)])
  assert.equal(s.leaderId, 'a')
  assert.ok(s.ordered)
  near(s.gaps.a, 0); near(s.gaps.b, 3); near(s.gaps.c, 0.5)
})

test('riders still on the way to the first stop are ranked too', () => {
  const s = computeStandings([at('a', -1), at('b', -4)], [stop('Start', 0), stop('End', 20)])
  assert.equal(s.leaderId, 'a')
  near(s.gaps.b, 3)
})

test('riders past the last stop are ranked too', () => {
  assert.ok(routeProgressKm(at('a', 23), [stop('Start', 0), stop('End', 20)]) > 22.9)
})

test('one stop only: closest to it leads', () => {
  const s = computeStandings([at('a', 2), at('b', 6)], [stop('End', 10)])
  assert.equal(s.leaderId, 'b')
  near(s.gaps.a, 4)
})

test('without stops, travel direction decides who is behind', () => {
  const north = computeStandings([at('a', 0, { heading: 2, speedKmh: 60 }), at('b', 3, { heading: 358, speedKmh: 55 })])
  assert.equal(north.leaderId, 'b')
  near(north.gaps.a, 3)
  const south = computeStandings([at('a', 0, { heading: 180, speedKmh: 60 }), at('b', 3, { heading: 180, speedKmh: 55 })])
  assert.equal(south.leaderId, 'a')
  near(south.gaps.b, 3)
})

test('the order survives a halt', () => {
  const moving = computeStandings([at('a', 0, { heading: 0, speedKmh: 60 }), at('b', 3, { heading: 0, speedKmh: 60 })])
  const halted = computeStandings([at('a', 0, { speedKmh: 0 }), at('b', 3, { speedKmh: 0 })], [], moving.axis)
  assert.ok(halted.ordered)
  assert.equal(halted.leaderId, 'b')
})

test('no stops and nobody moving: measures distance from the group, not order', () => {
  const s = computeStandings([at('a', 0), at('b', 0.1), at('c', 5)])
  assert.equal(s.ordered, false)
  near(s.gaps.c, 4.9)
  assert.ok(s.gaps.a < 0.2)
})

test('riders side by side on an out-and-back route are not called behind', () => {
  const stops = [stop('Home', 0), stop('Hill', 20), { ...stop('Home again', 0), lng: 77.6005 }]
  const s = computeStandings([{ userId: 'a', lat: 13 + 5 * KM, lng: 77.6 }, { userId: 'b', lat: 13 + 5 * KM, lng: 77.6005 }], stops)
  assert.ok(Math.max(s.gaps.a, s.gaps.b) < 0.2)
})

test('next stop skips the ones already passed', () => {
  const stops = [stop('A', 0), stop('B', 10), stop('C', 20)]
  assert.equal(nextStop(at('x', -3), stops).stop.label, 'A')
  assert.equal(nextStop(at('x', 4), stops).stop.label, 'B')
  near(nextStop(at('x', 4), stops).km, 6)
  assert.equal(nextStop(at('x', 12), stops).stop.label, 'C')
  assert.equal(nextStop(at('x', 20), stops), null)
  assert.equal(nextStop(at('x', 0), []), null)
})

test('alerts once, only after staying back, and again after catching up', () => {
  const t = createBehindTracker()
  assert.deepEqual(t.update({ a: 0, b: 2.4 }, 0).newlyBehind, [])
  assert.deepEqual(t.update({ a: 0, b: 2.4 }, 10_000).newlyBehind, [])
  assert.deepEqual(t.update({ a: 0, b: 2.5 }, 20_000).newlyBehind, ['b'])
  assert.deepEqual(t.update({ a: 0, b: 2.6 }, 30_000).newlyBehind, [])
  assert.ok(t.update({ a: 0, b: 1.8 }, 40_000).behind.has('b')) // closer, but not caught up yet
  assert.equal(t.update({ a: 0, b: 1.2 }, 50_000).behind.size, 0)
  t.update({ a: 0, b: 2.1 }, 60_000)
  assert.deepEqual(t.update({ a: 0, b: 2.1 }, 80_000).newlyBehind, ['b'])
})

test('a single bad GPS fix does not alert', () => {
  const t = createBehindTracker()
  t.update({ b: 9 }, 0)
  t.update({ b: 0.3 }, 10_000)
  assert.deepEqual(t.update({ b: 9 }, 25_000).newlyBehind, [])
})
