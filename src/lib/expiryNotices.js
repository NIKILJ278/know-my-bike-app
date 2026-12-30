import { parseDate } from './format.js'

const WARN_DAYS_BEFORE = 3
const HOUR = 9 // local time, not the middle of the night

// Deterministic small-int id from a UUID, since LocalNotifications needs
// numeric ids and re-scheduling the same item must update it, not add another.
function idFor(uuid, salt) {
  let hash = 0
  const s = uuid + salt
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0
  return hash % 2000000000
}

/**
 * When to warn about something due on `iso`: three days before, or the next
 * morning if that has already passed. Null once the due day is over.
 */
function nextWarning(iso, now) {
  const due = parseDate(iso)
  const morning = (y, m, d) => new Date(y, m, d, HOUR)
  let at = morning(due.getFullYear(), due.getMonth(), due.getDate() - WARN_DAYS_BEFORE)
  if (at <= now) {
    at = morning(now.getFullYear(), now.getMonth(), now.getDate())
    if (at <= now) at = morning(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  }
  const lastChance = morning(due.getFullYear(), due.getMonth(), due.getDate())
  if (at > lastChance) return null
  return { at, days: Math.round((lastChance - at) / 86400000) }
}

const inDays = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`)

export function buildExpiryNotices(documents, reminders, now = new Date()) {
  const notices = []
  documents.forEach((d) => {
    const warning = d.expiry_date && nextWarning(d.expiry_date, now)
    if (warning) notices.push({
      id: idFor(d.id, 'doc'),
      title: `${d.doc_type} expiring soon`,
      body: `Expires ${inDays(warning.days)}. Check your Vault.`,
      schedule: { at: warning.at },
    })
  })
  reminders.forEach((r) => {
    const warning = r.due_date && !r.done && nextWarning(r.due_date, now)
    if (warning) notices.push({
      id: idFor(r.id, 'rem'),
      title: r.title,
      body: `Due ${inDays(warning.days)}.`,
      schedule: { at: warning.at },
    })
  })
  return notices
}
