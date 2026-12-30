import { daysUntil } from './format.js'

const DOCUMENT_WARN_DAYS = 30
const km = (n) => `${Math.round(n).toLocaleString('en-IN')} km`

function dayText(days) {
  if (days < -1) return `${-days} days ago`
  if (days === -1) return 'yesterday'
  if (days === 0) return 'today'
  return days === 1 ? 'tomorrow' : `in ${days} days`
}

/**
 * What the bike needs next: unfinished reminders, plus documents that have
 * expired or will within a month. Overdue first, then soonest by date, then
 * the ones that depend on distance.
 */
export function comingUp({ reminders = [], documents = [], odometerKm = 0 }) {
  const items = []
  for (const r of reminders) {
    if (r.done) continue
    if (r.due_km) {
      const left = Number(r.due_km) - Number(odometerKm)
      items.push({
        id: r.id, reminder: true, title: r.title, overdue: left <= 0, order: left,
        when: left > 0 ? `In ${km(left)}` : left === 0 ? 'Due now' : `Due ${km(-left)} ago`,
        byKm: true,
      })
    } else {
      const days = daysUntil(r.due_date)
      items.push({
        id: r.id, reminder: true, title: r.title, overdue: days != null && days <= 0, order: days ?? Infinity,
        when: days == null ? 'No date set' : `Due ${dayText(days)}`,
      })
    }
  }
  for (const d of documents) {
    const days = daysUntil(d.expiry_date)
    if (days == null || days > DOCUMENT_WARN_DAYS) continue
    items.push({
      id: d.id, title: d.doc_type, overdue: days < 0, order: days,
      when: `${days < 0 ? 'Expired' : 'Expires'} ${dayText(days)}`,
    })
  }
  return items.sort((a, b) => b.overdue - a.overdue || !!a.byKm - !!b.byKm || a.order - b.order)
}
