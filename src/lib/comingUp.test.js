import test from 'node:test'
import assert from 'node:assert/strict'
import { comingUp } from './comingUp.js'

const day = (offset) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('overdue comes first, then dates, then distances', () => {
  const items = comingUp({
    odometerKm: 1000,
    reminders: [
      { id: 'far', title: 'Chain', due_km: 1500 },
      { id: 'soon', title: 'Oil', due_date: day(5) },
      { id: 'late', title: 'Air filter', due_km: 900 },
      { id: 'done', title: 'Tyres', due_km: 100, done: true },
    ],
    documents: [
      { id: 'puc', doc_type: 'PUC', expiry_date: day(2) },
      { id: 'ins', doc_type: 'Insurance', expiry_date: day(200) },
      { id: 'rc', doc_type: 'RC', expiry_date: null },
    ],
  })
  assert.deepEqual(items.map((i) => i.id), ['late', 'puc', 'soon', 'far'])
  assert.deepEqual(items.map((i) => i.when), ['Due 100 km ago', 'Expires in 2 days', 'Due in 5 days', 'In 500 km'])
})

test('a document is still valid on its last day', () => {
  const [today] = comingUp({ documents: [{ id: 'a', doc_type: 'PUC', expiry_date: day(0) }] })
  assert.equal(today.overdue, false)
  assert.equal(today.when, 'Expires today')
  const [gone] = comingUp({ documents: [{ id: 'a', doc_type: 'PUC', expiry_date: day(-1) }] })
  assert.equal(gone.overdue, true)
})
