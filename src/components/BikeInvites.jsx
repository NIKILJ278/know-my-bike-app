import { useCallback, useEffect, useState } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useBikes } from '../context/BikeContext'

/** Pending invites to share someone else's bike. Shows nothing when there are none. */
export default function BikeInvites() {
  const { user } = useAuth()
  const { refreshBikes, setActiveBikeId } = useBikes()
  const [invites, setInvites] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_bike_invites')
    if (!error) setInvites(data || [])
  }, [])

  useEffect(() => {
    if (!user) return
    refresh()
    const channel = freshChannel('bike-invites')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bike_riders' }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [user, refresh])

  const respond = async (invite, accept) => {
    setBusy(true); setError('')
    const { error } = accept
      ? await supabase.rpc('accept_bike_invite', { target_bike_id: invite.bike_id })
      : await supabase.from('bike_riders').delete().eq('bike_id', invite.bike_id).eq('user_id', user.id)
    if (error) setError(error.message)
    else if (accept) { setActiveBikeId(invite.bike_id); await refreshBikes() }
    await refresh()
    setBusy(false)
  }

  if (!invites.length && !error) return null

  return (
    <div className="flex flex-col gap-2 mb-4">
      {invites.map((i) => (
        <div key={i.bike_id} className="card p-4">
          <p className="font-semibold">{i.owner_name || 'A rider'} wants to share {i.bike_name} with you</p>
          <p className="text-sm text-ink/50 dark:text-white/50 mt-0.5">You'll see its logbook and can add fuel, expenses and trips.</p>
          <div className="flex justify-end gap-2 mt-3">
            <button onClick={() => respond(i, false)} disabled={busy} className="tap text-sm font-semibold text-ink/50 dark:text-white/50 px-3 py-1.5">Decline</button>
            <button onClick={() => respond(i, true)} disabled={busy} className="tap text-sm font-semibold bg-amber text-ink px-4 py-1.5 rounded-full disabled:opacity-60">Accept</button>
          </div>
        </div>
      ))}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  )
}
