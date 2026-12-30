import { useCallback, useEffect, useState } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'

const fromRow = (row, seenAt) => ({
  userId: row.user_id,
  lat: row.lat,
  lng: row.lng,
  speedKmh: row.speed_kmh,
  heading: row.heading,
  accuracy: row.accuracy_m,
  updatedAt: row.updated_at,
  seenAt,
})

/**
 * Latest position of every rider sharing on a ride, kept live. `scope`
 * keeps the ride page's subscription apart from the app-wide one, since
 * freshChannel replaces any channel that has the same base name.
 *
 * `seenAt` is on this phone's clock, so "how long ago" stays right.
 */
export function useRidePositions(rideId, scope) {
  const [state, setState] = useState({ rideId: null, positions: {} })

  // A full list from the server: riders missing from it stopped sharing.
  const applySnapshot = useCallback((forRide, rows) => {
    setState((prev) => {
      const old = prev.rideId === forRide ? prev.positions : {}
      const positions = {}
      rows.forEach((row) => {
        const known = old[row.user_id]
        positions[row.user_id] = known && Date.parse(known.updatedAt) >= Date.parse(row.updated_at)
          ? known
          : fromRow(row, Math.min(Date.now(), Date.parse(row.updated_at)))
      })
      return { rideId: forRide, positions }
    })
  }, [])

  const refresh = useCallback(async () => {
    if (!rideId) return
    const { data, error } = await supabase.from('ride_positions').select('*').eq('ride_id', rideId)
    if (!error) applySnapshot(rideId, data || [])
  }, [rideId, applySnapshot])

  useEffect(() => {
    if (!rideId) return
    refresh()
    const change = { schema: 'public', table: 'ride_positions' }
    const upsert = ({ new: row }) => setState((prev) => {
      const old = prev.rideId === rideId ? prev.positions : {}
      const known = old[row.user_id]
      if (known && Date.parse(known.updatedAt) > Date.parse(row.updated_at)) return prev
      return { rideId, positions: { ...old, [row.user_id]: fromRow(row, Date.now()) } }
    })
    const channel = freshChannel(`ride-positions-${scope}-${rideId}`)
      .on('postgres_changes', { event: 'INSERT', ...change, filter: `ride_id=eq.${rideId}` }, upsert)
      .on('postgres_changes', { event: 'UPDATE', ...change, filter: `ride_id=eq.${rideId}` }, upsert)
      // Deletes can't be filtered by the server; they carry only the key.
      .on('postgres_changes', { event: 'DELETE', ...change }, ({ old: row }) => {
        if (row.ride_id !== rideId) return
        setState((prev) => {
          if (prev.rideId !== rideId || !prev.positions[row.user_id]) return prev
          const positions = { ...prev.positions }
          delete positions[row.user_id]
          return { rideId, positions }
        })
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh() }) // catch up after a dead zone
    const poll = setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 60_000)
    return () => { clearInterval(poll); supabase.removeChannel(channel) }
  }, [rideId, scope, refresh])

  return { positions: rideId && state.rideId === rideId ? state.positions : EMPTY, applySnapshot }
}

const EMPTY = {}
