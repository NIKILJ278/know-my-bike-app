import { useState } from 'react'
import Sheet from '../Sheet.jsx'
import { EXPENSE_CATEGORIES } from './LogExpenseModal.jsx'

const FREQUENCIES = [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']]

export default function RegularCostModal({ bikeName, initial, onClose, onSave, onDelete }) {
  const [label, setLabel] = useState(initial?.label || '')
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '')
  const [category, setCategory] = useState(initial?.category || 'Other')
  const [frequency, setFrequency] = useState(initial?.frequency || 'monthly')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (action) => {
    setError(''); setBusy(true)
    const { error } = await action()
    setBusy(false)
    if (error) return setError(error.message)
    onClose()
  }

  const submit = (e) => {
    e.preventDefault()
    run(() => onSave({ label: label.trim(), amount: Number(amount), category, frequency }))
  }

  return (
    <Sheet title={initial ? 'Edit Regular Cost' : 'Add Regular Cost'} subtitle={`For ${bikeName}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div>
          <label htmlFor="cost-name" className="block text-sm font-medium text-ink/70 dark:text-white/70 mb-2">Name *</label>
          <input id="cost-name" className="input" placeholder="e.g. Bike EMI" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required />
        </div>
        <div>
          <label htmlFor="cost-amount" className="block text-sm font-medium text-ink/70 dark:text-white/70 mb-2">Amount (₹) *</label>
          <input id="cost-amount" className="input" type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <Choice label="How often" options={FREQUENCIES} value={frequency} onChange={setFrequency} />
        <Choice label="Category" options={EXPENSE_CATEGORIES.map((c) => [c, c])} value={category} onChange={setCategory} />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button className="btn-primary" disabled={busy || !label.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        {initial && (
          <button type="button" disabled={busy} onClick={() => run(onDelete)} className="text-sm text-red-500 font-semibold">
            Delete regular cost
          </button>
        )}
      </form>
    </Sheet>
  )
}

function Choice({ label, options, value, onChange }) {
  return (
    <div>
      <p className="text-sm font-medium text-ink/70 dark:text-white/70 mb-2">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([key, text]) => (
          <button
            type="button" key={key} onClick={() => onChange(key)} aria-pressed={value === key}
            className={`chip ${value === key ? 'bg-ink text-white border-ink dark:bg-white dark:text-ink dark:border-white' : 'border-black/10 dark:border-white/15'}`}
          >{text}</button>
        ))}
      </div>
    </div>
  )
}
