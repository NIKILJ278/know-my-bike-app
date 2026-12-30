import { useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useTable } from '../hooks/useTable'
import { formatINR, formatDate } from '../lib/format'
import { nextDue } from '../lib/regularCosts'
import RegularCostModal from './modals/RegularCostModal.jsx'

const EVERY = { weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }

/** Costs that repeat (EMI, insurance, parking pass), each logged with one tap. */
export default function RegularCosts({ bike, isOwner, onLogged }) {
  const templates = useTable('expense_templates', bike.id, { column: 'created_at', ascending: true })
  const [editing, setEditing] = useState(null) // a template, or 'new'
  const [busyId, setBusyId] = useState(null)
  const [loggedId, setLoggedId] = useState(null)
  const [error, setError] = useState('')

  if (!isOwner && templates.rows.length === 0) return null

  const log = async (t) => {
    if (busyId) return
    setBusyId(t.id); setError('')
    const { error } = await supabase.rpc('log_expense_template', { template_id: t.id })
    setBusyId(null)
    if (error) return setError(error.message)
    setLoggedId(t.id)
    setTimeout(() => setLoggedId((id) => (id === t.id ? null : id)), 2500)
    templates.refresh()
    onLogged()
  }

  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-display font-bold">Regular costs</h3>
        {isOwner && <button onClick={() => setEditing('new')} className="tap text-sm font-semibold text-amber-dark dark:text-amber">+ Add</button>}
      </div>
      {templates.rows.length === 0 && (
        <p className="text-sm text-ink/50 dark:text-white/50">Save costs that repeat, like EMI, insurance or a parking pass, and log each one with a single tap.</p>
      )}
      <div className="flex flex-col gap-2">
        {templates.rows.map((t) => {
          const due = nextDue(t)
          const isDue = due && due <= new Date()
          return (
            <div key={t.id} className="card px-4 py-3 flex items-center gap-3">
              <button type="button" onClick={() => setEditing(t)} disabled={!isOwner} className="flex-1 min-w-0 text-left">
                <p className="font-semibold truncate">{t.label} · {formatINR(t.amount)}</p>
                <p className={`text-sm ${isDue ? 'text-amber-dark dark:text-amber font-semibold' : 'text-ink/50 dark:text-white/50'}`}>
                  {EVERY[t.frequency]} · {!due ? 'Not logged yet' : isDue ? `Due since ${formatDate(due)}` : `Next ${formatDate(due)}`}
                </p>
              </button>
              <button
                onClick={() => log(t)}
                disabled={!!busyId || loggedId === t.id}
                className="tap text-sm font-semibold bg-amber text-ink px-4 py-2 rounded-full shrink-0 disabled:opacity-60"
              >
                {busyId === t.id ? '…' : loggedId === t.id ? 'Logged' : 'Log now'}
              </button>
            </div>
          )
        })}
      </div>
      {error && <p className="text-sm text-red-500 mt-2">{error}</p>}

      {editing && (
        <RegularCostModal
          bikeName={bike.name}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(row) => (editing === 'new' ? templates.add(row) : templates.update(editing.id, row))}
          onDelete={() => templates.remove(editing.id)}
        />
      )}
    </section>
  )
}
