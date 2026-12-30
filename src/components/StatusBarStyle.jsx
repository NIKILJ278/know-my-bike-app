import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isIOSApp } from '../lib/platform'

// These have no dark bar at the top, so they follow the light/dark setting.
const PLAIN = ['/login', '/signup', '/forgot-password', '/onboarding']

/**
 * iPhone draws the clock and battery on top of the app, coloured for the
 * phone's own light/dark setting, so match them to what is behind them. On
 * Android they sit in a strip of their own, painted to match the app bar.
 */
export default function StatusBarStyle({ theme }) {
  const { pathname } = useLocation()
  const dark = !isIOSApp || theme === 'dark' || !PLAIN.includes(pathname)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
    if (!isIOSApp) StatusBar.setBackgroundColor({ color: '#1B1D20' }).catch(() => {})
  }, [dark])

  return null
}
