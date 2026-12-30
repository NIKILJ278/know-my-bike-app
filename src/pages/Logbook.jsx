import { useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useBikes } from '../context/BikeContext'
import { useBikePeople } from '../hooks/useBikePeople'
import RegularCosts from '../components/RegularCosts.jsx'
import { useTable } from '../hooks/useTable'
import Empty from '../components/Empty.jsx'
import { TabHeader } from '../components/Header.jsx'
import { SelectionBar, Tick } from '../components/SelectionBar.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import LogFuelModal from '../components/modals/LogFuelModal.jsx'
import LogExpenseModal, { EXPENSE_CATEGORIES } from '../components/modals/LogExpenseModal.jsx'
import LogTripModal from '../components/modals/LogTripModal.jsx'
import { formatINR, formatDay, monthLabel } from '../lib/format'
import { iconFor } from '../lib/categoryVisual'
import { ExportIcon, SearchIcon } from '../components/icons/Icon.jsx'
import { exportToCSV } from '../lib/exportCSV'

const TABS = ['Fuel', 'Expenses', 'Trips']

export default function Logbook() {
  const { user } = useAuth()
  const { openLog } = useOutletContext()
  const { activeBike, isOwner, updateBike, refreshBikes } = useBikes()
  const { nameOf } = useBikePeople(activeBike?.id)
  const [tab, setTab] = useState('Fuel')
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [editingRow, setEditingRow] = useState(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [notice, setNotice] = useState('')

  const expenses = useTable('expenses', activeBike?.id, { column: 'logged_at', ascending: false })
  const fuel = useTable('fuel_logs', activeBike?.id, { column: 'logged_at', ascending: false })
  const trips = useTable('trips', activeBike?.id, { column: 'logged_at', ascending: false })

  const tableForTab = { Expenses: expenses, Fuel: fuel, Trips: trips }[tab]

  const q = query.trim().toLowerCase()

  const filteredExpenses = useMemo(() => {
    let rows = filter === 'All' ? expenses.rows : expenses.rows.filter((e) => e.category === filter)
    if (q) rows = rows.filter((r) => `${r.note || ''} ${r.category}`.toLowerCase().includes(q))
    return rows
  }, [expenses.rows, filter, q])

  const filteredFuel = useMemo(() => {
    if (!q) return fuel.rows
    return fuel.rows.filter((r) => `${r.litres}L ${r.full_tank ? 'full tank' : 'partial'}`.toLowerCase().includes(q))
  }, [fuel.rows, q])

  const filteredTrips = useMemo(() => {
    if (!q) return trips.rows
    return trips.rows.filter((r) => `${r.title || ''} ${r.end_place || ''}`.toLowerCase().includes(q))
  }, [trips.rows, q])

  const rowsForTab = { Expenses: filteredExpenses, Fuel: filteredFuel, Trips: filteredTrips }[tab]

  if (!activeBike) return null

  const switchTab = (t) => { setTab(t); exitSelectMode(); setQuery(''); setNotice('') }
  const exitSelectMode = () => { setDeleteError(''); setSelectMode(false); setSelected(new Set()) }
  const toggleSelected = (id) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  // Fuel and trip changes move the bike's odometer and mileage in the database.
  const saved = async (request) => {
    const result = await request
    if (!result.error) refreshBikes()
    return result
  }

  const runDelete = async () => {
    setDeleting(true)
    const ids = Array.from(selected)
    const results = await Promise.all(ids.map((id) => tableForTab.remove(id)))
    const failed = ids.filter((_, i) => results[i].error)
    if (tab !== 'Expenses') refreshBikes()
    setDeleting(false)
    setConfirmOpen(false)
    if (!failed.length) return exitSelectMode()
    setSelected(new Set(failed))
    setDeleteError(`Could not delete ${failed.length} log${failed.length > 1 ? 's' : ''}. Check your connection and try again.`)
  }

  const by = (row) => {
    const name = nameOf(row.logged_by)
    return name && (name === 'You' ? 'by you' : `by ${name}`)
  }

  const handleRowTap = (row) => {
    // On a shared bike, co-riders change only what they logged themselves.
    if (!isOwner && row.logged_by !== user?.id) {
      setNotice(`Only ${nameOf(row.logged_by) || 'the person who logged it'} or the bike's owner can change that entry.`)
      return
    }
    setNotice('')
    if (selectMode) return toggleSelected(row.id)
    setEditingRow(row)
  }

  const exportCurrentTab = () => {
    exportToCSV(`${activeBike.name}-${tab.toLowerCase()}.csv`, rowsForTab.map(({ logged_by, ...row }) => ({ ...row, logged_by: nameOf(logged_by) || '' })))
  }

  const selecting = selectMode && selected.size > 0
  const kindForTab = { Expenses: 'expense', Fuel: 'fuel', Trips: 'trip' }[tab]
  const narrowed = q || (tab === 'Expenses' && filter !== 'All')

  const describe = (r) => ({
    Expenses: { title: r.note || r.category, detail: r.note ? r.category : null },
    Fuel: { title: `${r.litres} L${r.full_tank ? ', full tank' : ''}`, detail: `${Number(r.odometer_km).toLocaleString('en-IN')} km${r.mileage ? `, ${r.mileage} km/l` : ''}` },
    Trips: { title: r.title, detail: `${r.distance_km} km${r.duration_min ? ` in ${r.duration_min} min` : ''}` },
  })[tab]

  return (
    <>
      <TabHeader title="Logbook" subtitle={activeBike.name}>
        {rowsForTab.length > 0 && !selectMode && (
          <button onClick={exportCurrentTab} aria-label="Export as a spreadsheet file" className="tap w-11 h-11 flex items-center justify-center"><ExportIcon size={22} /></button>
        )}
        {tableForTab.rows.length > 0 && (
          <button onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className="tap h-11 text-link font-medium">{selectMode ? 'Cancel' : 'Select'}</button>
        )}
      </TabHeader>

      <div role="tablist" aria-label="Logs" className="sticky top-0 z-20 bg-ground border-b border-line flex px-4 pt-[env(safe-area-inset-top)]">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => switchTab(t)}
            className={`flex-1 h-11 -mb-px border-b-[3px] font-medium ${tab === t ? 'border-amber text-fg' : 'border-transparent text-muted'}`}>
            {t}
          </button>
        ))}
      </div>

      <div className={`px-4 pt-4 flex flex-col gap-4 ${selecting ? 'pb-20' : ''}`}>
        {tableForTab.rows.length > 5 && (
          <div className="relative">
            <SearchIcon size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-11" type="search" aria-label={`Search ${tab.toLowerCase()}`} placeholder={`Search ${tab.toLowerCase()}`} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        )}

        {deleteError && <p role="alert" className="text-sm text-alert">{deleteError}</p>}

        {tab === 'Expenses' && expenses.rows.length > 0 && (
          <div className="flex gap-2 overflow-x-auto -mx-4 px-4">
            {['All', ...EXPENSE_CATEGORIES].map((c) => (
              <button key={c} aria-pressed={filter === c} onClick={() => setFilter(c)} className={`chip shrink-0 ${filter === c ? 'chip-on' : 'border-line'}`}>{c}</button>
            ))}
          </div>
        )}

        {tab === 'Expenses' && !selectMode && !narrowed && (
          <RegularCosts key={activeBike.id} bike={activeBike} isOwner={isOwner} onLogged={expenses.refresh} />
        )}

        {notice && <p role="status" className="text-sm text-muted">{notice}</p>}

        {rowsForTab.length === 0 && (narrowed
          ? <Empty title="No match">{`None of your ${tab.toLowerCase()} match that.`}</Empty>
          : (
            <Empty title={`No ${tab.toLowerCase()} yet`} action={<button onClick={() => openLog(kindForTab)} className="btn-primary px-6 w-auto">{{ Expenses: 'Log an expense', Fuel: 'Log a fill', Trips: 'Log a trip' }[tab]}</button>}>
              {{ Expenses: 'Service, repairs, insurance and anything else you pay for.', Fuel: 'Log every fill, and your real mileage appears after two full tanks.', Trips: 'Note where you went and how far.' }[tab]}
            </Empty>
          ))}

        {byMonth(rowsForTab).map(({ month, rows }) => (
          <section key={month}>
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="section-title">{month}</h2>
              {tab !== 'Trips' && <p className="text-muted tabular-nums">{formatINR(rows.reduce((s, r) => s + Number(r.amount || 0), 0))}</p>}
            </div>
            <div className="list">
              {rows.map((r) => {
                const { title, detail } = describe(r)
                const Icon = tab === 'Expenses' ? iconFor(r.category) : null
                return (
                  <button key={r.id} type="button" onClick={() => handleRowTap(r)} aria-pressed={selectMode ? selected.has(r.id) : undefined} className="row tap">
                    {selectMode ? <Tick on={selected.has(r.id)} /> : Icon && <Icon size={20} className="text-muted shrink-0" />}
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium truncate">{title}</span>
                      <span className="block text-sm text-muted truncate">{[formatDay(r.logged_at), detail, by(r)].filter(Boolean).join(', ')}</span>
                    </span>
                    {tab !== 'Trips' && <span className="font-display font-semibold text-xl tabular-nums whitespace-nowrap">{formatINR(r.amount)}</span>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      {selectMode && <SelectionBar count={selected.size} onDelete={() => setConfirmOpen(true)} />}

      {confirmOpen && (
        <ConfirmDialog
          title={`Delete ${selected.size} log${selected.size > 1 ? 's' : ''}?`}
          message="This can't be undone."
          onCancel={() => setConfirmOpen(false)}
          onConfirm={runDelete}
          busy={deleting}
        />
      )}

      {editingRow && tab === 'Expenses' && (
        <LogExpenseModal bikeName={activeBike.name} initial={editingRow} onClose={() => setEditingRow(null)} onSave={(patch) => expenses.update(editingRow.id, patch)} />
      )}
      {editingRow && tab === 'Fuel' && (
        <LogFuelModal bikeName={activeBike.name} fills={fuel.rows} tankCapacity={activeBike.tank_capacity_l} onSaveTankCapacity={(v) => updateBike(activeBike.id, { tank_capacity_l: v })} initial={editingRow} onClose={() => setEditingRow(null)} onSave={(patch) => saved(fuel.update(editingRow.id, patch))} />
      )}
      {editingRow && tab === 'Trips' && (
        <LogTripModal bikeName={activeBike.name} startOdometer={activeBike.odometer_km} initial={editingRow} onClose={() => setEditingRow(null)} onSave={(patch) => saved(trips.update(editingRow.id, patch))} />
      )}
    </>
  )
}

function byMonth(rows) {
  const months = []
  for (const r of rows) {
    const month = monthLabel(r.logged_at)
    if (months.at(-1)?.month !== month) months.push({ month, rows: [] })
    months.at(-1).rows.push(r)
  }
  return months
}
