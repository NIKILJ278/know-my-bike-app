import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRides } from '../hooks/useRides'
import { acquireRideCall } from '../lib/rideCall'
import { supabase } from '../lib/supabaseClient'
import { BikeIcon, CheckIcon, CloseIcon } from './icons/Icon.jsx'

export default function GlobalRingOverlay() {
  const { user, profile } = useAuth()
  const { rides } = useRides()
  const location = useLocation()
  const navigate = useNavigate()
  const [ring, setRing] = useState(null) // { rideId, from, fromName }

  const username = profile?.username || user?.email?.split('@')[0] || 'Rider'

  // Only rides the user has actually joined are worth ringing for, and the
  // database refuses the call channel for any other.
  const [joinedIds, setJoinedIds] = useState([])
  useEffect(() => {
    if (!user) { setJoinedIds([]); return }
    let active = true
    supabase.from('ride_members').select('ride_id').eq('user_id', user.id).eq('status', 'joined')
      .then(({ data, error }) => { if (active && !error) setJoinedIds(data.map((m) => m.ride_id)) })
    return () => { active = false }
  }, [user?.id, rides])

  const key = rides.filter((r) => r.status !== 'ended' && joinedIds.includes(r.id)).map((r) => r.id).sort().join(',')

  useEffect(() => {
    if (!user || !key) return
    const held = key.split(',').map((rideId) => {
      const { call, release } = acquireRideCall(rideId, user.id, username)
      const offRing = call.on('ring', (payload) => setRing({ rideId, from: payload.from, fromName: payload.fromName }))
      const offCancel = call.on('ring-cancel', () => setRing((r) => (r?.rideId === rideId ? null : r)))
      return () => { offRing(); offCancel(); release() }
    })
    return () => held.forEach((stop) => stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, key])

  // The ride's own screen shows its own incoming-call card.
  const onRidePage = !!ring && location.pathname === `/rides/${ring.rideId}`
  useEffect(() => { if (onRidePage) setRing(null) }, [onRidePage])

  if (!ring || onRidePage) return null

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 flex flex-col items-center justify-center gap-6 px-8">
      <div className="w-24 h-24 rounded-full bg-amber flex items-center justify-center animate-pulse"><BikeIcon size={38} className="text-ink" /></div>
      <div className="text-center">
        <p className="text-white/60 text-sm mb-1">{rides.find((r) => r.id === ring.rideId)?.name}</p>
        <p className="text-white text-xl font-display font-extrabold">{ring.fromName || 'A rider'} is calling the group</p>
      </div>
      <div className="flex gap-6">
        <button onClick={() => setRing(null)} className="tap w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center"><CloseIcon size={26} /></button>
        <button onClick={() => { navigate(`/rides/${ring.rideId}`, { state: { autoJoin: true } }); setRing(null) }} className="tap w-16 h-16 rounded-full bg-green-500 text-white flex items-center justify-center"><CheckIcon size={26} /></button>
      </div>
    </div>
  )
}
