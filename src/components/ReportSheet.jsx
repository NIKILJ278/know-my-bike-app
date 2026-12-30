import { useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import Sheet from './Sheet.jsx'

/** Sends a report to the developer. `report` holds its columns in the reports table. */
export default function ReportSheet({ title, subtitle, report, onClose, children }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    const { error: sendError } = await supabase.from('reports').insert({ ...report, reason: reason.trim() })
    setBusy(false)
    if (sendError) return setError('Could not send the report. Check your connection and try again.')
    setSent(true)
  }

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose}>
      {sent ? (
        <>
          <p role="status" className="mb-5">Thank you. We'll look at your report.</p>
          {children}
          <button onClick={onClose} className="btn-primary">Done</button>
        </>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="report-reason" className="block font-semibold mb-2">What's wrong?</label>
          <textarea id="report-reason" className="input min-h-[8rem]" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} required />
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 mt-2">{error}</p>}
          <button disabled={busy || !reason.trim()} className="btn-primary mt-4">{busy ? 'Sending…' : 'Send report'}</button>
        </form>
      )}
    </Sheet>
  )
}
