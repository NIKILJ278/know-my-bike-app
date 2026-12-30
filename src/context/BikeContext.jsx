import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'
import { useAuth } from './AuthContext'
import { removeBikePhotos, removeVaultFiles } from '../lib/files'

const BikeContext = createContext(null)
const BIKES_CACHE_KEY = 'kmb-cache:bikes'

function readBikesCache() {
  try {
    const raw = localStorage.getItem(BIKES_CACHE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function BikeProvider({ children }) {
  const { user, loading: authLoading } = useAuth()
  const [bikes, setBikes] = useState(readBikesCache)
  const [activeBikeId, setActiveBikeId] = useState(() => localStorage.getItem('know-my-bike-active-bike'))
  // Whose bikes have been loaded. The splash screen shows only until then:
  // showing it for every refresh would close whatever form or call is open.
  const [loadedFor, setLoadedFor] = useState(undefined)
  const [loadError, setLoadError] = useState(false)
  const loading = authLoading || loadedFor !== (user?.id ?? null)
  const userIdRef = useRef(null)
  userIdRef.current = user?.id ?? null

  const refreshBikes = useCallback(async () => {
    if (authLoading) return // auth session hasn't resolved yet — don't decide anything early
    if (!user) { setBikes([]); setActiveBikeId(null); setLoadError(false); setLoadedFor(null); return }
    let failed = true
    try {
      const { data, error } = await supabase
        .from('bikes')
        .select('*')
        .order('created_at', { ascending: true })
      if (userIdRef.current !== user.id) return // signed out meanwhile
      if (!error && data) {
        failed = false
        setBikes(data)
        try { localStorage.setItem(BIKES_CACHE_KEY, JSON.stringify(data)) } catch { /* storage full — skip caching */ }
        if (!activeBikeId && data.length) setActiveBikeId(data[0].id)
      }
      // If the query itself returned an error (not a thrown exception),
      // fall through and keep whatever's already on screen — better than
      // wiping the garage to empty over a transient server error.
    } catch {
      // No network reached at all — keep showing the last cached bikes
      // instead of clearing the garage (which would wrongly send the
      // rider to onboarding as if they'd never added a bike).
    }
    if (userIdRef.current !== user.id) return
    setLoadError(failed)
    setLoadedFor(user.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading])

  useEffect(() => { refreshBikes() }, [refreshBikes])

  // Realtime: keep garage in sync across devices/tabs. Not filtered by owner,
  // so shared bikes update too; row level security limits what arrives.
  useEffect(() => {
    if (!user) return
    const channel = freshChannel('bikes-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bikes' }, () => refreshBikes())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bike_riders' }, () => refreshBikes())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [user, refreshBikes])

  useEffect(() => {
    if (activeBikeId) localStorage.setItem('know-my-bike-active-bike', activeBikeId)
  }, [activeBikeId])

  const activeBike = bikes.find((b) => b.id === activeBikeId) || bikes[0] || null

  const isOwner = !!activeBike && activeBike.owner_id === user?.id

  const addBike = async (bike) => {
    const { data, error } = await supabase
      .from('bikes')
      .insert({ ...bike, owner_id: user.id })
      .select()
      .single()
    if (!error) {
      await refreshBikes()
      setActiveBikeId(data.id)
    }
    return { data, error }
  }

  const updateBike = async (id, patch) => {
    const { data, error } = await supabase.from('bikes').update(patch).eq('id', id).select().single()
    if (!error) refreshBikes()
    return { data, error }
  }

  const addOdometerReading = async (bikeId, readingKm) => {
    const { error } = await supabase.from('odometer_readings').insert({ bike_id: bikeId, reading_km: readingKm })
    if (!error) await refreshBikes()
    return { error }
  }

  // No end reading: the database adds the distance to the last real reading
  // and marks the odometer as an estimate.
  const addGpsRide = async (bikeId, { distanceKm, durationMin }) => {
    const { error } = await supabase.from('trips').insert({
      bike_id: bikeId, title: 'GPS ride', distance_km: distanceKm, duration_min: durationMin, logged_at: new Date().toISOString(),
    })
    if (!error) await refreshBikes()
    return { error }
  }

  const deleteBike = async (id) => {
    const photo = bikes.find((b) => b.id === id)?.photo_url
    const { data: docs } = await supabase.from('documents').select('file_url').eq('bike_id', id)
    const { error } = await supabase.from('bikes').delete().eq('id', id)
    if (!error) {
      // Deleting the bike removes its rows, but not the files they point to.
      removeVaultFiles((docs || []).map((d) => d.file_url))
      removeBikePhotos([photo])
      setBikes((prev) => {
        const next = prev.filter((b) => b.id !== id)
        if (activeBikeId === id) {
          const fallback = next[0]?.id || null
          setActiveBikeId(fallback)
          if (fallback) localStorage.setItem('know-my-bike-active-bike', fallback)
          else localStorage.removeItem('know-my-bike-active-bike')
        }
        return next
      })
      refreshBikes()
    }
    return { error }
  }

  const value = { bikes, activeBike, isOwner, activeBikeId, setActiveBikeId, addBike, updateBike, addOdometerReading, addGpsRide, deleteBike, loading, loadError, refreshBikes }
  return <BikeContext.Provider value={value}>{children}</BikeContext.Provider>
}

export const useBikes = () => useContext(BikeContext)
