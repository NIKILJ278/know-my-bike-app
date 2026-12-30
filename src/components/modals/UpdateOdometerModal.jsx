import { useState } from 'react'
import Sheet from '../Sheet.jsx'

export default function UpdateOdometerModal({ bike, onClose, onSave }) {
  const current = Number(bike.odometer_km || 0)
  const [reading, setReading] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const value = Number(reading)
  const warning = reading === '' ? ''
    : value < current ? `That's lower than the ${current.toLocaleString('en-IN')} km shown now. Save it only if the current number is wrong.`
      : value - current > 2000 ? `That's ${(value - current).toLocaleString('en-IN')} km more than now. Check for an extra digit.`
        : ''

  const submit = async (e) => {
    e.preventDefault()
    if (warning && !confirmed) return setConfirmed(true)
    setError(''); setBusy(true)
    const { error } = await onSave(value)
    setBusy(false)
    if (error) return setError(error.message)
    onClose()
  }

  return (
    <Sheet title="Update odometer" subtitle={`For ${bike.name}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label htmlFor="odometer-reading" className="block text-sm font-medium text-ink/70 dark:text-white/70 -mb-2">Reading on your bike right now (km)</label>
        <input id="odometer-reading" className="input" type="number" step="0.1" min="0" inputMode="decimal" placeholder={String(current)}
          value={reading} onChange={(e) => { setReading(e.target.value); setConfirmed(false) }} required autoFocus />
        <p className="text-sm text-ink/50 dark:text-white/50">
          {bike.odometer_estimated
            ? 'The number shown now includes GPS distance, so it is an estimate. Your reading replaces it.'
            : 'This replaces the number shown now. Your fuel logs and mileage are not changed.'}
        </p>
        {confirmed && warning && <p role="alert" className="text-sm text-amber-dark dark:text-amber">{warning}</p>}
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : confirmed && warning ? 'Save anyway' : 'Save reading'}</button>
      </form>
    </Sheet>
  )
}
