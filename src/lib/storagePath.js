/**
 * Finds a file's path in a storage bucket from what the database holds:
 * the path itself, or a full link saved by older app versions.
 */
export function storagePath(value, bucket) {
  if (!value) return null
  if (!/^https?:/i.test(value)) return value
  const match = new RegExp(`/object/(?:public|sign)/${bucket}/([^?#]+)`).exec(value)
  return match ? decodeURIComponent(match[1]) : null
}
