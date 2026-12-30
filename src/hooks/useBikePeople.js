import { useCallback, useEffect, useState } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'

/**
 * Everyone connected to a bike: owner, riders, pending invites, and people
 * who logged entries before leaving. nameOf() turns a log's `logged_by`
 * into a name, and is null on a bike only one person has ever used.
 */
export function useBikePeople(bikeId) {
  const { user } = useAuth()
  const [state, setState] = useState({ bikeId: null, people: [] })

  const refresh = useCallback(async () => {
    if (!bikeId) return
    const { data, error } = await supabase.rpc('bike_people', { target_bike_id: bikeId })
    if (!error) setState({ bikeId, people: data || [] })
  }, [bikeId])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    if (!bikeId) return
    const channel = freshChannel(`bike-people-${bikeId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bike_riders' }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [bikeId, refresh])

  const people = state.bikeId === bikeId ? state.people : []
  const everyone = people.filter((p) => p.status !== 'invited')

  const nameOf = (userId) => {
    if (!userId || everyone.length < 2) return null
    if (userId === user?.id) return 'You'
    return everyone.find((p) => p.user_id === userId)?.username || null
  }

  const invite = async (query) => {
    const { data: found, error: lookupErr } = await supabase.rpc('find_profile_for_invite', { query })
    if (lookupErr) return { error: lookupErr }
    const target = found?.[0]
    if (!target) return { error: { message: 'No Know My Bike user found with that phone number or invite code.' } }
    if (target.id === user.id) return { error: { message: "That's your own code. Ask the other rider for theirs." } }
    const { error } = await supabase.from('bike_riders')
      .insert({ bike_id: bikeId, user_id: target.id, username: target.username, role: 'rider', status: 'invited' })
    if (error?.code === '23505') return { error: { message: `${target.username || 'This rider'} is already invited or sharing this bike.` } }
    if (!error) refresh()
    return { error, data: target }
  }

  const remove = async (userId) => {
    const { error } = await supabase.from('bike_riders').delete().eq('bike_id', bikeId).eq('user_id', userId)
    if (!error) refresh()
    return { error }
  }

  return { people, nameOf, invite, remove }
}
