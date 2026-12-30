import { createClient } from '@supabase/supabase-js'
import { backgroundSafeFetch } from './nativeFetch'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  // eslint-disable-next-line no-console
  console.warn(
    'Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Create a .env file — see .env.example.'
  )
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
  global: { fetch: backgroundSafeFetch },
})

/**
 * Opens a realtime channel for syncing this rider's own data. The random
 * suffix makes every call a separate channel, so two parts of the app can
 * follow the same table, and React's double mount in development never gets
 * back a channel that is still closing. Pass it to supabase.removeChannel()
 * when done.
 */
export function freshChannel(baseName, options) {
  return supabase.channel(`${baseName}:${crypto.randomUUID()}`, options)
}
