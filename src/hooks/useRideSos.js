import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { supabase, sharedChannel } from '../lib/supabaseClient'

const REPEAT_MS = 30000
const REPEAT_FOR_MS = 10 * 60000

/** The rides this rider has joined and that are under way. */
function useActiveRideIds(userId) {
  const [ids, setIds] = useState([])
  useEffect(() => {
    if (!userId) { setIds([]); return }
    let active = true
    const refresh = async () => {
      const { data, error } = await supabase
        .from('ride_members')
        .select('ride_id, rides!inner(status)')
        .eq('user_id', userId)
        .eq('status', 'joined')
        .eq('rides.status', 'active')
      // Keep the last known list when offline.
      if (active && !error) setIds((data || []).map((r) => r.ride_id).sort())
    }
    refresh()
    const timer = setInterval(refresh, 60000)
    window.addEventListener('online', refresh)
    return () => { active = false; clearInterval(timer); window.removeEventListener('online', refresh) }
  }, [userId])
  return ids
}

/**
 * Tells the rider's group about an SOS, and collects theirs. Needs internet on
 * both phones, so it is an extra on top of the text messages.
 */
export function useRideSos({ user, riderName, phone, state, enabled }) {
  const rideIds = useActiveRideIds(user?.id)
  const channels = useRef([])
  const [alerts, setAlerts] = useState([])
  const closed = useRef(new Set())

  const key = rideIds.join(',')
  useEffect(() => {
    if (!user || !key) return
    const list = key.split(',').map((rideId) => {
      const channel = sharedChannel(`ride-sos:${rideId}`, { config: { broadcast: { self: false } } })
      channel.on('broadcast', { event: 'sos' }, ({ payload }) => {
        if (!payload?.id || payload.from === user.id || closed.current.has(payload.id)) return
        setAlerts((prev) => {
          if (!prev.some((a) => a.id === payload.id)) notify(payload)
          return [...prev.filter((a) => a.id !== payload.id), payload]
        })
      })
      channel.on('broadcast', { event: 'safe' }, ({ payload }) => {
        setAlerts((prev) => prev.map((a) => (a.id === payload?.id && a.from === payload.from ? { ...a, safe: true } : a)))
      })
      channel.subscribe()
      return channel
    })
    channels.current = list
    return () => { list.forEach((c) => supabase.removeChannel(c)); channels.current = [] }
  }, [user?.id, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Send mine. Repeated for a while because a broadcast only reaches phones
  // that are connected at that moment.
  const latest = useRef(null)
  latest.current = {
    id: state.sosId,
    from: user?.id,
    name: riderName,
    phone: phone || null,
    reason: state.reason,
    location: state.location || null,
  }
  const raised = enabled && Boolean(state.sosId) && !['idle', 'countdown'].includes(state.phase)
  const [raisedId, setRaisedId] = useState(null)
  useEffect(() => { if (raised) setRaisedId(state.sosId) }, [raised, state.sosId])

  const located = Boolean(state.location)
  useEffect(() => {
    if (!raisedId || state.safeSent) return
    const started = Date.now()
    const id = raisedId
    const send = () => {
      if (latest.current.id !== id) return
      channels.current.forEach((c) => c.send({ type: 'broadcast', event: 'sos', payload: latest.current }))
    }
    send()
    const timer = setInterval(() => {
      if (Date.now() - started > REPEAT_FOR_MS) clearInterval(timer)
      else send()
    }, REPEAT_MS)
    return () => clearInterval(timer)
  }, [raisedId, located, state.safeSent])

  useEffect(() => {
    if (!state.safeSent || !raisedId) return
    channels.current.forEach((c) => c.send({ type: 'broadcast', event: 'safe', payload: { id: raisedId, from: user?.id } }))
    setRaisedId(null)
  }, [state.safeSent, raisedId, user?.id])

  const closeAlert = (id) => {
    closed.current.add(id)
    setAlerts((prev) => prev.filter((a) => a.id !== id))
  }

  return { alerts, closeAlert, rideCount: rideIds.length }
}

async function notify(alert) {
  if (!Capacitor.isNativePlatform()) return
  try {
    await LocalNotifications.schedule({
      notifications: [{
        id: 1900000000 + Math.floor(Math.random() * 1000000),
        title: `SOS from ${alert.name || 'a rider'}`,
        body: alert.reason === 'crash' ? 'A crash was detected. Open the app to see where.' : 'They need help. Open the app to see where.',
      }],
    })
  } catch { /* the in-app alert still shows */ }
}
