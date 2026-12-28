import test from 'node:test'
import assert from 'node:assert/strict'
import { nextDue } from './regularCosts.js'

const due = (y, m, d, frequency) => {
  const r = nextDue({ last_used_at: new Date(y, m - 1, d, 18).toISOString(), frequency })
  return [r.getFullYear(), r.getMonth() + 1, r.getDate()]
}

test('next due date', () => {
  assert.equal(nextDue({ last_used_at: null, frequency: 'monthly' }), null)
  assert.deepEqual(due(2026, 12, 28, 'weekly'), [2027, 1, 4])
  assert.deepEqual(due(2026, 12, 28, 'monthly'), [2027, 1, 28])
  assert.deepEqual(due(2027, 1, 31, 'monthly'), [2027, 2, 28])
  assert.deepEqual(due(2028, 2, 29, 'yearly'), [2029, 2, 28])
})
