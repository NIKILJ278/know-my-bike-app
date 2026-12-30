import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useBikes } from '../context/BikeContext'
import { useTable } from '../hooks/useTable'
import { useBikePeople } from '../hooks/useBikePeople'
import SosButton from '../components/SosButton.jsx'
import Sheet from '../components/Sheet.jsx'
import BikeDash from '../components/BikeDash.jsx'
import BikeInvites from '../components/BikeInvites.jsx'
import { Tick } from '../components/SelectionBar.jsx'
import AddBikeModal from '../components/modals/AddBikeModal.jsx'
import UpdateOdometerModal from '../components/modals/UpdateOdometerModal.jsx'
import MileageSheet from '../components/modals/MileageSheet.jsx'
import ShareBikeModal from '../components/modals/ShareBikeModal.jsx'
import { computeMileage } from '../lib/mileage'
import { costPerKm } from '../lib/costPerKm'
import { comingUp } from '../lib/comingUp'
import { formatINR, formatDay } from '../lib/format'
import { formatOdometer } from '../lib/odometer'
import { iconFor } from '../lib/categoryVisual'
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from '../components/icons/Icon.jsx'

const NEWEST_FIRST = { column: 'logged_at', ascending: false }
const sum = (rows) => rows.reduce((s, r) => s + Number(r.amount || 0), 0)
const thisMonth = (r) => {
  const d = new Date(r.logged_at), now = new Date()
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
}

