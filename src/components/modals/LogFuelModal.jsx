import { useMemo, useState } from 'react'
import Sheet from '../Sheet.jsx'
import DateField from '../DateField.jsx'
import { toInputDate, fromInputDate } from '../../lib/format'
import { checkFill, previewFill } from '../../lib/mileage'

export default function LogFuelModal({ bikeName, fills = [], onClose, onSave, initial, tankCapacity, onSaveTankCapacity }) {
  const [litres, setLitres] = useState(initial?.litres != null ? String(initial.litres) : '')
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '')
  const [odometer, setOdometer] = useState(initial?.odometer_km != null ? String(initial.odometer_km) : '')
  const [fullTank, setFullTank] = useState(initial ? !!initial.full_tank : null) // asked every time: a wrong guess here skews the mileage
  const [missedFill, setMissedFill] = useState(!!initial?.missed_fill)
  const [date, setDate] = useState(toInputDate(initial?.logged_at))
  const [tank, setTank] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])

  const draft = useMemo(() => ({
    id: initial?.id,
    litres: Number(litres),
    odometer_km: Number(odometer),
    full_tank: fullTank,
    missed_fill: missedFill,
    logged_at: fromInputDate(date, initial?.logged_at),
  }), [initial, litres, odometer, fullTank, missedFill, date])
  const ready = draft.litres > 0 && draft.odometer_km > 0 && fullTank != null
  const preview = useMemo(() => (ready ? previewFill(fills, draft) : null), [ready, fills, draft])

  // Any change to the form means the warnings need checking again.
  const change = (set) => (v) => { set(v); setWarnings([]) }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!(draft.litres > 0)) return setError('Enter the litres you filled.')
    if (fullTank == null) return setError('Choose whether you filled the tank to the brim.')
    const capacity = tankCapacity || Number(tank) || null
    if (!tankCapacity && !capacity) return setError('Please enter your fuel tank capacity.')
    if (capacity && Number(litres) > capacity) {
      return setError(`${litres} L is more than your tank capacity (${capacity} L). Check the litres, or the tank capacity.`)
    }
    if (warnings.length === 0) {
      const found = checkFill(fills, draft)
      if (found.length) return setWarnings(found)
    }
    setBusy(true)
    if (!tankCapacity && capacity && onSaveTankCapacity) await onSaveTankCapacity(capacity)
    const { error } = await onSave({
      litres: draft.litres,
      amount: Number(amount),
      odometer_km: draft.odometer_km,
      full_tank: fullTank,
      missed_fill: missedFill,
      logged_at: draft.logged_at,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onClose()
  }

  return (
    <Sheet title={initial ? "Edit Fuel Fill" : "Log Fuel"} subtitle={`For ${bikeName}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <DateField value={date} onChange={change(setDate)} />
        {!tankCapacity && (
          <Field label="Fuel tank capacity (litres) *">
            <input className="input" type="number" step="0.1" min="0.5" max="100" inputMode="decimal" placeholder="11" value={tank} onChange={(e) => setTank(e.target.value)} required />
          </Field>
        )}
        <Field label="Litres *">
          <input className="input" type="number" step="any" min="0" inputMode="decimal" placeholder="0" value={litres} onChange={(e) => change(setLitres)(e.target.value)} required />
        </Field>
        <Field label="Amount (₹) *">
          <input className="input" type="number" step="0.01" min="0" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Odometer (km) *">
          <input className="input" type="number" step="0.1" min="0" inputMode="decimal" placeholder="Reading now" value={odometer} onChange={(e) => change(setOdometer)(e.target.value)} required />
        </Field>

        <div role="group" aria-labelledby="full-tank-label">
          <p id="full-tank-label" className="text-sm font-medium text-ink/70 dark:text-white/70 mb-2">Did you fill the tank to the brim? *</p>
          <div className="grid grid-cols-2 gap-3">
            <Choice selected={fullTank === true} onClick={() => change(setFullTank)(true)}>Yes, full tank</Choice>
            <Choice selected={fullTank === false} onClick={() => change(setFullTank)(false)}>No, partial</Choice>
          </div>
        </div>

        <div className="card flex items-center justify-between gap-4 px-4 py-4">
          <div>
            <p id="missed-fill-label" className="font-semibold">I missed logging a fill</p>
            <p className="text-sm text-ink/50 dark:text-white/50">Switch on if you refuelled before this and didn't log it. That tank is left out of your mileage.</p>
          </div>
          <Toggle checked={missedFill} onChange={change(setMissedFill)} labelledBy="missed-fill-label" />
        </div>

        {preview && <Preview preview={preview} litres={draft.litres} fullTank={fullTank} />}

        {warnings.length > 0 && (
          <div role="alert" className="rounded-2xl border border-amber px-4 py-3.5 text-sm">
            <p className="font-semibold mb-1">Check this fill</p>
            {warnings.map((w) => <p key={w}>{w}</p>)}
          </div>
        )}
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : warnings.length ? 'Save anyway' : initial ? 'Save Changes' : 'Save Fill'}</button>
      </form>
    </Sheet>
  )
}

function Field({ label, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-ink/70 dark:text-white/70 mb-2">{label}</label>
      {children}
    </div>
  )
}

function Preview({ preview, litres, fullTank }) {
  const { tank, after } = preview
  let text
  if (!fullTank) text = `${litres} L will be counted at your next full tank.`
  else if (!tank) text = 'This is your starting full tank. Your mileage appears at the next one.'
  else if (tank.missed) text = 'This tank is left out because a fill is missing. Your next full tank counts again.'
  else {
    return (
      <div className="card px-4 py-3.5">
        <p className="font-display font-extrabold text-lg">{tank.kmpl} km/l on this tank</p>
        <p className="text-sm text-ink/50 dark:text-white/50">{tank.km} km ÷ {tank.litres} L from {tank.fills} fill{tank.fills === 1 ? '' : 's'}</p>
        <p className="text-sm text-ink/50 dark:text-white/50">New average: {after.confirmed.kmpl} km/l</p>
      </div>
    )
  }
  return <p className="card px-4 py-3.5 text-sm">{text}</p>
}

function Choice({ selected, onClick, children }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={`tap rounded-2xl border py-3.5 font-semibold text-sm ${selected ? 'bg-ink text-white border-ink dark:bg-white dark:text-ink dark:border-white' : 'border-black/10 dark:border-white/15'}`}>
      {children}
    </button>
  )
}

function Toggle({ checked, onChange, labelledBy }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={`shrink-0 w-12 h-7 rounded-full relative tap transition-colors ${checked ? 'bg-amber' : 'bg-black/15 dark:bg-white/20'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}
