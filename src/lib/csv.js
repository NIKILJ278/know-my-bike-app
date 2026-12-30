// Strips internal/relational fields (ids, bike_id) that aren't useful
// outside the app, and flattens the rest into a plain CSV.
const SKIP_FIELDS = new Set(['id', 'bike_id', 'created_at'])

function cell(val) {
  if (val == null) return ''
  let s = String(val)
  // Spreadsheets run text starting with these characters as a formula.
  if (typeof val === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCSV(rows) {
  const fields = Object.keys(rows[0]).filter((f) => !SKIP_FIELDS.has(f))
  return [fields.join(','), ...rows.map((row) => fields.map((f) => cell(row[f])).join(','))].join('\n')
}

/** A bike can be called anything, but a file can't. */
export function safeFilename(name) {
  return name.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, '-').replace(/^[. ]+/, '') || 'logbook.csv'
}
