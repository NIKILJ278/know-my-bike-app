import { useCallback, useEffect, useState } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'

export function useRides() {
  const { user, profile } = useAuth()
  const [rides, setRides] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    if (!user) { setRides([]); setLoading(false); return }
    const { data, error } = await supabase
      .from('rides')
      .select('*, ride_members(count)')
      .order('created_at', { ascending: false })
    if (!error) setRides(data || []) // keep what's on screen if the signal drops
    setError(error || null)
    setLoading(false)
  }, [user])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    if (!user) return
    const channel = freshChannel('rides-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_members' }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [user, refresh])

  const startRide = async (name) => {
    const { data: ride, error } = await supabase.from('rides').insert({ host_id: user.id, name }).select().single()
    if (error) return { error }
    // Everyone on the ride sees this name, so it can't be "You".
    const username = profile?.username || user.email?.split('@')[0] || 'Rider'
    const { error: memberError } = await supabase.from('ride_members').insert({ ride_id: ride.id, user_id: user.id, username, status: 'joined' })
    if (memberError) {
      await supabase.from('rides').delete().eq('id', ride.id) // a ride its host isn't on can't be used
      return { error: memberError }
    }
    refresh()
    return { data: ride }
  }

  const deleteRide = async (id) => {
    const { error } = await supabase.from('rides').delete().eq('id', id)
    if (!error) setRides((prev) => prev.filter((r) => r.id !== id))
    return { error }
  }

  return { rides, loading, error, startRide, deleteRide, refresh }
}

// `scope` lets two parts of the app follow the same ride at once: freshChannel
// replaces any channel with the same base name, so each needs its own.
export function useRide(rideId, scope = 'page') {
  const { user } = useAuth()
  const [ride, setRide] = useState(null)
  const [members, setMembers] = useState([])
  const [stops, setStops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    if (!rideId) return
    const [
      { data: rideData, error: rideError },
      { data: memberData, error: memberError },
      { data: stopData, error: stopError },
    ] = await Promise.all([
      supabase.from('rides').select('*').eq('id', rideId).maybeSingle(),
      supabase.from('ride_members').select('*').eq('ride_id', rideId).order('created_at'),
      supabase.from('ride_stops').select('*').eq('ride_id', rideId).order('order_index'),
    ])
    // A failed refresh keeps what's on screen. Clearing it would also hang up
    // a call in progress.
    if (!rideError) setRide(rideData || null)
    if (!memberError) setMembers(memberData || [])
    if (!stopError) setStops(stopData || [])
    setError(rideError || memberError || stopError || null)
    setLoading(false)
  }, [rideId])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    if (!rideId) return
    const channel = freshChannel(`ride-${scope}-${rideId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_members', filter: `ride_id=eq.${rideId}` }, () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_stops', filter: `ride_id=eq.${rideId}` }, () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides', filter: `id=eq.${rideId}` }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [rideId, scope, refresh])

  const inviteByPhoneOrCode = async (query) => {
    const { data: found, error: lookupErr } = await supabase.rpc('find_profile_for_invite', { query })
    if (lookupErr) return { error: lookupErr }
    if (!found || found.length === 0) return { error: { message: 'No Know My Bike user found with that phone number or invite code.' } }
    const target = found[0]
    if (target.id === user.id) return { error: { message: "That's you. You're already on this ride." } }
    const existing = members.find((m) => m.user_id === target.id)
    if (existing && existing.status !== 'declined') {
      return { error: { message: `${target.username || 'That rider'} ${existing.status === 'joined' ? 'has already joined' : 'is already invited'}.` } }
    }
    if (existing) {
      const { error } = await supabase.from('ride_members').update({ status: 'invited' }).eq('id', existing.id)
      if (!error) refresh()
      return { error, data: target }
    }
    const { error } = await supabase.from('ride_members').insert({ ride_id: rideId, user_id: target.id, username: target.username, status: 'invited' })
    if (!error) refresh()
    return { error, data: target }
  }

  const respondToInvite = async (accept) => {
    const { error } = await supabase.from('ride_members').update({ status: accept ? 'joined' : 'declined' }).eq('ride_id', rideId).eq('user_id', user.id)
    if (!error) refresh()
    return { error }
  }

  const addStop = async (stop) => {
    const { error } = await supabase.from('ride_stops').insert({ ...stop, ride_id: rideId, added_by: user.id, order_index: Math.max(-1, ...stops.map((s) => s.order_index)) + 1 })
    if (!error) refresh()
    return { error }
  }

  const removeStop = async (id) => {
    const { error } = await supabase.from('ride_stops').delete().eq('id', id)
    if (!error) refresh()
    return { error }
  }

  const setStatus = async (status) => {
    const { error } = await supabase.from('rides').update({ status }).eq('id', rideId)
    if (!error) refresh()
    return { error }
  }

  const myMembership = members.find((m) => m.user_id === user?.id)

  return { ride, members, stops, myMembership, loading, error, refresh, inviteByPhoneOrCode, respondToInvite, addStop, removeStop, setStatus }
}
