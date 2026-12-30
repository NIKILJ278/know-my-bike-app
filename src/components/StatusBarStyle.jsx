import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isIOSApp } from '../lib/platform'

/**
 * iPhone draws the clock and battery on top of the app, coloured for the
 * phone's own light/dark setting. The app has its own theme switch, and the
 * Speedometer is always dark, so match the colour to what is behind it.
 */
export default function StatusBarStyle({ theme }) {
  const { pathname } = useLocation()
  const dark = theme === 'dark' || pathname === '/speedometer'

  useEffect(() => {
    if (isIOSApp) StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
  }, [dark])

  return null
}
