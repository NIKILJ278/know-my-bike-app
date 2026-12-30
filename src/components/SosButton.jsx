import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSafety } from '../context/SafetyContext'

/** One tap starts a short countdown. With no contacts yet, it opens setup. */
export function useSosTap() {
  const navigate = useNavigate()
  const { settings, startSos } = useSafety()
  const [busy, setBusy] = useState(false)

  const tap = async () => {
    if (!settings || busy) return
    if (settings.contacts.length === 0) { navigate('/safety'); return }
    setBusy(true)
    try { await startSos() } catch { navigate('/safety') } finally { setBusy(false) }
  }
  return tap
}

/** Sits at the top of the Garage and every ride screen. */
export default function SosButton() {
  const tap = useSosTap()
  return (
    <button onClick={tap} aria-label="SOS: text my emergency contacts" className="tap h-10 px-4 rounded-lg bg-red-600 text-white font-semibold shrink-0">
      SOS
    </button>
  )
}
