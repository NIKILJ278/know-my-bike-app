import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRides } from '../hooks/useRides'
import Sheet from '../components/Sheet.jsx'
import Empty from '../components/Empty.jsx'
import SosButton from '../components/SosButton.jsx'
import { TabHeader } from '../components/Header.jsx'
import { SelectionBar, Tick } from '../components/SelectionBar.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { formatDay } from '../lib/format'
import { ChevronRightIcon, GaugeIcon, PlusIcon } from '../components/icons/Icon.jsx'

export default function Rides() {
  const { user } = useAuth()
  const { rides, loading, error, refresh, startRide, deleteRide } = useRides()
  const navigate = useNavigate()
  const [showModal, setShowModal] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setFormError('')
    const { data, error } = await startRide(name.trim() || 'Group Ride')
    setBusy(false)
    if (!error && data) navigate(`/rides/${data.id}`)
    else if (error) setFormError(error.message || 'Could not start the ride. Please try again.')
  }

  const exitSelectMode = () => { setDeleteError(''); setSelectMode(false); setSelected(new Set()) }
  const toggleSelected = (id) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const runDelete = async () => {
    setDeleting(true)
    const ids = Array.from(selected)
    const results = await Promise.all(ids.map((id) => deleteRide(id)))
    const failed = ids.filter((_, i) => results[i].error)
    setDeleting(false)
    setConfirmOpen(false)
    if (!failed.length) return exitSelectMode()
    setSelected(new Set(failed))
    setDeleteError(`Could not delete ${failed.length} ride${failed.length > 1 ? 's' : ''}. Check your connection and try again.`)
  }

  return (
    <>
      <TabHeader title="Rides">
        {rides.some((r) => r.host_id === user.id) && (
          <button onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className="tap h-11 px-1 text-link font-medium">{selectMode ? 'Cancel' : 'Select'}</button>
        )}
        <SosButton />
      </TabHeader>

      <div className={`px-4 pt-4 flex flex-col gap-6 ${selectMode && selected.size > 0 ? 'pb-20' : ''}`}>
        {!selectMode && (
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setShowModal(true)} className="btn-primary flex items-center justify-center gap-2"><PlusIcon /> Group ride</button>
            <Link to="/speedometer" className="btn-dark flex items-center justify-center gap-2"><GaugeIcon /> Speedometer</Link>
          </div>
        )}

        {deleteError && <p role="alert" className="text-sm text-alert">{deleteError}</p>}
        {!loading && error && (
          <p role="alert" className="text-sm text-alert">
            Couldn't load your rides. <button onClick={refresh} className="font-semibold underline">Try again</button>
          </p>
        )}

        {!loading && !error && rides.length === 0 && (
          <Empty title="No group rides yet">Start one to plan stops, see each other on the map, talk, and split the bills.</Empty>
        )}

        {[['Now', 'active'], ['Planned', 'planning'], ['Past', 'ended']].map(([heading, status]) => {
          const group = rides.filter((r) => r.status === status)
          if (!group.length) return null
          return (
            <section key={status}>
              <h2 className="section-title mb-2">{heading}</h2>
              <div className="list">
                {group.map((r) => {
                  const isHost = r.host_id === user.id
                  const count = r.ride_members?.[0]?.count ?? 1
                  return (
                    <button
                      key={r.id}
                      onClick={() => (selectMode ? toggleSelected(r.id) : navigate(`/rides/${r.id}`))}
                      disabled={selectMode && !isHost}
                      aria-pressed={selectMode ? selected.has(r.id) : undefined}
                      className="row tap disabled:opacity-50"
                    >
                      {selectMode && isHost && <Tick on={selected.has(r.id)} />}
                      <span className="flex-1 min-w-0">
                        <span className="block font-medium truncate">{r.name}</span>
                        <span className="block text-sm text-muted">
                          {selectMode && !isHost ? 'Only the host can delete this' : `${count} rider${count === 1 ? '' : 's'}, ${formatDay(r.created_at)}`}
                        </span>
                      </span>
                      {!selectMode && <ChevronRightIcon />}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      {selectMode && <SelectionBar count={selected.size} onDelete={() => setConfirmOpen(true)} />}

      {confirmOpen && (
        <ConfirmDialog
          title={`Delete ${selected.size} ride${selected.size > 1 ? 's' : ''}?`}
          message="This removes the ride, its members, and its stops for everyone. This can't be undone."
          onCancel={() => setConfirmOpen(false)}
          onConfirm={runDelete}
          busy={deleting}
        />
      )}

      {showModal && (
        <Sheet title="New group ride" subtitle="Name it, then invite the others" onClose={() => { setShowModal(false); setFormError('') }}>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <input className="input" aria-label="Ride name" placeholder="Weekend Nandi Hills run" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {formError && <p className="text-sm text-alert -mt-1">{formError}</p>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create ride'}</button>
          </form>
        </Sheet>
      )}
    </>
  )
}
