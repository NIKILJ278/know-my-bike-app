import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from './AuthContext'
import { useRide } from '../hooks/useRides'
import { useRidePositions } from '../hooks/useRidePositions'
import { watchLivePosition, prepareRideAlerts, notifyRideAlert } from '../lib/livePosition'
import { computeStandings, createBehindTracker, distanceKm, formatKm, STALE_MS } from '../lib/rideStandings'

const LiveRideContext = createContext(null)
const STORAGE_KEY = 'kmb-live-ride'

const SEND_EVERY_MS = 10_000 // while moving
const HEARTBEAT_MS = 30_000 // while stopped, so others can tell "parked" from "no signal"
const MOVED_KM = 0.025
const MAX_ACCURACY_M = 150 // ignore very rough fixes…
const ROUGH_FIX_AFTER_MS = 60_000 // …unless nothing better has come for this long
const REUSE_FIX_MS = 120_000
const MAX_SHARE_MS = 12 * 60 * 60 * 1000 // forgot to switch it off

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return saved?.rideId && Date.now() - saved.startedAt < MAX_SHARE_MS ? saved : null
  } catch {
    return null
  }
}

/**
 * Live location sharing for group rides. Lives above the pages so sharing
 * and "fell behind" alerts carry on while the rider uses the speedometer,
 * logs fuel, or has the phone in a pocket. One ride at a time.
 */