export default function Garage() {
  const { bikes, activeBike, isOwner, setActiveBikeId, addBike, updateBike, addOdometerReading, refreshBikes } = useBikes()
  const { openLog } = useOutletContext()
  const [modal, setModal] = useState(null)
  const [reminderError, setReminderError] = useState('')

  const fuel = useTable('fuel_logs', activeBike?.id, NEWEST_FIRST)
  const expenses = useTable('expenses', activeBike?.id, NEWEST_FIRST)
  const reminders = useTable('reminders', activeBike?.id, { column: 'created_at', ascending: true })
  // A shared bike's documents stay with its owner.
  const documents = useTable('documents', isOwner ? activeBike?.id : null)

  const { people, nameOf, invite, remove } = useBikePeople(activeBike?.id)
  const riders = people.filter((p) => p.role === 'rider' && p.status === 'joined')
  const ownerName = people.find((p) => p.role === 'owner')?.username

  const mileage = useMemo(() => computeMileage(fuel.rows), [fuel.rows])
  const perKm = useMemo(() => costPerKm(fuel.rows, expenses.rows), [fuel.rows, expenses.rows])
  const latest = useMemo(() => [
    ...fuel.rows.map((r) => ({ ...r, title: `${r.litres} L of fuel`, category: 'Fuel' })),
    ...expenses.rows.map((r) => ({ ...r, title: r.note || r.category })),
  ].sort((a, b) => new Date(b.logged_at) - new Date(a.logged_at)).slice(0, 3), [fuel.rows, expenses.rows])

  if (!activeBike) return null

  const closeModal = () => setModal(null)
  const logs = [...fuel.rows, ...expenses.rows]
  const monthSpend = sum(logs.filter(thisMonth))
  const budget = Number(activeBike.monthly_budget) || null
  const over = budget && monthSpend > budget
  const due = comingUp({ reminders: reminders.rows, documents: documents.rows, odometerKm: activeBike.odometer_km })

  const finishReminder = async (id) => {
    const { error } = await reminders.update(id, { done: true })
    setReminderError(error ? 'Could not update that reminder. Check your connection and try again.' : '')
  }

  return (
    <>
      <header className="safe-top px-4">
        <div className="flex items-center gap-3 pt-4 pb-3">
          <div className="flex-1 min-w-0">
            <h1 className="text-[1.75rem] leading-none font-display font-semibold">
              <button onClick={() => setModal('bikes')} className="tap max-w-full flex items-center gap-1 py-1">
                <span className="truncate">{activeBike.name}</span>
                <ChevronDownIcon size={24} className="shrink-0" />
                <span className="sr-only">Switch bike</span>
              </button>
            </h1>
            {activeBike.make && activeBike.make !== activeBike.name && <p className="text-[15px] text-muted truncate">{activeBike.make}</p>}
          </div>
          <SosButton />
        </div>
      </header>

      <BikeDash bike={activeBike} mileage={mileage} onOdometer={() => setModal('odometer')} onMileage={() => setModal('mileage')} />

      <div className="px-4 pt-4 flex flex-col gap-6">
        <BikeInvites />

        <div className="list">
          <button disabled={!isOwner} onClick={() => setModal('budget')} className="row tap">
            <span className="flex-1">
              <span className="block">Spent this month</span>
              <span className={`block text-sm ${over ? 'text-alert font-medium' : 'text-muted'}`}>
                {over ? `${formatINR(monthSpend - budget)} over your ${formatINR(budget)} budget`
                  : budget ? `${formatINR(budget - monthSpend)} left of ${formatINR(budget)}`
                    : isOwner ? 'Set a monthly budget' : 'Fuel and expenses'}
              </span>
            </span>
            <Figure>{formatINR(monthSpend)}</Figure>
          </button>
          <div className="row">
            <span className="flex-1">
              <span className="block">Running cost</span>
              <span className="block text-sm text-muted">{perKm ? `${formatINR(sum(logs))} spent in all` : 'Shows after your second fuel fill'}</span>
            </span>
            {perKm && <Figure>₹{perKm.toFixed(2)} <span className="text-sm font-normal text-muted">/km</span></Figure>}
          </div>
        </div>

        <section>
          <SectionHead title="Coming up" action={isOwner && <button onClick={() => openLog('reminder')} className="tap text-link font-medium py-1">Add reminder</button>} />
          {reminderError && <p role="alert" className="text-sm text-alert mb-2">{reminderError}</p>}
          <div className="list">
            {due.length === 0 && <p className="row text-muted">Nothing due. Service reminders and expiring papers show here.</p>}
            {due.map((item) => (
              <div key={item.id} className="row">
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{item.title}</p>
                  <p className={`text-sm ${item.overdue ? 'text-alert font-medium' : 'text-muted'}`}>{item.when}</p>
                </div>
                {item.reminder
                  ? <button onClick={() => finishReminder(item.id)} aria-label={`Mark ${item.title} done`} className="tap h-10 px-4 rounded-lg border border-line font-medium">Done</button>
                  : <Link to="/vault" className="tap h-10 px-4 rounded-lg border border-line font-medium flex items-center">Open</Link>}
              </div>
            ))}
          </div>
        </section>

        <div className="list">
          <LinkRow to="/vault" title="Vault" value={isOwner ? (documents.rows.length ? `${documents.rows.length} document${documents.rows.length === 1 ? '' : 's'}` : 'RC, insurance, PUC') : 'Owner only'} />
          <LinkRow to="/ask-ai" title="Ask AI" value="Service, mileage, faults" />
          <button onClick={() => setModal('share')} className="row tap">
            <span className="flex-1">{isOwner ? 'Shared with' : 'Shared by'}</span>
            <span className="text-muted truncate max-w-[55%]">
              {!isOwner ? ownerName || 'Another rider' : riders.length ? riders.map((r) => r.username || 'A rider').join(', ') : 'Nobody yet'}
            </span>
            <ChevronRightIcon />
          </button>
        </div>

        <section>
          <SectionHead title="Latest in the logbook" action={latest.length > 0 && <Link to="/logbook" className="tap text-link font-medium py-1">See all</Link>} />
          <div className="list">
            {latest.length === 0 && <button onClick={() => openLog('fuel')} className="row tap text-link font-medium">Log your first fuel fill</button>}
            {latest.map((r) => {
              const Icon = iconFor(r.category)
              const by = nameOf(r.logged_by)
              return (
                <div key={r.id} className="row">
                  <Icon size={20} className="text-muted shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{r.title}</p>
                    <p className="text-sm text-muted">{formatDay(r.logged_at)}{by ? `, ${by === 'You' ? 'by you' : `by ${by}`}` : ''}</p>
                  </div>
                  <Figure>{formatINR(r.amount)}</Figure>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {modal === 'bikes' && (
        <Sheet title="Your bikes" onClose={closeModal}>
          <div className="list">
            {bikes.map((b) => (
              <button key={b.id} onClick={() => { setActiveBikeId(b.id); closeModal() }} aria-current={b.id === activeBike.id} className="row tap">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{b.name}</span>
                  <span className="block text-sm text-muted">{formatOdometer(b)}</span>
                </span>
                {b.id === activeBike.id && <Tick on />}
              </button>
            ))}
            <button onClick={() => setModal('addBike')} className="row tap text-link font-medium"><PlusIcon /> Add a bike</button>
          </div>
        </Sheet>
      )}
      {modal === 'odometer' && <UpdateOdometerModal bike={activeBike} onClose={closeModal} onSave={(km) => addOdometerReading(activeBike.id, km)} />}
      {modal === 'mileage' && <MileageSheet bikeName={activeBike.name} mileage={mileage} onClose={closeModal} />}
      {modal === 'addBike' && <AddBikeModal onClose={closeModal} onSave={(row) => addBike(row)} />}
      {modal === 'share' && (
        <ShareBikeModal
          bikeName={activeBike.name} isOwner={isOwner} people={people}
          onInvite={invite} onRemove={remove} onLeft={() => { closeModal(); refreshBikes() }} onClose={closeModal}
        />
      )}
      {modal === 'budget' && <BudgetSheet bike={activeBike} budget={budget} onSave={(monthly_budget) => updateBike(activeBike.id, { monthly_budget })} onClose={closeModal} />}
    </>
  )
}

function BudgetSheet({ bike, budget, onSave, onClose }) {
  const [input, setInput] = useState(budget ? String(budget) : '')
  const [error, setError] = useState('')

  const save = async (value) => {
    const { error } = await onSave(value)
    if (error) return setError('Could not save the budget. Check your connection and try again.')
    onClose()
  }

  return (
    <Sheet title="Monthly budget" subtitle={`For ${bike.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(Number(input) || null) }} className="flex flex-col gap-4">
        <input className="input" type="number" min="0" inputMode="numeric" aria-label="Budget in rupees" placeholder="Amount in ₹" value={input} onChange={(e) => setInput(e.target.value)} autoFocus />
        <p className="text-sm text-muted -mt-1">The Garage shows what's left, and turns red when you go over.</p>
        {error && <p role="alert" className="text-sm text-alert">{error}</p>}
        <button className="btn-primary">Save budget</button>
        {budget != null && <button type="button" onClick={() => save(null)} className="tap text-alert font-medium py-2">Remove budget</button>}
      </form>
    </Sheet>
  )
}

const Figure = ({ children }) => <span className="font-display font-semibold text-xl tabular-nums whitespace-nowrap">{children}</span>

function SectionHead({ title, action }) {
  return (
    <div className="flex items-baseline justify-between gap-3 mb-2">
      <h2 className="section-title">{title}</h2>
      {action}
    </div>
  )
}

function LinkRow({ to, title, value }) {
  return (
    <Link to={to} className="row tap">
      <span className="flex-1">{title}</span>
      <span className="text-muted truncate">{value}</span>
      <ChevronRightIcon />
    </Link>
  )
}
