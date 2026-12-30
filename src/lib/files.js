import { supabase } from './supabaseClient'
import { storagePath } from './storagePath'

const PHOTOS = 'bike-photos'
const VAULT = 'vault-files'

const newPath = (userId) => `${userId}/${crypto.randomUUID()}.jpg`

async function upload(bucket, userId, file) {
  const path = newPath(userId)
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    cacheControl: '3600', upsert: false, contentType: file.type,
  })
  if (error) throw error
  return path
}

export async function uploadBikePhoto(userId, file) {
  const path = await upload(PHOTOS, userId, file)
  return supabase.storage.from(PHOTOS).getPublicUrl(path).data.publicUrl
}

/** Returns the file's place in the private vault, never a link to it. */
export const uploadVaultFile = (userId, file) => upload(VAULT, userId, file)

/** Links that stop working after five minutes: { [stored value]: url } */
export async function signVaultFiles(values) {
  const wanted = values.map((value) => [value, storagePath(value, VAULT)]).filter(([, path]) => path)
  if (!wanted.length) return {}
  const { data, error } = await supabase.storage.from(VAULT).createSignedUrls(wanted.map(([, path]) => path), 300)
  if (error || !data) return {}
  return Object.fromEntries(wanted.map(([value], i) => [value, data[i]?.signedUrl]).filter(([, url]) => url))
}

async function remove(bucket, values) {
  const paths = values.map((value) => storagePath(value, bucket)).filter(Boolean)
  if (!paths.length) return {}
  return supabase.storage.from(bucket).remove(paths)
}

export const removeBikePhotos = (values) => remove(PHOTOS, values)
export const removeVaultFiles = (values) => remove(VAULT, values)
