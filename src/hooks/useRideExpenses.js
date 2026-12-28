import { useCallback, useEffect, useState } from 'react'
import { supabase, freshChannel } from '../lib/supabaseClient'

export function useRideExpenses(rideId) {
  const [expenses, setExpenses] = useState([])
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from('ride_expenses').select('*').eq('ride_id', rideId).order('created_at', { ascending: false })
    if (!error) setExpenses(data || [])
    setError(error)
  }, [rideId])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    // Not filtered by ride: a deleted row only carries its id, so a filter would hide deletes.
    const channel = freshChannel(`ride-expenses-${rideId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_expenses' }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [rideId, refresh])

  const add = async (row) => {
    const { error } = await supabase.from('ride_expenses').insert({ ...row, ride_id: rideId })
    if (!error) refresh()
    return { error }
  }

  const remove = async (id) => {
    const { error } = await supabase.from('ride_expenses').delete().eq('id', id)
    if (!error) refresh()
    return { error }
  }

  return { expenses, error, add, remove }
}
