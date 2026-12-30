// All names, numbers and dates here are made up.
import assert from 'node:assert/strict'
import test from 'node:test'
import { costPerKm } from './costPerKm.js'
import { safeFilename, toCSV } from './csv.js'
import { buildExpiryNotices } from './expiryNotices.js'
import { claimLocalData, clearLocalData } from './localData.js'
import { passwordProblem } from './password.js'
import { storagePath } from './storagePath.js'

test('finds a vault file from a path or an old saved link', () => {
  assert.equal(storagePath('rider-a/doc.jpg', 'vault-files'), 'rider-a/doc.jpg')
  assert.equal(storagePath('https://x.example/storage/v1/object/sign/vault-files/rider-a/my%20doc.jpg?token=abc', 'vault-files'), 'rider-a/my doc.jpg')
  assert.equal(storagePath('https://x.example/storage/v1/object/public/bike-photos/rider-a/b.jpg', 'vault-files'), null)
  assert.equal(storagePath('https://elsewhere.example/doc.jpg', 'vault-files'), null)
  assert.equal(storagePath(null, 'vault-files'), null)
})

test('exported text cannot run as a spreadsheet formula', () => {
  const csv = toCSV([{ id: '1', bike_id: 'b', note: '=HYPERLINK("http://x")', amount: -5 }, { note: 'chain, sprocket', amount: 12.5 }])
  assert.equal(csv, 'note,amount\n"\'=HYPERLINK(""http://x"")",-5\n"chain, sprocket",12.5')
  assert.equal(safeFilename('../My/Bike: 1-fuel.csv'), '-My-Bike- 1-fuel.csv')
  assert.equal(safeFilename('मेरी बाइक-fuel.csv'), 'मेरी बाइक-fuel.csv')
})

test('expiry warnings fire three days ahead, or the next morning if that has passed', () => {
  const now = new Date(2030, 0, 10, 12)
  const at = (expiry_date) => buildExpiryNotices([{ id: 'd', doc_type: 'PUC', expiry_date }], [], now)
    .map((n) => [n.schedule.at.getDate(), n.schedule.at.getHours(), n.body])
  assert.deepEqual(at('2030-01-20'), [[17, 9, 'Expires in 3 days. Check your Vault.']])
  assert.deepEqual(at('2030-01-12'), [[11, 9, 'Expires tomorrow. Check your Vault.']])
  assert.deepEqual(at('2030-01-11'), [[11, 9, 'Expires today. Check your Vault.']])
  assert.deepEqual(at('2030-01-10'), [])
  assert.deepEqual(at('2029-12-01'), [])
  assert.equal(buildExpiryNotices([], [{ id: 'r', title: 'Oil', due_date: '2030-01-20', done: true }], now).length, 0)
})

test('cost per km covers only the distance that was logged', () => {
  const fuel = [
    { bike_id: 'a', odometer_km: 10000, amount: 500 },
    { bike_id: 'a', odometer_km: 10400, amount: 600 },
    { bike_id: 'b', odometer_km: 50, amount: 100 },
  ]
  assert.equal(costPerKm(fuel, [{ bike_id: 'a', amount: 300 }]), 2)
  assert.equal(costPerKm(fuel.slice(2), []), null)
})

test('new passwords need 8 characters and a match', () => {
  assert.match(passwordProblem('short', 'short'), /at least 8/)
  assert.match(passwordProblem('longenough', 'different'), /match/)
  assert.equal(passwordProblem('longenough', 'longenough'), '')
})

test("another account never inherits this phone's saved data", () => {
  const store = new Map()
  globalThis.localStorage = new Proxy({
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
  }, { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) })
  store.set('kmb-cache:bikes', JSON.stringify([{ owner_id: 'rider-a' }])) // from an older app version
  store.set('kmb-cache:documents:1', '[]')
  store.set('theme', 'dark')
  assert.equal(claimLocalData('rider-a'), false)
  assert.ok(store.has('kmb-cache:documents:1'))
  assert.equal(claimLocalData('rider-b'), true)
  assert.ok(!store.has('kmb-cache:documents:1'))
  clearLocalData()
  assert.deepEqual([...store.keys()], ['theme'])
})
