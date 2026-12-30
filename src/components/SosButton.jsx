import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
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

// The Garage and Speedometer have their own SOS button in the page.
const SHOW_ON = /^\/rides(\/.*)?$/

export function SosHeaderButton() {
  const tap = useSosTap()
  return (
    <button onClick={tap} aria-label="SOS: text my emergency contacts" className="tap h-11 px-4 rounded-full bg-red-600 text-white font-display font-extrabold text-sm">
      SOS
    </button>
  )
}

export default function SosButton() {
  const { pathname } = useLocation()
  const tap = useSosTap()
  if (!SHOW_ON.test(pathname)) return null

  // A ride's own screen has the call bar at the bottom, so sit above it.
  const inRide = /^\/rides\/.+/.test(pathname)
  return (
    <button
      onClick={tap}
      aria-label="SOS: text my emergency contacts"
      className="tap fixed z-30 w-14 h-14 rounded-full bg-red-600 text-white font-display font-extrabold text-sm tracking-wide shadow-lg"
      style={{
        left: 'max(1.5rem, calc((100vw - 32rem) / 2 + 1.5rem))',
        bottom: `calc(${inRide ? '12rem' : '6.25rem'} + env(safe-area-inset-bottom))`,
      }}
    >
      SOS
    </button>
  )
}
