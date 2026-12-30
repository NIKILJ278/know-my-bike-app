export function formatINR(n) {
  const num = Number(n) || 0
  return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

// "2027-01-05" on its own means that day here, but new Date() reads it as UTC.
export function parseDate(value) {
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value)
  return day ? new Date(day[1], day[2] - 1, day[3]) : new Date(value)
}

export function formatDate(iso) {
  if (!iso) return ''
  const d = parseDate(iso)
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "5 Jan", with the year only when it isn't this one. */
export function formatDay(iso, now = new Date()) {
  if (!iso) return ''
  const d = parseDate(iso)
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`
}

export function monthLabel(iso) {
  return parseDate(iso).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

export function daysUntil(iso) {
  if (!iso) return null
  const diff = parseDate(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)
  return Math.round(diff / 86400000)
}

// ---- Manual log dates -------------------------------------------------
// <input type="date"> works with local "YYYY-MM-DD" strings, while the
// database stores a timestamptz. These helpers convert between the two
// without the off-by-one-day bug you get from toISOString() near midnight.
const pad = (n) => String(n).padStart(2, '0')

export function todayInputValue() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function toInputDate(iso) {
  if (!iso) return todayInputValue()
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Turn the picked date back into an ISO timestamp. If the date is unchanged
// from the original log, keep the original timestamp; if it's today, use the
// current time (so same-day logs stay in order); otherwise use local noon.
export function fromInputDate(value, originalIso) {
  if (!value) return originalIso || new Date().toISOString()
  if (originalIso && toInputDate(originalIso) === value) return originalIso
  const [y, m, d] = value.split('-').map(Number)
  const now = new Date()
  if (value === todayInputValue()) return now.toISOString()
  return new Date(y, m - 1, d, 12, 0, 0).toISOString()
}
