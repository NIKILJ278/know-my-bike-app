import { useState } from 'react'
import Sheet from '../Sheet.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { useAuth } from '../../context/AuthContext'

const ROLE_LABEL = { owner: 'Owner', rider: 'Rider' }

export default function ShareBikeModal({ bikeName, isOwner, people, onInvite, onRemove, onLeft, onClose }) {
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [removing, setRemoving] = useState(null)

  const submit = async (e) => {
    e.preventDefault()
    setError(''); setSuccess(''); setBusy(true)
    const { error, data } = await onInvite(query.trim())
    setBusy(false)
    if (error) return setError(error.message)
    setSuccess(`Invited ${data?.username || 'rider'}. The bike appears in their garage once they accept.`)
    setQuery('')
  }

  const confirmRemove = async () => {
    setBusy(true); setError(''); setSuccess('')
    const { error } = await onRemove(removing.user_id)
    setBusy(false)
    setRemoving(null)
    if (error) return setError(error.message)
    if (!isOwner) onLeft()
  }

  const leaving = !isOwner
  return (
    <Sheet
      title={isOwner ? 'Share this bike' : 'Shared bike'}
      subtitle={isOwner ? `Let family or co-riders log on ${bikeName}` : bikeName}
      onClose={onClose}
    >
      {isOwner && (
        <form onSubmit={submit} className="flex flex-col gap-4 mb-8">
          <input className="input" placeholder="Phone number or invite code (e.g. K7B2XQ)" value={query} onChange={(e) => setQuery(e.target.value)} />
          <p className="text-xs text-ink/40 dark:text-white/40 -mt-2">
            They can see this bike's logbook and add fuel, expenses and trips, but change only their own entries. Your vault stays private. Their invite code is on their Profile screen.
          </p>
          <button className="btn-primary" disabled={busy || !query.trim()}>{busy && !removing ? 'Inviting…' : 'Send Invite'}</button>
        </form>
      )}
      {error && <p className="text-sm text-red-500 mb-4">{error}</p>}
      {success && <p className="text-sm text-green-600 dark:text-green-400 mb-4">{success}</p>}

      <h3 className="font-display font-bold mb-3">Who can use it</h3>
      <div className="flex flex-col gap-2">
        {people.filter((p) => p.status !== 'left').map((p) => {
          const isMe = p.user_id === user.id
          const canRemove = p.role !== 'owner' && (isOwner || isMe)
          return (
            <div key={p.user_id} className="card px-4 py-3 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-ink dark:bg-white text-white dark:text-ink flex items-center justify-center font-bold text-sm shrink-0">
                {(p.username || '?')[0].toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{p.username || 'Rider'}{isMe ? ' (You)' : ''}</p>
                <p className="text-xs text-ink/50 dark:text-white/50">{p.status === 'invited' ? 'Invited' : ROLE_LABEL[p.role]}</p>
              </div>
              {canRemove && (
                <button onClick={() => setRemoving(p)} className="tap text-sm font-semibold text-red-500 shrink-0">{isMe ? 'Leave' : 'Remove'}</button>
              )}
            </div>
          )
        })}
      </div>

      {removing && (
        <ConfirmDialog
          title={leaving ? `Leave ${bikeName}?` : `Remove ${removing.username || 'this rider'}?`}
          message={leaving ? 'It will disappear from your garage. What you logged stays with the bike.' : 'They lose access to this bike. What they logged stays in your logbook.'}
          confirmLabel={leaving ? 'Leave' : 'Remove'}
          onCancel={() => setRemoving(null)}
          onConfirm={confirmRemove}
          busy={busy}
          busyLabel={leaving ? 'Leaving…' : 'Removing…'}
        />
      )}
    </Sheet>
  )
}
