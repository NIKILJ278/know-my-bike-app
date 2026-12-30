import { useState } from 'react'
import Sheet from '../Sheet.jsx'
import { formatPaise } from '../../lib/splitCosts'

export default function AddRideExpenseModal({ riders, userId, onClose, onSave }) {
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [sharing, setSharing] = useState(() => new Set(riders.map((r) => r.user_id)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const toggle = (id) => setSharing((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const submit = async (e) => {
    e.preventDefault()
    setError(''); setBusy(true)
    const { error } = await onSave({ description: description.trim(), amount: Number(amount), split_among: [...sharing] })
    setBusy(false)
    if (error) return setError(error.message)
    onClose()
  }

  const each = sharing.size ? Math.round((Number(amount) * 100) / sharing.size) : 0

  return (
    <Sheet title="Add a ride cost" subtitle="Something you paid for the group" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div>
          <label htmlFor="ride-cost-what" className="block text-sm font-medium text-ink/70 dark:text-white/70 mb-2">What was it? *</label>
          <input id="ride-cost-what" className="input" placeholder="e.g. Lunch, toll, petrol" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={80} required />
        </div>
        <div>
          <label htmlFor="ride-cost-amount" className="block text-sm font-medium text-ink/70 dark:text-white/70 mb-2">Amount you paid (₹) *</label>
          <input id="ride-cost-amount" className="input" type="number" min="0.01" max="9999999" step="0.01" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div>
          <p className="text-sm font-medium text-ink/70 dark:text-white/70 mb-2">Split equally between</p>
          <div className="flex flex-wrap gap-2">
            {riders.map((r) => {
              const on = sharing.has(r.user_id)
              return (
                <button
                  type="button" key={r.user_id} onClick={() => toggle(r.user_id)} aria-pressed={on}
                  className={`chip ${on ? 'bg-ink text-white border-ink dark:bg-white dark:text-ink dark:border-white' : 'border-black/10 dark:border-white/15'}`}
                >{r.user_id === userId ? 'You' : r.username || 'Rider'}</button>
              )
            })}
          </div>
          <p className="text-sm text-ink/50 dark:text-white/50 mt-2">
            {sharing.size === 0 ? 'Choose at least one rider.' : each > 0 ? `About ${formatPaise(each)} each` : 'Only riders who joined can share a cost.'}
          </p>
        </div>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button className="btn-primary" disabled={busy || !description.trim() || sharing.size === 0}>{busy ? 'Saving…' : 'Save Cost'}</button>
      </form>
    </Sheet>
  )
}
