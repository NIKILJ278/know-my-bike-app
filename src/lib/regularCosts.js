/** When a regular cost is next due, or null if it has never been logged. */
export function nextDue({ last_used_at, frequency }) {
  if (!last_used_at) return null
  const last = new Date(last_used_at)
  if (frequency === 'weekly') return new Date(last.getFullYear(), last.getMonth(), last.getDate() + 7)
  const months = frequency === 'yearly' ? 12 : 1
  // 31 January + 1 month is the last day of February, not 3 March.
  const lastDay = new Date(last.getFullYear(), last.getMonth() + months + 1, 0).getDate()
  return new Date(last.getFullYear(), last.getMonth() + months, Math.min(last.getDate(), lastDay))
}
