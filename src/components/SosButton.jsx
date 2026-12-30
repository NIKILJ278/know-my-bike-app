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

export function SosHeaderButton() {
  const tap = useSosTap()
  return (
    <button onClick={tap} aria-label="SOS: text my emergency contacts" className="tap shrink-0 h-11 px-5 rounded-full bg-red-600 text-white font-display font-extrabold text-sm">
      SOS
    </button>
  )
}
