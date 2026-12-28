import { useMemo, useState } from 'react'
import { useRideExpenses } from '../hooks/useRideExpenses'
import { balancesFor, settleUp, formatPaise } from '../lib/splitCosts'
import ConfirmDialog from './ConfirmDialog.jsx'
import AddRideExpenseModal from './modals/AddRideExpenseModal.jsx'

const toPaise = (amount) => Math.round(Number(amount) * 100)

/** Shared costs on a ride: what was paid, and who owes whom. */
export default function RideExpenses({ rideId, userId, riders }) {
  const { expenses, error, add, remove } = useRideExpenses(rideId)
  const [showAdd, setShowAdd] = useState(false)
  const [confirm, setConfirm] = useState(null) // { kind: 'delete', expense } | { kind: 'paid', payment }
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  const payments = useMemo(() => settleUp(balancesFor(expenses)), [expenses])
  const total = expenses.filter((e) => !e.is_settlement).reduce((s, e) => s + toPaise(e.amount), 0)

  // Someone who left the ride is still named on what they paid.
  const nameOf = (id) => (id === userId ? 'You' : riders.find((r) => r.user_id === id)?.username
    || expenses.find((e) => e.paid_by === id)?.paid_by_name || 'A rider')
  const isRiding = (id) => riders.some((r) => r.user_id === id)

  const runConfirmed = async () => {
    setBusy(true); setActionError('')
    const { error } = confirm.kind === 'delete'
      ? await remove(confirm.expense.id)
      : await add({
          description: 'Repayment', amount: confirm.payment.paise / 100,
          paid_by: confirm.payment.from, split_among: [confirm.payment.to], is_settlement: true,
        })
    setBusy(false)
    setConfirm(null)
    if (error) setActionError(error.message)
  }

  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-display font-bold">Ride costs</h3>
        <button onClick={() => setShowAdd(true)} className="tap text-sm font-semibold text-amber-dark dark:text-amber">+ Add cost</button>
      </div>

      {error && <p className="text-sm text-red-500">Couldn't load the ride's costs. {error.message}</p>}
      {actionError && <p className="text-sm text-red-500 mb-2">{actionError}</p>}
      {!error && expenses.length === 0 && (
        <p className="text-sm text-ink/50 dark:text-white/50">Add tolls, food or fuel you paid for, and see who owes whom.</p>
      )}

      {expenses.length > 0 && (
        <div className="card p-4 mb-3">
          <p className="text-xs font-semibold text-ink/50 dark:text-white/50 tracking-wide">TOTAL SPENT</p>
          <p className="text-2xl font-display font-extrabold mt-1">{formatPaise(total)}</p>
          <div className="h-px bg-black/10 dark:bg-white/10 my-3" />
          {payments.length === 0 ? (
            <p className="text-sm font-semibold text-green-700 dark:text-green-400">All settled up</p>
          ) : (
            <div className="flex flex-col gap-3">
              {payments.map((p) => {
                const mine = p.from === userId || p.to === userId
                return (
                  <div key={`${p.from}-${p.to}`} className="flex items-center gap-3">
                    <p className="flex-1 min-w-0 text-sm">
                      <span className="font-semibold">{nameOf(p.from)}</span> {p.from === userId ? 'owe' : 'owes'}{' '}
                      <span className="font-semibold">{p.to === userId ? 'you' : nameOf(p.to)}</span>{' '}
                      <span className="font-bold whitespace-nowrap">{formatPaise(p.paise)}</span>
                    </p>
                    {mine && isRiding(p.from) && isRiding(p.to) && (
                      <button onClick={() => setConfirm({ kind: 'paid', payment: p })} className="tap text-sm font-semibold bg-amber text-ink px-4 py-1.5 rounded-full shrink-0">
                        {p.from === userId ? 'I paid' : 'Received'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col">
        {expenses.map((e) => {
          const canDelete = e.paid_by === userId || (e.is_settlement && e.split_among[0] === userId)
          return (
            <div key={e.id} className="flex items-center gap-3 py-2.5 border-b border-black/5 dark:border-white/10 last:border-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">
                  {e.is_settlement ? `${nameOf(e.paid_by)} paid ${e.split_among[0] === userId ? 'you' : nameOf(e.split_among[0])}` : e.description}
                </p>
                <p className="text-xs text-ink/50 dark:text-white/50 truncate">
                  {e.is_settlement ? 'Repayment' : `${nameOf(e.paid_by)} paid · split between ${e.split_among.map((id) => (id === userId ? 'you' : nameOf(id))).join(', ')}`}
                </p>
              </div>
              <p className="text-sm font-bold whitespace-nowrap">{formatPaise(toPaise(e.amount))}</p>
              {canDelete && (
                <button onClick={() => setConfirm({ kind: 'delete', expense: e })} aria-label={`Delete ${e.description}`} className="tap text-ink/30 dark:text-white/30 shrink-0 p-1">
                  <TrashIcon />
                </button>
              )}
            </div>
          )
        })}
      </div>

      {showAdd && (
        <AddRideExpenseModal riders={riders} userId={userId} onClose={() => setShowAdd(false)} onSave={(row) => add({ ...row, paid_by: userId })} />
      )}
      {confirm?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete this cost?"
          message={`${confirm.expense.description}, ${formatPaise(toPaise(confirm.expense.amount))}. Everyone's share is worked out again.`}
          onCancel={() => setConfirm(null)} onConfirm={runConfirmed} busy={busy}
        />
      )}
      {confirm?.kind === 'paid' && (
        <ConfirmDialog
          title={confirm.payment.from === userId
            ? `Paid ${nameOf(confirm.payment.to)} ${formatPaise(confirm.payment.paise)}?`
            : `Got ${formatPaise(confirm.payment.paise)} from ${nameOf(confirm.payment.from)}?`}
          message="This only marks it as settled for the group. The app doesn't move any money."
          confirmLabel="Mark settled" busyLabel="Saving…" danger={false}
          onCancel={() => setConfirm(null)} onConfirm={runConfirmed} busy={busy}
        />
      )}
    </section>
  )
}

function TrashIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16z" /></svg> }