export function LiveRideProvider({ children }) {
  const { user, loading: authLoading } = useAuth()
  const [saved, setSaved] = useState(readSaved) // { rideId, rideName, userId, startedAt }
  const sharing = user && saved?.userId === user.id ? saved : null
  const rideId = sharing?.rideId || null
  const userId = user?.id

  const { ride, members, stops } = useRide(rideId, 'live')
  const { positions, applySnapshot } = useRidePositions(rideId, 'live')
  const [error, setError] = useState('')
  const [alerts, setAlerts] = useState([]) // [{ userId, text }]
  const [behind, setBehind] = useState(() => new Set())
  const inFlight = useRef(null)

  const save = useCallback((next) => {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else localStorage.removeItem(STORAGE_KEY)
    setSaved(next)
  }, [])

  const stopSharing = useCallback(async (reason = '') => {
    save(null)
    setError(reason)
    if (!rideId || !userId) return
    // Let an upload that is already on its way land first, otherwise it
    // would put the position straight back after this delete.
    await inFlight.current?.catch(() => {})
    const { error: deleteError } = await supabase.from('ride_positions').delete().eq('ride_id', rideId).eq('user_id', userId)
    if (deleteError && !reason) {
      setError('Sharing is off. With no connection, your last position stays visible to this ride for up to 2 hours.')
    }
  }, [save, rideId, userId])
  const stopRef = useRef(stopSharing)
  stopRef.current = stopSharing

  const startSharing = useCallback(async (target) => {
    if (rideId && rideId !== target.id) await stopSharing()
    setError('')
    await prepareRideAlerts()
    save({ rideId: target.id, rideName: target.name, userId, startedAt: Date.now() })
  }, [save, rideId, userId, stopSharing])

  // Signed out, or another account signed in on this phone.
  useEffect(() => {
    if (!authLoading && saved && saved.userId !== userId) save(null)
  }, [authLoading, saved, userId, save])

  useEffect(() => {
    if (ride && ride.id === rideId && ride.status === 'ended') stopRef.current('The ride has ended, so location sharing is off.')
  }, [ride, rideId])

  // GPS -> server
  const startedAt = sharing?.startedAt
  const rideName = sharing?.rideName
  useEffect(() => {
    if (!rideId) return
    let cancelled = false
    let stopWatch = null
    let lastFix = null
    let lastSent = null // { lat, lng, at }

    const send = async (fix) => {
      if (cancelled || inFlight.current) return
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 20_000)
      const attemptAt = Date.now()
      const request = Promise.resolve(
        supabase.rpc('share_ride_position', {
          p_ride_id: rideId, p_lat: fix.lat, p_lng: fix.lng,
          p_speed_kmh: fix.speedKmh, p_heading: fix.heading, p_accuracy_m: fix.accuracy,
        }).abortSignal(abort.signal)
      )
      inFlight.current = request
      try {
        const { data, error: sendError } = await request
        if (cancelled) return
        if (!sendError) {
          lastSent = { lat: fix.lat, lng: fix.lng, at: attemptAt }
          setError('')
          applySnapshot(rideId, data || [])
        } else if (sendError.code === '42501') {
          // Refused by the database: ride ended or deleted, or removed from it.
          stopRef.current('This ride has ended or you are no longer on it, so location sharing is off.')
        } else {
          setError('No connection. Your position will update when the signal is back.')
        }
      } catch {
        if (!cancelled) setError('No connection. Your position will update when the signal is back.')
      } finally {
        clearTimeout(timer)
        inFlight.current = null
      }
    }

    let lastTryAt = 0
    const consider = () => {
      const now = Date.now()
      if (now - startedAt > MAX_SHARE_MS) {
        stopRef.current('Location sharing switched off after 12 hours.')
        return
      }
      if (!lastFix || now - lastFix.gotAt > REUSE_FIX_MS || now - lastTryAt < SEND_EVERY_MS) return
      const quiet = lastSent ? now - lastSent.at : Infinity
      if (lastSent && quiet < HEARTBEAT_MS && distanceKm(lastSent, lastFix) < MOVED_KM) return
      lastTryAt = now
      send(lastFix)
    }

    const onFix = (fix) => {
      if (cancelled) return
      const rough = fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M
      if (rough && lastFix && Date.now() - lastFix.gotAt < ROUGH_FIX_AFTER_MS) return
      lastFix = { ...fix, gotAt: Date.now() }
      consider()
    }
    const onWatchError = (err) => {
      if (cancelled) return
      if (err.denied) stopRef.current(err.message)
      // Browsers also report a timeout when the phone is simply standing still.
      else if (!lastFix || Date.now() - lastFix.gotAt > REUSE_FIX_MS) setError('Waiting for a GPS signal…')
    }

    watchLivePosition(rideName, onFix, onWatchError)
      .then((stop) => { if (cancelled) stop(); else stopWatch = stop })
      .catch(onWatchError)
    const heartbeat = setInterval(consider, HEARTBEAT_MS / 2)

    return () => { cancelled = true; clearInterval(heartbeat); stopWatch?.() }
  }, [rideId, rideName, startedAt, applySnapshot])

  // Positions -> who fell behind
  const tracker = useRef(null)
  const axis = useRef(null)
  useEffect(() => {
    tracker.current = createBehindTracker()
    axis.current = null
    setBehind(new Set())
    setAlerts([])
  }, [rideId])

  const checkRef = useRef(() => {})
  checkRef.current = () => {
    if (!rideId || ride?.id !== rideId) return
    const now = Date.now()
    const fresh = Object.values(positions).filter((p) => now - p.seenAt < STALE_MS)
    const standings = computeStandings(fresh, stops, axis.current)
    axis.current = standings.axis
    const result = tracker.current.update(standings.gaps, now)
    // Someone who switched sharing off isn't "behind" any more.
    result.behind.forEach((id) => {
      if (!positions[id]) { tracker.current.forget(id); result.behind.delete(id) }
    })
    setBehind((prev) => (prev.size === result.behind.size && [...prev].every((id) => result.behind.has(id)) ? prev : result.behind))
    setAlerts((prev) => (prev.every((a) => result.behind.has(a.userId)) ? prev : prev.filter((a) => result.behind.has(a.userId))))

    result.newlyBehind.forEach((id) => {
      const gap = formatKm(standings.gaps[id])
      const name = members.find((m) => m.user_id === id)?.username || 'A rider'
      const where = standings.ordered ? `${gap} behind the front` : `${gap} away from the group`
      const text = id === userId ? `You are ${where}` : `${name} is ${where}`
      setAlerts((prev) => [...prev.filter((a) => a.userId !== id), { userId: id, text }])
      notifyRideAlert(text, id === userId ? 'The others have been told.' : `Slow down or stop to regroup. ${ride.name}`)
    })
  }
  useEffect(() => { checkRef.current() }, [positions, stops, ride])
  useEffect(() => {
    if (!rideId) return
    const timer = setInterval(() => checkRef.current(), 10_000)
    return () => clearInterval(timer)
  }, [rideId])

  const dismissAlert = useCallback((id) => setAlerts((prev) => prev.filter((a) => a.userId !== id)), [])

  const value = useMemo(
    () => ({ rideId, rideName, positions, behind, alerts, error, setError, startSharing, stopSharing, dismissAlert }),
    [rideId, rideName, positions, behind, alerts, error, startSharing, stopSharing, dismissAlert]
  )
  return <LiveRideContext.Provider value={value}>{children}</LiveRideContext.Provider>
}

export const useLiveRide = () => useContext(LiveRideContext)
