import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const EMPTY = { fuel: [], expenses: [], trips: [], documents: [], reminders: [] }

/**
 * Unlike useTable (scoped to one bike), this pulls every log across every
 * bike the signed-in rider owns, so the Profile page can report whole-account
 * totals rather than just the active bike's numbers.
 */
export function useUserReport(bikeIds = []) {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false) // `data` came from the server for these bikes
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const key = bikeIds.slice().sort().join(',')

  const refresh = useCallback(async () => {
    const request = ++latest.current
    if (!bikeIds.length) {
      setData(EMPTY)
      setLoading(false)
      return
    }
    setLoading(true)
    const results = await Promise.all([
      supabase.from('fuel_logs').select('*').in('bike_id', bikeIds),
      supabase.from('expenses').select('*').in('bike_id', bikeIds),
      supabase.from('trips').select('*').in('bike_id', bikeIds),
      supabase.from('documents').select('*').in('bike_id', bikeIds),
      supabase.from('reminders').select('*').in('bike_id', bikeIds),
    ])
    if (request !== latest.current) return
    const [fuelRes, expRes, tripRes, docRes, remRes] = results
    setLoading(false)
    // Without signal, keep the last report instead of showing zeros.
    if (results.some((r) => r.error)) return setFailed(true)
    setFailed(false)
    setReady(true)
    setData({
      fuel: fuelRes.data || [],
      expenses: expRes.data || [],
      trips: tripRes.data || [],
      documents: docRes.data || [],
      reminders: remRes.data || [],
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => { refresh() }, [refresh])

  return { ...data, loading, ready, failed, refresh }
}
