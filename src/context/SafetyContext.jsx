import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from './AuthContext'
import { IDLE_STATE, RideSafety, SOS_COUNTDOWN_SEC, loadSettings, saveSettings, toNativeConfig } from '../lib/safety'

const SafetyContext = createContext(null)

export function SafetyProvider({ children }) {
  const { user, profile, loading } = useAuth()
  const userId = user?.id
  const riderName = profile?.username || user?.user_metadata?.username || user?.email?.split('@')[0] || ''

  const [settings, setSettings] = useState(null)
  const [state, setState] = useState(IDLE_STATE)

  useEffect(() => { setSettings(userId ? loadSettings(userId) : null) }, [userId])

  // Hand the Android service its own copy, so an SOS never depends on this page.
  useEffect(() => {
    if (settings && userId) RideSafety.configure(toNativeConfig(settings, riderName)).catch(() => {})
  }, [settings, userId, riderName])

  // Signed out: stop watching, and forget this rider's contacts.
  useEffect(() => {
    if (!loading && !userId) RideSafety.clear().catch(() => {})
  }, [loading, userId])

  useEffect(() => {
    let active = true
    const refresh = () => RideSafety.getState().then((s) => { if (active) setState(s) }).catch(() => {})
    const listener = RideSafety.addListener('state', (s) => { if (active) setState(s) })
    refresh()
    // Events sent while the page was frozen can be lost, so ask again.
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', refresh)
      Promise.resolve(listener).then((l) => l.remove())
    }
  }, [])

  const updateSettings = useCallback(async (patch) => {
    const next = { ...settings, ...patch }
    saveSettings(userId, next)
    setSettings(next)
    await RideSafety.configure(toNativeConfig(next, riderName))
  }, [settings, userId, riderName])

  const startSos = useCallback(async () => {
    await RideSafety.configure(toNativeConfig(settings, riderName))
    // Never ask for permissions here: an unanswered prompt would hold up the SOS.
    await RideSafety.startSos({ seconds: SOS_COUNTDOWN_SEC })
  }, [settings, riderName])

  const value = useMemo(
    () => ({ settings, state, riderName, updateSettings, startSos }),
    [settings, state, riderName, updateSettings, startSos]
  )
  return <SafetyContext.Provider value={value}>{children}</SafetyContext.Provider>
}

export const useSafety = () => useContext(SafetyContext)

/** Turns crash detection on when a ride screen opens, if the rider set it up. */
export function useAutoCrashDetection(riding = true) {
  const { settings } = useSafety()
  const wanted = Boolean(riding && settings?.crashDetection && settings.autoStart && settings.contacts.length)
  useEffect(() => {
    if (wanted) RideSafety.startGuard().catch(() => {})
  }, [wanted])
}
