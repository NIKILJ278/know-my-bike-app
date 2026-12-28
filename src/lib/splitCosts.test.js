import test from 'node:test'
import assert from 'node:assert/strict'
import { balancesFor, settleUp, formatPaise } from './splitCosts.js'

const cost = (paid_by, amount, split_among) => ({ paid_by, amount, split_among })

test('splits a cost equally and says who pays whom', () => {
  const b = balancesFor([cost('a', 300, ['a', 'b', 'c'])])
  assert.deepEqual(b, { a: 20000, b: -10000, c: -10000 })
  assert.deepEqual(settleUp(b), [{ from: 'b', to: 'a', paise: 10000 }, { from: 'c', to: 'a', paise: 10000 }])
})

test('uneven amounts never lose a paisa', () => {
  const b = balancesFor([cost('c', '100.00', ['c', 'b', 'a']), cost('a', 0.05, ['a', 'b', 'c'])])
  assert.equal(Object.values(b).reduce((s, p) => s + p, 0), 0)
  const after = { ...b }
  settleUp(b).forEach(({ from, to, paise }) => { after[from] += paise; after[to] -= paise })
  assert.ok(Object.values(after).every((p) => p === 0))
})

test('someone who paid but is not sharing gets it all back', () => {
  assert.deepEqual(settleUp(balancesFor([cost('a', 90, ['b'])])), [{ from: 'b', to: 'a', paise: 9000 }])
})

test('a repayment clears the debt', () => {
  const b = balancesFor([cost('a', 100, ['a', 'b']), cost('b', 50, ['a'])])
  assert.deepEqual(settleUp(b), [])
})

test('debts that cancel out need no payment', () => {
  assert.deepEqual(settleUp(balancesFor([cost('a', 60, ['a', 'b']), cost('b', 60, ['a', 'b'])])), [])
})

test('shows paise only when there are some', () => {
  assert.equal(formatPaise(10000), '₹100')
  assert.equal(formatPaise(3334), '₹33.34')
})
