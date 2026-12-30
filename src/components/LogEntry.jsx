import { useState } from 'react'
import { useBikes } from '../context/BikeContext'
import { useTable } from '../hooks/useTable'
import Sheet from './Sheet.jsx'
import LogFuelModal from './modals/LogFuelModal.jsx'
import LogExpenseModal from './modals/LogExpenseModal.jsx'
import LogTripModal from './modals/LogTripModal.jsx'
import AddReminderModal from './modals/AddReminderModal.jsx'
import { BellIcon, ChevronRightIcon, FuelIcon, NoteIcon, PinIcon } from './icons/Icon.jsx'

const KINDS = [
  { kind: 'fuel', label: 'Fuel', hint: 'Litres, price and odometer', icon: FuelIcon },
  { kind: 'expense', label: 'Expense', hint: 'Service, repair, insurance and more', icon: NoteIcon },
  { kind: 'trip', label: 'Trip', hint: 'Start and end odometer', icon: PinIcon },
  { kind: 'reminder', label: 'Reminder', hint: 'By date or by odometer', icon: BellIcon, ownerOnly: true },
]

/** Adding anything to the bike, from any tab. `kind` skips the first question. */
export default function LogEntry({ kind: startKind, onClose }) {
  const { activeBike, isOwner } = useBikes()
  const [kind, setKind] = useState(startKind)
  if (!activeBike) return null

  if (kind) return <Form kind={kind} bike={activeBike} onClose={onClose} />
  return (
    <Sheet title={`Add to ${activeBike.name}`} onClose={onClose}>
      <div className="list">
        {KINDS.filter((k) => isOwner || !k.ownerOnly).map(({ kind: k, label, hint, icon: Icon }) => (
          <button key={k} onClick={() => setKind(k)} className="row tap">
            <Icon size={22} className="shrink-0" />
            <span className="flex-1"><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{hint}</span></span>
            <ChevronRightIcon />
          </button>
        ))}
      </div>
    </Sheet>
  )
}

const TABLE = { fuel: 'fuel_logs', expense: 'expenses', trip: 'trips', reminder: 'reminders' }

function Form({ kind, bike, onClose }) {
  const { updateBike, refreshBikes } = useBikes()
  const table = useTable(TABLE[kind], bike.id, { column: kind === 'reminder' ? 'created_at' : 'logged_at', ascending: false })

  const save = async (row) => {
    const result = await table.add(row)
    // Fuel and trips move the bike's odometer and mileage in the database.
    if (!result.error && (kind === 'fuel' || kind === 'trip')) refreshBikes()
    return result
  }

  const common = { bikeName: bike.name, onClose, onSave: save }
  if (kind === 'fuel') return <LogFuelModal {...common} fills={table.rows} tankCapacity={bike.tank_capacity_l} onSaveTankCapacity={(v) => updateBike(bike.id, { tank_capacity_l: v })} />
  if (kind === 'expense') return <LogExpenseModal {...common} />
  if (kind === 'trip') return <LogTripModal {...common} startOdometer={bike.odometer_km} />
  return <AddReminderModal {...common} />
}
