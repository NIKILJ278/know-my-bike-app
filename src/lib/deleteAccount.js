import { supabase } from './supabaseClient'
import { forgetSettings } from './safety'

const BUCKETS = ['bike-photos', 'vault-files']

async function removeFiles(bucket, userId) {
  const files = supabase.storage.from(bucket)
  for (;;) {
    const { data, error } = await files.list(userId, { limit: 100 })
    if (error) throw error
    if (!data.length) return
    const { data: removed, error: removeError } = await files.remove(data.map((f) => `${userId}/${f.name}`))
    if (removeError) throw removeError
    if (!removed?.length) throw new Error('Some files could not be deleted.') // or this would never end
  }
}

/** Deletes the signed-in rider's files, records and account. Throws if it can't. */
export async function deleteAccount(userId) {
  // Checked first, so that files are never deleted from an account that stays.
  const { error: unavailable } = await supabase.rpc('delete_my_account', { confirm: false })
  if (unavailable) throw unavailable
  for (const bucket of BUCKETS) await removeFiles(bucket, userId)
  const { error } = await supabase.rpc('delete_my_account', { confirm: true })
  if (error) throw error
  forgetSettings(userId)
  // The account is gone, so there is no session left to end on the server.
  await supabase.auth.signOut({ scope: 'local' })
}
